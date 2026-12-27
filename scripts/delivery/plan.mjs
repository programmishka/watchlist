// Delivery plan (TASK-065, ADR-018): change classification, release reconciliation and the delivery
// decision, as pure functions of facts the CLI collects from Git and the GitHub API.
//
// - The comparison base is the last *verified delivery*: the newest release with a delivery record
//   (written only by the pipeline after deployment and smoke tests) or the approved 4.0.0 bootstrap
//   baseline. A version tag alone is never proof of delivery.
// - Classification is by path only and fails closed: every changed path must be documentation,
//   known tooling or a runtime/build input; anything else stops for review.
// - The reviewed release notes declare the risk class. Path minimums may raise it, never lower it.
//   Critical configuration and migration changes are additionally refused by the preflight's
//   committed-configuration invariants (preflight.mjs).
import { parseDeliveryRecord } from './publishRelease.mjs';

export const RISK_RANK = Object.freeze({ none: 0, standard: 1, elevated: 2, critical: 3 });

/** The approved production state before automated delivery (TASK-058, ROADMAP): ID prefixes as recorded. */
export const BOOTSTRAP_DELIVERY = Object.freeze({
	version: '4.0.0',
	sha: 'e1118602ecf434a60a3195a6e5cda690e0424ca1',
	app: 'fb57b7a1',
	store: '6e11c34d',
	source: 'bootstrap baseline 4.0.0'
});

const DOCUMENTATION = [/^docs\//, /^[^/]+\.md$/, /^LICENSE$/];

// Never read by `npm ci`, `npm run gen` or `npm run build`. Deliberately explicit: a new script or
// configuration file outside these patterns is unknown and stops, rather than being skipped.
const TOOLING = [
	/^tests\//,
	/^spike\//,
	/^\.github\//,
	/^\.vscode\//,
	/^\.claude\//,
	/^scripts\/delivery\//,
	/^scripts\/(dev|deploy-ordered)\.(mjs|spec\.ts)$/,
	/^scripts\/bundle-research-store\.mjs$/,
	/^src\/.+\.spec\.ts$/,
	/^(playwright\.config\.ts|vitest\.integration\.config\.ts|eslint\.config\.js|prettier\.config\.js)$/,
	/^\.(prettierignore|gitignore|gitattributes)$/
];

const RUNTIME = [
	/^src\//,
	/^static\//,
	/^(vite\.config\.ts|svelte\.config\.js|tsconfig\.json|wrangler\.jsonc|worker-configuration\.d\.ts)$/,
	/^(package\.json|package-lock\.json|\.npmrc)$/
];

// Minimum class `elevated`: authentication, response and content security policy, persistence,
// bindings wiring, the storage Worker (schema, recovery gate, configuration and migrations), the RPC
// contract and build configuration.
const ELEVATED = [
	/^src\/hooks\.server\.ts$/,
	/^src\/lib\/server\/(auth|persistence|composition)\//,
	/^src\/lib\/server\/api\/(auth|responseSecurity|contentSecurityPolicy)\.ts$/,
	/^src\/lib\/server\/research\/researchStoreContract\.ts$/,
	/^src\/research-store\//,
	/^(wrangler\.jsonc|vite\.config\.ts|svelte\.config\.js|\.npmrc)$/
];

/** @returns {'docs' | 'tooling' | 'runtime' | 'unknown'} */
export function categorizePath(path) {
	if (DOCUMENTATION.some((pattern) => pattern.test(path))) return 'docs';
	if (TOOLING.some((pattern) => pattern.test(path))) return 'tooling';
	if (RUNTIME.some((pattern) => pattern.test(path))) return 'runtime';
	return 'unknown';
}

/**
 * Parses `git diff --name-status -M` output; a rename contributes both paths.
 * @param {string} output
 * @returns {string[]}
 */
export function changedPaths(output) {
	return output
		.split('\n')
		.filter((line) => line.trim())
		.flatMap((line) => line.split('\t').slice(1));
}

/**
 * @param {string[]} paths
 * @returns {{ riskClass: 'none' | 'standard' | 'elevated' | 'unclassified', runtimeChanged: boolean,
 *             findings: Array<{ path: string, risk: string }> }}
 */
export function classifyChanges(paths) {
	const findings = paths.map((path) => {
		const category = categorizePath(path);
		if (category === 'unknown') return { path, risk: 'unclassified' };
		if (category !== 'runtime') return { path, risk: 'none' };
		return { path, risk: ELEVATED.some((pattern) => pattern.test(path)) ? 'elevated' : 'standard' };
	});
	const runtimeChanged = findings.some((finding) => finding.risk !== 'none');
	if (findings.some((finding) => finding.risk === 'unclassified')) {
		return { riskClass: 'unclassified', runtimeChanged, findings };
	}
	const riskClass = findings.reduce(
		(highest, finding) => (RISK_RANK[finding.risk] > RISK_RANK[highest] ? finding.risk : highest),
		'none'
	);
	return { riskClass, runtimeChanged, findings };
}

const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export function isReleaseVersion(version) {
	return typeof version === 'string' && VERSION.test(version);
}

export function compareVersions(a, b) {
	const [x, y] = [a, b].map((version) => version.split('.').map(Number));
	for (let index = 0; index < 3; index += 1) {
		if (x[index] !== y[index]) return Math.sign(x[index] - y[index]);
	}
	return 0;
}

/**
 * The release version: the root `package.json` version, equal to both `package-lock.json` fields.
 * @returns {{ ok: true, version: string } | { ok: false, reason: string }}
 */
export function readPackageVersion(packageJsonText, packageLockText) {
	let manifest;
	let lock;
	try {
		manifest = JSON.parse(packageJsonText);
		lock = JSON.parse(packageLockText);
	} catch {
		return { ok: false, reason: 'package.json or package-lock.json is not valid JSON' };
	}
	const version = manifest?.version;
	if (!isReleaseVersion(version)) {
		return { ok: false, reason: 'package.json version is not a release version (x.y.z)' };
	}
	if (lock?.version !== version || lock?.packages?.['']?.version !== version) {
		return { ok: false, reason: 'package-lock.json version fields do not match package.json' };
	}
	return { ok: true, version };
}

/**
 * Reads the reviewed "Delivery" declaration of `docs/releases/<version>.md`:
 *
 *     ## Delivery
 *
 *     - Risk class: standard | elevated | critical
 *     - Production backup: not required | required
 *
 * @returns {{ ok: true, riskClass: string, backup: string } | { ok: false, reason: string }}
 */
export function parseReleaseNotes(markdown, version) {
	if (markdown === undefined) {
		return { ok: false, reason: `release notes docs/releases/${version}.md are missing` };
	}
	const heading = /^# (.+)$/m.exec(markdown);
	if (!heading || !heading[1].includes(version)) {
		return { ok: false, reason: `release notes must start with a "# …${version}…" heading` };
	}
	const section = /^## Delivery\s*$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(markdown)?.[1] ?? '';
	const risk = /^- Risk class:\s*(standard|elevated|critical)\s*$/m.exec(section);
	const backup = /^- Production backup:\s*(not required|required)\s*$/m.exec(section);
	if (!risk || !backup) {
		return {
			ok: false,
			reason:
				'release notes need a "## Delivery" section with "- Risk class: standard|elevated|critical" and "- Production backup: not required|required"'
		};
	}
	return { ok: true, riskClass: risk[1], backup: backup[1] };
}

/**
 * The last verified delivery that is an ancestor of the candidate commit: the highest version among
 * published releases with a valid delivery record and the bootstrap baseline.
 * @param {{ releases: any[], isAncestor: (sha: string) => boolean, baseline?: typeof BOOTSTRAP_DELIVERY }} input
 */
export function selectLastDelivery({ releases, isAncestor, baseline = BOOTSTRAP_DELIVERY }) {
	const records = releases
		.filter((release) => release && !release.draft)
		.map((release) => ({ tag: release.tag_name, record: parseDeliveryRecord(release.body) }))
		.filter(({ tag, record }) => record && record.version === tag)
		.map(({ record }) => ({ ...record, source: `delivery record of ${record.version}` }));
	return [baseline, ...records]
		.filter((delivery) => isAncestor(delivery.sha))
		.sort((a, b) => compareVersions(a.version, b.version))
		.at(-1);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The production state the preflight must find: the operator's explicit acknowledgement of the
 * current versions (after reconciling an exception), else the last delivery.
 * @returns {{ ok: true, app: string, store: string, source: string } | { ok: false, reason: string }}
 */
export function expectedState({ accepted, last }) {
	if (accepted) {
		const [app, store] = accepted.split(',').map((part) => part.trim());
		return UUID.test(app) && UUID.test(store)
			? { ok: true, app, store, source: 'versions acknowledged by the operator' }
			: {
					ok: false,
					reason: 'accept_production_versions must be "<app-version-id>,<store-version-id>"'
				};
	}
	return { ok: true, app: last.app, store: last.store, source: last.source };
}

/**
 * @param {{
 *   mode: 'deliver' | 'verify' | 'reconcile',
 *   superseded: boolean,
 *   last: { version: string, sha: string } | undefined,
 *   classification: ReturnType<typeof classifyChanges>,
 *   version: ReturnType<typeof readPackageVersion>,
 *   existingTagCommit: string | undefined,
 *   sha: string,
 *   notes: ReturnType<typeof parseReleaseNotes>,
 *   accepted?: string,
 *   confirmBackup?: string
 * }} facts
 * @returns {{ decision: 'deploy' | 'skip' | 'verify' | 'reconcile' | 'stop', reason: string,
 *             riskClass?: string }}
 */
export function decideDelivery(facts) {
	const { classification, version, last, mode } = facts;
	const stop = (reason) => ({ decision: /** @type {const} */ ('stop'), reason });
	if (!last)
		return stop('no verified delivery (record or bootstrap baseline) precedes this commit');
	if (mode === 'verify') {
		return { decision: 'verify', reason: `read-only verification of delivery ${last.version}` };
	}
	if (facts.superseded) {
		return { decision: 'skip', reason: 'superseded: main has moved on; the newer run delivers' };
	}
	if (mode === 'deliver') {
		if (classification.riskClass === 'unclassified') {
			const paths = classification.findings.filter((item) => item.risk === 'unclassified');
			return stop(
				`unknown paths need review (classify them in scripts/delivery/plan.mjs): ${paths.map((item) => item.path).join(', ')}`
			);
		}
		if (!classification.runtimeChanged) {
			return { decision: 'skip', reason: `no runtime or build change since ${last.version}` };
		}
	}
	if (!version.ok) return stop(version.reason);
	if (facts.existingTagCommit !== undefined && facts.existingTagCommit !== facts.sha) {
		return stop(`tag ${version.version} exists on another commit: bump the version`);
	}
	if (compareVersions(version.version, last.version) <= 0) {
		return stop(`version ${version.version} is not later than delivery ${last.version}`);
	}
	if (!facts.notes.ok) return stop(facts.notes.reason);
	if (mode === 'reconcile') {
		return facts.accepted
			? {
					decision: 'reconcile',
					reason: `record the verified production state as ${version.version}`
				}
			: stop('reconcile needs accept_production_versions');
	}
	const declared = facts.notes.riskClass;
	if (RISK_RANK[declared] < RISK_RANK[classification.riskClass]) {
		return stop(
			`the changed paths need at least "${classification.riskClass}", the release notes declare "${declared}"`
		);
	}
	if (declared === 'critical') {
		return stop(
			'critical release: excluded from automation; use the manual runbook, then reconcile'
		);
	}
	if (facts.notes.backup === 'required' && facts.confirmBackup !== version.version) {
		return stop(
			`manual backup gate: take the backup (recovery runbook), then dispatch on main with confirm_backup=${version.version}`
		);
	}
	return {
		decision: 'deploy',
		riskClass: declared,
		reason: `${declared} release ${version.version} (since ${last.version})`
	};
}
