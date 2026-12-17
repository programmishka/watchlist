import { expect, test } from './support/test';
import type { Page } from '@playwright/test';
import {
	AAPL_STOCK,
	FRACTIONAL_EQUAL_PRICE_TARGET_STOCK,
	GAW_L_STOCK,
	SAP_DE_STOCK
} from './fixtures/stocks';
import {
	mockCalculateInvestmentAllocation,
	mockClearTargetPrice,
	mockSelectActiveWatchlist,
	mockSetTargetPrice,
	mockWatchlistsMetadata,
	mockWatchlistView
} from './support/watchlistRoutes';
import { distanceValue, savingsValue } from './support/stockLocators';
import type { WatchlistStock } from '../../src/lib/client/watchlistApi';

const WATCHLIST_ID = 'wl-1';

async function mockSingleWatchlist(page: Page, stocks: WatchlistStock[]): Promise<void> {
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
}

test.describe('Target Price editing', () => {
	test('initializes the input from an existing target price', async ({ page }) => {
		await mockSingleWatchlist(page, [SAP_DE_STOCK]);
		await page.goto('/');

		await expect(page.getByLabel('Target price for SAP.DE')).toHaveValue('150.00'); // minimum two decimal places (TASK-046 follow-up)
	});

	test('displays an empty input for a stock with no target price, not the missing-value placeholder', async ({
		page
	}) => {
		await mockSingleWatchlist(page, [AAPL_STOCK]);
		await page.goto('/');

		const input = page.getByLabel('Target price for AAPL');
		await expect(input).toHaveValue('');
		await expect(input).not.toHaveValue('—');
	});

	test('commits a dot-decimal value and sends a numeric JSON body', async ({ page }) => {
		await mockSingleWatchlist(page, [SAP_DE_STOCK]);
		const putCalls = await mockSetTargetPrice(page, (symbol, targetPrice) => ({
			symbol,
			targetPrice,
			distanceToTarget: 180.5 / targetPrice - 1,
			warnings: []
		}));

		await page.goto('/');
		const input = page.getByLabel('Target price for SAP.DE');
		await input.fill('200.5');
		await input.blur();

		await expect(input).toHaveValue('200.50'); // canonical minimum-two-decimal display (TASK-046 follow-up)
		expect(putCalls.calls).toEqual([{ symbol: 'SAP.DE', targetPrice: 200.5 }]);
		await expect(distanceValue(page, 'SAP.DE')).toContainText('%');
	});

	test('commits a comma-decimal value as the equivalent numeric JSON body', async ({ page }) => {
		await mockSingleWatchlist(page, [SAP_DE_STOCK]);
		const putCalls = await mockSetTargetPrice(page, (symbol, targetPrice) => ({
			symbol,
			targetPrice,
			distanceToTarget: 180.5 / targetPrice - 1,
			warnings: []
		}));

		await page.goto('/');
		const input = page.getByLabel('Target price for SAP.DE');
		await input.fill('200,5');
		await input.blur();

		await expect(input).toHaveValue('200.50'); // canonical minimum-two-decimal display (TASK-046 follow-up)
		expect(putCalls.calls).toEqual([{ symbol: 'SAP.DE', targetPrice: 200.5 }]);
	});

	test('commits a changed value on Enter without a duplicate save on the following blur', async ({
		page
	}) => {
		await mockSingleWatchlist(page, [SAP_DE_STOCK]);
		const putCalls = await mockSetTargetPrice(page, (symbol, targetPrice) => ({
			symbol,
			targetPrice,
			distanceToTarget: 0,
			warnings: []
		}));

		await page.goto('/');
		const input = page.getByLabel('Target price for SAP.DE');
		await input.fill('175');
		await input.press('Enter');
		await expect(input).toHaveValue('175.00'); // canonical minimum-two-decimal display (TASK-046 follow-up)
		await page.getByRole('heading', { name: 'Watchlist', level: 1 }).click();

		expect(putCalls.calls).toEqual([{ symbol: 'SAP.DE', targetPrice: 175 }]);
	});

	test('does not send a request when the effective value is unchanged, including a locale-equivalent representation', async ({
		page
	}) => {
		await mockSingleWatchlist(page, [SAP_DE_STOCK]);
		const putCalls = await mockSetTargetPrice(page, (symbol, targetPrice) => ({
			symbol,
			targetPrice,
			warnings: []
		}));

		await page.goto('/');
		const input = page.getByLabel('Target price for SAP.DE');

		await input.focus();
		await input.blur();
		expect(putCalls.calls).toHaveLength(0);

		await input.fill('150,0');
		await input.blur();
		expect(putCalls.calls).toHaveLength(0);
	});

	test('rejects invalid input, sends no request, and keeps the entered text', async ({ page }) => {
		await mockSingleWatchlist(page, [SAP_DE_STOCK]);
		const putCalls = await mockSetTargetPrice(page, (symbol, targetPrice) => ({
			symbol,
			targetPrice,
			warnings: []
		}));

		await page.goto('/');
		const input = page.getByLabel('Target price for SAP.DE');
		await input.fill('abc');
		await input.blur();

		expect(putCalls.calls).toHaveLength(0);
		await expect(input).toHaveValue('abc');
		await expect(page.getByRole('alert')).toBeVisible();
	});

	test('displays a server validation failure while preserving the entered value and the old persisted state', async ({
		page
	}) => {
		await mockSingleWatchlist(page, [SAP_DE_STOCK]);
		await mockSetTargetPrice(page, () => ({
			status: 400,
			body: {
				error: { code: 'INVALID_TARGET_PRICE', message: 'The target price must be greater than 0.' }
			}
		}));

		await page.goto('/');
		const input = page.getByLabel('Target price for SAP.DE');
		await input.fill('999');
		await input.blur();

		await expect(page.getByRole('alert')).toContainText('The target price must be greater than 0.');
		await expect(input).toHaveValue('999');
		const distanceCell = distanceValue(page, 'SAP.DE');
		await expect(distanceCell).toContainText('%');
		await expect(distanceCell).not.toHaveText('—');
	});

	test('a successful save updates the target price and distance without affecting other rows', async ({
		page
	}) => {
		await mockSingleWatchlist(page, [AAPL_STOCK, SAP_DE_STOCK]);
		await mockSetTargetPrice(page, () => ({
			symbol: 'AAPL',
			targetPrice: 250,
			distanceToTarget: -0.1,
			warnings: []
		}));

		await page.goto('/');
		const input = page.getByLabel('Target price for AAPL');
		await input.fill('250');
		await input.blur();

		await expect(input).toHaveValue('250.00'); // canonical minimum-two-decimal display (TASK-046 follow-up)
		await expect(distanceValue(page, 'AAPL')).toContainText('-10.00%');

		// Row isolation: the other row is untouched.
		await expect(page.getByLabel('Target price for SAP.DE')).toHaveValue('150.00');
		const sapDistanceCell = distanceValue(page, 'SAP.DE');
		await expect(sapDistanceCell).toContainText('%');
		await expect(sapDistanceCell).not.toHaveText('—');
	});

	test('a successful save with an unavailable refreshed distance shows a warning, not a failure', async ({
		page
	}) => {
		await mockSingleWatchlist(page, [SAP_DE_STOCK]);
		await mockSetTargetPrice(page, () => ({
			symbol: 'SAP.DE',
			targetPrice: 250,
			warnings: [
				{
					code: 'MARKET_DATA_UNAVAILABLE',
					message: 'Current market data is temporarily unavailable.'
				}
			]
		}));

		await page.goto('/');
		const input = page.getByLabel('Target price for SAP.DE');
		await input.fill('250');
		await input.blur();

		await expect(input).toHaveValue('250.00'); // canonical minimum-two-decimal display (TASK-046 follow-up)
		await expect(distanceValue(page, 'SAP.DE')).toHaveText('—');
		await expect(page.getByText('Current market data is temporarily unavailable.')).toBeVisible();
		await expect(page.getByText('Failed to save target price')).toHaveCount(0);
	});

	test('the target price input has maxlength=20 in Table mode (TASK-038)', async ({
		page
	}, testInfo) => {
		test.skip(testInfo.project.name !== 'chromium-desktop', 'desktop-only: exercises Table mode');

		await mockSingleWatchlist(page, [SAP_DE_STOCK]);
		await page.goto('/');

		await expect(page.getByRole('table')).toBeVisible();
		await expect(page.getByLabel('Target price for SAP.DE')).toHaveAttribute('maxlength', '20');
	});

	test('the target price input has maxlength=20 in Card mode (TASK-038)', async ({
		page
	}, testInfo) => {
		test.skip(testInfo.project.name !== 'chromium-mobile', 'mobile-only: exercises Card mode');

		await mockSingleWatchlist(page, [SAP_DE_STOCK]);
		await page.goto('/');

		await expect(page.getByRole('table')).toHaveCount(0);
		await expect(page.getByLabel('Target price for SAP.DE')).toHaveAttribute('maxlength', '20');
	});

	test.describe('Locale-aware Target Price formatting (TASK-046)', () => {
		test.describe('German locale', () => {
			test.use({ locale: 'de-DE' });

			test('Price and the Target Price input use the same decimal comma', async ({
				page
			}, testInfo) => {
				test.skip(
					testInfo.project.name !== 'chromium-desktop',
					'desktop-only: exercises the Table Price cell'
				);

				await mockSingleWatchlist(page, [FRACTIONAL_EQUAL_PRICE_TARGET_STOCK]);
				await page.goto('/');

				const row = page.getByRole('table').locator('tbody tr').filter({ hasText: 'FRACEQ' });
				await expect(row.getByRole('cell').nth(3)).toHaveText('149,30'); // Price: two-decimal display formatter
				await expect(page.getByLabel('Target price for FRACEQ')).toHaveValue('149,30'); // Target Price: same minimum-two-decimal/decimal-separator policy (TASK-046 follow-up)
			});

			test('an unchanged localized Target Price sends no PUT on blur', async ({ page }) => {
				await mockSingleWatchlist(page, [FRACTIONAL_EQUAL_PRICE_TARGET_STOCK]);
				const putCalls = await mockSetTargetPrice(page, (symbol, targetPrice) => ({
					symbol,
					targetPrice,
					warnings: []
				}));

				await page.goto('/');
				const input = page.getByLabel('Target price for FRACEQ');
				await expect(input).toHaveValue('149,30');

				await input.focus();
				await input.blur();
				expect(putCalls.calls).toHaveLength(0);
			});

			test('commits a comma-decimal edit as the equivalent numeric JSON body', async ({ page }) => {
				await mockSingleWatchlist(page, [FRACTIONAL_EQUAL_PRICE_TARGET_STOCK]);
				const putCalls = await mockSetTargetPrice(page, (symbol, targetPrice) => ({
					symbol,
					targetPrice,
					distanceToTarget: 149.3 / targetPrice - 1,
					warnings: []
				}));

				await page.goto('/');
				const input = page.getByLabel('Target price for FRACEQ');
				await input.fill('160,25');
				await input.blur();

				await expect(input).toHaveValue('160,25');
				expect(putCalls.calls).toEqual([{ symbol: 'FRACEQ', targetPrice: 160.25 }]);
			});
		});

		test.describe('English locale', () => {
			test.use({ locale: 'en-US' });

			test('Price and the Target Price input use the same decimal point', async ({
				page
			}, testInfo) => {
				test.skip(
					testInfo.project.name !== 'chromium-desktop',
					'desktop-only: exercises the Table Price cell'
				);

				await mockSingleWatchlist(page, [FRACTIONAL_EQUAL_PRICE_TARGET_STOCK]);
				await page.goto('/');

				const row = page.getByRole('table').locator('tbody tr').filter({ hasText: 'FRACEQ' });
				await expect(row.getByRole('cell').nth(3)).toHaveText('149.30'); // Price
				await expect(page.getByLabel('Target price for FRACEQ')).toHaveValue('149.30'); // Target Price: minimum-two-decimal display (TASK-046 follow-up)
			});
		});
	});

	test.describe('Minimum decimal places (TASK-046 follow-up)', () => {
		const ONE_DECIMAL_STOCK: WatchlistStock = {
			...AAPL_STOCK,
			symbol: 'ONEDEC',
			targetPrice: 14.3,
			distanceToTarget: undefined
		};
		const INTEGER_STOCK: WatchlistStock = {
			...AAPL_STOCK,
			symbol: 'INTDEC',
			targetPrice: 14,
			distanceToTarget: undefined
		};
		const EXTRA_PRECISION_STOCK: WatchlistStock = {
			...AAPL_STOCK,
			symbol: 'EXTRADEC',
			targetPrice: 14.357,
			distanceToTarget: undefined
		};

		test.describe('German locale', () => {
			test.use({ locale: 'de-DE' });

			test('an integer Target Price displays two decimal places', async ({ page }) => {
				await mockSingleWatchlist(page, [INTEGER_STOCK]);
				await page.goto('/');

				await expect(page.getByLabel('Target price for INTDEC')).toHaveValue('14,00');
			});

			test('displays 14,30 instead of 14,3 for a one-decimal Target Price', async ({ page }) => {
				await mockSingleWatchlist(page, [ONE_DECIMAL_STOCK]);
				await page.goto('/');

				const input = page.getByLabel('Target price for ONEDEC');
				await expect(input).toHaveValue('14,30');
				await expect(input).not.toHaveValue('14,3');
			});

			test('preserves additional decimal precision beyond two places', async ({ page }) => {
				await mockSingleWatchlist(page, [EXTRA_PRECISION_STOCK]);
				await page.goto('/');

				await expect(page.getByLabel('Target price for EXTRADEC')).toHaveValue('14,357');
			});
		});

		test.describe('English locale', () => {
			test.use({ locale: 'en-US' });

			test('an integer Target Price displays two decimal places', async ({ page }) => {
				await mockSingleWatchlist(page, [INTEGER_STOCK]);
				await page.goto('/');

				await expect(page.getByLabel('Target price for INTDEC')).toHaveValue('14.00');
			});

			test('displays 14.30 instead of 14.3 for a one-decimal Target Price', async ({ page }) => {
				await mockSingleWatchlist(page, [ONE_DECIMAL_STOCK]);
				await page.goto('/');

				const input = page.getByLabel('Target price for ONEDEC');
				await expect(input).toHaveValue('14.30');
				await expect(input).not.toHaveValue('14.3');
			});

			test('preserves additional decimal precision beyond two places', async ({ page }) => {
				await mockSingleWatchlist(page, [EXTRA_PRECISION_STOCK]);
				await page.goto('/');

				await expect(page.getByLabel('Target price for EXTRADEC')).toHaveValue('14.357');
			});
		});

		test('Table and Card presentations format the same Target Price identically', async ({
			page
		}) => {
			await mockSingleWatchlist(page, [ONE_DECIMAL_STOCK]);
			await page.goto('/');

			// Whichever presentation this viewport/project renders (Table or
			// Card, TASK-036), TargetPriceCell is the shared component (§26.4) —
			// there is no separate formatting path to drift from the other.
			await expect(page.getByLabel('Target price for ONEDEC')).toHaveValue('14.30');
		});
	});

	test('mobile layout keeps the target price input reachable and usable', async ({
		page
	}, testInfo) => {
		test.skip(testInfo.project.name !== 'chromium-mobile', 'mobile-only assertion');

		await mockSingleWatchlist(page, [SAP_DE_STOCK, GAW_L_STOCK]);
		const putCalls = await mockSetTargetPrice(page, (symbol, targetPrice) => ({
			symbol,
			targetPrice,
			distanceToTarget: 0,
			warnings: []
		}));

		await page.goto('/');
		const input = page.getByLabel('Target price for SAP.DE');
		await input.scrollIntoViewIfNeeded();
		await expect(input).toBeVisible();
		await input.fill('160');
		await input.blur();

		await expect(input).toHaveValue('160.00'); // canonical minimum-two-decimal display (TASK-046 follow-up)
		expect(putCalls.calls).toEqual([{ symbol: 'SAP.DE', targetPrice: 160 }]);

		const overflows = await page.evaluate(
			() => document.documentElement.scrollWidth > document.documentElement.clientWidth
		);
		expect(overflows).toBe(false);
	});
});

test.describe('Retained Target Price capacity (TASK-061)', () => {
	const LIMIT_MESSAGE =
		'You can store target prices for up to 5,000 stocks, including stocks removed from watchlists. Existing target prices can still be changed, or cleared to free up space.';

	test('a rejected new target price shows the limit message and is not committed', async ({
		page
	}) => {
		await mockSingleWatchlist(page, [AAPL_STOCK, SAP_DE_STOCK]);
		const putCalls = await mockSetTargetPrice(page, () => ({
			status: 409,
			body: { error: { code: 'TARGET_PRICE_LIMIT_REACHED', message: LIMIT_MESSAGE } }
		}));

		await page.goto('/');
		const input = page.getByLabel('Target price for AAPL');
		await input.fill('180');
		const rejected = page.waitForResponse(
			(response) => response.url().endsWith('/api/target-prices/AAPL') && response.status() === 409
		);
		await input.blur();
		await rejected;

		await expect(page.getByRole('alert')).toHaveText(LIMIT_MESSAGE);
		await expect(input).toHaveAttribute('aria-invalid', 'true');
		// The draft stays for correction (existing convention), but nothing was merged:
		// the distance stays unavailable and other rows keep their persisted values.
		await expect(distanceValue(page, 'AAPL')).toHaveText('—');
		await expect(page.getByLabel('Target price for SAP.DE')).toHaveValue('150.00');

		// Not treated as committed: leaving the field again retries the same save.
		const retried = page.waitForResponse(
			(response) => response.url().endsWith('/api/target-prices/AAPL') && response.status() === 409
		);
		await input.focus();
		await input.blur();
		await retried;
		expect(putCalls.calls).toEqual([
			{ symbol: 'AAPL', targetPrice: 180 },
			{ symbol: 'AAPL', targetPrice: 180 }
		]);
		await expect(distanceValue(page, 'AAPL')).toHaveText('—');
	});

	test('an existing target price can still be changed when the limit is reached', async ({
		page
	}) => {
		await mockSingleWatchlist(page, [AAPL_STOCK, SAP_DE_STOCK]);
		const putCalls = await mockSetTargetPrice(page, (symbol, targetPrice) =>
			symbol === 'SAP.DE'
				? { symbol, targetPrice, distanceToTarget: 180.5 / targetPrice - 1, warnings: [] }
				: {
						status: 409,
						body: { error: { code: 'TARGET_PRICE_LIMIT_REACHED', message: LIMIT_MESSAGE } }
					}
		);

		await page.goto('/');
		const input = page.getByLabel('Target price for SAP.DE');
		await input.fill('190');
		const saved = page.waitForResponse(
			(response) => response.url().endsWith('/api/target-prices/SAP.DE') && response.ok()
		);
		await input.blur();
		await saved;

		await expect(input).toHaveValue('190.00');
		await expect(input).not.toHaveAttribute('aria-invalid', 'true');
		await expect(distanceValue(page, 'SAP.DE')).toContainText('5.00%');
		await expect(page.getByRole('alert')).toHaveCount(0);
		expect(putCalls.calls).toEqual([{ symbol: 'SAP.DE', targetPrice: 190 }]);
	});
});

test.describe('Clearing a Target Price (TASK-068)', () => {
	const CLEAR_HINT = 'To clear the target price, delete the value and press Enter.';

	function clearedResponse(page: Page, symbol: string) {
		return page.waitForResponse(
			(response) =>
				response.request().method() === 'DELETE' &&
				response.url().endsWith(`/api/target-prices/${symbol}`)
		);
	}

	test('Enter clears the committed value once; the distance becomes unavailable and the following blur sends nothing', async ({
		page
	}) => {
		await mockSingleWatchlist(page, [SAP_DE_STOCK, GAW_L_STOCK]);
		const putCalls = await mockSetTargetPrice(page, (symbol, targetPrice) => ({
			symbol,
			targetPrice,
			warnings: []
		}));
		const deleteCalls = await mockClearTargetPrice(page, (symbol) => ({ symbol, warnings: [] }));

		await page.goto('/');
		const input = page.getByLabel('Target price for SAP.DE');
		await expect(input).toHaveAccessibleDescription(CLEAR_HINT);
		await expect(distanceValue(page, 'SAP.DE')).toHaveText('+20.33%');

		await input.fill('');
		// Typing an empty draft alone deletes nothing before the commit.
		expect(deleteCalls.calls).toHaveLength(0);
		const cleared = clearedResponse(page, 'SAP.DE');
		await input.press('Enter');
		await cleared;

		await expect(input).toHaveValue('');
		await expect(distanceValue(page, 'SAP.DE')).toHaveText('—');
		await expect(input).not.toHaveAttribute('aria-invalid', 'true');
		await expect(page.getByRole('alert')).toHaveCount(0);
		// Once nothing is committed, the clearing instruction no longer applies.
		await expect(input).toHaveAccessibleDescription('');
		await page.getByRole('heading', { name: 'Watchlist', level: 1 }).click();
		await expect(input).toBeEnabled();

		expect(deleteCalls.calls).toEqual(['SAP.DE']);
		expect(putCalls.calls).toHaveLength(0);
		// Row isolation.
		await expect(page.getByLabel('Target price for GAW.L')).toHaveValue('10000.00');
		await expect(distanceValue(page, 'GAW.L')).toHaveText('-5.00%');
	});

	test('blur commits a clear, and whitespace-only text is treated as empty', async ({ page }) => {
		await mockSingleWatchlist(page, [SAP_DE_STOCK, GAW_L_STOCK]);
		const deleteCalls = await mockClearTargetPrice(page, (symbol) => ({ symbol, warnings: [] }));

		await page.goto('/');
		const sapInput = page.getByLabel('Target price for SAP.DE');
		await sapInput.fill('');
		const sapCleared = clearedResponse(page, 'SAP.DE');
		await sapInput.blur();
		await sapCleared;
		await expect(sapInput).toHaveValue('');
		await expect(distanceValue(page, 'SAP.DE')).toHaveText('—');

		const gawInput = page.getByLabel('Target price for GAW.L');
		await gawInput.fill('   ');
		const gawCleared = clearedResponse(page, 'GAW.L');
		await gawInput.blur();
		await gawCleared;
		await expect(gawInput).toHaveValue('');
		await expect(distanceValue(page, 'GAW.L')).toHaveText('—');

		expect(deleteCalls.calls).toEqual(['SAP.DE', 'GAW.L']);
	});

	test('Escape restores the committed value without any request', async ({ page }) => {
		await mockSingleWatchlist(page, [SAP_DE_STOCK]);
		const putCalls = await mockSetTargetPrice(page, (symbol, targetPrice) => ({
			symbol,
			targetPrice,
			warnings: []
		}));
		const deleteCalls = await mockClearTargetPrice(page, (symbol) => ({ symbol, warnings: [] }));

		await page.goto('/');
		const input = page.getByLabel('Target price for SAP.DE');
		await input.fill('');
		await input.press('Escape');
		await expect(input).toHaveValue('150.00');
		await input.blur();

		await input.fill('175');
		await input.press('Escape');
		await expect(input).toHaveValue('150.00');
		await input.blur();

		await expect(distanceValue(page, 'SAP.DE')).toHaveText('+20.33%');
		expect(deleteCalls.calls).toHaveLength(0);
		expect(putCalls.calls).toHaveLength(0);
	});

	test('an initially empty field stays a no-op and offers no clearing instruction', async ({
		page
	}) => {
		await mockSingleWatchlist(page, [AAPL_STOCK]);
		const putCalls = await mockSetTargetPrice(page, (symbol, targetPrice) => ({
			symbol,
			targetPrice,
			warnings: []
		}));
		const deleteCalls = await mockClearTargetPrice(page, (symbol) => ({ symbol, warnings: [] }));

		await page.goto('/');
		const input = page.getByLabel('Target price for AAPL');
		await expect(input).toHaveAccessibleDescription('');
		await input.focus();
		await input.blur();
		await input.fill('   ');
		await input.press('Enter');

		await expect(page.getByRole('alert')).toHaveCount(0);
		expect(deleteCalls.calls).toHaveLength(0);
		expect(putCalls.calls).toHaveLength(0);
	});

	test('invalid non-empty text and zero keep their validation error and never clear', async ({
		page
	}) => {
		await mockSingleWatchlist(page, [SAP_DE_STOCK]);
		const putCalls = await mockSetTargetPrice(page, (symbol, targetPrice) => ({
			symbol,
			targetPrice,
			warnings: []
		}));
		const deleteCalls = await mockClearTargetPrice(page, (symbol) => ({ symbol, warnings: [] }));

		await page.goto('/');
		const input = page.getByLabel('Target price for SAP.DE');
		for (const text of ['abc', '0', '0,00']) {
			await input.fill(text);
			await input.blur();
			await expect(page.getByRole('alert')).toHaveText(
				'Enter a target price greater than 0, e.g. 200 or 200,5.'
			);
			await expect(input).toHaveValue(text);
		}

		await expect(distanceValue(page, 'SAP.DE')).toHaveText('+20.33%');
		expect(deleteCalls.calls).toHaveLength(0);
		expect(putCalls.calls).toHaveLength(0);
	});

	test('a failed clear keeps the committed state and allocation; leaving the field again retries', async ({
		page
	}) => {
		await mockSingleWatchlist(page, [SAP_DE_STOCK]);
		await mockCalculateInvestmentAllocation(page, WATCHLIST_ID, () => ({
			totalSavings: 1000,
			invested: 1000,
			allocations: [{ symbol: 'SAP.DE', factor: 0.83, savingsAmount: 1000 }]
		}));
		let attempts = 0;
		const deleteCalls = await mockClearTargetPrice(page, (symbol) =>
			++attempts === 1
				? {
						status: 500,
						body: {
							error: { code: 'PERSISTENCE_ERROR', message: 'The data could not be saved.' }
						}
					}
				: { symbol, warnings: [] }
		);

		await page.goto('/');
		await page.getByLabel('Total savings').fill('1000');
		await page.getByRole('button', { name: 'Calculate investment allocation' }).click();
		await expect(savingsValue(page, 'SAP.DE')).toHaveText('€1,000');

		const input = page.getByLabel('Target price for SAP.DE');
		await input.fill('');
		const failed = clearedResponse(page, 'SAP.DE');
		await input.blur();
		await failed;

		await expect(page.getByRole('alert')).toHaveText('The data could not be saved.');
		await expect(input).toHaveAttribute('aria-invalid', 'true');
		// The draft stays (existing failed-save convention); the committed state does not change.
		await expect(input).toHaveValue('');
		await expect(distanceValue(page, 'SAP.DE')).toHaveText('+20.33%');
		await expect(savingsValue(page, 'SAP.DE')).toHaveText('€1,000');

		const retried = clearedResponse(page, 'SAP.DE');
		await input.focus();
		await input.blur();
		await retried;

		await expect(page.getByRole('alert')).toHaveCount(0);
		await expect(input).toHaveValue('');
		await expect(distanceValue(page, 'SAP.DE')).toHaveText('—');
		await expect(savingsValue(page, 'SAP.DE')).toHaveText('—');
		expect(deleteCalls.calls).toEqual(['SAP.DE', 'SAP.DE']);
	});

	test('a successful clear discards the allocation; recalculating gives the cleared stock nothing', async ({
		page
	}) => {
		await mockSingleWatchlist(page, [SAP_DE_STOCK, GAW_L_STOCK]);
		let calculations = 0;
		const allocationCalls = await mockCalculateInvestmentAllocation(page, WATCHLIST_ID, () =>
			++calculations === 1
				? {
						totalSavings: 1000,
						invested: 999,
						allocations: [
							{ symbol: 'SAP.DE', factor: 0.83, savingsAmount: 466 },
							{ symbol: 'GAW.L', factor: 1.05, savingsAmount: 533 }
						]
					}
				: {
						totalSavings: 1000,
						invested: 1000,
						allocations: [
							{ symbol: 'SAP.DE', factor: 0, savingsAmount: 0 },
							{ symbol: 'GAW.L', factor: 1.05, savingsAmount: 1000 }
						]
					}
		);
		const deleteCalls = await mockClearTargetPrice(page, (symbol) => ({ symbol, warnings: [] }));

		await page.goto('/');
		const calculate = page.getByRole('button', { name: 'Calculate investment allocation' });
		await page.getByLabel('Total savings').fill('1000');
		await calculate.click();
		await expect(savingsValue(page, 'SAP.DE')).toHaveText('€466');

		const input = page.getByLabel('Target price for SAP.DE');
		await input.fill('');
		const cleared = clearedResponse(page, 'SAP.DE');
		await input.press('Enter');
		await cleared;

		await expect(distanceValue(page, 'SAP.DE')).toHaveText('—');
		await expect(savingsValue(page, 'SAP.DE')).toHaveText('—');
		await expect(savingsValue(page, 'GAW.L')).toHaveText('—');
		await expect(page.getByText('Allocated savings:')).toHaveCount(0);

		await calculate.click();
		await expect(savingsValue(page, 'SAP.DE')).toHaveText('€0');
		await expect(savingsValue(page, 'GAW.L')).toHaveText('€1,000');
		await expect(distanceValue(page, 'SAP.DE')).toHaveText('—');
		expect(allocationCalls.calls).toHaveLength(2);
		expect(deleteCalls.calls).toEqual(['SAP.DE']);
	});

	test('a pending clear blocks Watchlist switching; another Watchlist then shows the cleared price', async ({
		page
	}, testInfo) => {
		test.skip(
			testInfo.project.name !== 'chromium-desktop',
			'desktop-only: both tabs directly visible'
		);

		const watchlists = [
			{ id: 'wl-1', name: 'Main' },
			{ id: 'wl-2', name: 'Dividend' }
		];
		await mockWatchlistsMetadata(page, { activeWatchlistId: 'wl-1', watchlists });
		await mockWatchlistView(page, 'wl-1', {
			id: 'wl-1',
			name: 'Main',
			stocks: [SAP_DE_STOCK],
			warnings: []
		});
		// The server composes the shared, now cleared Target Price into the other Watchlist.
		const otherViewCalls = await mockWatchlistView(page, 'wl-2', {
			id: 'wl-2',
			name: 'Dividend',
			stocks: [{ ...SAP_DE_STOCK, targetPrice: undefined, distanceToTarget: undefined }],
			warnings: []
		});
		const selectCalls = await mockSelectActiveWatchlist(page, (watchlistId) => ({
			activeWatchlistId: watchlistId,
			watchlists
		}));
		let release!: () => void;
		const held = new Promise<void>((resolve) => {
			release = resolve;
		});
		const deleteCalls = await mockClearTargetPrice(page, async (symbol) => {
			await held;
			return { symbol, warnings: [] };
		});

		await page.goto('/');
		const input = page.getByLabel('Target price for SAP.DE');
		await input.fill('');
		await input.press('Enter');
		await expect.poll(() => deleteCalls.calls).toEqual(['SAP.DE']);

		await expect(input).toBeDisabled();
		await expect(page.getByRole('tab', { name: 'Dividend' })).toBeDisabled();
		const cleared = clearedResponse(page, 'SAP.DE');
		release();
		await cleared;

		await expect(input).toHaveValue('');
		await expect(distanceValue(page, 'SAP.DE')).toHaveText('—');
		await page.getByRole('tab', { name: 'Dividend' }).click();
		await expect(page.getByRole('tab', { name: 'Dividend' })).toHaveAttribute(
			'aria-selected',
			'true'
		);
		await expect(input).toHaveValue('');
		await expect(distanceValue(page, 'SAP.DE')).toHaveText('—');

		expect(selectCalls.calls).toEqual(['wl-2']);
		expect(otherViewCalls.calls).toEqual(['wl-2']);
		expect(deleteCalls.calls).toEqual(['SAP.DE']);
	});

	test.describe('German locale', () => {
		test.use({ locale: 'de-DE' });

		test('clearing keeps the locale-aware formatting of a later save', async ({ page }) => {
			await mockSingleWatchlist(page, [FRACTIONAL_EQUAL_PRICE_TARGET_STOCK]);
			const deleteCalls = await mockClearTargetPrice(page, (symbol) => ({
				symbol,
				warnings: []
			}));
			const putCalls = await mockSetTargetPrice(page, (symbol, targetPrice) => ({
				symbol,
				targetPrice,
				distanceToTarget: 149.3 / targetPrice - 1,
				warnings: []
			}));

			await page.goto('/');
			const input = page.getByLabel('Target price for FRACEQ');
			await expect(input).toHaveValue('149,30');
			await input.fill('');
			const cleared = clearedResponse(page, 'FRACEQ');
			await input.press('Enter');
			await cleared;
			await expect(input).toHaveValue('');
			await expect(distanceValue(page, 'FRACEQ')).toHaveText('—');

			await input.fill('160,25');
			await input.blur();
			await expect(input).toHaveValue('160,25');
			await expect(distanceValue(page, 'FRACEQ')).toContainText('6,83');

			expect(deleteCalls.calls).toEqual(['FRACEQ']);
			expect(putCalls.calls).toEqual([{ symbol: 'FRACEQ', targetPrice: 160.25 }]);
		});
	});
});
