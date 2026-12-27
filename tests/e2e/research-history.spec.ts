import { expect, test } from './support/test';
import { answerDiscard, confirmationDialog } from './support/confirmation';
import type { Locator, Page } from '@playwright/test';
import { AAPL_STOCK, SAP_DE_STOCK } from './fixtures/stocks';
import {
	assessedDetailDto,
	assessedEntryDto,
	historyDto,
	mutationDto,
	notAssessedEntryDto,
	reviewDto,
	reviewListDto,
	summariesDto
} from './fixtures/research';
import { mockWatchlistView, mockWatchlistsMetadata } from './support/watchlistRoutes';
import {
	mockResearch,
	researchError,
	RESEARCH_UNAVAILABLE,
	waitForResearchSettled,
	type ResearchRouteHandlers
} from './support/researchRoutes';
import { stockRows } from './support/stockLocators';
import type { ResearchReviewDto } from '../../src/lib/shared/researchApi';
import type { WatchlistStock } from '../../src/lib/client/watchlistApi';

/**
 * Research history in the detail drawer (TASK-053). Every `/api/*` request is
 * intercepted at the browser boundary with synthetic data. The suite runs in both
 * projects (1280 px and 375 px); the width sweep runs once, on desktop.
 */

const WATCHLIST_ID = 'wl-1';

/** The three reviews of the documented example, newest first; `h-1` is the current review. */
const EXAMPLE_REVIEWS: ResearchReviewDto[] = [
	reviewDto({
		id: 'h-1',
		reviewedAt: '2026-12-13',
		reviewType: 'EARNINGS',
		reportingPeriod: { fiscalYear: 2026, period: 'FY' },
		thesisStatus: 'INTACT',
		reviewFrequency: 'ANNUALLY',
		comment: 'Investment thesis remains intact.',
		monitoringFocus: 'Margins',
		reassessmentTriggers: 'Guidance cut\nDeparture of the CEO',
		effectivePlannedPeriod: { fiscalYear: 2027, period: 'FY' }
	}),
	reviewDto({
		id: 'h-2',
		reviewedAt: '2026-11-24',
		reviewType: 'EVENT_DRIVEN',
		reportingPeriod: undefined,
		thesisStatus: 'UNDER_OBSERVATION',
		reviewFrequency: 'ANNUALLY',
		nextReviewPeriodOverride: { fiscalYear: 2026, period: 'FY' },
		comment: 'Regulatory developments require monitoring.',
		monitoringFocus: undefined,
		reassessmentTriggers: undefined,
		effectivePlannedPeriod: { fiscalYear: 2026, period: 'FY' }
	}),
	reviewDto({
		id: 'h-3',
		reviewedAt: '2026-05-02',
		reviewType: 'EARNINGS',
		reportingPeriod: { fiscalYear: 2026, period: 'Q1' },
		thesisStatus: 'AT_RISK',
		reviewFrequency: undefined,
		comment: undefined,
		monitoringFocus: undefined,
		reassessmentTriggers: undefined,
		effectivePlannedPeriod: undefined
	})
];

function currentDetail(symbol: string, count = 3, symbolRevision = 5, currentId = 'h-1') {
	return assessedDetailDto(symbol, {
		symbolRevision,
		review: { id: currentId },
		summary: { currentReviewId: currentId, reviewCount: count }
	});
}

async function openApp(
	page: Page,
	handlers: ResearchRouteHandlers = {},
	options: { research?: boolean; stocks?: WatchlistStock[] } = {}
) {
	await mockWatchlistsMetadata(page, {
		activeWatchlistId: WATCHLIST_ID,
		watchlists: [{ id: WATCHLIST_ID, name: 'Main' }]
	});
	await mockWatchlistView(page, WATCHLIST_ID, {
		id: WATCHLIST_ID,
		name: 'Main',
		stocks: options.stocks ?? [AAPL_STOCK, SAP_DE_STOCK],
		warnings: []
	});
	const calls = await mockResearch(page, {
		summaries: () =>
			summariesDto(WATCHLIST_ID, [
				assessedEntryDto('AAPL', { currentReviewId: 'h-1', reviewCount: 3 }),
				notAssessedEntryDto('SAP.DE')
			]),
		...handlers
	});
	await page.goto('/');
	await expect(stockRows(page).first()).toBeVisible();
	await waitForResearchSettled(page);
	if (options.research) {
		await page.getByRole('radio', { name: 'Research' }).check();
		await expect(page.getByRole('region', { name: 'Research status overview' })).toBeVisible();
	}
	return calls;
}

function trigger(page: Page, symbol: string): Locator {
	return page.locator(`[data-research-trigger][data-symbol="${symbol}"]`);
}

function drawer(page: Page): Locator {
	return page.locator('dialog[data-research-drawer]');
}

async function openDrawer(page: Page, symbol = 'AAPL'): Promise<Locator> {
	await trigger(page, symbol).click();
	const dialog = drawer(page);
	await expect(dialog).toBeVisible();
	await expect(dialog.getByRole('tablist', { name: 'Research sections' })).toBeVisible();
	return dialog;
}

function historyTab(dialog: Locator): Locator {
	return dialog.getByRole('tab', { name: /^History/ });
}

function currentTab(dialog: Locator): Locator {
	return dialog.getByRole('tab', { name: 'Current review' });
}

function entries(dialog: Locator): Locator {
	return dialog.getByTestId('research-history-entry');
}

async function openHistory(dialog: Locator) {
	await historyTab(dialog).click();
	await expect(historyTab(dialog)).toHaveAttribute('aria-selected', 'true');
}

/** A promise settled by the test, so a request can be held while the UI is inspected. */
function gate() {
	let open!: () => void;
	const opened = new Promise<void>((resolve) => {
		open = resolve;
	});
	return { opened, open };
}

const THESIS_LABELS: Record<string, string> = {
	INTACT: 'Intact',
	UNDER_OBSERVATION: 'Under observation',
	AT_RISK: 'At risk'
};

async function fillValidReview(dialog: Locator, thesis = 'AT_RISK') {
	await dialog.getByLabel('Review date').fill('2026-12-10');
	await dialog.locator('#rf-fiscalYear').selectOption('2026');
	await dialog.locator('#rf-period').selectOption('Q4');
	await dialog.getByRole('radio', { name: THESIS_LABELS[thesis], exact: true }).check();
}

test.describe('History navigation and lazy loading', () => {
	test('offers Current review and History with the authoritative count, and requests nothing until History is selected', async ({
		page
	}) => {
		const calls = await openApp(page, {
			detail: (symbol) => currentDetail(symbol),
			history: (symbol) => historyDto(symbol, EXAMPLE_REVIEWS)
		});

		const dialog = await openDrawer(page);

		await expect(currentTab(dialog)).toHaveAttribute('aria-selected', 'true');
		await expect(historyTab(dialog)).toHaveAccessibleName('History (3)');
		await expect(historyTab(dialog)).toHaveAttribute('aria-selected', 'false');
		await expect(dialog.getByRole('heading', { name: 'Current review' })).toBeVisible();
		await expect(dialog.getByTestId('research-history')).toHaveCount(0);
		expect(calls.history).toHaveLength(0);

		await openHistory(dialog);
		await expect(entries(dialog)).toHaveCount(3);

		expect(calls.history).toEqual([{ symbol: 'AAPL', cursor: undefined, search: '' }]);
		// The Add / Edit actions belong to Current review only.
		await expect(dialog.getByRole('button', { name: 'Add review' })).toHaveCount(0);
		await expect(dialog.getByRole('button', { name: 'Edit current review' })).toHaveCount(0);
		await expect(dialog.getByRole('tabpanel', { name: 'History (3)' })).toBeVisible();
	});

	test('is the same experience when the drawer is opened from the Research overview', async ({
		page
	}) => {
		const calls = await openApp(
			page,
			{
				detail: (symbol) => currentDetail(symbol),
				history: (symbol) => historyDto(symbol, EXAMPLE_REVIEWS)
			},
			{ research: true }
		);
		await page.getByLabel('Filter by company name').fill('Apple');

		const dialog = await openDrawer(page);
		expect(calls.history).toHaveLength(0);
		await openHistory(dialog);
		await expect(entries(dialog)).toHaveCount(3);
		await page.keyboard.press('Escape');
		await expect(dialog).toBeHidden();

		// The selected overview and its filter are untouched, and nothing else was requested.
		await expect(page.getByRole('radio', { name: 'Research' })).toBeChecked();
		await expect(page.getByLabel('Filter by company name')).toHaveValue('Apple');
		await expect(page.locator('.research-row')).toHaveCount(1);
		expect(calls.summaries).toHaveLength(1);
		expect(calls.history).toHaveLength(1);
	});

	test('keeps the Valuation filter and does not request anything else for history', async ({
		page
	}) => {
		const calls = await openApp(page, {
			detail: (symbol) => currentDetail(symbol),
			history: (symbol) => historyDto(symbol, EXAMPLE_REVIEWS)
		});
		await page.getByLabel('Filter by company name').fill('Apple');
		await expect(stockRows(page)).toHaveCount(1);

		const dialog = await openDrawer(page);
		await openHistory(dialog);
		await expect(entries(dialog)).toHaveCount(3);
		await dialog.getByRole('button', { name: 'Close research details' }).click();

		await expect(page.getByLabel('Filter by company name')).toHaveValue('Apple');
		await expect(stockRows(page)).toHaveCount(1);
		expect(calls.summaries).toHaveLength(1);
		expect(calls.history).toHaveLength(1);
	});

	test('reuses the loaded history while the drawer stays open, and starts fresh when it is reopened', async ({
		page
	}) => {
		const calls = await openApp(page, {
			detail: (symbol) => currentDetail(symbol),
			history: (symbol) => historyDto(symbol, EXAMPLE_REVIEWS)
		});
		const opener = trigger(page, 'AAPL');
		const dialog = await openDrawer(page);
		await openHistory(dialog);
		await expect(entries(dialog)).toHaveCount(3);

		await currentTab(dialog).click();
		await expect(dialog.getByRole('heading', { name: 'Current review' })).toBeVisible();
		await openHistory(dialog);
		await expect(entries(dialog)).toHaveCount(3);
		expect(calls.history).toHaveLength(1);

		// Closing ends the session; focus returns to the opener as for every close path.
		await page.keyboard.press('Escape');
		await expect(dialog).toBeHidden();
		await expect(opener).toBeFocused();

		const reopened = await openDrawer(page);
		await expect(currentTab(reopened)).toHaveAttribute('aria-selected', 'true');
		expect(calls.history).toHaveLength(1);
		await openHistory(reopened);
		await expect(entries(reopened)).toHaveCount(3);
		expect(calls.history).toHaveLength(2);
	});

	test('shows another stock’s history only for that stock', async ({ page }) => {
		const calls = await openApp(page, {
			detail: (symbol) => currentDetail(symbol),
			history: (symbol) =>
				historyDto(
					symbol,
					symbol === 'AAPL' ? EXAMPLE_REVIEWS.slice(0, 1) : reviewListDto('sap', 2)
				)
		});
		let dialog = await openDrawer(page, 'AAPL');
		await openHistory(dialog);
		await expect(entries(dialog)).toHaveCount(1);
		await page.keyboard.press('Escape');

		dialog = await openDrawer(page, 'SAP.DE');
		await expect(currentTab(dialog)).toHaveAttribute('aria-selected', 'true');
		await openHistory(dialog);
		await expect(entries(dialog)).toHaveCount(2);
		await expect(dialog.getByText('Note of sap-1.')).toBeVisible();
		await expect(dialog.getByText('Investment thesis remains intact.')).toHaveCount(0);
		expect(calls.history.map((call) => call.symbol)).toEqual(['AAPL', 'SAP.DE']);
	});

	test('shows a confirmed empty history, not an error', async ({ page }) => {
		const calls = await openApp(page, {
			// A confirmed absence (the default detail): History (0).
			summaries: () => summariesDto(WATCHLIST_ID, [notAssessedEntryDto('AAPL')]),
			history: (symbol) => historyDto(symbol, [], { symbolRevision: 0 })
		});
		const dialog = await openDrawer(page);
		await expect(historyTab(dialog)).toHaveAccessibleName('History (0)');

		await openHistory(dialog);

		await expect(dialog.getByTestId('research-history-empty')).toHaveText(
			'No reviews have been recorded for AAPL yet.'
		);
		await expect(dialog.getByRole('alert')).toHaveCount(0);
		expect(calls.history).toHaveLength(1);
	});
});

test.describe('Historical entries', () => {
	test('present each review as a record: identity, status, type, period, frequency and the plan after it', async ({
		page
	}) => {
		await openApp(page, {
			detail: (symbol) => currentDetail(symbol),
			history: (symbol) => historyDto(symbol, EXAMPLE_REVIEWS)
		});
		const dialog = await openDrawer(page);
		await openHistory(dialog);
		await expect(entries(dialog)).toHaveCount(3);
		const [first, second, third] = [
			entries(dialog).nth(0),
			entries(dialog).nth(1),
			entries(dialog).nth(2)
		];

		// The current review is identified by its identity (a word, not only a colour).
		await expect(dialog.getByTestId('research-history-current')).toHaveCount(1);
		await expect(first.getByTestId('research-history-current')).toHaveText('Current');
		await expect(first).toHaveAttribute('aria-current', 'true');
		await expect(first.getByRole('heading', { level: 4 })).toContainText('12/13/2026');
		await expect(first).toContainText('Intact');
		await expect(first).toContainText('Earnings review');
		await expect(first).toContainText('FY2026');
		await expect(first).toContainText('Investment thesis remains intact.');
		await expect(first).toContainText('Margins');
		await expect(first).toContainText('Annually');
		await expect(first).toContainText('Plan after this review');
		await expect(first).toContainText('FY2027');
		await expect(first).toContainText('(Automatic)');
		await expect(first.getByTestId('research-history-triggers')).toHaveText(
			'Guidance cut\nDeparture of the CEO'
		);

		await expect(second.getByTestId('research-history-current')).toHaveCount(0);
		await expect(second).toContainText('11/24/2026');
		await expect(second).toContainText('Under observation');
		await expect(second).toContainText('Event-driven review');
		await expect(second).toContainText('Regulatory developments require monitoring.');
		await expect(second).toContainText('Plan after this review');
		await expect(second).toContainText('FY2026');
		await expect(second).toContainText('(Manual)');
		await expect(second.getByText('Monitoring focus')).toHaveCount(0);
		await expect(second.getByTestId('research-history-triggers')).toHaveCount(0);
		await expect(second.getByText('Event-driven reassessment triggers')).toHaveCount(0);

		// A review that never had a frequency or a plan says exactly that, and invents nothing.
		await expect(third).toContainText('At risk');
		await expect(third).toContainText('Q1 FY2026');
		await expect(third).toContainText('Not set');
		await expect(third).toContainText('Not scheduled');
		await expect(third).toContainText('No review frequency was set.');
		await expect(third.getByText('(Automatic)')).toHaveCount(0);
		await expect(third.getByText('(Manual)')).toHaveCount(0);

		// Structure: one list, one heading per entry; the plan is labelled as a record.
		await expect(dialog.getByRole('list')).toHaveCount(1);
		await expect(dialog.getByRole('listitem')).toHaveCount(3);
		await expect(dialog.getByRole('heading', { level: 4 })).toHaveCount(3);
		await expect(dialog.getByText('not today’s schedule')).toBeVisible();
	});

	test('renders notes as plain text, keeping the line breaks of multiline notes', async ({
		page
	}) => {
		const reviews = [
			reviewDto({
				id: 'h-1',
				comment: '<img src=x onerror="window.__pwned = true">\nSecond line',
				monitoringFocus: '<b>not bold</b>',
				reassessmentTriggers: 'Dividend cut\n<img src=x onerror="window.__pwned = true">'
			}),
			reviewDto({ id: 'h-2', comment: 'No triggers here.', reassessmentTriggers: undefined })
		];
		await openApp(page, {
			detail: (symbol) => currentDetail(symbol, 2),
			history: (symbol) => historyDto(symbol, reviews)
		});
		const dialog = await openDrawer(page);
		await openHistory(dialog);
		await expect(entries(dialog)).toHaveCount(2);

		await expect(dialog.locator('img')).toHaveCount(0);
		await expect(dialog.locator('b')).toHaveCount(0);
		await expect(entries(dialog).first()).toContainText(
			'<img src=x onerror="window.__pwned = true">'
		);
		expect(
			await page.evaluate(() => (window as unknown as { __pwned?: boolean }).__pwned)
		).toBeUndefined();

		const triggers = entries(dialog).first().getByTestId('research-history-triggers');
		await expect(triggers).toHaveText('Dividend cut\n<img src=x onerror="window.__pwned = true">');
		expect(await triggers.evaluate((element) => getComputedStyle(element).whiteSpace)).toBe(
			'pre-wrap'
		);
		// Two rendered lines, not one: the line break survives into the layout.
		expect(
			await triggers.evaluate((element: HTMLElement) => element.innerText.split('\n').length)
		).toBe(2);

		await expect(entries(dialog).nth(1).getByTestId('research-history-triggers')).toHaveCount(0);
		await expect(dialog.getByRole('link')).toHaveCount(0);
	});
});

test.describe('Keyboard operation', () => {
	test('arrow keys move between the tabs without selecting; Enter selects', async ({ page }) => {
		const calls = await openApp(page, {
			detail: (symbol) => currentDetail(symbol),
			history: (symbol) => historyDto(symbol, EXAMPLE_REVIEWS)
		});
		const dialog = await openDrawer(page);

		await currentTab(dialog).focus();
		await page.keyboard.press('ArrowRight');
		await expect(historyTab(dialog)).toBeFocused();
		await expect(historyTab(dialog)).toHaveAttribute('aria-selected', 'false');
		expect(calls.history).toHaveLength(0);

		await page.keyboard.press('Enter');
		await expect(historyTab(dialog)).toHaveAttribute('aria-selected', 'true');
		await expect(entries(dialog)).toHaveCount(3);
		await expect(historyTab(dialog)).toBeFocused();

		await page.keyboard.press('ArrowLeft');
		await expect(currentTab(dialog)).toBeFocused();
		await page.keyboard.press('Space');
		await expect(currentTab(dialog)).toHaveAttribute('aria-selected', 'true');
		await expect(dialog.getByRole('heading', { name: 'Current review' })).toBeVisible();

		// Only the selected tab is in the tab order; Home and End reach the ends.
		await expect(historyTab(dialog)).toHaveAttribute('tabindex', '-1');
		await page.keyboard.press('End');
		await expect(historyTab(dialog)).toBeFocused();
		await page.keyboard.press('Home');
		await expect(currentTab(dialog)).toBeFocused();

		const outline = await currentTab(dialog).evaluate(
			(element) => getComputedStyle(element).outlineStyle
		);
		expect(outline).toBe('solid');
	});

	test('Escape still closes the drawer from History and focus returns to the opener', async ({
		page
	}) => {
		await openApp(page, {
			detail: (symbol) => currentDetail(symbol),
			history: (symbol) => historyDto(symbol, EXAMPLE_REVIEWS)
		});
		const dialog = await openDrawer(page);
		await openHistory(dialog);
		await expect(entries(dialog)).toHaveCount(3);

		await page.keyboard.press('Escape');

		await expect(dialog).toBeHidden();
		await expect(trigger(page, 'AAPL')).toBeFocused();
	});
});

test.describe('Pagination', () => {
	const FIRST_PAGE = reviewListDto('p', 20);
	const SECOND_PAGE = reviewListDto('p', 5, 21);
	const CURSOR = '1~Qx+/=&é ?#';

	type HistoryHandler = NonNullable<ResearchRouteHandlers['history']>;

	function pagedHistory(
		options: { onSecondPage?: () => Promise<unknown> | unknown } = {}
	): HistoryHandler {
		return async (symbol, query) => {
			if (query.cursor === undefined) {
				return historyDto(symbol, FIRST_PAGE, { nextCursor: CURSOR });
			}
			// A handler-supplied failure replaces the page; otherwise it only holds the response.
			const override = (await options.onSecondPage?.()) as
				Awaited<ReturnType<HistoryHandler>> | undefined;
			return override ?? historyDto(symbol, SECOND_PAGE);
		};
	}

	test('loads the next page on request with the opaque cursor, in server order, until the server reports no more', async ({
		page
	}) => {
		const hold = gate();
		const calls = await openApp(page, {
			detail: (symbol) => currentDetail(symbol, 25, 5, 'p-1'),
			history: pagedHistory({ onSecondPage: () => hold.opened })
		});
		const dialog = await openDrawer(page);
		await openHistory(dialog);
		await expect(entries(dialog)).toHaveCount(20);
		await expect(dialog.getByTestId('research-history-current')).toHaveCount(1);

		// Nothing is loaded by scrolling or by waiting: only the explicit action loads more.
		await expect(dialog.getByRole('button', { name: 'Load more' })).toBeVisible();
		expect(calls.history).toHaveLength(1);

		await dialog.getByRole('button', { name: 'Load more' }).click();
		await expect(dialog.getByText('Loading more reviews…')).toBeVisible();
		await expect(dialog.getByRole('button', { name: 'Load more' })).toHaveCount(0);
		hold.open();
		await expect(entries(dialog)).toHaveCount(25);

		// The cursor travels unchanged (only URL-encoded), and no page size is invented.
		expect(calls.history.map((call) => call.cursor)).toEqual([undefined, CURSOR]);
		expect(calls.history[1].search).toBe(`?cursor=${encodeURIComponent(CURSOR)}`);
		const order = await entries(dialog).evaluateAll((items) =>
			items.map((item) => (item as HTMLElement).dataset.reviewId)
		);
		expect(order).toEqual(Array.from({ length: 25 }, (_, index) => `p-${index + 1}`));
		await expect(dialog.getByRole('button', { name: 'Load more' })).toHaveCount(0);
		// Keyboard focus continues at the first new entry rather than being lost with the button.
		await expect(entries(dialog).nth(20)).toBeFocused();
		await expect(dialog.getByTestId('research-history-current')).toHaveCount(1);
	});

	test('sends one request for a double activation of Load more', async ({ page }) => {
		const hold = gate();
		const calls = await openApp(page, {
			detail: (symbol) => currentDetail(symbol, 25, 5, 'p-1'),
			history: pagedHistory({ onSecondPage: () => hold.opened })
		});
		const dialog = await openDrawer(page);
		await openHistory(dialog);
		await expect(entries(dialog)).toHaveCount(20);

		await dialog.getByRole('button', { name: 'Load more' }).dblclick();
		hold.open();
		await expect(entries(dialog)).toHaveCount(25);

		expect(calls.history).toHaveLength(2);
	});

	test('keeps the loaded reviews when a page fails and retries with the same cursor', async ({
		page
	}) => {
		let attempts = 0;
		const calls = await openApp(page, {
			detail: (symbol) => currentDetail(symbol, 25, 5, 'p-1'),
			history: pagedHistory({
				onSecondPage: () => (++attempts === 1 ? RESEARCH_UNAVAILABLE : undefined)
			})
		});
		const dialog = await openDrawer(page);
		await openHistory(dialog);
		await expect(entries(dialog)).toHaveCount(20);

		await dialog.getByRole('button', { name: 'Load more' }).click();

		const problem = dialog.getByTestId('research-history-page-error');
		await expect(problem).toBeVisible();
		await expect(problem).toContainText('More reviews could not be loaded.');
		await expect(problem).toContainText('still shown, but the list is incomplete');
		await expect(entries(dialog)).toHaveCount(20);

		await problem.getByRole('button', { name: 'Retry' }).click();
		await expect(entries(dialog)).toHaveCount(25);
		await expect(problem).toHaveCount(0);
		expect(calls.history.map((call) => call.cursor)).toEqual([undefined, CURSOR, CURSOR]);
		await expect(entries(dialog).nth(20)).toBeFocused();
	});
});

test.describe('Failure and changed history', () => {
	test('a failed first page is unavailable (not empty) and Retry recovers', async ({ page }) => {
		let attempts = 0;
		const calls = await openApp(page, {
			detail: (symbol) => currentDetail(symbol),
			history: (symbol) =>
				++attempts === 1 ? RESEARCH_UNAVAILABLE : historyDto(symbol, EXAMPLE_REVIEWS)
		});
		const dialog = await openDrawer(page);

		await openHistory(dialog);

		const problem = dialog.getByTestId('research-history-error');
		await expect(problem).toBeVisible();
		await expect(problem).toContainText('History unavailable.');
		await expect(problem).toContainText('does not mean there are no reviews');
		await expect(dialog.getByTestId('research-history-empty')).toHaveCount(0);
		await expect(problem).toHaveAttribute('role', 'alert');

		await problem.getByRole('button', { name: 'Retry' }).click();
		await expect(entries(dialog)).toHaveCount(3);
		await expect(problem).toHaveCount(0);
		await expect(dialog.getByRole('heading', { name: 'Review history' })).toBeFocused();
		expect(calls.history).toHaveLength(2);
	});

	test('a changed history stops paging, keeps the entries flagged and reloads from the first page', async ({
		page
	}) => {
		let symbolRevision = 5;
		const fresh = [reviewDto({ id: 'h-new', comment: 'Added elsewhere.' }), ...EXAMPLE_REVIEWS];
		const calls = await openApp(page, {
			detail: (symbol) =>
				symbolRevision === 5
					? currentDetail(symbol)
					: currentDetail(symbol, 4, symbolRevision, 'h-new'),
			history: (symbol, query) => {
				if (query.cursor === undefined) {
					return symbolRevision === 5
						? historyDto(symbol, reviewListDto('c', 20), { nextCursor: 'cursor-1' })
						: historyDto(symbol, fresh, { symbolRevision });
				}
				// Another session changed the symbol between the two pages.
				symbolRevision = 6;
				return historyDto(symbol, [], { historyChanged: true, symbolRevision: 6 });
			}
		});
		const dialog = await openDrawer(page);
		await openHistory(dialog);
		await expect(entries(dialog)).toHaveCount(20);

		await dialog.getByRole('button', { name: 'Load more' }).click();

		const banner = dialog.getByTestId('research-history-changed');
		await expect(banner).toBeVisible();
		await expect(banner).toContainText('History changed.');
		await expect(banner).toContainText('may be out of date');
		await expect(entries(dialog)).toHaveCount(20);
		await expect(dialog.getByRole('button', { name: 'Load more' })).toHaveCount(0);
		await expect(dialog.getByTestId('research-history-current')).toHaveCount(0);

		await banner.getByRole('button', { name: 'Reload history' }).click();
		await expect(entries(dialog)).toHaveCount(4);
		await expect(banner).toHaveCount(0);
		await expect(entries(dialog).first()).toContainText('Added elsewhere.');
		await expect(entries(dialog).first().getByTestId('research-history-current')).toBeVisible();
		await expect(historyTab(dialog)).toHaveAccessibleName('History (4)');
		expect(calls.history.map((call) => call.cursor)).toEqual([undefined, 'cursor-1', undefined]);
	});

	test('does not retry a refused cursor: it offers a reload instead', async ({ page }) => {
		const calls = await openApp(page, {
			detail: (symbol) => currentDetail(symbol),
			history: (symbol, query) =>
				query.cursor === undefined
					? historyDto(symbol, reviewListDto('c', 20), { nextCursor: 'cursor-1' })
					: researchError(400, 'INVALID_CURSOR')
		});
		const dialog = await openDrawer(page);
		await openHistory(dialog);
		await expect(entries(dialog)).toHaveCount(20);

		await dialog.getByRole('button', { name: 'Load more' }).click();

		await expect(dialog.getByTestId('research-history-changed')).toBeVisible();
		await expect(dialog.getByTestId('research-history-page-error')).toHaveCount(0);
		await expect(entries(dialog)).toHaveCount(20);
		expect(calls.history).toHaveLength(2);
	});

	test('a successful save marks the history changed and a reload shows the new entry once', async ({
		page
	}) => {
		let saved = false;
		const reviews = (): ResearchReviewDto[] =>
			saved ? [reviewDto({ id: 'h-new', comment: 'Fresh.' }), ...EXAMPLE_REVIEWS] : EXAMPLE_REVIEWS;
		const calls = await openApp(page, {
			detail: (symbol) => (saved ? currentDetail(symbol, 4, 6, 'h-new') : currentDetail(symbol)),
			history: (symbol) => historyDto(symbol, reviews(), { symbolRevision: saved ? 6 : 5 }),
			append: (symbol) => {
				saved = true;
				return mutationDto(currentDetail(symbol, 4, 6, 'h-new'));
			}
		});
		const dialog = await openDrawer(page);
		await openHistory(dialog);
		await expect(entries(dialog)).toHaveCount(3);

		// Add a review from Current review, then look at History again.
		await currentTab(dialog).click();
		await dialog.getByRole('button', { name: 'Add review' }).click();
		await fillValidReview(dialog);
		await dialog.getByRole('button', { name: 'Save review' }).click();
		await expect(dialog.getByTestId('research-feedback')).toContainText('saved');

		await openHistory(dialog);
		// The earlier pages are not reused: they were dropped when the save succeeded.
		await expect(entries(dialog)).toHaveCount(4);
		await expect(entries(dialog).first()).toContainText('Fresh.');
		await expect(entries(dialog).first().getByTestId('research-history-current')).toBeVisible();
		await expect(dialog.getByTestId('research-history-changed')).toHaveCount(0);
		expect(calls.history).toHaveLength(2);
	});
});

test.describe('Drafts and navigation', () => {
	test('asks before leaving a dirty review draft and keeps it when the user declines', async ({
		page
	}) => {
		const calls = await openApp(page, {
			detail: (symbol) => currentDetail(symbol),
			history: (symbol) => historyDto(symbol, EXAMPLE_REVIEWS)
		});
		const dialog = await openDrawer(page);
		await dialog.getByRole('button', { name: 'Add review' }).click();
		await dialog.getByLabel('Review date').fill('2026-12-10');

		await historyTab(dialog).click();
		await answerDiscard(page, 'keep');

		await expect(currentTab(dialog)).toHaveAttribute('aria-selected', 'true');
		await expect(dialog.getByLabel('Review date')).toHaveValue('2026-12-10');
		expect(calls.history).toHaveLength(0);

		await historyTab(dialog).click();
		await answerDiscard(page, 'discard');
		await expect(entries(dialog)).toHaveCount(3);

		// The draft was discarded by the user's choice; Current review shows the details again.
		await currentTab(dialog).click();
		await expect(dialog.getByRole('button', { name: 'Add review' })).toBeVisible();
		await expect(dialog.getByLabel('Review date')).toHaveCount(0);
	});

	test('does not question or cancel a save in flight: it completes while History shows', async ({
		page
	}) => {
		const hold = gate();
		await openApp(page, {
			detail: (symbol) => currentDetail(symbol),
			history: (symbol) => historyDto(symbol, EXAMPLE_REVIEWS),
			append: async (symbol) => {
				await hold.opened;
				return mutationDto(currentDetail(symbol, 4, 6, 'h-new'));
			}
		});
		const dialog = await openDrawer(page);
		await dialog.getByRole('button', { name: 'Add review' }).click();
		await fillValidReview(dialog);
		await dialog.getByRole('button', { name: 'Save review' }).click();
		await expect(dialog.getByRole('button', { name: 'Saving…' })).toBeVisible();

		// An unresolved save is neither cancelled nor questioned by navigation (no confirmation).
		await historyTab(dialog).click();
		await expect(entries(dialog)).toHaveCount(3);
		await expect(confirmationDialog(page)).toHaveCount(0);

		hold.open();
		await expect(dialog.getByTestId('research-feedback')).toContainText('Review for AAPL saved.');
		await expect(dialog.getByTestId('research-history-changed')).toBeVisible();
		await expect(dialog.getByRole('alert')).toHaveCount(0);
	});
});

test.describe('Layout', () => {
	const LONG_WORD = 'Unbroken'.repeat(60);

	function longReviews(): ResearchReviewDto[] {
		return [
			reviewDto({
				id: 'h-1',
				comment: `${LONG_WORD}\n${'A deliberately long sentence that has to wrap inside the panel. '.repeat(8)}`,
				monitoringFocus: `Order backlog, pricing power and ${LONG_WORD}`,
				reassessmentTriggers: `${LONG_WORD}\n${'A long trigger that has to wrap. '.repeat(10)}`
			}),
			...reviewListDto('l', 3, 2)
		];
	}

	async function measure(page: Page) {
		return page.evaluate(() => {
			const panel = document.querySelector('.research-dialog .panel') as HTMLElement;
			const body = document.querySelector('.research-dialog .panel-body') as HTMLElement;
			const rect = panel.getBoundingClientRect();
			const outside = Array.from(
				body.querySelectorAll<HTMLElement>('[data-testid="research-history"] *')
			).filter((element) => element.getBoundingClientRect().right > rect.right + 0.5).length;
			return {
				viewport: window.innerWidth,
				panelWidth: rect.width,
				bodyOverflowX: body.scrollWidth - body.clientWidth,
				documentOverflowX: document.documentElement.scrollWidth - window.innerWidth,
				elementsBeyondPanel: outside
			};
		});
	}

	for (const width of [1280, 375] as const) {
		test(`long notes and addresses wrap without horizontal scrolling at ${width}px (screenshots for review)`, async ({
			page
		}, testInfo) => {
			test.skip(
				width === 1280
					? testInfo.project.name !== 'chromium-desktop'
					: testInfo.project.name === 'chromium-desktop',
				'each width is measured in the project that runs at it'
			);
			await openApp(page, {
				detail: (symbol) => currentDetail(symbol, 4),
				history: (symbol) => historyDto(symbol, longReviews(), { nextCursor: 'more' })
			});
			const dialog = await openDrawer(page);
			await openHistory(dialog);
			await expect(entries(dialog)).toHaveCount(4);
			await page.screenshot({ path: testInfo.outputPath(`history-${width}.png`) });
			await testInfo.attach(`history-${width}.png`, {
				path: testInfo.outputPath(`history-${width}.png`),
				contentType: 'image/png'
			});

			const geometry = await measure(page);
			expect(geometry.bodyOverflowX).toBeLessThanOrEqual(0);
			expect(geometry.documentOverflowX).toBeLessThanOrEqual(0);
			expect(geometry.elementsBeyondPanel).toBe(0);
			expect(geometry.panelWidth).toBeLessThanOrEqual(geometry.viewport);
			// Touch targets: the tabs and Load more are at least 44 px high.
			for (const control of [
				historyTab(dialog),
				dialog.getByRole('button', { name: 'Load more' })
			]) {
				const box = await control.boundingBox();
				expect(box!.height).toBeGreaterThanOrEqual(44);
			}
		});
	}

	test('stays within the panel at intermediate widths and a resize neither resets nor reloads the history', async ({
		page
	}, testInfo) => {
		test.skip(testInfo.project.name !== 'chromium-desktop', 'the sweep resizes one browser');
		const calls = await openApp(page, {
			detail: (symbol) => currentDetail(symbol, 4),
			history: (symbol) => historyDto(symbol, longReviews(), { nextCursor: 'more' })
		});
		await page.setViewportSize({ width: 1280, height: 900 });
		const dialog = await openDrawer(page);
		await openHistory(dialog);
		await expect(entries(dialog)).toHaveCount(4);

		const measured: Record<number, Awaited<ReturnType<typeof measure>>> = {};
		for (const width of [320, 375, 480, 600, 767, 768, 900, 1104, 1120, 1280]) {
			await page.setViewportSize({ width, height: 900 });
			measured[width] = await measure(page);
			expect(measured[width].bodyOverflowX, `body overflow at ${width}px`).toBeLessThanOrEqual(0);
			expect(measured[width].elementsBeyondPanel, `elements beyond the panel at ${width}px`).toBe(
				0
			);
			await expect(entries(dialog)).toHaveCount(4);
			await expect(historyTab(dialog)).toHaveAttribute('aria-selected', 'true');
		}
		await testInfo.attach('measured-widths.json', {
			body: JSON.stringify(measured, null, 2),
			contentType: 'application/json'
		});

		expect(calls.history).toHaveLength(1);
		await expect(dialog).toBeVisible();
	});

	test('lays the tabs out in one row and keeps the header and Valuation strip', async ({
		page
	}) => {
		await openApp(page, {
			detail: (symbol) => currentDetail(symbol),
			history: (symbol) => historyDto(symbol, EXAMPLE_REVIEWS)
		});
		const dialog = await openDrawer(page);
		await openHistory(dialog);

		const current = await currentTab(dialog).boundingBox();
		const history = await historyTab(dialog).boundingBox();
		expect(Math.abs(current!.y - history!.y)).toBeLessThanOrEqual(1);
		await expect(dialog.getByTestId('research-header-status')).toBeVisible();
		await expect(dialog.getByLabel('Valuation (read-only)')).toBeVisible();
		// The header status is the one status of the stock; history entries add their own thesis
		// per review but no second "current status" label.
		await expect(dialog.getByTestId('research-header-status')).toHaveCount(1);
	});
});
