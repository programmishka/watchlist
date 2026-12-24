import { evictDurableObject, runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { renewGeneration } from '../../src/research-store/generation';
import {
	CURRENT_SCHEMA_VERSION,
	ensureSchema,
	MIGRATIONS,
	UnsupportedSchemaVersionError,
	type Migration
} from '../../src/research-store/schema';
import {
	appendOk,
	dumpTables,
	editCommand,
	freshUser,
	generationOf,
	integrityProblems,
	ok,
	storeFor
} from './support';

describe('schema creation and reopening (real SQLite)', () => {
	it('creates the documented tables, indexes and metadata on a new object', async () => {
		const store = storeFor(freshUser());
		await generationOf(store);
		const found = await runInDurableObject(store, (_instance, state) => {
			const sql = state.storage.sql;
			return {
				tables: sql
					.exec(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`)
					.toArray()
					.map((row) => row.name),
				indexes: sql
					.exec(`SELECT name FROM sqlite_master WHERE type = 'index' ORDER BY name`)
					.toArray()
					.map((row) => row.name),
				version: sql.exec(`SELECT value FROM meta WHERE key = 'schema_version'`).one().value,
				state: sql.exec('SELECT revision, symbol_count FROM store_state').one()
			};
		});
		expect(found.tables).toEqual(
			expect.arrayContaining(['meta', 'review', 'store_state', 'symbol_summary'])
		);
		expect(found.indexes).toEqual(['review_create_key', 'review_edit_key', 'review_history']);
		expect(found.version).toBe(String(CURRENT_SCHEMA_VERSION));
		expect(found.state).toEqual({ revision: 0, symbol_count: 0 });
	});

	it('uses the intended indexes for history, create retry and edit retry lookups', async () => {
		const store = storeFor(freshUser());
		await generationOf(store);
		const plans = await runInDurableObject(store, (_instance, state) => {
			const plan = (query: string, ...bindings: string[]) =>
				state.storage.sql
					.exec(`EXPLAIN QUERY PLAN ${query}`, ...bindings)
					.toArray()
					.map((row) => String(row.detail))
					.join(' | ');
			return {
				history: plan(
					`SELECT id FROM review WHERE symbol = ? AND (reviewed_at, created_at, id) < (?, ?, ?)
					 ORDER BY reviewed_at DESC, created_at DESC, id DESC LIMIT 5`,
					'AAPL',
					'2027-01-01',
					'2027-01-01T00:00:00.000Z',
					'z'
				),
				create: plan(
					'SELECT id FROM review WHERE create_generation = ? AND symbol = ? AND create_key = ?',
					'g',
					'AAPL',
					'k'
				),
				edit: plan(
					'SELECT id FROM review WHERE edit_generation = ? AND symbol = ? AND edit_key = ?',
					'g',
					'AAPL',
					'k'
				)
			};
		});
		expect(plans.history).toContain('review_history');
		expect(plans.create).toContain('review_create_key');
		expect(plans.edit).toContain('review_edit_key');
	});

	it('reopens an existing database after eviction without losing or regenerating anything', async () => {
		const store = storeFor(freshUser());
		const generation = await generationOf(store);
		await appendOk(store, generation);
		const before = await dumpTables(store);
		await evictDurableObject(store);
		const after = await dumpTables(store);
		expect(after).toEqual(before);
		expect(await generationOf(store)).toBe(generation);
		expect(await integrityProblems(store)).toEqual([]);
	});

	it('is idempotent: running the migrations again changes nothing', async () => {
		const store = storeFor(freshUser());
		const generation = await generationOf(store);
		await appendOk(store, generation);
		const before = await dumpTables(store);
		const found = await runInDurableObject(store, (_instance, state) => [
			ensureSchema(state.storage),
			ensureSchema(state.storage),
			ensureSchema(state.storage, MIGRATIONS, () => 'ignored-generation-never-used-xx')
		]);
		expect(found).toEqual([1, 1, 1]);
		expect(await dumpTables(store)).toEqual(before);
	});

	it('rejects a newer schema version and never resets existing data', async () => {
		const store = storeFor(freshUser());
		const generation = await generationOf(store);
		await appendOk(store, generation);
		const before = await dumpTables(store);

		const error = await runInDurableObject(store, (_instance, state) => {
			state.storage.sql.exec(`UPDATE meta SET value = '99' WHERE key = 'schema_version'`);
			try {
				ensureSchema(state.storage);
				return undefined;
			} catch (caught) {
				return caught;
			}
		});
		expect(error).toBeInstanceOf(UnsupportedSchemaVersionError);
		expect((error as UnsupportedSchemaVersionError).found).toBe(99);

		// The data is untouched: restore the version marker and compare every row.
		await runInDurableObject(store, (_instance, state) => {
			state.storage.sql.exec(`UPDATE meta SET value = '1' WHERE key = 'schema_version'`);
		});
		expect(await dumpTables(store)).toEqual(before);
	});

	it('refuses to start on a newer schema: every call fails generically and no data is reset', async () => {
		const user = freshUser();
		const store = storeFor(user);
		const generation = await generationOf(store);
		await appendOk(store, generation);
		await runInDurableObject(store, (_instance, state) => {
			state.storage.sql.exec(`UPDATE meta SET value = '99' WHERE key = 'schema_version'`);
		});
		await evictDurableObject(store);
		await expect(storeFor(user).getDetail('AAPL')).rejects.toThrow();
		await expect(storeFor(user).getSummaries(['AAPL'])).rejects.toThrow();
	});

	it('rolls a failing migration back completely and keeps the previous version', async () => {
		const store = storeFor(freshUser());
		const generation = await generationOf(store);
		await appendOk(store, generation);
		const before = await dumpTables(store);
		const failing: Migration = {
			version: 2,
			apply: ({ runner }) => {
				runner.run('CREATE TABLE half_migrated (x INTEGER)');
				runner.run('ALTER TABLE review ADD COLUMN extra TEXT');
				throw new Error('simulated migration failure');
			}
		};
		const outcome = await runInDurableObject(store, (_instance, state) => {
			try {
				ensureSchema(state.storage, [...MIGRATIONS, failing]);
				return 'applied';
			} catch {
				return 'failed';
			}
		});
		expect(outcome).toBe('failed');
		const leftovers = await runInDurableObject(store, (_instance, state) => ({
			table: state.storage.sql
				.exec(`SELECT name FROM sqlite_master WHERE name = 'half_migrated'`)
				.toArray(),
			column: state.storage.sql
				.exec(`SELECT name FROM pragma_table_info('review') WHERE name = 'extra'`)
				.toArray()
		}));
		expect(leftovers).toEqual({ table: [], column: [] });
		expect(await dumpTables(store)).toEqual(before);
	});

	it('applies an additive forward migration: old data stays readable and column-level updates keep new columns', async () => {
		const store = storeFor(freshUser());
		const generation = await generationOf(store);
		const created = await appendOk(store, generation, { reviewId: 'keep-1' });
		const additive: Migration = {
			version: 2,
			apply: ({ runner }) => {
				runner.run('ALTER TABLE review ADD COLUMN extra TEXT');
			}
		};
		await runInDurableObject(store, (_instance, state) => {
			expect(ensureSchema(state.storage, [...MIGRATIONS, additive])).toBe(1);
			// A newer deployment wrote a value into the column this version does not know.
			state.storage.sql.exec(`UPDATE review SET extra = 'written-by-a-newer-version'`);
		});
		// This (older) code edits the review: its column-level UPDATE must not drop or reset `extra`.
		const detail = ok(await store.getDetail('AAPL'));
		if (!detail.assessed) throw new Error('unexpected');
		ok(
			await store.editCurrentReview(
				editCommand(generation, detail, { draft: { thesisStatus: 'AT_RISK' } })
			)
		);
		const extra = await runInDurableObject(store, (_instance, state) =>
			state.storage.sql.exec('SELECT extra, thesis_status FROM review').one()
		);
		expect(extra).toEqual({ extra: 'written-by-a-newer-version', thesis_status: 'AT_RISK' });
		expect(created.review.review.id).toBe('keep-1');
		expect(await integrityProblems(store)).toEqual([]);
	});

	it('enforces the schema CHECK constraints independently of the application code', async () => {
		const store = storeFor(freshUser());
		await generationOf(store);
		const result = await runInDurableObject(store, (_instance, state) => {
			const attempt = (statement: string) => {
				try {
					state.storage.sql.exec(statement);
					return 'accepted';
				} catch {
					return 'rejected';
				}
			};
			return {
				revision: attempt('UPDATE store_state SET revision = -1'),
				secondStateRow: attempt(
					`INSERT INTO store_state (id, generation, revision, symbol_count) VALUES (2, 'x', 0, 0)`
				),
				badType: attempt(
					`INSERT INTO review (symbol, id, created_at, reviewed_at, review_type, thesis_status, logical_size,
						last_modified_revision, create_generation, create_key, create_hash)
					 VALUES ('A', 'i', 'c', '2026-01-01', 'NOPE', 'INTACT', 1, 1, 'g', 'k', 'h')`
				)
			};
		});
		expect(result).toEqual({
			revision: 'rejected',
			secondStateRow: 'rejected',
			badType: 'rejected'
		});
	});
});

describe('generation primitive', () => {
	it('renews to a distinct opaque value', async () => {
		const store = storeFor(freshUser());
		const before = await generationOf(store);
		const renewed = await runInDurableObject(store, (_instance, state) =>
			renewGeneration(state.storage)
		);
		expect(renewed.previous).toBe(before);
		expect(renewed.current).not.toBe(before);
		expect(await generationOf(store)).toBe(renewed.current);
		// A generator that keeps returning the current value cannot "renew" to it.
		await expect(
			runInDurableObject(store, (_instance, state) =>
				renewGeneration(state.storage, () => renewed.current)
			)
		).rejects.toThrow();
	});

	it('exposes exactly the five store operations as RPC methods', async () => {
		const { ResearchStore } = await import('../../src/research-store/ResearchStore');
		const methods = Object.getOwnPropertyNames(ResearchStore.prototype)
			.filter((name) => name !== 'constructor')
			.sort();
		expect(methods).toEqual([
			'appendReview',
			'editCurrentReview',
			'getDetail',
			'getHistory',
			'getSummaries'
		]);
	});
});
