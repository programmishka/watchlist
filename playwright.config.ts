import { defineConfig, devices } from '@playwright/test';

/**
 * Mocked UI E2E suite (TASK-018): `npm run dev` is sufficient because every
 * `/api/*` request used by these tests is intercepted in the browser before
 * it reaches the SvelteKit server, so real Cloudflare Access/KV behavior is
 * never exercised regardless of what `npm run dev` itself provides.
 */
export default defineConfig({
	testDir: './tests/e2e',
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 2 : 0,
	// CI keeps the retries for their first-retry traces, but a test that passes only on a retry
	// (flaky) fails the run, so a retry-assisted pass is never silently green (TASK-062, TASK-064).
	failOnFlakyTests: !!process.env.CI,
	/**
	 * Explicit worker cap (TASK-025 §53-54). TASK-023/024 reported intermittent
	 * failures under high parallel load against the single shared `npm run dev`
	 * webServer. Reproduced on an 8-core machine: 8 workers failed a different
	 * test in 2 of 3 full-suite runs, while 4 workers passed 6 of 6 full-suite
	 * runs. 4 also happens to be Playwright's own CPU-based default here, so
	 * this pins that value explicitly rather than leaving it to vary with the
	 * host's core count (e.g. on CI).
	 */
	workers: 4,
	reporter: [['html', { open: 'never' }]],
	/**
	 * Under CI, Playwright would otherwise record the commit author and committer names and
	 * e-mail addresses and a git diff in the report metadata (fetching the PR base from the
	 * remote to do so). Browser test reports are uploaded as artifacts of a public repository
	 * (TASK-063), so that personal data must stay out. No effect on how tests run.
	 */
	captureGitInfo: { commit: false, diff: false },
	use: {
		baseURL: 'http://localhost:5173',
		trace: 'on-first-retry',
		screenshot: 'only-on-failure'
	},
	projects: [
		{
			name: 'chromium-desktop',
			use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } }
		},
		{
			name: 'chromium-mobile',
			use: {
				...devices['Desktop Chrome'],
				viewport: { width: 375, height: 812 },
				isMobile: true,
				hasTouch: true
			}
		}
	],
	webServer: {
		// Valuation-only development server: every /api/* call is intercepted in the browser,
		// so the storage Worker that `npm run dev` also supervises is not needed here.
		command: 'npm run dev:valuation',
		// No HMR updates or reloads into pages under test (TASK-062; see vite.config.ts). Applies only
		// to a server Playwright starts: a reused, manually started dev server keeps HMR.
		env: { E2E_DISABLE_HMR: '1' },
		url: 'http://localhost:5173',
		reuseExistingServer: !process.env.CI,
		timeout: 30_000
	}
});
