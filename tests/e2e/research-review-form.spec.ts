import { expect, test } from './support/test';
import { confirmationDialog } from './support/confirmation';
import type { Locator, Page } from '@playwright/test';
import { AAPL_STOCK, SAP_DE_STOCK } from './fixtures/stocks';
import { assessedDetailDto, mutationDto, unassessedDetailDto } from './fixtures/research';
import { mockWatchlistView, mockWatchlistsMetadata } from './support/watchlistRoutes';
import { mockResearch, type ResearchRouteHandlers } from './support/researchRoutes';
import { stockRows } from './support/stockLocators';

/**
 * The refined Research drawer: read mode, the three-section review form, the
 * bounded fiscal-year selector, schedule intent and the outcome preview
 * (TASK-051 follow-up). Every `/api/*` call is intercepted at the browser
 * boundary; assertions on the outgoing payload prove the three-state intent
 * (omitted / `null` / value), not just the labels.
 */

const WATCHLIST_ID = 'wl-1';
const MANUAL = { fiscalYear: 2028, period: 'H1' } as const;

async function openApp(page: Page, handlers: ResearchRouteHandlers = {}) {
	await mockWatchlistsMetadata(page, {
		activeWatchlistId: WATCHLIST_ID,
		watchlists: [{ id: WATCHLIST_ID, name: 'Main' }]
	});
	await mockWatchlistView(page, WATCHLIST_ID, {
		id: WATCHLIST_ID,
		name: 'Main',
		stocks: [AAPL_STOCK, SAP_DE_STOCK],
		warnings: []
	});
	const calls = await mockResearch(page, handlers);
	await page.goto('/');
	await expect(stockRows(page).first()).toBeVisible();
	return calls;
}

function drawer(page: Page): Locator {
	return page.locator('dialog[data-research-drawer]');
}

async function openDrawer(page: Page, symbol = 'AAPL'): Promise<Locator> {
	await page.locator(`[data-research-trigger][data-symbol="${symbol}"]`).click();
	const dialog = drawer(page);
	await expect(dialog).toBeVisible();
	return dialog;
}

const manualDetail = (symbol: string) =>
	assessedDetailDto(symbol, {
		review: { nextReviewPeriodOverride: MANUAL },
		summary: { nextReviewPeriod: MANUAL, nextReviewPeriodSource: 'override' }
	});

/** The minimum for a valid earnings review of Q4 FY2026 (the thesis is chosen explicitly). */
async function fillMinimalReview(dialog: Locator, thesis = 'Intact') {
	await dialog.locator('#rf-period').selectOption('Q4');
	await dialog.locator('#rf-fiscalYear').selectOption('2026');
	await dialog.getByRole('radio', { name: thesis, exact: true }).check();
}

test.describe('Drawer read mode', () => {
	test('shows a compact header, one status and a read-only Valuation strip', async ({ page }) => {
		await openApp(page, { detail: (symbol) => assessedDetailDto(symbol) });
		const dialog = await openDrawer(page);

		const header = dialog.locator('.panel-header');
		await expect(header.getByRole('heading', { level: 2 })).toHaveText(/AAPL/);
		await expect(dialog).toHaveAccessibleName('Research · AAPL');
		await expect(header.getByText('Apple Inc.')).toBeVisible();
		await expect(header.getByTestId('research-header-status')).toContainText('Intact');
		await expect(header.getByRole('button', { name: 'Close research details' })).toBeVisible();
		// No second thesis presentation anywhere in the drawer.
		await expect(dialog.getByText('Intact')).toHaveCount(1);

		const strip = dialog.getByLabel('Valuation (read-only)');
		await expect(strip).toContainText('Price');
		await expect(strip).toContainText('200.00 USD');
		await expect(strip).toContainText('Target Price');
		await expect(strip).toContainText('Distance');
		// Valuation is read-only here: nothing editable.
		await expect(strip.locator('input, button')).toHaveCount(0);
	});

	test('presents the review facts, the prominent next period and the review count', async ({
		page
	}) => {
		await openApp(page, { detail: (symbol) => assessedDetailDto(symbol) });
		const dialog = await openDrawer(page);

		await expect(dialog.getByTestId('research-next-review')).toContainText('Next review period');
		await expect(dialog.getByTestId('research-next-review')).toContainText('FY2026');
		await expect(dialog.getByTestId('research-next-review')).toContainText('Automatic schedule');
		await expect(dialog.getByTestId('research-next-review')).toContainText(
			'not a calendar due date'
		);
		for (const label of [
			'Last review',
			'Review type',
			'Reporting period',
			'Review frequency',
			'Latest reviewed earnings period',
			'Reviews recorded'
		]) {
			await expect(dialog.locator('dt', { hasText: label })).toBeVisible();
		}
		await expect(dialog.getByText('Earnings anchor')).toHaveCount(0);
		await expect(dialog.getByRole('button', { name: /history/i })).toHaveCount(0);
		await expect(dialog.getByRole('button', { name: 'Add review' })).toBeVisible();
		await expect(dialog.getByRole('button', { name: 'Edit current review' })).toBeVisible();
	});

	test('says Manual schedule for an override and Not scheduled, without a due date, when there is none', async ({
		page
	}) => {
		await openApp(page, {
			detail: (symbol) => (symbol === 'AAPL' ? manualDetail(symbol) : notScheduled(symbol))
		});
		const dialog = await openDrawer(page, 'AAPL');
		await expect(dialog.getByTestId('research-next-review')).toContainText('H1 FY2028');
		await expect(dialog.getByTestId('research-next-review')).toContainText('Manual schedule');
		await page.keyboard.press('Escape');

		await openDrawer(page, 'SAP.DE');
		const next = drawer(page).getByTestId('research-next-review');
		await expect(next).toContainText('Not scheduled');
		await expect(next).toContainText('No review frequency is set.');
		await expect(drawer(page)).not.toContainText(/overdue|due on/i);

		function notScheduled(symbol: string) {
			return assessedDetailDto(symbol, {
				review: { reviewFrequency: undefined },
				summary: {
					reviewFrequency: undefined,
					nextReviewPeriod: undefined,
					nextReviewPeriodSource: undefined
				}
			});
		}
	});

	test('keeps the latest reviewed earnings period apart from an event-driven review’s period', async ({
		page
	}) => {
		await openApp(page, {
			detail: (symbol) =>
				assessedDetailDto(symbol, {
					review: {
						reviewType: 'EVENT_DRIVEN',
						reportingPeriod: { fiscalYear: 2027, period: 'H2' }
					},
					summary: { lastReviewedEarningsPeriod: { fiscalYear: 2026, period: 'Q3' } }
				})
		});
		const dialog = await openDrawer(page);
		await expect(dialog.locator('dd', { hasText: /^H2 FY2027$/ })).toBeVisible();
		await expect(dialog.locator('dd', { hasText: /^Q3 FY2026$/ })).toBeVisible();
		await expect(dialog.getByText('Event-driven review')).toBeVisible();
	});

	test('keeps the first-review empty state clear and actionable', async ({ page }) => {
		await openApp(page, { detail: (symbol) => unassessedDetailDto(symbol) });
		const dialog = await openDrawer(page);
		await expect(dialog.getByRole('heading', { name: 'Not assessed' })).toBeVisible();
		await expect(dialog.getByTestId('research-header-status')).toContainText('Not assessed');
		await dialog.getByRole('button', { name: 'Add first review' }).click();
		await expect(dialog.getByRole('heading', { name: 'Add first review' })).toBeVisible();
	});

	test('confirms a save with a compact status instead of a dismissible banner', async ({
		page
	}) => {
		await openApp(page, {
			detail: (symbol) => assessedDetailDto(symbol),
			append: () => mutationDto(assessedDetailDto('AAPL', { symbolRevision: 8 }))
		});
		const dialog = await openDrawer(page);
		await dialog.getByRole('button', { name: 'Add review' }).click();
		await fillMinimalReview(dialog);
		await dialog.getByRole('button', { name: 'Save review' }).click();

		const feedback = dialog.getByTestId('research-feedback');
		await expect(feedback).toHaveText('Review for AAPL saved.');
		await expect(feedback).toHaveAttribute('role', 'status');
		await expect(dialog.getByRole('button', { name: 'Dismiss' })).toHaveCount(0);
		// It goes away as soon as the next review is started.
		await dialog.getByRole('button', { name: 'Edit current review' }).click();
		await expect(feedback).toHaveCount(0);
	});
});

test.describe('Date-only formatting follows the browser locale (de-DE, far-east timezone)', () => {
	test.use({ locale: 'de-DE', timezoneId: 'Pacific/Kiritimati' });

	test('shows 01.12.2026 and never shifts the calendar day', async ({ page }) => {
		await openApp(page, { detail: (symbol) => assessedDetailDto(symbol) });
		const dialog = await openDrawer(page);
		await expect(dialog.locator('dd', { hasText: /^01\.12\.2026$/ })).toBeVisible();
		await expect(dialog.locator('[data-research-trigger]')).toHaveCount(0);
		await expect(page.locator('[data-research-trigger][data-symbol="AAPL"]')).toHaveAttribute(
			'title',
			/Last review 01\.12\.2026/
		);
	});
});

test.describe('Date-only formatting follows the browser locale (en-US, far-west timezone)', () => {
	test.use({ locale: 'en-US', timezoneId: 'Pacific/Pago_Pago' });

	test('shows 12/01/2026 and never shifts the calendar day', async ({ page }) => {
		await openApp(page, { detail: (symbol) => assessedDetailDto(symbol) });
		const dialog = await openDrawer(page);
		await expect(dialog.locator('dd', { hasText: /^12\/01\/2026$/ })).toBeVisible();
	});
});

test.describe('Review form structure', () => {
	test('has three sections, native controls and labelled thesis options with glyphs', async ({
		page
	}) => {
		await openApp(page, { detail: (symbol) => unassessedDetailDto(symbol) });
		const dialog = await openDrawer(page);
		await dialog.getByRole('button', { name: 'Add first review' }).click();

		for (const heading of ['Review details', 'Review schedule', 'Research notes']) {
			await expect(dialog.getByRole('heading', { name: heading })).toBeVisible();
		}
		await expect(dialog.locator('#rf-reviewedAt')).toHaveAttribute('type', 'date');
		await expect(dialog.locator('#rf-reviewType')).toHaveJSProperty('tagName', 'SELECT');
		const thesis = dialog.getByRole('radiogroup', { name: 'Thesis status' });
		await expect(thesis.getByRole('radio')).toHaveCount(3);
		await expect(thesis.locator('label svg')).toHaveCount(3);
		// Nothing is chosen for the user on a first review.
		await expect(thesis.getByRole('radio', { checked: true })).toHaveCount(0);
		await expect(dialog.getByLabel('Monitoring focus')).toHaveAttribute('placeholder', /.+/);
	});

	test('keeps Earnings and Event-driven distinct, with the period required only for Earnings', async ({
		page
	}) => {
		const calls = await openApp(page, {
			detail: (symbol) => unassessedDetailDto(symbol),
			append: () => mutationDto(assessedDetailDto('AAPL', { symbolRevision: 8 }))
		});
		const dialog = await openDrawer(page);
		await dialog.getByRole('button', { name: 'Add first review' }).click();
		await expect(dialog.getByText('(required)')).toBeVisible();

		await dialog.locator('#rf-reviewType').selectOption('EVENT_DRIVEN');
		await expect(dialog.getByText('(optional)').first()).toBeVisible();
		await dialog.getByRole('radio', { name: 'At risk', exact: true }).check();
		await dialog.getByRole('button', { name: 'Save review' }).click();
		await expect(dialog.getByTestId('research-feedback')).toBeVisible();

		// A genuinely unset optional period stays unset: no key, not a placeholder.
		const body = calls.append[0].body;
		expect(body.reviewType).toBe('EVENT_DRIVEN');
		expect('reportingPeriod' in body).toBe(false);
	});
});

test.describe('Event-driven reassessment triggers', () => {
	const LABEL = 'Event-driven reassessment triggers';
	const PLACEHOLDER =
		'Specify material developments that would trigger an unscheduled fundamental review.';

	/** The labels of the Research notes section, top to bottom. */
	async function noteLabels(dialog: Locator): Promise<string[]> {
		const labels = dialog.locator('section[aria-labelledby="rf-notes-heading"] .field > label');
		return (await labels.allInnerTexts()).map((text) => text.replace(/\s*\(optional\)$/, ''));
	}

	test('sits directly below Comment in the create and edit forms, replacing Source link', async ({
		page
	}) => {
		await openApp(page, { detail: (symbol) => assessedDetailDto(symbol) });
		const dialog = await openDrawer(page);

		for (const action of ['Add review', 'Edit current review']) {
			await dialog.getByRole('button', { name: action }).click();
			expect(await noteLabels(dialog)).toEqual(['Monitoring focus', 'Comment', LABEL]);
			const field = dialog.getByLabel(LABEL);
			await expect(field).toHaveJSProperty('tagName', 'TEXTAREA');
			await expect(field).toHaveAttribute('placeholder', PLACEHOLDER);
			await expect(field).toHaveAttribute('maxlength', '1000');
			await expect(dialog.getByText(`${LABEL} (optional)`)).toBeVisible();
			await expect(dialog.getByLabel('Source link')).toHaveCount(0);
			// The untouched form is clean, so Cancel returns to read mode without a confirmation.
			await dialog.getByRole('button', { name: 'Cancel' }).click();
			await expect(dialog.getByRole('heading', { name: 'Current review' })).toBeVisible();
		}
	});

	test('keeps typed line breaks, counts characters and sends the text unchanged otherwise', async ({
		page
	}) => {
		const calls = await openApp(page, {
			detail: (symbol) => unassessedDetailDto(symbol),
			append: () => mutationDto(assessedDetailDto('AAPL', { symbolRevision: 8 }))
		});
		const dialog = await openDrawer(page);
		await dialog.getByRole('button', { name: 'Add first review' }).click();
		await fillMinimalReview(dialog);
		const field = dialog.getByLabel(LABEL);
		await field.click();
		await page.keyboard.type('Guidance cut');
		await page.keyboard.press('Enter');
		await page.keyboard.type('CEO departure');
		await expect(dialog.getByText('26 / 1,000 characters')).toBeVisible();
		await dialog.getByRole('button', { name: 'Save review' }).click();
		await expect(dialog.getByTestId('research-feedback')).toBeVisible();

		expect(calls.append[0].body.reassessmentTriggers).toBe('Guidance cut\nCEO departure');
	});

	test('a review without triggers sends no triggers and shows none', async ({ page }) => {
		const calls = await openApp(page, {
			detail: (symbol) => unassessedDetailDto(symbol),
			append: () =>
				mutationDto(
					assessedDetailDto('AAPL', {
						symbolRevision: 8,
						review: { reassessmentTriggers: undefined }
					})
				)
		});
		const dialog = await openDrawer(page);
		await dialog.getByRole('button', { name: 'Add first review' }).click();
		await fillMinimalReview(dialog);
		await dialog.getByLabel(LABEL).fill('   ');
		await dialog.getByRole('button', { name: 'Save review' }).click();
		await expect(dialog.getByTestId('research-feedback')).toBeVisible();

		expect('reassessmentTriggers' in calls.append[0].body).toBe(false);
		await expect(dialog.getByRole('heading', { name: 'Current review' })).toBeVisible();
		await expect(dialog.getByText(LABEL)).toHaveCount(0);
	});
});

test.describe('Fiscal-year selector', () => {
	test('is bounded, keeps 1900-2100 reachable and lists nearby years first', async ({ page }) => {
		await openApp(page, { detail: (symbol) => unassessedDetailDto(symbol) });
		const dialog = await openDrawer(page);
		await dialog.getByRole('button', { name: 'Add first review' }).click();

		const select = dialog.locator('#rf-fiscalYear');
		await expect(select).toHaveJSProperty('tagName', 'SELECT');
		const years = await select
			.locator('option')
			.evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value));
		const numeric = years.filter((value) => value !== '').map(Number);
		// "Choose…" stays available, so an optional period can be left unset.
		expect(years[0]).toBe('');
		expect(numeric).toHaveLength(201);
		expect(new Set(numeric).size).toBe(201);
		expect(Math.min(...numeric)).toBe(1900);
		expect(Math.max(...numeric)).toBe(2100);

		const thisYear = await page.evaluate(() => new Date().getFullYear());
		expect(numeric[0]).toBe(thisYear + 2);
		expect(numeric.slice(0, 7)).toContain(thisYear);
	});

	test('preselects the current calendar year for a first review and the form starts clean', async ({
		page
	}) => {
		await openApp(page, { detail: (symbol) => unassessedDetailDto(symbol) });
		const dialog = await openDrawer(page);
		await dialog.getByRole('button', { name: 'Add first review' }).click();
		const thisYear = await page.evaluate(() => String(new Date().getFullYear()));
		await expect(dialog.locator('#rf-fiscalYear')).toHaveValue(thisYear);
		await expect(dialog.locator('#rf-period')).toHaveValue('');
		// Untouched, so closing needs no discard confirmation.
		await page.keyboard.press('Escape');
		await expect(drawer(page)).toBeHidden();
		await expect(confirmationDialog(page)).toHaveCount(0);
	});

	test('preselects the last reviewed fiscal year for a later review, sending it unchanged', async ({
		page
	}) => {
		const calls = await openApp(page, {
			detail: (symbol) =>
				assessedDetailDto(symbol, {
					summary: { lastReviewedEarningsPeriod: { fiscalYear: 2025, period: 'Q3' } }
				}),
			append: () => mutationDto(assessedDetailDto('AAPL', { symbolRevision: 8 }))
		});
		const dialog = await openDrawer(page);
		await dialog.getByRole('button', { name: 'Add review' }).click();
		await expect(dialog.locator('#rf-fiscalYear')).toHaveValue('2025');
		await dialog.locator('#rf-period').selectOption('Q4');
		await dialog.getByRole('radio', { name: 'Intact', exact: true }).check();
		await dialog.getByRole('button', { name: 'Save review' }).click();
		await expect(dialog.getByTestId('research-feedback')).toBeVisible();
		expect(calls.append[0].body).toMatchObject({
			reportingPeriod: { fiscalYear: 2025, period: 'Q4' }
		});
	});

	test('never overwrites a year the user chose, and an optional period can stay unset', async ({
		page
	}) => {
		const calls = await openApp(page, {
			detail: (symbol) => unassessedDetailDto(symbol),
			append: () => mutationDto(assessedDetailDto('AAPL', { symbolRevision: 8 }))
		});
		const dialog = await openDrawer(page);
		await dialog.getByRole('button', { name: 'Add first review' }).click();
		await dialog.locator('#rf-fiscalYear').selectOption('1950');
		await dialog.locator('#rf-reviewType').selectOption('EVENT_DRIVEN');
		await dialog.getByRole('radio', { name: 'At risk', exact: true }).check();
		await expect(dialog.locator('#rf-fiscalYear')).toHaveValue('1950');

		// A year without a period is no reporting period for an event-driven review.
		await dialog.getByRole('button', { name: 'Save review' }).click();
		await expect(dialog.getByTestId('research-feedback')).toBeVisible();
		expect('reportingPeriod' in calls.append[0].body).toBe(false);
	});

	test('preselects the automatically calculated fiscal year for a manual period', async ({
		page
	}) => {
		const calls = await openApp(page, {
			detail: (symbol) => assessedDetailDto(symbol),
			append: () => mutationDto(assessedDetailDto('AAPL', { symbolRevision: 8 }))
		});
		const dialog = await openDrawer(page);
		await dialog.getByRole('button', { name: 'Add review' }).click();
		await fillMinimalReview(dialog);
		await dialog.getByRole('radio', { name: 'Quarterly', exact: true }).check();
		// Q4 FY2026 on a quarterly plan rolls over to Q1 FY2027.
		await expect(dialog.getByTestId('form-next-review')).toContainText('Q1 FY2027');
		await dialog.getByRole('radio', { name: 'Set period manually' }).check();
		await expect(dialog.locator('#rf-overrideFiscalYear')).toHaveValue('2027');
		// Only the year is suggested; the period remains the user's choice.
		await expect(dialog.locator('#rf-overridePeriod')).toHaveValue('');
		const options = await dialog
			.locator('#rf-overrideFiscalYear option')
			.evaluateAll((all) => all.map((option) => (option as HTMLOptionElement).value));
		expect(options).toContain('1900');
		expect(options).toContain('2100');

		await dialog.locator('#rf-overrideFiscalYear').selectOption('2031');
		await dialog.locator('#rf-overridePeriod').selectOption('H1');
		await dialog.getByRole('button', { name: 'Save review' }).click();
		await expect(dialog.getByTestId('research-feedback')).toBeVisible();
		expect(calls.append[0].body).toMatchObject({
			nextReviewPeriodOverride: { fiscalYear: 2031, period: 'H1' }
		});
	});

	test('has no automatic year to offer before a schedule can be calculated', async ({ page }) => {
		await openApp(page, { detail: (symbol) => unassessedDetailDto(symbol) });
		const dialog = await openDrawer(page);
		await dialog.getByRole('button', { name: 'Add first review' }).click();
		await dialog.getByRole('radio', { name: 'Set period manually' }).check();
		await expect(dialog.locator('#rf-overrideFiscalYear')).toHaveValue('');
	});

	test('sends exactly the chosen historical year', async ({ page }) => {
		const calls = await openApp(page, {
			detail: (symbol) => unassessedDetailDto(symbol),
			append: () => mutationDto(assessedDetailDto('AAPL', { symbolRevision: 8 }))
		});
		const dialog = await openDrawer(page);
		await dialog.getByRole('button', { name: 'Add first review' }).click();
		await dialog.locator('#rf-period').selectOption('Q1');
		await dialog.locator('#rf-fiscalYear').selectOption('1900');
		await dialog.getByRole('radio', { name: 'Intact', exact: true }).check();
		await dialog.getByRole('button', { name: 'Save review' }).click();

		await expect(dialog.getByTestId('research-feedback')).toBeVisible();
		expect(calls.append[0].body).toMatchObject({
			reportingPeriod: { fiscalYear: 1900, period: 'Q1' }
		});
	});

	test('a correction keeps the stored year, even a far one, without changing it', async ({
		page
	}) => {
		const calls = await openApp(page, {
			detail: (symbol) =>
				assessedDetailDto(symbol, {
					review: { reportingPeriod: { fiscalYear: 2019, period: 'Q2' } }
				}),
			edit: () => mutationDto(assessedDetailDto('AAPL', { symbolRevision: 8 }))
		});
		const dialog = await openDrawer(page);
		await dialog.getByRole('button', { name: 'Edit current review' }).click();
		await expect(dialog.locator('#rf-fiscalYear')).toHaveValue('2019');
		await expect(dialog.locator('#rf-period')).toHaveValue('Q2');
		await dialog.getByLabel('Comment').fill('Only the comment changes.');
		await dialog.getByRole('button', { name: 'Save correction' }).click();

		await expect(dialog.getByTestId('research-feedback')).toBeVisible();
		expect(calls.edit[0].body).toMatchObject({
			reportingPeriod: { fiscalYear: 2019, period: 'Q2' }
		});
	});

	test('the manual period uses the same bounded selector', async ({ page }) => {
		await openApp(page, { detail: (symbol) => assessedDetailDto(symbol) });
		const dialog = await openDrawer(page);
		await dialog.getByRole('button', { name: 'Add review' }).click();
		await dialog.getByRole('radio', { name: 'Set period manually' }).check();
		const select = dialog.locator('#rf-overrideFiscalYear');
		await expect(select).toHaveValue('');
		await expect(select.locator('option[value="1900"]')).toHaveCount(1);
		await expect(select.locator('option[value="2100"]')).toHaveCount(1);
	});
});

test.describe('Validation', () => {
	test('marks only the invalid control and focuses the first one', async ({ page }) => {
		const calls = await openApp(page, { detail: (symbol) => unassessedDetailDto(symbol) });
		const dialog = await openDrawer(page);
		await dialog.getByRole('button', { name: 'Add first review' }).click();
		// A valid period but the year deliberately cleared: the year is wrong, the period is not.
		await dialog.locator('#rf-fiscalYear').selectOption('');
		await dialog.locator('#rf-period').selectOption('Q3');
		await dialog.getByRole('radio', { name: 'Intact', exact: true }).check();
		await dialog.getByRole('button', { name: 'Save review' }).click();

		await expect(dialog.locator('#rf-fiscalYear')).toHaveAttribute('aria-invalid', 'true');
		await expect(dialog.locator('#rf-period')).not.toHaveAttribute('aria-invalid', 'true');
		await expect(dialog.locator('#rf-fiscalYear')).toBeFocused();
		await expect(dialog.getByText('Choose a fiscal year between 1900 and 2100.')).toBeVisible();
		expect(calls.append).toHaveLength(0);

		// Fixing the year is all it takes; the period was never in doubt.
		await dialog.locator('#rf-fiscalYear').selectOption('2026');
		await dialog.getByRole('button', { name: 'Save review' }).click();
		await expect(dialog.locator('[aria-invalid="true"]')).toHaveCount(0);
	});

	test('focuses the thesis options when the thesis is the first problem', async ({ page }) => {
		await openApp(page, { detail: (symbol) => unassessedDetailDto(symbol) });
		const dialog = await openDrawer(page);
		await dialog.getByRole('button', { name: 'Add first review' }).click();
		await dialog.locator('#rf-period').selectOption('Q4');
		await dialog.locator('#rf-fiscalYear').selectOption('2026');
		await dialog.getByRole('button', { name: 'Save review' }).click();

		const group = dialog.getByRole('radiogroup', { name: 'Thesis status' });
		await expect(group).toHaveAttribute('aria-invalid', 'true');
		await expect(group.getByRole('radio').first()).toBeFocused();
		await expect(dialog.getByText('Choose a thesis status.')).toBeVisible();
	});

	test('shows no preview result while required input is invalid', async ({ page }) => {
		await openApp(page, { detail: (symbol) => assessedDetailDto(symbol) });
		const dialog = await openDrawer(page);
		await dialog.getByRole('button', { name: 'Add review' }).click();
		await fillMinimalReview(dialog, 'At risk');
		await expect(dialog.getByTestId('form-next-review')).toContainText('FY');
		await expect(dialog.locator('[data-preview-row="thesis"]')).toContainText('At risk');

		await dialog.getByLabel('Review date').fill('');
		await expect(dialog.getByTestId('form-next-review')).toContainText(
			'Complete the required fields'
		);
		await expect(dialog.locator('[data-preview-row]')).toHaveCount(0);
	});
});

test.describe('Schedule intent and the outcome preview', () => {
	test('shows the next review period once, in the schedule section', async ({ page }) => {
		await openApp(page, { detail: (symbol) => assessedDetailDto(symbol) });
		const dialog = await openDrawer(page);
		await dialog.getByRole('button', { name: 'Add review' }).click();
		await fillMinimalReview(dialog);

		// Q4 FY2026 with a quarterly plan rolls over into Q1 FY2027.
		await dialog.getByRole('radio', { name: 'Quarterly', exact: true }).check();
		const next = dialog.getByTestId('form-next-review');
		await expect(next).toContainText('Q1 FY2027');
		await expect(next).toContainText('Automatic schedule');
		await expect(dialog.getByText('Review outcome preview')).toBeVisible();
		await expect(dialog.locator('[data-preview-row]')).not.toContainText(['Next review period']);
		await expect(dialog.getByText('Preview of the result')).toHaveCount(0);
		await expect(dialog.getByText(/earnings anchor/i)).toHaveCount(0);
	});

	test('an unchanged event-driven review preserves the regular schedule, a changed frequency does not', async ({
		page
	}) => {
		await openApp(page, { detail: (symbol) => assessedDetailDto(symbol) });
		const dialog = await openDrawer(page);
		await dialog.getByRole('button', { name: 'Add review' }).click();
		await dialog.locator('#rf-reviewType').selectOption('EVENT_DRIVEN');
		await dialog.getByRole('radio', { name: 'Under observation', exact: true }).check();
		await expect(dialog.getByText('Regular review schedule remains unchanged.')).toBeVisible();

		await dialog.getByRole('radio', { name: 'Annually', exact: true }).check();
		await expect(dialog.getByText('Regular review schedule remains unchanged.')).toHaveCount(0);
		await expect(dialog.locator('[data-preview-row="frequency"]')).toContainText('Annually');
		await expect(dialog.locator('[data-preview-row="frequency"]')).toContainText('was Quarterly');
	});

	test('a backdated review says the current thesis remains unchanged', async ({ page }) => {
		await openApp(page, { detail: (symbol) => assessedDetailDto(symbol) });
		const dialog = await openDrawer(page);
		await dialog.getByRole('button', { name: 'Add review' }).click();
		await fillMinimalReview(dialog, 'At risk');
		await dialog.getByLabel('Review date').fill('2025-01-15');
		await expect(dialog.getByText(/Current thesis remains unchanged/)).toBeVisible();
		await expect(dialog.locator('[data-preview-row="thesis"]')).toContainText('Intact');
	});

	test('an explicit manual period wins, is labelled so and warns when it is earlier', async ({
		page
	}) => {
		const calls = await openApp(page, {
			detail: (symbol) => assessedDetailDto(symbol),
			append: () => mutationDto(assessedDetailDto('AAPL', { symbolRevision: 8 }))
		});
		const dialog = await openDrawer(page);
		await dialog.getByRole('button', { name: 'Add review' }).click();
		await fillMinimalReview(dialog);
		await dialog.getByRole('radio', { name: 'Quarterly', exact: true }).check();
		await dialog.getByRole('radio', { name: 'Set period manually' }).check();
		await dialog.locator('#rf-overridePeriod').selectOption('Q1');
		await dialog.locator('#rf-overrideFiscalYear').selectOption('2026');

		const next = dialog.getByTestId('form-next-review');
		await expect(next).toContainText('Q1 FY2026');
		await expect(next).toContainText('Manual schedule');
		await expect(next).toContainText('is earlier than the automatic plan');
		await dialog.getByRole('button', { name: 'Save review' }).click();
		await expect(dialog.getByTestId('research-feedback')).toBeVisible();
		expect(calls.append[0].body).toMatchObject({
			reviewFrequency: 'QUARTERLY',
			nextReviewPeriodOverride: { fiscalYear: 2026, period: 'Q1' }
		});
	});

	test('keeping an existing manual period sends that period explicitly', async ({ page }) => {
		const calls = await openApp(page, {
			detail: manualDetail,
			append: () => mutationDto(assessedDetailDto('AAPL', { symbolRevision: 8 }))
		});
		const dialog = await openDrawer(page);
		await dialog.getByRole('button', { name: 'Add review' }).click();
		await fillMinimalReview(dialog);
		// Offered because one exists; an earnings review would otherwise reset it.
		await dialog.getByRole('radio', { name: 'Keep existing manual period' }).check();
		await expect(dialog.locator('#rf-overridePeriod')).toHaveValue('H1');
		await expect(dialog.locator('#rf-overrideFiscalYear')).toHaveValue('2028');
		await expect(dialog.getByTestId('form-next-review')).toContainText('H1 FY2028');
		await dialog.getByRole('button', { name: 'Save review' }).click();

		await expect(dialog.getByTestId('research-feedback')).toBeVisible();
		expect(calls.append[0].body.nextReviewPeriodOverride).toEqual(MANUAL);
		expect('reviewFrequency' in calls.append[0].body).toBe(false);
	});

	test('standard handling omits the override and the preview shows what it would do', async ({
		page
	}) => {
		const calls = await openApp(page, {
			detail: manualDetail,
			append: () => mutationDto(assessedDetailDto('AAPL', { symbolRevision: 8 }))
		});
		const dialog = await openDrawer(page);
		await dialog.getByRole('button', { name: 'Add review' }).click();
		await fillMinimalReview(dialog);
		await expect(dialog.getByRole('radio', { name: 'Apply standard handling' })).toBeChecked();
		// An earnings review resets the manual period: the preview, not a guess, says so.
		await expect(dialog.getByText('Result: the automatic schedule is used.')).toBeVisible();
		await expect(dialog.locator('[data-preview-row="manual"]')).toContainText('Reset');
		await dialog.getByRole('button', { name: 'Save review' }).click();

		await expect(dialog.getByTestId('research-feedback')).toBeVisible();
		expect('nextReviewPeriodOverride' in calls.append[0].body).toBe(false);
	});

	test('a correction shows the stored manual period and can reset it with an explicit null', async ({
		page
	}) => {
		const calls = await openApp(page, {
			detail: manualDetail,
			edit: () => mutationDto(assessedDetailDto('AAPL', { symbolRevision: 8 }))
		});
		const dialog = await openDrawer(page);
		await dialog.getByRole('button', { name: 'Edit current review' }).click();
		await expect(dialog.getByRole('radio', { name: 'Keep existing manual period' })).toBeChecked();
		await expect(dialog.locator('#rf-overrideFiscalYear')).toHaveValue('2028');
		// Nothing changed: nothing to send.
		await expect(dialog.getByRole('button', { name: 'Save correction' })).toBeDisabled();

		await dialog.getByRole('radio', { name: 'Reset to automatic schedule' }).check();
		await expect(dialog.locator('#rf-overrideFiscalYear')).toHaveCount(0);
		await expect(dialog.getByTestId('form-next-review')).toContainText('Automatic schedule');
		await dialog.getByRole('button', { name: 'Save correction' }).click();

		await expect(dialog.getByTestId('research-feedback')).toBeVisible();
		expect(calls.edit[0].body.nextReviewPeriodOverride).toBeNull();
		expect(calls.edit[0].body.reviewFrequency).toBe('QUARTERLY');
	});

	test('toggling the manual period off and on again restores it and leaves no stray change', async ({
		page
	}) => {
		await openApp(page, { detail: manualDetail });
		const dialog = await openDrawer(page);
		await dialog.getByRole('button', { name: 'Edit current review' }).click();
		await dialog.getByRole('radio', { name: 'Reset to automatic schedule' }).check();
		await dialog.getByRole('radio', { name: 'Keep existing manual period' }).check();
		await expect(dialog.locator('#rf-overridePeriod')).toHaveValue('H1');
		await expect(dialog.getByText('No changes to save')).toBeVisible();
		// Back at the stored values, so closing needs no confirmation.
		await page.keyboard.press('Escape');
		await expect(drawer(page)).toBeHidden();
		await expect(confirmationDialog(page)).toHaveCount(0);
	});

	test('keeps and clears the frequency distinctly on an append', async ({ page }) => {
		const calls = await openApp(page, {
			detail: (symbol) => assessedDetailDto(symbol),
			append: () => mutationDto(assessedDetailDto('AAPL', { symbolRevision: 8 }))
		});
		const dialog = await openDrawer(page);
		await dialog.getByRole('button', { name: 'Add review' }).click();
		await expect(dialog.getByRole('radio', { name: 'Keep existing (Quarterly)' })).toBeChecked();
		await fillMinimalReview(dialog);
		await dialog.getByRole('button', { name: 'Save review' }).click();
		await expect(dialog.getByTestId('research-feedback')).toBeVisible();
		expect('reviewFrequency' in calls.append[0].body).toBe(false);
	});
});

test.describe('Responsive drawer form', () => {
	// eslint-disable-next-line no-empty-pattern -- Playwright requires the object-destructuring form even with no fixtures used
	test.beforeEach(({}, testInfo) => {
		test.skip(
			testInfo.project.name !== 'chromium-desktop',
			'resizes the viewport itself; one project is enough'
		);
	});

	const LONG = 'A deliberately long, unbroken-looking sentence about margins and backlog. '.repeat(
		12
	);

	for (const width of [375, 768, 900, 1280] as const) {
		test(`has no horizontal overflow and reachable first/last fields at ${width}px`, async ({
			page
		}, testInfo) => {
			await page.setViewportSize({ width, height: width === 375 ? 812 : 800 });
			await openApp(page, {
				detail: (symbol) =>
					assessedDetailDto(symbol, {
						review: {
							monitoringFocus: LONG.slice(0, 240),
							comment: LONG.slice(0, 900),
							nextReviewPeriodOverride: MANUAL
						},
						summary: { nextReviewPeriod: MANUAL, nextReviewPeriodSource: 'override' }
					})
			});
			const dialog = await openDrawer(page);
			await page.screenshot({ path: testInfo.outputPath(`read-${width}.png`) });
			await testInfo.attach(`read-${width}.png`, {
				path: testInfo.outputPath(`read-${width}.png`),
				contentType: 'image/png'
			});

			await dialog.getByRole('button', { name: 'Edit current review' }).click();
			// Validation errors and the manual controls are on screen together with long text.
			await dialog.getByLabel('Review date').fill('');
			await dialog.getByRole('radio', { name: 'Keep existing manual period' }).check();
			await dialog.getByRole('button', { name: 'Save correction' }).click();
			await expect(dialog.getByText('Enter the review date.')).toBeVisible();
			await expect(dialog.getByLabel('Review date')).toBeFocused();
			await page.screenshot({ path: testInfo.outputPath(`form-top-${width}.png`) });
			await testInfo.attach(`form-top-${width}.png`, {
				path: testInfo.outputPath(`form-top-${width}.png`),
				contentType: 'image/png'
			});

			const body = dialog.locator('.panel-body');
			await body.evaluate((element) => element.scrollTo(0, element.scrollHeight));
			await page.screenshot({ path: testInfo.outputPath(`form-bottom-${width}.png`) });
			await testInfo.attach(`form-bottom-${width}.png`, {
				path: testInfo.outputPath(`form-bottom-${width}.png`),
				contentType: 'image/png'
			});

			const geometry = await page.evaluate(() => {
				const panelBody = document.querySelector('.research-dialog .panel-body') as HTMLElement;
				const header = document.querySelector('.research-dialog .panel-header') as HTMLElement;
				const actions = document.querySelector('.review-form .actions') as HTMLElement;
				const lastField = document.querySelector('#rf-reassessmentTriggers') as HTMLElement;
				const date = document.querySelector('#rf-reviewedAt') as HTMLElement;
				const type = document.querySelector('#rf-reviewType') as HTMLElement;
				return {
					pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
					bodyOverflow: panelBody.scrollWidth - panelBody.clientWidth,
					lastFieldBottom: lastField.getBoundingClientRect().bottom,
					actionsTop: actions.getBoundingClientRect().top,
					actionsBottom: actions.getBoundingClientRect().bottom,
					viewport: window.innerHeight,
					headerBottom: header.getBoundingClientRect().bottom,
					dateTop: date.getBoundingClientRect().top,
					typeTop: type.getBoundingClientRect().top
				};
			});
			expect(geometry.pageOverflow).toBeLessThanOrEqual(0);
			expect(geometry.bodyOverflow).toBeLessThanOrEqual(0);
			// Scrolled to the end, the last field sits above the action bar, not behind it.
			expect(geometry.lastFieldBottom).toBeLessThanOrEqual(geometry.actionsTop + 0.5);
			expect(geometry.actionsBottom).toBeLessThanOrEqual(geometry.viewport + 0.5);
			await expect(dialog.getByRole('button', { name: 'Save correction' })).toBeInViewport();
			await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeInViewport();

			// The first field is reachable below the header, too.
			await body.evaluate((element) => element.scrollTo(0, 0));
			const first = await page.evaluate(() => {
				const header = document.querySelector('.research-dialog .panel-header') as HTMLElement;
				const date = document.querySelector('#rf-reviewedAt') as HTMLElement;
				return date.getBoundingClientRect().top - header.getBoundingClientRect().bottom;
			});
			expect(first).toBeGreaterThanOrEqual(0);

			// Date and type share a row where the drawer is wide enough, and stack when it is not.
			if (width >= 768) {
				expect(Math.abs(geometry.dateTop - geometry.typeTop)).toBeLessThan(2);
			} else {
				expect(geometry.typeTop).toBeGreaterThan(geometry.dateTop + 20);
			}
		});
	}

	test('the draft survives a Table/Card switch while the drawer is open', async ({ page }) => {
		await openApp(page, { detail: (symbol) => assessedDetailDto(symbol) });
		const dialog = await openDrawer(page);
		await dialog.getByRole('button', { name: 'Add review' }).click();
		await dialog.locator('#rf-period').selectOption('Q4');
		await dialog.locator('#rf-fiscalYear').selectOption('2031');
		await dialog.getByRole('radio', { name: 'Set period manually' }).check();
		await dialog.locator('#rf-overrideFiscalYear').selectOption('2035');

		await page.setViewportSize({ width: 900, height: 900 });
		await expect(page.getByRole('table')).toHaveCount(0);
		await expect(dialog.locator('#rf-period')).toHaveValue('Q4');
		await expect(dialog.locator('#rf-fiscalYear')).toHaveValue('2031');
		await expect(dialog.locator('#rf-overrideFiscalYear')).toHaveValue('2035');
		await expect(dialog.getByRole('radio', { name: 'Set period manually' })).toBeChecked();
	});
});

test.describe('Add-review form (screenshots for review)', () => {
	for (const width of [375, 1280] as const) {
		test(`first review with a manual schedule at ${width}px`, async ({ page }, testInfo) => {
			test.skip(testInfo.project.name !== 'chromium-desktop', 'resizes the viewport itself');
			await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
			await openApp(page, { detail: (symbol) => unassessedDetailDto(symbol) });
			const dialog = await openDrawer(page);
			await dialog.getByRole('button', { name: 'Add first review' }).click();
			await fillMinimalReview(dialog, 'Under observation');
			await dialog.getByRole('radio', { name: 'Semi-annually' }).check();
			await dialog.getByRole('radio', { name: 'Set period manually' }).check();
			await dialog.locator('#rf-overridePeriod').selectOption('H2');
			await dialog.locator('#rf-overrideFiscalYear').selectOption('2027');
			await dialog.getByTestId('form-next-review').scrollIntoViewIfNeeded();
			await expect(dialog.getByTestId('form-next-review')).toContainText('H2 FY2027');
			await page.screenshot({ path: testInfo.outputPath(`add-schedule-${width}.png`) });
			await testInfo.attach(`add-schedule-${width}.png`, {
				path: testInfo.outputPath(`add-schedule-${width}.png`),
				contentType: 'image/png'
			});
		});
	}
});
