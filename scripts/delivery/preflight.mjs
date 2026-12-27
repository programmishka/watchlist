// Automated production preflight (TASK-065, ADR-018), read-only. It runs as the last step before the
// first deployment command, after the build, and re-reads the live production state. Every required
// invariant must be verified; evidence that is missing, malformed or incomplete (an unexpected
// response shape, a further page) fails the check. Optional telemetry is reported as unavailable.
//
// Secret VALUES are never read: only binding names and types are kept. The recovery epoch and hold
// are write-only Secrets. They are covered by (1) the active-version match: setting any Secret
// creates and deploys a new Worker version, so a recovery hold or epoch change since the last
// delivery makes the versions differ and stops; (2) the absence of a recovery plan Secret and of any
// Cron Trigger; (3) the `PRODUCTION_DELIVERY` interlock that the recovery runbook sets to `frozen`.
// The deployment itself never supplies a Secret.

export const APP_WORKER = 'watchlist';
export const STORE_WORKER = 'watchlist-research-store';
export const STORE_CLASS = 'ResearchStore';
export const APP_SECRETS = Object.freeze(['ACCESS_AUD', 'ACCESS_TEAM_DOMAIN']);
export const STORE_SECRETS = Object.freeze([
	'RESEARCH_STORE_HOLD',
	'RESEARCH_STORE_RECOVERY_EPOCH'
]);
export const RECOVERY_PLAN_SECRET = 'RESEARCH_STORE_RECOVERY_PLAN';
export const DELIVERY_OPEN = 'open';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The release label that every delivery writes as the Worker version message (`--message`); the
 * provenance check of a reconciliation requires it on both active versions.
 */
export function releaseLabel(version, sha) {
	return `Watchlist ${version} (${sha.slice(0, 12)})`;
}

export function isVersionId(value) {
	return typeof value === 'string' && UUID.test(value);
}

/**
 * A live version matches the expected one exactly; the bootstrap baseline is recorded as the
 * 8-character prefixes of the approved 4.0.0 versions (TASK-058) and matches by prefix.
 */
export function matchesExpected(live, expected) {
	if (!isVersionId(live) || typeof expected !== 'string') return false;
	return /^[0-9a-f]{8}$/.test(expected) ? live.startsWith(expected) : live === expected;
}

function shape(valid, what) {
	if (!valid) throw new Error(`${what}: unexpected response shape`);
}

/**
 * The single version serving all traffic (`deployments[0]` is the active deployment).
 * @returns {{ ok: true, versionId: string } | { ok: false, reason: string }}
 */
export function activeVersion(result) {
	shape(Array.isArray(result?.deployments), 'deployments');
	const versions = result.deployments[0]?.versions;
	if (!Array.isArray(versions) || versions.length !== 1 || versions[0].percentage !== 100) {
		return { ok: false, reason: 'not exactly one version at 100 % of traffic' };
	}
	return isVersionId(versions[0].version_id)
		? { ok: true, versionId: versions[0].version_id }
		: { ok: false, reason: 'the active version has no valid ID' };
}

/**
 * Non-sensitive facts of a version: binding facts (a Secret's value is never copied) and the
 * deployment message (`annotations["workers/message"]`, set by `wrangler deploy --message`).
 */
function summarizeVersion(result) {
	const bindings = result?.resources?.bindings;
	shape(Array.isArray(bindings), 'version bindings');
	const message = result?.annotations?.['workers/message'];
	return {
		message: typeof message === 'string' ? message : undefined,
		bindings: summarizeBindings(bindings)
	};
}

function summarizeBindings(bindings) {
	return bindings.map((binding) => ({
		type: String(binding?.type),
		name: String(binding?.name),
		...(binding?.type === 'kv_namespace' ? { namespaceId: binding.namespace_id } : {}),
		...(binding?.type === 'durable_object_namespace'
			? { className: binding.class_name, scriptName: binding.script_name }
			: {}),
		...(binding?.type === 'plain_text' ? { text: binding.text } : {})
	}));
}

/** @returns {Promise<{ ok: true, value: any } | { ok: false, error: string }>} */
async function attempt(read) {
	try {
		return { ok: true, value: await read() };
	} catch (error) {
		return { ok: false, error: error instanceof Error ? error.message : 'unexpected error' };
	}
}

async function collectWorker(cf, name) {
	const active = await attempt(async () =>
		activeVersion(await cf.get(`/workers/scripts/${name}/deployments`))
	);
	const version =
		active.ok && active.value.ok
			? await attempt(async () =>
					summarizeVersion(
						await cf.get(`/workers/scripts/${name}/versions/${active.value.versionId}`)
					)
				)
			: { ok: false, error: 'active version unknown' };
	return {
		active,
		bindings: version.ok ? { ok: true, value: version.value.bindings } : version,
		message: version.ok ? { ok: true, value: version.value.message } : version,
		subdomain: await attempt(async () => {
			const result = await cf.get(`/workers/scripts/${name}/subdomain`);
			shape(
				typeof result?.enabled === 'boolean' && typeof result?.previews_enabled === 'boolean',
				'subdomain'
			);
			return { enabled: result.enabled, previews: result.previews_enabled };
		}),
		schedules: await attempt(async () => {
			const result = await cf.get(`/workers/scripts/${name}/schedules`);
			shape(Array.isArray(result?.schedules), 'schedules');
			return result.schedules.length;
		})
	};
}

/**
 * Collects the live production state with the read-only token. Only the facts the checks need are
 * kept; e-mail addresses, author fields and Secret values are dropped here.
 * @param {{ get: (path: string) => Promise<any>, list: (path: string) => Promise<any[]> }} cf
 */
export async function collectProductionState(cf) {
	return {
		app: await collectWorker(cf, APP_WORKER),
		store: await collectWorker(cf, STORE_WORKER),
		// Account level, so no zone permission or zone visibility is involved.
		routes: await attempt(async () => {
			const scripts = await cf.list('/workers/scripts');
			return Object.fromEntries(
				[APP_WORKER, STORE_WORKER].map((name) => {
					const script = scripts.find((item) => item?.id === name);
					shape(script && (script.routes === null || Array.isArray(script.routes)), name);
					return [name, script.routes?.length ?? 0];
				})
			);
		}),
		// Every entry must name its Worker: a malformed entry is never read as "not ours".
		customDomains: await attempt(async () =>
			(await cf.list('/workers/domains')).map((domain) => {
				shape(typeof domain?.service === 'string' && domain.service !== '', 'custom domain');
				return domain.service;
			})
		),
		namespaces: await attempt(async () =>
			(await cf.list('/workers/durable_objects/namespaces?per_page=100')).map((namespace) => ({
				script: namespace?.script,
				className: namespace?.class,
				sqlite: namespace?.use_sqlite
			}))
		)
	};
}

function check(id, label, passed, detail, required = true) {
	return { id, label, status: passed ? 'pass' : 'fail', detail, required };
}

/** Evidence that could not be read: a failed required check, an `unavailable` optional one. */
function unreadable(id, label, error, required = true) {
	return { id, label, status: required ? 'fail' : 'unavailable', detail: error, required };
}

function sameSet(actual, expected) {
	return actual.length === expected.length && expected.every((name) => actual.includes(name));
}

const json = (value) => JSON.stringify(value);

/**
 * The committed configurations of the candidate commit, as read by Wrangler itself
 * (`experimental_readRawConfig`), must keep the production identity: names, the one KV and Research
 * binding, jurisdiction "eu", exposure, no routes or Cron Trigger, exactly the v1 SQLite migration
 * and the Secret names. A change to any of these (a critical configuration or migration change) is
 * refused here before any write. A redirected deploy configuration is refused too.
 * @param {{ app: { rawConfig: any, redirected: boolean }, store: { rawConfig: any, redirected: boolean } }} configs
 */
export function checkCommittedConfiguration({ app, store }) {
	const a = app.rawConfig ?? {};
	const s = store.rawConfig ?? {};
	const kv = a.kv_namespaces ?? [];
	return {
		kvNamespaceId: kv[0]?.id,
		checks: [
			check(
				'committed-app-config',
				'Committed application configuration',
				!app.redirected &&
					a.name === APP_WORKER &&
					a.workers_dev === true &&
					a.preview_urls === false &&
					a.routes === undefined &&
					a.route === undefined &&
					a.triggers === undefined &&
					a.env === undefined &&
					json(a.vars) === json({ RESEARCH_STORE_JURISDICTION: 'eu' }) &&
					kv.length === 1 &&
					kv[0].binding === 'WATCHLIST_KV' &&
					typeof kv[0].id === 'string' &&
					json(a.durable_objects?.bindings) ===
						json([
							{ name: 'RESEARCH_STORE', class_name: STORE_CLASS, script_name: STORE_WORKER }
						]) &&
					sameSet(a.secrets?.required ?? [], [...APP_SECRETS]),
				'name, exposure, no routes or Cron Trigger, jurisdiction "eu", one KV and one Research binding, Secret names'
			),
			check(
				'committed-store-config',
				'Committed storage configuration',
				!store.redirected &&
					s.name === STORE_WORKER &&
					s.workers_dev === false &&
					s.preview_urls === false &&
					s.routes === undefined &&
					s.route === undefined &&
					s.env === undefined &&
					json(s.triggers) === json({ crons: [] }) &&
					json(s.migrations) === json([{ tag: 'v1', new_sqlite_classes: [STORE_CLASS] }]) &&
					json(s.durable_objects?.bindings) ===
						json([{ name: 'RESEARCH_STORE', class_name: STORE_CLASS }]) &&
					sameSet(s.secrets?.required ?? [], [...STORE_SECRETS]),
				'private, no routes, no Cron Trigger, exactly migration v1 (SQLite), Secret names'
			)
		]
	};
}

/**
 * @param {{
 *   state: Awaited<ReturnType<typeof collectProductionState>>,
 *   committed: ReturnType<typeof checkCommittedConfiguration>,
 *   expected: { app: string, store: string, source: string },
 *   deliveryState: string | undefined,
 *   provenance?: { version: string, sha: string }
 * }} input `provenance` (reconciliation only): both active versions must carry the deployment
 *   message of exactly this release and commit, so a reconciliation never records another commit.
 */
/**
 * Whether a preflight confirms that the storage Worker's `workers.dev` URL and both preview URLs are
 * disabled: live (Workers subdomain settings) and in the committed configuration the deployment
 * applies. The smoke tests accept the edge's HTTP 404 for these endpoints only with this confirmation.
 */
const PRIVATE_ENDPOINT_CHECKS = Object.freeze([
	'committed-app-config',
	'committed-store-config',
	'app-exposure',
	'store-exposure'
]);

export function privateEndpointsDisabled(result) {
	return (
		result.ok &&
		PRIVATE_ENDPOINT_CHECKS.every((id) =>
			result.checks.some((item) => item.id === id && item.status === 'pass')
		)
	);
}

export function evaluatePreflight({ state, committed, expected, deliveryState, provenance }) {
	const checks = [
		check(
			'delivery-interlock',
			'Delivery interlock',
			deliveryState === DELIVERY_OPEN,
			deliveryState === DELIVERY_OPEN
				? 'PRODUCTION_DELIVERY is "open" (value at job start)'
				: 'PRODUCTION_DELIVERY is not "open": recovery freeze, or delivery not enabled'
		),
		...committed.checks
	];

	for (const [key, name] of [
		['app', APP_WORKER],
		['store', STORE_WORKER]
	]) {
		const { active } = state[key];
		const label = `${name}: active version`;
		if (!active.ok) checks.push(unreadable(`${key}-version`, label, active.error));
		else if (!active.value.ok)
			checks.push(check(`${key}-version`, label, false, active.value.reason));
		else {
			const matches = matchesExpected(active.value.versionId, expected[key]);
			checks.push(
				check(
					`${key}-version`,
					label,
					matches,
					matches
						? `matches the ${expected.source}`
						: `differs from the ${expected.source}: production changed outside this pipeline (recovery, Secret change, manual or partial deployment); reconcile first`
				)
			);
		}
	}

	if (provenance) {
		const label = releaseLabel(provenance.version, provenance.sha);
		for (const [key, name] of [
			['app', APP_WORKER],
			['store', STORE_WORKER]
		]) {
			const { message } = state[key];
			const title = `${name}: deployed from the reconciled commit`;
			checks.push(
				message.ok
					? check(
							`${key}-provenance`,
							title,
							message.value?.startsWith(`${label},`) === true,
							message.value?.startsWith(`${label},`)
								? `version message names ${label}`
								: `the version message does not name ${label}: not recorded`
						)
					: unreadable(`${key}-provenance`, title, message.error)
			);
		}
	}

	const appBindings = state.app.bindings;
	if (!appBindings.ok) {
		checks.push(unreadable('app-bindings', `${APP_WORKER}: bindings`, appBindings.error));
	} else {
		const bindings = appBindings.value;
		const of = (type) => bindings.filter((binding) => binding.type === type);
		const [kv, durable, vars] = [
			of('kv_namespace'),
			of('durable_object_namespace'),
			of('plain_text')
		];
		checks.push(
			check(
				'app-bindings',
				`${APP_WORKER}: bindings`,
				kv.length === 1 &&
					kv[0].name === 'WATCHLIST_KV' &&
					kv[0].namespaceId === committed.kvNamespaceId &&
					durable.length === 1 &&
					durable[0].name === 'RESEARCH_STORE' &&
					durable[0].className === STORE_CLASS &&
					durable[0].scriptName === STORE_WORKER &&
					vars.length === 1 &&
					vars[0].name === 'RESEARCH_STORE_JURISDICTION' &&
					vars[0].text === 'eu' &&
					sameSet(
						of('secret_text').map((binding) => binding.name),
						[...APP_SECRETS]
					) &&
					bindings.every((binding) =>
						[
							'kv_namespace',
							'durable_object_namespace',
							'plain_text',
							'secret_text',
							'assets'
						].includes(binding.type)
					),
				'production KV namespace equals the committed one, Research binding, jurisdiction "eu", exactly the Access Secret names'
			)
		);
	}

	const storeBindings = state.store.bindings;
	if (!storeBindings.ok) {
		checks.push(unreadable('store-bindings', `${STORE_WORKER}: bindings`, storeBindings.error));
	} else {
		const bindings = storeBindings.value;
		const secrets = bindings.filter((b) => b.type === 'secret_text').map((b) => b.name);
		const durable = bindings.filter((b) => b.type === 'durable_object_namespace');
		checks.push(
			check(
				'store-recovery',
				`${STORE_WORKER}: no active recovery`,
				!secrets.includes(RECOVERY_PLAN_SECRET),
				secrets.includes(RECOVERY_PLAN_SECRET)
					? 'a recovery plan Secret exists: recovery in progress'
					: 'no recovery plan Secret'
			),
			check(
				'store-bindings',
				`${STORE_WORKER}: bindings`,
				durable.length === 1 &&
					durable[0].name === 'RESEARCH_STORE' &&
					durable[0].className === STORE_CLASS &&
					(durable[0].scriptName === undefined || durable[0].scriptName === STORE_WORKER) &&
					sameSet(secrets, [...STORE_SECRETS]) &&
					bindings.every((b) => ['durable_object_namespace', 'secret_text'].includes(b.type)),
				'own Research class, exactly the epoch and hold Secret names'
			)
		);
	}

	for (const [key, name, workersDev] of [
		['app', APP_WORKER, true],
		['store', STORE_WORKER, false]
	]) {
		const { subdomain, schedules } = state[key];
		const exposure = `${name}: workers.dev and preview URLs`;
		checks.push(
			subdomain.ok
				? check(
						`${key}-exposure`,
						exposure,
						subdomain.value.enabled === workersDev && subdomain.value.previews === false,
						`workers.dev ${workersDev ? 'enabled' : 'disabled'}, preview URLs disabled`
					)
				: unreadable(`${key}-exposure`, exposure, subdomain.error),
			schedules.ok
				? check(
						`${key}-cron`,
						`${name}: Cron Triggers`,
						schedules.value === 0,
						schedules.value === 0 ? 'none' : 'a Cron Trigger exists (recovery in progress?)'
					)
				: unreadable(`${key}-cron`, `${name}: Cron Triggers`, schedules.error)
		);
	}

	const { routes, customDomains, namespaces } = state;
	checks.push(
		routes.ok
			? check(
					'routes',
					'Routes',
					routes.value[APP_WORKER] === 0 && routes.value[STORE_WORKER] === 0,
					'none for either Worker (account-level script list)'
				)
			: unreadable('routes', 'Routes', routes.error),
		customDomains.ok
			? check(
					'custom-domains',
					'Custom Domains',
					!customDomains.value.some(
						(service) => service === APP_WORKER || service === STORE_WORKER
					),
					'none for either Worker'
				)
			: unreadable('custom-domains', 'Custom Domains', customDomains.error),
		namespaces.ok
			? check(
					'store-namespace',
					'Research Durable Object namespace',
					namespaces.value.filter(
						(item) =>
							item.script === STORE_WORKER && item.className === STORE_CLASS && item.sqlite === true
					).length === 1,
					'one SQLite-backed ResearchStore namespace owned by the storage Worker'
				)
			: unreadable('store-namespace', 'Research Durable Object namespace', namespaces.error),
		unreadable(
			'headroom',
			'Resource headroom (KV, Durable Objects, requests)',
			'not measured: no analytics permission is requested',
			false
		)
	);

	return { ok: checks.every((item) => !item.required || item.status === 'pass'), checks };
}
