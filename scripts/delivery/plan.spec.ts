import { describe, expect, it } from 'vitest';
import {
	BOOTSTRAP_DELIVERY,
	categorizePath,
	changedPaths,
	classifyChanges,
	compareVersions,
	decideDelivery,
	expectedState,
	parseReleaseNotes,
	readPackageVersion,
	selectLastDelivery
} from './plan.mjs';
import { formatDeliveryRecord } from './publishRelease.mjs';

const SHA = 'a'.repeat(40);
const DELIVERED_SHA = 'b'.repeat(40);
const APP = '11111111-1111-4111-8111-111111111111';
const STORE = '22222222-2222-4222-8222-222222222222';
const NOTES = `# Watchlist 4.1.0 — Example

Text.

## Delivery

- Risk class: standard
- Production backup: not required

## Other
`;

describe('change classification (paths only, fail closed)', () => {
	it.each([
		['docs/operations/deployment.md', 'docs'],
		['README.md', 'docs'],
		['tests/e2e/watchlist-table.spec.ts', 'tooling'],
		['.github/workflows/delivery.yml', 'tooling'],
		['scripts/delivery/plan.mjs', 'tooling'],
		['scripts/deploy-ordered.mjs', 'tooling'],
		['src/lib/server/api/auth.spec.ts', 'tooling'],
		['src/routes/+page.svelte', 'runtime'],
		['src/lib/client/researchTestFixtures.ts', 'runtime'],
		['static/robots.txt', 'runtime'],
		['package.json', 'runtime'],
		['package-lock.json', 'runtime'],
		['tsconfig.json', 'runtime'],
		['.npmrc', 'runtime'],
		['wrangler.jsonc', 'runtime'],
		['src/research-store/wrangler.jsonc', 'runtime'],
		['scripts/build-helper.mjs', 'unknown'],
		['Makefile', 'unknown'],
		['docs.config.js', 'unknown']
	])('%s is %s', (path, category) => {
		expect(categorizePath(path)).toBe(category);
	});

	it('skips documentation and tooling only', () => {
		const result = classifyChanges([
			'docs/a.md',
			'tests/b.spec.ts',
			'.github/workflows/delivery.yml'
		]);
		expect(result).toMatchObject({ riskClass: 'none', runtimeChanged: false });
	});

	it('treats ordinary runtime changes as standard and security, storage and build configuration as elevated', () => {
		expect(classifyChanges(['src/routes/+page.svelte', 'package.json']).riskClass).toBe('standard');
		for (const path of [
			'src/hooks.server.ts',
			'src/lib/server/auth/accessJwt.ts',
			'src/lib/server/api/contentSecurityPolicy.ts',
			'src/research-store/schema.ts',
			'src/research-store/recovery.ts',
			'src/research-store/wrangler.jsonc',
			'wrangler.jsonc',
			'vite.config.ts',
			'.npmrc'
		]) {
			expect(classifyChanges([path]).riskClass, path).toBe('elevated');
		}
	});

	it('stops on any unknown path, even next to documentation', () => {
		const result = classifyChanges(['docs/a.md', 'scripts/new-build-step.mjs']);
		expect(result.riskClass).toBe('unclassified');
		expect(result.runtimeChanged).toBe(true);
	});

	it('considers both sides of a rename', () => {
		const paths = changedPaths('M\tdocs/a.md\nR100\tsrc/lib/x.ts\tdocs/x.ts\n');
		expect(paths).toEqual(['docs/a.md', 'src/lib/x.ts', 'docs/x.ts']);
		expect(classifyChanges(paths).runtimeChanged).toBe(true);
	});
});

describe('release version and declaration', () => {
	it('compares release versions numerically', () => {
		expect(compareVersions('4.1.0', '4.0.0')).toBe(1);
		expect(compareVersions('4.0.0', '4.0.0')).toBe(0);
		expect(compareVersions('10.0.0', '9.9.9')).toBe(1);
	});

	it('requires package.json and both lockfile version fields to agree on x.y.z', () => {
		const lock = (root: string) =>
			JSON.stringify({ version: '4.1.0', packages: { '': { version: root } } });
		expect(readPackageVersion(JSON.stringify({ version: '4.1.0' }), lock('4.1.0'))).toEqual({
			ok: true,
			version: '4.1.0'
		});
		expect(readPackageVersion(JSON.stringify({ version: '4.1.0' }), lock('4.0.0')).ok).toBe(false);
		expect(readPackageVersion(JSON.stringify({ version: 'v4.1.0' }), '{}').ok).toBe(false);
		expect(readPackageVersion(JSON.stringify({ version: '4.1.0-rc.1' }), '{}').ok).toBe(false);
	});

	it('reads the reviewed delivery declaration', () => {
		expect(parseReleaseNotes(NOTES, '4.1.0')).toEqual({
			ok: true,
			riskClass: 'standard',
			backup: 'not required'
		});
		expect(parseReleaseNotes(undefined, '4.1.0').ok).toBe(false);
		expect(parseReleaseNotes(NOTES.replace('4.1.0', '4.2.0'), '4.1.0').ok).toBe(false);
		expect(parseReleaseNotes(NOTES.replace('## Delivery', '## Notes'), '4.1.0').ok).toBe(false);
		expect(parseReleaseNotes(NOTES.replace('standard', 'low'), '4.1.0').ok).toBe(false);
	});
});

describe('last verified delivery', () => {
	const release = (tag: string, sha: string, extra: object = {}) => ({
		tag_name: tag,
		draft: false,
		body: `Notes\n\n${formatDeliveryRecord({ version: tag, sha, app: APP, store: STORE, deliveredAt: 't', mode: 'deliver' })}\n`,
		...extra
	});
	const ancestors = new Set([BOOTSTRAP_DELIVERY.sha, DELIVERED_SHA]);
	const isAncestor = (sha: string) => ancestors.has(sha);

	it('falls back to the bootstrap baseline when no release carries a record', () => {
		expect(
			selectLastDelivery({ releases: [{ tag_name: '4.0.0', body: 'manual notes' }], isAncestor })
		).toBe(BOOTSTRAP_DELIVERY);
	});

	it('prefers the highest recorded delivery that is an ancestor of the commit', () => {
		const last = selectLastDelivery({
			releases: [release('4.2.0', 'c'.repeat(40)), release('4.1.0', DELIVERED_SHA)],
			isAncestor
		});
		expect(last).toMatchObject({ version: '4.1.0', sha: DELIVERED_SHA, app: APP, store: STORE });
	});

	it('never counts a tag, a draft or a record for another tag as a delivery', () => {
		const releases = [
			{ tag_name: '4.1.0', body: 'no record' },
			release('4.1.0', DELIVERED_SHA, { draft: true }),
			{ ...release('4.1.0', DELIVERED_SHA), tag_name: '4.1.1' }
		];
		expect(selectLastDelivery({ releases, isAncestor })).toBe(BOOTSTRAP_DELIVERY);
	});

	it('finds nothing when not even the baseline precedes the commit', () => {
		expect(selectLastDelivery({ releases: [], isAncestor: () => false })).toBeUndefined();
	});

	it('expects the last delivery unless the operator acknowledged other versions', () => {
		expect(expectedState({ last: BOOTSTRAP_DELIVERY })).toEqual({
			ok: true,
			app: 'fb57b7a1',
			store: '6e11c34d',
			source: 'bootstrap baseline 4.0.0'
		});
		expect(expectedState({ accepted: `${APP}, ${STORE}`, last: BOOTSTRAP_DELIVERY })).toMatchObject(
			{
				ok: true,
				app: APP,
				store: STORE
			}
		);
		expect(expectedState({ accepted: 'fb57b7a1,6e11c34d', last: BOOTSTRAP_DELIVERY }).ok).toBe(
			false
		);
	});
});

describe('delivery decision', () => {
	const runtime = classifyChanges(['src/routes/+page.svelte']);
	const facts = {
		mode: 'deliver' as const,
		superseded: false,
		last: { version: '4.0.0', sha: DELIVERED_SHA },
		classification: runtime,
		version: { ok: true as const, version: '4.1.0' },
		existingTagCommit: undefined as string | undefined,
		sha: SHA,
		notes: parseReleaseNotes(NOTES, '4.1.0'),
		accepted: undefined as string | undefined,
		confirmBackup: undefined as string | undefined
	};
	const notes = (risk: string, backup = 'not required') =>
		parseReleaseNotes(
			NOTES.replace('standard', risk).replace(
				'Production backup: not required',
				`Production backup: ${backup}`
			),
			'4.1.0'
		);

	it('deploys a routine release', () => {
		expect(decideDelivery(facts)).toMatchObject({ decision: 'deploy', riskClass: 'standard' });
	});

	it('skips documentation and tooling only, and superseded runs', () => {
		expect(
			decideDelivery({ ...facts, classification: classifyChanges(['docs/a.md']) }).decision
		).toBe('skip');
		expect(decideDelivery({ ...facts, superseded: true }).decision).toBe('skip');
	});

	it('stops without a verified delivery, on unknown paths and on version errors', () => {
		expect(decideDelivery({ ...facts, last: undefined }).decision).toBe('stop');
		expect(
			decideDelivery({ ...facts, classification: classifyChanges(['Makefile']) }).decision
		).toBe('stop');
		expect(decideDelivery({ ...facts, version: { ok: false, reason: 'x' } }).decision).toBe('stop');
		expect(decideDelivery({ ...facts, version: { ok: true, version: '4.0.0' } }).decision).toBe(
			'stop'
		);
		expect(decideDelivery({ ...facts, existingTagCommit: 'c'.repeat(40) }).decision).toBe('stop');
		expect(decideDelivery({ ...facts, notes: { ok: false, reason: 'x' } }).decision).toBe('stop');
	});

	it('does not treat an existing tag on this commit as a delivery', () => {
		expect(decideDelivery({ ...facts, existingTagCommit: SHA }).decision).toBe('deploy');
	});

	it('never lets the declaration lower the minimum class of the changed paths', () => {
		const elevated = classifyChanges(['src/research-store/schema.ts']);
		expect(decideDelivery({ ...facts, classification: elevated }).decision).toBe('stop');
		expect(
			decideDelivery({ ...facts, classification: elevated, notes: notes('elevated') })
		).toMatchObject({ decision: 'deploy', riskClass: 'elevated' });
	});

	it('excludes critical releases from automation', () => {
		expect(decideDelivery({ ...facts, notes: notes('critical') }).decision).toBe('stop');
	});

	it('holds a release that needs a backup until the backup is confirmed for this version', () => {
		const backup = { ...facts, notes: notes('elevated', 'required') };
		expect(decideDelivery(backup).reason).toContain('confirm_backup=4.1.0');
		expect(decideDelivery({ ...backup, confirmBackup: '4.0.9' }).decision).toBe('stop');
		expect(decideDelivery({ ...backup, confirmBackup: '4.1.0' }).decision).toBe('deploy');
	});

	it('verifies the last delivery read-only', () => {
		expect(
			decideDelivery({ ...facts, mode: 'verify', classification: classifyChanges(['Makefile']) })
				.decision
		).toBe('verify');
	});

	it('reconciles only with acknowledged versions and a valid, unpublished release', () => {
		const reconcile = { ...facts, mode: 'reconcile' as const, notes: notes('critical') };
		expect(decideDelivery(reconcile).decision).toBe('stop');
		expect(decideDelivery({ ...reconcile, accepted: `${APP},${STORE}` }).decision).toBe(
			'reconcile'
		);
		expect(
			decideDelivery({
				...reconcile,
				accepted: `${APP},${STORE}`,
				version: { ok: true, version: '4.0.0' }
			}).decision
		).toBe('stop');
	});
});
