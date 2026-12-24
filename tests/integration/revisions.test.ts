import { runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import {
	appendCommand,
	appendOk,
	dumpTables,
	earnings,
	editCommand,
	freshUser,
	generationOf,
	instant,
	integrityProblems,
	ok,
	rejection,
	storeFor
} from './support';

async function assessed(store: ReturnType<typeof storeFor>, symbol = 'AAPL') {
	const detail = ok(await store.getDetail(symbol));
	if (!detail.assessed) {
		throw new Error('expected an assessed symbol');
	}
	return detail;
}

describe('revision semantics', () => {
	it('increments the user counter exactly once per accepted mutation and tracks per-symbol state revisions', async () => {
		const store = storeFor(freshUser());
		const generation = await generationOf(store);
		const a1 = await appendOk(store, generation, { symbol: 'AAPL' });
		expect([a1.detail.revision, a1.detail.symbolRevision]).toEqual([1, 1]);
		const m1 = await appendOk(store, generation, { symbol: 'MSFT' });
		expect([m1.detail.revision, m1.detail.symbolRevision]).toEqual([2, 2]);
		// The unrelated symbol did not change AAPL's state revision.
		expect((await assessed(store, 'AAPL')).symbolRevision).toBe(1);
		const a2 = await appendOk(store, generation, { symbol: 'AAPL' });
		expect([a2.detail.revision, a2.detail.symbolRevision]).toEqual([3, 3]);
		expect(a2.review.lastModifiedRevision).toBe(3);
		expect(await integrityProblems(store)).toEqual([]);
	});

	it('does not change anything on reads, rejections or invalid input', async () => {
		const store = storeFor(freshUser());
		const generation = await generationOf(store);
		await appendOk(store, generation);
		const before = await dumpTables(store);

		await store.getDetail('AAPL');
		await store.getSummaries(['AAPL', 'MSFT']);
		await store.getHistory({ symbol: 'AAPL' });
		const stale = await store.appendReview(
			appendCommand(generation, { expectedSymbolRevision: 99 })
		);
		expect(rejection(stale).code).toBe('REVISION_CONFLICT');
		const wrongGeneration = await store.appendReview(
			appendCommand('g'.repeat(22), { symbol: 'AAPL' })
		);
		expect(rejection(wrongGeneration).code).toBe('GENERATION_MISMATCH');
		const invalid = await store.appendReview(appendCommand(generation, { symbol: 'aapl' }));
		expect(invalid.status).toBe('invalid');
		const badDraft = await store.appendReview(
			appendCommand(generation, { draft: { reviewedAt: '2026-13-45' } as never })
		);
		expect(badDraft.status).toBe('invalid');

		expect(await dumpTables(store)).toEqual(before);
	});

	it('requires the symbol revision on edit and rejects an edit based on stale scheduling context', async () => {
		const store = storeFor(freshUser());
		const generation = await generationOf(store);
		await appendOk(store, generation, {
			reviewId: 'current',
			createdAt: instant(1),
			draft: earnings('2026-06-01', 2026, 'Q1', { reviewFrequency: 'QUARTERLY' })
		});
		const based = await assessed(store);
		// A backdated append moves the earnings anchor; the current review row is untouched.
		await appendOk(store, generation, {
			reviewId: 'older',
			createdAt: instant(2),
			draft: earnings('2026-03-01', 2026, 'Q3')
		});
		const outcome = await store.editCurrentReview(
			editCommand(generation, based, { draft: { comment: 'based on stale context' } })
		);
		const refused = rejection(outcome);
		expect(refused).toMatchObject({ code: 'REVISION_CONFLICT' });
		if (refused.code !== 'REVISION_CONFLICT') throw new Error('unreachable');
		expect(refused.current.symbolRevision).toBeGreaterThan(based.symbolRevision);
		expect(refused.current.generation).toBe(generation);
		// Re-reading and retrying with the fresh revision succeeds.
		const fresh = await assessed(store);
		ok(
			await store.editCurrentReview(editCommand(generation, fresh, { draft: { comment: 'fresh' } }))
		);
	});

	it('unrelated symbols never cause an edit conflict', async () => {
		const store = storeFor(freshUser());
		const generation = await generationOf(store);
		await appendOk(store, generation, { symbol: 'AAPL' });
		const based = await assessed(store, 'AAPL');
		await appendOk(store, generation, { symbol: 'MSFT' });
		await appendOk(store, generation, { symbol: 'NVDA' });
		const result = ok(
			await store.editCurrentReview(
				editCommand(generation, based, { draft: { thesisStatus: 'UNDER_OBSERVATION' } })
			)
		);
		expect(result.detail.summary.thesisStatus).toBe('UNDER_OBSERVATION');
		expect(result.detail.revision).toBe(4);
	});

	it('enforces an optional append precondition atomically and lets independent appends both succeed', async () => {
		const store = storeFor(freshUser());
		const generation = await generationOf(store);
		await appendOk(store, generation);
		const base = await assessed(store);
		// Without a symbol precondition, two independent appends both succeed.
		const [one, two] = await Promise.all([
			store.appendReview(appendCommand(generation, { draft: earnings('2026-02-01', 2025, 'Q4') })),
			store.appendReview(appendCommand(generation, { draft: earnings('2026-02-02', 2025, 'Q4') }))
		]);
		ok(one);
		ok(two);
		expect((await assessed(store)).summary.reviewCount).toBe(3);
		// With the stale precondition they are refused, and nothing is written.
		const before = await dumpTables(store);
		const stale = await store.appendReview(
			appendCommand(generation, { expectedSymbolRevision: base.symbolRevision })
		);
		expect(rejection(stale).code).toBe('REVISION_CONFLICT');
		expect(await dumpTables(store)).toEqual(before);
		// A confirmed empty state is also a usable precondition (revision 0).
		const other = ok(
			await store.appendReview(
				appendCommand(generation, { symbol: 'MSFT', expectedSymbolRevision: 0 })
			)
		);
		expect(other.detail.symbolRevision).toBeGreaterThan(0);
	});

	it('exactly one of many simultaneous conflicting edits is accepted (repeated)', async () => {
		for (let run = 0; run < 25; run += 1) {
			const store = storeFor(freshUser('edit-race'));
			const generation = await generationOf(store);
			await appendOk(store, generation);
			const based = await assessed(store);
			const outcomes = await Promise.all(
				['AT_RISK', 'UNDER_OBSERVATION', 'INTACT', 'AT_RISK', 'UNDER_OBSERVATION', 'INTACT'].map(
					(thesisStatus, index) =>
						store.editCurrentReview(
							editCommand(generation, based, {
								retryKey: `race-${run}-${index}`,
								draft: { thesisStatus: thesisStatus as 'AT_RISK', comment: `writer ${index}` }
							})
						)
				)
			);
			const accepted = outcomes.filter((outcome) => outcome.status === 'ok');
			const conflicts = outcomes.filter(
				(outcome) => outcome.status === 'rejected' && outcome.rejection.code === 'REVISION_CONFLICT'
			);
			expect(accepted).toHaveLength(1);
			expect(conflicts).toHaveLength(5);
			const after = await assessed(store);
			expect(after.revision).toBe(2);
			expect(await integrityProblems(store)).toEqual([]);
		}
	});

	it('keeps every independent concurrent append (none is lost)', async () => {
		for (let run = 0; run < 10; run += 1) {
			const store = storeFor(freshUser('append-race'));
			const generation = await generationOf(store);
			const outcomes = await Promise.all(
				Array.from({ length: 12 }, (_, index) =>
					store.appendReview(
						appendCommand(generation, {
							symbol: index % 2 === 0 ? 'AAPL' : 'MSFT',
							draft: earnings(`2026-01-${String(index + 1).padStart(2, '0')}`, 2025, 'Q4')
						})
					)
				)
			);
			outcomes.forEach((outcome) => ok(outcome));
			const summaries = ok(await store.getSummaries(['AAPL', 'MSFT']));
			expect(summaries.summaries.map((entry) => entry.summary.reviewCount)).toEqual([6, 6]);
			expect(summaries.revision).toBe(12);
			expect(await integrityProblems(store)).toEqual([]);
		}
	});

	it('never wraps the counter: at the largest safe integer every mutation is rejected unchanged', async () => {
		const store = storeFor(freshUser());
		const generation = await generationOf(store);
		await appendOk(store, generation);
		const based = await assessed(store);
		await runInDurableObject(store, (_instance, state) => {
			state.storage.sql.exec('UPDATE store_state SET revision = ?', Number.MAX_SAFE_INTEGER);
		});
		const before = await dumpTables(store);
		expect(rejection(await store.appendReview(appendCommand(generation))).code).toBe(
			'REVISION_EXHAUSTED'
		);
		expect(rejection(await store.editCurrentReview(editCommand(generation, based))).code).toBe(
			'REVISION_EXHAUSTED'
		);
		expect(await dumpTables(store)).toEqual(before);
		// Reads still work.
		expect(ok(await store.getDetail('AAPL')).revision).toBe(Number.MAX_SAFE_INTEGER);
	});
});
