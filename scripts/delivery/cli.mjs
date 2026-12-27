// Production delivery entry point for `.github/workflows/delivery.yml` (TASK-065, ADR-018).
//
//   node scripts/delivery/cli.mjs plan       eligibility, last delivery, classification, decision
//   node scripts/delivery/cli.mjs preflight  final pre-write recheck and read-only live preflight
//   node scripts/delivery/cli.mjs deploy     ordered, verified deployment of the built commit
//   node scripts/delivery/cli.mjs smoke      bounded post-deployment smoke tests
//   node scripts/delivery/cli.mjs publish    tag, GitHub release and delivery record
//
// Inputs come only from the workflow environment. Credentials are read from the environment of the
// one step that needs them and are never printed; the wrangler child process receives only the
// deploy token. The account subdomain is masked before any output that could contain it.
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkEventOrigin, isSuperseded, waitForSuccessfulCi } from './ciEligibility.mjs';
import { deliverySteps, runDelivery } from './deploySequence.mjs';
import { DeliveryHttpError, createCloudflareClient, createGitHubClient } from './http.mjs';
import {
	changedPaths,
	classifyChanges,
	decideDelivery,
	expectedState,
	parseReleaseNotes,
	readPackageVersion,
	selectLastDelivery
} from './plan.mjs';
import {
	APP_WORKER,
	STORE_WORKER,
	checkCommittedConfiguration,
	collectProductionState,
	evaluatePreflight,
	privateEndpointsDisabled
} from './preflight.mjs';
import { ReleaseConflictError, publishRelease } from './publishRelease.mjs';
import { runSmokeTests, smokeTargets } from './smoke.mjs';

const env = process.env;
const ICON = { pass: '✅', fail: '❌', unavailable: '⚪' };

function output(values) {
	const lines = Object.entries(values).map(
		([key, value]) => `${key}=${String(value ?? '').replace(/[\r\n]/g, ' ')}`
	);
	if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `${lines.join('\n')}\n`);
	for (const line of lines) console.log(`[delivery] output ${line}`);
}

function summary(markdown) {
	if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
}

function stop(title, reason) {
	summary(`## ${title}\n\n**Stopped**: ${reason}\n`);
	console.error(`::error::${reason}`);
	output({ decision: 'stop', proceed: 'false' });
	return 1;
}

function checkTable(title, checks) {
	return [
		`### ${title}`,
		'',
		'| Check | Result | Detail |',
		'| --- | --- | --- |',
		...checks.map(
			(item) =>
				`| ${item.label} | ${ICON[item.status] ?? ''} ${item.status}${item.required === false || item.mandatory === false ? ' (optional)' : ''} | ${item.detail} |`
		),
		''
	].join('\n');
}

function git(...args) {
	return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
}

function gitShow(revision, path) {
	try {
		return git('show', `${revision}:${path}`);
	} catch {
		return undefined;
	}
}

function isAncestor(candidate, sha) {
	try {
		git('merge-base', '--is-ancestor', candidate, sha);
		return true;
	} catch {
		return false;
	}
}

function tagCommitLocal(tag) {
	try {
		return git('rev-parse', '--verify', '--quiet', `refs/tags/${tag}^{commit}`).trim() || undefined;
	} catch {
		return undefined;
	}
}

const mode = () =>
	['verify', 'reconcile'].includes(env.DELIVERY_MODE) ? env.DELIVERY_MODE : 'deliver';
const github = () =>
	createGitHubClient({ token: env.GITHUB_TOKEN, repository: env.GITHUB_REPOSITORY });
const cloudflareRead = () =>
	createCloudflareClient({
		token: env.CLOUDFLARE_READ_TOKEN,
		accountId: env.CLOUDFLARE_ACCOUNT_ID
	});
const origin = () =>
	checkEventOrigin({ eventName: env.GITHUB_EVENT_NAME, ref: env.GITHUB_REF, sha: env.GITHUB_SHA });

async function ciForSha(client, sha, wait) {
	return waitForSuccessfulCi({
		sha,
		wait,
		timeoutMs: Number(env.CI_WAIT_MINUTES || 60) * 60 * 1000,
		listRuns: async () =>
			(
				await client.request(
					'GET',
					`/actions/workflows/ci.yml/runs?head_sha=${sha}&event=push&branch=main&per_page=20`
				)
			).data?.workflow_runs ?? [],
		listJobs: async (runId) =>
			(await client.request('GET', `/actions/runs/${runId}/jobs?filter=latest&per_page=100`)).data
				?.jobs ?? []
	});
}

async function superseded(client, sha) {
	return isSuperseded({
		sha,
		branchHead: (await client.request('GET', '/branches/main')).data?.commit?.sha
	});
}

async function plan() {
	const sha = env.GITHUB_SHA;
	const checked = origin();
	if (!checked.ok) return stop('Delivery plan', checked.reason);
	// The commit to deliver or record. A reconciliation names the deployed commit explicitly; it is
	// never the run's own head merely because the version and smoke tests match.
	const reconcile = mode() === 'reconcile';
	const commit = reconcile ? env.RECONCILE_COMMIT : sha;
	if (reconcile && !(/^[0-9a-f]{40}$/.test(commit ?? '') && isAncestor(commit, sha))) {
		return stop(
			'Delivery plan',
			'reconcile needs reconcile_commit: the full SHA of the deployed commit on main'
		);
	}
	const client = github();
	const releases = (await client.request('GET', '/releases?per_page=100')).data;
	if (!Array.isArray(releases)) {
		throw new DeliveryHttpError('GET /repos/{repository}/releases: unexpected response shape');
	}
	const last = selectLastDelivery({
		releases,
		isAncestor: (candidate) => isAncestor(candidate, commit)
	});

	let isSupersededRun = false;
	if (mode() !== 'verify') {
		const ci = await ciForSha(client, commit, !reconcile);
		if (!ci.ok) return stop('Delivery plan', `CI is not successful for this commit: ${ci.reason}`);
		if (!reconcile) isSupersededRun = await superseded(client, sha);
	}

	const paths = last ? changedPaths(git('diff', '--name-status', '-M', last.sha, commit)) : [];
	const classification = classifyChanges(paths);
	const version = readPackageVersion(
		gitShow(commit, 'package.json') ?? '',
		gitShow(commit, 'package-lock.json') ?? ''
	);
	const notes = version.ok
		? parseReleaseNotes(gitShow(commit, `docs/releases/${version.version}.md`), version.version)
		: { ok: false, reason: version.reason };
	const accepted = env.ACCEPT_PRODUCTION_VERSIONS || undefined;
	let decision = decideDelivery({
		mode: mode(),
		superseded: isSupersededRun,
		last,
		classification,
		version,
		existingTagCommit: version.ok ? tagCommitLocal(version.version) : undefined,
		sha: commit,
		notes,
		accepted,
		confirmBackup: env.CONFIRM_BACKUP || undefined
	});
	const expected = last ? expectedState({ accepted, last }) : undefined;
	if (expected && !expected.ok && ['deploy', 'verify', 'reconcile'].includes(decision.decision)) {
		decision = { decision: 'stop', reason: expected.reason };
	}

	output({
		decision: decision.decision,
		version: decision.decision === 'verify' ? last.version : version.ok ? version.version : '',
		record_commit: commit,
		risk_class: decision.riskClass ?? classification.riskClass,
		expected_app: expected?.ok ? expected.app : '',
		expected_store: expected?.ok ? expected.store : '',
		expected_source: expected?.ok ? expected.source : ''
	});
	const relevant = classification.findings.filter((finding) => finding.risk !== 'none');
	summary(
		[
			'## Production delivery',
			'',
			'| Item | Value |',
			'| --- | --- |',
			`| Commit | \`${commit}\`${reconcile ? ' (reconcile_commit)' : ''} |`,
			`| Mode | ${mode()} |`,
			`| Last verified delivery | ${last ? `${last.version} (\`${last.sha.slice(0, 12)}\`, ${last.source})` : 'none'} |`,
			`| Package version | ${version.ok ? version.version : `invalid (${version.reason})`} |`,
			`| Minimum risk class of the changed paths | ${classification.riskClass} |`,
			`| Decision | **${decision.decision}**: ${decision.reason} |`,
			'',
			relevant.length > 0
				? [
						'| Changed path | Minimum class |',
						'| --- | --- |',
						...relevant.map((f) => `| \`${f.path}\` | ${f.risk} |`),
						''
					].join('\n')
				: `No runtime or build change (${paths.length} changed path(s)).\n`
		].join('\n')
	);
	if (decision.decision === 'stop') {
		console.error(`::error::Delivery stopped before any production access: ${decision.reason}`);
		return 1;
	}
	return 0;
}

async function preflight() {
	const sha = env.GITHUB_SHA;
	const checked = origin();
	if (!checked.ok) return stop('Preflight', checked.reason);
	const checkedAt = new Date().toISOString();

	// Final recheck, after the build and immediately before the first write.
	if (mode() === 'deliver') {
		const client = github();
		const ci = await ciForSha(client, sha, false);
		if (!ci.ok) return stop('Preflight', `pre-write recheck failed: ${ci.reason}`);
		if (await superseded(client, sha)) {
			summary(
				'## Preflight\n\nSuperseded before any write: main moved on; the newer run delivers.\n'
			);
			output({ proceed: 'false' });
			return 0;
		}
	}

	// Wrangler's own configuration reader: the exact view `wrangler deploy` will use.
	const { experimental_readRawConfig } = await import('wrangler');
	const read = (config) => {
		const { rawConfig, redirected } = experimental_readRawConfig({ config });
		return { rawConfig, redirected };
	};
	const committed = checkCommittedConfiguration({
		app: read('wrangler.jsonc'),
		store: read('src/research-store/wrangler.jsonc')
	});
	const expected = {
		app: env.EXPECTED_APP,
		store: env.EXPECTED_STORE,
		source: env.EXPECTED_SOURCE
	};
	const result = evaluatePreflight({
		state: await collectProductionState(cloudflareRead()),
		committed,
		expected,
		deliveryState: env.PRODUCTION_DELIVERY,
		provenance:
			mode() === 'reconcile' ? { version: env.RELEASE_VERSION, sha: env.RECORD_COMMIT } : undefined
	});
	summary(
		checkTable(`Preflight (${mode()}, expected: ${expected.source}, ${checkedAt})`, result.checks)
	);
	// Without a deployment, the verified expected versions are the ones smoke-tested and recorded.
	const current =
		mode() === 'deliver' ? {} : { app_version: expected.app, store_version: expected.store };
	output({
		proceed: result.ok ? 'true' : 'false',
		checked_at: checkedAt,
		private_endpoints: privateEndpointsDisabled(result) ? 'disabled' : 'unconfirmed',
		...current
	});
	if (!result.ok) {
		console.error(
			'::error::Preflight failed before any write. Nothing was deployed. See the job summary.'
		);
		return 1;
	}
	return 0;
}

async function maskSubdomain(cf) {
	const subdomain = (await cf.get('/workers/subdomain'))?.subdomain;
	if (typeof subdomain !== 'string')
		throw new Error('account subdomain: unexpected response shape');
	console.log(`::add-mask::${subdomain}`);
	return subdomain;
}

async function deploy() {
	const sha = env.GITHUB_SHA;
	if (!env.CLOUDFLARE_DEPLOY_TOKEN || !env.CLOUDFLARE_ACCOUNT_ID) {
		return stop('Deployment', 'the deploy credentials are not configured; nothing was deployed');
	}
	const cf = cloudflareRead();
	await maskSubdomain(cf);
	const directory = mkdtempSync(join(tmpdir(), 'delivery-'));
	const outputFile = join(directory, 'wrangler-output.ndjson');
	const childEnv = {
		PATH: `${resolve('node_modules/.bin')}${delimiter}${env.PATH}`,
		HOME: env.HOME,
		CI: 'true',
		WRANGLER_SEND_METRICS: 'false',
		WRANGLER_OUTPUT_FILE_PATH: outputFile,
		CLOUDFLARE_ACCOUNT_ID: env.CLOUDFLARE_ACCOUNT_ID,
		CLOUDFLARE_API_TOKEN: env.CLOUDFLARE_DEPLOY_TOKEN
	};
	const startedAt = new Date().toISOString();
	let result;
	try {
		result = await runDelivery({
			steps: deliverySteps({ version: env.RELEASE_VERSION, sha }),
			execute: (command) =>
				spawnSync(command, { shell: true, stdio: 'inherit', env: childEnv }).status ?? 1,
			readOutput: () => {
				try {
					return readFileSync(outputFile, 'utf8');
				} catch {
					return '';
				}
			},
			readDeployments: (worker) => cf.get(`/workers/scripts/${worker}/deployments`)
		});
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
	const versionOf = (worker) =>
		result.deployed.find((item) => item.worker === worker)?.versionId ?? '';
	const [store, app] = [versionOf(STORE_WORKER), versionOf(APP_WORKER)];
	output({ phase: result.phase, app_version: app, store_version: store, deployed_at: startedAt });
	summary(
		[
			'### Deployment',
			'',
			'| Worker | Result | Version |',
			'| --- | --- | --- |',
			`| ${STORE_WORKER} | ${store ? 'deployed, 100 % verified' : 'not completed'} | ${store || '—'} |`,
			`| ${APP_WORKER} | ${app ? 'deployed, 100 % verified' : 'not completed'} | ${app || '—'} |`,
			'',
			`Started ${startedAt}, finished ${new Date().toISOString()}.`,
			''
		].join('\n')
	);
	if (result.phase !== 'complete') {
		summary(
			`**Partial deployment**: step \`${result.failedStep}\` failed (${result.reason}). Later steps were not started; nothing was rolled back or retried. Next: deployment runbook, *Failure handling*.\n`
		);
		console.error(`::error::Partial deployment: ${result.failedStep} failed (${result.reason}).`);
		return 1;
	}
	return 0;
}

async function smoke() {
	const subdomain = await maskSubdomain(cloudflareRead());
	const result = await runSmokeTests({
		targets: smokeTargets({
			accountSubdomain: subdomain,
			appVersionId: env.APP_VERSION,
			storeVersionId: env.STORE_VERSION
		}),
		version: env.RELEASE_VERSION,
		serviceToken: { id: env.ACCESS_SERVICE_TOKEN_ID, secret: env.ACCESS_SERVICE_TOKEN_SECRET },
		privateEndpointsDisabled: env.PRIVATE_ENDPOINTS === 'disabled'
	});
	summary(
		checkTable(
			`Smoke tests (authenticated coverage: ${result.authenticatedCoverage})`,
			result.checks
		)
	);
	output({ smoke: result.ok ? 'passed' : 'failed' });
	if (result.stopped) {
		summary(
			'**Stopped: the machine identity reached the API as a user.** Treat this as a security incident: check the Access policy and the identity validation before any further delivery. No release was published.\n'
		);
		console.error('::error::The machine identity reached the API. Smoke tests stopped.');
		return 1;
	}
	if (!result.ok) {
		summary(
			'**Smoke tests failed.** No release was published, nothing was rolled back. Next: deployment runbook, *Failure handling*.\n'
		);
		console.error('::error::Mandatory smoke tests failed. See the job summary.');
		return 1;
	}
	return 0;
}

async function publish() {
	const sha = env.RECORD_COMMIT;
	const version = env.RELEASE_VERSION;
	const notes = gitShow(sha, `docs/releases/${version}.md`);
	if (!notes) return stop('Release', 'release notes are missing');
	const result = await publishRelease({
		github: github(),
		notes,
		record: {
			version,
			sha,
			app: env.APP_VERSION,
			store: env.STORE_VERSION,
			deliveredAt: env.DELIVERED_AT,
			mode: mode()
		}
	});
	summary(
		`### Release\n\n${result.action === 'created' ? 'Published' : 'Already published (unchanged)'}: tag and release \`${version}\` on \`${sha}\` with its delivery record.\n\n**Delivered**: ${version}. No further action is needed.\n`
	);
	return 0;
}

const COMMANDS = { plan, preflight, deploy, smoke, publish };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const command = COMMANDS[process.argv[2]];
	if (!command) {
		console.error(`usage: cli.mjs ${Object.keys(COMMANDS).join('|')}`);
		process.exit(2);
	}
	command()
		.then((status) => process.exit(status))
		.catch((error) => {
			const known = error instanceof DeliveryHttpError || error instanceof ReleaseConflictError;
			const message = known ? error.message : `unexpected ${error?.name ?? 'error'}`;
			summary(`**Stopped**: ${message}\n`);
			console.error(`::error::${message}`);
			process.exit(1);
		});
}
