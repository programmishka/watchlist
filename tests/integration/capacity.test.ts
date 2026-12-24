import { describe, expect, it } from 'vitest';
import {
	appendCommand,
	appendOk,
	dumpTables,
	earnings,
	editCommand,
	freshUser,
	generationOf,
	integrityProblems,
	ok,
	rejection,
	tune,
	tunableStoreFor
} from './support';

async function assessed(store: ReturnType<typeof tunableStoreFor>, symbol = 'AAPL') {
	const detail = ok(await store.getDetail(symbol));
	if (!detail.assessed) {
		throw new Error('expected an assessed symbol');
	}
	return detail;
}

describe('capacity (maintained counters, atomic admission)', () => {
	it('admits exactly the maximum number of reviews per symbol, keeps data readable and the current review editable', async () => {
		const store = tunableStoreFor(freshUser());
		await tune(store, { maxReviewsPerSymbol: 3 });
		const generation = await generationOf(store);
		for (let n = 1; n <= 3; n += 1) {
			await appendOk(store, generation, {
				draft: earnings(`2026-01-0${n}`, 2025, 'Q4')
			});
		}
		const before = await dumpTables(store);
		expect(rejection(await store.appendReview(appendCommand(generation))).code).toBe(
			'REVIEW_LIMIT_REACHED'
		);
		// Another symbol is unaffected by this symbol's cap.
		await appendOk(store, generation, { symbol: 'MSFT' });
		// Everything is still readable and the current review is still editable at the cap.
		const detail = await assessed(store);
		expect(detail.summary.reviewCount).toBe(3);
		ok(
			await store.editCurrentReview(
				editCommand(generation, detail, { draft: { comment: 'at cap' } })
			)
		);
		expect(ok(await store.getHistory({ symbol: 'AAPL' })).reviews).toHaveLength(3);
		// The refused append changed nothing (only the unrelated symbol and the edit did).
		const after = await dumpTables(store);
		expect(after.review.filter((row) => row.symbol === 'AAPL')).toHaveLength(
			before.review.filter((row) => row.symbol === 'AAPL').length
		);
		expect(await integrityProblems(store)).toEqual([]);
	});

	it('admits exactly the maximum number of researched symbols per user', async () => {
		const store = tunableStoreFor(freshUser());
		await tune(store, { maxSymbols: 2 });
		const generation = await generationOf(store);
		await appendOk(store, generation, { symbol: 'AAA' });
		await appendOk(store, generation, { symbol: 'BBB' });
		const before = await dumpTables(store);
		expect(
			rejection(await store.appendReview(appendCommand(generation, { symbol: 'CCC' }))).code
		).toBe('SYMBOL_LIMIT_REACHED');
		expect(await dumpTables(store)).toEqual(before);
		// Existing symbols keep accepting reviews at the symbol cap.
		await appendOk(store, generation, { symbol: 'AAA' });
		expect(ok(await store.getDetail('CCC')).assessed).toBe(false);
		expect(await integrityProblems(store)).toEqual([]);
	});

	it('concurrent appends cannot exceed the per-symbol cap (exactly the cap is admitted)', async () => {
		for (let run = 0; run < 10; run += 1) {
			const store = tunableStoreFor(freshUser('cap-race'));
			await tune(store, { maxReviewsPerSymbol: 5 });
			const generation = await generationOf(store);
			const outcomes = await Promise.all(
				Array.from({ length: 14 }, (_, index) =>
					store.appendReview(
						appendCommand(generation, {
							draft: earnings(`2026-01-${10 + (index % 9)}`, 2025, 'Q4')
						})
					)
				)
			);
			const accepted = outcomes.filter((outcome) => outcome.status === 'ok');
			const refused = outcomes.filter(
				(outcome) =>
					outcome.status === 'rejected' && outcome.rejection.code === 'REVIEW_LIMIT_REACHED'
			);
			expect(accepted).toHaveLength(5);
			expect(refused).toHaveLength(9);
			expect((await assessed(store)).summary.reviewCount).toBe(5);
			expect(await integrityProblems(store)).toEqual([]);
		}
	});

	it('concurrent first appends cannot exceed the symbol cap', async () => {
		for (let run = 0; run < 10; run += 1) {
			const store = tunableStoreFor(freshUser('sym-race'));
			await tune(store, { maxSymbols: 3 });
			const generation = await generationOf(store);
			const symbols = ['AAA', 'BBB', 'CCC', 'DDD', 'EEE', 'FFF', 'GGG', 'HHH', 'III', 'JJJ'];
			const outcomes = await Promise.all(
				symbols.map((symbol) => store.appendReview(appendCommand(generation, { symbol })))
			);
			expect(outcomes.filter((outcome) => outcome.status === 'ok')).toHaveLength(3);
			const summaries = ok(await store.getSummaries(symbols));
			expect(summaries.summaries).toHaveLength(3);
			expect(await integrityProblems(store)).toEqual([]);
		}
	});
});

const BIG = 'x'.repeat(900);

/**
 * Builds the identical deterministic prefix on a fresh object so that two
 * objects reach byte-identical physical states (same operations, same values).
 */
async function buildPrefix(store: ReturnType<typeof tunableStoreFor>, generation: string) {
	for (let n = 0; n < 6; n += 1) {
		ok(
			await store.appendReview({
				symbol: 'AAPL',
				expectedGeneration: generation,
				retryKey: `prefix-${n}`,
				reviewId: `prefix-${n}`,
				createdAt: `2026-01-01T00:00:0${n}.000Z`,
				draft: earnings(`2026-01-0${n + 1}`, 2025, 'Q4', { comment: BIG })
			})
		);
	}
}

const candidate = (generation: string, comment: string) => ({
	symbol: 'AAPL',
	expectedGeneration: generation,
	retryKey: 'candidate',
	reviewId: 'candidate',
	createdAt: '2026-02-01T00:00:00.000Z',
	draft: earnings('2026-02-01', 2026, 'Q1', { comment })
});

describe('storage budget (actual databaseSize, inside the transaction)', () => {
	it('admits an append at exactly the budget and rejects it one byte below, rolling every row back', async () => {
		// Reference object: how big is the database after the candidate, with no budget pressure?
		const reference = tunableStoreFor(freshUser('budget-ref'));
		const generation = await generationOf(reference);
		await buildPrefix(reference, generation);
		ok(await reference.appendReview(candidate(generation, BIG.repeat(1))));
		const sizeAfter = (await dumpTables(reference)).databaseSize;

		const atBudget = tunableStoreFor(freshUser('budget-at'));
		const generationAt = await generationOf(atBudget);
		await buildPrefix(atBudget, generationAt);
		await tune(atBudget, { storageBudgetBytes: sizeAfter });
		ok(await atBudget.appendReview(candidate(generationAt, BIG)));
		expect((await dumpTables(atBudget)).databaseSize).toBe(sizeAfter);

		const below = tunableStoreFor(freshUser('budget-below'));
		const generationBelow = await generationOf(below);
		await buildPrefix(below, generationBelow);
		const before = await dumpTables(below);
		await tune(below, { storageBudgetBytes: sizeAfter - 1 });
		expect(rejection(await below.appendReview(candidate(generationBelow, BIG)))).toEqual({
			code: 'STORAGE_BUDGET_EXCEEDED'
		});
		// Review row, indexes, summary, counters, revision and retry metadata: all rolled back.
		expect(await dumpTables(below)).toEqual(before);
		expect(await integrityProblems(below)).toEqual([]);
		// The refused request's retry key was not recorded either: it is simply a new create later.
		await tune(below, { storageBudgetBytes: sizeAfter });
		expect(ok(await below.appendReview(candidate(generationBelow, BIG))).replayed).toBe(false);
	});

	it('applies the same exact boundary to a logically growing edit and rolls it back', async () => {
		const build = async (name: string) => {
			const store = tunableStoreFor(freshUser(name));
			const generation = await generationOf(store);
			await buildPrefix(store, generation);
			const detail = await assessed(store);
			return { store, generation, detail };
		};
		const grow = (generation: string, detail: Awaited<ReturnType<typeof build>>['detail']) =>
			editCommand(generation, detail, {
				retryKey: 'grow',
				draft: { comment: BIG + 'y'.repeat(100) }
			});

		const reference = await build('edit-ref');
		ok(await reference.store.editCurrentReview(grow(reference.generation, reference.detail)));
		const sizeAfter = (await dumpTables(reference.store)).databaseSize;

		const at = await build('edit-at');
		await tune(at.store, { storageBudgetBytes: sizeAfter });
		ok(await at.store.editCurrentReview(grow(at.generation, at.detail)));

		const below = await build('edit-below');
		const before = await dumpTables(below.store);
		await tune(below.store, { storageBudgetBytes: sizeAfter - 1 });
		expect(
			rejection(await below.store.editCurrentReview(grow(below.generation, below.detail)))
		).toEqual({ code: 'STORAGE_BUDGET_EXCEEDED' });
		expect(await dumpTables(below.store)).toEqual(before);
	});

	it('still admits storage-neutral and storage-reducing corrections when the database is above the budget', async () => {
		const store = tunableStoreFor(freshUser('over-budget'));
		const generation = await generationOf(store);
		await buildPrefix(store, generation);
		await tune(store, { storageBudgetBytes: 1 }); // far below the current physical size

		// An append is refused (it always grows content) ...
		expect(rejection(await store.appendReview(candidate(generation, BIG))).code).toBe(
			'STORAGE_BUDGET_EXCEEDED'
		);
		// ... a growing correction is refused ...
		const based = await assessed(store);
		expect(
			rejection(
				await store.editCurrentReview(
					editCommand(generation, based, { retryKey: 'g', draft: { comment: BIG + 'zzz' } })
				)
			).code
		).toBe('STORAGE_BUDGET_EXCEEDED');
		// ... but a same-size correction (equal-length text) is admitted ...
		const neutral = ok(
			await store.editCurrentReview(
				editCommand(generation, based, { retryKey: 'n', draft: { comment: 'y'.repeat(900) } })
			)
		);
		expect(neutral.replayed).toBe(false);
		// ... and so is a reducing one and an accepted no-op.
		const afterNeutral = await assessed(store);
		ok(
			await store.editCurrentReview(
				editCommand(generation, afterNeutral, { retryKey: 'r', draft: { comment: 'short' } })
			)
		);
		const afterReduce = await assessed(store);
		ok(await store.editCurrentReview(editCommand(generation, afterReduce, { retryKey: 'noop' })));
		expect((await assessed(store)).currentReview.review.comment).toBe('short');
		expect(await integrityProblems(store)).toEqual([]);
	});

	it('concurrent appends cannot exceed the budget: no partial admission, consistent counters', async () => {
		for (let run = 0; run < 5; run += 1) {
			const store = tunableStoreFor(freshUser('budget-race'));
			const generation = await generationOf(store);
			await buildPrefix(store, generation);
			const start = (await dumpTables(store)).databaseSize;
			const budget = start + 60_000;
			await tune(store, { storageBudgetBytes: budget });
			const outcomes = await Promise.all(
				Array.from({ length: 40 }, (_, index) =>
					store.appendReview({
						...candidate(generation, BIG),
						retryKey: `race-${index}`,
						reviewId: `race-${index}`,
						createdAt: `2026-03-01T00:00:${String(index).padStart(2, '0')}.000Z`
					})
				)
			);
			const accepted = outcomes.filter((outcome) => outcome.status === 'ok').length;
			const refused = outcomes.filter(
				(outcome) =>
					outcome.status === 'rejected' && outcome.rejection.code === 'STORAGE_BUDGET_EXCEEDED'
			).length;
			expect(accepted).toBeGreaterThan(0);
			expect(refused).toBeGreaterThan(0);
			expect(accepted + refused).toBe(40);
			const after = await dumpTables(store);
			expect(after.databaseSize).toBeLessThanOrEqual(budget);
			expect(after.review).toHaveLength(6 + accepted);
			expect(await integrityProblems(store)).toEqual([]);
		}
	});
});
