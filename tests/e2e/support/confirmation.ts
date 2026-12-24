import type { Locator, Page } from '@playwright/test';
import { expect } from './test';

/**
 * The application-owned confirmation dialog (TASK-075, `ConfirmDialog`). These helpers use real
 * mouse clicks on its buttons; keyboard behaviour is covered in `destructive-confirmation.spec.ts`.
 */
export function confirmationDialog(page: Page): Locator {
	return page.getByRole('alertdialog');
}

export const DELETE_WATCHLIST_TITLE = 'Delete watchlist?';
export const DISCARD_REVIEW_TITLE = 'Discard your unsaved review?';

export function deletionDescription(name: string): string {
	return `Watchlist "${name}" will be deleted. This cannot be undone.`;
}

/** Opens the deletion confirmation of the active Watchlist `name`. */
export async function requestWatchlistDeletion(page: Page, name: string): Promise<Locator> {
	await page.getByRole('button', { name: `Remove watchlist "${name}"` }).click();
	const dialog = confirmationDialog(page);
	await expect(dialog).toHaveAccessibleName(DELETE_WATCHLIST_TITLE);
	await expect(dialog).toHaveAccessibleDescription(deletionDescription(name));
	return dialog;
}

/** Requests and explicitly confirms the deletion of the active Watchlist `name`. */
export async function confirmWatchlistDeletion(page: Page, name: string): Promise<void> {
	const dialog = await requestWatchlistDeletion(page, name);
	await dialog.getByRole('button', { name: 'Delete watchlist' }).click();
	await expect(dialog).toHaveCount(0);
}

/** Answers an open discard confirmation with a click: `keep` keeps the draft, `discard` drops it. */
export async function answerDiscard(page: Page, answer: 'keep' | 'discard'): Promise<void> {
	const dialog = confirmationDialog(page);
	await expect(dialog).toHaveAccessibleName(DISCARD_REVIEW_TITLE);
	await dialog
		.getByRole('button', { name: answer === 'keep' ? 'Keep editing' : 'Discard review' })
		.click();
	await expect(dialog).toHaveCount(0);
}
