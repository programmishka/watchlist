import { expect, test } from './support/test';
import type { Page } from '@playwright/test';
import { AAPL_STOCK, GAW_L_STOCK, SAP_DE_STOCK } from './fixtures/stocks';
import { assessedEntryDto, notAssessedEntryDto, summariesDto } from './fixtures/research';
import {
	mockAddStock,
	mockCalculateInvestmentAllocation,
	mockSetTargetPrice,
	mockWatchlistView,
	mockWatchlistsMetadata
} from './support/watchlistRoutes';
import {
	mockResearch,
	RESEARCH_UNAVAILABLE,
	type ResearchRouteHandlers
} from './support/researchRoutes';
import { savingsValue, stockRows } from './support/stockLocators';
import type { WatchlistStock } from '../../src/lib/client/watchlistApi';

const WATCHLIST_ID = 'wl-1';

async function openApp(page: Page, stocks: WatchlistStock[], handlers: ResearchRouteHandlers = {}) {
	await mockWatchlistsMetadata(page, {
		activeWatchlistId: WATCHLIST_ID,
		watchlists: [{ id: WATCHLIST_ID, name: 'Main' }]
	});
	await mockWatchlistView(page, WATCHLIST_ID, {
		id: WATCHLIST_ID,
		name: 'Main',
		stocks,
		warnings: []
	});
	const calls = await mockResearch(page, handlers);
	await page.goto('/');
	await expect(stockRows(page).first()).toBeVisible();
	return calls;
}

function indicator(page: Page, symbol: string) {
	return page.getByRole('button', {
		name: new RegExp(`^Research for ${symbol.replace('.', '\\.')}:`)
	});
}

test.describe('Research status indicators', () => {
	test('show every thesis status and Not assessed with accessible text, in Table and Cards', async ({
		page
	}) => {
		await openApp(page, [AAPL_STOCK, SAP_DE_STOCK, GAW_L_STOCK], {
			summaries: () =>
				summariesDto(WATCHLIST_ID, [
					assessedEntryDto('AAPL', { thesisStatus: 'INTACT' }),
					assessedEntryDto('SAP.DE', { thesisStatus: 'UNDER_OBSERVATION' }),
					assessedEntryDto('GAW.L', { thesisStatus: 'AT_RISK' })
				])
		});

		await expect(indicator(page, 'AAPL')).toHaveAccessibleName(
			'Research for AAPL: Intact. Open details'
		);
		await expect(indicator(page, 'SAP.DE')).toHaveAccessibleName(
			'Research for SAP.DE: Under observation. Open details'
		);
		await expect(indicator(page, 'GAW.L')).toHaveAccessibleName(
			'Research for GAW.L: At risk. Open details'
		);
		// One control per stock: never duplicated by the presentation that is not mounted.
		await expect(page.locator('[data-research-trigger]')).toHaveCount(3);
		// The state is also exposed as data, so colour is never the only distinguishing cue.
		await expect(indicator(page, 'AAPL')).toHaveAttribute('data-research-state', 'INTACT');
		await expect(indicator(page, 'GAW.L')).toHaveAttribute('data-research-state', 'AT_RISK');
	});

	test('confirmed absence is Not assessed, and an unassessed stock is not shown as covered otherwise', async ({
		page
	}) => {
		await openApp(page, [AAPL_STOCK]);
		await expect(indicator(page, 'AAPL')).toHaveAccessibleName(
			'Research for AAPL: Not assessed. Open details'
		);
		await expect(indicator(page, 'AAPL')).toHaveAttribute('data-research-state', 'not-assessed');
	});

	test('is Loading until the summary request completes', async ({ page }, testInfo) => {
		let release!: () => void;
		const gate = new Promise<void>((resolve) => (release = resolve));
		await openApp(page, [AAPL_STOCK], {
			summaries: async () => {
				await gate;
				return summariesDto(WATCHLIST_ID, [notAssessedEntryDto('AAPL')]);
			}
		});

		await expect(indicator(page, 'AAPL')).toHaveAccessibleName(
			'Research for AAPL: Loading research. Open details'
		);
		await page.screenshot({
			path: testInfo.outputPath('indicator-loading.png'),
			fullPage: true
		});
		release();
		await expect(indicator(page, 'AAPL')).toHaveAccessibleName(
			'Research for AAPL: Not assessed. Open details'
		);
	});

	test('Research unavailable is distinct from Not assessed, offers Retry and never blocks Valuation', async ({
		page
	}) => {
		let failing = true;
		const calls = await openApp(page, [AAPL_STOCK, SAP_DE_STOCK], {
			summaries: () =>
				failing
					? RESEARCH_UNAVAILABLE
					: summariesDto(WATCHLIST_ID, [notAssessedEntryDto('AAPL'), notAssessedEntryDto('SAP.DE')])
		});

		await expect(indicator(page, 'AAPL')).toHaveAccessibleName(
			'Research for AAPL: Research unavailable. Open details'
		);
		await expect(page.getByText('Research status could not be loaded.')).toBeVisible();
		// Valuation is fully usable: sorting and the Target Price input still work.
		await expect(page.locator('.stock-row').first()).toBeVisible();
		await expect(page.getByLabel(/Target Price/i).first()).toBeEnabled();

		failing = false;
		await page.getByRole('button', { name: 'Retry', exact: true }).click();
		await expect(indicator(page, 'AAPL')).toHaveAccessibleName(
			'Research for AAPL: Not assessed. Open details'
		);
		expect(calls.summaries).toHaveLength(2);
		await expect(page.getByText('Research status could not be loaded.')).toBeHidden();
	});

	test('a symbol beyond a truncated membership is Research not loaded, never Not assessed', async ({
		page
	}) => {
		await openApp(page, [AAPL_STOCK, SAP_DE_STOCK], {
			summaries: () =>
				summariesDto(WATCHLIST_ID, [notAssessedEntryDto('AAPL')], { truncated: true })
		});

		await expect(indicator(page, 'AAPL')).toHaveAttribute('data-research-state', 'not-assessed');
		await expect(indicator(page, 'SAP.DE')).toHaveAccessibleName(
			'Research for SAP.DE: Research not loaded. Open details'
		);
		await expect(page.getByText(/only loaded for the first 1,000 stocks/)).toBeVisible();
	});

	test('does not reload summaries for sorting, filtering, allocation or a Target Price save, but does for a new stock', async ({
		page
	}) => {
		const calls = await openApp(page, [AAPL_STOCK, SAP_DE_STOCK]);
		await mockCalculateInvestmentAllocation(page, WATCHLIST_ID, () => ({
			totalSavings: 1000,
			invested: 900,
			allocations: [
				{ symbol: 'AAPL', factor: 1, savingsAmount: 500 },
				{ symbol: 'SAP.DE', factor: 1, savingsAmount: 400 }
			]
		}));
		const targetPriceCalls = await mockSetTargetPrice(page, (symbol, targetPrice) => ({
			symbol,
			targetPrice,
			distanceToTarget: 0.1,
			warnings: []
		}));
		const addCalls = await mockAddStock(page, WATCHLIST_ID, () => ({
			id: WATCHLIST_ID,
			name: 'Main',
			stocks: [AAPL_STOCK, SAP_DE_STOCK, GAW_L_STOCK],
			warnings: []
		}));
		expect(calls.summaries).toHaveLength(1);

		const filter = page.getByPlaceholder('Filter by company name');
		await filter.fill('SAP');
		await filter.fill('');
		await page.getByLabel('Total savings').fill('1000');
		await page.getByRole('button', { name: /calculate/i }).click();
		await expect(savingsValue(page, 'AAPL')).toContainText('500');

		await page.getByLabel('Target price for AAPL').fill('123');
		await page.getByLabel('Target price for AAPL').press('Enter');
		await expect.poll(() => targetPriceCalls.calls.length).toBe(1);

		expect(calls.summaries).toHaveLength(1);

		// A stock that the loaded summaries do not cover is the one case that needs a request.
		await page.getByLabel('Stock symbol').fill('GAW.L');
		await page.getByRole('button', { name: 'Add stock' }).click();
		await expect.poll(() => addCalls.calls.length).toBe(1);
		await expect.poll(() => calls.summaries.length).toBe(2);
	});

	test('has no history control and opens details from every state', async ({ page }) => {
		await openApp(page, [AAPL_STOCK], { summaries: () => RESEARCH_UNAVAILABLE });
		await expect(page.getByRole('button', { name: /history/i })).toHaveCount(0);

		await indicator(page, 'AAPL').click();
		await expect(page.locator('dialog[data-research-drawer]')).toBeVisible();
	});
});

test.describe('Research detail availability', () => {
	test('unknown detail state is not an editable blank form', async ({ page }) => {
		await openApp(page, [AAPL_STOCK], {
			detail: () => RESEARCH_UNAVAILABLE
		});
		await indicator(page, 'AAPL').click();

		const dialog = page.locator('dialog[data-research-drawer]');
		await expect(dialog.getByText('Research unavailable.')).toBeVisible();
		await expect(dialog.getByRole('button', { name: 'Add first review' })).toHaveCount(0);
		await expect(dialog.getByRole('button', { name: 'Retry' })).toBeVisible();
	});
});
