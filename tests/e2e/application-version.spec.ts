import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './support/test';
import { AAPL_STOCK, SAP_DE_STOCK } from './fixtures/stocks';
import {
	RESEARCH_UNAVAILABLE,
	mockResearch,
	waitForResearchSettled
} from './support/researchRoutes';
import { mockWatchlistView, mockWatchlistsMetadata } from './support/watchlistRoutes';

/**
 * Application version display (TASK-079). The expected text is derived from the root
 * `package.json`, never hard-coded, so a version bump needs no test change. Every `/api/*` request
 * is intercepted at the browser boundary. The suite runs in both projects (Cards at 375 px, Table
 * at 1280 px).
 */

const PACKAGE_VERSION = (
	JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
		version: string;
	}
).version;
const VERSION_TEXT = `v${PACKAGE_VERSION}`;
const ACCESSIBLE_TEXT = `Application version ${VERSION_TEXT}`;

const WATCHLIST_ID = 'wl-1';
const METADATA = {
	activeWatchlistId: WATCHLIST_ID,
	watchlists: [{ id: WATCHLIST_ID, name: 'Main' }]
};
const VIEW = {
	id: WATCHLIST_ID,
	name: 'Main',
	stocks: [AAPL_STOCK, SAP_DE_STOCK],
	warnings: []
};
const INTERNAL_ERROR = {
	status: 500,
	body: { error: { code: 'INTERNAL_ERROR', message: 'Failed to load.' } }
};

/** The version in the page footer: present once, readable, inert and inside the viewport. */
async function expectVersionDisplayed(page: Page): Promise<void> {
	const footer = page.getByRole('contentinfo');
	await expect(footer).toHaveCount(1);
	await expect(footer).toHaveText(ACCESSIBLE_TEXT);
	// The visible text is the version alone, with a single prefix; the label is for assistive technology.
	const visibleVersion = footer.locator('.app-version span:not(.sr-only)');
	await expect(visibleVersion).toBeVisible();
	await expect(visibleVersion).toHaveText(VERSION_TEXT, { useInnerText: true });
	await expect(footer.locator('.sr-only')).toHaveText('Application version');

	// Non-interactive: no focusable element inside, and nothing in it can take a tab stop.
	await expect(
		footer.locator('a[href], button, input, select, textarea, summary, [tabindex]')
	).toHaveCount(0);
	expect(
		await footer.evaluate((root) =>
			[root, ...root.querySelectorAll('*')].every((node) => (node as HTMLElement).tabIndex < 0)
		)
	).toBe(true);

	// An ordinary block at the end of the page flow: no fixed or sticky region over the content.
	expect(await footer.evaluate((root) => getComputedStyle(root).position)).toBe('static');

	// Fully inside the viewport width, with no horizontal overflow of the page.
	const box = await visibleVersion.boundingBox();
	const viewport = page.viewportSize();
	expect(box).not.toBeNull();
	expect(box!.x).toBeGreaterThanOrEqual(0);
	expect(box!.x + box!.width).toBeLessThanOrEqual(viewport!.width);
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth > document.documentElement.clientWidth
		)
	).toBe(false);

	const results = await new AxeBuilder({ page })
		.include('footer')
		.withRules(['color-contrast'])
		.analyze();
	expect(results.violations).toEqual([]);
	expect(results.passes.map((pass) => pass.id)).toContain('color-contrast');
}

test.describe('Application version', () => {
	test('is part of the server-rendered document, derived from the package version', async ({
		page
	}) => {
		await mockWatchlistsMetadata(page, { watchlists: [] });

		const response = await page.goto('/');
		expect(await response?.text()).toContain(VERSION_TEXT);
		await expect(page.getByText('No watchlist has been created yet.')).toBeVisible();
		await expectVersionDisplayed(page);
	});

	test('is shown with the empty application shell', async ({ page }) => {
		await mockWatchlistsMetadata(page, { watchlists: [] });

		await page.goto('/');

		await expect(page.getByText('No watchlist has been created yet.')).toBeVisible();
		await expectVersionDisplayed(page);
		// Outside the single main landmark, which the accessibility semantics keep intact.
		await expect(page.getByRole('main').getByText(VERSION_TEXT)).toHaveCount(0);
		await expect(page.getByRole('main')).toHaveCount(1);
	});

	test('is shown while the watchlists load and after loading them fails', async ({ page }) => {
		let releaseMetadata!: () => void;
		const metadataHeld = new Promise<void>((resolve) => {
			releaseMetadata = resolve;
		});
		await page.route('**/api/watchlists', async (route) => {
			await metadataHeld;
			await route.fulfill({
				status: INTERNAL_ERROR.status,
				contentType: 'application/json',
				body: JSON.stringify(INTERNAL_ERROR.body)
			});
		});

		await page.goto('/');
		await expect(page.getByText('Loading watchlists…')).toBeVisible();
		await expectVersionDisplayed(page);

		releaseMetadata();
		await expect(page.getByRole('alert')).toBeVisible();
		await expectVersionDisplayed(page);
	});

	test('is shown while a watchlist loads and after loading it fails', async ({ page }) => {
		await mockWatchlistsMetadata(page, METADATA);
		let releaseView!: () => void;
		const viewHeld = new Promise<void>((resolve) => {
			releaseView = resolve;
		});
		await page.route(new RegExp(`/api/watchlists/${WATCHLIST_ID}$`), async (route) => {
			await viewHeld;
			await route.fulfill({
				status: INTERNAL_ERROR.status,
				contentType: 'application/json',
				body: JSON.stringify(INTERNAL_ERROR.body)
			});
		});

		await page.goto('/');
		await expect(page.getByText('Loading watchlist…')).toBeVisible();
		await expectVersionDisplayed(page);

		releaseView();
		await expect(page.getByRole('alert')).toContainText('Failed to load.');
		await expectVersionDisplayed(page);
	});

	test('is shown in the Valuation and the Research workspace and survives switching', async ({
		page
	}) => {
		const apiRequests: string[] = [];
		page.on('request', (request) => {
			const { pathname } = new URL(request.url());
			if (pathname.startsWith('/api/')) {
				apiRequests.push(`${request.method()} ${pathname}`);
			}
		});
		await mockWatchlistsMetadata(page, METADATA);
		await mockWatchlistView(page, WATCHLIST_ID, VIEW);

		await page.goto('/');
		await expect(page.getByText('Total: 2 stocks')).toBeVisible();
		await waitForResearchSettled(page);
		await expectVersionDisplayed(page);

		await page.getByRole('radio', { name: 'Research' }).check();
		await expect(page.getByText('Not assessed').first()).toBeVisible();
		await expectVersionDisplayed(page);

		await page.getByRole('radio', { name: 'Valuation' }).check();
		await expect(page.getByText('Total: 2 stocks')).toBeVisible();
		await expectVersionDisplayed(page);

		// The version adds no request of its own: only the application's ordinary data requests.
		expect(
			[...new Set(apiRequests)].sort(),
			'the only requests are the ordinary Watchlist and Research reads'
		).toEqual([
			`GET /api/watchlists`,
			`GET /api/watchlists/${WATCHLIST_ID}`,
			`GET /api/watchlists/${WATCHLIST_ID}/research-summaries`
		]);
		expect(apiRequests.filter((request) => /version/i.test(request))).toEqual([]);
	});

	test('is shown when Research is unavailable', async ({ page }) => {
		await mockWatchlistsMetadata(page, METADATA);
		await mockWatchlistView(page, WATCHLIST_ID, VIEW);
		await mockResearch(page, { summaries: () => RESEARCH_UNAVAILABLE });

		await page.goto('/');
		await expect(
			page.getByText('Research status could not be loaded. Valuation is not affected.')
		).toBeVisible();
		await expectVersionDisplayed(page);

		await page.getByRole('radio', { name: 'Research' }).check();
		await expectVersionDisplayed(page);
	});
});
