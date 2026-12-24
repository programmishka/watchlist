import { describe, expect, it } from 'vitest';
import { MAX_WATCHLIST_NAME_LENGTH } from '../../shared/watchlistName';
import { MAX_STOCK_SYMBOL_LENGTH } from '../../shared/stockSymbol';
import { MAX_TARGET_PRICES_PER_USER } from '../target-price/TargetPriceService';
import { MAX_STOCKS_PER_WATCHLIST, MAX_WATCHLISTS_PER_USER } from '../watchlist/WatchlistService';
import { CloudflareKvTargetPriceRepository } from './CloudflareKvTargetPriceRepository';
import { CloudflareKvWatchlistRepository } from './CloudflareKvWatchlistRepository';
import type { KvNamespaceLike } from './KvNamespaceLike';
import type { TargetPrices } from './TargetPriceRepository';
import type { WatchlistsDocument } from './WatchlistRepository';

/**
 * TASK-061 serialization evidence: the largest Valuation documents that the
 * current admission rules can produce, serialized by the real KV repositories
 * and measured in UTF-8 bytes, stay far below the Workers KV value limit of
 * 25 MiB (https://developers.cloudflare.com/kv/platform/limits/). Legacy
 * documents written before the current field bounds are not covered: their
 * content was never inspected.
 */
const KV_VALUE_LIMIT_BYTES = 25 * 1024 * 1024;

class RecordingKv implements KvNamespaceLike {
	readonly values = new Map<string, string>();

	async get(key: string): Promise<string | null> {
		return this.values.get(key) ?? null;
	}

	async put(key: string, value: string): Promise<void> {
		this.values.set(key, value);
	}
}

function utf8Bytes(value: string): number {
	return new TextEncoder().encode(value).length;
}

/** A distinct canonical symbol of exactly the maximum length (ASCII: 1 byte per character, no JSON escaping). */
function maxLengthSymbol(index: number): string {
	return `S${String(index).padStart(MAX_STOCK_SYMBOL_LENGTH - 1, '0')}`;
}

/**
 * The longest JSON number text an admissible Target Price (finite, > 0,
 * ≤ 1,000,000, no decimal limit) can serialize to: 24 characters in plain
 * notation between 1e-6 and 1e-5. Exponent notation (below 1e-6) and values
 * near the upper bound are shorter.
 */
const LONGEST_TARGET_PRICE = 0.0000012345678901234567;

describe('Valuation KV document sizes at the TASK-061 limits', () => {
	it('uses an admissible Target Price with the longest JSON representation', () => {
		expect(JSON.stringify(LONGEST_TARGET_PRICE)).toHaveLength(24);
	});

	it('keeps the worst-case watchlists document far below the KV value limit', async () => {
		// Control characters are legal in a name and serialize as six-byte
		// `\u00XX` escapes, the largest per-UTF-16-code-unit JSON form
		// (lone surrogates are escaped the same way; other characters need at
		// most three bytes per code unit).
		const worstName = '\u0001'.repeat(MAX_WATCHLIST_NAME_LENGTH);
		expect(utf8Bytes(JSON.stringify(worstName))).toBe(2 + 6 * MAX_WATCHLIST_NAME_LENGTH);

		let symbolIndex = 0;
		const watchlists = Array.from({ length: MAX_WATCHLISTS_PER_USER }, () => ({
			id: crypto.randomUUID(),
			name: worstName,
			symbols: Array.from({ length: MAX_STOCKS_PER_WATCHLIST }, () =>
				maxLengthSymbol(++symbolIndex)
			)
		}));
		const document: WatchlistsDocument = { activeWatchlistId: watchlists[0].id, watchlists };
		const kv = new RecordingKv();

		await new CloudflareKvWatchlistRepository(kv).save('user-1', document);
		const bytes = utf8Bytes(kv.values.get('user:user-1:watchlists') as string);

		// Measured: 1,168,475 bytes = 50 Watchlists × 23,367 bytes + 49 commas + 76 bytes of
		// document overhead (about 1.11 MiB, 4.5 % of the KV value limit).
		expect(bytes).toBe(1_168_475);
		expect(bytes).toBeLessThan(KV_VALUE_LIMIT_BYTES / 20);
		expect((await new CloudflareKvWatchlistRepository(kv).get('user-1')).watchlists).toHaveLength(
			MAX_WATCHLISTS_PER_USER
		);
	});

	it('keeps the worst-case target-prices document far below the KV value limit', async () => {
		const targetPrices: TargetPrices = {};
		for (let index = 1; index <= MAX_TARGET_PRICES_PER_USER; index++) {
			targetPrices[maxLengthSymbol(index)] = LONGEST_TARGET_PRICE;
		}
		const kv = new RecordingKv();

		await new CloudflareKvTargetPriceRepository(kv).save('user-1', targetPrices);
		const bytes = utf8Bytes(kv.values.get('user:user-1:target-prices') as string);

		// Measured: 240,001 bytes (5,000 entries × 48 bytes + braces; about 0.9 % of the limit).
		expect(bytes).toBe(240_001);
		expect(bytes).toBeLessThan(KV_VALUE_LIMIT_BYTES / 100);
		expect(Object.keys(await new CloudflareKvTargetPriceRepository(kv).get('user-1'))).toHaveLength(
			MAX_TARGET_PRICES_PER_USER
		);
	});

	it('reads a legacy over-limit document completely, without truncation', async () => {
		const kv = new RecordingKv();
		const legacyWatchlists: WatchlistsDocument = {
			activeWatchlistId: 'wl-1',
			watchlists: Array.from({ length: MAX_WATCHLISTS_PER_USER + 10 }, (_, index) => ({
				id: `wl-${index + 1}`,
				name: `Legacy ${index + 1}`,
				symbols: [maxLengthSymbol(index)]
			}))
		};
		const legacyTargetPrices: TargetPrices = {};
		for (let index = 1; index <= MAX_TARGET_PRICES_PER_USER + 10; index++) {
			legacyTargetPrices[maxLengthSymbol(index)] = index;
		}
		await kv.put('user:user-1:watchlists', JSON.stringify(legacyWatchlists));
		await kv.put('user:user-1:target-prices', JSON.stringify(legacyTargetPrices));

		expect(await new CloudflareKvWatchlistRepository(kv).get('user-1')).toEqual(legacyWatchlists);
		expect(await new CloudflareKvTargetPriceRepository(kv).get('user-1')).toEqual(
			legacyTargetPrices
		);
	});
});
