import { expect, test } from './support/test';
import { answerDiscard } from './support/confirmation';
import type { Locator, Page } from '@playwright/test';
import { AAPL_STOCK, GAW_L_STOCK, SAP_DE_STOCK } from './fixtures/stocks';
import {
	assessedDetailDto,
	assessedEntryDto,
	mutationDto,
	notAssessedEntryDto,
	summariesDto
} from './fixtures/research';
import {
	mockCalculateInvestmentAllocation,
	mockSelectActiveWatchlist,
	mockWatchlistView,
	mockWatchlistsMetadata
} from './support/watchlistRoutes';
import {
	mockResearch,
	RESEARCH_UNAVAILABLE,
	waitForResearchSettled,
	type ResearchRouteHandlers
} from './support/researchRoutes';
import type { WatchlistStock } from '../../src/lib/client/watchlistApi';

/**
 * Research Overview (TASK-052). Every `/api/*` request is intercepted at the
 * browser boundary. The suite runs in both projects (Cards at 375 px, Table at
 * 1280 px); specs that resize the viewport themselves run once, on desktop.
 */

const WATCHLIST_ID = 'wl-1';

const MSFT_STOCK: WatchlistStock = { ...AAPL_STOCK, symbol: 'MSFT', name: 'Microsoft Corporation' };
const LONG_STOCK: WatchlistStock = {
	...SAP_DE_STOCK,
	symbol: 'HEXA-B.ST',
	name: 'Hexagon AB (publ) Long Company Name Holding Group International'
};
const NVDA_STOCK: WatchlistStock = { ...AAPL_STOCK, symbol: 'NVDA', name: 'NVIDIA Corporation' };
const STOCKS = [AAPL_STOCK, SAP_DE_STOCK, GAW_L_STOCK, MSFT_STOCK, LONG_STOCK];

/** AAPL intact, SAP.DE under observation, GAW.L at risk, MSFT not assessed, HEXA-B.ST intact. */
function standardSummaries() {
	return summariesDto(WATCHLIST_ID, [
		assessedEntryDto('AAPL', {
			thesisStatus: 'INTACT',
			reviewFrequency: 'QUARTERLY',
			lastFundamentalReviewDate: '2026-12-01',
			lastReviewedEarningsPeriod: { fiscalYear: 2026, period: 'Q3' },
			nextReviewPeriod: { fiscalYear: 2026, period: 'FY' },
			nextReviewPeriodSource: 'automatic'
		}),
		assessedEntryDto('SAP.DE', {
			thesisStatus: 'UNDER_OBSERVATION',
			reviewFrequency: 'SEMI_ANNUALLY',
			lastFundamentalReviewDate: '2026-06-15',
			lastReviewedEarningsPeriod: { fiscalYear: 2025, period: 'H1' },
			nextReviewPeriod: { fiscalYear: 2026, period: 'H1' },
			nextReviewPeriodSource: 'override'
		}),
		assessedEntryDto('GAW.L', {
			thesisStatus: 'AT_RISK',
			reviewFrequency: 'QUARTERLY',
			lastFundamentalReviewDate: '2026-09-30',
			lastReviewedEarningsPeriod: { fiscalYear: 2026, period: 'Q1' },
			nextReviewPeriod: { fiscalYear: 2026, period: 'Q2' },
			nextReviewPeriodSource: 'automatic'
		}),
		notAssessedEntryDto('MSFT'),
		assessedEntryDto('HEXA-B.ST', {
			thesisStatus: 'INTACT',
			reviewFrequency: undefined,
			lastFundamentalReviewDate: '2026-02-03',
			lastReviewedEarningsPeriod: undefined,
			nextReviewPeriod: undefined,
			nextReviewPeriodSource: undefined
		})
	]);
}

interface OpenOptions {
	stocks?: WatchlistStock[];
	handlers?: ResearchRouteHandlers;
	/** Open the Research view right away (default). */
	research?: boolean;
	/** Wait for the summaries to settle (default); false for specs that hold the response back. */
	settle?: boolean;
}

async function openApp(page: Page, options: OpenOptions = {}) {
	const stocks = options.stocks ?? STOCKS;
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
	const calls = await mockResearch(page, { summaries: standardSummaries, ...options.handlers });
	await page.goto('/');
	if (stocks.length > 0 && options.settle !== false) {
		await waitForResearchSettled(page);
	}
	if (options.research !== false) {
		await showResearch(page);
	}
	return calls;
}

async function showResearch(page: Page) {
	await page.getByRole('radio', { name: 'Research' }).check();
	await expect(dashboard(page)).toBeVisible();
}

async function showValuation(page: Page) {
	await page.getByRole('radio', { name: 'Valuation' }).check();
	await expect(dashboard(page)).toBeHidden();
}

function dashboard(page: Page): Locator {
	return page.getByRole('region', { name: 'Research status overview' });
}

function tile(page: Page, label: string): Locator {
	return dashboard(page).getByRole('button', { name: new RegExp(`^${label}:`) });
}

function statusSelect(page: Page): Locator {
	return page.getByLabel('Thesis status', { exact: true });
}

function nameFilter(page: Page): Locator {
	return page.getByLabel('Filter by company name');
}

function researchRows(page: Page): Locator {
	return page.locator('.research-row');
}

/** The symbols of the rendered Research rows, in display order. */
async function rowSymbols(page: Page): Promise<string[]> {
	await researchRows(page).first().waitFor();
	return researchRows(page).evaluateAll((rows) =>
		rows.map((row) => (row as HTMLElement).dataset.symbol ?? '')
	);
}

async function isTableMode(page: Page): Promise<boolean> {
	return (
		(await page
			.locator('.research-row')
			.first()
			.evaluate((el) => el.tagName)) === 'TR'
	);
}

/**
 * Sorts by a column in whichever presentation is mounted (sortable headers in the Table, the
 * labelled selector and direction button in Cards) and ensures the requested direction.
 */
async function sortBy(page: Page, column: string, direction: 'asc' | 'desc' = 'asc') {
	if (await isTableMode(page)) {
		const header = page.getByRole('columnheader', { name: `Sort by ${column}`, exact: true });
		const button = header.getByRole('button');
		if ((await header.getAttribute('aria-sort')) === 'none') {
			await button.click();
		}
		const wanted = direction === 'asc' ? 'ascending' : 'descending';
		if ((await header.getAttribute('aria-sort')) !== wanted) {
			await button.click();
		}
		await expect(header).toHaveAttribute('aria-sort', wanted);
	} else {
		const select = page.getByLabel('Sort by', { exact: true });
		if (
			(await select.inputValue()) !==
			(await select.locator('option', { hasText: column }).getAttribute('value'))
		) {
			await select.selectOption({ label: column });
		}
		const wanted = direction === 'asc' ? 'ascending' : 'descending';
		const button = page.getByRole('button', { name: /^Sort direction/ });
		if (!((await button.getAttribute('aria-label')) ?? '').endsWith(wanted)) {
			await button.click();
		}
		await expect(button).toHaveAccessibleName(`Sort direction: ${wanted}`);
	}
}

/** Selects the Watchlist named Second: a direct tab where there is room, otherwise the overflow list. */
async function switchToSecondWatchlist(page: Page) {
	const tab = page.getByRole('tab', { name: 'Second' });
	if ((await tab.count()) > 0) {
		await tab.click();
		return;
	}
	await page.getByRole('button', { name: /^More|^Watchlists/ }).click();
	await page.getByRole('button', { name: 'Second', exact: true }).click();
}

function trackApiRequests(page: Page): string[] {
	const requests: string[] = [];
	page.on('request', (request) => {
		if (request.url().includes('/api/')) {
			requests.push(`${request.method()} ${new URL(request.url()).pathname}`);
		}
	});
	return requests;
}

async function noHorizontalOverflow(page: Page) {
	const overflow = await page.evaluate(() => {
		const container = document.querySelector('.table-container');
		return {
			page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
			container: container ? container.scrollWidth - container.clientWidth : 0
		};
	});
	expect(overflow).toEqual({ page: 0, container: 0 });
}

test.describe('View navigation', () => {
	test('Valuation is the default and both views expose their selected state', async ({ page }) => {
		await openApp(page, { research: false });

		const valuation = page.getByRole('radio', { name: 'Valuation' });
		const research = page.getByRole('radio', { name: 'Research' });
		await expect(valuation).toBeChecked();
		await expect(research).not.toBeChecked();
		await expect(page.getByLabel('Filter by company name')).toBeVisible();
		await expect(page.getByLabel('Stock symbol')).toBeVisible();
		await expect(page.locator('.stock-row')).toHaveCount(5);
		await expect(dashboard(page)).toHaveCount(0);

		await showResearch(page);
		await expect(research).toBeChecked();
		await expect(valuation).not.toBeChecked();
		// Valuation's toolbar, stock management and allocation are not duplicated in Research.
		await expect(page.getByLabel('Stock symbol')).toHaveCount(0);
		await expect(page.getByLabel('Total savings')).toHaveCount(0);
		await expect(page.locator('.stock-row')).toHaveCount(0);
		await expect(researchRows(page)).toHaveCount(5);

		await showValuation(page);
		await expect(page.getByLabel('Stock symbol')).toBeVisible();
		await expect(researchRows(page)).toHaveCount(0);
	});

	test('the switch sits below the Watchlist navigation and is keyboard operable', async ({
		page
	}) => {
		await openApp(page, { research: false });
		const bar = page.getByRole('region', { name: 'Watchlist management' });
		const group = page.getByRole('group', { name: 'View' });
		const barBox = await bar.boundingBox();
		const groupBox = await group.boundingBox();
		expect(groupBox!.y).toBeGreaterThanOrEqual(barBox!.y + barBox!.height);

		await page.getByRole('radio', { name: 'Valuation' }).focus();
		await page.keyboard.press('ArrowRight');
		await expect(page.getByRole('radio', { name: 'Research' })).toBeChecked();
		await expect(dashboard(page)).toBeVisible();
		await expect(page.getByRole('radio', { name: 'Research' })).toBeFocused();
		const outline = await page
			.getByRole('radio', { name: 'Research' })
			.evaluate((input) => getComputedStyle(input.closest('label')!).outlineStyle);
		expect(outline).toBe('solid');
		await page.keyboard.press('ArrowLeft');
		await expect(page.getByRole('radio', { name: 'Valuation' })).toBeChecked();
	});

	test('preserves Valuation filter, sort and allocation, and Research filter and sort, across switches without requests', async ({
		page
	}) => {
		await mockCalculateInvestmentAllocation(page, WATCHLIST_ID, () => ({
			totalSavings: 1000,
			invested: 997,
			allocations: [
				{ symbol: 'SAP.DE', factor: 1.2, savingsAmount: 427 },
				{ symbol: 'AAPL', factor: 0.8, savingsAmount: 320 },
				{ symbol: 'GAW.L', factor: 0.6, savingsAmount: 250 }
			]
		}));
		const calls = await openApp(page, { research: false });
		const requests = trackApiRequests(page);

		// Valuation state: a company filter and an allocation.
		await page.getByLabel('Filter by company name').fill('s');
		await page.getByLabel('Total savings').fill('1000');
		await page.getByRole('button', { name: 'Calculate investment allocation' }).click();
		await expect(page.locator('.stock-row .savings-value').first()).toBeVisible();
		const valuationRows = await page.locator('.stock-row .symbol').allTextContents();
		const savings = await page.locator('.stock-row .savings-value').allTextContents();
		const baseline = requests.length;

		// Research state: a status tile and a sort.
		await showResearch(page);
		await tile(page, 'Intact').click();
		await sortBy(page, 'Symbol', 'desc');
		expect(await rowSymbols(page)).toEqual(['HEXA-B.ST', 'AAPL']);

		await showValuation(page);
		await expect(page.getByLabel('Filter by company name')).toHaveValue('s');
		await expect(page.getByLabel('Total savings')).toHaveValue('1000');
		expect(await page.locator('.stock-row .symbol').allTextContents()).toEqual(valuationRows);
		expect(await page.locator('.stock-row .savings-value').allTextContents()).toEqual(savings);

		await showResearch(page);
		await expect(tile(page, 'Intact')).toHaveAttribute('aria-pressed', 'true');
		expect(await rowSymbols(page)).toEqual(['HEXA-B.ST', 'AAPL']);

		// Only the allocation POST happened; switching, filtering and sorting add nothing.
		expect(requests.slice(baseline)).toEqual([]);
		expect(requests.filter((request) => request.includes('research-summaries'))).toEqual([]);
		expect(calls.summaries).toHaveLength(1);
		expect(calls.detail).toHaveLength(0);
	});
});

test.describe('Dashboard', () => {
	test('counts the complete membership in the fixed tile order', async ({ page }) => {
		await openApp(page);
		const tiles = dashboard(page).getByRole('button');
		await expect(tiles).toHaveCount(4);
		await expect(tiles.nth(0)).toHaveAccessibleName('Intact: 2 stocks');
		await expect(tiles.nth(1)).toHaveAccessibleName('Under observation: 1 stock');
		await expect(tiles.nth(2)).toHaveAccessibleName('At risk: 1 stock');
		await expect(tiles.nth(3)).toHaveAccessibleName('Not assessed: 1 stock');
		// Complete coverage: no coverage line.
		await expect(dashboard(page).locator('.coverage')).toHaveCount(0);
		await expect(page.getByText('Total: 5 stocks', { exact: true })).toBeVisible();
	});

	test('tiles and the status dropdown share one state; the selected tile toggles back to All', async ({
		page
	}) => {
		await openApp(page);

		await tile(page, 'At risk').click();
		await expect(tile(page, 'At risk')).toHaveAttribute('aria-pressed', 'true');
		await expect(tile(page, 'Intact')).toHaveAttribute('aria-pressed', 'false');
		await expect(statusSelect(page)).toHaveValue('at-risk');
		expect(await rowSymbols(page)).toEqual(['GAW.L']);
		// The counts describe the full membership, not the filtered rows.
		await expect(tile(page, 'Intact')).toHaveAccessibleName('Intact: 2 stocks');
		await expect(page.getByText('Total: 5 stocks · Filtered: 1 stock')).toBeVisible();

		await statusSelect(page).selectOption('intact');
		await expect(tile(page, 'Intact')).toHaveAttribute('aria-pressed', 'true');
		await expect(tile(page, 'At risk')).toHaveAttribute('aria-pressed', 'false');
		expect(await rowSymbols(page)).toEqual(['AAPL', 'HEXA-B.ST']);

		await tile(page, 'Intact').click();
		await expect(tile(page, 'Intact')).toHaveAttribute('aria-pressed', 'false');
		await expect(statusSelect(page)).toHaveValue('all');
		await expect(researchRows(page)).toHaveCount(5);
	});

	test('tiles are keyboard operable with a visible focus ring and a non-colour selected cue', async ({
		page
	}) => {
		await openApp(page);
		// Reach the tiles by keyboard (a programmatic focus after a mouse click is not focus-visible).
		await page.getByRole('radio', { name: 'Research' }).focus();
		await page.keyboard.press('Tab');
		await page.keyboard.press('Tab');
		await expect(tile(page, 'Under observation')).toBeFocused();
		const outline = await tile(page, 'Under observation').evaluate(
			(button) => getComputedStyle(button).outlineStyle
		);
		expect(outline).toBe('solid');
		await page.keyboard.press('Enter');
		await expect(tile(page, 'Under observation')).toHaveAttribute('aria-pressed', 'true');
		await expect(tile(page, 'Under observation').locator('.tile-selected')).toBeVisible();
		await page.keyboard.press('Space');
		await expect(tile(page, 'Under observation')).toHaveAttribute('aria-pressed', 'false');
	});

	test('combines the company filter and the status filter, and Clear filters restores every row', async ({
		page
	}) => {
		await openApp(page);
		await nameFilter(page).fill('INC');
		expect(await rowSymbols(page)).toEqual(['AAPL']);

		await tile(page, 'At risk').click();
		await expect(page.getByText('No stocks match the current filters.')).toBeVisible();
		await expect(researchRows(page)).toHaveCount(0);
		await expect(page.getByText('Total: 5 stocks · Filtered: 0 stocks')).toBeVisible();
		// The dashboard still counts the whole membership.
		await expect(tile(page, 'Intact')).toHaveAccessibleName('Intact: 2 stocks');

		await page.getByRole('button', { name: 'Clear filters' }).click();
		await expect(researchRows(page)).toHaveCount(5);
		await expect(nameFilter(page)).toHaveValue('');
		await expect(statusSelect(page)).toHaveValue('all');
		await expect(page.getByRole('button', { name: 'Clear filters' })).toHaveCount(0);
		await expect(page.getByText('Total: 5 stocks', { exact: true })).toBeVisible();
	});
});

test.describe('Overview content', () => {
	test('shows the summary fields, preserves reported period labels and never shows a calendar due date', async ({
		page
	}) => {
		await openApp(page);
		const aapl = researchRows(page).filter({ hasText: 'AAPL' });
		await expect(aapl).toContainText('Apple Inc.');
		await expect(aapl).toContainText('Intact');
		await expect(aapl).toContainText('Q3 FY2026');
		await expect(aapl).toContainText('Quarterly');
		await expect(aapl.locator('.next-period')).toHaveText('FY2026');
		await expect(aapl).toContainText('Automatic schedule');

		const sap = researchRows(page).filter({ hasText: 'SAP.DE' });
		await expect(sap).toContainText('H1 FY2025');
		await expect(sap).toContainText('Semi-annually');
		await expect(sap.locator('.next-period')).toHaveText('H1 FY2026');
		await expect(sap).toContainText('Manual schedule');

		// A confirmed absence is worded; unknown data is the placeholder.
		const hexa = researchRows(page).filter({ hasText: 'HEXA-B.ST' });
		await expect(hexa.locator('.next-period')).toHaveText('Not scheduled');
		await expect(hexa).toContainText('Not set');
		const msft = researchRows(page).filter({ hasText: 'MSFT' });
		await expect(msft).toContainText('Not assessed');
		await expect(msft.locator('.next-period')).toHaveText('—');
		await expect(researchRows(page).filter({ hasText: /overdue|due/i })).toHaveCount(0);
	});

	test('every stock has a keyboard-accessible entry to the existing drawer, including unassessed ones', async ({
		page
	}) => {
		await openApp(page);
		for (const symbol of ['AAPL', 'MSFT']) {
			const trigger = page.locator(`[data-research-trigger][data-symbol="${symbol}"]`);
			await trigger.focus();
			await page.keyboard.press('Enter');
			await expect(page.locator('dialog[data-research-drawer]')).toBeVisible();
			await page.keyboard.press('Escape');
			await expect(page.locator('dialog[data-research-drawer]')).toBeHidden();
			await expect(trigger).toBeFocused();
		}
		// One control per stock: the unmounted presentation adds none.
		await expect(page.locator('[data-research-trigger]')).toHaveCount(5);
	});

	test('a successful save in the drawer updates the status and the counts without a reload', async ({
		page
	}) => {
		const calls = await openApp(page, {
			handlers: {
				detail: (symbol) => ({
					assessed: false as const,
					symbol,
					version: { generation: 'e2e-generation-aaaaaaaa', revision: 1, symbolRevision: 0 }
				}),
				append: () =>
					mutationDto(
						assessedDetailDto('MSFT', {
							symbolRevision: 8,
							summary: { thesisStatus: 'AT_RISK' },
							review: { thesisStatus: 'AT_RISK' }
						})
					)
			}
		});
		await expect(tile(page, 'Not assessed')).toHaveAccessibleName('Not assessed: 1 stock');

		await page.locator('[data-research-trigger][data-symbol="MSFT"]').click();
		const dialog = page.locator('dialog[data-research-drawer]');
		await dialog.getByRole('button', { name: 'Add first review' }).click();
		await dialog.locator('#rf-period').selectOption('Q4');
		await dialog.locator('#rf-fiscalYear').selectOption('2026');
		await dialog.getByRole('radio', { name: 'At risk', exact: true }).check();
		await dialog.getByRole('button', { name: 'Save review' }).click();
		await expect(dialog.getByTestId('research-feedback')).toBeVisible();

		await expect(tile(page, 'At risk')).toHaveAccessibleName('At risk: 2 stocks');
		await expect(tile(page, 'Not assessed')).toHaveAccessibleName('Not assessed: 0 stocks');
		expect(calls.summaries).toHaveLength(1);
		await page.keyboard.press('Escape');
		await expect(
			researchRows(page).filter({ hasText: 'MSFT' }).locator('[data-research-trigger]')
		).toHaveAttribute('data-research-state', 'AT_RISK');
	});
});

test.describe('Sorting', () => {
	test('sorts by name ascending by default and by each semantic column in both directions', async ({
		page
	}) => {
		await openApp(page);
		// Apple, Games Workshop, Hexagon, Microsoft, SAP.
		expect(await rowSymbols(page)).toEqual(['AAPL', 'GAW.L', 'HEXA-B.ST', 'MSFT', 'SAP.DE']);

		await sortBy(page, 'Thesis status');
		// At risk, Under observation, Intact (Apple, Hexagon in their current order), Not assessed.
		expect(await rowSymbols(page)).toEqual(['GAW.L', 'SAP.DE', 'AAPL', 'HEXA-B.ST', 'MSFT']);

		await sortBy(page, 'Last review');
		// By canonical date, oldest first; the unassessed stock has none and is last.
		expect(await rowSymbols(page)).toEqual(['HEXA-B.ST', 'SAP.DE', 'GAW.L', 'AAPL', 'MSFT']);
		await sortBy(page, 'Last review', 'desc');
		expect(await rowSymbols(page)).toEqual(['AAPL', 'GAW.L', 'SAP.DE', 'HEXA-B.ST', 'MSFT']);

		await sortBy(page, 'Latest reviewed earnings period');
		// H1 FY2025, Q1 FY2026, Q3 FY2026; stocks without an earnings anchor are last, tied in
		// membership order (MSFT before HEXA-B.ST).
		expect(await rowSymbols(page)).toEqual(['SAP.DE', 'GAW.L', 'AAPL', 'MSFT', 'HEXA-B.ST']);

		await sortBy(page, 'Review frequency');
		// Quarterly (Apple, Games Workshop in membership order), Semi-annually, then no frequency.
		expect(await rowSymbols(page)).toEqual(['AAPL', 'GAW.L', 'SAP.DE', 'MSFT', 'HEXA-B.ST']);

		await sortBy(page, 'Next review period');
		// Q2 FY2026 and H1 FY2026 are the same checkpoint, so they tie in membership order
		// (SAP.DE before GAW.L); then FY2026. Unassessed and unscheduled stocks are last.
		expect(await rowSymbols(page)).toEqual(['SAP.DE', 'GAW.L', 'AAPL', 'MSFT', 'HEXA-B.ST']);
		await sortBy(page, 'Next review period', 'desc');
		expect(await rowSymbols(page)).toEqual(['AAPL', 'SAP.DE', 'GAW.L', 'MSFT', 'HEXA-B.ST']);

		await sortBy(page, 'Symbol', 'desc');
		expect(await rowSymbols(page)).toEqual(['SAP.DE', 'MSFT', 'HEXA-B.ST', 'GAW.L', 'AAPL']);
	});

	test('exposes the sort state accessibly in the mounted presentation', async ({ page }) => {
		await openApp(page);
		if (await isTableMode(page)) {
			const name = page.getByRole('columnheader', { name: /Name/ });
			await expect(name).toHaveAttribute('aria-sort', 'ascending');
			await page.getByRole('button', { name: 'Sort by Name' }).click();
			await expect(name).toHaveAttribute('aria-sort', 'descending');
			await expect(page.getByRole('columnheader')).toHaveCount(7);
		} else {
			await expect(page.getByLabel('Sort by', { exact: true })).toHaveValue('name');
			await expect(page.getByRole('button', { name: 'Sort direction: ascending' })).toBeVisible();
			await page.getByRole('button', { name: 'Sort direction: ascending' }).click();
			await expect(page.getByRole('button', { name: 'Sort direction: descending' })).toBeVisible();
		}
	});
});

test.describe('Coverage and states', () => {
	test('an empty Watchlist has zero counts, no filters and no summary request', async ({
		page
	}) => {
		const calls = await openApp(page, { stocks: [] });
		await expect(page.getByText('This watchlist is empty.')).toBeVisible();
		await expect(tile(page, 'Intact')).toHaveAccessibleName('Intact: 0 stocks');
		await expect(tile(page, 'Not assessed')).toHaveAccessibleName('Not assessed: 0 stocks');
		await expect(page.getByLabel('Filter by company name')).toHaveCount(0);
		expect(calls.summaries).toHaveLength(0);
	});

	test('shows Loading as a technical state, never as Not assessed, then settles', async ({
		page
	}) => {
		let release!: () => void;
		const gate = new Promise<void>((resolve) => (release = resolve));
		await openApp(page, {
			handlers: {
				summaries: async () => {
					await gate;
					return standardSummaries();
				}
			},
			research: false,
			settle: false
		});
		await expect(page.locator('.stock-row').first()).toBeVisible();
		await showResearch(page);

		await expect(dashboard(page).locator('.coverage')).toContainText('5 loading');
		await expect(tile(page, 'Not assessed')).toHaveAccessibleName(
			'Not assessed: count not available'
		);
		await expect(statusSelect(page).locator('option', { hasText: 'Loading research' })).toHaveCount(
			1
		);
		await statusSelect(page).selectOption('loading');
		await expect(researchRows(page)).toHaveCount(5);

		release();
		await expect(dashboard(page).locator('.coverage')).toHaveCount(0);
		await expect(tile(page, 'Not assessed')).toHaveAccessibleName('Not assessed: 1 stock');
		// The technical filter no longer matches anything, and the rows stay discoverable by clearing it.
		await expect(page.getByText('No stocks match the current filters.')).toBeVisible();
		await page.getByRole('button', { name: 'Clear filters' }).click();
		await expect(researchRows(page)).toHaveCount(5);
	});

	test('unavailable Research is not Not assessed, offers Retry, and Valuation stays usable', async ({
		page
	}) => {
		let failing = true;
		const calls = await openApp(page, {
			handlers: { summaries: () => (failing ? RESEARCH_UNAVAILABLE : standardSummaries()) }
		});
		await expect(dashboard(page).locator('.coverage')).toContainText('5 unavailable');
		await expect(tile(page, 'Not assessed')).toHaveAccessibleName(
			'Not assessed: count not available'
		);
		await statusSelect(page).selectOption('unavailable');
		await expect(researchRows(page)).toHaveCount(5);
		await page.getByRole('button', { name: 'Clear filters' }).click();

		failing = false;
		await dashboard(page).getByRole('button', { name: 'Retry' }).click();
		await expect(dashboard(page).locator('.coverage')).toHaveCount(0);
		await expect(tile(page, 'Intact')).toHaveAccessibleName('Intact: 2 stocks');
		expect(calls.summaries).toHaveLength(2);

		await showValuation(page);
		await expect(page.locator('.stock-row')).toHaveCount(5);
		await expect(page.getByLabel(/Target Price/i).first()).toBeEnabled();
	});

	test('a truncated membership is incomplete coverage: uncovered symbols are Research not loaded', async ({
		page
	}) => {
		await openApp(page, {
			handlers: {
				summaries: () =>
					summariesDto(
						WATCHLIST_ID,
						[assessedEntryDto('AAPL', { thesisStatus: 'INTACT' }), notAssessedEntryDto('MSFT')],
						{ truncated: true }
					)
			}
		});
		await expect(dashboard(page).locator('.coverage')).toContainText('3 not loaded');
		await expect(dashboard(page).locator('.coverage')).toContainText('first 1,000 stocks');
		await expect(tile(page, 'Intact')).toHaveAccessibleName('Intact: 1 stock');
		await expect(tile(page, 'Not assessed')).toHaveAccessibleName('Not assessed: 1 stock');
		// The three uncovered stocks are discoverable through the status filter, and are never confirmed.
		await statusSelect(page).selectOption('not-loaded');
		expect(await rowSymbols(page)).toEqual(['GAW.L', 'HEXA-B.ST', 'SAP.DE']);
		await expect(page.getByText('Total: 5 stocks · Filtered: 3 stocks')).toBeVisible();
		await expect(
			page.locator('[data-research-trigger][data-research-state="unknown"]')
		).toHaveCount(3);
	});
});

test.describe('Watchlist transitions', () => {
	test('keep the selected view and reset the Research filters and sort of the new Watchlist', async ({
		page
	}) => {
		await mockWatchlistsMetadata(page, {
			activeWatchlistId: 'wl-1',
			watchlists: [
				{ id: 'wl-1', name: 'Main' },
				{ id: 'wl-2', name: 'Second' }
			]
		});
		await mockWatchlistView(page, 'wl-1', {
			id: 'wl-1',
			name: 'Main',
			stocks: STOCKS,
			warnings: []
		});
		await mockWatchlistView(page, 'wl-2', {
			id: 'wl-2',
			name: 'Second',
			stocks: [MSFT_STOCK, NVDA_STOCK],
			warnings: []
		});
		const selectCalls = await mockSelectActiveWatchlist(page, (watchlistId) => ({
			activeWatchlistId: watchlistId,
			watchlists: [
				{ id: 'wl-1', name: 'Main' },
				{ id: 'wl-2', name: 'Second' }
			]
		}));
		const calls = await mockResearch(page, {
			summaries: (watchlistId) =>
				watchlistId === 'wl-1'
					? standardSummaries()
					: summariesDto('wl-2', [notAssessedEntryDto('MSFT'), notAssessedEntryDto('NVDA')])
		});
		await page.goto('/');
		await waitForResearchSettled(page);
		await showResearch(page);

		await tile(page, 'Intact').click();
		await nameFilter(page).fill('hex');
		await sortBy(page, 'Symbol', 'desc');
		expect(await rowSymbols(page)).toEqual(['HEXA-B.ST']);

		// Switch Watchlist (a tab, or the overflow list on a narrow screen).
		await switchToSecondWatchlist(page);
		await expect(tile(page, 'Not assessed')).toHaveAccessibleName('Not assessed: 2 stocks');
		await expect(page.getByRole('radio', { name: 'Research' })).toBeChecked();
		await expect(nameFilter(page)).toHaveValue('');
		await expect(statusSelect(page)).toHaveValue('all');
		expect(await rowSymbols(page)).toEqual(['MSFT', 'NVDA']);
		expect(selectCalls.calls).toEqual(['wl-2']);
		expect(calls.summaries).toEqual(['wl-1', 'wl-2']);
	});

	test('a failed switch keeps the previous Watchlist, view, filters and sort', async ({ page }) => {
		await mockWatchlistsMetadata(page, {
			activeWatchlistId: 'wl-1',
			watchlists: [
				{ id: 'wl-1', name: 'Main' },
				{ id: 'wl-2', name: 'Second' }
			]
		});
		await mockWatchlistView(page, 'wl-1', {
			id: 'wl-1',
			name: 'Main',
			stocks: STOCKS,
			warnings: []
		});
		await mockSelectActiveWatchlist(page, () => ({
			status: 500,
			body: { error: { code: 'PERSISTENCE_ERROR', message: 'Failed.' } }
		}));
		const calls = await mockResearch(page, { summaries: standardSummaries });
		await page.goto('/');
		await waitForResearchSettled(page);
		await showResearch(page);
		await tile(page, 'At risk').click();

		await switchToSecondWatchlist(page);
		await expect(page.getByText(/Couldn't switch watchlist/)).toBeVisible();
		await expect(tile(page, 'At risk')).toHaveAttribute('aria-pressed', 'true');
		expect(await rowSymbols(page)).toEqual(['GAW.L']);
		expect(calls.summaries).toEqual(['wl-1']);
	});
});

test.describe('Responsive layout (measured)', () => {
	// eslint-disable-next-line no-empty-pattern -- Playwright requires the object-destructuring form even with no fixtures used
	test.beforeEach(({}, testInfo) => {
		test.skip(
			testInfo.project.name !== 'chromium-desktop',
			'resizes the viewport itself; one project is enough'
		);
	});

	/** Measured: the table's 67rem minimum plus the page's 2rem inset is 1104 px. */
	const BREAKPOINT = 1104;

	test('has no horizontal overflow from 375 to 1600 px and switches at the measured breakpoint', async ({
		page
	}) => {
		await page.setViewportSize({ width: 1280, height: 900 });
		await openApp(page);
		const requests = trackApiRequests(page);

		for (const width of [375, 768, 900, 1056, 1103, 1104, 1120, 1280, 1600]) {
			await page.setViewportSize({ width, height: 900 });
			const expected = width >= BREAKPOINT ? 'table' : 'cards';
			await expect(page.locator(expected === 'table' ? 'table' : '.cards-grid')).toBeVisible();
			expect(await isTableMode(page)).toBe(expected === 'table');
			await noHorizontalOverflow(page);
			// Tiles never overflow their container either.
			const tilesOverflow = await dashboard(page)
				.locator('.tiles')
				.evaluate((list) => list.scrollWidth - list.clientWidth);
			expect(tilesOverflow).toBe(0);
		}
		// Resizing makes no request.
		expect(requests).toEqual([]);
	});

	test('keeps long names, long counts and every status readable without overflow', async ({
		page
	}) => {
		const crowded = Array.from({ length: 12 }, (_, index) => ({
			...MSFT_STOCK,
			symbol: `LONGSYM${index}.XYZ`,
			name: `A very long company name that must truncate or wrap gracefully number ${index}`
		}));
		// The widest status label ("Research unavailable") must stay readable too.
		const unavailable = { ...MSFT_STOCK, symbol: 'UNAVAILABLE1', name: 'Unavailable Research Ltd' };
		await page.setViewportSize({ width: BREAKPOINT, height: 900 });
		await openApp(page, {
			stocks: [...STOCKS, ...crowded, unavailable],
			handlers: {
				summaries: () =>
					summariesDto(WATCHLIST_ID, [
						...(standardSummaries().entries ?? []),
						...crowded.map((stock, index) =>
							index % 2
								? notAssessedEntryDto(stock.symbol)
								: assessedEntryDto(stock.symbol, {
										thesisStatus: 'UNDER_OBSERVATION',
										reviewFrequency: 'SEMI_ANNUALLY',
										lastReviewedEarningsPeriod: { fiscalYear: 2026, period: 'Q4' },
										nextReviewPeriod: { fiscalYear: 2027, period: 'H1' },
										nextReviewPeriodSource: 'override'
									})
						),
						{ status: 'UNAVAILABLE', symbol: unavailable.symbol, reason: 'INVALID_SYMBOL' }
					])
			}
		});
		for (const width of [375, BREAKPOINT - 1, BREAKPOINT]) {
			await page.setViewportSize({ width, height: 900 });
			await expect(page.locator(width >= BREAKPOINT ? 'table' : '.cards-grid')).toBeVisible();
			await noHorizontalOverflow(page);
		}
		// Table at the breakpoint: no cell clips its own content except the ellipsised name,
		// including the next review period and schedule lines, which ellipsise on their own.
		await page.setViewportSize({ width: BREAKPOINT, height: 900 });
		await expect(
			researchRows(page).filter({ hasText: unavailable.symbol }).locator('td.status')
		).toContainText('Research unavailable');
		const clipped = await page.evaluate(() =>
			Array.from(
				document.querySelectorAll(
					'.research-row td:not(.name), .research-row .next-period, .research-row .next-schedule'
				)
			)
				.filter((cell) => cell.scrollWidth > cell.clientWidth + 1)
				.map((cell) => cell.className)
		);
		expect(clipped).toEqual([]);
		// The ellipsised name keeps its full text as a tooltip.
		await expect(
			researchRows(page).filter({ hasText: 'HEXA-B.ST' }).locator('td.name')
		).toHaveAttribute('title', LONG_STOCK.name!);
	});

	test('keeps the drawer, its draft and focus when the presentation changes', async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 900 });
		await openApp(page, {
			handlers: {
				detail: (symbol) => assessedDetailDto(symbol)
			}
		});
		const calls = trackApiRequests(page);
		await page.locator('[data-research-trigger][data-symbol="AAPL"]').click();
		const dialog = page.locator('dialog[data-research-drawer]');
		await dialog.getByRole('button', { name: 'Add review' }).click();
		await dialog.locator('#rf-period').selectOption('Q4');
		await dialog.getByRole('radio', { name: 'At risk', exact: true }).check();
		const before = calls.length;

		await page.setViewportSize({ width: 800, height: 900 });
		await expect(page.locator('.cards-grid')).toBeAttached();
		await expect(dialog).toBeVisible();
		await expect(dialog.locator('#rf-period')).toHaveValue('Q4');
		await expect(dialog.getByRole('radio', { name: 'At risk', exact: true })).toBeChecked();
		expect(calls.length).toBe(before);

		await dialog.getByRole('button', { name: 'Cancel' }).click();
		await answerDiscard(page, 'discard');
		await page.keyboard.press('Escape');
		await expect(dialog).toBeHidden();
		await expect(page.locator('[data-research-trigger][data-symbol="AAPL"]')).toBeFocused();
	});
});
