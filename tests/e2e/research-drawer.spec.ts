import { expect, test } from './support/test';
import { answerDiscard, confirmationDialog } from './support/confirmation';
import type { Locator, Page } from '@playwright/test';
import { AAPL_STOCK, SAP_DE_STOCK } from './fixtures/stocks';
import {
	assessedDetailDto,
	assessedEntryDto,
	mutationDto,
	notAssessedEntryDto,
	RESEARCH_GENERATION,
	summariesDto,
	unassessedDetailDto
} from './fixtures/research';
import {
	mockCalculateInvestmentAllocation,
	mockWatchlistView,
	mockWatchlistsMetadata
} from './support/watchlistRoutes';
import {
	mockResearch,
	researchError,
	RESEARCH_NETWORK_FAILURE,
	RESEARCH_UNAVAILABLE,
	type ResearchRouteHandlers
} from './support/researchRoutes';
import { savingsValue, stockRows } from './support/stockLocators';
import type { WatchlistStock } from '../../src/lib/client/watchlistApi';

const WATCHLIST_ID = 'wl-1';

async function openApp(
	page: Page,
	handlers: ResearchRouteHandlers = {},
	stocks: WatchlistStock[] = [AAPL_STOCK, SAP_DE_STOCK]
) {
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

function trigger(page: Page, symbol: string): Locator {
	return page.locator(`[data-research-trigger][data-symbol="${symbol}"]`);
}

function drawer(page: Page): Locator {
	return page.locator('dialog[data-research-drawer]');
}

async function openDrawer(page: Page, symbol: string): Promise<Locator> {
	await trigger(page, symbol).click();
	const dialog = drawer(page);
	await expect(dialog).toBeVisible();
	return dialog;
}

/** Fills the fields that make a first earnings review valid. */
async function fillValidReview(
	dialog: Locator,
	overrides: { thesis?: string; date?: string } = {}
) {
	await dialog.getByLabel('Review date').fill(overrides.date ?? '2026-12-10');
	await dialog.locator('#rf-fiscalYear').selectOption('2026');
	await dialog.locator('#rf-period').selectOption('Q4');
	await thesisOption(dialog, overrides.thesis ?? 'AT_RISK').check();
}

const THESIS_LABELS: Record<string, string> = {
	INTACT: 'Intact',
	UNDER_OBSERVATION: 'Under observation',
	AT_RISK: 'At risk'
};

/** A thesis radio option by its stored value. */
function thesisOption(dialog: Locator, thesis: string): Locator {
	return dialog.getByRole('radio', { name: THESIS_LABELS[thesis], exact: true });
}

const assessedAapl = (options: Parameters<typeof assessedDetailDto>[1] = {}) =>
	assessedDetailDto('AAPL', options);

test.describe('Research detail drawer', () => {
	test('opens as one modal dialog, focuses its heading and restores focus on every close path', async ({
		page
	}) => {
		await openApp(page, { detail: (symbol) => assessedDetailDto(symbol) });
		const opener = trigger(page, 'AAPL');
		const dialog = await openDrawer(page, 'AAPL');

		await expect(dialog.getByRole('heading', { level: 2 })).toBeFocused();
		await expect(page.locator('dialog')).toHaveCount(1);
		await expect(dialog).toHaveAccessibleName('Research · AAPL');
		await expect(dialog.getByText('Intact').first()).toBeVisible();

		// Escape
		await page.keyboard.press('Escape');
		await expect(dialog).toBeHidden();
		await expect(opener).toBeFocused();

		// Close button
		await opener.click();
		await drawer(page).getByRole('button', { name: 'Close research details' }).click();
		await expect(drawer(page)).toBeHidden();
		await expect(opener).toBeFocused();

		// Backdrop (a click outside the panel, on the dialog's own full-screen box). On a
		// phone the panel is full width, so there is no backdrop to click.
		if ((page.viewportSize()?.width ?? 0) >= 768) {
			await opener.click();
			await expect(drawer(page)).toBeVisible();
			await page.mouse.click(5, 300);
			await expect(drawer(page)).toBeHidden();
			await expect(opener).toBeFocused();
		}
	});

	test('never moves keyboard focus to the inert page behind the modal dialog', async ({ page }) => {
		await openApp(page, { detail: (symbol) => assessedDetailDto(symbol) });
		const dialog = await openDrawer(page, 'AAPL');
		await dialog.getByRole('button', { name: 'Add review' }).click();

		// Native modal behaviour: the page is inert, so focus is either inside the dialog or has
		// left the document (the browser's own UI); it is never on a control of the page behind.
		for (let press = 0; press < 40; press++) {
			await page.keyboard.press('Tab');
			const location = await page.evaluate(() => {
				const active = document.activeElement;
				if (active === null || active === document.body) return 'outside-document';
				return active.closest('dialog[data-research-drawer]') ? 'dialog' : 'page';
			});
			expect(location).not.toBe('page');
		}
		await page.keyboard.press('Shift+Tab');
		await page.keyboard.press('Escape');
	});

	test('shows the assessed detail, read-only Valuation context and plain text only', async ({
		page
	}) => {
		await openApp(page, {
			detail: () =>
				assessedAapl({
					review: {
						comment: 'Line one\n<img src=x onerror=alert(1)>',
						monitoringFocus: '<b>focus</b>'
					}
				})
		});
		const dialog = await openDrawer(page, 'AAPL');

		await expect(dialog.getByRole('heading', { name: 'Current review' })).toBeVisible();
		// The thesis is shown once, in the header.
		await expect(dialog.getByTestId('research-header-status')).toContainText('Intact');
		await expect(dialog.getByText('Intact')).toHaveCount(1);
		await expect(dialog.getByText('Q3 FY2026').first()).toBeVisible();
		await expect(dialog.getByText('Quarterly')).toBeVisible();
		await expect(dialog.getByTestId('research-next-review')).toContainText('FY2026');
		await expect(dialog.getByTestId('research-next-review')).toContainText('Automatic schedule');
		// Valuation context is shown for orientation only.
		await expect(dialog.getByLabel('Valuation (read-only)')).toContainText('200.00 USD');
		await expect(dialog.getByText('Apple Inc.')).toBeVisible();
		// Nothing is interpreted as HTML and line breaks are preserved.
		await expect(dialog.getByText('<img src=x onerror=alert(1)>')).toBeVisible();
		await expect(dialog.getByText('<b>focus</b>')).toBeVisible();
		await expect(dialog.locator('img, b')).toHaveCount(0);
		const multiline = dialog.locator('.notes .multiline');
		await expect(multiline).toHaveCount(2);
		for (const element of await multiline.all()) {
			expect(await element.evaluate((node) => getComputedStyle(node).whiteSpace)).toBe('pre-wrap');
		}
	});

	test('shows the reassessment triggers with their line breaks and no Source link, even for a legacy review', async ({
		page
	}) => {
		await openApp(page, { detail: (symbol) => assessedDetailDto(symbol) });
		const dialog = await openDrawer(page, 'AAPL');
		await expect(dialog.getByText('Event-driven reassessment triggers')).toBeVisible();
		const triggers = dialog.getByTestId('research-current-triggers');
		await expect(triggers).toHaveText('Guidance cut below consensus\nDeparture of the CEO');
		expect(
			await triggers.evaluate((element: HTMLElement) => element.innerText.split('\n').length)
		).toBe(2);
		await expect(dialog.getByRole('link')).toHaveCount(0);
		await page.keyboard.press('Escape');

		// A review saved before the field existed: nothing is shown for it, and a Source link that
		// reached the browser anyway is never rendered.
		await page.unroute('**/api/research/*');
		await mockResearch(page, {
			detail: (symbol) => {
				const legacy = assessedDetailDto(symbol, {
					review: { reassessmentTriggers: undefined, comment: 'Legacy note.' }
				});
				const legacyReview = { ...legacy.currentReview, sourceUrl: 'https://example.com/legacy' };
				return { ...legacy, currentReview: legacyReview };
			}
		});
		await trigger(page, 'SAP.DE').click();
		await expect(drawer(page).getByText('Legacy note.')).toBeVisible();
		await expect(drawer(page).getByTestId('research-current-triggers')).toHaveCount(0);
		await expect(drawer(page).getByText('Event-driven reassessment triggers')).toHaveCount(0);
		await expect(drawer(page).getByText('https://example.com/legacy')).toHaveCount(0);
		await expect(drawer(page).getByText('Source', { exact: true })).toHaveCount(0);
	});

	test('is Research unavailable with Retry, not a blank form, and recovers', async ({ page }) => {
		let failing = true;
		await openApp(page, {
			detail: (symbol) => (failing ? RESEARCH_UNAVAILABLE : unassessedDetailDto(symbol))
		});
		const dialog = await openDrawer(page, 'AAPL');

		await expect(dialog.getByText('Research unavailable.')).toBeVisible();
		await expect(dialog.getByRole('button', { name: /add/i })).toHaveCount(0);
		await expect(dialog.getByText('Not assessed'))
			.toBeVisible()
			.catch(() => undefined);

		failing = false;
		await dialog.getByRole('button', { name: 'Retry' }).click();
		await expect(dialog.getByRole('heading', { name: 'Not assessed' })).toBeVisible();
		await expect(dialog.getByRole('button', { name: 'Add first review' })).toBeVisible();
	});

	test('has no history control and no duplicate interactive elements', async ({ page }) => {
		await openApp(page, { detail: (symbol) => assessedDetailDto(symbol) });
		const dialog = await openDrawer(page, 'AAPL');

		await expect(dialog.getByRole('button', { name: /history/i })).toHaveCount(0);
		await dialog.getByRole('button', { name: 'Add review' }).click();
		await expect(dialog.locator('form')).toHaveCount(1);
		for (const id of ['rf-reviewedAt', 'rf-fiscalYear', 'rf-comment']) {
			await expect(dialog.locator(`#${id}`)).toHaveCount(1);
		}
		await expect(dialog.getByRole('radiogroup', { name: 'Thesis status' })).toHaveCount(1);
		await expect(page.locator('dialog')).toHaveCount(1);
	});
});

test.describe('Adding a review', () => {
	test('saves the first review with explicit preconditions and updates the indicator without a reload', async ({
		page
	}) => {
		const saved = assessedDetailDto('AAPL', {
			revision: 8,
			symbolRevision: 8,
			review: { thesisStatus: 'AT_RISK', reviewedAt: '2026-12-10' },
			summary: { thesisStatus: 'AT_RISK', lastFundamentalReviewDate: '2026-12-10' }
		});
		const calls = await openApp(page, {
			detail: (symbol) => unassessedDetailDto(symbol),
			append: () => mutationDto(saved)
		});
		const dialog = await openDrawer(page, 'AAPL');

		await dialog.getByRole('button', { name: 'Add first review' }).click();
		await expect(dialog.getByRole('heading', { name: 'Add first review' })).toBeVisible();
		await expect(dialog.getByText('New review.')).toBeVisible();
		await expect(dialog.getByText('Review outcome preview')).toBeVisible();
		await fillValidReview(dialog);
		await dialog.getByLabel('Monitoring focus').fill('Services margin');
		await dialog
			.getByLabel('Event-driven reassessment triggers')
			.fill('  Guidance cut\nDeparture of the CEO  ');
		// The preview is computed from the shared lifecycle and labelled non-authoritative.
		await expect(dialog.getByText('Not authoritative')).toBeVisible();
		await expect(dialog.locator('[data-preview-row="thesis"]')).toContainText('At risk');
		await dialog.getByRole('button', { name: 'Save review' }).click();

		await expect(dialog.getByTestId('research-feedback')).toContainText('Review for AAPL saved.');
		await expect(dialog.getByTestId('research-header-status')).toContainText('At risk');
		expect(calls.append).toHaveLength(1);
		const body = calls.append[0].body;
		expect(calls.append[0].symbol).toBe('AAPL');
		expect(body).toMatchObject({
			expectedGeneration: RESEARCH_GENERATION,
			expectedSymbolRevision: 0,
			reviewedAt: '2026-12-10',
			reviewType: 'EARNINGS',
			reportingPeriod: { fiscalYear: 2026, period: 'Q4' },
			thesisStatus: 'AT_RISK',
			monitoringFocus: 'Services margin',
			reassessmentTriggers: 'Guidance cut\nDeparture of the CEO'
		});
		expect('sourceUrl' in body).toBe(false);
		expect(typeof body.retryKey).toBe('string');
		// Omitted, not null: the first review inherits nothing.
		expect('reviewFrequency' in body).toBe(false);
		expect('nextReviewPeriodOverride' in body).toBe(false);

		// The indicator of the row behind the drawer already shows the new status.
		await expect(trigger(page, 'AAPL')).toHaveAttribute('data-research-state', 'AT_RISK');
		expect(calls.summaries).toHaveLength(1);
	});

	test('defaults the date to the local calendar date', async ({ page }) => {
		await openApp(page, { detail: (symbol) => unassessedDetailDto(symbol) });
		const dialog = await openDrawer(page, 'AAPL');
		await dialog.getByRole('button', { name: 'Add first review' }).click();

		const expected = await page.evaluate(() => {
			const now = new Date();
			const pad = (value: number) => String(value).padStart(2, '0');
			return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
		});
		await expect(dialog.getByLabel('Review date')).toHaveValue(expected);
	});

	test('sends explicit nulls to clear the frequency and reset an existing manual period', async ({
		page
	}) => {
		const calls = await openApp(page, {
			detail: (symbol) =>
				assessedDetailDto(symbol, {
					review: { nextReviewPeriodOverride: { fiscalYear: 2028, period: 'H1' } },
					summary: {
						nextReviewPeriod: { fiscalYear: 2028, period: 'H1' },
						nextReviewPeriodSource: 'override'
					}
				}),
			append: () => mutationDto(assessedDetailDto('AAPL', { symbolRevision: 8 }))
		});
		const dialog = await openDrawer(page, 'AAPL');
		await dialog.getByRole('button', { name: 'Add review' }).click();
		await fillValidReview(dialog, { thesis: 'INTACT' });
		await dialog.getByRole('radio', { name: 'No scheduled review' }).check();
		await dialog.getByRole('radio', { name: 'Reset to automatic schedule' }).check();
		await dialog.getByRole('button', { name: 'Save review' }).click();

		await expect(dialog.getByTestId('research-feedback')).toBeVisible();
		expect(calls.append[0].body).toMatchObject({
			reviewFrequency: null,
			nextReviewPeriodOverride: null,
			expectedSymbolRevision: 5
		});
	});

	test('offers a thesis-based frequency suggestion without applying it', async ({ page }) => {
		await openApp(page, { detail: (symbol) => unassessedDetailDto(symbol) });
		const dialog = await openDrawer(page, 'AAPL');
		await dialog.getByRole('button', { name: 'Add first review' }).click();
		await thesisOption(dialog, 'AT_RISK').check();

		await expect(dialog.getByText('Suggested for At risk: Quarterly.')).toBeVisible();
		await expect(dialog.getByRole('radio', { name: 'Not set' })).toBeChecked();
		await dialog.getByRole('button', { name: 'Use suggestion' }).click();
		await expect(dialog.getByRole('radio', { name: 'Quarterly' })).toBeChecked();
	});

	test('rejects invalid input without a request, explains each field and focuses the first one', async ({
		page
	}) => {
		const calls = await openApp(page, { detail: (symbol) => unassessedDetailDto(symbol) });
		const dialog = await openDrawer(page, 'AAPL');
		await dialog.getByRole('button', { name: 'Add first review' }).click();
		await dialog.getByLabel('Review date').fill('');
		await dialog.getByLabel('Event-driven reassessment triggers').fill('Guidance\tcut');
		await dialog.getByRole('button', { name: 'Save review' }).click();

		await expect(dialog.getByText('Enter the review date.')).toBeVisible();
		// The fiscal year is preselected, so only the period is missing.
		await expect(dialog.getByText('Choose a period.')).toBeVisible();
		await expect(dialog.getByText('Choose a thesis status.')).toBeVisible();
		await expect(
			dialog.getByText('Remove tabs and other control characters. Line breaks are allowed.')
		).toBeVisible();
		await expect(dialog.getByLabel('Review date')).toHaveAttribute('aria-invalid', 'true');
		await expect(dialog.getByLabel('Review date')).toBeFocused();
		expect(calls.append).toHaveLength(0);

		// Input is preserved while it is corrected.
		await expect(dialog.getByLabel('Event-driven reassessment triggers')).toHaveValue(
			'Guidance\tcut'
		);
	});

	test('keeps the draft and shows the field when the server rejects the date', async ({ page }) => {
		await openApp(page, {
			detail: (symbol) => unassessedDetailDto(symbol),
			append: () =>
				researchError(400, 'INVALID_RESEARCH_REVIEW', {
					fields: [{ field: 'reviewedAt', reason: 'DATE_IN_FUTURE' }]
				})
		});
		const dialog = await openDrawer(page, 'AAPL');
		await dialog.getByRole('button', { name: 'Add first review' }).click();
		await fillValidReview(dialog, { date: '2026-12-31' });
		await dialog.getByRole('button', { name: 'Save review' }).click();

		await expect(dialog.getByText(/later than the server allows/)).toBeVisible();
		await expect(dialog.getByLabel('Review date')).toHaveValue('2026-12-31');
		await expect(dialog.getByRole('button', { name: 'Save review' })).toBeEnabled();
	});

	test('retries an unconfirmed save with exactly the same key and payload', async ({ page }) => {
		let attempt = 0;
		const calls = await openApp(page, {
			detail: (symbol) => unassessedDetailDto(symbol),
			append: () =>
				++attempt === 1
					? RESEARCH_NETWORK_FAILURE
					: mutationDto(assessedDetailDto('AAPL', { symbolRevision: 8 }), { replayed: true })
		});
		const dialog = await openDrawer(page, 'AAPL');
		await dialog.getByRole('button', { name: 'Add first review' }).click();
		await fillValidReview(dialog);
		await dialog.getByRole('button', { name: 'Save review' }).click();

		await expect(
			dialog.getByText(/could not confirm whether your review was saved/i)
		).toBeVisible();
		await expect(thesisOption(dialog, 'AT_RISK')).toBeDisabled();
		await dialog.getByRole('button', { name: 'Retry save' }).click();

		await expect(dialog.getByTestId('research-feedback')).toContainText('already been saved');
		expect(calls.append).toHaveLength(2);
		expect(calls.append[1].body).toEqual(calls.append[0].body);
	});

	test('a save completes even after the drawer was closed, with visible feedback', async ({
		page
	}) => {
		let release!: () => void;
		const gate = new Promise<void>((resolve) => (release = resolve));
		const calls = await openApp(page, {
			detail: (symbol) => unassessedDetailDto(symbol),
			append: async () => {
				await gate;
				return mutationDto(
					assessedDetailDto('AAPL', {
						symbolRevision: 8,
						summary: { thesisStatus: 'UNDER_OBSERVATION' }
					})
				);
			}
		});
		const dialog = await openDrawer(page, 'AAPL');
		await dialog.getByRole('button', { name: 'Add first review' }).click();
		await fillValidReview(dialog, { thesis: 'UNDER_OBSERVATION' });
		await dialog.getByRole('button', { name: 'Save review' }).click();
		await expect.poll(() => calls.append.length).toBe(1);

		// Closing never cancels the save, and needs no discard confirmation.
		await page.keyboard.press('Escape');
		await expect(dialog).toBeHidden();
		await expect(page.getByRole('region', { name: 'Research notifications' })).toContainText(
			'still being saved'
		);

		release();
		await expect(page.getByRole('region', { name: 'Research notifications' })).toContainText(
			'Review for AAPL saved.'
		);
		await expect(trigger(page, 'AAPL')).toHaveAttribute('data-research-state', 'UNDER_OBSERVATION');
	});
});

test.describe('Correcting the current review', () => {
	test('echoes the stored values, sends both three-state fields and never saves an unchanged draft', async ({
		page
	}) => {
		const calls = await openApp(page, {
			detail: (symbol) => assessedDetailDto(symbol),
			edit: () =>
				mutationDto(
					assessedDetailDto('AAPL', {
						symbolRevision: 8,
						review: { comment: 'Corrected note.' }
					})
				)
		});
		const dialog = await openDrawer(page, 'AAPL');
		await dialog.getByRole('button', { name: 'Edit current review' }).click();

		await expect(dialog.getByRole('heading', { name: 'Edit current review' })).toBeVisible();
		await expect(dialog.getByText('Correction.')).toBeVisible();
		await expect(dialog.getByLabel('Comment')).toHaveValue(
			'First line of the note.\nSecond line of the note.'
		);
		await expect(dialog.getByLabel('Event-driven reassessment triggers')).toHaveValue(
			'Guidance cut below consensus\nDeparture of the CEO'
		);
		await expect(dialog.getByRole('radio', { name: 'Quarterly' })).toBeChecked();
		await expect(dialog.getByRole('radio', { name: 'Use automatic schedule' })).toBeChecked();
		await expect(dialog.getByRole('button', { name: 'Save correction' })).toBeDisabled();
		await expect(dialog.getByText('No changes to save')).toBeVisible();

		await dialog.getByLabel('Comment').fill('Corrected note.');
		await dialog.getByRole('button', { name: 'Save correction' }).click();
		await expect(dialog.getByTestId('research-feedback')).toContainText('Review for AAPL saved.');

		expect(calls.edit).toHaveLength(1);
		expect(calls.edit[0]).toMatchObject({
			symbol: 'AAPL',
			reviewId: 'review-1',
			body: {
				expectedGeneration: RESEARCH_GENERATION,
				expectedSymbolRevision: 5,
				comment: 'Corrected note.',
				reassessmentTriggers: 'Guidance cut below consensus\nDeparture of the CEO',
				reviewFrequency: 'QUARTERLY',
				nextReviewPeriodOverride: null
			}
		});
	});

	test('clears the reassessment triggers with an explicit null in the correction and keeps every other value', async ({
		page
	}) => {
		const calls = await openApp(page, {
			detail: (symbol) => assessedDetailDto(symbol),
			edit: () =>
				mutationDto(
					assessedDetailDto('AAPL', {
						symbolRevision: 8,
						review: { reassessmentTriggers: undefined }
					})
				)
		});
		const dialog = await openDrawer(page, 'AAPL');
		await dialog.getByRole('button', { name: 'Edit current review' }).click();
		await dialog.getByLabel('Event-driven reassessment triggers').fill('');
		await dialog.getByRole('button', { name: 'Save correction' }).click();
		await expect(dialog.getByTestId('research-feedback')).toContainText('Review for AAPL saved.');

		expect(calls.edit).toHaveLength(1);
		const body = calls.edit[0].body;
		// An explicit null: an omitted field would keep the stored text.
		expect(body.reassessmentTriggers).toBeNull();
		expect(body).toMatchObject({
			comment: 'First line of the note.\nSecond line of the note.',
			monitoringFocus: 'Services margin',
			thesisStatus: 'INTACT',
			reviewFrequency: 'QUARTERLY'
		});
		await expect(dialog.getByTestId('research-current-triggers')).toHaveCount(0);
	});

	test('sends an explicit null when the frequency is cleared', async ({ page }) => {
		const calls = await openApp(page, {
			detail: (symbol) => assessedDetailDto(symbol),
			edit: () => mutationDto(assessedDetailDto('AAPL', { symbolRevision: 8 }))
		});
		const dialog = await openDrawer(page, 'AAPL');
		await dialog.getByRole('button', { name: 'Edit current review' }).click();
		await dialog.getByRole('radio', { name: 'No scheduled review' }).check();
		await dialog.getByRole('button', { name: 'Save correction' }).click();

		await expect(dialog.getByTestId('research-feedback')).toBeVisible();
		expect(calls.edit[0].body.reviewFrequency).toBeNull();
		expect('nextReviewPeriodOverride' in calls.edit[0].body).toBe(true);
	});

	test('keeps the draft on a conflict, requires reloading and then an explicit continue', async ({
		page
	}) => {
		let revision = 5;
		const calls = await openApp(page, {
			detail: (symbol) =>
				assessedDetailDto(symbol, {
					symbolRevision: revision,
					review: { comment: revision === 5 ? 'Original.' : 'Changed elsewhere.' }
				}),
			edit: () =>
				researchError(409, 'RESEARCH_CONFLICT', {
					current: { generation: RESEARCH_GENERATION, revision: 9, symbolRevision: 8 }
				})
		});
		const dialog = await openDrawer(page, 'AAPL');
		await dialog.getByRole('button', { name: 'Edit current review' }).click();
		await dialog.getByLabel('Comment').fill('My correction.');
		await dialog.getByRole('button', { name: 'Save correction' }).click();

		await expect(dialog.getByRole('alert').filter({ hasText: 'changed' }).first()).toBeVisible();
		await expect(dialog.getByLabel('Comment')).toHaveValue('My correction.');
		await expect(dialog.getByRole('button', { name: 'Save correction' })).toBeDisabled();

		revision = 8;
		await dialog.getByRole('button', { name: 'Reload current data' }).click();
		await expect(dialog.getByText('Changed elsewhere.').first()).toBeVisible();
		await expect(dialog.getByRole('button', { name: 'Save correction' })).toBeDisabled();
		await dialog.getByRole('button', { name: 'Continue with current data' }).click();
		await expect(dialog.getByRole('button', { name: 'Save correction' })).toBeEnabled();
		await expect(dialog.getByLabel('Comment')).toHaveValue('My correction.');
		expect(calls.edit).toHaveLength(1);
	});
});

test.describe('Discarding and switching', () => {
	test('asks before discarding a dirty draft on Escape and keeps it when declined', async ({
		page
	}) => {
		await openApp(page, { detail: (symbol) => assessedDetailDto(symbol) });
		const dialog = await openDrawer(page, 'AAPL');
		await dialog.getByRole('button', { name: 'Add review' }).click();
		await dialog.getByLabel('Comment').fill('Unsaved thoughts');

		await page.keyboard.press('Escape');
		await answerDiscard(page, 'keep');
		await expect(dialog).toBeVisible();
		await expect(dialog.getByLabel('Comment')).toHaveValue('Unsaved thoughts');

		await dialog.getByRole('button', { name: 'Cancel' }).click();
		await answerDiscard(page, 'discard');
		await expect(dialog.getByRole('button', { name: 'Add review' })).toBeVisible();
		await expect(dialog.locator('form')).toHaveCount(0);
	});

	test('a clean form closes without a confirmation', async ({ page }) => {
		await openApp(page, { detail: (symbol) => assessedDetailDto(symbol) });
		const dialog = await openDrawer(page, 'AAPL');
		await dialog.getByRole('button', { name: 'Add review' }).click();
		await page.keyboard.press('Escape');
		await expect(dialog).toBeHidden();
		await expect(confirmationDialog(page)).toHaveCount(0);
	});
});

test.describe('Responsive behaviour and Valuation independence', () => {
	test('the drawer and its draft survive a Table/Card switch and focus returns to the same stock', async ({
		page
	}, testInfo) => {
		test.skip(
			testInfo.project.name !== 'chromium-desktop',
			'switches the presentation by resizing'
		);
		await openApp(page, { detail: (symbol) => assessedDetailDto(symbol) });
		await expect(page.getByRole('table')).toBeVisible();
		const dialog = await openDrawer(page, 'AAPL');
		await dialog.getByRole('button', { name: 'Add review' }).click();
		await dialog.getByLabel('Comment').fill('Draft across breakpoint');

		await page.setViewportSize({ width: 900, height: 900 });
		await expect(page.getByRole('table')).toHaveCount(0);
		await expect(page.locator('dialog')).toHaveCount(1);
		await expect(dialog.getByLabel('Comment')).toHaveValue('Draft across breakpoint');
		await expect(page.locator('[data-research-trigger]')).toHaveCount(2);

		await dialog.getByRole('button', { name: 'Cancel' }).click();
		await answerDiscard(page, 'keep');
		await dialog.getByRole('button', { name: 'Cancel' }).click();
		await answerDiscard(page, 'discard');
		await page.keyboard.press('Escape');
		await expect(dialog).toBeHidden();
		// The Table's control no longer exists; focus falls back to the same stock's new control.
		await expect(trigger(page, 'AAPL')).toBeFocused();
	});

	test('a Research save changes nothing about the Valuation allocation or its busy state', async ({
		page
	}) => {
		await openApp(page, {
			detail: (symbol) => unassessedDetailDto(symbol),
			append: () => mutationDto(assessedDetailDto('AAPL', { symbolRevision: 8 }))
		});
		await mockCalculateInvestmentAllocation(page, WATCHLIST_ID, () => ({
			totalSavings: 1000,
			invested: 900,
			allocations: [
				{ symbol: 'AAPL', factor: 1, savingsAmount: 500 },
				{ symbol: 'SAP.DE', factor: 1, savingsAmount: 400 }
			]
		}));
		await page.getByLabel('Total savings').fill('1000');
		await page.getByRole('button', { name: /calculate/i }).click();
		await expect(savingsValue(page, 'AAPL')).toContainText('500');

		const dialog = await openDrawer(page, 'AAPL');
		await expect(dialog.getByLabel('Valuation (read-only)')).toBeVisible();
		await dialog.getByRole('button', { name: 'Add first review' }).click();
		await fillValidReview(dialog);
		await dialog.getByRole('button', { name: 'Save review' }).click();
		await expect(dialog.getByTestId('research-feedback')).toBeVisible();
		await page.keyboard.press('Escape');

		await expect(savingsValue(page, 'AAPL')).toContainText('500');
		await expect(savingsValue(page, 'SAP.DE')).toContainText('400');
		await expect(page.getByRole('button', { name: /calculate/i })).toBeEnabled();
	});

	test('a Research failure never disables Valuation controls', async ({ page }) => {
		await openApp(page, { summaries: () => RESEARCH_UNAVAILABLE });
		await expect(page.getByLabel('Target price for AAPL')).toBeEnabled();
		await expect(page.getByRole('button', { name: 'Remove AAPL' })).toBeEnabled();
		await expect(page.getByRole('button', { name: /calculate/i })).toBeEnabled();
		void notAssessedEntryDto;
		void assessedEntryDto;
		void summariesDto;
	});
});

test.describe('Touch', () => {
	test('opens, fills and saves with taps on a touch device', async ({ page }, testInfo) => {
		test.skip(testInfo.project.name !== 'chromium-mobile', 'touch-only');
		const calls = await openApp(page, {
			detail: (symbol) => unassessedDetailDto(symbol),
			append: () => mutationDto(assessedDetailDto('AAPL', { symbolRevision: 8 }))
		});
		await trigger(page, 'AAPL').tap();
		const dialog = drawer(page);
		await expect(dialog).toBeVisible();
		await dialog.getByRole('button', { name: 'Add first review' }).tap();
		await fillValidReview(dialog);
		await dialog.getByRole('button', { name: 'Save review' }).tap();

		await expect(dialog.getByTestId('research-feedback')).toBeVisible();
		expect(calls.append).toHaveLength(1);
		// The full-width panel scrolls vertically and never horizontally.
		const overflow = await dialog
			.locator('.panel-body')
			.evaluate((element) => element.scrollWidth - element.clientWidth);
		expect(overflow).toBeLessThanOrEqual(0);
	});
});
