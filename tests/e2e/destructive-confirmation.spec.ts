import type { Locator, Page } from '@playwright/test';
import { expect, test } from './support/test';
import { AAPL_STOCK, SAP_DE_STOCK } from './fixtures/stocks';
import { assessedDetailDto, historyDto, reviewListDto } from './fixtures/research';
import { mockResearch } from './support/researchRoutes';
import {
	mockDeleteWatchlist,
	mockWatchlistView,
	mockWatchlistsMetadata,
	type RouteCallRecorder
} from './support/watchlistRoutes';
import {
	DELETE_WATCHLIST_TITLE,
	DISCARD_REVIEW_TITLE,
	answerDiscard,
	confirmationDialog,
	confirmationElement,
	deletionDescription
} from './support/confirmation';

/**
 * Application-owned confirmation of destructive actions (TASK-075). Every interaction here is a
 * real keyboard or mouse input against the page's own dialog; no native browser dialog is
 * involved (the suite fails on any, see `support/test.ts`). The keyboard rules are the web's on
 * every platform: Enter and Space activate the focused button, Escape cancels.
 */

/**
 * Holds Enter down: one keydown, then auto-repeated keydowns (`repeat: true`), then the keyup.
 * Returns how many dialogs closed meanwhile. A repeat that activated a dialog button would close
 * it (and the next repeat could reopen it), so the count must stay 0. Non-bubbling `close`
 * events still pass the document's capture phase.
 */
async function holdEnter(page: Page, repeats = 5): Promise<number> {
	await page.evaluate(() => {
		const counter = window as unknown as { dialogCloses: number };
		counter.dialogCloses = 0;
		document.addEventListener('close', () => (counter.dialogCloses += 1), true);
	});
	await page.keyboard.down('Enter');
	for (let index = 0; index < repeats; index += 1) {
		await page.keyboard.down('Enter');
	}
	await page.keyboard.up('Enter');
	return page.evaluate(() => (window as unknown as { dialogCloses: number }).dialogCloses);
}

async function expectFocusInside(dialog: Locator): Promise<void> {
	expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
}

test.describe('Watchlist deletion confirmation', () => {
	let deleteCalls: RouteCallRecorder;

	test.beforeEach(async ({ page }) => {
		await mockWatchlistsMetadata(page, {
			activeWatchlistId: 'wl-2',
			watchlists: [
				{ id: 'wl-1', name: 'Main' },
				{ id: 'wl-2', name: 'Dividend' }
			]
		});
		await mockWatchlistView(page, 'wl-2', {
			id: 'wl-2',
			name: 'Dividend',
			stocks: [AAPL_STOCK],
			warnings: []
		});
		await mockWatchlistView(page, 'wl-1', {
			id: 'wl-1',
			name: 'Main',
			stocks: [SAP_DE_STOCK],
			warnings: []
		});
		deleteCalls = await mockDeleteWatchlist(page, 'wl-2', {
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name: 'Main' }]
		});
		await page.goto('/');
		await expect(page.getByText('Apple Inc.')).toBeVisible();
	});

	function deleteControl(page: Page): Locator {
		return page.getByRole('button', { name: 'Remove watchlist "Dividend"' });
	}

	async function openWithKeyboard(page: Page, key: 'Enter' | ' ' = 'Enter'): Promise<Locator> {
		await deleteControl(page).focus();
		await page.keyboard.press(key);
		const dialog = confirmationDialog(page);
		await expect(dialog).toBeVisible();
		return dialog;
	}

	test('opens with the safe action focused and an accessible title and description', async ({
		page
	}) => {
		const dialog = await openWithKeyboard(page);

		await expect(dialog).toHaveAccessibleName(DELETE_WATCHLIST_TITLE);
		await expect(dialog).toHaveAccessibleDescription(deletionDescription('Dividend'));
		await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
		await expect(dialog.getByRole('button', { name: 'Delete watchlist' })).toBeVisible();
		await expect(confirmationDialog(page)).toHaveCount(1);
		expect(deleteCalls.calls).toEqual([]);
	});

	test('Enter on the focused Cancel cancels, deletes nothing and returns focus', async ({
		page
	}) => {
		const dialog = await openWithKeyboard(page);
		await page.keyboard.press('Enter');

		await expect(dialog).toHaveCount(0);
		await expect(deleteControl(page)).toBeFocused();
		await expect(page.getByRole('tab', { name: 'Dividend' })).toHaveAttribute(
			'aria-selected',
			'true'
		);
		expect(deleteCalls.calls).toEqual([]);
	});

	for (const key of ['Enter', ' '] as const) {
		test(`${key === 'Enter' ? 'Enter' : 'Space'} on the focused delete control fires its native click once and opens the confirmation`, async ({
			page
		}) => {
			await page.evaluate(() => {
				const counter = window as unknown as { deleteClicks: number };
				counter.deleteClicks = 0;
				document.addEventListener(
					'click',
					(event) => {
						if (
							(event.target as Element).closest('[aria-label="Remove watchlist \\"Dividend\\""]')
						) {
							counter.deleteClicks += 1;
						}
					},
					true
				);
			});
			await deleteControl(page).focus();
			await expect(deleteControl(page)).toBeFocused();
			await page.keyboard.press(key);

			const dialog = confirmationDialog(page);
			await expect(dialog).toHaveCount(1);
			await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
			expect(
				await page.evaluate(() => (window as unknown as { deleteClicks: number }).deleteClicks)
			).toBe(1);
			expect(deleteCalls.calls).toEqual([]);
		});
	}

	test('the delete control is reached with Tab right after the active tab and opens with Enter', async ({
		page,
		browserName
	}) => {
		test.skip(
			browserName === 'webkit',
			'macOS WebKit tabs to buttons only with full keyboard access, which Playwright cannot enable'
		);
		// Dividend is the active and the last direct tab in both projects (the delete control
		// follows the tablist in the DOM, TASK-075).
		await page.getByRole('tab', { name: 'Dividend' }).focus();
		await page.keyboard.press('Tab');
		await expect(deleteControl(page)).toBeFocused();
		await page.keyboard.press('Enter');

		await expect(confirmationDialog(page)).toHaveCount(1);
		await page.keyboard.press('Escape');
		await expect(deleteControl(page)).toBeFocused();
		// Focus is back before the application has settled the cancellation (on the queued
		// `close` event); a Space activation in between is ignored by the pending-deletion guard.
		await expect(confirmationElement(page)).toHaveCount(0);
		await page.keyboard.press(' ');
		await expect(confirmationDialog(page)).toHaveCount(1);
		expect(deleteCalls.calls).toEqual([]);
	});

	test('Space opens the confirmation, and Space on the focused Cancel cancels', async ({
		page
	}) => {
		const dialog = await openWithKeyboard(page, ' ');
		await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
		await page.keyboard.press(' ');

		await expect(dialog).toHaveCount(0);
		await expect(deleteControl(page)).toBeFocused();
		expect(deleteCalls.calls).toEqual([]);
	});

	test('Escape cancels and returns focus', async ({ page }) => {
		const dialog = await openWithKeyboard(page);
		await page.keyboard.press('Escape');

		await expect(dialog).toHaveCount(0);
		await expect(deleteControl(page)).toBeFocused();
		expect(deleteCalls.calls).toEqual([]);
	});

	test('Tab and Shift+Tab cycle between the two buttons and never leave the dialog', async ({
		page
	}) => {
		const dialog = await openWithKeyboard(page);
		const cancel = dialog.getByRole('button', { name: 'Cancel' });
		const confirm = dialog.getByRole('button', { name: 'Delete watchlist' });

		for (const [key, expected] of [
			['Tab', confirm],
			['Tab', cancel],
			['Tab', confirm],
			['Shift+Tab', cancel],
			['Shift+Tab', confirm],
			['Shift+Tab', cancel]
		] as const) {
			await page.keyboard.press(key);
			await expect(expected).toBeFocused();
			await expectFocusInside(dialog);
		}
		expect(deleteCalls.calls).toEqual([]);
	});

	test('a held Enter on the delete control opens the confirmation once and never confirms', async ({
		page
	}) => {
		await deleteControl(page).focus();
		expect(await holdEnter(page)).toBe(0);

		const dialog = confirmationDialog(page);
		await expect(dialog).toHaveCount(1);
		await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
		expect(deleteCalls.calls).toEqual([]);

		// On the destructive button, only a fresh keypress confirms; its auto-repeat adds nothing.
		await page.keyboard.press('Tab');
		await expect(dialog.getByRole('button', { name: 'Delete watchlist' })).toBeFocused();
		await page.keyboard.down('Enter');
		await page.keyboard.down('Enter');
		await page.keyboard.up('Enter');
		await expect.poll(() => deleteCalls.calls).toEqual(['wl-2']);
	});

	test('Enter on the destructive button deletes exactly the captured target once and focuses the remaining tab', async ({
		page
	}) => {
		const dialog = await openWithKeyboard(page);
		await page.keyboard.press('Tab');
		await expect(dialog.getByRole('button', { name: 'Delete watchlist' })).toBeFocused();
		await page.keyboard.press('Enter');

		await expect(dialog).toHaveCount(0);
		await expect.poll(() => deleteCalls.calls).toEqual(['wl-2']);
		await expect(page.getByRole('tab', { name: 'Dividend' })).toHaveCount(0);
		const remaining = page.getByRole('tab', { name: 'Main' });
		await expect(remaining).toHaveAttribute('aria-selected', 'true');
		await expect(remaining).toBeFocused();
		await expect(page.getByText('SAP SE')).toBeVisible();
		expect(deleteCalls.calls).toEqual(['wl-2']);
	});

	test('mouse: Cancel and the backdrop cancel; a double activation of Delete deletes once', async ({
		page,
		browserName
	}) => {
		await deleteControl(page).click();
		const dialog = confirmationDialog(page);
		await dialog.getByRole('button', { name: 'Cancel' }).click();
		await expect(dialog).toHaveCount(0);
		if (browserName !== 'webkit') {
			// Focus returns to the control that had it. On macOS WebKit a click does not focus a
			// button (platform convention), so there the previously focused element gets it back.
			await expect(deleteControl(page)).toBeFocused();
		}

		await deleteControl(page).click();
		await expect(dialog).toBeVisible();
		await page.mouse.click(4, 4); // the backdrop, outside the dialog box
		await expect(dialog).toHaveCount(0);
		expect(deleteCalls.calls).toEqual([]);

		await deleteControl(page).click();
		// Two activations in the same task, before the dialog can unmount: it settles once.
		await dialog
			.getByRole('button', { name: 'Delete watchlist' })
			.evaluate((button: HTMLButtonElement) => {
				button.click();
				button.click();
			});
		await expect.poll(() => deleteCalls.calls).toEqual(['wl-2']);
		await expect(page.getByRole('tab', { name: 'Main' })).toHaveAttribute('aria-selected', 'true');
		expect(deleteCalls.calls).toEqual(['wl-2']);
	});
});

test.describe('Watchlist deletion confirmation outcomes', () => {
	test('deleting the last Watchlist moves focus to the Watchlist name input', async ({ page }) => {
		await mockWatchlistsMetadata(page, {
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name: 'Main' }]
		});
		await mockWatchlistView(page, 'wl-1', { id: 'wl-1', name: 'Main', stocks: [], warnings: [] });
		const deleteCalls = await mockDeleteWatchlist(page, 'wl-1', { watchlists: [] });
		await page.goto('/');

		await page.getByRole('button', { name: 'Remove watchlist "Main"' }).focus();
		await page.keyboard.press('Enter');
		await page.keyboard.press('Tab');
		await page.keyboard.press('Enter');

		await expect.poll(() => deleteCalls.calls).toEqual(['wl-1']);
		await expect(page.getByText('No watchlist has been created yet.')).toBeVisible();
		await expect(page.getByLabel('Watchlist name')).toBeFocused();
	});

	test('a failed deletion keeps the Watchlist, reports the error and returns focus to the delete control', async ({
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
		const deleteCalls = await mockDeleteWatchlist(page, 'wl-1', {
			status: 502,
			body: { error: { code: 'STORAGE_UNAVAILABLE', message: 'Unable to delete right now.' } }
		});
		await page.goto('/');

		const control = page.getByRole('button', { name: 'Remove watchlist "Main"' });
		await control.focus();
		await page.keyboard.press('Enter');
		await page.keyboard.press('Tab');
		await page.keyboard.press('Enter');

		await expect.poll(() => deleteCalls.calls).toEqual(['wl-1']);
		await expect(page.getByRole('alert')).toContainText('Unable to delete right now.');
		await expect(page.getByRole('tab', { name: 'Main' })).toHaveAttribute('aria-selected', 'true');
		await expect(control).toBeEnabled();
		await expect(control).toBeFocused();
	});
});

test.describe('Research draft discard confirmation', () => {
	test.beforeEach(async ({ page }) => {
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
		await mockResearch(page, {
			detail: (symbol) => assessedDetailDto(symbol),
			history: (symbol) => historyDto(symbol, reviewListDto('h', 2))
		});
		await page.goto('/');
		await page.locator('[data-research-trigger][data-symbol="AAPL"]').click();
		const drawer = researchDrawer(page);
		await expect(drawer).toBeVisible();
		await drawer.getByRole('button', { name: 'Add review' }).click();
		await drawer.getByLabel('Comment').fill('Unsaved thoughts');
	});

	function researchDrawer(page: Page): Locator {
		return page.locator('dialog[data-research-drawer]');
	}

	async function expectDraftKept(page: Page): Promise<void> {
		await expect(researchDrawer(page)).toBeVisible();
		await expect(researchDrawer(page).getByLabel('Comment')).toHaveValue('Unsaved thoughts');
	}

	test('Escape asks above the Research dialog with Keep editing focused; Enter keeps the draft and focus', async ({
		page
	}) => {
		const comment = researchDrawer(page).getByLabel('Comment');
		await comment.focus();
		await page.keyboard.press('Escape');

		const dialog = confirmationDialog(page);
		await expect(dialog).toHaveAccessibleName(DISCARD_REVIEW_TITLE);
		await expect(dialog).toHaveAccessibleDescription(
			'Your changes to this review have not been saved and will be lost.'
		);
		await expect(dialog.getByRole('button', { name: 'Keep editing' })).toBeFocused();
		await page.keyboard.press('Enter');

		await expect(dialog).toHaveCount(0);
		await expectDraftKept(page);
		await expect(comment).toBeFocused();
	});

	test('Space keeps the draft; Escape closes only the confirmation, never the Research dialog', async ({
		page
	}) => {
		const cancelForm = researchDrawer(page).getByRole('button', { name: 'Cancel' });
		await cancelForm.focus();
		await page.keyboard.press(' ');
		const dialog = confirmationDialog(page);
		await expect(dialog.getByRole('button', { name: 'Keep editing' })).toBeFocused();
		await page.keyboard.press(' ');
		await expect(dialog).toHaveCount(0);
		await expectDraftKept(page);
		await expect(cancelForm).toBeFocused();

		await page.keyboard.press('Enter');
		await expect(dialog).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(dialog).toHaveCount(0);
		await expectDraftKept(page);
		await expect(cancelForm).toBeFocused();
	});

	test('Tab and Shift+Tab stay inside the confirmation, not the Research dialog below', async ({
		page
	}) => {
		await page.keyboard.press('Escape');
		const dialog = confirmationDialog(page);
		const keep = dialog.getByRole('button', { name: 'Keep editing' });
		const discard = dialog.getByRole('button', { name: 'Discard review' });

		for (const [key, expected] of [
			['Tab', discard],
			['Tab', keep],
			['Shift+Tab', discard],
			['Shift+Tab', keep]
		] as const) {
			await page.keyboard.press(key);
			await expect(expected).toBeFocused();
			await expectFocusInside(dialog);
		}
		await page.keyboard.press('Escape');
		await expectDraftKept(page);
	});

	test('a held Enter on the form Cancel opens the confirmation once and keeps the draft', async ({
		page
	}) => {
		await researchDrawer(page).getByRole('button', { name: 'Cancel' }).focus();
		expect(await holdEnter(page)).toBe(0);

		const dialog = confirmationDialog(page);
		await expect(dialog).toHaveCount(1);
		await expect(dialog.getByRole('button', { name: 'Keep editing' })).toBeFocused();
		await expectDraftKept(page);
	});

	test('keyboard: only Discard review discards, and the requested navigation then happens', async ({
		page
	}) => {
		const history = researchDrawer(page).getByRole('tab', { name: /^History/ });
		await history.focus();
		await page.keyboard.press('Enter');
		const dialog = confirmationDialog(page);
		await expect(dialog).toBeVisible();
		await page.keyboard.press('Tab');
		await expect(dialog.getByRole('button', { name: 'Discard review' })).toBeFocused();
		await page.keyboard.press('Enter');

		await expect(dialog).toHaveCount(0);
		await expect(history).toHaveAttribute('aria-selected', 'true');
		await expect(history).toBeFocused();
		await expect(researchDrawer(page).getByLabel('Comment')).toHaveCount(0);
	});

	/** Records Research requests that could change data (anything but GET). */
	function recordResearchMutations(page: Page): string[] {
		const mutations: string[] = [];
		page.on('request', (request) => {
			if (request.url().includes('/api/research/') && request.method() !== 'GET') {
				mutations.push(`${request.method()} ${request.url()}`);
			}
		});
		return mutations;
	}

	/** Counts `close` events of the Research dialog element (the application never closes it). */
	async function countBrowserCloses(page: Page): Promise<() => Promise<number>> {
		await researchDrawer(page).evaluate((element) => {
			const counter = window as unknown as { researchCloses: number };
			counter.researchCloses = 0;
			element.addEventListener('close', () => (counter.researchCloses += 1));
		});
		return () =>
			page.evaluate(() => (window as unknown as { researchCloses: number }).researchCloses);
	}

	test('repeated Escape keeps the Research dialog consistent with the application and the draft intact', async ({
		page,
		browserName
	}) => {
		const mutations = recordResearchMutations(page);
		const browserCloses = await countBrowserCloses(page);
		const dialog = confirmationDialog(page);
		const comment = researchDrawer(page).getByLabel('Comment');

		// No other input in between: each Escape either asks (odd) or keeps the draft (even).
		for (let press = 1; press <= 8; press += 1) {
			await page.keyboard.press('Escape');
			if (press % 2 === 1) {
				await expect(dialog).toHaveAccessibleName(DISCARD_REVIEW_TITLE);
				expect(await comment.inputValue()).toBe('Unsaved thoughts');
			} else {
				await expect(dialog).toHaveCount(0);
				// The application still shows the dialog, so it is really open again.
				await expect(researchDrawer(page)).toBeVisible();
				await expect(comment).toHaveValue('Unsaved thoughts');
			}
		}
		if (browserName === 'chromium') {
			// Proves the scenario is reproduced: Chromium closed the dialog itself at least once.
			expect(await browserCloses()).toBeGreaterThan(0);
		}
		expect(mutations).toEqual([]);

		// Only an explicit discard drops the draft, and the same stock opens again.
		await page.keyboard.press('Escape');
		await answerDiscard(page, 'discard');
		await expect(researchDrawer(page)).toHaveCount(0);
		await page.locator('[data-research-trigger][data-symbol="AAPL"]').click();
		await expect(researchDrawer(page)).toBeVisible();
		await expect(researchDrawer(page).getByRole('button', { name: 'Add review' })).toBeVisible();
		await expect(researchDrawer(page).getByLabel('Comment')).toHaveCount(0);
		expect(mutations).toEqual([]);
	});

	test('a browser-initiated close without cancel asks, and keeping the draft shows the dialog again with focus restored', async ({
		page,
		browserName
	}) => {
		const mutations = recordResearchMutations(page);
		const comment = researchDrawer(page).getByLabel('Comment');
		await comment.focus();

		// The browser closes the dialog directly (no `cancel` event, no application request).
		await researchDrawer(page).evaluate((element: HTMLDialogElement) => element.close());
		const dialog = confirmationDialog(page);
		await expect(dialog).toHaveAccessibleName(DISCARD_REVIEW_TITLE);
		await expect(dialog.getByRole('button', { name: 'Keep editing' })).toBeFocused();
		await page.keyboard.press('Enter');

		await expect(dialog).toHaveCount(0);
		await expect(researchDrawer(page)).toBeVisible();
		expect(await researchDrawer(page).evaluate((element: HTMLDialogElement) => element.open)).toBe(
			true
		);
		await expect(comment).toHaveValue('Unsaved thoughts');
		await expect(comment).toBeFocused();
		// Shown again as a modal dialog (top layer, page behind it inert).
		expect(await researchDrawer(page).evaluate((element) => element.matches(':modal'))).toBe(true);

		// Closed by the browser again, then explicitly discarded: it unmounts, and reopens cleanly.
		await researchDrawer(page).evaluate((element: HTMLDialogElement) => element.close());
		await answerDiscard(page, 'discard');
		await expect(researchDrawer(page)).toHaveCount(0);
		if (browserName !== 'webkit') {
			// Back to the opener; on macOS WebKit the click that opened the drawer did not focus it.
			await expect(page.locator('[data-research-trigger][data-symbol="AAPL"]')).toBeFocused();
		}
		await page.locator('[data-research-trigger][data-symbol="AAPL"]').click();
		await expect(researchDrawer(page)).toBeVisible();
		await expect(researchDrawer(page).getByLabel('Comment')).toHaveCount(0);
		expect(mutations).toEqual([]);
	});

	test('a browser-initiated close with no unsaved changes closes the dialog in the application too', async ({
		page
	}) => {
		await researchDrawer(page).getByRole('button', { name: 'Cancel' }).click();
		await answerDiscard(page, 'discard');
		await expect(researchDrawer(page).locator('form')).toHaveCount(0);

		await researchDrawer(page).evaluate((element: HTMLDialogElement) => element.close());
		await expect(researchDrawer(page)).toHaveCount(0);
		await expect(confirmationDialog(page)).toHaveCount(0);

		await page.locator('[data-research-trigger][data-symbol="AAPL"]').click();
		await expect(researchDrawer(page)).toBeVisible();
	});

	test('mouse: Keep editing keeps the draft, Discard review closes the form', async ({ page }) => {
		const drawer = researchDrawer(page);
		const dialog = confirmationDialog(page);

		await drawer.getByRole('button', { name: 'Cancel' }).click();
		await dialog.getByRole('button', { name: 'Keep editing' }).click();
		await expect(dialog).toHaveCount(0);
		await expectDraftKept(page);

		await drawer.getByRole('button', { name: 'Cancel' }).click();
		await dialog.getByRole('button', { name: 'Discard review' }).click();
		await expect(dialog).toHaveCount(0);
		await expect(drawer).toBeVisible();
		await expect(drawer.locator('form')).toHaveCount(0);
		await expect(drawer.getByRole('button', { name: 'Add review' })).toBeVisible();
	});
});
