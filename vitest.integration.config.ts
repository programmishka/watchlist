import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * Real `workerd` + SQLite integration suite for the Research storage Worker
 * (TASK-049, ADR-011, decision O14). It is a separate configuration from the
 * unit/application tests so `npm run test` keeps its Node runtime unchanged.
 * Run it with `npm run test:integration`.
 *
 * Two projects:
 *
 * - `storage`: the storage Worker is the test's `main` Worker. Tests reach the
 *   real SQLite-backed Durable Object through real RPC stubs and may run code
 *   inside the object (`runInDurableObject`) for inspection.
 * - `cross-script`: the caller Worker has no Durable Object class; its binding
 *   resolves to the class hosted by the separately bundled storage Worker
 *   (`scripts/bundle-research-store.mjs`, run by `pretest:integration`), as in
 *   the deployed topology.
 */
const compatibilityDate = '2026-09-03';
const bundledStore = './.wrangler/integration/research-store-bundle/worker.js';

const common = {
	expect: { requireAssertions: true },
	testTimeout: 60_000
};

export default defineConfig({
	test: {
		// One deliberate, narrowly scoped exception: the "refuses to start on a newer schema"
		// test makes the object constructor throw, which workerd reports as an uncaught
		// exception. Any other unhandled error still fails the run.
		onUnhandledError(error) {
			if (error.name === 'UnsupportedSchemaVersionError') {
				return false;
			}
		},
		projects: [
			{
				// The Research route modules import SvelteKit aliases; the HTTP-to-storage tests call
				// the real `+server.ts` handlers, so the aliases resolve to the real source and a
				// `dev: true` stub (local namespace; workerd cannot emulate jurisdictions).
				resolve: {
					alias: {
						$lib: fileURLToPath(new URL('./src/lib', import.meta.url)),
						'$app/environment': fileURLToPath(
							new URL('./tests/integration/stubs/appEnvironment.ts', import.meta.url)
						)
					}
				},
				plugins: [
					cloudflareTest({ wrangler: { configPath: './tests/integration/wrangler.jsonc' } })
				],
				test: { ...common, name: 'storage', include: ['tests/integration/**/*.test.ts'] }
			},
			{
				plugins: [
					cloudflareTest({
						wrangler: { configPath: './tests/integration-cross/wrangler.jsonc' },
						miniflare: {
							durableObjects: {
								RESEARCH_STORE: {
									className: 'ResearchStore',
									scriptName: 'watchlist-research-store',
									useSQLite: true
								}
							},
							workers: [
								{
									name: 'watchlist-research-store',
									modules: true,
									scriptPath: bundledStore,
									compatibilityDate,
									durableObjects: {
										RESEARCH_STORE: { className: 'ResearchStore', useSQLite: true }
									}
								}
							]
						}
					})
				],
				test: { ...common, name: 'cross-script', include: ['tests/integration-cross/**/*.test.ts'] }
			}
		]
	}
});
