import { runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { renewGeneration } from '../../src/research-store/generation';
import type { VersionedReview } from '../../src/lib/server/research/researchStoreContract';
import {
	appendOk,
	earnings,
	eventDriven,
	freshUser,
	generationOf,
	instant,
	namespaces,
	ok,
	rejection,
	storeFor
} from './support';

async function seed(store: ReturnType<typeof storeFor>, count: number, symbol = 'AAPL') {
	const generation = await generationOf(store);
	for (let n = 0; n < count; n += 1) {
		await appendOk(store, generation, {
			symbol,
			reviewId: `r${String(n).padStart(3, '0')}`,
			createdAt: instant(n),
			draft: eventDriven(`2026-0${1 + (n % 9)}-1${n % 10}`)
		});
	}
	return generation;
}

async function walk(store: ReturnType<typeof storeFor>, limit: number, symbol = 'AAPL') {
	const pages: VersionedReview[][] = [];
	let cursor: string | undefined;
	do {
		const page = ok(await store.getHistory({ symbol, limit, ...(cursor && { cursor }) }));
		pages.push([...page.reviews]);
		cursor = page.nextCursor;
	} while (cursor !== undefined);
	return pages;
}

describe('history pagination', () => {
	it('walks every review exactly once in the domain order, for several page sizes', async () => {
		const store = storeFor(freshUser());
		await seed(store, 23);
		const all = (await walk(store, 25)).flat();
		expect(all).toHaveLength(23);
		for (const limit of [1, 7, 20, 22, 23, 25]) {
			const pages = await walk(store, limit);
			expect(pages.flat().map((entry) => entry.review.id)).toEqual(
				all.map((entry) => entry.review.id)
			);
			expect(pages.slice(0, -1).every((page) => page.length === limit)).toBe(true);
		}
		const keys = all.map((entry) => [
			entry.review.reviewedAt,
			entry.review.createdAt,
			entry.review.id
		]);
		const sorted = [...keys].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
		expect(keys).toEqual(sorted);
	});

	it('orders ties on reviewedAt by createdAt and then by id (descending)', async () => {
		const store = storeFor(freshUser());
		const generation = await generationOf(store);
		const same = [
			{ id: 'a', at: instant(1) },
			{ id: 'b', at: instant(1) }, // same createdAt: id decides
			{ id: 'c', at: instant(2) }
		];
		for (const entry of same) {
			await appendOk(store, generation, {
				reviewId: entry.id,
				createdAt: entry.at,
				draft: eventDriven('2026-05-05')
			});
		}
		const page = ok(await store.getHistory({ symbol: 'AAPL' }));
		expect(page.reviews.map((entry) => entry.review.id)).toEqual(['c', 'b', 'a']);
	});

	it('applies default and maximum page sizes and rejects other limits', async () => {
		const store = storeFor(freshUser());
		await seed(store, 30);
		expect(ok(await store.getHistory({ symbol: 'AAPL' })).reviews).toHaveLength(20);
		expect(ok(await store.getHistory({ symbol: 'AAPL', limit: 25 })).reviews).toHaveLength(25);
		for (const limit of [0, 26, -1, 1.5, Number.NaN, '5' as unknown as number]) {
			expect(await store.getHistory({ symbol: 'AAPL', limit })).toMatchObject({
				status: 'invalid',
				errors: [{ field: 'limit', code: 'INVALID_LIMIT' }]
			});
		}
	});

	it('returns an empty page for a confirmed-empty symbol and no cursor on the last page', async () => {
		const store = storeFor(freshUser());
		const empty = ok(await store.getHistory({ symbol: 'AAPL' }));
		expect(empty).toMatchObject({ reviews: [], symbolRevision: 0 });
		expect(empty.nextCursor).toBeUndefined();
		await seed(store, 3);
		const last = ok(await store.getHistory({ symbol: 'AAPL', limit: 25 }));
		expect(last.nextCursor).toBeUndefined();
	});

	it('never derives the summary from a page: the review count covers the whole history', async () => {
		const store = storeFor(freshUser());
		await seed(store, 23);
		const detail = ok(await store.getDetail('AAPL'));
		if (!detail.assessed) throw new Error('unexpected');
		expect(detail.summary.reviewCount).toBe(23);
		expect(ok(await store.getHistory({ symbol: 'AAPL', limit: 1 })).reviews).toHaveLength(1);
	});

	it('reports historyChanged when the symbol changed after the cursor was issued, and a reload works', async () => {
		const store = storeFor(freshUser());
		const generation = await seed(store, 12);
		const first = ok(await store.getHistory({ symbol: 'AAPL', limit: 5 }));
		await appendOk(store, generation, {
			reviewId: 'backdated',
			createdAt: instant(500),
			draft: eventDriven('2020-01-01')
		});
		const changed = rejection(
			await store.getHistory({ symbol: 'AAPL', limit: 5, cursor: first.nextCursor })
		);
		expect(changed.code).toBe('HISTORY_CHANGED');
		if (changed.code !== 'HISTORY_CHANGED') throw new Error('unreachable');
		expect(changed.current.symbolRevision).toBeGreaterThan(first.symbolRevision);
		const reloaded = (await walk(store, 5)).flat();
		expect(reloaded).toHaveLength(13);
		// An unrelated symbol's mutation does not invalidate this symbol's cursor.
		const second = ok(await store.getHistory({ symbol: 'AAPL', limit: 5 }));
		await appendOk(store, generation, { symbol: 'MSFT' });
		ok(await store.getHistory({ symbol: 'AAPL', limit: 5, cursor: second.nextCursor }));
	});

	it('rejects malformed, over-long, wrong-symbol and injected cursors with a typed outcome', async () => {
		const store = storeFor(freshUser());
		const generation = await seed(store, 12);
		await appendOk(store, generation, { symbol: 'MSFT' });
		const page = ok(await store.getHistory({ symbol: 'AAPL', limit: 5 }));
		const cursor = page.nextCursor!;
		expect(cursor.length).toBeLessThanOrEqual(256);
		const malformed = [
			'',
			'garbage',
			'1~' + 'a'.repeat(300),
			cursor + '~extra',
			cursor.replace(/^1/, '2'),
			cursor.replace(/~r0\d\d$/, "~r1'; DROP TABLE review; --"),
			"1~x'; DROP TABLE review; --",
			cursor.replace(/AAPL/, 'aapl')
		];
		for (const bad of malformed) {
			expect(rejection(await store.getHistory({ symbol: 'AAPL', cursor: bad }))).toEqual({
				code: 'INVALID_CURSOR'
			});
		}
		// Bound to its symbol.
		expect(rejection(await store.getHistory({ symbol: 'MSFT', cursor }))).toEqual({
			code: 'INVALID_CURSOR'
		});
		expect(rejection(await store.getHistory({ symbol: 'AAPL', cursor: 'x'.repeat(257) }))).toEqual({
			code: 'INVALID_CURSOR'
		});
		// A non-string cursor is a malformed call, not a typed cursor outcome.
		expect(
			await store.getHistory({ symbol: 'AAPL', cursor: 7 as unknown as string })
		).toMatchObject({
			status: 'invalid'
		});
		// Nothing was damaged by the injection attempts.
		expect(ok(await store.getHistory({ symbol: 'AAPL', limit: 25 })).reviews).toHaveLength(12);
	});

	it('a cursor from an earlier generation never matches the renewed state', async () => {
		const store = storeFor(freshUser());
		await seed(store, 12);
		const page = ok(await store.getHistory({ symbol: 'AAPL', limit: 5 }));
		const renewed = await runInDurableObject(store, (_i, state) => renewGeneration(state.storage));
		const outcome = rejection(
			await store.getHistory({ symbol: 'AAPL', limit: 5, cursor: page.nextCursor })
		);
		expect(outcome).toEqual({
			code: 'GENERATION_MISMATCH',
			current: { generation: renewed.current, revision: 12 }
		});
	});

	it("a cursor of another user's object is rejected and reveals nothing", async () => {
		const a = storeFor(freshUser('cursor-a'));
		const b = storeFor(freshUser('cursor-b'));
		await seed(a, 12);
		await seed(b, 12);
		const page = ok(await a.getHistory({ symbol: 'AAPL', limit: 5 }));
		const crossed = rejection(await b.getHistory({ symbol: 'AAPL', cursor: page.nextCursor }));
		expect(crossed.code).toBe('GENERATION_MISMATCH');
		expect(JSON.stringify(crossed)).not.toContain('r0');
	});
});

describe('batch summaries and isolation', () => {
	it('returns only requested symbols, treats absence as confirmed unassessed, dedupes, and bounds the batch', async () => {
		const store = storeFor(freshUser());
		const generation = await generationOf(store);
		await appendOk(store, generation, { symbol: 'AAPL' });
		await appendOk(store, generation, { symbol: 'MSFT' });
		await appendOk(store, generation, { symbol: 'NVDA' });
		const result = ok(await store.getSummaries(['MSFT', 'ZZZZ', 'AAPL', 'MSFT']));
		expect(result.summaries.map((entry) => entry.summary.symbol)).toEqual(['MSFT', 'AAPL']);
		expect(result.generation).toBe(generation);
		expect(result.revision).toBe(3);
		expect(ok(await store.getSummaries([])).summaries).toEqual([]);

		const tooMany = Array.from({ length: 1001 }, (_, index) => `S${index}`);
		expect(await store.getSummaries(tooMany)).toMatchObject({
			status: 'invalid',
			errors: [{ code: 'TOO_MANY_SYMBOLS' }]
		});
		expect(ok(await store.getSummaries(tooMany.slice(0, 1000))).summaries).toEqual([]);
		for (const bad of [['aapl'], [' AAPL'], ['AAPL;DROP'], [''], [1 as unknown as string]]) {
			expect((await store.getSummaries(bad)).status).toBe('invalid');
		}
	});

	it('isolates users completely: data, revisions, generations and retry keys', async () => {
		const a = storeFor(freshUser('iso-a'));
		const b = storeFor(freshUser('iso-b'));
		const generationA = await generationOf(a);
		const generationB = await generationOf(b);
		expect(generationA).not.toBe(generationB);
		await appendOk(a, generationA, { retryKey: 'SAME-KEY' });
		expect(ok(await b.getDetail('AAPL')).assessed).toBe(false);
		expect(ok(await b.getSummaries(['AAPL'])).summaries).toEqual([]);
		expect(ok(await b.getHistory({ symbol: 'AAPL' })).reviews).toEqual([]);
		// Another user's generation never validates here, and the same key is fresh for them.
		expect(
			rejection(
				await b.appendReview({
					symbol: 'AAPL',
					expectedGeneration: generationA,
					retryKey: 'SAME-KEY',
					reviewId: 'x',
					createdAt: instant(1),
					draft: earnings('2026-01-01', 2025, 'Q4')
				})
			).code
		).toBe('GENERATION_MISMATCH');
		const independent = await appendOk(b, generationB, { retryKey: 'SAME-KEY' });
		expect(independent.replayed).toBe(false);
		expect(independent.detail.revision).toBe(1);
	});

	it('distinguishes names exactly: case, surrounding whitespace and unicode form are different users', async () => {
		const names = ['alice', 'Alice', ' alice', 'alice ', '\u00e5lice', 'a\u030alice'];
		const ids = new Set(names.map((name) => namespaces.RESEARCH_STORE.idFromName(name).toString()));
		expect(ids.size).toBe(names.length);
		const stores = names.map((name) =>
			namespaces.RESEARCH_STORE.get(namespaces.RESEARCH_STORE.idFromName(`exact-${name}`))
		);
		const generation = await generationOf(stores[0]);
		await appendOk(stores[0], generation);
		for (const other of stores.slice(1)) {
			expect(ok(await other.getDetail('AAPL')).assessed).toBe(false);
		}
	});
});
