import { describe, expect, it } from 'vitest';
import { mapErrorToResponse } from '../api/errorMapping';
import { toWatchlistViewResponse } from '../api/watchlistDto';
import { calculateDividendYield } from '../domain/dividendYield';
import { calculateTargetPriceDistance } from '../domain/investmentAllocation';
import type {
	ExchangeRateBatchResult,
	ExchangeRateProvider
} from '../exchange-rates/ExchangeRateProvider';
import { InvestmentAllocationService } from '../investment-allocation/InvestmentAllocationService';
import { YahooFinanceAdapter, type YahooQuoteClient } from '../market-data/YahooFinanceAdapter';
import type { TargetPriceRepository, TargetPrices } from '../persistence/TargetPriceRepository';
import type { WatchlistRepository, WatchlistsDocument } from '../persistence/WatchlistRepository';
import { WatchlistQueryService } from './WatchlistQueryService';

/**
 * TASK-074 end to end below the HTTP layer: the real `YahooFinanceAdapter`
 * (batched, with a fake client) composed by `WatchlistQueryService` and used
 * by `InvestmentAllocationService`, then mapped to the API shapes.
 */

function readOnlyWatchlists(documents: Map<string, WatchlistsDocument>): WatchlistRepository {
	return {
		get: async (userId) =>
			documents.get(userId) ?? { activeWatchlistId: undefined, watchlists: [] },
		save: async () => {
			throw new Error('read-only');
		}
	};
}

function readOnlyTargetPrices(documents: Map<string, TargetPrices>): TargetPriceRepository {
	return {
		get: async (userId) => documents.get(userId) ?? {},
		save: async () => {
			throw new Error('read-only');
		}
	};
}

class CountingExchangeRates implements ExchangeRateProvider {
	calls: string[][] = [];
	async getRatesToUsd(currencies: string[]): Promise<ExchangeRateBatchResult> {
		this.calls.push(currencies);
		const rates: Record<string, number> = { USD: 1, EUR: 1.1, GBP: 1.25 };
		const ratesToUsd: Record<string, number> = {};
		for (const currency of currencies) {
			ratesToUsd[currency] = rates[currency];
		}
		return { ratesToUsd, missing: [] };
	}
}

/** Symbol `S<n>`: currency rotates USD, EUR, GBp; price and dividend derived from `n`. */
function quoteFor(symbol: string) {
	const n = Number(symbol.slice(1));
	const currency = ['USD', 'EUR', 'GBp'][n % 3];
	return {
		symbol,
		longName: `Company ${n}`,
		regularMarketPrice: 10 + n,
		currency,
		trailingAnnualDividendRate: n % 4 === 0 ? 0 : 1,
		marketCap: 1e9 * (n + 1)
	};
}

function client(failRequest?: number): { client: YahooQuoteClient; calls: string[][] } {
	const calls: string[][] = [];
	return {
		calls,
		client: {
			quote: async (query: string | string[]) => {
				const requested = typeof query === 'string' ? [query] : query;
				const index = calls.push([...requested]) - 1;
				if (index === failRequest) {
					throw new Error('HTTP 502');
				}
				// Reverse order: identity must come from the symbol, not the position.
				return [...requested].reverse().map(quoteFor);
			}
		} as unknown as YahooQuoteClient
	};
}

function setup(symbolCount: number, failRequest?: number) {
	const symbols = Array.from({ length: symbolCount }, (_, index) => `S${index}`);
	const targetPrices: TargetPrices = Object.fromEntries(
		symbols.map((symbol, index) => [symbol, 10 + index + (index % 2 === 0 ? 5 : -5)])
	);
	const yahoo = client(failRequest);
	const exchangeRates = new CountingExchangeRates();
	const query = new WatchlistQueryService(
		readOnlyWatchlists(
			new Map([
				['user-1', { activeWatchlistId: 'wl', watchlists: [{ id: 'wl', name: 'Main', symbols }] }],
				[
					'user-2',
					{ activeWatchlistId: 'wl', watchlists: [{ id: 'wl', name: 'Other', symbols: ['S1'] }] }
				]
			])
		),
		readOnlyTargetPrices(
			new Map([
				['user-1', targetPrices],
				['user-2', { S1: 999 }]
			])
		),
		new YahooFinanceAdapter(yahoo.client),
		exchangeRates
	);
	return {
		symbols,
		targetPrices,
		yahoo,
		exchangeRates,
		query,
		allocation: new InvestmentAllocationService(query)
	};
}

describe('market-data resilience across composition and allocation (TASK-074)', () => {
	it('composes 1,000 mixed-currency stocks from five requests with correct, symbol-attributed values and one FX call', async () => {
		const { symbols, targetPrices, yahoo, exchangeRates, query } = setup(1_000);

		const view = await query.getWatchlist('user-1', 'wl');

		expect(yahoo.calls).toHaveLength(5);
		expect(exchangeRates.calls).toHaveLength(1);
		expect([...exchangeRates.calls[0]].sort()).toEqual(['EUR', 'GBP', 'USD']);
		expect(view.warnings).toEqual([]);
		expect(view.stocks.map((stock) => stock.symbol)).toEqual(symbols);
		for (const stock of view.stocks) {
			const quote = quoteFor(stock.symbol);
			expect(stock.price).toBe(quote.regularMarketPrice);
			expect(stock.targetPrice).toBe(targetPrices[stock.symbol]);
			expect(stock.distanceToTarget).toBe(
				calculateTargetPriceDistance(quote.regularMarketPrice, targetPrices[stock.symbol])
			);
			// Yahoo's 0 dividend stays unavailable (TASK-060); GBp is normalized by the domain rule.
			expect(stock.dividendYield).toBe(
				calculateDividendYield(
					quote.trailingAnnualDividendRate === 0 ? undefined : quote.trailingAnnualDividendRate,
					quote.regularMarketPrice,
					quote.currency
				)
			);
		}
	});

	it('preserves the successful requests, warns, and keeps the failed rows unavailable', async () => {
		const { symbols, targetPrices, yahoo, exchangeRates, query } = setup(600, 1);

		const view = await query.getWatchlist('user-1', 'wl');
		const response = toWatchlistViewResponse(view);

		expect(yahoo.calls).toHaveLength(3);
		expect(exchangeRates.calls).toHaveLength(1);
		expect(response.warnings).toEqual([
			{
				code: 'MARKET_DATA_UNAVAILABLE',
				message: 'Current market data is temporarily unavailable.'
			}
		]);
		expect(view.stocks.map((stock) => stock.symbol)).toEqual(symbols);
		for (const [index, stock] of view.stocks.entries()) {
			if (index >= 200 && index < 400) {
				expect(stock.price).toBeUndefined();
				expect(stock.distanceToTarget).toBeUndefined();
				expect(stock.dividendYield).toBeUndefined();
				expect(stock.marketCapBillionsUsd).toBeUndefined();
				expect(stock.targetPrice).toBe(targetPrices[stock.symbol]);
			} else {
				expect(stock.price).toBe(quoteFor(stock.symbol).regularMarketPrice);
			}
		}
	});

	it('refuses an allocation over partial data with the existing 503, and allocates normally otherwise', async () => {
		const partial = setup(600, 2);
		const error = await partial.allocation
			.calculateAllocation('user-1', 'wl', 10_000)
			.catch((e) => e);
		const response = mapErrorToResponse(error);
		expect(response.status).toBe(503);
		expect(await response.json()).toEqual({
			error: { code: 'MARKET_DATA_UNAVAILABLE', message: 'Market data is currently unavailable.' }
		});

		const complete = setup(600);
		const allocation = await complete.allocation.calculateAllocation('user-1', 'wl', 10_000);
		expect(allocation.allocations).toHaveLength(600);
		expect(allocation.invested).toBeGreaterThan(0);
		expect(allocation.invested).toBeLessThanOrEqual(10_000);
	});

	it('fails the composition with the existing 503 when the first request fails (total failure unchanged)', async () => {
		const { query } = setup(600, 0);
		const response = mapErrorToResponse(await query.getWatchlist('user-1', 'wl').catch((e) => e));

		expect(response.status).toBe(503);
	});

	it('keeps users isolated', async () => {
		const { query } = setup(600, 1);
		const other = await query.getWatchlist('user-2', 'wl');

		expect(other.warnings).toEqual([]);
		expect(other.stocks).toEqual([
			expect.objectContaining({
				symbol: 'S1',
				targetPrice: 999,
				price: quoteFor('S1').regularMarketPrice
			})
		]);
	});
});
