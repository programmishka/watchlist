import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import adapter from '@sveltejs/adapter-cloudflare';
import { sveltekit } from '@sveltejs/kit/vite';
import { DOCUMENT_CSP_DIRECTIVES } from './src/lib/server/api/contentSecurityPolicy';

/** SvelteKit's option type wants mutable source lists; the policy constant stays read-only. */
function copyDirectives<T extends Record<string, readonly string[]>>(
	directives: T
): { -readonly [K in keyof T]: T[K][number][] } {
	return Object.fromEntries(
		Object.entries(directives).map(([name, values]) => [name, [...values]])
	) as { -readonly [K in keyof T]: T[K][number][] };
}

/**
 * The root package version, the single source of the version the application displays
 * (TASK-079). Only this one string is read from the manifest and handed to the bundles below;
 * no other package metadata reaches them.
 */
const packageVersion = (
	JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
		version: string;
	}
).version;

export default defineConfig({
	// Build-time constant for the version display (TASK-079): Vite replaces `__APP_VERSION__` by
	// a string literal in the client and the Worker bundle, in `vite dev`, `vite build` and the
	// Vitest projects that extend this file. No runtime request, no inline script.
	define: {
		__APP_VERSION__: JSON.stringify(packageVersion)
	},
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			// Not under Vitest (TASK-067): the unit tests need no adapter, and adapter-cloudflare 8
			// would start a local platform proxy (workerd and local binding state) for every run.
			adapter: process.env.VITEST ? undefined : adapter(),
			// Enforced Content-Security-Policy for documents (TASK-072, SDI-04); the policy and its
			// rationale are in src/lib/server/api/contentSecurityPolicy.ts.
			csp: {
				mode: 'auto',
				directives: copyDirectives(DOCUMENT_CSP_DIRECTIVES)
			}
		})
	],
	server: {
		// Browser tests only (TASK-062): playwright.config.ts starts this dev server with
		// E2E_DISABLE_HMR=1, so it never pushes HMR updates or full reloads into a page under test.
		// A file-system event during a run (on macOS even a metadata-only one, as observed in a
		// checkout under ~/Documents) otherwise reloaded pages mid-test. Changed modules are still
		// invalidated, so the next navigation loads current code. Unset: Vite's default.
		hmr: process.env.E2E_DISABLE_HMR === '1' ? false : undefined
	},
	test: {
		expect: { requireAssertions: true },
		// `npm run test:coverage` (TASK-064): unit and application tests only. Integration tests on
		// real workerd (vitest.integration.config.ts) and browser tests are not measured.
		coverage: {
			provider: 'v8',
			// Every production module of the unit-test scope, so untested modules report 0 %.
			include: ['src/**/*.{js,ts,svelte}', 'scripts/**/*.{js,mjs,ts}'],
			// Test files are excluded by Vitest itself. Test-support modules are not production code.
			exclude: ['src/**/*.d.ts', 'src/**/*TestFixtures.ts', 'src/**/*TestDoubles.ts'],
			reporter: ['text', 'html']
		},
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					// Route and hook tests supply bindings through this stand-in for the Workers
					// runtime module (TASK-067), as workerd's own `withEnv` does in the integration tests.
					alias: {
						'cloudflare:workers': fileURLToPath(
							new URL(
								'./src/lib/server/composition/cloudflareWorkersTestDoubles.ts',
								import.meta.url
							)
						)
					},
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}', 'scripts/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			}
		]
	}
});
