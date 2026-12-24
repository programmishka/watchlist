import type {
	Watchlist,
	WatchlistRepository,
	WatchlistsDocument
} from '../persistence/WatchlistRepository';
import { isValidWatchlistName } from '../../shared/watchlistName';
import {
	DuplicateSymbolError,
	InvalidSymbolError,
	InvalidWatchlistNameError,
	SymbolNotFoundError,
	WatchlistLimitReachedError,
	WatchlistNotFoundError,
	WatchlistStockLimitReachedError
} from './WatchlistServiceErrors';

export interface CreateWatchlistResult {
	watchlist: Watchlist;
	document: WatchlistsDocument;
}

/**
 * Maximum number of stocks a single Watchlist may contain (TASK-038). Bounds
 * provider/application work, persistence growth, and composition/allocation/
 * rendering workload for a single Watchlist.
 */
export const MAX_STOCKS_PER_WATCHLIST = 1_000;

/**
 * Maximum number of Watchlists a user may own (TASK-061). Counts every stored
 * Watchlist in the user's document. A best-effort admission check, not an
 * atomic quota: KV has no compare-and-swap (ADR-004), so the decision can rest
 * on a stale read and a concurrent creation can be lost. Each write stores the
 * snapshot it read plus one Watchlist, so it never exceeds the limit unless the
 * document already did. Legacy documents above the limit stay readable,
 * selectable and deletable; only further creation is rejected.
 */
export const MAX_WATCHLISTS_PER_USER = 50;

/** Isolated for deterministic testing; defaults to a platform-standard UUID. */
export type WatchlistIdGenerator = () => string;

function normalize(value: string): string {
	return value.trim();
}

/**
 * Resolves the target by ID in the given document and checks every addition
 * precondition (existence, capacity, duplicate); returns the target's index.
 */
function admitSymbolAddition(
	document: WatchlistsDocument,
	watchlistId: string,
	symbol: string
): number {
	const watchlistIndex = document.watchlists.findIndex((w) => w.id === watchlistId);
	if (watchlistIndex === -1) {
		throw new WatchlistNotFoundError(watchlistId);
	}

	const watchlist = document.watchlists[watchlistIndex];
	if (watchlist.symbols.length >= MAX_STOCKS_PER_WATCHLIST) {
		throw new WatchlistStockLimitReachedError(watchlistId);
	}
	if (watchlist.symbols.includes(symbol)) {
		throw new DuplicateSymbolError(symbol, watchlistId);
	}
	return watchlistIndex;
}

export class WatchlistService {
	constructor(
		private readonly repository: WatchlistRepository,
		private readonly generateWatchlistId: WatchlistIdGenerator = () => crypto.randomUUID()
	) {}

	async loadWatchlists(userId: string): Promise<WatchlistsDocument> {
		return this.repository.get(userId);
	}

	async createWatchlist(userId: string, name: string): Promise<CreateWatchlistResult> {
		const trimmedName = normalize(name);
		if (!isValidWatchlistName(trimmedName)) {
			throw new InvalidWatchlistNameError(name);
		}

		const document = await this.repository.get(userId);
		if (document.watchlists.length >= MAX_WATCHLISTS_PER_USER) {
			throw new WatchlistLimitReachedError();
		}

		const watchlist: Watchlist = {
			id: this.generateWatchlistId(),
			name: trimmedName,
			symbols: []
		};
		const updatedDocument: WatchlistsDocument = {
			activeWatchlistId: watchlist.id,
			watchlists: [...document.watchlists, watchlist]
		};

		await this.repository.save(userId, updatedDocument);
		return { watchlist, document: updatedDocument };
	}

	async selectActiveWatchlist(userId: string, watchlistId: string): Promise<WatchlistsDocument> {
		const document = await this.repository.get(userId);
		if (!document.watchlists.some((watchlist) => watchlist.id === watchlistId)) {
			throw new WatchlistNotFoundError(watchlistId);
		}

		const updatedDocument: WatchlistsDocument = { ...document, activeWatchlistId: watchlistId };
		await this.repository.save(userId, updatedDocument);
		return updatedDocument;
	}

	/**
	 * Deletes exactly the Watchlist named by `watchlistId` (TASK-069, SDI-01);
	 * the stored active selection never chooses the target. A missing or foreign
	 * ID is `WatchlistNotFoundError` with no write. Deleting the active
	 * Watchlist selects the previous one in order, or the new first one when the
	 * first was deleted, and none when it was the last; deleting any other
	 * Watchlist keeps the stored active selection. Still a whole-document
	 * read-modify-write without compare-and-swap (ADR-004).
	 */
	async deleteWatchlist(userId: string, watchlistId: string): Promise<WatchlistsDocument> {
		const document = await this.repository.get(userId);
		const deletedIndex = document.watchlists.findIndex((watchlist) => watchlist.id === watchlistId);
		if (deletedIndex === -1) {
			throw new WatchlistNotFoundError(watchlistId);
		}

		const remaining = document.watchlists.filter((_, index) => index !== deletedIndex);
		let newActiveWatchlistId = document.activeWatchlistId;
		if (watchlistId === document.activeWatchlistId) {
			if (remaining.length === 0) {
				newActiveWatchlistId = undefined;
			} else if (deletedIndex === 0) {
				newActiveWatchlistId = remaining[0].id;
			} else {
				newActiveWatchlistId = document.watchlists[deletedIndex - 1].id;
			}
		}

		const updatedDocument: WatchlistsDocument = {
			activeWatchlistId: newActiveWatchlistId,
			watchlists: remaining
		};
		await this.repository.save(userId, updatedDocument);
		return updatedDocument;
	}

	async addSymbol(
		userId: string,
		watchlistId: string,
		symbol: string
	): Promise<WatchlistsDocument> {
		const trimmedSymbol = normalize(symbol);
		if (trimmedSymbol.length === 0) {
			throw new InvalidSymbolError(symbol);
		}

		return this.commitAddSymbol(userId, watchlistId, trimmedSymbol);
	}

	/**
	 * Admission check only, with no write: rejects a missing Watchlist, a full
	 * Watchlist (`MAX_STOCKS_PER_WATCHLIST`) or a duplicate symbol, so
	 * `AddStockToWatchlistService` never pays for a provider call on an addition
	 * that cannot succeed (TASK-038). Its snapshot is deliberately not kept:
	 * `commitAddSymbol` reads the document again (TASK-070, SDI-02).
	 */
	async prepareAddSymbol(userId: string, watchlistId: string, symbol: string): Promise<void> {
		const document = await this.repository.get(userId);
		admitSymbolAddition(document, watchlistId, symbol);
	}

	/**
	 * Reads the latest available document, re-resolves the same Watchlist ID,
	 * checks every precondition again and writes the addition into that
	 * snapshot, keeping its other Watchlists and active selection. Nothing
	 * asynchronous runs between this read and the write. A mitigation, not a
	 * compare-and-swap: a write committed after this read, or one the read does
	 * not yet observe (KV eventual consistency), can still be lost (ADR-004).
	 */
	async commitAddSymbol(
		userId: string,
		watchlistId: string,
		symbol: string
	): Promise<WatchlistsDocument> {
		const document = await this.repository.get(userId);
		const watchlistIndex = admitSymbolAddition(document, watchlistId, symbol);
		const watchlist = document.watchlists[watchlistIndex];
		const updatedWatchlist: Watchlist = {
			...watchlist,
			symbols: [...watchlist.symbols, symbol]
		};
		const updatedDocument: WatchlistsDocument = {
			...document,
			watchlists: document.watchlists.map((w, index) =>
				index === watchlistIndex ? updatedWatchlist : w
			)
		};

		await this.repository.save(userId, updatedDocument);
		return updatedDocument;
	}

	async removeSymbol(
		userId: string,
		watchlistId: string,
		symbol: string
	): Promise<WatchlistsDocument> {
		const trimmedSymbol = normalize(symbol);
		if (trimmedSymbol.length === 0) {
			throw new InvalidSymbolError(symbol);
		}

		const document = await this.repository.get(userId);
		const watchlistIndex = document.watchlists.findIndex((w) => w.id === watchlistId);
		if (watchlistIndex === -1) {
			throw new WatchlistNotFoundError(watchlistId);
		}

		const watchlist = document.watchlists[watchlistIndex];
		if (!watchlist.symbols.includes(trimmedSymbol)) {
			throw new SymbolNotFoundError(trimmedSymbol, watchlistId);
		}

		const updatedWatchlist: Watchlist = {
			...watchlist,
			symbols: watchlist.symbols.filter((s) => s !== trimmedSymbol)
		};
		const updatedDocument: WatchlistsDocument = {
			...document,
			watchlists: document.watchlists.map((w, index) =>
				index === watchlistIndex ? updatedWatchlist : w
			)
		};

		await this.repository.save(userId, updatedDocument);
		return updatedDocument;
	}
}
