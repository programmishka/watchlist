import { describe, expect, it } from 'vitest';
import type {
	DiagnosticContext,
	DiagnosticEventName,
	DiagnosticLogger
} from '../diagnostics/DiagnosticLogger';
import { ExchangeRateProviderError } from '../exchange-rates/ExchangeRateProvider';
import type {
	ExchangeRateBatchResult,
	ExchangeRateProvider
} from '../exchange-rates/ExchangeRateProvider';
import { MarketDataProviderError } from '../market-data/MarketDataProvider';
import type {
	MarketDataBatchResult,
	MarketDataProvider,
	ResolvedMarketSymbol,
	StockMarketData
} from '../market-data/MarketDataProvider';
import type { TargetPriceRepository, TargetPrices } from '../persistence/TargetPriceRepository';
import type { WatchlistRepository, WatchlistsDocument } from '../persistence/WatchlistRepository';
import { WatchlistNotFoundError } from './WatchlistServiceErrors';
import { WatchlistQueryService } from './WatchlistQueryService';

class FakeWatchlistRepository implements WatchlistRepository {
	saveCalls: { userId: string; document: WatchlistsDocument }[] = [];
	constructor(private readonly documents = new Map<string, WatchlistsDocument>()) {}

	async get(userId: string): Promise<WatchlistsDocument> {
		return this.documents.get(userId) ?? { activeWatchlistId: undefined, watchlists: [] };
	}

	async save(userId: string, document: WatchlistsDocument): Promise<void> {
		this.saveCalls.push({ userId, document });
	}
}

class FakeTargetPriceRepository implements TargetPriceRepository {
	saveCalls: { userId: string; targetPrices: TargetPrices }[] = [];
	constructor(private readonly documents = new Map<string, TargetPrices>()) {}

	async get(userId: string): Promise<TargetPrices> {
		return this.documents.get(userId) ?? {};
	}

	async save(userId: string, targetPrices: TargetPrices): Promise<void> {
		this.saveCalls.push({ userId, targetPrices });
	}
}

class FakeMarketDataProvider implements MarketDataProvider {
	getQuotesCalls: string[][] = [];
	constructor(
		private readonly quotesBySymbol = new Map<string, StockMarketData>(),
		private readonly batchError?: Error
	) {}

	async getQuote(symbol: string): Promise<StockMarketData | undefined> {
		return this.quotesBySymbol.get(symbol);
	}

	async getQuotes(symbols: string[]): Promise<MarketDataBatchResult> {
		this.getQuotesCalls.push(symbols);
		if (this.batchError) {
			throw this.batchError;
		}
		const requested = new Set(symbols);
		// Iterate in seeding order (not request order) so tests can prove the
		// service reorders results by Watchlist order, not provider order.
		const found = [...this.quotesBySymbol.values()].filter((quote) => requested.has(quote.symbol));
		const foundSymbols = new Set(found.map((quote) => quote.symbol));
		const missing = symbols.filter((symbol) => !foundSymbols.has(symbol));
		return { found, missing };
	}

	async resolveSymbol(): Promise<ResolvedMarketSymbol | undefined> {
		throw new Error('resolveSymbol should not be called during Watchlist loading');
	}
}

class FakeExchangeRateProvider implements ExchangeRateProvider {
	getRatesToUsdCalls: string[][] = [];
	constructor(
		private readonly ratesToUsd: Record<string, number> = {},
		private readonly error?: Error
	) {}

	async getRatesToUsd(currencies: string[]): Promise<ExchangeRateBatchResult> {
		this.getRatesToUsdCalls.push(currencies);
		if (this.error) {
			throw this.error;
		}
		const resolved: Record<string, number> = {};
		const missing: string[] = [];
		for (const currency of currencies) {
			if (currency === 'USD') {
				resolved.USD = 1;
				continue;
			}
			if (this.ratesToUsd[currency] !== undefined) {
				resolved[currency] = this.ratesToUsd[currency];
			} else {
				missing.push(currency);
			}
		}
		return { ratesToUsd: resolved, missing };
	}
}

class FakeDiagnosticLogger implements DiagnosticLogger {
	warnCalls: { event: DiagnosticEventName; context: DiagnosticContext }[] = [];
	errorCalls: { event: DiagnosticEventName; context: DiagnosticContext }[] = [];

	warn(event: DiagnosticEventName, context: DiagnosticContext): void {
		this.warnCalls.push({ event, context });
	}

	error(event: DiagnosticEventName, context: DiagnosticContext): void {
		this.errorCalls.push({ event, context });
	}
}

function watchlistDocument(id: string, symbols: string[]): WatchlistsDocument {
	return {
		activeWatchlistId: id,
		watchlists: [{ id, name: 'Main', symbols }]
	};
}

describe('WatchlistQueryService.getWatchlist — basic queries', () => {
	it('composes a Watchlist with several symbols and complete market/FX data', async () => {
		const watchlistRepository = new FakeWatchlistRepository(
			new Map([['user-1', watchlistDocument('wl-1', ['AAPL'])]])
		);
		const targetPriceRepository = new FakeTargetPriceRepository(
			new Map([['user-1', { AAPL: 100 }]])
		);
		const marketDataProvider = new FakeMarketDataProvider(
			new Map([
				[
					'AAPL',
					{
						symbol: 'AAPL',
						name: 'Apple Inc.',
						price: 120,
						currency: 'USD',
						annualDividend: 1,
						marketCap: 2_500_000_000
					}
				]
			])
		);
		const exchangeRateProvider = new FakeExchangeRateProvider();
		const service = new WatchlistQueryService(
			watchlistRepository,
			targetPriceRepository,
			marketDataProvider,
			exchangeRateProvider
		);

		const result = await service.getWatchlist('user-1', 'wl-1');

		expect(result.id).toBe('wl-1');
		expect(result.name).toBe('Main');
		expect(result.warnings).toEqual([]);
		expect(result.stocks).toHaveLength(1);
		const [stock] = result.stocks;
		expect(stock.symbol).toBe('AAPL');
		expect(stock.name).toBe('Apple Inc.');
		expect(stock.price).toBe(120);
		expect(stock.currency).toBe('USD');
		expect(stock.targetPrice).toBe(100);
		expect(stock.distanceToTarget).toBeCloseTo(0.2);
		expect(stock.dividendYield).toBeCloseTo(1 / 120);
		expect(stock.marketCapBillionsUsd).toBe(2.5);
	});

	it('preserves Watchlist symbol order even when the provider returns a different order', async () => {
		const symbols = ['SAP.DE', 'AAPL', 'GAW.L'];
		const watchlistRepository = new FakeWatchlistRepository(
			new Map([['user-1', watchlistDocument('wl-1', symbols)]])
		);
		const targetPriceRepository = new FakeTargetPriceRepository();
		// Seeded in a different order than requested (AAPL, GAW.L, SAP.DE).
		const marketDataProvider = new FakeMarketDataProvider(
			new Map([
				['AAPL', { symbol: 'AAPL' }],
				['GAW.L', { symbol: 'GAW.L' }],
				['SAP.DE', { symbol: 'SAP.DE' }]
			])
		);
		const exchangeRateProvider = new FakeExchangeRateProvider();
		const service = new WatchlistQueryService(
			watchlistRepository,
			targetPriceRepository,
			marketDataProvider,
			exchangeRateProvider
		);

		const result = await service.getWatchlist('user-1', 'wl-1');

		expect(result.stocks.map((s) => s.symbol)).toEqual(symbols);
	});

	it('returns an empty stock list for an empty Watchlist without calling providers', async () => {
		const watchlistRepository = new FakeWatchlistRepository(
			new Map([['user-1', watchlistDocument('wl-1', [])]])
		);
		const targetPriceRepository = new FakeTargetPriceRepository();
		const marketDataProvider = new FakeMarketDataProvider();
		const exchangeRateProvider = new FakeExchangeRateProvider();
		const service = new WatchlistQueryService(
			watchlistRepository,
			targetPriceRepository,
			marketDataProvider,
			exchangeRateProvider
		);

		const result = await service.getWatchlist('user-1', 'wl-1');

		expect(result).toEqual({ id: 'wl-1', name: 'Main', stocks: [], warnings: [] });
		expect(marketDataProvider.getQuotesCalls).toHaveLength(0);
		expect(exchangeRateProvider.getRatesToUsdCalls).toHaveLength(0);
	});

	it('fails explicitly when the requested Watchlist does not exist', async () => {
		const watchlistRepository = new FakeWatchlistRepository();
		const service = new WatchlistQueryService(
			watchlistRepository,
			new FakeTargetPriceRepository(),
			new FakeMarketDataProvider(),
			new FakeExchangeRateProvider()
		);

		await expect(service.getWatchlist('user-1', 'missing-id')).rejects.toThrow(
			WatchlistNotFoundError
		);
	});
});

describe('WatchlistQueryService.getWatchlist — Target Price composition', () => {
	it('includes an existing Target Price and reflects it in distanceToTarget', async () => {
		const watchlistRepository = new FakeWatchlistRepository(
			new Map([['user-1', watchlistDocument('wl-1', ['AAPL'])]])
		);
		const targetPriceRepository = new FakeTargetPriceRepository(
			new Map([['user-1', { AAPL: 100 }]])
		);
		const marketDataProvider = new FakeMarketDataProvider(
			new Map([['AAPL', { symbol: 'AAPL', price: 80 }]])
		);
		const service = new WatchlistQueryService(
			watchlistRepository,
			targetPriceRepository,
			marketDataProvider,
			new FakeExchangeRateProvider()
		);

		const result = await service.getWatchlist('user-1', 'wl-1');

		expect(result.stocks[0].targetPrice).toBe(100);
		expect(result.stocks[0].distanceToTarget).toBeCloseTo(-0.2);
	});

	it('leaves targetPrice and distanceToTarget undefined when no Target Price is stored (TASK-031)', async () => {
		const watchlistRepository = new FakeWatchlistRepository(
			new Map([['user-1', watchlistDocument('wl-1', ['AAPL'])]])
		);
		const marketDataProvider = new FakeMarketDataProvider(
			new Map([['AAPL', { symbol: 'AAPL', price: 80 }]])
		);
		const service = new WatchlistQueryService(
			watchlistRepository,
			new FakeTargetPriceRepository(),
			marketDataProvider,
			new FakeExchangeRateProvider()
		);

		const result = await service.getWatchlist('user-1', 'wl-1');

		expect(result.stocks[0].targetPrice).toBeUndefined();
		expect(result.stocks[0].distanceToTarget).toBeUndefined();
	});

	it("uses only the requested user's Target Prices", async () => {
		const watchlistDoc = watchlistDocument('wl-1', ['AAPL']);
		const watchlistRepository = new FakeWatchlistRepository(
			new Map([
				['user-1', watchlistDoc],
				['user-2', watchlistDoc]
			])
		);
		const targetPriceRepository = new FakeTargetPriceRepository(
			new Map([
				['user-1', { AAPL: 100 }],
				['user-2', { AAPL: 999 }]
			])
		);
		const marketDataProvider = new FakeMarketDataProvider(
			new Map([['AAPL', { symbol: 'AAPL', price: 80 }]])
		);
		const service = new WatchlistQueryService(
			watchlistRepository,
			targetPriceRepository,
			marketDataProvider,
			new FakeExchangeRateProvider()
		);

		const user1Result = await service.getWatchlist('user-1', 'wl-1');
		const user2Result = await service.getWatchlist('user-2', 'wl-1');

		expect(user1Result.stocks[0].targetPrice).toBe(100);
		expect(user2Result.stocks[0].targetPrice).toBe(999);
	});
});

describe('WatchlistQueryService.getWatchlist — market-data partial success', () => {
	it('keeps all symbols, in order, when one has no market data, without fabricating a distance (TASK-031 primary regression case)', async () => {
		const watchlistRepository = new FakeWatchlistRepository(
			new Map([['user-1', watchlistDocument('wl-1', ['AAPL', 'UNKNOWN', 'SAP.DE'])]])
		);
		const targetPriceRepository = new FakeTargetPriceRepository(
			new Map([['user-1', { UNKNOWN: 42 }]])
		);
		const marketDataProvider = new FakeMarketDataProvider(
			new Map([
				['AAPL', { symbol: 'AAPL', price: 100, currency: 'USD' }],
				['SAP.DE', { symbol: 'SAP.DE', price: 200, currency: 'EUR' }]
			])
		);
		const service = new WatchlistQueryService(
			watchlistRepository,
			targetPriceRepository,
			marketDataProvider,
			new FakeExchangeRateProvider({ EUR: 1.1 })
		);

		const result = await service.getWatchlist('user-1', 'wl-1');

		expect(result.stocks.map((s) => s.symbol)).toEqual(['AAPL', 'UNKNOWN', 'SAP.DE']);
		const unknown = result.stocks[1];
		expect(unknown.symbol).toBe('UNKNOWN');
		expect(unknown.targetPrice).toBe(42);
		expect(unknown.price).toBeUndefined();
		expect(unknown.currency).toBeUndefined();
		expect(unknown.name).toBeUndefined();
		expect(unknown.marketCapBillionsUsd).toBeUndefined();
		expect(unknown.dividendYield).toBeUndefined();
		expect(unknown.distanceToTarget).toBeUndefined();
		expect(result.stocks[0].price).toBe(100);
		expect(result.stocks[2].price).toBe(200);
	});

	it('propagates a global market-data provider failure rather than treating symbols as individually missing', async () => {
		const watchlistRepository = new FakeWatchlistRepository(
			new Map([['user-1', watchlistDocument('wl-1', ['AAPL', 'SAP.DE'])]])
		);
		const marketDataProvider = new FakeMarketDataProvider(
			undefined,
			new MarketDataProviderError('provider outage')
		);
		const service = new WatchlistQueryService(
			watchlistRepository,
			new FakeTargetPriceRepository(),
			marketDataProvider,
			new FakeExchangeRateProvider()
		);

		await expect(service.getWatchlist('user-1', 'wl-1')).rejects.toThrow(MarketDataProviderError);
	});
});

describe('WatchlistQueryService.getWatchlist — partial retrieval failure (TASK-074)', () => {
	function partialProvider(result: MarketDataBatchResult): MarketDataProvider {
		return {
			getQuote: async () => undefined,
			getQuotes: async () => result,
			resolveSymbol: async () => undefined
		};
	}

	it('keeps every row, marks unretrieved rows unavailable and warns, without fabricating values', async () => {
		const watchlistRepository = new FakeWatchlistRepository(
			new Map([['user-1', watchlistDocument('wl-1', ['AAPL', 'LOST', 'SAP.DE', 'GONE'])]])
		);
		const targetPriceRepository = new FakeTargetPriceRepository(
			new Map([['user-1', { AAPL: 80, LOST: 42 }]])
		);
		const exchangeRates = new FakeExchangeRateProvider({ EUR: 1.1 });
		const logger = new FakeDiagnosticLogger();
		const service = new WatchlistQueryService(
			watchlistRepository,
			targetPriceRepository,
			partialProvider({
				found: [
					{ symbol: 'AAPL', price: 100, currency: 'USD', marketCap: 2e12 },
					{ symbol: 'SAP.DE', price: 200, currency: 'EUR', marketCap: 2e11 }
				],
				missing: ['LOST', 'GONE'],
				failed: ['LOST']
			}),
			exchangeRates,
			logger
		);

		const result = await service.getWatchlist('user-1', 'wl-1');

		expect(result.warnings).toEqual(['market-data-incomplete']);
		expect(result.stocks.map((stock) => stock.symbol)).toEqual(['AAPL', 'LOST', 'SAP.DE', 'GONE']);
		expect(result.stocks[0]).toMatchObject({ price: 100, targetPrice: 80, distanceToTarget: 0.25 });
		expect(result.stocks[1]).toEqual({
			symbol: 'LOST',
			name: undefined,
			price: undefined,
			currency: undefined,
			targetPrice: 42,
			distanceToTarget: undefined,
			dividendYield: undefined,
			marketCapBillionsUsd: undefined
		});
		expect(result.stocks[2].marketCapBillionsUsd).toBeCloseTo(220);
		expect(exchangeRates.getRatesToUsdCalls).toEqual([['USD', 'EUR']]);
		expect(logger.warnCalls).toEqual([
			{
				event: 'market_data_incomplete',
				context: { symbol: 'LOST', reason: 'provider_request_failed' }
			},
			{
				event: 'market_data_incomplete',
				context: { symbol: 'GONE', reason: 'provider_quote_missing' }
			}
		]);
	});

	it('raises no warning when the provider merely omits a symbol', async () => {
		const service = new WatchlistQueryService(
			new FakeWatchlistRepository(
				new Map([['user-1', watchlistDocument('wl-1', ['AAPL', 'GONE'])]])
			),
			new FakeTargetPriceRepository(),
			partialProvider({
				found: [{ symbol: 'AAPL', price: 100, currency: 'USD' }],
				missing: ['GONE'],
				failed: []
			}),
			new FakeExchangeRateProvider()
		);

		expect((await service.getWatchlist('user-1', 'wl-1')).warnings).toEqual([]);
	});

	it('reports both warnings when FX also fails, market data first', async () => {
		const service = new WatchlistQueryService(
			new FakeWatchlistRepository(
				new Map([['user-1', watchlistDocument('wl-1', ['SAP.DE', 'LOST'])]])
			),
			new FakeTargetPriceRepository(),
			partialProvider({
				found: [{ symbol: 'SAP.DE', price: 200, currency: 'EUR', marketCap: 2e11 }],
				missing: ['LOST'],
				failed: ['LOST']
			}),
			new FakeExchangeRateProvider({}, new ExchangeRateProviderError('fx outage'))
		);

		expect((await service.getWatchlist('user-1', 'wl-1')).warnings).toEqual([
			'market-data-incomplete',
			'fx-provider-unavailable'
		]);
	});
});

describe('WatchlistQueryService.getWatchlist — nullable distance composition (TASK-031)', () => {
	it('composes distanceToTarget = undefined for missing price + valid Target Price, matching the production observation', async () => {
		const watchlistRepository = new FakeWatchlistRepository(
			new Map([['user-1', watchlistDocument('wl-1', ['XYZ'])]])
		);
		const targetPriceRepository = new FakeTargetPriceRepository(new Map([['user-1', { XYZ: 1 }]]));
		const marketDataProvider = new FakeMarketDataProvider();
		const service = new WatchlistQueryService(
			watchlistRepository,
			targetPriceRepository,
			marketDataProvider,
			new FakeExchangeRateProvider()
		);

		const result = await service.getWatchlist('user-1', 'wl-1');

		expect(result.stocks).toHaveLength(1);
		expect(result.stocks[0].price).toBeUndefined();
		expect(result.stocks[0].targetPrice).toBe(1);
		expect(result.stocks[0].distanceToTarget).toBeUndefined();
	});

	it('composes distanceToTarget = undefined for a valid price with no Target Price', async () => {
		const watchlistRepository = new FakeWatchlistRepository(
			new Map([['user-1', watchlistDocument('wl-1', ['AAPL'])]])
		);
		const marketDataProvider = new FakeMarketDataProvider(
			new Map([['AAPL', { symbol: 'AAPL', price: 100 }]])
		);
		const service = new WatchlistQueryService(
			watchlistRepository,
			new FakeTargetPriceRepository(),
			marketDataProvider,
			new FakeExchangeRateProvider()
		);

		const result = await service.getWatchlist('user-1', 'wl-1');

		expect(result.stocks[0].price).toBe(100);
		expect(result.stocks[0].targetPrice).toBeUndefined();
		expect(result.stocks[0].distanceToTarget).toBeUndefined();
	});

	it('composes a real distanceToTarget = 0 when price exactly equals Target Price', async () => {
		const watchlistRepository = new FakeWatchlistRepository(
			new Map([['user-1', watchlistDocument('wl-1', ['AAPL'])]])
		);
		const targetPriceRepository = new FakeTargetPriceRepository(
			new Map([['user-1', { AAPL: 100 }]])
		);
		const marketDataProvider = new FakeMarketDataProvider(
			new Map([['AAPL', { symbol: 'AAPL', price: 100 }]])
		);
		const service = new WatchlistQueryService(
			watchlistRepository,
			targetPriceRepository,
			marketDataProvider,
			new FakeExchangeRateProvider()
		);

		const result = await service.getWatchlist('user-1', 'wl-1');

		expect(result.stocks[0].distanceToTarget).toBe(0);
	});

	it('keeps a stock with unavailable distance visible in the composed Watchlist (partial market data)', async () => {
		const watchlistRepository = new FakeWatchlistRepository(
			new Map([['user-1', watchlistDocument('wl-1', ['XYZ'])]])
		);
		const targetPriceRepository = new FakeTargetPriceRepository(new Map([['user-1', { XYZ: 1 }]]));
		const service = new WatchlistQueryService(
			watchlistRepository,
			targetPriceRepository,
			new FakeMarketDataProvider(),
			new FakeExchangeRateProvider()
		);

		const result = await service.getWatchlist('user-1', 'wl-1');

		expect(result.stocks.map((s) => s.symbol)).toEqual(['XYZ']);
	});
});

describe('WatchlistQueryService.getWatchlist — dividend yield composition', () => {
	it('composes the standard dividend yield from raw market data', async () => {
		const watchlistRepository = new FakeWatchlistRepository(
			new Map([['user-1', watchlistDocument('wl-1', ['AAPL'])]])
		);
		const marketDataProvider = new FakeMarketDataProvider(
			new Map([['AAPL', { symbol: 'AAPL', price: 100, currency: 'USD', annualDividend: 5 }]])
		);
		const service = new WatchlistQueryService(
			watchlistRepository,
			new FakeTargetPriceRepository(),
			marketDataProvider,
			new FakeExchangeRateProvider()
		);

		const result = await service.getWatchlist('user-1', 'wl-1');

		expect(result.stocks[0].dividendYield).toBeCloseTo(0.05);
	});

	it('applies the existing GBp dividend unit normalization', async () => {
		const watchlistRepository = new FakeWatchlistRepository(
			new Map([['user-1', watchlistDocument('wl-1', ['SHEL.L'])]])
		);
		const marketDataProvider = new FakeMarketDataProvider(
			new Map([
				['SHEL.L', { symbol: 'SHEL.L', price: 18_000, currency: 'GBp', annualDividend: 4.85 }]
			])
		);
		const service = new WatchlistQueryService(
			watchlistRepository,
			new FakeTargetPriceRepository(),
			marketDataProvider,
			new FakeExchangeRateProvider()
		);

		const result = await service.getWatchlist('user-1', 'wl-1');

		expect(result.stocks[0].dividendYield).toBeCloseTo(0.026944, 5);
	});
});

describe('WatchlistQueryService.getWatchlist — dividend yield availability (TASK-060)', () => {
	it('keeps a stock with an unavailable yield, preserving a confirmed zero and every other field', async () => {
		const watchlistRepository = new FakeWatchlistRepository(
			new Map([['user-1', watchlistDocument('wl-1', ['NODIV', 'ZERO', 'NOPRICE', 'PAYER'])]])
		);
		const marketDataProvider = new FakeMarketDataProvider(
			new Map([
				['NODIV', { symbol: 'NODIV', name: 'No Data', price: 100, currency: 'USD' }],
				['ZERO', { symbol: 'ZERO', price: 100, currency: 'USD', annualDividend: 0 }],
				['NOPRICE', { symbol: 'NOPRICE', currency: 'USD', annualDividend: 2 }],
				['PAYER', { symbol: 'PAYER', price: 100, currency: 'USD', annualDividend: 2 }]
			])
		);
		const service = new WatchlistQueryService(
			watchlistRepository,
			new FakeTargetPriceRepository(),
			marketDataProvider,
			new FakeExchangeRateProvider()
		);

		const result = await service.getWatchlist('user-1', 'wl-1');

		expect(result.stocks.map((s) => s.symbol)).toEqual(['NODIV', 'ZERO', 'NOPRICE', 'PAYER']);
		expect(result.stocks[0].dividendYield).toBeUndefined();
		expect(result.stocks[0].name).toBe('No Data');
		expect(result.stocks[0].price).toBe(100);
		expect(result.stocks[1].dividendYield).toBe(0);
		expect(result.stocks[2].dividendYield).toBeUndefined();
		expect(result.stocks[3].dividendYield).toBeCloseTo(0.02);
		expect(result.warnings).toEqual([]);
	});
});

describe('WatchlistQueryService.getWatchlist — market cap / FX composition', () => {
	it('converts a USD market cap without requiring external FX data', async () => {
		const watchlistRepository = new FakeWatchlistRepository(
			new Map([['user-1', watchlistDocument('wl-1', ['AAPL'])]])
		);
		const marketDataProvider = new FakeMarketDataProvider(
			new Map([['AAPL', { symbol: 'AAPL', currency: 'USD', marketCap: 2_500_000_000 }]])
		);
		const service = new WatchlistQueryService(
			watchlistRepository,
			new FakeTargetPriceRepository(),
			marketDataProvider,
			new FakeExchangeRateProvider()
		);

		const result = await service.getWatchlist('user-1', 'wl-1');

		expect(result.stocks[0].marketCapBillionsUsd).toBe(2.5);
	});

	it('converts a non-USD market cap using a deterministic exchange rate', async () => {
		const watchlistRepository = new FakeWatchlistRepository(
			new Map([['user-1', watchlistDocument('wl-1', ['SAP.DE'])]])
		);
		const marketDataProvider = new FakeMarketDataProvider(
			new Map([['SAP.DE', { symbol: 'SAP.DE', currency: 'EUR', marketCap: 10_000_000_000 }]])
		);
		const service = new WatchlistQueryService(
			watchlistRepository,
			new FakeTargetPriceRepository(),
			marketDataProvider,
			new FakeExchangeRateProvider({ EUR: 1.2 })
		);

		const result = await service.getWatchlist('user-1', 'wl-1');

		expect(result.stocks[0].marketCapBillionsUsd).toBe(12);
	});

	it('maps GBp to GBP for market-cap FX without scaling the raw value', async () => {
		const watchlistRepository = new FakeWatchlistRepository(
			new Map([['user-1', watchlistDocument('wl-1', ['SHEL.L'])]])
		);
		const marketDataProvider = new FakeMarketDataProvider(
			new Map([['SHEL.L', { symbol: 'SHEL.L', currency: 'GBp', marketCap: 187_662_401_536 }]])
		);
		const exchangeRateProvider = new FakeExchangeRateProvider({ GBP: 1 / 0.74167 });
		const service = new WatchlistQueryService(
			watchlistRepository,
			new FakeTargetPriceRepository(),
			marketDataProvider,
			exchangeRateProvider
		);

		const result = await service.getWatchlist('user-1', 'wl-1');

		expect(exchangeRateProvider.getRatesToUsdCalls[0]).toEqual(['GBP']);
		expect(result.stocks[0].marketCapBillionsUsd).toBeCloseTo(187.662401536 / 0.74167, 5);
	});

	it('leaves only the affected stock unavailable when its market cap is missing', async () => {
		const watchlistRepository = new FakeWatchlistRepository(
			new Map([['user-1', watchlistDocument('wl-1', ['AAPL', 'RELIANCE.NS'])]])
		);
		const marketDataProvider = new FakeMarketDataProvider(
			new Map([
				['AAPL', { symbol: 'AAPL', currency: 'USD', marketCap: 1_000_000_000 }],
				['RELIANCE.NS', { symbol: 'RELIANCE.NS', currency: 'INR' }]
			])
		);
		const service = new WatchlistQueryService(
			watchlistRepository,
			new FakeTargetPriceRepository(),
			marketDataProvider,
			new FakeExchangeRateProvider({ INR: 1 / 90 })
		);

		const result = await service.getWatchlist('user-1', 'wl-1');

		expect(result.stocks[0].marketCapBillionsUsd).toBe(1);
		expect(result.stocks[1].marketCapBillionsUsd).toBeUndefined();
	});

	it('leaves only the affected stocks unavailable when the FX provider omits one requested currency', async () => {
		const watchlistRepository = new FakeWatchlistRepository(
			new Map([['user-1', watchlistDocument('wl-1', ['AAPL', 'SWISS'])]])
		);
		const marketDataProvider = new FakeMarketDataProvider(
			new Map([
				['AAPL', { symbol: 'AAPL', currency: 'USD', marketCap: 1_000_000_000 }],
				['SWISS', { symbol: 'SWISS', currency: 'CHF', marketCap: 500_000_000 }]
			])
		);
		// CHF deliberately not included -> FakeExchangeRateProvider reports it missing.
		const service = new WatchlistQueryService(
			watchlistRepository,
			new FakeTargetPriceRepository(),
			marketDataProvider,
			new FakeExchangeRateProvider({})
		);

		const result = await service.getWatchlist('user-1', 'wl-1');

		expect(result.stocks[0].marketCapBillionsUsd).toBe(1);
		expect(result.stocks[1].marketCapBillionsUsd).toBeUndefined();
		expect(result.warnings).toEqual([]);
	});
});

describe('WatchlistQueryService.getWatchlist — global FX provider failure', () => {
	it('still converts USD market caps, leaves non-USD unavailable, keeps other fields, and warns', async () => {
		const watchlistRepository = new FakeWatchlistRepository(
			new Map([['user-1', watchlistDocument('wl-1', ['AAPL', 'SAP.DE'])]])
		);
		const targetPriceRepository = new FakeTargetPriceRepository(
			new Map([['user-1', { AAPL: 100, 'SAP.DE': 150 }]])
		);
		const marketDataProvider = new FakeMarketDataProvider(
			new Map([
				[
					'AAPL',
					{
						symbol: 'AAPL',
						name: 'Apple Inc.',
						price: 120,
						currency: 'USD',
						annualDividend: 1,
						marketCap: 1_000_000_000
					}
				],
				[
					'SAP.DE',
					{
						symbol: 'SAP.DE',
						name: 'SAP SE',
						price: 180,
						currency: 'EUR',
						annualDividend: 2,
						marketCap: 2_000_000_000
					}
				]
			])
		);
		const exchangeRateProvider = new FakeExchangeRateProvider(
			{},
			new ExchangeRateProviderError('Frankfurter unavailable')
		);
		const service = new WatchlistQueryService(
			watchlistRepository,
			targetPriceRepository,
			marketDataProvider,
			exchangeRateProvider
		);

		const result = await service.getWatchlist('user-1', 'wl-1');

		expect(result.warnings).toEqual(['fx-provider-unavailable']);

		const aapl = result.stocks[0];
		expect(aapl.marketCapBillionsUsd).toBe(1);
		expect(aapl.name).toBe('Apple Inc.');
		expect(aapl.price).toBe(120);
		expect(aapl.currency).toBe('USD');
		expect(aapl.dividendYield).toBeCloseTo(1 / 120);
		expect(aapl.targetPrice).toBe(100);
		expect(aapl.distanceToTarget).toBeCloseTo(0.2);

		const sapDe = result.stocks[1];
		expect(sapDe.marketCapBillionsUsd).toBeUndefined();
		expect(sapDe.name).toBe('SAP SE');
		expect(sapDe.price).toBe(180);
		expect(sapDe.currency).toBe('EUR');
		expect(sapDe.dividendYield).toBeCloseTo(2 / 180);
		expect(sapDe.targetPrice).toBe(150);
	});
});

describe('WatchlistQueryService.getWatchlist — read-only behavior', () => {
	it('never calls WatchlistRepository.save or TargetPriceRepository.save', async () => {
		const watchlistRepository = new FakeWatchlistRepository(
			new Map([['user-1', watchlistDocument('wl-1', ['AAPL'])]])
		);
		const targetPriceRepository = new FakeTargetPriceRepository(
			new Map([['user-1', { AAPL: 100 }]])
		);
		const marketDataProvider = new FakeMarketDataProvider(
			new Map([['AAPL', { symbol: 'AAPL', price: 120, currency: 'USD', marketCap: 1_000_000_000 }]])
		);
		const service = new WatchlistQueryService(
			watchlistRepository,
			targetPriceRepository,
			marketDataProvider,
			new FakeExchangeRateProvider()
		);

		await service.getWatchlist('user-1', 'wl-1');

		expect(watchlistRepository.saveCalls).toHaveLength(0);
		expect(targetPriceRepository.saveCalls).toHaveLength(0);
	});
});

describe('WatchlistQueryService.getWatchlist — user isolation', () => {
	it('composes the same watchlistId/symbol independently per user', async () => {
		const watchlistRepository = new FakeWatchlistRepository(
			new Map([
				['user-1', watchlistDocument('wl-1', ['AAPL'])],
				['user-2', watchlistDocument('wl-1', ['AAPL'])]
			])
		);
		const targetPriceRepository = new FakeTargetPriceRepository(
			new Map([
				['user-1', { AAPL: 100 }],
				['user-2', { AAPL: 999 }]
			])
		);
		const marketDataProvider = new FakeMarketDataProvider(
			new Map([['AAPL', { symbol: 'AAPL', price: 120 }]])
		);
		const service = new WatchlistQueryService(
			watchlistRepository,
			targetPriceRepository,
			marketDataProvider,
			new FakeExchangeRateProvider()
		);

		const user1Result = await service.getWatchlist('user-1', 'wl-1');
		const user2Result = await service.getWatchlist('user-2', 'wl-1');

		expect(user1Result.stocks[0].targetPrice).toBe(100);
		expect(user2Result.stocks[0].targetPrice).toBe(999);
	});
});

describe('WatchlistQueryService.getWatchlist — diagnostics (TASK-040)', () => {
	it('does not emit any diagnostic for a complete quote with a convertible market cap', async () => {
		const watchlistRepository = new FakeWatchlistRepository(
			new Map([['user-1', watchlistDocument('wl-1', ['AAPL'])]])
		);
		const marketDataProvider = new FakeMarketDataProvider(
			new Map([
				[
					'AAPL',
					{
						symbol: 'AAPL',
						name: 'Apple Inc.',
						price: 120,
						currency: 'USD',
						annualDividend: 1,
						marketCap: 2_500_000_000
					}
				]
			])
		);
		const logger = new FakeDiagnosticLogger();
		const service = new WatchlistQueryService(
			watchlistRepository,
			new FakeTargetPriceRepository(),
			marketDataProvider,
			new FakeExchangeRateProvider(),
			logger
		);

		await service.getWatchlist('user-1', 'wl-1');

		expect(logger.warnCalls).toEqual([]);
		expect(logger.errorCalls).toEqual([]);
	});

	it('emits market_data_incomplete with reason provider_quote_missing when the provider has no quote at all', async () => {
		const watchlistRepository = new FakeWatchlistRepository(
			new Map([['user-1', watchlistDocument('wl-1', ['UNKNOWN'])]])
		);
		const logger = new FakeDiagnosticLogger();
		const service = new WatchlistQueryService(
			watchlistRepository,
			new FakeTargetPriceRepository(),
			new FakeMarketDataProvider(),
			new FakeExchangeRateProvider(),
			logger
		);

		await service.getWatchlist('user-1', 'wl-1');

		expect(logger.warnCalls).toEqual([
			{
				event: 'market_data_incomplete',
				context: { symbol: 'UNKNOWN', reason: 'provider_quote_missing' }
			}
		]);
	});

	it('emits market_data_incomplete with missingFields when the quote exists but marketCap is missing', async () => {
		const watchlistRepository = new FakeWatchlistRepository(
			new Map([['user-1', watchlistDocument('wl-1', ['AZO'])]])
		);
		const marketDataProvider = new FakeMarketDataProvider(
			new Map([['AZO', { symbol: 'AZO', price: 3000, currency: 'USD' }]])
		);
		const logger = new FakeDiagnosticLogger();
		const service = new WatchlistQueryService(
			watchlistRepository,
			new FakeTargetPriceRepository(),
			marketDataProvider,
			new FakeExchangeRateProvider(),
			logger
		);

		await service.getWatchlist('user-1', 'wl-1');

		expect(logger.warnCalls).toEqual([
			{
				event: 'market_data_incomplete',
				context: { symbol: 'AZO', missingFields: ['marketCap'], reason: 'provider_field_missing' }
			}
		]);
	});

	it('emits market_data_incomplete with missingFields when the quote exists but price is missing', async () => {
		const watchlistRepository = new FakeWatchlistRepository(
			new Map([['user-1', watchlistDocument('wl-1', ['XYZ'])]])
		);
		const marketDataProvider = new FakeMarketDataProvider(
			new Map([['XYZ', { symbol: 'XYZ', currency: 'USD', marketCap: 1_000_000_000 }]])
		);
		const logger = new FakeDiagnosticLogger();
		const service = new WatchlistQueryService(
			watchlistRepository,
			new FakeTargetPriceRepository(),
			marketDataProvider,
			new FakeExchangeRateProvider(),
			logger
		);

		await service.getWatchlist('user-1', 'wl-1');

		expect(logger.warnCalls).toEqual([
			{
				event: 'market_data_incomplete',
				context: { symbol: 'XYZ', missingFields: ['price'], reason: 'provider_field_missing' }
			}
		]);
	});

	it('emits market_cap_conversion_unavailable with reason fx_rate_missing when the FX rate for a present market cap is unavailable', async () => {
		const watchlistRepository = new FakeWatchlistRepository(
			new Map([['user-1', watchlistDocument('wl-1', ['2330.TW'])]])
		);
		const marketDataProvider = new FakeMarketDataProvider(
			new Map([
				['2330.TW', { symbol: '2330.TW', price: 500, currency: 'TWD', marketCap: 1_000_000_000 }]
			])
		);
		const logger = new FakeDiagnosticLogger();
		// TWD deliberately not supplied -> FakeExchangeRateProvider reports it missing.
		const service = new WatchlistQueryService(
			watchlistRepository,
			new FakeTargetPriceRepository(),
			marketDataProvider,
			new FakeExchangeRateProvider({}),
			logger
		);

		await service.getWatchlist('user-1', 'wl-1');

		expect(logger.warnCalls).toEqual([
			{
				event: 'market_cap_conversion_unavailable',
				context: {
					symbol: '2330.TW',
					fromCurrency: 'TWD',
					toCurrency: 'USD',
					reason: 'fx_rate_missing'
				}
			}
		]);
	});

	it('does not emit an FX diagnostic for a USD market cap that needs no conversion', async () => {
		const watchlistRepository = new FakeWatchlistRepository(
			new Map([['user-1', watchlistDocument('wl-1', ['AAPL'])]])
		);
		const marketDataProvider = new FakeMarketDataProvider(
			new Map([['AAPL', { symbol: 'AAPL', price: 120, currency: 'USD', marketCap: 2_500_000_000 }]])
		);
		const logger = new FakeDiagnosticLogger();
		const service = new WatchlistQueryService(
			watchlistRepository,
			new FakeTargetPriceRepository(),
			marketDataProvider,
			new FakeExchangeRateProvider(),
			logger
		);

		await service.getWatchlist('user-1', 'wl-1');

		expect(logger.warnCalls).toEqual([]);
		expect(logger.errorCalls).toEqual([]);
	});

	it('emits market_data_composition_anomaly when marketCap/currency/rate are all present but the conversion overflows to a non-finite result', async () => {
		const watchlistRepository = new FakeWatchlistRepository(
			new Map([['user-1', watchlistDocument('wl-1', ['HUGE'])]])
		);
		const marketDataProvider = new FakeMarketDataProvider(
			new Map([['HUGE', { symbol: 'HUGE', currency: 'EUR', marketCap: Number.MAX_VALUE }]])
		);
		const logger = new FakeDiagnosticLogger();
		// A valid, finite, positive rate that still overflows marketCap * rate to Infinity.
		const service = new WatchlistQueryService(
			watchlistRepository,
			new FakeTargetPriceRepository(),
			marketDataProvider,
			new FakeExchangeRateProvider({ EUR: 10 }),
			logger
		);

		const result = await service.getWatchlist('user-1', 'wl-1');

		expect(result.stocks[0].marketCapBillionsUsd).toBeUndefined();
		expect(logger.errorCalls).toEqual([
			{
				event: 'market_data_composition_anomaly',
				context: { symbol: 'HUGE', reason: 'invalid_numeric_result' }
			}
		]);
	});

	it('emits no diagnostics for the default no-op logger (backward-compatible construction)', async () => {
		const watchlistRepository = new FakeWatchlistRepository(
			new Map([['user-1', watchlistDocument('wl-1', ['UNKNOWN'])]])
		);
		const service = new WatchlistQueryService(
			watchlistRepository,
			new FakeTargetPriceRepository(),
			new FakeMarketDataProvider(),
			new FakeExchangeRateProvider()
		);

		await expect(service.getWatchlist('user-1', 'wl-1')).resolves.toBeDefined();
	});
});
