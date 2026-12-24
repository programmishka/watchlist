import { parseStockSymbol } from '../../shared/stockSymbol';
import { MAX_TARGET_PRICE } from '../../shared/targetPrice';
import type { TargetPriceRepository, TargetPrices } from '../persistence/TargetPriceRepository';
import {
	InvalidSymbolError,
	InvalidTargetPriceError,
	TargetPriceLimitReachedError
} from './TargetPriceServiceErrors';

/**
 * Maximum number of retained Target Price entries per user (TASK-061). Counts
 * every stored key of the user's Target Price document, whether or not the
 * symbol is still in any Watchlist; a price shared by several Watchlists is
 * one entry. Only creating a new entry is rejected: updating an existing one
 * stays possible above the limit. A best-effort admission check, not an atomic
 * quota: KV has no compare-and-swap (ADR-004), so the decision can rest on a
 * stale read and a concurrent save can be lost; each write stores the snapshot
 * it read plus at most one entry. Clearing a Target Price (TASK-068) removes
 * its key and so frees one slot.
 */
export const MAX_TARGET_PRICES_PER_USER = 5_000;

/**
 * TASK-038: applies the same canonical trim -> uppercase -> length -> grammar
 * rule as stock addition (`#lib/shared/stockSymbol.ts`), closing the
 * inconsistency where this route previously only trimmed its path symbol —
 * see `docs/security/input-boundary-audit.md` §4. `parseStockSymbol` is a
 * pure shared module, not a `watchlist` import, so this preserves TASK-010's
 * rule that `TargetPriceService` must not depend on the `watchlist` module.
 */
function assertValidSymbol(symbol: string): string {
	const parsed = parseStockSymbol(symbol);
	if (!parsed.valid) {
		throw new InvalidSymbolError(symbol);
	}
	return parsed.symbol;
}

function assertValidTargetPrice(targetPrice: number): void {
	if (!Number.isFinite(targetPrice) || targetPrice <= 0 || targetPrice > MAX_TARGET_PRICE) {
		throw new InvalidTargetPriceError(targetPrice);
	}
}

export class TargetPriceService {
	constructor(private readonly repository: TargetPriceRepository) {}

	async loadTargetPrices(userId: string): Promise<TargetPrices> {
		return this.repository.get(userId);
	}

	async getTargetPrice(userId: string, symbol: string): Promise<number | undefined> {
		const normalizedSymbol = assertValidSymbol(symbol);

		const targetPrices = await this.repository.get(userId);
		return targetPrices[normalizedSymbol];
	}

	async setTargetPrice(userId: string, symbol: string, targetPrice: number): Promise<TargetPrices> {
		const normalizedSymbol = assertValidSymbol(symbol);
		assertValidTargetPrice(targetPrice);

		const current = await this.repository.get(userId);
		if (
			!Object.hasOwn(current, normalizedSymbol) &&
			Object.keys(current).length >= MAX_TARGET_PRICES_PER_USER
		) {
			throw new TargetPriceLimitReachedError();
		}

		const updated: TargetPrices = { ...current, [normalizedSymbol]: targetPrice };

		await this.repository.save(userId, updated);
		return updated;
	}

	/**
	 * Removes the stored entry for the canonical symbol, preserving every other
	 * entry; nothing (no zero, null or tombstone) replaces it. Clearing an absent
	 * entry is an idempotent success without a write. No capacity check applies,
	 * so clearing works at or above `MAX_TARGET_PRICES_PER_USER`, including for
	 * legacy over-limit documents. Like every Valuation write this is a
	 * read-modify-write without compare-and-swap (ADR-004): a concurrent save or
	 * clear can be lost (last writer wins).
	 */
	async clearTargetPrice(userId: string, symbol: string): Promise<TargetPrices> {
		const normalizedSymbol = assertValidSymbol(symbol);

		const current = await this.repository.get(userId);
		if (!Object.hasOwn(current, normalizedSymbol)) {
			return current;
		}

		const updated: TargetPrices = { ...current };
		delete updated[normalizedSymbol];

		await this.repository.save(userId, updated);
		return updated;
	}
}
