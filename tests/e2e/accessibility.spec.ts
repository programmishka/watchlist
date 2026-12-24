import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './support/test';
import { AAPL_STOCK, SAP_DE_STOCK } from './fixtures/stocks';
import { assessedDetailDto } from './fixtures/research';
import { mockResearch } from './support/researchRoutes';
import { mockWatchlistView, mockWatchlistsMetadata } from './support/watchlistRoutes';

/**
 * Accessibility semantics regression checks (TASK-075) for the three findings of the TASK-056 B2
 * Lighthouse audit: `aria-required-children` (the Watchlist delete button inside the tablist),
 * `document-title` and `landmark-one-main`. axe runs exactly these rules; the role and structure
 * assertions below are kept alongside it.
 */
const REMEDIATED_RULES = ['aria-required-children', 'document-title', 'landmark-one-main'];

async function remediatedRuleResults(page: Page) {
	const results = await new AxeBuilder({ page }).withRules(REMEDIATED_RULES).analyze();
	return {
		violations: results.violations.map((violation) => ({
			id: violation.id,
			targets: violation.nodes.map((node) => node.target)
		})),
		passed: results.passes.map((pass) => pass.id)
	};
}

async function expectNoRemediatedViolations(page: Page, applicableRules: string[]): Promise<void> {
	const { violations, passed } = await remediatedRuleResults(page);
	expect(violations).toEqual([]);
	// The rule must actually have evaluated a node, not merely been inapplicable.
	expect(passed).toEqual(expect.arrayContaining(applicableRules));
}

async function expectSingleMainLandmark(page: Page): Promise<void> {
	await expect(page.getByRole('main')).toHaveCount(1);
	await expect(page.locator('main')).toHaveCount(1);
	await expect(page.locator('[role="main"]')).toHaveCount(0);
	// The page header stays a banner outside the main landmark.
	await expect(page.getByRole('banner').getByRole('heading', { name: 'Watchlist' })).toBeVisible();
}

/**
 * The open application confirmation dialog (TASK-075): every default axe rule over the dialog,
 * which must be named (`aria-dialog-name`) and use its role legitimately (`aria-allowed-role`).
 */
async function expectAccessibleDialog(page: Page): Promise<void> {
	const results = await new AxeBuilder({ page }).include('[role="alertdialog"]').analyze();
	expect(
		results.violations.map((violation) => ({
			id: violation.id,
			targets: violation.nodes.map((node) => node.target)
		}))
	).toEqual([]);
	expect(results.passes.map((pass) => pass.id)).toEqual(
		expect.arrayContaining(['aria-dialog-name', 'aria-allowed-role', 'button-name'])
	);
}

const THREE_WATCHLISTS = {
	activeWatchlistId: 'wl-2',
	watchlists: [
		{ id: 'wl-1', name: 'Main' },
		{ id: 'wl-2', name: 'Dividend' },
		{ id: 'wl-3', name: 'Tech' }
	]
};

test.describe('Accessibility semantics', () => {
	test('the server-rendered document has the application title, which survives hydration', async ({
		page
	}) => {
		await mockWatchlistsMetadata(page, { watchlists: [] });

		const response = await page.goto('/');
		expect(await response?.text()).toContain('<title>Watchlist</title>');

		await expect(page.getByText('No watchlist has been created yet.')).toBeVisible();
		await expect(page).toHaveTitle('Watchlist');
	});

	test('no watchlists: one main landmark and no remediated-rule violations', async ({ page }) => {
		await mockWatchlistsMetadata(page, { watchlists: [] });

		await page.goto('/');
		await expect(page.getByText('No watchlist has been created yet.')).toBeVisible();

		await expectSingleMainLandmark(page);
		await expect(page.getByRole('main').getByLabel('Watchlist name')).toBeVisible();
		await expectNoRemediatedViolations(page, ['document-title', 'landmark-one-main']);
	});

	test('empty watchlist (the B2 audit state): the tablist owns only tabs while the delete control is present', async ({
		page
	}) => {
		await mockWatchlistsMetadata(page, {
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name: 'Main' }]
		});
		await mockWatchlistView(page, 'wl-1', { id: 'wl-1', name: 'Main', stocks: [], warnings: [] });

		await page.goto('/');
		await expect(page.getByText('This watchlist is empty.')).toBeVisible();

		const tablist = page.getByRole('tablist', { name: 'Watchlists' });
		const deleteButton = page.getByRole('button', { name: 'Remove watchlist "Main"' });
		await expect(deleteButton).toBeVisible();
		await expect(tablist.getByRole('tab')).toHaveCount(1);
		await expect(tablist.getByRole('button')).toHaveCount(0);
		await expect(page.getByRole('tab', { name: 'Main' })).toHaveAttribute('aria-selected', 'true');

		await expectSingleMainLandmark(page);
		await expect(page.getByRole('main').getByRole('tablist')).toHaveCount(1);
		await expectNoRemediatedViolations(page, REMEDIATED_RULES);
	});

	test('populated watchlists: tab names and selection are preserved and the delete control sits beside the active tab', async ({
		page
	}, testInfo) => {
		await mockWatchlistsMetadata(page, THREE_WATCHLISTS);
		await mockWatchlistView(page, 'wl-2', {
			id: 'wl-2',
			name: 'Dividend',
			stocks: [AAPL_STOCK, SAP_DE_STOCK],
			warnings: []
		});

		await page.goto('/');
		await expect(page.getByText('SAP SE')).toBeVisible();

		const tablist = page.getByRole('tablist', { name: 'Watchlists' });
		const activeTab = tablist.getByRole('tab', { name: 'Dividend' });
		const deleteButton = page.getByRole('button', { name: 'Remove watchlist "Dividend"' });
		await expect(activeTab).toHaveAttribute('aria-selected', 'true');
		await expect(deleteButton).toBeVisible();
		await expect(page.getByRole('button', { name: /^Remove watchlist/ })).toHaveCount(1);
		await expect(tablist.getByRole('button')).toHaveCount(0);

		const tabBox = await activeTab.boundingBox();
		const deleteBox = await deleteButton.boundingBox();
		expect(tabBox).not.toBeNull();
		expect(deleteBox).not.toBeNull();
		// Directly right of the active tab, on the same row.
		const gap = deleteBox!.x - (tabBox!.x + tabBox!.width);
		expect(gap).toBeGreaterThanOrEqual(0);
		expect(gap).toBeLessThan(8);
		expect(
			Math.abs(deleteBox!.y + deleteBox!.height / 2 - (tabBox!.y + tabBox!.height / 2))
		).toBeLessThan(2);

		if (testInfo.project.name === 'chromium-desktop') {
			// All three tabs are direct tabs: Main, Dividend (active), Tech, in source order, and
			// the delete control renders between the active tab and the following tab.
			await expect(tablist.getByRole('tab')).toHaveText(['Main', 'Dividend', 'Tech']);
			await expect(tablist.getByRole('tab', { name: 'Main' })).toHaveAttribute(
				'aria-selected',
				'false'
			);
			await expect(tablist.getByRole('tab', { name: 'Tech' })).toHaveAttribute(
				'aria-selected',
				'false'
			);
			const nextBox = await tablist.getByRole('tab', { name: 'Tech' }).boundingBox();
			expect(nextBox!.x).toBeGreaterThanOrEqual(deleteBox!.x + deleteBox!.width);
		} else {
			// Mobile capacity: only the active tab is direct; the others are in the overflow menu.
			await expect(tablist.getByRole('tab')).toHaveText(['Dividend']);
		}

		await expectSingleMainLandmark(page);
		await expectNoRemediatedViolations(page, REMEDIATED_RULES);
	});

	test('the Watchlist deletion confirmation is an accessible alert dialog', async ({ page }) => {
		await mockWatchlistsMetadata(page, THREE_WATCHLISTS);
		await mockWatchlistView(page, 'wl-2', {
			id: 'wl-2',
			name: 'Dividend',
			stocks: [AAPL_STOCK],
			warnings: []
		});

		await page.goto('/');
		await expect(page.getByText('Apple Inc.')).toBeVisible();
		await page.getByRole('button', { name: 'Remove watchlist "Dividend"' }).click();

		const dialog = page.getByRole('alertdialog', { name: 'Delete watchlist?' });
		await expect(dialog).toBeVisible();
		await expectAccessibleDialog(page);
		await expectSingleMainLandmark(page);
	});

	test('the Research discard confirmation is an accessible alert dialog above the Research dialog', async ({
		page
	}) => {
		await mockWatchlistsMetadata(page, {
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name: 'Main' }]
		});
		await mockWatchlistView(page, 'wl-1', {
			id: 'wl-1',
			name: 'Main',
			stocks: [AAPL_STOCK],
			warnings: []
		});
		await mockResearch(page, { detail: (symbol) => assessedDetailDto(symbol) });

		await page.goto('/');
		await page.locator('[data-research-trigger][data-symbol="AAPL"]').click();
		const drawer = page.locator('dialog[data-research-drawer]');
		await drawer.getByRole('button', { name: 'Add review' }).click();
		await drawer.getByLabel('Comment').fill('Unsaved thoughts');
		await drawer.getByRole('button', { name: 'Cancel' }).click();

		await expect(
			page.getByRole('alertdialog', { name: 'Discard your unsaved review?' })
		).toBeVisible();
		await expectAccessibleDialog(page);
	});

	test('the main landmark is present while watchlists load and when loading fails', async ({
		page
	}) => {
		let releaseMetadata: () => void = () => {};
		const metadataHeld = new Promise<void>((resolve) => {
			releaseMetadata = resolve;
		});
		await page.route('**/api/watchlists', async (route) => {
			await metadataHeld;
			await route.fulfill({
				status: 500,
				contentType: 'application/json',
				body: JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: 'Failed to load.' } })
			});
		});

		await page.goto('/');
		await expect(page.getByText('Loading watchlists…')).toBeVisible();
		await expectSingleMainLandmark(page);
		await expect(page.getByRole('main').getByText('Loading watchlists…')).toBeVisible();

		releaseMetadata();
		await expect(page.getByRole('alert')).toBeVisible();
		await expectSingleMainLandmark(page);
		await expect(page.getByRole('main').getByRole('alert')).toBeVisible();
		await expectNoRemediatedViolations(page, ['document-title', 'landmark-one-main']);
	});
});
