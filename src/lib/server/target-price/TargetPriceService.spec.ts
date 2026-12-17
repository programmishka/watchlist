import { describe, expect, it } from 'vitest';
import { MAX_TARGET_PRICE } from '../../shared/targetPrice';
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

	it('has no clear or delete operation: a zero or negative value stays an invalid input at the limit', async () => {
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
