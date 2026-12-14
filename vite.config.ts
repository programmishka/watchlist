import { defineConfig } from 'vitest/config';
import adapter from '@sveltejs/adapter-cloudflare';
import { sveltekit } from '@sveltejs/kit/vite';

export default defineConfig({
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter()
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
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}', 'scripts/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			}
		]
	}
});
