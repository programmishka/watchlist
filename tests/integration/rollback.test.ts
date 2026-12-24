import { runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import {
	appendCommand,
	appendOk,
	dumpTables,
	editCommand,
	freshUser,
	generationOf,
	integrityProblems,
	ok,
	storeFor
} from './support';

const GENERIC_MESSAGE = 'Research store operation failed.';

describe('transaction rollback and generic failures (real SQLite)', () => {
	it('negative control: returning a rejection from inside transactionSync after writing COMMITS, throwing rolls back', async () => {
		const store = storeFor(freshUser());
		await generationOf(store);
		const result = await runInDurableObject(store, (_instance, state) => {
			const sql = state.storage.sql;
			const count = () => Number(sql.exec('SELECT COUNT(*) AS n FROM meta').one().n);
			const base = count();
			// The pitfall: a "rejection" returned after a write is committed.
			state.storage.transactionSync(() => {
				sql.exec(`INSERT INTO meta (key, value) VALUES ('returned', '1')`);
				return { ok: false, code: 'REJECTED' };
			});
			const afterReturn = count();
			// The rule: a sentinel thrown inside, caught outside, rolls everything back.
			try {
				state.storage.transactionSync(() => {
					sql.exec(`INSERT INTO meta (key, value) VALUES ('thrown', '1')`);
					throw new Error('sentinel');
				});
			} catch {
				/* caught outside the transaction */
			}
			return { base, afterReturn, afterThrow: count() };
		});
		expect(result.afterReturn).toBe(result.base + 1); // committed: the harness can see this bug class
		expect(result.afterThrow).toBe(result.afterReturn); // rolled back
	});

	it('an unexpected exception after the review and summary writes rolls back every affected row (append)', async () => {
		const store = storeFor(freshUser());
		const generation = await generationOf(store);
		await appendOk(store, generation);
		const before = await dumpTables(store);

		const thrown = await runInDurableObject(store, async (instance, state) => {
			// Fails when the transaction reaches the counter update, i.e. AFTER the
			// review row, its indexes and the summary row were written.
			state.storage.sql.exec(
				`CREATE TRIGGER boom BEFORE UPDATE ON store_state BEGIN SELECT RAISE(ABORT, 'SECRET-NOTE select * from review'); END`
			);
			try {
				await instance.appendReview(appendCommand(generation, { symbol: 'MSFT' }));
				return undefined;
			} catch (error) {
				return error as Error;
			} finally {
				state.storage.sql.exec('DROP TRIGGER boom');
			}
		});
		expect(thrown?.message).toBe(GENERIC_MESSAGE);
		expect(thrown?.message).not.toContain('SECRET');
		expect(await dumpTables(store)).toEqual(before);
		expect(await integrityProblems(store)).toEqual([]);
	});

	it('an unexpected exception after the review update rolls back the correction (edit)', async () => {
		const store = storeFor(freshUser());
		const generation = await generationOf(store);
		await appendOk(store, generation);
		const detail = ok(await store.getDetail('AAPL'));
		if (!detail.assessed) throw new Error('unexpected');
		const before = await dumpTables(store);
		const thrown = await runInDurableObject(store, async (instance, state) => {
			state.storage.sql.exec(
				`CREATE TRIGGER boom BEFORE UPDATE ON symbol_summary BEGIN SELECT RAISE(ABORT, 'boom'); END`
			);
			try {
				await instance.editCurrentReview(
					editCommand(generation, detail, { draft: { comment: 'never stored' } })
				);
				return undefined;
			} catch (error) {
				return error as Error;
			} finally {
				state.storage.sql.exec('DROP TRIGGER boom');
			}
		});
		expect(thrown?.message).toBe(GENERIC_MESSAGE);
		expect(await dumpTables(store)).toEqual(before);
	});

	it('maps every infrastructure failure to one generic error without SQL text, identity, notes or URLs', async () => {
		const store = storeFor(freshUser('person@example.com'));
		const generation = await generationOf(store);
		await appendOk(store, generation, {
			draft: {
				reviewedAt: '2026-01-01',
				reviewType: 'EVENT_DRIVEN',
				thesisStatus: 'INTACT',
				comment: 'SECRET-NOTE',
				sourceUrl: 'https://secret.example.com/path'
			}
		});
		const failures = await runInDurableObject(store, async (instance, state) => {
			state.storage.sql.exec('DROP TABLE symbol_summary');
			const attempt = async (call: () => Promise<unknown>) => {
				try {
					await call();
					return 'no error';
				} catch (error) {
					return (error as Error).message;
				}
			};
			return [
				await attempt(() => instance.getSummaries(['AAPL'])),
				await attempt(() => instance.getDetail('AAPL')),
				await attempt(() => instance.getHistory({ symbol: 'AAPL' })),
				await attempt(() => instance.appendReview(appendCommand(generation))),
				await attempt(() =>
					instance.editCurrentReview(
						editCommand(generation, {
							symbolRevision: 1,
							currentReview: {
								review: {
									id: 'x',
									createdAt: 'x',
									reviewedAt: '2026-01-01',
									reviewType: 'EVENT_DRIVEN',
									thesisStatus: 'INTACT'
								},
								lastModifiedRevision: 1
							}
						})
					)
				)
			];
		});
		expect(new Set(failures)).toEqual(new Set([GENERIC_MESSAGE]));
	});
});
