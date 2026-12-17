import { describe, expect, it } from 'vitest';
import { MAX_TARGET_PRICE } from '../../shared/targetPrice';
import { CloudflareKvTargetPriceRepository } from '../persistence/CloudflareKvTargetPriceRepository';
import type { KvNamespaceLike } from '../persistence/KvNamespaceLike';
import { PersistenceError } from '../persistence/PersistenceError';
import type { TargetPriceRepository, TargetPrices } from '../persistence/TargetPriceRepository';
import { MAX_TARGET_PRICES_PER_USER, TargetPriceService } from './TargetPriceService';
import {
	InvalidSymbolError,
	InvalidTargetPriceError,
	TargetPriceLimitReachedError
} from './TargetPriceServiceErrors';

class FakeTargetPriceRepository implements TargetPriceRepository {
	private readonly store = new Map<string, TargetPrices>();
	getCalls = 0;
	saveCalls: { userId: string; targetPrices: TargetPrices }[] = [];

	async get(userId: string): Promise<TargetPrices> {
		this.getCalls++;
		return this.store.get(userId) ?? {};
	}

	async save(userId: string, targetPrices: TargetPrices): Promise<void> {
		this.saveCalls.push({ userId, targetPrices });
		this.store.set(userId, targetPrices);
	}

	seed(userId: string, targetPrices: TargetPrices): void {
		this.store.set(userId, targetPrices);
	}
}

describe('TargetPriceService.loadTargetPrices', () => {
	it('returns the persisted document for an existing user', async () => {
		const repository = new FakeTargetPriceRepository();
		repository.seed('user-1', { AAPL: 200, 'SAP.DE': 220 });
		const service = new TargetPriceService(repository);

		expect(await service.loadTargetPrices('user-1')).toEqual({ AAPL: 200, 'SAP.DE': 220 });
	});

	it('returns {} for a user with no persisted Target Prices, without saving', async () => {
		const repository = new FakeTargetPriceRepository();
		const service = new TargetPriceService(repository);

		expect(await service.loadTargetPrices('user-1')).toEqual({});
		expect(repository.saveCalls).toHaveLength(0);
	});

	it('propagates a repository read failure unchanged', async () => {
		const failingRepository: TargetPriceRepository = {
			get: async () => {
				throw new Error('simulated KV read failure');
			},
			save: async () => {}
		};
		const service = new TargetPriceService(failingRepository);

		await expect(service.loadTargetPrices('user-1')).rejects.toThrow('simulated KV read failure');
	});
});

describe('TargetPriceService.getTargetPrice', () => {
	it('returns the existing Target Price for a symbol', async () => {
		const repository = new FakeTargetPriceRepository();
		repository.seed('user-1', { AAPL: 200 });
		const service = new TargetPriceService(repository);

		expect(await service.getTargetPrice('user-1', 'AAPL')).toBe(200);
	});

	it('preserves a decimal Target Price without rounding', async () => {
		const repository = new FakeTargetPriceRepository();
		repository.seed('user-1', { AAPL: 200.5 });
		const service = new TargetPriceService(repository);

		expect(await service.getTargetPrice('user-1', 'AAPL')).toBe(200.5);
	});

	it('returns undefined for a missing Target Price without throwing', async () => {
		const repository = new FakeTargetPriceRepository();
		const service = new TargetPriceService(repository);

		await expect(service.getTargetPrice('user-1', 'AAPL')).resolves.toBeUndefined();
	});

	it('trims surrounding whitespace before lookup', async () => {
		const repository = new FakeTargetPriceRepository();
		repository.seed('user-1', { 'GAW.L': 185 });
		const service = new TargetPriceService(repository);

		expect(await service.getTargetPrice('user-1', '  GAW.L  ')).toBe(185);
	});

	it('rejects an empty symbol before repository access', async () => {
		const repository = new FakeTargetPriceRepository();
		const service = new TargetPriceService(repository);

		await expect(service.getTargetPrice('user-1', '')).rejects.toThrow(InvalidSymbolError);
		expect(repository.getCalls).toBe(0);
	});

	it('rejects a whitespace-only symbol before repository access', async () => {
		const repository = new FakeTargetPriceRepository();
		const service = new TargetPriceService(repository);

		await expect(service.getTargetPrice('user-1', '   ')).rejects.toThrow(InvalidSymbolError);
		expect(repository.getCalls).toBe(0);
	});

	it('treats differently-cased symbols as the same identity (TASK-038, supersedes prior trim-only behavior)', async () => {
		const repository = new FakeTargetPriceRepository();
		repository.seed('user-1', { AAPL: 200 });
		const service = new TargetPriceService(repository);

		expect(await service.getTargetPrice('user-1', 'aapl')).toBe(200);
	});

	it('rejects a syntactically invalid symbol before repository access (TASK-038)', async () => {
		const repository = new FakeTargetPriceRepository();
		const service = new TargetPriceService(repository);

		await expect(service.getTargetPrice('user-1', 'AAPL!')).rejects.toThrow(InvalidSymbolError);
		expect(repository.getCalls).toBe(0);
	});

	it('rejects an over-length symbol before repository access (TASK-038)', async () => {
		const repository = new FakeTargetPriceRepository();
		const service = new TargetPriceService(repository);

		await expect(service.getTargetPrice('user-1', 'A'.repeat(21))).rejects.toThrow(
			InvalidSymbolError
		);
		expect(repository.getCalls).toBe(0);
	});
});

describe('TargetPriceService.setTargetPrice', () => {
	it('creates a new Target Price starting from an empty document', async () => {
		const repository = new FakeTargetPriceRepository();
		const service = new TargetPriceService(repository);

		const result = await service.setTargetPrice('user-1', 'AAPL', 200);

		expect(result).toEqual({ AAPL: 200 });
		expect(repository.saveCalls).toEqual([{ userId: 'user-1', targetPrices: { AAPL: 200 } }]);
	});

	it('adds a new entry to an existing document, preserving other values', async () => {
		const repository = new FakeTargetPriceRepository();
		repository.seed('user-1', { 'SAP.DE': 220 });
		const service = new TargetPriceService(repository);

		const result = await service.setTargetPrice('user-1', 'AAPL', 200);

		expect(result).toEqual({ 'SAP.DE': 220, AAPL: 200 });
	});

	it('replaces an existing Target Price', async () => {
		const repository = new FakeTargetPriceRepository();
		repository.seed('user-1', { AAPL: 200 });
		const service = new TargetPriceService(repository);

		const result = await service.setTargetPrice('user-1', 'AAPL', 205.5);

		expect(result).toEqual({ AAPL: 205.5 });
	});

	it('allows setting the same value again', async () => {
		const repository = new FakeTargetPriceRepository();
		repository.seed('user-1', { AAPL: 200 });
		const service = new TargetPriceService(repository);

		const result = await service.setTargetPrice('user-1', 'AAPL', 200);

		expect(result).toEqual({ AAPL: 200 });
		expect(repository.saveCalls).toHaveLength(1);
	});

	it('preserves decimal values exactly', async () => {
		const repository = new FakeTargetPriceRepository();
		const service = new TargetPriceService(repository);

		const result = await service.setTargetPrice('user-1', 'AAPL', 200.75);

		expect(result.AAPL).toBe(200.75);
	});

	it('trims surrounding whitespace from the symbol before persisting', async () => {
		const repository = new FakeTargetPriceRepository();
		const service = new TargetPriceService(repository);

		const result = await service.setTargetPrice('user-1', '  GAW.L  ', 150);

		expect(result).toEqual({ 'GAW.L': 150 });
	});

	it('rejects an empty symbol before repository access', async () => {
		const repository = new FakeTargetPriceRepository();
		const service = new TargetPriceService(repository);

		await expect(service.setTargetPrice('user-1', '', 200)).rejects.toThrow(InvalidSymbolError);
		expect(repository.getCalls).toBe(0);
		expect(repository.saveCalls).toHaveLength(0);
	});

	it('rejects a whitespace-only symbol before repository access', async () => {
		const repository = new FakeTargetPriceRepository();
		const service = new TargetPriceService(repository);

		await expect(service.setTargetPrice('user-1', '   ', 200)).rejects.toThrow(InvalidSymbolError);
		expect(repository.getCalls).toBe(0);
		expect(repository.saveCalls).toHaveLength(0);
	});

	it.each([
		['zero', 0],
		['negative', -10],
		['NaN', Number.NaN],
		['Infinity', Number.POSITIVE_INFINITY],
		['-Infinity', Number.NEGATIVE_INFINITY]
	])('rejects a %s target price before repository access', async (_label, targetPrice) => {
		const repository = new FakeTargetPriceRepository();
		const service = new TargetPriceService(repository);

		await expect(service.setTargetPrice('user-1', 'AAPL', targetPrice)).rejects.toThrow(
			InvalidTargetPriceError
		);
		expect(repository.getCalls).toBe(0);
		expect(repository.saveCalls).toHaveLength(0);
	});

	it('persists Yahoo-style symbols unchanged, without rewriting them', async () => {
		const repository = new FakeTargetPriceRepository();
		const service = new TargetPriceService(repository);

		const result = await service.setTargetPrice('user-1', 'HEXA-B.ST', 99);

		expect(result).toEqual({ 'HEXA-B.ST': 99 });
	});

	it('uppercases a lowercase symbol before persisting, unifying it with the canonical stock-add identity (TASK-038)', async () => {
		const repository = new FakeTargetPriceRepository();
		const service = new TargetPriceService(repository);

		const result = await service.setTargetPrice('user-1', 'aapl', 200);

		expect(result).toEqual({ AAPL: 200 });
	});

	it('rejects a syntactically invalid symbol before repository access (TASK-038)', async () => {
		const repository = new FakeTargetPriceRepository();
		const service = new TargetPriceService(repository);

		await expect(service.setTargetPrice('user-1', 'AAPL!', 200)).rejects.toThrow(
			InvalidSymbolError
		);
		expect(repository.getCalls).toBe(0);
		expect(repository.saveCalls).toHaveLength(0);
	});

	it('rejects an over-length symbol before repository access (TASK-038)', async () => {
		const repository = new FakeTargetPriceRepository();
		const service = new TargetPriceService(repository);

		await expect(service.setTargetPrice('user-1', 'A'.repeat(21), 200)).rejects.toThrow(
			InvalidSymbolError
		);
		expect(repository.getCalls).toBe(0);
		expect(repository.saveCalls).toHaveLength(0);
	});

	it('accepts the maximum valid target price', async () => {
		const repository = new FakeTargetPriceRepository();
		const service = new TargetPriceService(repository);

		const result = await service.setTargetPrice('user-1', 'AAPL', MAX_TARGET_PRICE);

		expect(result).toEqual({ AAPL: MAX_TARGET_PRICE });
	});

	it('rejects a target price above the maximum before repository access', async () => {
		const repository = new FakeTargetPriceRepository();
		const service = new TargetPriceService(repository);

		await expect(
			service.setTargetPrice('user-1', 'AAPL', MAX_TARGET_PRICE + 0.0001)
		).rejects.toThrow(InvalidTargetPriceError);
		expect(repository.getCalls).toBe(0);
		expect(repository.saveCalls).toHaveLength(0);
	});

	it('accepts a multi-decimal value below the maximum, proving no two-decimal restriction was introduced', async () => {
		const repository = new FakeTargetPriceRepository();
		const service = new TargetPriceService(repository);

		const result = await service.setTargetPrice('user-1', 'AAPL', 123.456789);

		expect(result).toEqual({ AAPL: 123.456789 });
	});

	it('propagates a repository save failure rather than reporting success', async () => {
		const failingRepository: TargetPriceRepository = {
			get: async () => ({}),
			save: async () => {
				throw new Error('simulated KV write failure');
			}
		};
		const service = new TargetPriceService(failingRepository);

		await expect(service.setTargetPrice('user-1', 'AAPL', 200)).rejects.toThrow(
			'simulated KV write failure'
		);
	});
});

describe('TargetPriceService independence', () => {
	it('operates using only a TargetPriceRepository — no other dependency is accepted', async () => {
		// TargetPriceService's constructor only accepts a TargetPriceRepository.
		// There is no parameter through which a WatchlistRepository, WatchlistService,
		// MarketDataProvider, or AuthenticationContext could be supplied.
		const repository = new FakeTargetPriceRepository();
		const service = new TargetPriceService(repository);

		const result = await service.setTargetPrice('user-1', 'AAPL', 200);

		expect(result).toEqual({ AAPL: 200 });
	});

	it('returns the raw numeric Target Price without calculating distance or savings', async () => {
		const repository = new FakeTargetPriceRepository();
		repository.seed('user-1', { AAPL: 200 });
		const service = new TargetPriceService(repository);

		const result = await service.getTargetPrice('user-1', 'AAPL');

		expect(result).toBe(200);
		expect(typeof result).toBe('number');
	});
});

describe('TargetPriceService user isolation', () => {
	it('keeps Target Prices for different users isolated on a shared repository', async () => {
		const repository = new FakeTargetPriceRepository();
		const service = new TargetPriceService(repository);

		await service.setTargetPrice('user-1', 'AAPL', 200);
		await service.setTargetPrice('user-2', 'AAPL', 250);
		await service.setTargetPrice('user-1', 'AAPL', 210);

		expect(await service.getTargetPrice('user-1', 'AAPL')).toBe(210);
		expect(await service.getTargetPrice('user-2', 'AAPL')).toBe(250);
	});
});

/** `count` distinct canonical stored symbols (`S1` … `S<count>`), each with a Target Price. */
function storedTargetPrices(count: number): TargetPrices {
	const targetPrices: TargetPrices = {};
	for (let index = 1; index <= count; index++) {
		targetPrices[`S${index}`] = index;
	}
	return targetPrices;
}

describe('TargetPriceService retained Target Price capacity (TASK-061)', () => {
	it('uses the production limit of 5,000 retained entries per user', () => {
		expect(MAX_TARGET_PRICES_PER_USER).toBe(5_000);
	});

	it('creates a new entry below the limit, reaching exactly the limit', async () => {
		const repository = new FakeTargetPriceRepository();
		repository.seed('user-1', storedTargetPrices(MAX_TARGET_PRICES_PER_USER - 1));
		const service = new TargetPriceService(repository);

		const result = await service.setTargetPrice('user-1', 'AAPL', 200);

		expect(Object.keys(result)).toHaveLength(MAX_TARGET_PRICES_PER_USER);
		expect(result.AAPL).toBe(200);
		expect(repository.saveCalls).toHaveLength(1);
	});

	it('rejects the next new entry after the limit was reached, without a second write', async () => {
		const repository = new FakeTargetPriceRepository();
		repository.seed('user-1', storedTargetPrices(MAX_TARGET_PRICES_PER_USER - 1));
		const service = new TargetPriceService(repository);

		await service.setTargetPrice('user-1', 'AAPL', 200);
		await expect(service.setTargetPrice('user-1', 'MSFT', 400)).rejects.toThrow(
			TargetPriceLimitReachedError
		);

		expect(repository.saveCalls).toHaveLength(1);
		expect(await service.getTargetPrice('user-1', 'MSFT')).toBeUndefined();
	});

	it('rejects a new entry at exactly the limit without any write and leaves the document unchanged', async () => {
		const repository = new FakeTargetPriceRepository();
		const stored = storedTargetPrices(MAX_TARGET_PRICES_PER_USER);
		repository.seed('user-1', stored);
		const service = new TargetPriceService(repository);

		await expect(service.setTargetPrice('user-1', 'AAPL', 200)).rejects.toThrow(
			TargetPriceLimitReachedError
		);

		expect(repository.saveCalls).toHaveLength(0);
		expect(await service.loadTargetPrices('user-1')).toEqual(storedTargetPrices(5_000));
	});

	it('rejects a new entry for a legacy over-limit document without truncating it', async () => {
		const repository = new FakeTargetPriceRepository();
		repository.seed('user-1', storedTargetPrices(MAX_TARGET_PRICES_PER_USER + 3));
		const service = new TargetPriceService(repository);

		await expect(service.setTargetPrice('user-1', 'AAPL', 200)).rejects.toThrow(
			TargetPriceLimitReachedError
		);

		expect(repository.saveCalls).toHaveLength(0);
		expect(Object.keys(await service.loadTargetPrices('user-1'))).toHaveLength(5_003);
	});

	it.each([
		['exactly at', MAX_TARGET_PRICES_PER_USER],
		['above', MAX_TARGET_PRICES_PER_USER + 3]
	])('updates an existing entry %s the limit, preserving every other entry', async (_, count) => {
		const repository = new FakeTargetPriceRepository();
		repository.seed('user-1', storedTargetPrices(count));
		const service = new TargetPriceService(repository);

		const result = await service.setTargetPrice('user-1', 's1', 123.456);

		expect(result.S1).toBe(123.456);
		expect(Object.keys(result)).toHaveLength(count);
		expect(result).toEqual({ ...storedTargetPrices(count), S1: 123.456 });
		expect(repository.saveCalls).toHaveLength(1);
	});

	it('allows setting the same value again for an existing entry at the limit', async () => {
		const repository = new FakeTargetPriceRepository();
		repository.seed('user-1', storedTargetPrices(MAX_TARGET_PRICES_PER_USER));
		const service = new TargetPriceService(repository);

		const result = await service.setTargetPrice('user-1', 'S7', 7);

		expect(result.S7).toBe(7);
		expect(repository.saveCalls).toHaveLength(1);
	});

	it('a zero or negative value stays an invalid input at the limit and is never treated as clearing', async () => {
		const repository = new FakeTargetPriceRepository();
		repository.seed('user-1', storedTargetPrices(MAX_TARGET_PRICES_PER_USER));
		const service = new TargetPriceService(repository);

		await expect(service.setTargetPrice('user-1', 'S1', 0)).rejects.toThrow(
			InvalidTargetPriceError
		);
		await expect(service.setTargetPrice('user-1', 'S1', -1)).rejects.toThrow(
			InvalidTargetPriceError
		);
		expect(repository.saveCalls).toHaveLength(0);
		expect((await service.loadTargetPrices('user-1')).S1).toBe(1);
	});

	it('keeps input validation ahead of the capacity check, before any repository access', async () => {
		const repository = new FakeTargetPriceRepository();
		repository.seed('user-1', storedTargetPrices(MAX_TARGET_PRICES_PER_USER));
		const service = new TargetPriceService(repository);

		await expect(service.setTargetPrice('user-1', 'SAP..DE', 200)).rejects.toThrow(
			InvalidSymbolError
		);
		await expect(service.setTargetPrice('user-1', 'NEW', Number.NaN)).rejects.toThrow(
			InvalidTargetPriceError
		);
		expect(repository.getCalls).toBe(0);
		expect(repository.saveCalls).toHaveLength(0);
	});

	it('counts stored entries, including legacy non-canonical keys, without changing symbol identity', async () => {
		// A legacy lowercase key is a separate stored entry; the canonical `AAPL`
		// is a new entry and does not update or replace it.
		const repository = new FakeTargetPriceRepository();
		repository.seed('user-1', {
			...storedTargetPrices(MAX_TARGET_PRICES_PER_USER - 1),
			aapl: 150
		});
		const service = new TargetPriceService(repository);

		await expect(service.setTargetPrice('user-1', 'AAPL', 200)).rejects.toThrow(
			TargetPriceLimitReachedError
		);
		expect(repository.saveCalls).toHaveLength(0);
		expect((await service.loadTargetPrices('user-1')).aapl).toBe(150);
	});

	it('applies the limit per authenticated user', async () => {
		const repository = new FakeTargetPriceRepository();
		repository.seed('user-1', storedTargetPrices(MAX_TARGET_PRICES_PER_USER));
		const service = new TargetPriceService(repository);

		await expect(service.setTargetPrice('user-1', 'AAPL', 200)).rejects.toThrow(
			TargetPriceLimitReachedError
		);
		expect(await service.setTargetPrice('user-2', 'AAPL', 250)).toEqual({ AAPL: 250 });
		expect(Object.keys(await service.loadTargetPrices('user-1'))).toHaveLength(5_000);
	});
});

describe('TargetPriceService.clearTargetPrice (TASK-068)', () => {
	it('removes only the requested entry and preserves every other entry', async () => {
		const repository = new FakeTargetPriceRepository();
		repository.seed('user-1', { AAPL: 200, 'SAP.DE': 220, MSFT: 410.5 });
		const service = new TargetPriceService(repository);

		const result = await service.clearTargetPrice('user-1', 'SAP.DE');

		expect(result).toEqual({ AAPL: 200, MSFT: 410.5 });
		expect(Object.hasOwn(result, 'SAP.DE')).toBe(false);
		expect(repository.saveCalls).toEqual([
			{ userId: 'user-1', targetPrices: { AAPL: 200, MSFT: 410.5 } }
		]);
		expect(await service.getTargetPrice('user-1', 'SAP.DE')).toBeUndefined();
	});

	it('canonicalizes the symbol (trim, uppercase) before removing', async () => {
		const repository = new FakeTargetPriceRepository();
		repository.seed('user-1', { AAPL: 200, MSFT: 400 });
		const service = new TargetPriceService(repository);

		expect(await service.clearTargetPrice('user-1', '  aapl ')).toEqual({ MSFT: 400 });
	});

	it('is an idempotent success without a write when no entry exists', async () => {
		const repository = new FakeTargetPriceRepository();
		repository.seed('user-1', { MSFT: 400 });
		const service = new TargetPriceService(repository);

		expect(await service.clearTargetPrice('user-1', 'AAPL')).toEqual({ MSFT: 400 });
		expect(await service.clearTargetPrice('user-2', 'AAPL')).toEqual({});
		expect(repository.saveCalls).toHaveLength(0);
	});

	it('clears the same symbol twice with exactly one write', async () => {
		const repository = new FakeTargetPriceRepository();
		repository.seed('user-1', { AAPL: 200 });
		const service = new TargetPriceService(repository);

		await service.clearTargetPrice('user-1', 'AAPL');
		await service.clearTargetPrice('user-1', 'AAPL');

		expect(repository.saveCalls).toEqual([{ userId: 'user-1', targetPrices: {} }]);
	});

	it.each([
		['empty', ''],
		['whitespace-only', '   '],
		['syntactically invalid', 'SAP..DE'],
		['over-length', 'A'.repeat(21)]
	])('rejects an %s symbol before repository access', async (_label, symbol) => {
		const repository = new FakeTargetPriceRepository();
		const service = new TargetPriceService(repository);

		await expect(service.clearTargetPrice('user-1', symbol)).rejects.toThrow(InvalidSymbolError);
		expect(repository.getCalls).toBe(0);
		expect(repository.saveCalls).toHaveLength(0);
	});

	it('does not address a legacy non-canonical key (the symbol policy is unchanged)', async () => {
		// `aapl` canonicalizes to `AAPL`; the stored lowercase key stays untouched.
		const repository = new FakeTargetPriceRepository();
		repository.seed('user-1', { aapl: 150 });
		const service = new TargetPriceService(repository);

		expect(await service.clearTargetPrice('user-1', 'aapl')).toEqual({ aapl: 150 });
		expect(repository.saveCalls).toHaveLength(0);
	});

	it('keeps users isolated', async () => {
		const repository = new FakeTargetPriceRepository();
		repository.seed('user-1', { AAPL: 200 });
		repository.seed('user-2', { AAPL: 250 });
		const service = new TargetPriceService(repository);

		await service.clearTargetPrice('user-1', 'AAPL');

		expect(await service.getTargetPrice('user-1', 'AAPL')).toBeUndefined();
		expect(await service.getTargetPrice('user-2', 'AAPL')).toBe(250);
	});

	it('propagates a repository read or write failure rather than reporting success', async () => {
		const failingRead = new TargetPriceService({
			get: async () => {
				throw new Error('simulated KV read failure');
			},
			save: async () => {}
		});
		const failingWrite = new TargetPriceService({
			get: async () => ({ AAPL: 200 }),
			save: async () => {
				throw new Error('simulated KV write failure');
			}
		});

		await expect(failingRead.clearTargetPrice('user-1', 'AAPL')).rejects.toThrow(
			'simulated KV read failure'
		);
		await expect(failingWrite.clearTargetPrice('user-1', 'AAPL')).rejects.toThrow(
			'simulated KV write failure'
		);
	});

	it('releases one slot at the limit, so a following new entry is admitted', async () => {
		const repository = new FakeTargetPriceRepository();
		repository.seed('user-1', storedTargetPrices(MAX_TARGET_PRICES_PER_USER));
		const service = new TargetPriceService(repository);

		await expect(service.setTargetPrice('user-1', 'AAPL', 200)).rejects.toThrow(
			TargetPriceLimitReachedError
		);
		const cleared = await service.clearTargetPrice('user-1', 'S1');
		expect(Object.keys(cleared)).toHaveLength(MAX_TARGET_PRICES_PER_USER - 1);

		const result = await service.setTargetPrice('user-1', 'AAPL', 200);

		expect(Object.keys(result)).toHaveLength(MAX_TARGET_PRICES_PER_USER);
		expect(result.AAPL).toBe(200);
		expect(result.S1).toBeUndefined();
		await expect(service.setTargetPrice('user-1', 'MSFT', 400)).rejects.toThrow(
			TargetPriceLimitReachedError
		);
	});

	it('clears entries of a legacy over-limit document; a new entry is admitted only below the limit', async () => {
		const repository = new FakeTargetPriceRepository();
		repository.seed('user-1', storedTargetPrices(MAX_TARGET_PRICES_PER_USER + 1));
		const service = new TargetPriceService(repository);

		expect(Object.keys(await service.clearTargetPrice('user-1', 'S1'))).toHaveLength(
			MAX_TARGET_PRICES_PER_USER
		);
		await expect(service.setTargetPrice('user-1', 'AAPL', 200)).rejects.toThrow(
			TargetPriceLimitReachedError
		);

		await service.clearTargetPrice('user-1', 'S2');
		const result = await service.setTargetPrice('user-1', 'AAPL', 200);

		expect(Object.keys(result)).toHaveLength(MAX_TARGET_PRICES_PER_USER);
	});
});

describe('TargetPriceService.clearTargetPrice through the KV repository (TASK-068)', () => {
	class CountingKv implements KvNamespaceLike {
		readonly store = new Map<string, string>();
		puts = 0;
		failNextPut = false;

		async get(key: string): Promise<string | null> {
			return this.store.get(key) ?? null;
		}

		async put(key: string, value: string): Promise<void> {
			if (this.failNextPut) {
				this.failNextPut = false;
				throw new Error('simulated KV write failure');
			}
			this.puts++;
			this.store.set(key, value);
		}
	}

	function seeded(documents: Record<string, TargetPrices>): CountingKv {
		const kv = new CountingKv();
		for (const [userId, targetPrices] of Object.entries(documents)) {
			kv.store.set(`user:${userId}:target-prices`, JSON.stringify(targetPrices));
		}
		return kv;
	}

	it('writes the same key without the cleared symbol and leaves other users untouched', async () => {
		const kv = seeded({ 'user-1': { AAPL: 200, 'SAP.DE': 220 }, 'user-2': { AAPL: 250 } });
		const service = new TargetPriceService(new CloudflareKvTargetPriceRepository(kv));

		await service.clearTargetPrice('user-1', 'AAPL');

		expect(kv.store.get('user:user-1:target-prices')).toBe('{"SAP.DE":220}');
		expect(kv.store.get('user:user-2:target-prices')).toBe('{"AAPL":250}');
		expect([...kv.store.keys()]).toEqual([
			'user:user-1:target-prices',
			'user:user-2:target-prices'
		]);
	});

	it('stores an empty document as {} after clearing the last entry, which reads back as empty', async () => {
		const kv = seeded({ 'user-1': { AAPL: 200 } });
		const repository = new CloudflareKvTargetPriceRepository(kv);
		const service = new TargetPriceService(repository);

		await service.clearTargetPrice('user-1', 'AAPL');

		expect(kv.store.get('user:user-1:target-prices')).toBe('{}');
		expect(await repository.get('user-1')).toEqual({});
	});

	it('makes no KV write for an absent entry, including when no document exists', async () => {
		const kv = seeded({ 'user-1': { MSFT: 400 } });
		const service = new TargetPriceService(new CloudflareKvTargetPriceRepository(kv));

		await service.clearTargetPrice('user-1', 'AAPL');
		await service.clearTargetPrice('user-2', 'AAPL');

		expect(kv.puts).toBe(0);
		expect(kv.store.has('user:user-2:target-prices')).toBe(false);
	});

	it('reports a KV write failure as PersistenceError and keeps the stored entry', async () => {
		const kv = seeded({ 'user-1': { AAPL: 200 } });
		kv.failNextPut = true;
		const service = new TargetPriceService(new CloudflareKvTargetPriceRepository(kv));

		await expect(service.clearTargetPrice('user-1', 'AAPL')).rejects.toThrow(PersistenceError);
		expect(kv.store.get('user:user-1:target-prices')).toBe('{"AAPL":200}');
	});

	it('reads and clears a legacy over-limit document, preserving every other entry', async () => {
		const legacy = storedTargetPrices(MAX_TARGET_PRICES_PER_USER + 3);
		const kv = seeded({ 'user-1': legacy });
		const repository = new CloudflareKvTargetPriceRepository(kv);
		const service = new TargetPriceService(repository);

		await service.clearTargetPrice('user-1', 'S5003');

		const stored = await repository.get('user-1');
		expect(Object.keys(stored)).toHaveLength(MAX_TARGET_PRICES_PER_USER + 2);
		const expected = { ...legacy };
		delete expected.S5003;
		expect(stored).toEqual(expected);
	});
});
