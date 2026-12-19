import { describe, expect, it } from 'vitest';
import type { WatchlistRepository, WatchlistsDocument } from '../persistence/WatchlistRepository';
import { MAX_WATCHLIST_NAME_LENGTH } from '../../shared/watchlistName';
import {
	MAX_STOCKS_PER_WATCHLIST,
	MAX_WATCHLISTS_PER_USER,
	WatchlistService
} from './WatchlistService';
import {
	DuplicateSymbolError,
	InvalidSymbolError,
	InvalidWatchlistNameError,
	SymbolNotFoundError,
	WatchlistLimitReachedError,
	WatchlistNotFoundError,
	WatchlistStockLimitReachedError
} from './WatchlistServiceErrors';

class FakeWatchlistRepository implements WatchlistRepository {
	private readonly store = new Map<string, WatchlistsDocument>();
	saveCalls: { userId: string; document: WatchlistsDocument }[] = [];

	async get(userId: string): Promise<WatchlistsDocument> {
		return this.store.get(userId) ?? { activeWatchlistId: undefined, watchlists: [] };
	}

	async save(userId: string, document: WatchlistsDocument): Promise<void> {
		this.saveCalls.push({ userId, document });
		this.store.set(userId, document);
	}

	seed(userId: string, document: WatchlistsDocument): void {
		this.store.set(userId, document);
	}
}

function sequentialIdGenerator(prefix = 'wl'): () => string {
	let counter = 0;
	return () => `${prefix}-${++counter}`;
}

describe('WatchlistService.loadWatchlists', () => {
	it('returns the persisted document for an existing user', async () => {
		const repository = new FakeWatchlistRepository();
		const document: WatchlistsDocument = {
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name: 'Main', symbols: ['AAPL'] }]
		};
		repository.seed('user-1', document);
		const service = new WatchlistService(repository);

		expect(await service.loadWatchlists('user-1')).toEqual(document);
	});

	it('returns the empty state for a user with no Watchlists, without saving', async () => {
		const repository = new FakeWatchlistRepository();
		const service = new WatchlistService(repository);

		const result = await service.loadWatchlists('user-1');

		expect(result).toEqual({ activeWatchlistId: undefined, watchlists: [] });
		expect(repository.saveCalls).toHaveLength(0);
	});
});

describe('WatchlistService.createWatchlist', () => {
	it('creates the first Watchlist as empty and active', async () => {
		const repository = new FakeWatchlistRepository();
		const service = new WatchlistService(repository, sequentialIdGenerator());

		const result = await service.createWatchlist('user-1', 'Main');

		expect(result.watchlist).toEqual({ id: 'wl-1', name: 'Main', symbols: [] });
		expect(result.document).toEqual({
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name: 'Main', symbols: [] }]
		});
	});

	it('appends an additional Watchlist and makes it active', async () => {
		const repository = new FakeWatchlistRepository();
		repository.seed('user-1', {
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name: 'Main', symbols: [] }]
		});
		const service = new WatchlistService(repository, sequentialIdGenerator('new'));

		const result = await service.createWatchlist('user-1', 'Dividend');

		expect(result.document.watchlists.map((w) => w.id)).toEqual(['wl-1', 'new-1']);
		expect(result.document.activeWatchlistId).toBe('new-1');
	});

	it('allows duplicate Watchlist names with different IDs', async () => {
		const repository = new FakeWatchlistRepository();
		const service = new WatchlistService(repository, sequentialIdGenerator());

		await service.createWatchlist('user-1', 'Dividend');
		const result = await service.createWatchlist('user-1', 'Dividend');

		expect(result.document.watchlists.map((w) => w.name)).toEqual(['Dividend', 'Dividend']);
		expect(result.document.watchlists[0].id).not.toBe(result.document.watchlists[1].id);
	});

	it('trims surrounding whitespace from the name before persisting', async () => {
		const repository = new FakeWatchlistRepository();
		const service = new WatchlistService(repository, sequentialIdGenerator());

		const result = await service.createWatchlist('user-1', '  Dividend  ');

		expect(result.watchlist.name).toBe('Dividend');
	});

	it('rejects an empty name without saving', async () => {
		const repository = new FakeWatchlistRepository();
		const service = new WatchlistService(repository, sequentialIdGenerator());

		await expect(service.createWatchlist('user-1', '')).rejects.toThrow(InvalidWatchlistNameError);
		expect(repository.saveCalls).toHaveLength(0);
	});

	it('rejects a whitespace-only name without saving', async () => {
		const repository = new FakeWatchlistRepository();
		const service = new WatchlistService(repository, sequentialIdGenerator());

		await expect(service.createWatchlist('user-1', '   ')).rejects.toThrow(
			InvalidWatchlistNameError
		);
		expect(repository.saveCalls).toHaveLength(0);
	});

	it('uses the injected ID generator rather than any client-supplied value', async () => {
		const repository = new FakeWatchlistRepository();
		const service = new WatchlistService(repository, () => 'deterministic-id');

		const result = await service.createWatchlist('user-1', 'Main');

		expect(result.watchlist.id).toBe('deterministic-id');
	});

	it('propagates a repository save failure rather than reporting success', async () => {
		const failingRepository: WatchlistRepository = {
			get: async () => ({ activeWatchlistId: undefined, watchlists: [] }),
			save: async () => {
				throw new Error('simulated KV write failure');
			}
		};
		const service = new WatchlistService(failingRepository, sequentialIdGenerator());

		await expect(service.createWatchlist('user-1', 'Main')).rejects.toThrow(
			'simulated KV write failure'
		);
	});

	it('accepts a trimmed name of exactly the maximum length (TASK-038)', async () => {
		const repository = new FakeWatchlistRepository();
		const service = new WatchlistService(repository, sequentialIdGenerator());
		const maxLengthName = 'A'.repeat(MAX_WATCHLIST_NAME_LENGTH);

		const result = await service.createWatchlist('user-1', maxLengthName);

		expect(result.watchlist.name).toBe(maxLengthName);
	});

	it('rejects a trimmed name one character over the maximum length without saving (TASK-038)', async () => {
		const repository = new FakeWatchlistRepository();
		const service = new WatchlistService(repository, sequentialIdGenerator());
		const overLengthName = 'A'.repeat(MAX_WATCHLIST_NAME_LENGTH + 1);

		await expect(service.createWatchlist('user-1', overLengthName)).rejects.toThrow(
			InvalidWatchlistNameError
		);
		expect(repository.saveCalls).toHaveLength(0);
	});

	it('measures the maximum length after trimming, not before (TASK-038)', async () => {
		const repository = new FakeWatchlistRepository();
		const service = new WatchlistService(repository, sequentialIdGenerator());
		const nameWithPadding = `  ${'A'.repeat(MAX_WATCHLIST_NAME_LENGTH)}  `;

		const result = await service.createWatchlist('user-1', nameWithPadding);

		expect(result.watchlist.name).toBe('A'.repeat(MAX_WATCHLIST_NAME_LENGTH));
	});
});

describe('WatchlistService.selectActiveWatchlist', () => {
	it('changes activeWatchlistId and persists it', async () => {
		const repository = new FakeWatchlistRepository();
		repository.seed('user-1', {
			activeWatchlistId: 'wl-1',
			watchlists: [
				{ id: 'wl-1', name: 'Main', symbols: [] },
				{ id: 'wl-2', name: 'Other', symbols: [] }
			]
		});
		const service = new WatchlistService(repository);

		const result = await service.selectActiveWatchlist('user-1', 'wl-2');

		expect(result.activeWatchlistId).toBe('wl-2');
		expect(repository.saveCalls).toHaveLength(1);
	});

	it('fails without saving when the Watchlist does not exist', async () => {
		const repository = new FakeWatchlistRepository();
		repository.seed('user-1', {
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name: 'Main', symbols: [] }]
		});
		const service = new WatchlistService(repository);

		await expect(service.selectActiveWatchlist('user-1', 'missing-id')).rejects.toThrow(
			WatchlistNotFoundError
		);
		expect(repository.saveCalls).toHaveLength(0);
	});
});

describe('WatchlistService.deleteWatchlist', () => {
	function seedThree(activeWatchlistId: string | undefined) {
		const repository = new FakeWatchlistRepository();
		repository.seed('user-1', {
			activeWatchlistId,
			watchlists: [
				{ id: 'a', name: 'A', symbols: ['AAPL'] },
				{ id: 'b', name: 'B', symbols: ['MSFT'] },
				{ id: 'c', name: 'C', symbols: ['SAP.DE'] }
			]
		});
		return { repository, service: new WatchlistService(repository) };
	}

	it('leaves the empty state when deleting the only (active) Watchlist', async () => {
		const repository = new FakeWatchlistRepository();
		repository.seed('user-1', {
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name: 'A', symbols: [] }]
		});
		const service = new WatchlistService(repository);

		const result = await service.deleteWatchlist('user-1', 'wl-1');

		expect(result).toEqual({ activeWatchlistId: undefined, watchlists: [] });
	});

	it('selects the new first Watchlist when the active first one is deleted', async () => {
		const { service } = seedThree('a');

		const result = await service.deleteWatchlist('user-1', 'a');

		expect(result.activeWatchlistId).toBe('b');
		expect(result.watchlists.map((w) => w.id)).toEqual(['b', 'c']);
	});

	it('selects the previous Watchlist when an active middle one is deleted', async () => {
		const { service } = seedThree('b');

		const result = await service.deleteWatchlist('user-1', 'b');

		expect(result.activeWatchlistId).toBe('a');
		expect(result.watchlists.map((w) => w.id)).toEqual(['a', 'c']);
	});

	it('selects the previous Watchlist when the active last one is deleted', async () => {
		const { service } = seedThree('c');

		const result = await service.deleteWatchlist('user-1', 'c');

		expect(result.activeWatchlistId).toBe('b');
		expect(result.watchlists.map((w) => w.id)).toEqual(['a', 'b']);
	});

	it.each(['a', 'c'])(
		'deletes only the named non-active Watchlist %s and keeps the stored active selection',
		async (target) => {
			const { repository, service } = seedThree('b');

			const result = await service.deleteWatchlist('user-1', target);

			expect(result.activeWatchlistId).toBe('b');
			expect(result.watchlists.map((w) => w.id)).toEqual(
				['a', 'b', 'c'].filter((id) => id !== target)
			);
			expect(repository.saveCalls).toHaveLength(1);
		}
	);

	it('reproduces the SDI-01 stale-tab scenario: confirming A while B is active deletes A, not B', async () => {
		const { service } = seedThree('b');

		const result = await service.deleteWatchlist('user-1', 'a');

		expect(result.watchlists.map((w) => w.id)).toEqual(['b', 'c']);
		expect(result.activeWatchlistId).toBe('b');
		expect(result.watchlists.find((w) => w.id === 'b')?.symbols).toEqual(['MSFT']);
	});

	it('preserves the relative order and contents of the remaining Watchlists', async () => {
		const { service } = seedThree('b');

		const result = await service.deleteWatchlist('user-1', 'b');

		expect(result.watchlists).toEqual([
			{ id: 'a', name: 'A', symbols: ['AAPL'] },
			{ id: 'c', name: 'C', symbols: ['SAP.DE'] }
		]);
	});

	it('deletes a named Watchlist even when no Watchlist is active, leaving none active', async () => {
		const { service } = seedThree(undefined);

		const result = await service.deleteWatchlist('user-1', 'b');

		expect(result.activeWatchlistId).toBeUndefined();
		expect(result.watchlists.map((w) => w.id)).toEqual(['a', 'c']);
	});

	it.each(['unknown', '', ' a', 'A', 'active'])(
		'rejects the missing ID %j as not found without saving and never falls back to the active Watchlist',
		async (id) => {
			const { repository, service } = seedThree('b');

			await expect(service.deleteWatchlist('user-1', id)).rejects.toThrow(WatchlistNotFoundError);
			expect(repository.saveCalls).toHaveLength(0);
		}
	);

	it("does not reveal or touch another user's Watchlist", async () => {
		const { repository, service } = seedThree('b');
		repository.seed('user-2', {
			activeWatchlistId: 'foreign',
			watchlists: [{ id: 'foreign', name: 'Foreign', symbols: [] }]
		});

		await expect(service.deleteWatchlist('user-1', 'foreign')).rejects.toThrow(
			WatchlistNotFoundError
		);
		expect(repository.saveCalls).toHaveLength(0);
		expect((await repository.get('user-2')).watchlists).toHaveLength(1);
	});

	it('fails without saving for a user with no Watchlists', async () => {
		const repository = new FakeWatchlistRepository();
		const service = new WatchlistService(repository);

		await expect(service.deleteWatchlist('user-1', 'a')).rejects.toThrow(WatchlistNotFoundError);
		expect(repository.saveCalls).toHaveLength(0);
	});

	it('propagates a persistence failure instead of reporting a deletion', async () => {
		const failure = new Error('kv unavailable');
		const repository = new FakeWatchlistRepository();
		repository.seed('user-1', {
			activeWatchlistId: 'a',
			watchlists: [{ id: 'a', name: 'A', symbols: [] }]
		});
		repository.save = async () => {
			throw failure;
		};
		const service = new WatchlistService(repository);

		await expect(service.deleteWatchlist('user-1', 'a')).rejects.toBe(failure);
	});

	it('requires no TargetPriceRepository dependency (verified by the constructor signature)', async () => {
		const repository = new FakeWatchlistRepository();
		repository.seed('user-1', {
			activeWatchlistId: 'a',
			watchlists: [{ id: 'a', name: 'A', symbols: [] }]
		});
		// WatchlistService's constructor only accepts (WatchlistRepository, WatchlistIdGenerator?) —
		// there is no third parameter through which a TargetPriceRepository could be supplied.
		const service = new WatchlistService(repository);

		await expect(service.deleteWatchlist('user-1', 'a')).resolves.toEqual({
			activeWatchlistId: undefined,
			watchlists: []
		});
	});
});

describe('WatchlistService.addSymbol', () => {
	it('appends a symbol to an empty Watchlist', async () => {
		const repository = new FakeWatchlistRepository();
		repository.seed('user-1', {
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name: 'Main', symbols: [] }]
		});
		const service = new WatchlistService(repository);

		const result = await service.addSymbol('user-1', 'wl-1', 'AAPL');

		expect(result.watchlists[0].symbols).toEqual(['AAPL']);
	});

	it('appends to existing symbols, preserving their order', async () => {
		const repository = new FakeWatchlistRepository();
		repository.seed('user-1', {
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name: 'Main', symbols: ['AAPL', 'MSFT'] }]
		});
		const service = new WatchlistService(repository);

		const result = await service.addSymbol('user-1', 'wl-1', 'KO');

		expect(result.watchlists[0].symbols).toEqual(['AAPL', 'MSFT', 'KO']);
	});

	it('trims surrounding whitespace before persisting', async () => {
		const repository = new FakeWatchlistRepository();
		repository.seed('user-1', {
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name: 'Main', symbols: [] }]
		});
		const service = new WatchlistService(repository);

		const result = await service.addSymbol('user-1', 'wl-1', '  GAW.L  ');

		expect(result.watchlists[0].symbols).toEqual(['GAW.L']);
	});

	it('rejects an empty symbol without saving', async () => {
		const repository = new FakeWatchlistRepository();
		repository.seed('user-1', {
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name: 'Main', symbols: [] }]
		});
		const service = new WatchlistService(repository);

		await expect(service.addSymbol('user-1', 'wl-1', '')).rejects.toThrow(InvalidSymbolError);
		expect(repository.saveCalls).toHaveLength(0);
	});

	it('rejects a whitespace-only symbol without saving', async () => {
		const repository = new FakeWatchlistRepository();
		repository.seed('user-1', {
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name: 'Main', symbols: [] }]
		});
		const service = new WatchlistService(repository);

		await expect(service.addSymbol('user-1', 'wl-1', '   ')).rejects.toThrow(InvalidSymbolError);
		expect(repository.saveCalls).toHaveLength(0);
	});

	it('rejects a duplicate symbol within the same Watchlist without saving', async () => {
		const repository = new FakeWatchlistRepository();
		repository.seed('user-1', {
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name: 'Main', symbols: ['AAPL'] }]
		});
		const service = new WatchlistService(repository);

		await expect(service.addSymbol('user-1', 'wl-1', 'AAPL')).rejects.toThrow(DuplicateSymbolError);
		expect(repository.saveCalls).toHaveLength(0);
	});

	it('rejects adding to a missing Watchlist without saving', async () => {
		const repository = new FakeWatchlistRepository();
		const service = new WatchlistService(repository);

		await expect(service.addSymbol('user-1', 'missing-id', 'AAPL')).rejects.toThrow(
			WatchlistNotFoundError
		);
		expect(repository.saveCalls).toHaveLength(0);
	});

	it('allows the same symbol to exist in a different Watchlist', async () => {
		const repository = new FakeWatchlistRepository();
		repository.seed('user-1', {
			activeWatchlistId: 'a',
			watchlists: [
				{ id: 'a', name: 'A', symbols: ['AAPL'] },
				{ id: 'b', name: 'B', symbols: [] }
			]
		});
		const service = new WatchlistService(repository);

		const result = await service.addSymbol('user-1', 'b', 'AAPL');

		expect(result.watchlists.find((w) => w.id === 'a')?.symbols).toEqual(['AAPL']);
		expect(result.watchlists.find((w) => w.id === 'b')?.symbols).toEqual(['AAPL']);
	});

	it('persists Yahoo-style symbols unchanged, without rewriting them', async () => {
		const repository = new FakeWatchlistRepository();
		repository.seed('user-1', {
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name: 'Main', symbols: [] }]
		});
		const service = new WatchlistService(repository);

		const result = await service.addSymbol('user-1', 'wl-1', 'HEXA-B.ST');

		expect(result.watchlists[0].symbols).toEqual(['HEXA-B.ST']);
	});

	it('allows adding a symbol to a Watchlist with 999 stocks, reaching exactly 1000 (TASK-038)', async () => {
		const existingSymbols = Array.from({ length: MAX_STOCKS_PER_WATCHLIST - 1 }, (_, i) => `S${i}`);
		const repository = new FakeWatchlistRepository();
		repository.seed('user-1', {
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name: 'Main', symbols: existingSymbols }]
		});
		const service = new WatchlistService(repository);

		const result = await service.addSymbol('user-1', 'wl-1', 'AAPL');

		expect(result.watchlists[0].symbols).toHaveLength(MAX_STOCKS_PER_WATCHLIST);
	});

	it('rejects adding a symbol to a Watchlist already at 1000 stocks, without saving (TASK-038)', async () => {
		const existingSymbols = Array.from({ length: MAX_STOCKS_PER_WATCHLIST }, (_, i) => `S${i}`);
		const repository = new FakeWatchlistRepository();
		repository.seed('user-1', {
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name: 'Main', symbols: existingSymbols }]
		});
		const service = new WatchlistService(repository);

		await expect(service.addSymbol('user-1', 'wl-1', 'AAPL')).rejects.toThrow(
			WatchlistStockLimitReachedError
		);
		expect(repository.saveCalls).toHaveLength(0);
	});

	it('rejects adding a symbol to a defensive over-limit Watchlist without truncating it (TASK-038)', async () => {
		const existingSymbols = Array.from({ length: MAX_STOCKS_PER_WATCHLIST + 5 }, (_, i) => `S${i}`);
		const repository = new FakeWatchlistRepository();
		repository.seed('user-1', {
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name: 'Main', symbols: existingSymbols }]
		});
		const service = new WatchlistService(repository);

		await expect(service.addSymbol('user-1', 'wl-1', 'AAPL')).rejects.toThrow(
			WatchlistStockLimitReachedError
		);
		expect(repository.saveCalls).toHaveLength(0);
		expect((await repository.get('user-1')).watchlists[0].symbols).toHaveLength(
			MAX_STOCKS_PER_WATCHLIST + 5
		);
	});
});

describe('WatchlistService.removeSymbol', () => {
	it('removes only the requested symbol', async () => {
		const repository = new FakeWatchlistRepository();
		repository.seed('user-1', {
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name: 'Main', symbols: ['AAPL', 'MSFT'] }]
		});
		const service = new WatchlistService(repository);

		const result = await service.removeSymbol('user-1', 'wl-1', 'AAPL');

		expect(result.watchlists[0].symbols).toEqual(['MSFT']);
	});

	it('preserves the order of remaining symbols', async () => {
		const repository = new FakeWatchlistRepository();
		repository.seed('user-1', {
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name: 'Main', symbols: ['AAPL', 'MSFT', 'KO'] }]
		});
		const service = new WatchlistService(repository);

		const result = await service.removeSymbol('user-1', 'wl-1', 'MSFT');

		expect(result.watchlists[0].symbols).toEqual(['AAPL', 'KO']);
	});

	it('removes the symbol from only the selected Watchlist', async () => {
		const repository = new FakeWatchlistRepository();
		repository.seed('user-1', {
			activeWatchlistId: 'a',
			watchlists: [
				{ id: 'a', name: 'A', symbols: ['AAPL', 'SAP.DE'] },
				{ id: 'b', name: 'B', symbols: ['AAPL', 'GAW.L'] }
			]
		});
		const service = new WatchlistService(repository);

		const result = await service.removeSymbol('user-1', 'a', 'AAPL');

		expect(result.watchlists.find((w) => w.id === 'a')?.symbols).toEqual(['SAP.DE']);
		expect(result.watchlists.find((w) => w.id === 'b')?.symbols).toEqual(['AAPL', 'GAW.L']);
	});

	it('fails without saving when the symbol does not exist in the Watchlist', async () => {
		const repository = new FakeWatchlistRepository();
		repository.seed('user-1', {
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name: 'Main', symbols: ['AAPL'] }]
		});
		const service = new WatchlistService(repository);

		await expect(service.removeSymbol('user-1', 'wl-1', 'MSFT')).rejects.toThrow(
			SymbolNotFoundError
		);
		expect(repository.saveCalls).toHaveLength(0);
	});

	it('fails without saving when the Watchlist does not exist', async () => {
		const repository = new FakeWatchlistRepository();
		const service = new WatchlistService(repository);

		await expect(service.removeSymbol('user-1', 'missing-id', 'AAPL')).rejects.toThrow(
			WatchlistNotFoundError
		);
		expect(repository.saveCalls).toHaveLength(0);
	});

	it('trims surrounding whitespace before the exact lookup', async () => {
		const repository = new FakeWatchlistRepository();
		repository.seed('user-1', {
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name: 'Main', symbols: ['AAPL'] }]
		});
		const service = new WatchlistService(repository);

		const result = await service.removeSymbol('user-1', 'wl-1', '  AAPL  ');

		expect(result.watchlists[0].symbols).toEqual([]);
	});

	it('requires no TargetPriceRepository dependency (verified by the constructor signature)', async () => {
		const repository = new FakeWatchlistRepository();
		repository.seed('user-1', {
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name: 'Main', symbols: ['AAPL'] }]
		});
		const service = new WatchlistService(repository);

		await expect(service.removeSymbol('user-1', 'wl-1', 'AAPL')).resolves.toBeDefined();
	});

	it('remains removable from a defensive over-limit Watchlist (TASK-038 §60)', async () => {
		const existingSymbols = Array.from({ length: MAX_STOCKS_PER_WATCHLIST + 5 }, (_, i) => `S${i}`);
		const repository = new FakeWatchlistRepository();
		repository.seed('user-1', {
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name: 'Main', symbols: existingSymbols }]
		});
		const service = new WatchlistService(repository);

		const result = await service.removeSymbol('user-1', 'wl-1', 'S0');

		expect(result.watchlists[0].symbols).toHaveLength(MAX_STOCKS_PER_WATCHLIST + 4);
	});
});

describe('WatchlistService user isolation', () => {
	it('keeps operations for different users isolated on a shared repository', async () => {
		const repository = new FakeWatchlistRepository();
		const service = new WatchlistService(repository, sequentialIdGenerator());

		await service.createWatchlist('user-1', 'User 1 List');
		await service.createWatchlist('user-2', 'User 2 List');

		const user1Document = await service.loadWatchlists('user-1');
		const user2Document = await service.loadWatchlists('user-2');

		expect(user1Document.watchlists.map((w) => w.name)).toEqual(['User 1 List']);
		expect(user2Document.watchlists.map((w) => w.name)).toEqual(['User 2 List']);

		await service.addSymbol('user-1', user1Document.watchlists[0].id, 'AAPL');
		const user2DocumentAfter = await service.loadWatchlists('user-2');
		expect(user2DocumentAfter.watchlists[0].symbols).toEqual([]);

		const saveCallUserIds = repository.saveCalls.map((call) => call.userId);
		expect(new Set(saveCallUserIds)).toEqual(new Set(['user-1', 'user-2']));
	});
});

describe('WatchlistService.removeSymbol legacy exact-match semantics', () => {
	function seeded(symbols: string[]) {
		const repository = new FakeWatchlistRepository();
		repository.seed('user-1', {
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name: 'Main', symbols }]
		});
		return { repository, service: new WatchlistService(repository) };
	}

	it('removes a historical lowercase or mixed-case symbol by exact match', async () => {
		const { service } = seeded(['aapl', 'Gaw.L', 'MSFT']);

		const afterLower = await service.removeSymbol('user-1', 'wl-1', 'aapl');
		expect(afterLower.watchlists[0].symbols).toEqual(['Gaw.L', 'MSFT']);
		const afterMixed = await service.removeSymbol('user-1', 'wl-1', ' Gaw.L ');
		expect(afterMixed.watchlists[0].symbols).toEqual(['MSFT']);
	});

	it('does not remove a different-case symbol on a case mismatch', async () => {
		const { repository, service } = seeded(['aapl', 'AAPL']);

		const result = await service.removeSymbol('user-1', 'wl-1', 'AAPL');
		expect(result.watchlists[0].symbols).toEqual(['aapl']);

		await expect(service.removeSymbol('user-1', 'wl-1', 'Aapl')).rejects.toThrow(
			SymbolNotFoundError
		);
		expect((await repository.get('user-1')).watchlists[0].symbols).toEqual(['aapl']);
	});
});

/** A document with `count` stored Watchlists (`wl-1` … `wl-<count>`); the first is active and holds AAPL. */
function storedWatchlists(count: number): WatchlistsDocument {
	return {
		activeWatchlistId: 'wl-1',
		watchlists: Array.from({ length: count }, (_, index) => ({
			id: `wl-${index + 1}`,
			name: `List ${index + 1}`,
			symbols: index === 0 ? ['AAPL'] : []
		}))
	};
}

describe('WatchlistService Watchlist capacity (TASK-061)', () => {
	it('uses the production limit of 50 Watchlists per user', () => {
		expect(MAX_WATCHLISTS_PER_USER).toBe(50);
	});

	it('creates a Watchlist below the limit, reaching exactly the limit', async () => {
		const repository = new FakeWatchlistRepository();
		repository.seed('user-1', storedWatchlists(MAX_WATCHLISTS_PER_USER - 1));
		const service = new WatchlistService(repository, () => 'wl-new');

		const result = await service.createWatchlist('user-1', 'Fiftieth');

		expect(result.document.watchlists).toHaveLength(MAX_WATCHLISTS_PER_USER);
		expect(result.document.activeWatchlistId).toBe('wl-new');
		expect(repository.saveCalls).toHaveLength(1);
	});

	it('rejects the next creation after the limit was reached, without a second write', async () => {
		const repository = new FakeWatchlistRepository();
		repository.seed('user-1', storedWatchlists(MAX_WATCHLISTS_PER_USER - 1));
		const service = new WatchlistService(repository, sequentialIdGenerator('new'));

		await service.createWatchlist('user-1', 'Fiftieth');
		await expect(service.createWatchlist('user-1', 'Fifty-first')).rejects.toThrow(
			WatchlistLimitReachedError
		);

		expect(repository.saveCalls).toHaveLength(1);
		expect((await service.loadWatchlists('user-1')).watchlists).toHaveLength(50);
	});

	it('rejects a creation at exactly the limit without a write, an ID or a change of the active Watchlist', async () => {
		const repository = new FakeWatchlistRepository();
		repository.seed('user-1', storedWatchlists(MAX_WATCHLISTS_PER_USER));
		let generatedIds = 0;
		const service = new WatchlistService(repository, () => `wl-generated-${++generatedIds}`);

		await expect(service.createWatchlist('user-1', 'Another')).rejects.toThrow(
			WatchlistLimitReachedError
		);

		expect(generatedIds).toBe(0);
		expect(repository.saveCalls).toHaveLength(0);
		expect(await service.loadWatchlists('user-1')).toEqual(storedWatchlists(50));
	});

	it('rejects a creation for a legacy over-limit document and keeps every stored Watchlist readable', async () => {
		const repository = new FakeWatchlistRepository();
		repository.seed('user-1', storedWatchlists(MAX_WATCHLISTS_PER_USER + 3));
		const service = new WatchlistService(repository);

		await expect(service.createWatchlist('user-1', 'Another')).rejects.toThrow(
			WatchlistLimitReachedError
		);

		expect(repository.saveCalls).toHaveLength(0);
		expect((await service.loadWatchlists('user-1')).watchlists).toHaveLength(53);
	});

	it('rejects a duplicate name at the limit for capacity, because it would still create a new Watchlist', async () => {
		const repository = new FakeWatchlistRepository();
		repository.seed('user-1', storedWatchlists(MAX_WATCHLISTS_PER_USER));
		const service = new WatchlistService(repository);

		await expect(service.createWatchlist('user-1', 'List 1')).rejects.toThrow(
			WatchlistLimitReachedError
		);
		expect(repository.saveCalls).toHaveLength(0);
	});

	it('keeps name validation ahead of the capacity check', async () => {
		const repository = new FakeWatchlistRepository();
		repository.seed('user-1', storedWatchlists(MAX_WATCHLISTS_PER_USER));
		const service = new WatchlistService(repository);

		await expect(service.createWatchlist('user-1', '   ')).rejects.toThrow(
			InvalidWatchlistNameError
		);
		await expect(
			service.createWatchlist('user-1', 'x'.repeat(MAX_WATCHLIST_NAME_LENGTH + 1))
		).rejects.toThrow(InvalidWatchlistNameError);
		expect(repository.saveCalls).toHaveLength(0);
	});

	it.each([
		['exactly at', MAX_WATCHLISTS_PER_USER],
		['above', MAX_WATCHLISTS_PER_USER + 3]
	])(
		'keeps selection, stock addition, stock removal and deletion working %s the limit',
		async (_, count) => {
			const repository = new FakeWatchlistRepository();
			repository.seed('user-1', storedWatchlists(count));
			const service = new WatchlistService(repository);

			await service.selectActiveWatchlist('user-1', `wl-${count}`);
			await service.addSymbol('user-1', `wl-${count}`, 'MSFT');
			await service.removeSymbol('user-1', 'wl-1', 'AAPL');
			const afterDelete = await service.deleteWatchlist('user-1', `wl-${count}`);

			expect(afterDelete.watchlists).toHaveLength(count - 1);
			expect(afterDelete.watchlists[0].symbols).toEqual([]);
			expect(afterDelete.activeWatchlistId).toBe(`wl-${count - 1}`);
			expect(repository.saveCalls).toHaveLength(4);
		}
	);

	it('admits a new Watchlist again once a deletion brings the count below the limit', async () => {
		const repository = new FakeWatchlistRepository();
		repository.seed('user-1', storedWatchlists(MAX_WATCHLISTS_PER_USER));
		const service = new WatchlistService(repository, () => 'wl-new');

		await service.deleteWatchlist('user-1', `wl-${MAX_WATCHLISTS_PER_USER}`);
		const result = await service.createWatchlist('user-1', 'Replacement');

		expect(result.document.watchlists).toHaveLength(MAX_WATCHLISTS_PER_USER);
	});

	it('applies the limit per authenticated user', async () => {
		const repository = new FakeWatchlistRepository();
		repository.seed('user-1', storedWatchlists(MAX_WATCHLISTS_PER_USER));
		const service = new WatchlistService(repository, () => 'wl-other');

		await expect(service.createWatchlist('user-1', 'Another')).rejects.toThrow(
			WatchlistLimitReachedError
		);
		const result = await service.createWatchlist('user-2', 'First');

		expect(result.document.watchlists).toHaveLength(1);
		expect((await service.loadWatchlists('user-1')).watchlists).toHaveLength(50);
	});
});
