/**
 * TASK-070 (SDI-02): deterministic interleavings of `addStock` with concurrent
 * Valuation mutations. The provider response is a test-controlled deferred
 * promise, so a concurrent mutation commits exactly while `addStock` waits for
 * `resolveSymbol()`; no timers or sleeps are involved. Concurrent mutations go
 * through a second `WatchlistService` on the same repository, as a second
 * request would. The repository copies values on read and write, as the KV
 * repository's JSON round trip does.
 *
 * The final-read mitigation only covers changes the final read observes. The
 * last test documents the remaining lost-update window after that read; it is
 * a recorded limitation, not a concurrency guarantee (ADR-004).
 */
import { describe, expect, it } from 'vitest';
import { MarketDataProviderError } from '../market-data/MarketDataProvider';
import type {
	MarketDataBatchResult,
	MarketDataProvider,
	ResolvedMarketSymbol
} from '../market-data/MarketDataProvider';
import { PersistenceError } from '../persistence/PersistenceError';
import type { TargetPriceRepository, TargetPrices } from '../persistence/TargetPriceRepository';
import type { WatchlistRepository, WatchlistsDocument } from '../persistence/WatchlistRepository';
import { addStock as addStockHandler, listWatchlists } from '../api/watchlistHandlers';
import type { WatchlistViewResponse, WatchlistsMetadataResponse } from '../api/watchlistDto';
import type {
	ExchangeRateBatchResult,
	ExchangeRateProvider
} from '../exchange-rates/ExchangeRateProvider';
import { AddStockToWatchlistService } from './AddStockToWatchlistService';
import { WatchlistQueryService } from './WatchlistQueryService';
import { MAX_STOCKS_PER_WATCHLIST, WatchlistService } from './WatchlistService';
import {
	DuplicateSymbolError,
	UnknownStockSymbolError,
	WatchlistNotFoundError,
	WatchlistStockLimitReachedError
} from './WatchlistServiceErrors';

const EMPTY_DOCUMENT: WatchlistsDocument = { activeWatchlistId: undefined, watchlists: [] };

function deferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (reason: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

class ControlledWatchlistRepository implements WatchlistRepository {
	readonly getCalls: string[] = [];
	readonly saveCalls: { userId: string; document: WatchlistsDocument }[] = [];
	/** 1-based `get` call number → error thrown by that call. */
	readonly getFailures = new Map<number, Error>();
	saveError?: Error;
	/** One-shot hook awaited at the start of the next `save`, before it stores anything. */
	beforeNextSave?: () => Promise<void>;

	constructor(private readonly documents = new Map<string, WatchlistsDocument>()) {}

	async get(userId: string): Promise<WatchlistsDocument> {
		this.getCalls.push(userId);
		const failure = this.getFailures.get(this.getCalls.length);
		if (failure) {
			throw failure;
		}
		return structuredClone(this.documents.get(userId) ?? EMPTY_DOCUMENT);
	}

	async save(userId: string, document: WatchlistsDocument): Promise<void> {
		const hook = this.beforeNextSave;
		this.beforeNextSave = undefined;
		if (hook) {
			await hook();
		}
		if (this.saveError) {
			throw this.saveError;
		}
		this.saveCalls.push({ userId, document: structuredClone(document) });
		this.documents.set(userId, structuredClone(document));
	}

	stored(userId: string): WatchlistsDocument {
		return structuredClone(this.documents.get(userId) ?? EMPTY_DOCUMENT);
	}
}

class EmptyTargetPriceRepository implements TargetPriceRepository {
	async get(): Promise<TargetPrices> {
		return {};
	}

	async save(): Promise<void> {
		throw new Error('addStock must not write Target Prices');
	}
}

class UnusedExchangeRateProvider implements ExchangeRateProvider {
	async getRatesToUsd(): Promise<ExchangeRateBatchResult> {
		return { ratesToUsd: {}, missing: [] };
	}
}

/** `resolveSymbol()` stays pending until the test settles `response`. */
class DeferredMarketDataProvider implements MarketDataProvider {
	readonly resolveSymbolCalls: string[] = [];
	readonly getQuotesCalls: string[][] = [];
	readonly response = deferred<ResolvedMarketSymbol | undefined>();
	private readonly invoked = deferred<void>();

	/** Resolves once `resolveSymbol()` was called, i.e. after the admission read. */
	waitUntilResolving(): Promise<void> {
		return this.invoked.promise;
	}

	async getQuote(): Promise<undefined> {
		throw new Error('getQuote must not be called by addStock');
	}

	async getQuotes(symbols: string[]): Promise<MarketDataBatchResult> {
		this.getQuotesCalls.push(symbols);
		return { found: [], missing: symbols };
	}

	async resolveSymbol(symbol: string): Promise<ResolvedMarketSymbol | undefined> {
		this.resolveSymbolCalls.push(symbol);
		this.invoked.resolve();
		return this.response.promise;
	}
}

function baseDocument(): WatchlistsDocument {
	return {
		activeWatchlistId: 'wl-a',
		watchlists: [
			{ id: 'wl-a', name: 'Alpha', symbols: ['MSFT'] },
			{ id: 'wl-b', name: 'Beta', symbols: ['SAP.DE'] }
		]
	};
}

function symbolsOfLength(count: number): string[] {
	return Array.from({ length: count }, (_, index) => `SYM${index}`);
}

function setup(documents: [string, WatchlistsDocument][] = [['user-1', baseDocument()]]) {
	const repository = new ControlledWatchlistRepository(new Map(documents));
	const provider = new DeferredMarketDataProvider();
	const service = new AddStockToWatchlistService(provider, new WatchlistService(repository));
	// A second request's services on the same stored documents.
	const concurrent = new WatchlistService(repository, () => 'wl-new');
	return { repository, provider, service, concurrent };
}

describe('addStock while a concurrent mutation commits during the provider wait (TASK-070, SDI-02)', () => {
	it('preserves a Watchlist created during the wait, including its active selection (audit C8)', async () => {
		const { repository, provider, service, concurrent } = setup();

		const adding = service.addStock('user-1', 'wl-a', 'AAPL');
		await provider.waitUntilResolving();
		await concurrent.createWatchlist('user-1', 'Created meanwhile');
		provider.response.resolve({ symbol: 'AAPL' });
		const result = await adding;

		const expected: WatchlistsDocument = {
			activeWatchlistId: 'wl-new',
			watchlists: [
				{ id: 'wl-a', name: 'Alpha', symbols: ['MSFT', 'AAPL'] },
				{ id: 'wl-b', name: 'Beta', symbols: ['SAP.DE'] },
				{ id: 'wl-new', name: 'Created meanwhile', symbols: [] }
			]
		};
		expect(repository.stored('user-1')).toEqual(expected);
		expect(result).toEqual(expected);
	});

	it('preserves a stock added to another Watchlist during the wait', async () => {
		const { repository, provider, service, concurrent } = setup();

		const adding = service.addStock('user-1', 'wl-a', 'AAPL');
		await provider.waitUntilResolving();
		await concurrent.addSymbol('user-1', 'wl-b', 'NESN.SW');
		provider.response.resolve({ symbol: 'AAPL' });
		await adding;

		expect(repository.stored('user-1').watchlists).toEqual([
			{ id: 'wl-a', name: 'Alpha', symbols: ['MSFT', 'AAPL'] },
			{ id: 'wl-b', name: 'Beta', symbols: ['SAP.DE', 'NESN.SW'] }
		]);
	});

	it('does not resurrect another Watchlist deleted during the wait', async () => {
		const { repository, provider, service, concurrent } = setup();

		const adding = service.addStock('user-1', 'wl-a', 'AAPL');
		await provider.waitUntilResolving();
		await concurrent.deleteWatchlist('user-1', 'wl-b');
		provider.response.resolve({ symbol: 'AAPL' });
		await adding;

		expect(repository.stored('user-1')).toEqual({
			activeWatchlistId: 'wl-a',
			watchlists: [{ id: 'wl-a', name: 'Alpha', symbols: ['MSFT', 'AAPL'] }]
		});
	});

	it('preserves a different stock added to the same Watchlist during the wait', async () => {
		const { repository, provider, service, concurrent } = setup();

		const adding = service.addStock('user-1', 'wl-a', 'AAPL');
		await provider.waitUntilResolving();
		await concurrent.addSymbol('user-1', 'wl-a', 'NVDA');
		provider.response.resolve({ symbol: 'AAPL' });
		await adding;

		expect(repository.stored('user-1').watchlists[0].symbols).toEqual(['MSFT', 'NVDA', 'AAPL']);
	});

	it('preserves a stock removed from the same Watchlist during the wait (audit C4)', async () => {
		const { repository, provider, service, concurrent } = setup();

		const adding = service.addStock('user-1', 'wl-a', 'AAPL');
		await provider.waitUntilResolving();
		await concurrent.removeSymbol('user-1', 'wl-a', 'MSFT');
		provider.response.resolve({ symbol: 'AAPL' });
		await adding;

		expect(repository.stored('user-1').watchlists[0].symbols).toEqual(['AAPL']);
	});

	it('neither redirects the addition nor reverts a selection changed during the wait', async () => {
		const { repository, provider, service, concurrent } = setup();

		const adding = service.addStock('user-1', 'wl-a', 'AAPL');
		await provider.waitUntilResolving();
		await concurrent.selectActiveWatchlist('user-1', 'wl-b');
		provider.response.resolve({ symbol: 'AAPL' });
		const result = await adding;

		const expected: WatchlistsDocument = {
			activeWatchlistId: 'wl-b',
			watchlists: [
				{ id: 'wl-a', name: 'Alpha', symbols: ['MSFT', 'AAPL'] },
				{ id: 'wl-b', name: 'Beta', symbols: ['SAP.DE'] }
			]
		};
		expect(repository.stored('user-1')).toEqual(expected);
		expect(result).toEqual(expected);
	});

	it('re-resolves the target by ID when its position moved during the wait', async () => {
		const { repository, provider, service, concurrent } = setup();

		// wl-b is at index 1 when admitted and at index 0 after wl-a is deleted.
		const adding = service.addStock('user-1', 'wl-b', 'AAPL');
		await provider.waitUntilResolving();
		await concurrent.deleteWatchlist('user-1', 'wl-a');
		provider.response.resolve({ symbol: 'AAPL' });
		await adding;

		expect(repository.stored('user-1')).toEqual({
			activeWatchlistId: 'wl-b',
			watchlists: [{ id: 'wl-b', name: 'Beta', symbols: ['SAP.DE', 'AAPL'] }]
		});
	});

	it('rejects with WATCHLIST_NOT_FOUND and writes nothing when the target was deleted during the wait', async () => {
		const { repository, provider, service, concurrent } = setup();

		const adding = service.addStock('user-1', 'wl-a', 'AAPL');
		await provider.waitUntilResolving();
		await concurrent.deleteWatchlist('user-1', 'wl-a');
		const afterDeletion = repository.stored('user-1');
		const savesAfterDeletion = repository.saveCalls.length;
		provider.response.resolve({ symbol: 'AAPL' });

		await expect(adding).rejects.toThrow(WatchlistNotFoundError);
		expect(repository.saveCalls).toHaveLength(savesAfterDeletion);
		expect(repository.stored('user-1')).toEqual(afterDeletion);
		expect(repository.stored('user-1').watchlists.map((watchlist) => watchlist.id)).toEqual([
			'wl-b'
		]);
	});

	it('follows the duplicate policy without a write when the symbol was added during the wait', async () => {
		const { repository, provider, service, concurrent } = setup();

		const adding = service.addStock('user-1', 'wl-a', 'AAPL');
		await provider.waitUntilResolving();
		await concurrent.addSymbol('user-1', 'wl-a', 'AAPL');
		const savesAfterConcurrentAdd = repository.saveCalls.length;
		provider.response.resolve({ symbol: 'AAPL' });

		await expect(adding).rejects.toThrow(DuplicateSymbolError);
		expect(repository.saveCalls).toHaveLength(savesAfterConcurrentAdd);
		expect(repository.stored('user-1').watchlists[0].symbols).toEqual(['MSFT', 'AAPL']);
	});

	it('rejects without a write when the Watchlist reached its capacity during the wait', async () => {
		const almostFull = symbolsOfLength(MAX_STOCKS_PER_WATCHLIST - 1);
		const { repository, provider, service, concurrent } = setup([
			[
				'user-1',
				{
					activeWatchlistId: 'wl-a',
					watchlists: [{ id: 'wl-a', name: 'Alpha', symbols: almostFull }]
				}
			]
		]);

		const adding = service.addStock('user-1', 'wl-a', 'AAPL');
		await provider.waitUntilResolving();
		await concurrent.addSymbol('user-1', 'wl-a', 'NVDA');
		const savesAfterConcurrentAdd = repository.saveCalls.length;
		provider.response.resolve({ symbol: 'AAPL' });

		await expect(adding).rejects.toThrow(WatchlistStockLimitReachedError);
		expect(repository.saveCalls).toHaveLength(savesAfterConcurrentAdd);
		expect(repository.stored('user-1').watchlists[0].symbols).toEqual([...almostFull, 'NVDA']);
	});

	it('keeps a legacy over-limit Watchlist untruncated when adding to another one', async () => {
		const overLimit = symbolsOfLength(MAX_STOCKS_PER_WATCHLIST + 5);
		const { repository, provider, service, concurrent } = setup([
			[
				'user-1',
				{
					activeWatchlistId: 'wl-a',
					watchlists: [
						{ id: 'wl-a', name: 'Alpha', symbols: [] },
						{ id: 'wl-legacy', name: 'Legacy', symbols: overLimit }
					]
				}
			]
		]);

		const adding = service.addStock('user-1', 'wl-a', 'AAPL');
		await provider.waitUntilResolving();
		// Removal from the over-limit Watchlist stays possible and is preserved.
		await concurrent.removeSymbol('user-1', 'wl-legacy', 'SYM0');
		provider.response.resolve({ symbol: 'AAPL' });
		await adding;

		const stored = repository.stored('user-1');
		expect(stored.watchlists[0].symbols).toEqual(['AAPL']);
		expect(stored.watchlists[1].symbols).toEqual(overLimit.slice(1));
	});

	it('neither reads nor writes another user, and preserves that user’s concurrent change', async () => {
		const { repository, provider, service, concurrent } = setup([
			['user-1', baseDocument()],
			['user-2', baseDocument()]
		]);

		const adding = service.addStock('user-1', 'wl-a', 'AAPL');
		await provider.waitUntilResolving();
		await concurrent.removeSymbol('user-2', 'wl-a', 'MSFT');
		const user2AfterChange = repository.stored('user-2');
		provider.response.resolve({ symbol: 'AAPL' });
		await adding;

		expect(repository.stored('user-1').watchlists[0].symbols).toEqual(['MSFT', 'AAPL']);
		expect(repository.stored('user-2')).toEqual(user2AfterChange);
		expect(repository.saveCalls.filter((call) => call.userId === 'user-2')).toHaveLength(1);
		expect(repository.saveCalls.filter((call) => call.userId === 'user-1')).toHaveLength(1);
	});
});

describe('addStock provider calls and KV cost (TASK-070)', () => {
	it('calls the provider once and costs one additional KV read: two reads and one write', async () => {
		const { repository, provider, service } = setup();

		const adding = service.addStock('user-1', 'wl-a', 'AAPL');
		await provider.waitUntilResolving();
		expect(repository.getCalls).toEqual(['user-1']);
		provider.response.resolve({ symbol: 'AAPL' });
		await adding;

		expect(provider.resolveSymbolCalls).toEqual(['AAPL']);
		expect(repository.getCalls).toEqual(['user-1', 'user-1']);
		expect(repository.saveCalls).toHaveLength(1);
	});

	it.each([
		['an invalid symbol', 'AAPL!', 'wl-a', 0],
		['a missing Watchlist', 'AAPL', 'wl-missing', 1],
		['a duplicate', 'MSFT', 'wl-a', 1]
	])(
		'rejects %s before the provider with no additional read',
		async (_label, symbol, watchlistId, reads) => {
			const { repository, provider, service } = setup();

			await expect(service.addStock('user-1', watchlistId, symbol)).rejects.toThrow();

			expect(provider.resolveSymbolCalls).toHaveLength(0);
			expect(repository.getCalls).toHaveLength(reads);
			expect(repository.saveCalls).toHaveLength(0);
		}
	);

	it('makes no final read or write when the provider fails', async () => {
		const { repository, provider, service } = setup();

		const adding = service.addStock('user-1', 'wl-a', 'AAPL');
		await provider.waitUntilResolving();
		provider.response.reject(new MarketDataProviderError('provider outage'));

		await expect(adding).rejects.toThrow(MarketDataProviderError);
		expect(repository.getCalls).toHaveLength(1);
		expect(repository.saveCalls).toHaveLength(0);
	});

	it('makes no final read or write when the provider does not recognize the symbol', async () => {
		const { repository, provider, service } = setup();

		const adding = service.addStock('user-1', 'wl-a', 'AAPL');
		await provider.waitUntilResolving();
		provider.response.resolve(undefined);

		await expect(adding).rejects.toThrow(UnknownStockSymbolError);
		expect(repository.getCalls).toHaveLength(1);
		expect(repository.saveCalls).toHaveLength(0);
	});

	it('propagates a failed final read as a persistence error without a write', async () => {
		const { repository, provider, service } = setup();
		repository.getFailures.set(2, new PersistenceError('KV read failed'));

		const adding = service.addStock('user-1', 'wl-a', 'AAPL');
		await provider.waitUntilResolving();
		provider.response.resolve({ symbol: 'AAPL' });

		await expect(adding).rejects.toThrow(PersistenceError);
		expect(repository.saveCalls).toHaveLength(0);
		expect(repository.stored('user-1')).toEqual(baseDocument());
	});

	it('propagates a failed write as a persistence error and leaves the stored document unchanged', async () => {
		const { repository, provider, service } = setup();
		repository.saveError = new PersistenceError('KV write failed');

		const adding = service.addStock('user-1', 'wl-a', 'AAPL');
		await provider.waitUntilResolving();
		provider.response.resolve({ symbol: 'AAPL' });

		await expect(adding).rejects.toThrow(PersistenceError);
		expect(repository.stored('user-1')).toEqual(baseDocument());
	});
});

describe('addStock stale selection through the route handler (TASK-070)', () => {
	it('responds with the addressed Watchlist while the stored selection stays as changed meanwhile', async () => {
		const { repository, provider, concurrent } = setup();
		const watchlistService = new WatchlistService(repository);
		const addStockService = new AddStockToWatchlistService(provider, watchlistService);
		const queryService = new WatchlistQueryService(
			repository,
			new EmptyTargetPriceRepository(),
			provider,
			new UnusedExchangeRateProvider()
		);

		const responding = addStockHandler('user-1', 'wl-a', 'aapl', addStockService, queryService);
		await provider.waitUntilResolving();
		await concurrent.selectActiveWatchlist('user-1', 'wl-b');
		provider.response.resolve({ symbol: 'AAPL' });
		const response = await responding;

		expect(response.status).toBe(200);
		const view = (await response.json()) as WatchlistViewResponse;
		expect(view.id).toBe('wl-a');
		expect(view.stocks.map((stock) => stock.symbol)).toEqual(['MSFT', 'AAPL']);
		expect(provider.resolveSymbolCalls).toEqual(['AAPL']);

		const metadata = (await (
			await listWatchlists('user-1', watchlistService)
		).json()) as WatchlistsMetadataResponse;
		expect(metadata.activeWatchlistId).toBe('wl-b');
	});
});

describe('LIMITATION: remaining lost-update window after the final read (TASK-070, not a guarantee)', () => {
	it('still overwrites a write committed between the final read and the write', async () => {
		const { repository, provider, service, concurrent } = setup();

		const adding = service.addStock('user-1', 'wl-a', 'AAPL');
		await provider.waitUntilResolving();
		// Runs after addStock's final read, immediately before its write.
		repository.beforeNextSave = async () => {
			await concurrent.createWatchlist('user-1', 'Lost');
		};
		provider.response.resolve({ symbol: 'AAPL' });
		await adding;

		// Both writes were acknowledged, yet the created Watchlist is gone: the
		// final read is a mitigation, not a compare-and-swap (ADR-004).
		expect(repository.saveCalls.map((call) => call.document.watchlists.length)).toEqual([3, 2]);
		expect(repository.stored('user-1')).toEqual({
			activeWatchlistId: 'wl-a',
			watchlists: [
				{ id: 'wl-a', name: 'Alpha', symbols: ['MSFT', 'AAPL'] },
				{ id: 'wl-b', name: 'Beta', symbols: ['SAP.DE'] }
			]
		});
	});
});
