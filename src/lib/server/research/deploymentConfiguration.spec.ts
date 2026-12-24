import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOCAL_ONLY_DEFAULT_NAMESPACE, RESEARCH_EU_JURISDICTION } from './researchStorageConfig';

/**
 * Guards on the committed deployment configuration (TASK-049). They verify
 * configuration only: actual deployed exposure of the storage Worker (no
 * workers.dev, preview or route URL) must still be confirmed after deployment
 * (TASK-056, TASK-058).
 */
const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const jsonc = (path: string) =>
	JSON.parse(
		read(path)
			.replace(/^\s*\/\/.*$/gm, '')
			.replace(/\/\*[\s\S]*?\*\//g, '')
	) as Record<string, unknown>;

const store = jsonc('src/research-store/wrangler.jsonc');
const app = jsonc('wrangler.jsonc');

function files(directory: string): string[] {
	return readdirSync(join(root, directory)).flatMap((name) => {
		const path = join(directory, name);
		return statSync(join(root, path)).isDirectory() ? files(path) : [path];
	});
}

describe('storage Worker configuration is private', () => {
	it('has no public surface in configuration', () => {
		expect(store.workers_dev).toBe(false);
		expect(store.preview_urls).toBe(false);
		for (const key of ['routes', 'route', 'custom_domains', 'zone_id', 'site', 'assets']) {
			expect(store, key).not.toHaveProperty(key);
		}
	});

	it('declares one SQLite-backed class, exported by the hand-written entry, with only additive migrations', () => {
		expect(store.name).toBe('watchlist-research-store');
		expect(store.main).toBe('worker.ts');
		expect(store.durable_objects).toEqual({
			bindings: [{ name: 'RESEARCH_STORE', class_name: 'ResearchStore' }]
		});
		expect(store.migrations).toEqual([{ tag: 'v1', new_sqlite_classes: ['ResearchStore'] }]);
		const worker = read('src/research-store/worker.ts');
		expect(worker).toContain("export { ResearchStore } from './ResearchStore'");
		expect(worker).toContain('status: 404');
		// The default handler takes no arguments and exposes nothing.
		expect(worker).toMatch(/fetch\(\): Response/);
	});

	it('declares the mandatory recovery Secrets by name only and no permanent schedule (ADR-017)', () => {
		expect(store.secrets).toEqual({
			required: ['RESEARCH_STORE_RECOVERY_EPOCH', 'RESEARCH_STORE_HOLD']
		});
		expect(store).not.toHaveProperty('vars');
		// An empty list makes every deployment remove a temporary recovery Cron Trigger.
		expect(store.triggers).toEqual({ crons: [] });
		const worker = read('src/research-store/worker.ts');
		expect(worker).toMatch(
			/async scheduled\(_controller, env\): Promise<void> \{\s*await wakeRecoveryTarget\(env\);\s*\}/
		);
	});

	it('shares the compatibility date with the application', () => {
		expect(store.compatibility_date).toBe(app.compatibility_date);
	});
});

describe('application configuration', () => {
	it('binds to the storage Worker by script name and does not own the class or a migration', () => {
		expect(app.durable_objects).toEqual({
			bindings: [{ name: 'RESEARCH_STORE', class_name: 'ResearchStore', script_name: store.name }]
		});
		expect(app).not.toHaveProperty('migrations');
	});

	it('names the EU jurisdiction as a committed, non-secret variable and keeps the Access secrets out of vars', () => {
		expect(app.vars).toEqual({ RESEARCH_STORE_JURISDICTION: RESEARCH_EU_JURISDICTION });
		expect(app.secrets).toEqual({ required: ['ACCESS_TEAM_DOMAIN', 'ACCESS_AUD'] });
	});

	it('keeps Watchlists and Target Prices in KV', () => {
		expect(app.kv_namespaces).toEqual([expect.objectContaining({ binding: 'WATCHLIST_KV' })]);
	});
});

describe('the local-only default-namespace value cannot reach a deployment', () => {
	const deploymentInputs = [
		'wrangler.jsonc',
		'src/research-store/wrangler.jsonc',
		'package.json',
		'scripts/deploy-ordered.mjs',
		'scripts/bundle-research-store.mjs'
	];

	it.each(deploymentInputs)('is absent from %s', (path) => {
		expect(read(path)).not.toContain(LOCAL_ONLY_DEFAULT_NAMESPACE);
	});

	it('appears in source only where it is deliberately handled', () => {
		const allowed = new Set([
			'src/lib/server/research/researchStorageConfig.ts',
			'src/lib/server/research/researchStorageConfig.spec.ts',
			'src/lib/server/research/deploymentConfiguration.spec.ts',
			'scripts/dev.mjs',
			'scripts/dev.spec.ts'
		]);
		const offenders = [...files('src'), ...files('scripts'), ...files('tests')].filter(
			(path) => !allowed.has(path) && read(path).includes(LOCAL_ONLY_DEFAULT_NAMESPACE)
		);
		expect(offenders).toEqual([]);
	});

	it('the deploy and preview npm scripts are wired as documented', () => {
		const scripts = (JSON.parse(read('package.json')) as { scripts: Record<string, string> })
			.scripts;
		expect(scripts.deploy).toBe('node scripts/deploy-ordered.mjs');
		expect(scripts.preview).toBe('node scripts/dev.mjs preview');
		expect(scripts.dev).toBe('node scripts/dev.mjs dev');
		expect(scripts['dev:valuation']).toBe('vite dev');
		expect(scripts.gen).toBe(
			'wrangler types -c wrangler.jsonc -c src/research-store/wrangler.jsonc'
		);
		expect(scripts['test:integration']).toContain('vitest.integration.config.ts');
	});
});

describe('dependency policy', () => {
	it('pins @cloudflare/vitest-plugin exactly and does not use the deprecated pool', () => {
		const manifest = JSON.parse(read('package.json')) as {
			dependencies: Record<string, string>;
			devDependencies: Record<string, string>;
		};
		// Decision O14; the exact pinned version was raised to 1.11.1 by TASK-066 (miniflare advisories).
		expect(manifest.devDependencies['@cloudflare/vitest-plugin']).toBe('1.11.1');
		const all = { ...manifest.dependencies, ...manifest.devDependencies };
		expect(Object.keys(all)).not.toContain('@cloudflare/vitest-pool-workers');
		expect(Object.keys(manifest.dependencies).sort()).toEqual(['jose', 'yahoo-finance2']);
	});
});
