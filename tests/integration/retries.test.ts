import { runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { renewGeneration } from '../../src/research-store/generation';
import {
	appendCommand,
	appendOk,
	dumpTables,
	earnings,
	editCommand,
	eventDriven,
	freshUser,
	generationOf,
	instant,
	integrityProblems,
	ok,
	rejection,
	storeFor,
	tune,
	tunableStoreFor
} from './support';

async function assessed(store: ReturnType<typeof storeFor>, symbol = 'AAPL') {
	const detail = ok(await store.getDetail(symbol));
	if (!detail.assessed) {
		throw new Error('expected an assessed symbol');
	}
	return detail;
}

describe('create retries (ADR-015)', () => {
	it('a lost response: the identical retry returns the stored review without a write', async () => {
		const store = storeFor(freshUser());
		const generation = await generationOf(store);
		const original = appendCommand(generation, { retryKey: 'K1', reviewId: 'first' });
		const first = ok(await store.appendReview(original));
		const before = await dumpTables(store);

		// The retry carries a NEW server-generated id and timestamp: they are not part of the intent.
		const replay = ok(
			await store.appendReview({ ...original, reviewId: 'second-try', createdAt: instant(99) })
		);
		expect(replay.replayed).toBe(true);
		expect(replay.review.review).toStrictEqual(first.review.review);
		expect(replay.detail.revision).toBe(first.detail.revision);
		expect(await dumpTables(store)).toEqual(before);
	});

	it('simultaneous identical retries produce exactly one mutation', async () => {
		for (let run = 0; run < 15; run += 1) {
			const store = storeFor(freshUser('retry-race'));
			const generation = await generationOf(store);
			const base = appendCommand(generation, { retryKey: 'SAME' });
			const outcomes = await Promise.all(
				Array.from({ length: 6 }, (_, index) =>
					store.appendReview({ ...base, reviewId: `try-${index}`, createdAt: instant(index) })
				)
			);
			const values = outcomes.map((outcome) => ok(outcome));
			expect(values.filter((value) => !value.replayed)).toHaveLength(1);
			expect(values.filter((value) => value.replayed)).toHaveLength(5);
			const ids = new Set(values.map((value) => value.review.review.id));
			expect(ids.size).toBe(1);
			const detail = await assessed(store);
			expect([detail.summary.reviewCount, detail.revision]).toEqual([1, 1]);
			expect(await integrityProblems(store)).toEqual([]);
		}
	});

	it('the same key with a different intent is a typed conflict and writes nothing', async () => {
		const store = storeFor(freshUser());
		const generation = await generationOf(store);
		await store.appendReview(appendCommand(generation, { retryKey: 'K', symbol: 'AAPL' }));
		const before = await dumpTables(store);
		const changed = await store.appendReview(
			appendCommand(generation, {
				retryKey: 'K',
				draft: earnings('2026-01-15', 2025, 'Q4', { comment: 'a different intent' })
			})
		);
		expect(rejection(changed)).toEqual({ code: 'RETRY_KEY_REUSED' });
		expect(await dumpTables(store)).toEqual(before);
	});

	it('omitted, null and explicit values are different intents; applicable preconditions are part of the intent', async () => {
		const store = storeFor(freshUser());
		const generation = await generationOf(store);
		const base = (extra: object) =>
			appendCommand(generation, {
				retryKey: 'INTENT',
				symbol: 'AAPL',
				draft: earnings('2026-01-15', 2025, 'Q4', extra)
			});
		ok(await store.appendReview(base({})));
		// frequency omitted vs null vs a value
		expect(rejection(await store.appendReview(base({ reviewFrequency: null })))).toEqual({
			code: 'RETRY_KEY_REUSED'
		});
		expect(rejection(await store.appendReview(base({ reviewFrequency: 'ANNUALLY' })))).toEqual({
			code: 'RETRY_KEY_REUSED'
		});
		// override omitted vs null
		expect(rejection(await store.appendReview(base({ nextReviewPeriodOverride: null })))).toEqual({
			code: 'RETRY_KEY_REUSED'
		});
		// the symbol precondition is part of the intent (omitted vs a value)
		expect(rejection(await store.appendReview({ ...base({}), expectedSymbolRevision: 1 }))).toEqual(
			{ code: 'RETRY_KEY_REUSED' }
		);
		// An identical intent still replays.
		expect(ok(await store.appendReview(base({}))).replayed).toBe(true);
	});

	it('a create retry remains recognizable after later edits and returns the current state', async () => {
		const store = storeFor(freshUser());
		const generation = await generationOf(store);
		const original = appendCommand(generation, { retryKey: 'CREATE-1', reviewId: 'r1' });
		ok(await store.appendReview(original));
		const based = await assessed(store);
		const edited = ok(
			await store.editCurrentReview(
				editCommand(generation, based, { draft: { comment: 'corrected', thesisStatus: 'AT_RISK' } })
			)
		);
		const retried = ok(await store.appendReview({ ...original, reviewId: 'ignored' }));
		expect(retried.replayed).toBe(true);
		// Not the obsolete response of the original create: the current, corrected state.
		expect(retried.review.review).toStrictEqual(edited.review.review);
		expect(retried.detail.revision).toBe(edited.detail.revision);
		expect(retried.detail.summary.thesisStatus).toBe('AT_RISK');
	});

	it('replays at capacity: the retry is answered, a genuinely new append is refused', async () => {
		const store = tunableStoreFor(freshUser());
		await tune(store, { maxReviewsPerSymbol: 2 });
		const generation = await generationOf(store);
		const first = appendCommand(generation, { retryKey: 'CAP-1' });
		ok(await store.appendReview(first));
		ok(await store.appendReview(appendCommand(generation, { retryKey: 'CAP-2' })));
		const replay = ok(await store.appendReview(first));
		expect(replay.replayed).toBe(true);
		expect(rejection(await store.appendReview(appendCommand(generation))).code).toBe(
			'REVIEW_LIMIT_REACHED'
		);
	});

	it('keys are scoped by symbol and by operation', async () => {
		const store = storeFor(freshUser());
		const generation = await generationOf(store);
		await store.appendReview(appendCommand(generation, { retryKey: 'SHARED', symbol: 'AAPL' }));
		// Same key, another symbol: an independent, fresh create.
		const other = ok(
			await store.appendReview(appendCommand(generation, { retryKey: 'SHARED', symbol: 'MSFT' }))
		);
		expect(other.replayed).toBe(false);
		// Same key string as an edit key on AAPL: a different operation, not a replay of the create.
		const based = await assessed(store, 'AAPL');
		const edit = ok(
			await store.editCurrentReview(
				editCommand(generation, based, { retryKey: 'SHARED', draft: { comment: 'x' } })
			)
		);
		expect(edit.replayed).toBe(false);
		expect(await integrityProblems(store)).toEqual([]);
	});

	it('retry identities of an earlier generation are inert after renewal', async () => {
		const store = storeFor(freshUser());
		const generation = await generationOf(store);
		const original = appendCommand(generation, { retryKey: 'OLD-EPOCH' });
		ok(await store.appendReview(original));
		const renewed = await runInDurableObject(store, (_i, state) => renewGeneration(state.storage));
		// The old request expectations are rejected before any retry lookup.
		expect(rejection(await store.appendReview(original))).toMatchObject({
			code: 'GENERATION_MISMATCH',
			current: { generation: renewed.current }
		});
		// A client that re-read the new generation and reuses the key makes a NEW create:
		// there is no exactly-once guarantee across an administrative restore.
		const again = ok(
			await store.appendReview({
				...original,
				expectedGeneration: renewed.current,
				reviewId: 'new'
			})
		);
		expect(again.replayed).toBe(false);
	});
});

describe('edit retries (ADR-015)', () => {
	async function setup() {
		const store = storeFor(freshUser());
		const generation = await generationOf(store);
		await appendOk(store, generation);
		return { store, generation };
	}

	it('an identical latest retry returns the current state without a write, even when its revision is stale', async () => {
		const { store, generation } = await setup();
		const based = await assessed(store);
		const edit = editCommand(generation, based, { retryKey: 'E1', draft: { comment: 'one' } });
		const first = ok(await store.editCurrentReview(edit));
		// Another accepted mutation makes the edit's expected revision stale.
		await appendOk(store, generation, { draft: earnings('2026-01-02', 2024, 'Q4') });
		const before = await dumpTables(store);
		const replay = ok(await store.editCurrentReview(edit));
		expect(replay.replayed).toBe(true);
		expect(replay.review.review).toStrictEqual(first.review.review);
		expect(await dumpTables(store)).toEqual(before);
	});

	it('an older edit whose identity was superseded fails its original precondition', async () => {
		const { store, generation } = await setup();
		const first = editCommand(generation, await assessed(store), {
			retryKey: 'E-OLD',
			draft: { comment: 'first' }
		});
		ok(await store.editCurrentReview(first));
		const second = editCommand(generation, await assessed(store), {
			retryKey: 'E-NEW',
			draft: { comment: 'second' }
		});
		ok(await store.editCurrentReview(second));
		const before = await dumpTables(store);

		// The older key was superseded: it is not recognized and its stale revision is rejected.
		expect(rejection(await store.editCurrentReview(first)).code).toBe('REVISION_CONFLICT');
		// The latest key still replays.
		expect(ok(await store.editCurrentReview(second)).replayed).toBe(true);
		expect(await dumpTables(store)).toEqual(before);
	});

	it('simultaneous identical edit retries produce one mutation', async () => {
		for (let run = 0; run < 15; run += 1) {
			const { store, generation } = await setup();
			const edit = editCommand(generation, await assessed(store), {
				retryKey: 'SAME-EDIT',
				draft: { comment: 'once' }
			});
			const outcomes = await Promise.all(
				Array.from({ length: 5 }, () => store.editCurrentReview(edit))
			);
			const values = outcomes.map((outcome) => ok(outcome));
			expect(values.filter((value) => !value.replayed)).toHaveLength(1);
			expect((await assessed(store)).revision).toBe(2);
		}
	});

	it('the same key with a different intent (including another target review) is a typed conflict', async () => {
		const { store, generation } = await setup();
		const based = await assessed(store);
		ok(
			await store.editCurrentReview(
				editCommand(generation, based, { retryKey: 'E', draft: { comment: 'a' } })
			)
		);
		const different = await store.editCurrentReview(
			editCommand(generation, based, { retryKey: 'E', draft: { comment: 'b' } })
		);
		expect(rejection(different)).toEqual({ code: 'RETRY_KEY_REUSED' });
		const otherTarget = await store.editCurrentReview(
			editCommand(generation, based, {
				retryKey: 'E',
				reviewId: 'another-review',
				draft: { comment: 'a' }
			})
		);
		expect(rejection(otherTarget)).toEqual({ code: 'RETRY_KEY_REUSED' });
	});

	it('an accepted no-op edit is a revisioned mutation, so a stale retry can never mutate later', async () => {
		const { store, generation } = await setup();
		const first = editCommand(generation, await assessed(store), {
			retryKey: 'E-REAL',
			draft: { comment: 'real change' }
		});
		ok(await store.editCurrentReview(first));
		const afterFirst = await assessed(store);
		// A correction that changes nothing: accepted, revisioned, and it replaces the latest edit identity.
		const noop = editCommand(generation, afterFirst, { retryKey: 'E-NOOP' });
		const noopResult = ok(await store.editCurrentReview(noop));
		expect(noopResult.replayed).toBe(false);
		expect(noopResult.detail.symbolRevision).toBeGreaterThan(afterFirst.symbolRevision);
		expect(noopResult.detail.revision).toBe(afterFirst.revision + 1);
		expect(noopResult.review.review).toStrictEqual(afterFirst.currentReview.review);

		const before = await dumpTables(store);
		// The superseded real edit cannot be replayed or re-applied: its key is forgotten and its revision is stale.
		expect(rejection(await store.editCurrentReview(first)).code).toBe('REVISION_CONFLICT');
		// The no-op's own retry replays without writing.
		expect(ok(await store.editCurrentReview(noop)).replayed).toBe(true);
		expect(await dumpTables(store)).toEqual(before);
	});

	it('the create key of an earlier review stays recognizable after the edit of a later one', async () => {
		const { store, generation } = await setup();
		await appendOk(store, generation, {
			retryKey: 'LATER',
			reviewId: 'later',
			createdAt: instant(500),
			draft: eventDriven('2026-09-01')
		});
		const based = await assessed(store);
		const edit = editCommand(generation, based, {
			retryKey: 'E-ON-LATER',
			draft: { comment: 'x' }
		});
		ok(await store.editCurrentReview(edit));
		// The create key of the earlier review is untouched by an edit of the later one.
		expect(
			ok(
				await store.appendReview(
					appendCommand(generation, {
						retryKey: 'LATER',
						reviewId: 'x',
						createdAt: instant(500),
						draft: eventDriven('2026-09-01')
					})
				)
			).replayed
		).toBe(true);
	});
});
