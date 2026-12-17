import { describe, expect, it } from 'vitest';
import type { ExchangeRateProvider } from '../exchange-rates/ExchangeRateProvider';
import { InvestmentAllocationService } from '../investment-allocation/InvestmentAllocationService';
import type { MarketDataProvider, StockMarketData } from '../market-data/MarketDataProvider';
import type { TargetPriceRepository, TargetPrices } from '../persistence/TargetPriceRepository';
import type { WatchlistRepository, WatchlistsDocument } from '../persistence/WatchlistRepository';
import { MAX_TARGET_PRICES_PER_USER, TargetPriceService } from '../target-price/TargetPriceService';
import { TargetPriceLimitReachedError } from '../target-price/TargetPriceServiceErrors';
import { WatchlistQueryService } from './WatchlistQueryService';
import { MAX_WATCHLISTS_PER_USER, WatchlistService } from './WatchlistService';

/**
 * TASK-061 cross-service behaviour: the two capacity limits only gate
 * creation. Retention, composition, dividend-yield availability and allocation
 * keep working for documents at or above the limits.
 */

class InMemoryWatchlistRepository implements WatchlistRepository {
	readonly documents = new Map<string, WatchlistsDocument>();
	async get(userId: string): Promise<WatchlistsDocument> {
		return this.documents.get(userId) ?? { activeWatchlistId: undefined, watchlists: [] };
	}
	async save(userId: string, document: WatchlistsDocument): Promise<void> {
		this.documents.set(userId, document);
	}
}

class InMemoryTargetPriceRepository implements TargetPriceRepository {
	readonly documents = new Map<string, TargetPrices>();
	saves = 0;
	async get(userId: string): Promise<TargetPrices> {
		return this.documents.get(userId) ?? {};
	}
	async save(userId: string, targetPrices: TargetPrices): Promise<void> {
		this.saves++;
		this.documents.set(userId, targetPrices);
	}
}

const QUOTES: Record<string, StockMarketData> = {
	AAPL: { symbol: 'AAPL', name: 'Apple', price: 80, currency: 'USD', annualDividend: 1 },
	MSFT: { symbol: 'MSFT', name: 'Microsoft', price: 100, currency: 'USD' },
	KO: { symbol: 'KO', name: 'Coca-Cola', price: 50, currency: 'USD', annualDividend: 0 }
};

const marketData: MarketDataProvider = {
	async getQuote(symbol) {
		return QUOTES[symbol];
	},
	async getQuotes(symbols) {
		return {
			found: symbols.flatMap((symbol) => (QUOTES[symbol] ? [QUOTES[symbol]] : [])),
			missing: symbols.filter((symbol) => !QUOTES[symbol])
		};
	},
	async resolveSymbol(symbol) {
		return QUOTES[symbol] ? { symbol } : undefined;
	}
};

const exchangeRates: ExchangeRateProvider = {
	async getRatesToUsd() {
		return { ratesToUsd: { USD: 1 }, missing: [] };
	}
};

function filler(count: number): TargetPrices {
	return Object.fromEntries(Array.from({ length: count }, (_, index) => [`F${index + 1}`, 1]));
}

function setup() {
	const watchlistRepository = new InMemoryWatchlistRepository();
	const targetPriceRepository = new InMemoryTargetPriceRepository();
	const query = new WatchlistQueryService(
		watchlistRepository,
		targetPriceRepository,
		marketData,
		exchangeRates
	);
	return {
		watchlistRepository,
		targetPriceRepository,
		watchlists: new WatchlistService(watchlistRepository),
		targetPrices: new TargetPriceService(targetPriceRepository),
		query,
		allocation: new InvestmentAllocationService(query)
	};
}

describe('Retained Target Prices across Watchlists at the limit (TASK-061)', () => {
	it('counts a price shared by two Watchlists once and keeps it through removal and re-addition', async () => {
		const { watchlistRepository, targetPriceRepository, watchlists, targetPrices, query } = setup();
		watchlistRepository.documents.set('user-1', {
			activeWatchlistId: 'a',
			watchlists: [
				{ id: 'a', name: 'A', symbols: ['AAPL'] },
				{ id: 'b', name: 'B', symbols: ['AAPL'] }
			]
		});
		targetPriceRepository.documents.set('user-1', {
			...filler(MAX_TARGET_PRICES_PER_USER - 1),
			AAPL: 100
		});

		await watchlists.removeSymbol('user-1', 'a', 'AAPL');
		await watchlists.removeSymbol('user-1', 'b', 'AAPL');

		// Removal never deletes the retained price, so it frees no slot.
		const retained = await targetPrices.loadTargetPrices('user-1');
		expect(Object.keys(retained)).toHaveLength(MAX_TARGET_PRICES_PER_USER);
		expect(retained.AAPL).toBe(100);
		await expect(targetPrices.setTargetPrice('user-1', 'MSFT', 90)).rejects.toThrow(
			TargetPriceLimitReachedError
		);

		// Re-adding restores the earlier valuation, which stays editable at the limit.
		await watchlists.addSymbol('user-1', 'b', 'AAPL');
		const view = await query.getWatchlist('user-1', 'b');
		expect(view.stocks[0]).toMatchObject({ symbol: 'AAPL', targetPrice: 100 });
		expect(view.stocks[0].distanceToTarget).toBeCloseTo(-0.2);

		await targetPrices.setTargetPrice('user-1', 'AAPL', 160);
		expect((await query.getWatchlist('user-1', 'b')).stocks[0].distanceToTarget).toBeCloseTo(-0.5);
		expect(Object.keys(await targetPrices.loadTargetPrices('user-1'))).toHaveLength(
			MAX_TARGET_PRICES_PER_USER
		);
	});
});

describe('Legacy over-limit documents stay fully functional (TASK-061)', () => {
	it('composes, derives dividend yield availability and allocates without truncation or writes', async () => {
		const { watchlistRepository, targetPriceRepository, watchlists, query, allocation } = setup();
		const legacyWatchlists = Array.from({ length: MAX_WATCHLISTS_PER_USER + 5 }, (_, index) => ({
			id: `wl-${index + 1}`,
			name: `Legacy ${index + 1}`,
			symbols: index === MAX_WATCHLISTS_PER_USER + 4 ? ['AAPL', 'MSFT', 'KO'] : []
		}));
		watchlistRepository.documents.set('user-1', {
			activeWatchlistId: 'wl-1',
			watchlists: legacyWatchlists
		});
		targetPriceRepository.documents.set('user-1', {
			...filler(MAX_TARGET_PRICES_PER_USER + 5),
			AAPL: 100,
			KO: 50
		});
		const lastId = `wl-${MAX_WATCHLISTS_PER_USER + 5}`;

		expect((await watchlists.loadWatchlists('user-1')).watchlists).toHaveLength(55);

		const view = await query.getWatchlist('user-1', lastId);
		expect(view.stocks.map((stock) => stock.symbol)).toEqual(['AAPL', 'MSFT', 'KO']);
		expect(view.stocks[0]).toMatchObject({ targetPrice: 100, dividendYield: 1 / 80 });
		expect(view.stocks[0].distanceToTarget).toBeCloseTo(-0.2);
		// No Target Price and no dividend: both stay unavailable, never 0.
		expect(view.stocks[1].targetPrice).toBeUndefined();
		expect(view.stocks[1].distanceToTarget).toBeUndefined();
		expect(view.stocks[1].dividendYield).toBeUndefined();
		// A confirmed zero dividend and a price exactly at target stay numeric zeros.
		expect(view.stocks[2].dividendYield).toBe(0);
		expect(view.stocks[2].distanceToTarget).toBe(0);

		const result = await allocation.calculateAllocation('user-1', lastId, 1_000);
		expect(result.allocations.map((entry) => entry.symbol)).toEqual(['AAPL', 'MSFT', 'KO']);
		expect(result.allocations[1]).toEqual({ symbol: 'MSFT', factor: 0, savingsAmount: 0 });
		expect(result.allocations[0].factor).toBeCloseTo(1.25);
		expect(result.allocations[2].factor).toBe(1);
		expect(result.invested).toBeLessThanOrEqual(1_000);

		expect(targetPriceRepository.saves).toBe(0);
		expect(Object.keys(await targetPriceRepository.get('user-1'))).toHaveLength(5_007);
	});
});

describe('Concurrency limitation of the best-effort limits (TASK-061, documented, not resolved)', () => {
	it('admits two concurrent creations from the same snapshot; one is lost, the document never exceeds the limit', async () => {
		const { watchlistRepository, watchlists } = setup();
		watchlistRepository.documents.set('user-1', {
			activeWatchlistId: 'wl-1',
			watchlists: Array.from({ length: MAX_WATCHLISTS_PER_USER - 1 }, (_, index) => ({
				id: `wl-${index + 1}`,
				name: `List ${index + 1}`,
				symbols: []
			}))
		});

		const [first, second] = await Promise.all([
			watchlists.createWatchlist('user-1', 'Tab A'),
			watchlists.createWatchlist('user-1', 'Tab B')
		]);

		// Both requests were admitted on the same snapshot of 49 (no compare-and-swap) ...
		expect(first.document.watchlists).toHaveLength(MAX_WATCHLISTS_PER_USER);
		expect(second.document.watchlists).toHaveLength(MAX_WATCHLISTS_PER_USER);
		// ... and the last writer wins: one acknowledged creation is lost, but the stored
		// document holds the snapshot plus one Watchlist, never more than the limit.
		const stored = await watchlists.loadWatchlists('user-1');
		expect(stored.watchlists).toHaveLength(MAX_WATCHLISTS_PER_USER);
		expect(stored.watchlists.map((watchlist) => watchlist.name)).not.toContain('Tab A');
	});

	it('admits two concurrent new Target Prices from the same snapshot; one is lost, the document never exceeds the limit', async () => {
		const { targetPriceRepository, targetPrices } = setup();
		targetPriceRepository.documents.set('user-1', filler(MAX_TARGET_PRICES_PER_USER - 1));

		await Promise.all([
			targetPrices.setTargetPrice('user-1', 'AAPL', 100),
			targetPrices.setTargetPrice('user-1', 'MSFT', 200)
		]);

		const stored = await targetPrices.loadTargetPrices('user-1');
		expect(Object.keys(stored)).toHaveLength(MAX_TARGET_PRICES_PER_USER);
		expect(stored.AAPL).toBeUndefined();
		expect(stored.MSFT).toBe(200);
	});
});
