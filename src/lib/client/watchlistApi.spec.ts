import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	addStock,
	calculateInvestmentAllocation,
	clearTargetPrice,
	createWatchlist,
	deleteWatchlist,
	loadWatchlist,
	loadWatchlists,
	removeStock,
	selectActiveWatchlist,
	setTargetPrice,
	WatchlistApiError
} from './watchlistApi';

function jsonResponse(status: number, body: unknown): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json' }
	});
}

beforeEach(() => {
	vi.stubGlobal('fetch', vi.fn());
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('loadWatchlists', () => {
	it('issues a GET to /api/watchlists and parses the metadata response', async () => {
		vi.mocked(fetch).mockResolvedValue(
			jsonResponse(200, { activeWatchlistId: 'wl-1', watchlists: [{ id: 'wl-1', name: 'Main' }] })
		);

		const result = await loadWatchlists();

		expect(fetch).toHaveBeenCalledWith('/api/watchlists', undefined);
		expect(result).toEqual({
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name: 'Main' }]
		});
	});

	it('throws a WatchlistApiError with the stable code/message/status on failure', async () => {
		vi.mocked(fetch).mockResolvedValue(
			jsonResponse(401, {
				error: { code: 'UNAUTHENTICATED', message: 'Authentication is required.' }
			})
		);

		await expect(loadWatchlists()).rejects.toMatchObject({
			name: 'WatchlistApiError',
			code: 'UNAUTHENTICATED',
			message: 'Authentication is required.',
			status: 401
		});
	});

	it('falls back to a generic error when the failure body is not JSON', async () => {
		vi.mocked(fetch).mockResolvedValue(new Response('not json', { status: 500 }));

		await expect(loadWatchlists()).rejects.toMatchObject({
			code: 'UNKNOWN_ERROR',
			status: 500
		});
	});
});

describe('selectActiveWatchlist', () => {
	it('issues a PUT to /api/watchlists/active with the selected watchlist id', async () => {
		vi.mocked(fetch).mockResolvedValue(
			jsonResponse(200, {
				activeWatchlistId: 'wl-2',
				watchlists: [{ id: 'wl-2', name: 'Dividend' }]
			})
		);

		const result = await selectActiveWatchlist('wl-2');

		expect(fetch).toHaveBeenCalledWith('/api/watchlists/active', {
			method: 'PUT',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ watchlistId: 'wl-2' })
		});
		expect(result.activeWatchlistId).toBe('wl-2');
	});

	it('throws a WatchlistApiError when the watchlist does not exist', async () => {
		vi.mocked(fetch).mockResolvedValue(
			jsonResponse(404, {
				error: { code: 'WATCHLIST_NOT_FOUND', message: 'The watchlist does not exist.' }
			})
		);

		await expect(selectActiveWatchlist('missing')).rejects.toBeInstanceOf(WatchlistApiError);
	});
});

describe('loadWatchlist', () => {
	it('issues a GET to /api/watchlists/{id} and parses the composed watchlist', async () => {
		vi.mocked(fetch).mockResolvedValue(
			jsonResponse(200, { id: 'wl-1', name: 'Main', stocks: [], warnings: [] })
		);

		const result = await loadWatchlist('wl-1');

		expect(fetch).toHaveBeenCalledWith('/api/watchlists/wl-1', undefined);
		expect(result).toEqual({ id: 'wl-1', name: 'Main', stocks: [], warnings: [] });
	});

	it('URL-encodes the watchlist id', async () => {
		vi.mocked(fetch).mockResolvedValue(
			jsonResponse(200, { id: 'a/b', name: 'Main', stocks: [], warnings: [] })
		);

		await loadWatchlist('a/b');

		expect(fetch).toHaveBeenCalledWith('/api/watchlists/a%2Fb', undefined);
	});

	it('throws a WatchlistApiError when the network request fails outright', async () => {
		vi.mocked(fetch).mockRejectedValue(new TypeError('network down'));

		await expect(loadWatchlist('wl-1')).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
	});
});

describe('createWatchlist', () => {
	it('issues a POST to /api/watchlists with the given name', async () => {
		vi.mocked(fetch).mockResolvedValue(
			jsonResponse(200, {
				activeWatchlistId: 'wl-3',
				watchlists: [
					{ id: 'wl-1', name: 'Main' },
					{ id: 'wl-3', name: 'Tech' }
				]
			})
		);

		const result = await createWatchlist('Tech');

		expect(fetch).toHaveBeenCalledWith('/api/watchlists', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ name: 'Tech' })
		});
		expect(result.activeWatchlistId).toBe('wl-3');
	});

	it('throws a WatchlistApiError with the stable code/message/status on failure', async () => {
		vi.mocked(fetch).mockResolvedValue(
			jsonResponse(400, {
				error: { code: 'INVALID_WATCHLIST_NAME', message: 'A watchlist name is required.' }
			})
		);

		await expect(createWatchlist('')).rejects.toMatchObject({
			name: 'WatchlistApiError',
			code: 'INVALID_WATCHLIST_NAME',
			status: 400
		});
	});
});

describe('deleteWatchlist', () => {
	it('issues a DELETE to /api/watchlists/{watchlistId} with the exact ID and no body', async () => {
		vi.mocked(fetch).mockResolvedValue(
			jsonResponse(200, { activeWatchlistId: 'wl-1', watchlists: [{ id: 'wl-1', name: 'Main' }] })
		);

		const result = await deleteWatchlist('wl-2');

		expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/watchlists/wl-2', { method: 'DELETE' });
		expect(result.watchlists).toEqual([{ id: 'wl-1', name: 'Main' }]);
	});

	it('never targets the obsolete /api/watchlists/active endpoint', async () => {
		vi.mocked(fetch).mockResolvedValue(jsonResponse(200, { watchlists: [] }));

		await deleteWatchlist('wl-1');

		expect(vi.mocked(fetch).mock.calls[0][0]).not.toBe('/api/watchlists/active');
	});

	it('percent-encodes the ID so it stays a single path segment', async () => {
		vi.mocked(fetch).mockResolvedValue(jsonResponse(200, { watchlists: [] }));

		await deleteWatchlist('a/b?c');

		expect(fetch).toHaveBeenCalledWith('/api/watchlists/a%2Fb%3Fc', { method: 'DELETE' });
	});

	it('throws a WatchlistApiError for an unknown watchlist', async () => {
		vi.mocked(fetch).mockResolvedValue(
			jsonResponse(404, {
				error: { code: 'WATCHLIST_NOT_FOUND', message: 'The watchlist was not found.' }
			})
		);

		await expect(deleteWatchlist('gone')).rejects.toMatchObject({
			name: 'WatchlistApiError',
			code: 'WATCHLIST_NOT_FOUND',
			status: 404
		});
	});
});

describe('addStock', () => {
	it('issues a POST to /api/watchlists/{watchlistId}/stocks with the symbol and parses the composed watchlist', async () => {
		vi.mocked(fetch).mockResolvedValue(
			jsonResponse(200, {
				id: 'wl-1',
				name: 'Main',
				stocks: [{ symbol: 'AAPL', distanceToTarget: 0, dividendYield: 0 }],
				warnings: []
			})
		);

		const result = await addStock('wl-1', 'AAPL');

		expect(fetch).toHaveBeenCalledWith('/api/watchlists/wl-1/stocks', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ symbol: 'AAPL' })
		});
		expect(result.stocks).toEqual([{ symbol: 'AAPL', distanceToTarget: 0, dividendYield: 0 }]);
	});

	it('URL-encodes the watchlist id', async () => {
		vi.mocked(fetch).mockResolvedValue(
			jsonResponse(200, { id: 'a/b', name: 'Main', stocks: [], warnings: [] })
		);

		await addStock('a/b', 'AAPL');

		expect(fetch).toHaveBeenCalledWith(
			'/api/watchlists/a%2Fb/stocks',
			expect.objectContaining({ method: 'POST' })
		);
	});

	it('throws a WatchlistApiError with the stable code/message/status when the symbol is unknown', async () => {
		vi.mocked(fetch).mockResolvedValue(
			jsonResponse(422, {
				error: { code: 'UNKNOWN_STOCK_SYMBOL', message: 'The symbol could not be found.' }
			})
		);

		await expect(addStock('wl-1', 'BOGUS')).rejects.toMatchObject({
			name: 'WatchlistApiError',
			code: 'UNKNOWN_STOCK_SYMBOL',
			message: 'The symbol could not be found.',
			status: 422
		});
	});
});

describe('removeStock', () => {
	it('issues a DELETE to /api/watchlists/{watchlistId}/stocks/{symbol} with no body and parses the composed watchlist', async () => {
		vi.mocked(fetch).mockResolvedValue(
			jsonResponse(200, { id: 'wl-1', name: 'Main', stocks: [], warnings: [] })
		);

		const result = await removeStock('wl-1', 'AAPL');

		expect(fetch).toHaveBeenCalledWith('/api/watchlists/wl-1/stocks/AAPL', { method: 'DELETE' });
		expect(result).toEqual({ id: 'wl-1', name: 'Main', stocks: [], warnings: [] });
	});

	it('URL-encodes a punctuated symbol', async () => {
		vi.mocked(fetch).mockResolvedValue(
			jsonResponse(200, { id: 'wl-1', name: 'Main', stocks: [], warnings: [] })
		);

		await removeStock('wl-1', 'HEXA-B.ST');

		expect(fetch).toHaveBeenCalledWith('/api/watchlists/wl-1/stocks/HEXA-B.ST', {
			method: 'DELETE'
		});
	});

	it('URL-encodes a symbol containing URL-significant characters', async () => {
		vi.mocked(fetch).mockResolvedValue(
			jsonResponse(200, { id: 'wl-1', name: 'Main', stocks: [], warnings: [] })
		);

		await removeStock('wl-1', 'A/B C');

		expect(fetch).toHaveBeenCalledWith(
			`/api/watchlists/wl-1/stocks/${encodeURIComponent('A/B C')}`,
			{
				method: 'DELETE'
			}
		);
	});

	it('throws a WatchlistApiError with the stable code/message/status when the symbol is not found', async () => {
		vi.mocked(fetch).mockResolvedValue(
			jsonResponse(404, {
				error: { code: 'SYMBOL_NOT_FOUND', message: 'The symbol is not in this watchlist.' }
			})
		);

		await expect(removeStock('wl-1', 'AAPL')).rejects.toMatchObject({
			name: 'WatchlistApiError',
			code: 'SYMBOL_NOT_FOUND',
			status: 404
		});
	});
});

describe('setTargetPrice', () => {
	it('issues a PUT to /api/target-prices/{symbol} with a numeric JSON body and parses the response', async () => {
		vi.mocked(fetch).mockResolvedValue(
			jsonResponse(200, {
				symbol: 'AAPL',
				targetPrice: 200.5,
				distanceToTarget: -0.1,
				warnings: []
			})
		);

		const result = await setTargetPrice('AAPL', 200.5);

		expect(fetch).toHaveBeenCalledWith('/api/target-prices/AAPL', {
			method: 'PUT',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ targetPrice: 200.5 })
		});
		expect(result).toEqual({
			symbol: 'AAPL',
			targetPrice: 200.5,
			distanceToTarget: -0.1,
			warnings: []
		});
	});

	it('URL-encodes a punctuated symbol', async () => {
		vi.mocked(fetch).mockResolvedValue(
			jsonResponse(200, { symbol: 'HEXA-B.ST', targetPrice: 100, warnings: [] })
		);

		await setTargetPrice('HEXA-B.ST', 100);

		expect(fetch).toHaveBeenCalledWith(
			'/api/target-prices/HEXA-B.ST',
			expect.objectContaining({ method: 'PUT' })
		);
	});

	it('URL-encodes a symbol containing URL-significant characters', async () => {
		vi.mocked(fetch).mockResolvedValue(
			jsonResponse(200, { symbol: 'A/B C', targetPrice: 100, warnings: [] })
		);

		await setTargetPrice('A/B C', 100);

		expect(fetch).toHaveBeenCalledWith(
			`/api/target-prices/${encodeURIComponent('A/B C')}`,
			expect.objectContaining({ method: 'PUT' })
		);
	});

	it('parses a response representing a successful save with an unavailable refreshed distance and a warning', async () => {
		vi.mocked(fetch).mockResolvedValue(
			jsonResponse(200, {
				symbol: 'AAPL',
				targetPrice: 250,
				warnings: [
					{
						code: 'MARKET_DATA_UNAVAILABLE',
						message: 'Current market data is temporarily unavailable.'
					}
				]
			})
		);

		const result = await setTargetPrice('AAPL', 250);

		expect(result.distanceToTarget).toBeUndefined();
		expect(result.warnings).toEqual([
			{
				code: 'MARKET_DATA_UNAVAILABLE',
				message: 'Current market data is temporarily unavailable.'
			}
		]);
	});

	it('throws a WatchlistApiError with the stable code/message/status when the target price is invalid', async () => {
		vi.mocked(fetch).mockResolvedValue(
			jsonResponse(400, {
				error: { code: 'INVALID_TARGET_PRICE', message: 'The target price must be greater than 0.' }
			})
		);

		await expect(setTargetPrice('AAPL', -10)).rejects.toMatchObject({
			name: 'WatchlistApiError',
			code: 'INVALID_TARGET_PRICE',
			status: 400
		});
	});
});

describe('clearTargetPrice (TASK-068)', () => {
	it('issues a body-less DELETE to /api/target-prices/{symbol} and parses the response', async () => {
		vi.mocked(fetch).mockResolvedValue(jsonResponse(200, { symbol: 'SAP.DE', warnings: [] }));

		const result = await clearTargetPrice('SAP.DE');

		expect(fetch).toHaveBeenCalledWith('/api/target-prices/SAP.DE', { method: 'DELETE' });
		expect(result).toEqual({ symbol: 'SAP.DE', warnings: [] });
	});

	it('URL-encodes a symbol containing URL-significant characters', async () => {
		vi.mocked(fetch).mockResolvedValue(jsonResponse(200, { symbol: 'A/B C', warnings: [] }));

		await clearTargetPrice('A/B C');

		expect(fetch).toHaveBeenCalledWith(`/api/target-prices/${encodeURIComponent('A/B C')}`, {
			method: 'DELETE'
		});
	});

	it('throws a WatchlistApiError with the stable code/message/status on failure', async () => {
		vi.mocked(fetch).mockResolvedValue(
			jsonResponse(500, {
				error: { code: 'PERSISTENCE_ERROR', message: 'The data could not be saved.' }
			})
		);

		await expect(clearTargetPrice('AAPL')).rejects.toMatchObject({
			name: 'WatchlistApiError',
			code: 'PERSISTENCE_ERROR',
			message: 'The data could not be saved.',
			status: 500
		});
	});
});

describe('calculateInvestmentAllocation', () => {
	it('issues a POST to /api/watchlists/{watchlistId}/investment-allocation with only totalSavings and parses the response', async () => {
		vi.mocked(fetch).mockResolvedValue(
			jsonResponse(200, {
				totalSavings: 1000,
				invested: 997,
				allocations: [{ symbol: 'AAPL', factor: 0.8, savingsAmount: 320 }]
			})
		);

		const result = await calculateInvestmentAllocation('wl-1', 1000);

		expect(fetch).toHaveBeenCalledWith('/api/watchlists/wl-1/investment-allocation', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ totalSavings: 1000 })
		});
		expect(result).toEqual({
			totalSavings: 1000,
			invested: 997,
			allocations: [{ symbol: 'AAPL', factor: 0.8, savingsAmount: 320 }]
		});
	});

	it('URL-encodes the watchlist id', async () => {
		vi.mocked(fetch).mockResolvedValue(
			jsonResponse(200, { totalSavings: 0, invested: 0, allocations: [] })
		);

		await calculateInvestmentAllocation('a/b', 0);

		expect(fetch).toHaveBeenCalledWith(
			'/api/watchlists/a%2Fb/investment-allocation',
			expect.objectContaining({ method: 'POST' })
		);
	});

	it('sends only the numeric totalSavings business payload, never symbols or watchlist scope', async () => {
		vi.mocked(fetch).mockResolvedValue(
			jsonResponse(200, { totalSavings: 0, invested: 0, allocations: [] })
		);

		await calculateInvestmentAllocation('wl-1', 0);

		const [, init] = vi.mocked(fetch).mock.calls[0];
		expect(JSON.parse((init as RequestInit).body as string)).toEqual({ totalSavings: 0 });
	});

	it('throws a WatchlistApiError with the stable code/message/status when totalSavings is invalid', async () => {
		vi.mocked(fetch).mockResolvedValue(
			jsonResponse(400, {
				error: { code: 'INVALID_TOTAL_SAVINGS', message: 'Total savings must be a whole number.' }
			})
		);

		await expect(calculateInvestmentAllocation('wl-1', -1)).rejects.toMatchObject({
			name: 'WatchlistApiError',
			code: 'INVALID_TOTAL_SAVINGS',
			status: 400
		});
	});

	it('throws a WatchlistApiError when the watchlist does not exist', async () => {
		vi.mocked(fetch).mockResolvedValue(
			jsonResponse(404, {
				error: { code: 'WATCHLIST_NOT_FOUND', message: 'The watchlist does not exist.' }
			})
		);

		await expect(calculateInvestmentAllocation('missing', 1000)).rejects.toBeInstanceOf(
			WatchlistApiError
		);
	});
});
