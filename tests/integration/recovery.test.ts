import { runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { renewGeneration } from '../../src/research-store/generation';
import {
	appendCommand,
	appendOk,
	earnings,
	editCommand,
	eventDriven,
	freshUser,
	generationOf,
	instant,
	integrityProblems,
	ok,
	rejection,
	storeFor
} from './support';

type Store = ReturnType<typeof storeFor>;
type Row = Record<string, SqlStorageValue>;
interface Snapshot {
	store_state: Row[];
	review: Row[];
	symbol_summary: Row[];
}

const snapshot = (store: Store): Promise<Snapshot> =>
	runInDurableObject(store, (_instance, state) => {
		const sql = state.storage.sql;
		return {
			store_state: sql.exec('SELECT * FROM store_state').toArray(),
			review: sql.exec('SELECT * FROM review').toArray(),
			symbol_summary: sql.exec('SELECT * FROM symbol_summary').toArray()
		};
	});

/**
 * Simulates a point-in-time restore of one object: every table, including the
 * metadata row with the generation and the revision counter, returns to the
 * bookmarked state (TASK-048b Part C observed exactly this, with revisions
 * moving backwards and being reused).
 */
const restore = (store: Store, bookmark: Snapshot): Promise<void> =>
	runInDurableObject(store, (_instance, state) => {
		const sql = state.storage.sql;
		state.storage.transactionSync(() => {
			for (const table of ['review', 'symbol_summary', 'store_state'] as const) {
				sql.exec(`DELETE FROM ${table}`);
				for (const row of bookmark[table]) {
					const columns = Object.keys(row);
					sql.exec(
						`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
						...columns.map((column) => row[column])
					);
				}
			}
		});
	});

async function scenario() {
	const store = storeFor(freshUser('recovery'));
	const generation = await generationOf(store);
	await appendOk(store, generation, {
		reviewId: 'r1',
		createdAt: instant(1),
		draft: earnings('2026-01-01', 2025, 'Q4', { reviewFrequency: 'QUARTERLY' })
	});
	await appendOk(store, generation, {
		reviewId: 'r2',
		createdAt: instant(2),
		draft: eventDriven('2026-02-01')
	});
	const bookmark = await snapshot(store);

	// Work after the bookmark: what an old client has seen and holds.
	const kept = appendCommand(generation, {
		reviewId: 'r3',
		createdAt: instant(3),
		retryKey: 'POST-BOOKMARK-CREATE',
		draft: eventDriven('2026-03-01', { comment: 'written after the bookmark' })
	});
	ok(await store.appendReview(kept));
	const seenByOldClient = ok(await store.getDetail('AAPL'));
	if (!seenByOldClient.assessed) throw new Error('unexpected');
	const oldCursor = ok(await store.getHistory({ symbol: 'AAPL', limit: 1 })).nextCursor!;
	return { store, generation, bookmark, kept, seenByOldClient, oldCursor };
}

describe('recovery simulation (restored metadata; generation renewal)', () => {
	it('WITHOUT renewal a restore reuses revisions, so a stale edit can match different content (the hazard)', async () => {
		const { store, generation, bookmark, seenByOldClient } = await scenario();
		await restore(store, bookmark);
		// The revision moved backwards, and the next write reuses the number the old client saw.
		expect(ok(await store.getDetail('AAPL')).revision).toBe(2);
		const reused = ok(
			await store.appendReview(
				appendCommand(generation, {
					reviewId: 'different-r3',
					createdAt: instant(30),
					draft: eventDriven('2026-03-02', { comment: 'a different third review' })
				})
			)
		);
		expect(reused.detail.revision).toBe(seenByOldClient.revision);
		expect(reused.detail.symbolRevision).toBe(seenByOldClient.symbolRevision);
		// An edit based on the pre-restore state is accepted although the content differs:
		// (generation, revision) is the same pair for two different states.
		const based = seenByOldClient;
		const accepted = await store.editCurrentReview(
			editCommand(generation, based, {
				reviewId: 'different-r3',
				draft: { comment: 'stale client overwrote it' }
			})
		);
		expect(accepted.status).toBe('ok');
	});

	it('WITH renewal old generations, cursors and retries can neither mutate nor match the renewed state', async () => {
		const { store, generation, bookmark, kept, seenByOldClient, oldCursor } = await scenario();
		await restore(store, bookmark);
		const renewed = await runInDurableObject(store, (_i, state) => renewGeneration(state.storage));
		expect(renewed.current).not.toBe(generation);
		const dump = () => snapshot(store);

		// Same revision numbers as before the restore are reused on the renewed generation...
		const fresh = ok(await store.getDetail('AAPL'));
		expect(fresh).toMatchObject({ generation: renewed.current, revision: 2 });

		const before = await dump();
		// ... but everything based on the old generation is refused, whatever its revision says.
		const staleEdit = await store.editCurrentReview(
			editCommand(generation, seenByOldClient, { draft: { comment: 'stale' } })
		);
		expect(rejection(staleEdit)).toEqual({
			code: 'GENERATION_MISMATCH',
			current: { generation: renewed.current, revision: 2 }
		});
		expect(rejection(await store.appendReview(kept)).code).toBe('GENERATION_MISMATCH');
		expect(rejection(await store.appendReview({ ...kept, expectedSymbolRevision: 3 })).code).toBe(
			'GENERATION_MISMATCH'
		);
		expect(
			rejection(await store.getHistory({ symbol: 'AAPL', limit: 1, cursor: oldCursor })).code
		).toBe('GENERATION_MISMATCH');
		expect(await dump()).toEqual(before);

		// A client that re-reads the state and starts over works normally on the new generation.
		const result = ok(
			await store.appendReview(
				appendCommand(renewed.current, {
					reviewId: 'after-recovery',
					createdAt: instant(40),
					draft: eventDriven('2026-04-01')
				})
			)
		);
		expect(result.detail).toMatchObject({ generation: renewed.current, revision: 3 });
		expect(await integrityProblems(store)).toEqual([]);
	});

	it('renewal is repeatable and every earlier generation stays refused', async () => {
		const store = storeFor(freshUser('renew-twice'));
		const first = await generationOf(store);
		const second = (await runInDurableObject(store, (_i, s) => renewGeneration(s.storage))).current;
		const third = (await runInDurableObject(store, (_i, s) => renewGeneration(s.storage))).current;
		expect(new Set([first, second, third]).size).toBe(3);
		for (const stale of [first, second]) {
			expect(rejection(await store.appendReview(appendCommand(stale))).code).toBe(
				'GENERATION_MISMATCH'
			);
		}
		ok(await store.appendReview(appendCommand(third)));
	});
});
