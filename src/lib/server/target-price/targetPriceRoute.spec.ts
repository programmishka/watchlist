import { describe, expect, it } from 'vitest';
import { MarketDataProviderError } from '../market-data/MarketDataProvider';
import type { MarketDataProvider, StockMarketData } from '../market-data/MarketDataProvider';
import type { TargetPriceRepository, TargetPrices } from '../persistence/TargetPriceRepository';
import { clearTargetPrice, setTargetPrice } from '../api/targetPriceHandlers';
import type {
	TargetPriceClearResponse,
	TargetPriceMutationResponse
} from '../api/targetPriceHandlers';
import { MAX_TARGET_PRICES_PER_USER, TargetPriceService } from './TargetPriceService';
import { InvalidSymbolError, TargetPriceLimitReachedError } from './TargetPriceServiceErrors';

class FakeTargetPriceRepository implements TargetPriceRepository {
	constructor(private readonly documents = new Map<string, TargetPrices>()) {}

	async get(userId: string): Promise<TargetPrices> {
		return this.documents.get(userId) ?? {};
	}

	async save(userId: string, targetPrices: TargetPrices): Promise<void> {
		this.documents.set(userId, targetPrices);
	}
}

function marketDataProvider(
	quote?: StockMarketData,
	error?: Error
): MarketDataProvider & {
	getQuoteCalls: string[];
} {
	const getQuoteCalls: string[] = [];
	return {
		getQuoteCalls,
		async getQuote(symbol: string): Promise<StockMarketData | undefined> {
			getQuoteCalls.push(symbol);
			if (error) {
				throw error;
			}
			return quote;
		},
		async getQuotes() {
			throw new Error('getQuotes should not be called by the Target Price route');
		},
		async resolveSymbol() {
			throw new Error('resolveSymbol should not be called by the Target Price route');
		}
	};
}

describe('setTargetPrice route handler', () => {
	it('persists the Target Price and returns the refreshed distance when market data is available', async () => {
		const targetPriceService = new TargetPriceService(new FakeTargetPriceRepository());
		const provider = marketDataProvider({ symbol: 'AAPL', price: 80 });

		const response = await setTargetPrice('user-1', 'AAPL', 100, targetPriceService, provider);
		const body = (await response.json()) as TargetPriceMutationResponse;

		expect(body.symbol).toBe('AAPL');
		expect(body.targetPrice).toBe(100);
		expect(body.distanceToTarget).toBeCloseTo(-0.2);
		expect(body.warnings).toEqual([]);
	});

	it('preserves a decimal target price', async () => {
		const targetPriceService = new TargetPriceService(new FakeTargetPriceRepository());
		const provider = marketDataProvider({ symbol: 'AAPL', price: 100 });

		const body = (await (
			await setTargetPrice('user-1', 'AAPL', 205.5, targetPriceService, provider)
		).json()) as TargetPriceMutationResponse;

		expect(body.targetPrice).toBe(205.5);
	});

	it('keeps the persisted Target Price when the market-data provider fails after save', async () => {
		const repository = new FakeTargetPriceRepository();
		const targetPriceService = new TargetPriceService(repository);
		const provider = marketDataProvider(undefined, new MarketDataProviderError('outage'));

		const response = await setTargetPrice('user-1', 'AAPL', 100, targetPriceService, provider);
		const body = (await response.json()) as TargetPriceMutationResponse;

		expect(await repository.get('user-1')).toEqual({ AAPL: 100 });
		expect(response.status).toBe(200);
		expect(body.symbol).toBe('AAPL');
		expect(body.targetPrice).toBe(100);
		expect(body.distanceToTarget).toBeUndefined();
		expect(body.warnings).toEqual([
			{
				code: 'MARKET_DATA_UNAVAILABLE',
				message: 'Current market data is temporarily unavailable.'
			}
		]);
	});

	it('keeps the persisted Target Price when Yahoo currently has no data for the symbol', async () => {
		const repository = new FakeTargetPriceRepository();
		const targetPriceService = new TargetPriceService(repository);
		const provider = marketDataProvider(undefined);

		const response = await setTargetPrice('user-1', 'AAPL', 100, targetPriceService, provider);
		const body = (await response.json()) as TargetPriceMutationResponse;

		expect(await repository.get('user-1')).toEqual({ AAPL: 100 });
		expect(response.status).toBe(200);
		expect(body.distanceToTarget).toBeUndefined();
		expect(body.warnings).toEqual([
			{
				code: 'MARKET_DATA_UNAVAILABLE',
				message: 'Current market data is temporarily unavailable.'
			}
		]);
	});

	it('propagates a non-provider error from the refresh step rather than swallowing it', async () => {
		const targetPriceService = new TargetPriceService(new FakeTargetPriceRepository());
		const provider = marketDataProvider(undefined, new TypeError('unexpected bug'));

		await expect(
			setTargetPrice('user-1', 'AAPL', 100, targetPriceService, provider)
		).rejects.toThrow(TypeError);
	});

	it('trims the symbol before persistence, lookup, and the response', async () => {
		const repository = new FakeTargetPriceRepository();
		const targetPriceService = new TargetPriceService(repository);
		const provider = marketDataProvider({ symbol: 'GAW.L', price: 150 });

		const body = (await (
			await setTargetPrice('user-1', '  GAW.L  ', 150, targetPriceService, provider)
		).json()) as TargetPriceMutationResponse;

		expect(body.symbol).toBe('GAW.L');
		expect(await repository.get('user-1')).toEqual({ 'GAW.L': 150 });
	});

	it('canonicalizes a lowercase path symbol to uppercase before persistence, lookup, and the response (TASK-038)', async () => {
		const repository = new FakeTargetPriceRepository();
		const targetPriceService = new TargetPriceService(repository);
		const provider = marketDataProvider({ symbol: 'AAPL', price: 100 });

		const body = (await (
			await setTargetPrice('user-1', 'aapl', 150, targetPriceService, provider)
		).json()) as TargetPriceMutationResponse;

		expect(body.symbol).toBe('AAPL');
		expect(await repository.get('user-1')).toEqual({ AAPL: 150 });
		expect(provider.getQuoteCalls).toEqual(['AAPL']);
	});

	it('rejects an invalid path symbol before any provider call (TASK-038)', async () => {
		const targetPriceService = new TargetPriceService(new FakeTargetPriceRepository());
		const provider = marketDataProvider();

		await expect(
			setTargetPrice('user-1', 'AAPL!', 150, targetPriceService, provider)
		).rejects.toThrow(InvalidSymbolError);
		expect(provider.getQuoteCalls).toHaveLength(0);
	});

	it('rejects an over-length path symbol before any provider call (TASK-038)', async () => {
		const targetPriceService = new TargetPriceService(new FakeTargetPriceRepository());
		const provider = marketDataProvider();

		await expect(
			setTargetPrice('user-1', 'A'.repeat(21), 150, targetPriceService, provider)
		).rejects.toThrow(InvalidSymbolError);
		expect(provider.getQuoteCalls).toHaveLength(0);
	});

	it('unifies case-differing path symbols under one Target Price identity (TASK-038)', async () => {
		const repository = new FakeTargetPriceRepository();
		const targetPriceService = new TargetPriceService(repository);
		const provider = marketDataProvider({ symbol: 'AAPL', price: 100 });

		await setTargetPrice('user-1', 'AAPL', 150, targetPriceService, provider);
		await setTargetPrice('user-1', 'aapl', 160, targetPriceService, provider);

		// A second write under a different case updates the SAME key rather
		// than creating a separate "aapl" entry.
		expect(await repository.get('user-1')).toEqual({ AAPL: 160 });
	});
});

describe('setTargetPrice route handler at the retained Target Price limit (TASK-061)', () => {
	function fullDocument(): Map<string, TargetPrices> {
		const targetPrices: TargetPrices = {};
		for (let index = 1; index <= MAX_TARGET_PRICES_PER_USER; index++) {
			targetPrices[`S${index}`] = index;
		}
		targetPrices.AAPL = 90;
		delete targetPrices.S1;
		return new Map([['user-1', targetPrices]]);
	}

	it('rejects a new entry before any provider call and leaves the stored document unchanged', async () => {
		const documents = fullDocument();
		const before = JSON.stringify(documents.get('user-1'));
		const targetPriceService = new TargetPriceService(new FakeTargetPriceRepository(documents));
		const provider = marketDataProvider({ symbol: 'MSFT', price: 400 });

		await expect(
			setTargetPrice('user-1', 'MSFT', 380, targetPriceService, provider)
		).rejects.toThrow(TargetPriceLimitReachedError);

		expect(provider.getQuoteCalls).toEqual([]);
		expect(JSON.stringify(documents.get('user-1'))).toBe(before);
	});

	it('updates an existing entry at the limit and returns the refreshed distance unchanged in shape', async () => {
		const documents = fullDocument();
		const targetPriceService = new TargetPriceService(new FakeTargetPriceRepository(documents));
		const provider = marketDataProvider({ symbol: 'AAPL', price: 80 });

		const response = await setTargetPrice('user-1', 'aapl', 100, targetPriceService, provider);
		const body = (await response.json()) as TargetPriceMutationResponse;

		expect(body).toEqual({
			symbol: 'AAPL',
			targetPrice: 100,
			distanceToTarget: expect.closeTo(-0.2),
			warnings: []
		});
		expect(Object.keys(documents.get('user-1') as TargetPrices)).toHaveLength(
			MAX_TARGET_PRICES_PER_USER
		);
	});
});

describe('clearTargetPrice route handler (TASK-068)', () => {
	it('removes the entry and returns the canonical symbol without targetPrice or distance', async () => {
		const repository = new FakeTargetPriceRepository(
			new Map([['user-1', { AAPL: 100, MSFT: 400 }]])
		);
		const targetPriceService = new TargetPriceService(repository);

		const response = await clearTargetPrice('user-1', ' aapl ', targetPriceService);
		const body = (await response.json()) as TargetPriceClearResponse;

		expect(response.status).toBe(200);
		expect(body).toEqual({ symbol: 'AAPL', warnings: [] });
		expect(Object.hasOwn(body, 'targetPrice')).toBe(false);
		expect(Object.hasOwn(body, 'distanceToTarget')).toBe(false);
		expect(await repository.get('user-1')).toEqual({ MSFT: 400 });
	});

	it('returns the same success for an absent entry (idempotent)', async () => {
		const targetPriceService = new TargetPriceService(new FakeTargetPriceRepository());

		const first = await clearTargetPrice('user-1', 'AAPL', targetPriceService);
		const second = await clearTargetPrice('user-1', 'AAPL', targetPriceService);

		expect(await first.json()).toEqual({ symbol: 'AAPL', warnings: [] });
		expect(await second.json()).toEqual({ symbol: 'AAPL', warnings: [] });
	});

	it('rejects an invalid path symbol', async () => {
		const targetPriceService = new TargetPriceService(new FakeTargetPriceRepository());

		await expect(clearTargetPrice('user-1', 'AAPL!', targetPriceService)).rejects.toThrow(
			InvalidSymbolError
		);
	});

	it('propagates a persistence failure instead of reporting success', async () => {
		const targetPriceService = new TargetPriceService({
			get: async () => ({ AAPL: 100 }),
			save: async () => {
				throw new Error('simulated KV write failure');
			}
		});

		await expect(clearTargetPrice('user-1', 'AAPL', targetPriceService)).rejects.toThrow(
			'simulated KV write failure'
		);
	});
});
