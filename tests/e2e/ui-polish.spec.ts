import { expect, test } from './support/test';
import type { Page } from '@playwright/test';
import { AAPL_STOCK, GAW_L_STOCK, SAP_DE_STOCK, UNKNOWN_STOCK } from './fixtures/stocks';
import {
	mockAddStock,
	mockCalculateInvestmentAllocation,
	mockWatchlistView,
	mockWatchlistsMetadata
} from './support/watchlistRoutes';
import { distanceValue, savingsValue, stockRows } from './support/stockLocators';

/**
 * TASK-025 §45: cross-feature UI-state regression coverage that does not
 * naturally belong to one existing feature spec. This intentionally does not
 * duplicate the focused feature specs (watchlist-tabs, stock-management,
 * target-price, investment-allocation, watchlist-filtering/sorting,
 * responsive-layout) which remain the primary behavioral suite.
 */

const WATCHLIST_ID = 'wl-1';
const OTHER_WATCHLIST_ID = 'wl-2';
const STOCKS = [SAP_DE_STOCK, AAPL_STOCK, GAW_L_STOCK, UNKNOWN_STOCK];

async function mockPopulatedApplication(page: Page): Promise<void> {
	await mockWatchlistsMetadata(page, {
		activeWatchlistId: WATCHLIST_ID,
		watchlists: [
			{ id: WATCHLIST_ID, name: 'Main' },
			{ id: OTHER_WATCHLIST_ID, name: 'Dividend' }
		]
	});
	await mockWatchlistView(page, WATCHLIST_ID, {
		id: WATCHLIST_ID,
		name: 'Main',
		stocks: STOCKS,
		warnings: []
	});
}

function pageOverflowsHorizontally(page: Page): Promise<boolean> {
	return page.evaluate(
		() => document.documentElement.scrollWidth > document.documentElement.clientWidth
	);
}

test.describe('UI polish: complete populated page', () => {
	test('renders every V1 region together and reflects a calculated allocation', async ({
		page
	}) => {
		await mockPopulatedApplication(page);
		await mockCalculateInvestmentAllocation(page, WATCHLIST_ID, (totalSavings) => ({
			totalSavings,
			invested: 997,
			allocations: [
				{ symbol: 'SAP.DE', factor: 0.83, savingsAmount: 550 },
				{ symbol: 'AAPL', factor: 1, savingsAmount: 300 },
				{ symbol: 'GAW.L', factor: 1.05, savingsAmount: 147 },
				{ symbol: 'UNKNOWN', factor: 0, savingsAmount: 0 }
			]
		}));

		await page.goto('/');

		// Application shell / navigation / content hierarchy.
		await expect(page.getByRole('heading', { name: 'Watchlist', level: 1 })).toBeVisible();
		await expect(page.getByRole('tablist')).toBeVisible();
		await expect(page.getByRole('tab', { name: 'Main' })).toHaveAttribute('aria-selected', 'true');
		// The second watchlist may be a direct tab (desktop) or in the
		// responsive overflow menu (mobile, TASK-035); either way it must not
		// be the selected tab.
		await expect(page.getByRole('tab', { name: 'Dividend', selected: true })).toHaveCount(0);
		// The active tab is the sole workspace identification (TASK-034 §71):
		// no standalone heading duplicates the active Watchlist's name.
		await expect(page.getByRole('heading', { name: 'Main', level: 2 })).toHaveCount(0);

		// Watchlist management controls.
		await expect(page.getByLabel('Watchlist name')).toBeVisible();
		await expect(page.getByRole('button', { name: 'Add watchlist' })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Remove watchlist "Main"' })).toBeEnabled();

		// Stock management + filter controls.
		await expect(page.getByLabel('Stock symbol')).toBeVisible();
		await expect(page.getByLabel('Filter by company name')).toBeVisible();

		// Investment allocation controls, before calculation.
		await expect(page.getByLabel('Total savings')).toBeVisible();
		await expect(
			page.getByRole('button', { name: 'Calculate investment allocation' })
		).toBeVisible();
		await expect(page.getByText('Allocated savings:')).toHaveCount(0);

		await page.getByLabel('Total savings').fill('1000');
		await page.getByRole('button', { name: 'Calculate investment allocation' }).click();
		await expect(page.getByText('Allocated savings: €997')).toBeVisible();

		// Stock content: positive distance, negative distance, and a
		// calculated (non-placeholder) savings amount coexist with a
		// pre-calculation placeholder for a stock the allocation omitted.
		await expect(stockRows(page)).toHaveCount(4);

		await expect(distanceValue(page, 'SAP.DE')).toContainText('%');
		await expect(distanceValue(page, 'SAP.DE')).not.toContainText('-');
		await expect(savingsValue(page, 'SAP.DE')).toContainText('550');

		await expect(distanceValue(page, 'GAW.L')).toContainText('-');

		// Stock counts.
		await expect(page.getByText('4 stocks')).toBeVisible();
	});
});

test.describe('UI polish: warnings vs errors', () => {
	test('a data warning and a mutation error are semantically and visually distinct', async ({
		page
	}) => {
		await mockWatchlistsMetadata(page, {
			activeWatchlistId: WATCHLIST_ID,
			watchlists: [{ id: WATCHLIST_ID, name: 'Main' }]
		});
		await mockWatchlistView(page, WATCHLIST_ID, {
			id: WATCHLIST_ID,
			name: 'Main',
			stocks: [AAPL_STOCK],
			warnings: [
				{
					code: 'FX_PROVIDER_UNAVAILABLE',
					message: 'Currency conversion is currently unavailable.'
				}
			]
		});
		await mockAddStock(page, WATCHLIST_ID, () => ({
			status: 404,
			body: { error: { code: 'UNKNOWN_STOCK_SYMBOL', message: 'The symbol could not be found.' } }
		}));

		await page.goto('/');

		// Warning: visible, associated with a non-assertive live region, not
		// an `alert`, and remains alongside otherwise-usable content.
		const warning = page.getByText('Currency conversion is currently unavailable.');
		await expect(warning).toBeVisible();
		await expect(warning).toHaveAttribute('role', 'status');
		await expect(page.getByText('AAPL')).toBeVisible();
		await expect(page.getByRole('alert')).toHaveCount(0);

		// Error: triggered by a failing mutation, uses `role="alert"`, and is
		// visually distinguished from the warning above (different class).
		await page.getByLabel('Stock symbol').fill('BOGUS');
		await page.getByRole('button', { name: 'Add stock' }).click();

		const error = page.getByRole('alert');
		await expect(error).toContainText('The symbol could not be found.');
		await expect(warning).toHaveAttribute('role', 'status');

		const warningClass = await warning.getAttribute('class');
		const errorClass = await error.getAttribute('class');
		expect(warningClass).not.toEqual(errorClass);
		expect(warningClass).toContain('status-warning');
		expect(errorClass).toContain('status-error');
	});

	test('partially retrieved market data shows a warning, keeps every stock and refuses an allocation (TASK-074)', async ({
		page
	}) => {
		await mockWatchlistsMetadata(page, {
			activeWatchlistId: WATCHLIST_ID,
			watchlists: [{ id: WATCHLIST_ID, name: 'Main' }]
		});
		await mockWatchlistView(page, WATCHLIST_ID, {
			id: WATCHLIST_ID,
			name: 'Main',
			// UNKNOWN stands for a stock whose batch request failed: values unavailable.
			stocks: [SAP_DE_STOCK, UNKNOWN_STOCK],
			warnings: [
				{
					code: 'MARKET_DATA_UNAVAILABLE',
					message: 'Current market data is temporarily unavailable.'
				}
			]
		});
		await mockCalculateInvestmentAllocation(page, WATCHLIST_ID, () => ({
			status: 503,
			body: {
				error: { code: 'MARKET_DATA_UNAVAILABLE', message: 'Market data is currently unavailable.' }
			}
		}));

		await page.goto('/');

		const warning = page.getByText('Current market data is temporarily unavailable.');
		await expect(warning).toBeVisible();
		await expect(warning).toHaveAttribute('role', 'status');
		await expect(stockRows(page)).toHaveCount(2);
		await expect(distanceValue(page, 'SAP.DE')).toContainText('%');
		await expect(distanceValue(page, 'UNKNOWN')).toHaveText('—');
		await expect(page.getByRole('alert')).toHaveCount(0);

		await page.getByLabel('Total savings').fill('1000');
		await page.getByRole('button', { name: 'Calculate investment allocation' }).click();

		await expect(page.getByRole('alert')).toContainText('Market data is currently unavailable.');
		await expect(savingsValue(page, 'SAP.DE')).not.toContainText('€');
	});
});

test.describe('UI polish: error recovery', () => {
	test('a failed stock add error clears after a successful retry', async ({ page }) => {
		await mockWatchlistsMetadata(page, {
			activeWatchlistId: WATCHLIST_ID,
			watchlists: [{ id: WATCHLIST_ID, name: 'Main' }]
		});
		await mockWatchlistView(page, WATCHLIST_ID, {
			id: WATCHLIST_ID,
			name: 'Main',
			stocks: [SAP_DE_STOCK],
			warnings: []
		});

		let shouldFail = true;
		await page.route(new RegExp(`/api/watchlists/${WATCHLIST_ID}/stocks$`), async (route) => {
			if (route.request().method() !== 'POST') {
				await route.fallback();
				return;
			}
			if (shouldFail) {
				await route.fulfill({
					status: 404,
					contentType: 'application/json',
					body: JSON.stringify({
						error: { code: 'UNKNOWN_STOCK_SYMBOL', message: 'The symbol could not be found.' }
					})
				});
				return;
			}
			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({
					id: WATCHLIST_ID,
					name: 'Main',
					stocks: [SAP_DE_STOCK, AAPL_STOCK],
					warnings: []
				})
			});
		});

		await page.goto('/');
		const input = page.getByLabel('Stock symbol');

		await input.fill('BOGUS');
		await page.getByRole('button', { name: 'Add stock' }).click();
		await expect(page.getByRole('alert')).toContainText('The symbol could not be found.');

		shouldFail = false;
		await input.fill('AAPL');
		await page.getByRole('button', { name: 'Add stock' }).click();

		await expect(page.getByText('AAPL')).toBeVisible();
		await expect(page.getByRole('alert')).toHaveCount(0);
		await expect(page.getByText('The symbol could not be found.')).toHaveCount(0);
	});
});

test.describe('UI polish: keyboard smoke flow', () => {
	test('a stock can be added and the filter reached using only the keyboard', async ({ page }) => {
		await mockWatchlistsMetadata(page, {
			activeWatchlistId: WATCHLIST_ID,
			watchlists: [{ id: WATCHLIST_ID, name: 'Main' }]
		});
		await mockWatchlistView(page, WATCHLIST_ID, {
			id: WATCHLIST_ID,
			name: 'Main',
			stocks: [SAP_DE_STOCK],
			warnings: []
		});
		await mockAddStock(page, WATCHLIST_ID, (symbol) => ({
			id: WATCHLIST_ID,
			name: 'Main',
			stocks: [SAP_DE_STOCK, { ...AAPL_STOCK, symbol }],
			warnings: []
		}));

		await page.goto('/');

		const symbolInput = page.getByLabel('Stock symbol');
		await symbolInput.focus();
		await expect(symbolInput).toBeFocused();

		await page.keyboard.type('AAPL');
		await page.keyboard.press('Enter');

		await expect(page.getByText('AAPL')).toBeVisible();

		// Once the mutation settles, Tab continues to move keyboard focus
		// forward through the toolbar (stock mutation, then table presentation,
		// then allocation — TASK-034 §22-23), reaching the filter input and
		// then Total Savings without requiring a pointer.
		await symbolInput.focus();
		await expect(symbolInput).toBeFocused();
		// The Add stock button is disabled once the symbol input is empty
		// again after a successful add, so Tab skips it and reaches the
		// filter input directly.
		await page.keyboard.press('Tab'); // Filter by company name input
		await expect(page.getByLabel('Filter by company name')).toBeFocused();

		await page.keyboard.press('Tab'); // Total savings input
		await expect(page.getByLabel('Total savings')).toBeFocused();
	});
});

test.describe('UI polish: viewport regression', () => {
	test('375px complete page uses Card presentation with no page-level overflow', async ({
		page
	}, testInfo) => {
		test.skip(testInfo.project.name !== 'chromium-mobile', 'mobile-only assertion');

		await mockPopulatedApplication(page);
		await page.goto('/');

		await expect(page.getByRole('tablist')).toBeVisible();
		await expect(page.getByLabel('Stock symbol')).toBeVisible();
		await expect(page.getByLabel('Total savings')).toBeVisible();
		// Below the Table/Card breakpoint (TASK-036 §5-7), Cards replace the
		// table rather than requiring horizontal table scrolling (§62, §131).
		await expect(page.getByRole('table')).toHaveCount(0);
		await expect(stockRows(page)).toHaveCount(4);

		expect(await pageOverflowsHorizontally(page)).toBe(false);
	});

	test('768px complete page uses Card presentation without page-level overflow', async ({
		page
	}, testInfo) => {
		test.skip(testInfo.project.name !== 'chromium-desktop', 'run once, not per-project');
		await page.setViewportSize({ width: 768, height: 1000 });

		await mockPopulatedApplication(page);
		await page.goto('/');

		await expect(page.getByRole('tablist')).toBeVisible();
		await expect(page.getByLabel('Watchlist name')).toBeVisible();
		await expect(page.getByRole('button', { name: 'Remove watchlist "Main"' })).toBeVisible();
		await expect(page.getByLabel('Stock symbol')).toBeVisible();
		await expect(page.getByLabel('Filter by company name')).toBeVisible();
		await expect(page.getByLabel('Total savings')).toBeVisible();
		// 768px is below the empirically selected 1120px breakpoint (TASK-036
		// §5-7): Cards, not the table, are the comfortable presentation here.
		await expect(page.getByRole('table')).toHaveCount(0);
		await expect(stockRows(page)).toHaveCount(4);

		expect(await pageOverflowsHorizontally(page)).toBe(false);
	});

	test('1280px complete page renders coherently', async ({ page }, testInfo) => {
		test.skip(testInfo.project.name !== 'chromium-desktop', 'desktop-only assertion');

		await mockPopulatedApplication(page);
		await page.goto('/');

		await expect(page.getByRole('heading', { name: 'Watchlist', level: 1 })).toBeVisible();
		await expect(page.getByRole('tablist')).toBeVisible();
		await expect(page.getByRole('table')).toBeVisible();
		await expect(page.getByText('4 stocks')).toBeVisible();

		expect(await pageOverflowsHorizontally(page)).toBe(false);
	});

	test('1600px complete page uses the wider desktop workspace and fits the table without horizontal scrolling', async ({
		page
	}, testInfo) => {
		test.skip(testInfo.project.name !== 'chromium-desktop', 'run once, not per-project');
		await page.setViewportSize({ width: 1600, height: 900 });

		await mockPopulatedApplication(page);
		await page.goto('/');

		await expect(page.getByRole('heading', { name: 'Watchlist', level: 1 })).toBeVisible();
		await expect(page.getByRole('tablist')).toBeVisible();
		await expect(page.getByRole('table')).toBeVisible();
		await expect(page.getByText('4 stocks')).toBeVisible();

		expect(await pageOverflowsHorizontally(page)).toBe(false);

		// Key acceptance criterion (TASK-034 §87/§92): the normal deterministic
		// fixture fits the table container at 1600px without horizontal scrolling.
		const { scrollWidth, clientWidth } = await page.evaluate(() => {
			const container = document.querySelector('table')?.parentElement;
			return { scrollWidth: container?.scrollWidth ?? 0, clientWidth: container?.clientWidth ?? 0 };
		});
		expect(scrollWidth).toBeLessThanOrEqual(clientWidth + 1);
	});
});
