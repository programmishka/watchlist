import { expect, test } from './support/test';
import { AAPL_STOCK, SAP_DE_STOCK } from './fixtures/stocks';
import {
	mockCreateWatchlist,
	mockDeleteWatchlist,
	mockSelectActiveWatchlist,
	mockWatchlistView,
	mockWatchlistsMetadata
} from './support/watchlistRoutes';

test.describe('Watchlist management', () => {
	test('creates the first watchlist and loads its empty state', async ({ page }) => {
		await mockWatchlistsMetadata(page, { watchlists: [] });
		const createCalls = await mockCreateWatchlist(page, (name) => ({
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name }]
		}));
		await mockWatchlistView(page, 'wl-1', { id: 'wl-1', name: 'Main', stocks: [], warnings: [] });

		await page.goto('/');
		await expect(page.getByText('No watchlist has been created yet.')).toBeVisible();

		const input = page.getByLabel('Watchlist name');
		await input.fill('Main');
		await page.getByRole('button', { name: 'Add watchlist' }).click();

		// click() does not wait for the request; poll until the route handler has recorded it.
		await expect.poll(() => createCalls.calls).toEqual(['Main']);
		await expect(page.getByRole('tab', { name: 'Main' })).toHaveAttribute('aria-selected', 'true');
		await expect(page.getByText('This watchlist is empty.')).toBeVisible();
		await expect(input).toHaveValue('');
	});

	test('creates an additional watchlist and activates it without a separate active-watchlist PUT', async ({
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
		const createCalls = await mockCreateWatchlist(page, (name) => ({
			activeWatchlistId: 'wl-2',
			watchlists: [
				{ id: 'wl-1', name: 'Main' },
				{ id: 'wl-2', name }
			]
		}));
		await mockWatchlistView(page, 'wl-2', {
			id: 'wl-2',
			name: 'Dividend',
			stocks: [SAP_DE_STOCK],
			warnings: []
		});
		const activeCalls = await mockSelectActiveWatchlist(page, (watchlistId) => ({
			activeWatchlistId: watchlistId,
			watchlists: [
				{ id: 'wl-1', name: 'Main' },
				{ id: 'wl-2', name: 'Dividend' }
			]
		}));

		await page.goto('/');
		await page.getByLabel('Watchlist name').fill('Dividend');
		await page.getByRole('button', { name: 'Add watchlist' }).click();

		await expect.poll(() => createCalls.calls).toEqual(['Dividend']);
		// "Main" remains a direct tab on desktop, or moves into the responsive
		// overflow menu on mobile (TASK-035) — either way, the important
		// guarantee here is that the newly created watchlist becomes active.
		await expect(page.getByRole('tab', { name: 'Dividend' })).toHaveAttribute(
			'aria-selected',
			'true'
		);
		await expect(page.getByText('SAP.DE')).toBeVisible();
		expect(activeCalls.calls).toHaveLength(0);
	});

	test('allows duplicate watchlist names distinguished by the server-selected active id', async ({
		page
	}, testInfo) => {
		// Both tabs fit directly at desktop capacity (TASK-035); the mobile
		// case (only the active tab directly visible) is covered by the
		// "Responsive watchlist navigation" duplicate-name overflow test.
		test.skip(
			testInfo.project.name !== 'chromium-desktop',
			'desktop-only: both tabs directly visible'
		);

		await mockWatchlistsMetadata(page, {
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name: 'Dividend' }]
		});
		await mockWatchlistView(page, 'wl-1', {
			id: 'wl-1',
			name: 'Dividend',
			stocks: [AAPL_STOCK],
			warnings: []
		});
		await mockCreateWatchlist(page, (name) => ({
			activeWatchlistId: 'wl-2',
			watchlists: [
				{ id: 'wl-1', name: 'Dividend' },
				{ id: 'wl-2', name }
			]
		}));
		await mockWatchlistView(page, 'wl-2', {
			id: 'wl-2',
			name: 'Dividend',
			stocks: [SAP_DE_STOCK],
			warnings: []
		});

		await page.goto('/');
		await page.getByLabel('Watchlist name').fill('Dividend');
		await page.getByRole('button', { name: 'Add watchlist' }).click();

		const tabs = page.getByRole('tab', { name: 'Dividend' });
		await expect(tabs).toHaveCount(2);
		await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'false');
		await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
	});

	test('submits the create form exactly once on Enter', async ({ page }) => {
		await mockWatchlistsMetadata(page, { watchlists: [] });
		const createCalls = await mockCreateWatchlist(page, (name) => ({
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name }]
		}));
		await mockWatchlistView(page, 'wl-1', { id: 'wl-1', name: 'Main', stocks: [], warnings: [] });

		await page.goto('/');
		const input = page.getByLabel('Watchlist name');
		await input.fill('Main');
		await input.press('Enter');

		await expect(page.getByRole('tab', { name: 'Main' })).toBeVisible();
		expect(createCalls.calls).toEqual(['Main']);
	});

	test('does not send a request for an empty or whitespace-only name', async ({ page }) => {
		await mockWatchlistsMetadata(page, { watchlists: [] });
		const createCalls = await mockCreateWatchlist(page, (name) => ({
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name }]
		}));

		await page.goto('/');
		await expect(page.getByRole('button', { name: 'Add watchlist' })).toBeDisabled();

		const input = page.getByLabel('Watchlist name');
		await input.fill('   ');
		await expect(page.getByRole('button', { name: 'Add watchlist' })).toBeDisabled();
		await input.press('Enter');

		expect(createCalls.calls).toHaveLength(0);
	});

	test('keeps the existing watchlist and preserves the input on create failure', async ({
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
		await mockCreateWatchlist(page, () => ({
			status: 500,
			body: { error: { code: 'INTERNAL_ERROR', message: 'Unable to create watchlist right now.' } }
		}));

		await page.goto('/');
		const input = page.getByLabel('Watchlist name');
		await input.fill('Dividend');
		await page.getByRole('button', { name: 'Add watchlist' }).click();

		await expect(page.getByRole('tab', { name: 'Main' })).toHaveAttribute('aria-selected', 'true');
		await expect(page.getByRole('tab', { name: 'Dividend' })).toHaveCount(0);
		await expect(input).toHaveValue('Dividend');
		await expect(page.getByRole('alert')).toContainText('Unable to create watchlist right now.');
	});

	test('shows the watchlist limit, keeps state, and still allows deleting and then creating (TASK-061)', async ({
		page
	}) => {
		const limitMessage =
			'You can have up to 50 watchlists. Existing watchlists can still be edited or deleted.';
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
			stocks: [SAP_DE_STOCK],
			warnings: []
		});
		await mockWatchlistView(page, 'wl-1', {
			id: 'wl-1',
			name: 'Main',
			stocks: [AAPL_STOCK],
			warnings: []
		});
		let atLimit = true;
		const createCalls = await mockCreateWatchlist(page, (name) =>
			atLimit
				? {
						status: 409,
						body: { error: { code: 'WATCHLIST_LIMIT_REACHED', message: limitMessage } }
					}
				: {
						activeWatchlistId: 'wl-3',
						watchlists: [
							{ id: 'wl-1', name: 'Main' },
							{ id: 'wl-3', name }
						]
					}
		);
		const deleteCalls = await mockDeleteWatchlist(page, 'wl-2', {
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name: 'Main' }]
		});
		await mockWatchlistView(page, 'wl-3', { id: 'wl-3', name: 'Tech', stocks: [], warnings: [] });

		await page.goto('/');
		const input = page.getByLabel('Watchlist name');
		await input.fill('Tech');
		const rejected = page.waitForResponse(
			(response) =>
				response.url().endsWith('/api/watchlists') &&
				response.request().method() === 'POST' &&
				response.status() === 409
		);
		await page.getByRole('button', { name: 'Add watchlist' }).click();
		await rejected;

		await expect(page.getByRole('alert')).toHaveText(`Couldn't create watchlist: ${limitMessage}`);
		await expect(page.getByRole('tab', { name: 'Dividend' })).toHaveAttribute(
			'aria-selected',
			'true'
		);
		await expect(page.getByRole('tab', { name: 'Tech' })).toHaveCount(0);
		await expect(input).toHaveValue('Tech');
		await expect(page.getByText('SAP SE')).toBeVisible();

		// Deletion stays possible at the limit.
		page.once('dialog', (dialog) => void dialog.accept());
		await page.getByRole('button', { name: 'Remove watchlist "Dividend"' }).click();
		await expect.poll(() => deleteCalls.calls).toHaveLength(1);
		await expect(page.getByRole('tab', { name: 'Main' })).toHaveAttribute('aria-selected', 'true');

		atLimit = false;
		await input.fill('Tech');
		await page.getByRole('button', { name: 'Add watchlist' }).click();
		await expect.poll(() => createCalls.calls).toEqual(['Tech', 'Tech']);
		await expect(page.getByRole('tab', { name: 'Tech' })).toHaveAttribute('aria-selected', 'true');
		await expect(page.getByText(limitMessage)).toHaveCount(0);
	});

	test('keeps the new tab active and shows a content error when the load fails after a successful create', async ({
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
		await mockCreateWatchlist(page, (name) => ({
			activeWatchlistId: 'wl-2',
			watchlists: [
				{ id: 'wl-1', name: 'Main' },
				{ id: 'wl-2', name }
			]
		}));
		await mockWatchlistView(page, 'wl-2', {
			status: 502,
			body: {
				error: {
					code: 'MARKET_DATA_UNAVAILABLE',
					message: 'Unable to load this watchlist right now.'
				}
			}
		});

		await page.goto('/');
		const input = page.getByLabel('Watchlist name');
		await input.fill('Dividend');
		await page.getByRole('button', { name: 'Add watchlist' }).click();

		await expect(page.getByRole('tab', { name: 'Dividend' })).toHaveAttribute(
			'aria-selected',
			'true'
		);
		await expect(input).toHaveValue('');
		await expect(page.getByText('Unable to load this watchlist right now.')).toBeVisible();
	});

	test('cancelling the delete confirmation sends no request and leaves state unchanged', async ({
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
		const deleteCalls = await mockDeleteWatchlist(page, 'wl-1', { watchlists: [] });

		await page.goto('/');
		page.once('dialog', (dialog) => {
			expect(dialog.message()).toContain('Main');
			void dialog.dismiss();
		});
		await page.getByRole('button', { name: 'Remove watchlist "Main"' }).click();

		expect(deleteCalls.calls).toHaveLength(0);
		await expect(page.getByRole('tab', { name: 'Main' })).toBeVisible();
		await expect(page.getByText('AAPL')).toBeVisible();
	});

	test('confirmed deletion loads the server-selected replacement watchlist', async ({ page }) => {
		await mockWatchlistsMetadata(page, {
			activeWatchlistId: 'wl-2',
			watchlists: [
				{ id: 'wl-1', name: 'Main' },
				{ id: 'wl-2', name: 'Dividend' },
				{ id: 'wl-3', name: 'Tech' }
			]
		});
		await mockWatchlistView(page, 'wl-2', {
			id: 'wl-2',
			name: 'Dividend',
			stocks: [SAP_DE_STOCK],
			warnings: []
		});
		const deleteCalls = await mockDeleteWatchlist(page, 'wl-2', {
			activeWatchlistId: 'wl-1',
			watchlists: [
				{ id: 'wl-1', name: 'Main' },
				{ id: 'wl-3', name: 'Tech' }
			]
		});
		await mockWatchlistView(page, 'wl-1', {
			id: 'wl-1',
			name: 'Main',
			stocks: [AAPL_STOCK],
			warnings: []
		});

		await page.goto('/');
		page.once('dialog', (dialog) => void dialog.accept());
		await page.getByRole('button', { name: 'Remove watchlist "Dividend"' }).click();

		await expect.poll(() => deleteCalls.calls).toHaveLength(1);
		await expect(page.getByRole('tab', { name: 'Dividend' })).toHaveCount(0);
		await expect(page.getByRole('tab', { name: 'Main' })).toHaveAttribute('aria-selected', 'true');
		await expect(page.getByText('AAPL')).toBeVisible();
	});

	test('deleting the first watchlist follows the server-selected new first watchlist', async ({
		page
	}) => {
		await mockWatchlistsMetadata(page, {
			activeWatchlistId: 'wl-1',
			watchlists: [
				{ id: 'wl-1', name: 'Main' },
				{ id: 'wl-2', name: 'Dividend' }
			]
		});
		await mockWatchlistView(page, 'wl-1', {
			id: 'wl-1',
			name: 'Main',
			stocks: [AAPL_STOCK],
			warnings: []
		});
		const deleteCalls = await mockDeleteWatchlist(page, 'wl-1', {
			activeWatchlistId: 'wl-2',
			watchlists: [{ id: 'wl-2', name: 'Dividend' }]
		});
		await mockWatchlistView(page, 'wl-2', {
			id: 'wl-2',
			name: 'Dividend',
			stocks: [SAP_DE_STOCK],
			warnings: []
		});

		await page.goto('/');
		page.once('dialog', (dialog) => void dialog.accept());
		await page.getByRole('button', { name: 'Remove watchlist "Main"' }).click();

		await expect.poll(() => deleteCalls.calls).toHaveLength(1);
		await expect(page.getByRole('tab', { name: 'Main' })).toHaveCount(0);
		await expect(page.getByRole('tab', { name: 'Dividend' })).toHaveAttribute(
			'aria-selected',
			'true'
		);
		await expect(page.getByText('SAP.DE')).toBeVisible();
	});

	test('deleting the final watchlist shows the no-watchlists state and removes the delete control', async ({
		page
	}) => {
		await mockWatchlistsMetadata(page, {
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name: 'Main' }]
		});
		const wl1ViewCalls = await mockWatchlistView(page, 'wl-1', {
			id: 'wl-1',
			name: 'Main',
			stocks: [AAPL_STOCK],
			warnings: []
		});
		const deleteCalls = await mockDeleteWatchlist(page, 'wl-1', { watchlists: [] });

		await page.goto('/');
		page.once('dialog', (dialog) => void dialog.accept());
		await page.getByRole('button', { name: 'Remove watchlist "Main"' }).click();

		await expect.poll(() => deleteCalls.calls).toHaveLength(1);
		await expect(page.getByText('No watchlist has been created yet.')).toBeVisible();
		await expect(page.getByRole('tablist')).toHaveCount(0);
		// No watchlists remain, so there is no active tab to attach a delete control to (TASK-034 §15).
		await expect(page.getByRole('button', { name: /Remove watchlist/ })).toHaveCount(0);
		// The composed watchlist GET recorded from initial load only; no follow-up GET after deletion.
		expect(wl1ViewCalls.calls).toEqual(['wl-1']);
	});

	test('keeps the current tab and content when delete fails', async ({ page }) => {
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
		await mockDeleteWatchlist(page, 'wl-1', {
			status: 500,
			body: { error: { code: 'INTERNAL_ERROR', message: 'Unable to delete watchlist right now.' } }
		});

		await page.goto('/');
		page.once('dialog', (dialog) => void dialog.accept());
		await page.getByRole('button', { name: 'Remove watchlist "Main"' }).click();

		await expect(page.getByRole('tab', { name: 'Main' })).toHaveAttribute('aria-selected', 'true');
		await expect(page.getByText('AAPL')).toBeVisible();
		await expect(page.getByRole('alert')).toContainText('Unable to delete watchlist right now.');
	});

	test('names the confirmed watchlist in the request and follows the server result when another watchlist is active there (SDI-01)', async ({
		page
	}) => {
		// The browser shows Main (wl-1) as active and the user confirms deleting it, while the
		// server's active selection is Dividend (wl-2): the old implicit route would have deleted wl-2.
		await mockWatchlistsMetadata(page, {
			activeWatchlistId: 'wl-1',
			watchlists: [
				{ id: 'wl-1', name: 'Main' },
				{ id: 'wl-2', name: 'Dividend' }
			]
		});
		await mockWatchlistView(page, 'wl-1', {
			id: 'wl-1',
			name: 'Main',
			stocks: [AAPL_STOCK],
			warnings: []
		});
		const deleteCalls = await mockDeleteWatchlist(page, 'wl-1', {
			activeWatchlistId: 'wl-2',
			watchlists: [{ id: 'wl-2', name: 'Dividend' }]
		});
		await mockWatchlistView(page, 'wl-2', {
			id: 'wl-2',
			name: 'Dividend',
			stocks: [SAP_DE_STOCK],
			warnings: []
		});
		const deleteRequests: string[] = [];
		page.on('request', (request) => {
			if (request.method() === 'DELETE') {
				deleteRequests.push(new URL(request.url()).pathname);
			}
		});

		await page.goto('/');
		page.once('dialog', (dialog) => {
			expect(dialog.message()).toContain('Main');
			void dialog.accept();
		});
		await page.getByRole('button', { name: 'Remove watchlist "Main"' }).click();

		await expect.poll(() => deleteCalls.calls).toEqual(['wl-1']);
		await expect(page.getByRole('tab', { name: 'Main' })).toHaveCount(0);
		await expect(page.getByRole('tab', { name: 'Dividend' })).toHaveAttribute(
			'aria-selected',
			'true'
		);
		await expect(page.getByText('SAP.DE')).toBeVisible();
		expect(deleteRequests).toEqual(['/api/watchlists/wl-1']);
	});

	test('blocks a duplicate deletion while one is in flight and sends a single request', async ({
		page
	}) => {
		await mockWatchlistsMetadata(page, {
			activeWatchlistId: 'wl-1',
			watchlists: [
				{ id: 'wl-1', name: 'Main' },
				{ id: 'wl-2', name: 'Dividend' }
			]
		});
		await mockWatchlistView(page, 'wl-1', {
			id: 'wl-1',
			name: 'Main',
			stocks: [AAPL_STOCK],
			warnings: []
		});
		await mockWatchlistView(page, 'wl-2', {
			id: 'wl-2',
			name: 'Dividend',
			stocks: [SAP_DE_STOCK],
			warnings: []
		});
		let deleteRequests = 0;
		let release: (() => void) | undefined;
		const released = new Promise<void>((resolve) => (release = resolve));
		await page.route('**/api/watchlists/wl-1', async (route) => {
			if (route.request().method() !== 'DELETE') {
				await route.fallback();
				return;
			}
			deleteRequests++;
			await released;
			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({
					activeWatchlistId: 'wl-2',
					watchlists: [{ id: 'wl-2', name: 'Dividend' }]
				})
			});
		});

		await page.goto('/');
		page.once('dialog', (dialog) => void dialog.accept());
		const removeButton = page.getByRole('button', { name: 'Remove watchlist "Main"' });
		await removeButton.click();

		await expect(removeButton).toBeDisabled();
		await expect(removeButton).toHaveAttribute('aria-busy', 'true');
		release?.();

		await expect(page.getByRole('tab', { name: 'Main' })).toHaveCount(0);
		await expect(page.getByText('SAP.DE')).toBeVisible();
		expect(deleteRequests).toBe(1);
	});

	test('keeps every tab and shows the error when the confirmed watchlist no longer exists', async ({
		page
	}, testInfo) => {
		await mockWatchlistsMetadata(page, {
			activeWatchlistId: 'wl-1',
			watchlists: [
				{ id: 'wl-1', name: 'Main' },
				{ id: 'wl-2', name: 'Dividend' }
			]
		});
		const viewCalls = await mockWatchlistView(page, 'wl-1', {
			id: 'wl-1',
			name: 'Main',
			stocks: [AAPL_STOCK],
			warnings: []
		});
		const deleteCalls = await mockDeleteWatchlist(page, 'wl-1', {
			status: 404,
			body: { error: { code: 'WATCHLIST_NOT_FOUND', message: 'The watchlist was not found.' } }
		});

		await page.goto('/');
		page.once('dialog', (dialog) => void dialog.accept());
		await page.getByRole('button', { name: 'Remove watchlist "Main"' }).click();

		await expect.poll(() => deleteCalls.calls).toEqual(['wl-1']);
		await expect(page.getByRole('alert')).toContainText('The watchlist was not found.');
		await expect(page.getByRole('tab', { name: 'Main' })).toHaveAttribute('aria-selected', 'true');
		await expect(page.getByRole('button', { name: 'Remove watchlist "Main"' })).toBeEnabled();
		await expect(page.getByText('AAPL')).toBeVisible();
		expect(viewCalls.calls).toEqual(['wl-1']);

		// Dividend is still listed. The mobile direct-tab capacity is 1 (TASK-035), so there the
		// inactive Watchlist is an item of the "Watchlists" overflow disclosure, not a tab.
		if (testInfo.project.name === 'chromium-mobile') {
			await expect(page.getByRole('tab')).toHaveCount(1);
			await page.getByRole('button', { name: 'Watchlists' }).click();
			await expect(page.getByRole('button', { name: 'Dividend', exact: true })).toBeVisible();
		} else {
			await expect(page.getByRole('tab')).toHaveCount(2);
			await expect(page.getByRole('tab', { name: 'Dividend' })).toHaveAttribute(
				'aria-selected',
				'false'
			);
		}
	});

	test('keeps the replacement tab active and shows a content error when the replacement load fails', async ({
		page
	}) => {
		await mockWatchlistsMetadata(page, {
			activeWatchlistId: 'wl-1',
			watchlists: [
				{ id: 'wl-1', name: 'Main' },
				{ id: 'wl-2', name: 'Dividend' }
			]
		});
		await mockWatchlistView(page, 'wl-1', {
			id: 'wl-1',
			name: 'Main',
			stocks: [AAPL_STOCK],
			warnings: []
		});
		await mockDeleteWatchlist(page, 'wl-1', {
			activeWatchlistId: 'wl-2',
			watchlists: [{ id: 'wl-2', name: 'Dividend' }]
		});
		await mockWatchlistView(page, 'wl-2', {
			status: 502,
			body: {
				error: {
					code: 'MARKET_DATA_UNAVAILABLE',
					message: 'Unable to load this watchlist right now.'
				}
			}
		});

		await page.goto('/');
		page.once('dialog', (dialog) => void dialog.accept());
		await page.getByRole('button', { name: 'Remove watchlist "Main"' }).click();

		await expect(page.getByRole('tab', { name: 'Main' })).toHaveCount(0);
		await expect(page.getByRole('tab', { name: 'Dividend' })).toHaveAttribute(
			'aria-selected',
			'true'
		);
		await expect(page.getByText('Unable to load this watchlist right now.')).toBeVisible();
	});

	test('only the active tab exposes a delete control, named after that watchlist (TASK-034)', async ({
		page
	}) => {
		await mockWatchlistsMetadata(page, {
			activeWatchlistId: 'wl-1',
			watchlists: [
				{ id: 'wl-1', name: 'Main' },
				{ id: 'wl-2', name: 'Dividend' }
			]
		});
		await mockWatchlistView(page, 'wl-1', {
			id: 'wl-1',
			name: 'Main',
			stocks: [AAPL_STOCK],
			warnings: []
		});

		await page.goto('/');

		await expect(page.getByRole('button', { name: 'Remove watchlist "Main"' })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Remove watchlist "Dividend"' })).toHaveCount(0);
	});

	test('the active-watchlist delete control uses a decorative inline SVG, not the former text glyph (TASK-045)', async ({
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

		await page.goto('/');
		const deleteButton = page.getByRole('button', { name: 'Remove watchlist "Main"' });

		// The `×` text glyph is gone; the accessible name comes solely from
		// `aria-label`, and the decorative SVG is excluded from the
		// accessibility tree (§9-12, §41-42).
		await expect(deleteButton).not.toContainText('×');
		const svg = deleteButton.locator('svg');
		await expect(svg).toHaveCount(1);
		await expect(svg).toHaveAttribute('aria-hidden', 'true');
		await expect(deleteButton.getByRole('img')).toHaveCount(0);

		// Square hit area (§16, §47) and the icon staying within it (§20, §48).
		const buttonBox = await deleteButton.boundingBox();
		const svgBox = await svg.boundingBox();
		expect(buttonBox).not.toBeNull();
		expect(svgBox).not.toBeNull();
		expect(buttonBox!.width).toBeCloseTo(buttonBox!.height, 1);
		expect(svgBox!.width).toBeLessThanOrEqual(buttonBox!.width);
		expect(svgBox!.height).toBeLessThanOrEqual(buttonBox!.height);
	});

	test('the watchlist-name input has maxlength=50 and rejects an over-limit name locally (TASK-038)', async ({
		page
	}) => {
		await mockWatchlistsMetadata(page, { watchlists: [] });
		const createCalls = await mockCreateWatchlist(page, (name) => ({
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name }]
		}));

		await page.goto('/');
		const input = page.getByLabel('Watchlist name');
		await expect(input).toHaveAttribute('maxlength', '50');

		// Browser-native maxlength prevents typing more than 50 characters.
		await input.fill('A'.repeat(60));
		await expect(input).toHaveValue('A'.repeat(50));
		await page.getByRole('button', { name: 'Add watchlist' }).click();

		await expect.poll(() => createCalls.calls).toEqual(['A'.repeat(50)]);
	});

	test('mobile layout keeps create/delete controls and tabs usable without page overflow', async ({
		page
	}, testInfo) => {
		test.skip(testInfo.project.name !== 'chromium-mobile', 'mobile-only assertion');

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

		await page.goto('/');

		await expect(page.getByLabel('Watchlist name')).toBeVisible();
		await expect(page.getByRole('button', { name: 'Add watchlist' })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Remove watchlist "Main"' })).toBeVisible();
		await expect(page.getByRole('tab', { name: 'Main' })).toBeVisible();

		const overflows = await page.evaluate(
			() => document.documentElement.scrollWidth > document.documentElement.clientWidth
		);
		expect(overflows).toBe(false);
	});
});
