# TASK-048a — Spike fixtures (verbatim record)

Companion to [`durable-object-compatibility-spike.md`](./durable-object-compatibility-spike.md).
These are the **exact** files used by the experiment, preserved as documentation
because the runnable fixture was removed from the repository (see §11 of the spike
report). They are synthetic, contain no secrets and are **not** the Research schema.
To reproduce, recreate the files at the stated paths (see §10 of the report).

### `spike-do/wrangler.jsonc`

```jsonc
{
	"$schema": "../node_modules/wrangler/config-schema.json",
	"name": "spike-research-store",
	"main": "src/worker.ts",
	"compatibility_date": "2026-09-03",
	"workers_dev": false,
	"preview_urls": false,
	"durable_objects": {
		"bindings": [{ "name": "SPIKE_STORE", "class_name": "SpikeStore" }]
	},
	"migrations": [{ "tag": "v1", "new_sqlite_classes": ["SpikeStore"] }]
}
```

### `spike-do/src/worker.ts`

```ts
/**
 * TASK-048a experiment ONLY. Synthetic data. Not a Research schema.
 * Separate Worker exporting a SQLite-backed Durable Object; the default fetch
 * handler rejects everything (no public surface).
 */
import { DurableObject } from 'cloudflare:workers';

export type StoreErrorCode =
	| 'REVISION_CONFLICT'
	| 'NOT_FOUND'
	| 'RETRY_KEY_REUSED'
	| 'CAPACITY_REACHED'
	| 'INJECTED_DOMAIN_FAILURE';

export type StoreResult<T> =
	| { readonly ok: true; readonly value: T }
	| { readonly ok: false; readonly code: StoreErrorCode; readonly currentRevision?: number };

export type Fault =
	/** throw a platform-style Error after revision+record+summary writes (must roll back) */
	| 'throw-after-writes'
	/** throw a private sentinel after writes; caught OUTSIDE the txn and mapped to a rejected result (must roll back) */
	| 'reject-after-writes'
	/** NEGATIVE CONTROL: return a rejected result from INSIDE the txn after writes (commits partial state) */
	| 'return-rejected-inside-txn';

export interface AppendInput {
	readonly content: string;
	readonly key?: string;
	readonly capacity?: number;
	readonly expectedRevision?: number;
	readonly fault?: Fault;
	/** widens the race window between the async hash and the transaction */
	readonly delayMs?: number;
}

export interface EditInput {
	readonly id: string;
	readonly expectedRevision: number;
	readonly content: string;
	readonly delayMs?: number;
}

export interface RecordRow {
	readonly id: string;
	readonly content: string;
	readonly revision: number;
	readonly createKey: string | null;
}

export interface Snapshot {
	readonly revision: number;
	readonly records: readonly RecordRow[];
	readonly summary: { readonly count: number; readonly lastRecordId: string | null };
	readonly consistent: boolean;
}

class DomainRollback extends Error {
	constructor(readonly code: StoreErrorCode) {
		super(code);
	}
}

async function sha256Hex(text: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
	return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class SpikeStore extends DurableObject<Env> {
	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);
		// Schema created once, before any request is delivered.
		ctx.blockConcurrencyWhile(async () => {
			ctx.storage.sql.exec(`
				CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
				INSERT OR IGNORE INTO meta (key, value) VALUES ('revision', '0');
				CREATE TABLE IF NOT EXISTS record (
					id TEXT PRIMARY KEY,
					content TEXT NOT NULL,
					revision INTEGER NOT NULL,
					create_key TEXT,
					payload_hash TEXT NOT NULL
				);
				CREATE UNIQUE INDEX IF NOT EXISTS record_create_key
					ON record (create_key) WHERE create_key IS NOT NULL;
				CREATE TABLE IF NOT EXISTS summary (
					id INTEGER PRIMARY KEY CHECK (id = 1),
					record_count INTEGER NOT NULL,
					last_record_id TEXT
				);
				INSERT OR IGNORE INTO summary (id, record_count, last_record_id) VALUES (1, 0, NULL);
			`);
		});
	}

	private revision(): number {
		return Number(this.ctx.storage.sql.exec(`SELECT value FROM meta WHERE key='revision'`).one().value);
	}

	async append(input: AppendInput): Promise<StoreResult<{ id: string; revision: number; replay: boolean }>> {
		const hash = await sha256Hex(input.content); // async work happens BEFORE the transaction
		if (input.delayMs) await sleep(input.delayMs);
		const sql = this.ctx.storage.sql;
		try {
			return this.ctx.storage.transactionSync((): StoreResult<{ id: string; revision: number; replay: boolean }> => {
				if (input.key !== undefined) {
					const existing = sql
						.exec<{ id: string; payload_hash: string }>(
							'SELECT id, payload_hash FROM record WHERE create_key = ?',
							input.key
						)
						.toArray()[0];
					if (existing) {
						return existing.payload_hash === hash
							? { ok: true, value: { id: existing.id, revision: this.revision(), replay: true } }
							: { ok: false, code: 'RETRY_KEY_REUSED' };
					}
				}
				const current = this.revision();
				if (input.expectedRevision !== undefined && input.expectedRevision !== current) {
					return { ok: false, code: 'REVISION_CONFLICT', currentRevision: current };
				}
				if (input.capacity !== undefined) {
					const n = sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM record').one().n;
					if (n >= input.capacity) return { ok: false, code: 'CAPACITY_REACHED' };
				}
				// --- writes begin ---
				const next = current + 1;
				const id = crypto.randomUUID();
				sql.exec(`UPDATE meta SET value = ? WHERE key = 'revision'`, String(next));
				sql.exec(
					'INSERT INTO record (id, content, revision, create_key, payload_hash) VALUES (?, ?, ?, ?, ?)',
					id,
					input.content,
					next,
					input.key ?? null,
					hash
				);
				sql.exec(
					`UPDATE summary SET record_count = (SELECT COUNT(*) FROM record), last_record_id = ? WHERE id = 1`,
					id
				);
				if (input.fault === 'throw-after-writes') throw new Error('injected platform-style failure');
				if (input.fault === 'reject-after-writes') throw new DomainRollback('INJECTED_DOMAIN_FAILURE');
				if (input.fault === 'return-rejected-inside-txn') {
					return { ok: false, code: 'INJECTED_DOMAIN_FAILURE' }; // returns => COMMITS the writes above
				}
				return { ok: true, value: { id, revision: next, replay: false } };
			});
		} catch (error) {
			if (error instanceof DomainRollback) return { ok: false, code: error.code };
			throw error;
		}
	}

	async edit(input: EditInput): Promise<StoreResult<{ revision: number }>> {
		await sha256Hex(input.content);
		if (input.delayMs) await sleep(input.delayMs);
		const sql = this.ctx.storage.sql;
		return this.ctx.storage.transactionSync((): StoreResult<{ revision: number }> => {
			const row = sql
				.exec<{ revision: number }>('SELECT revision FROM record WHERE id = ?', input.id)
				.toArray()[0];
			if (!row) return { ok: false, code: 'NOT_FOUND' };
			if (row.revision !== input.expectedRevision) {
				return { ok: false, code: 'REVISION_CONFLICT', currentRevision: this.revision() };
			}
			const next = this.revision() + 1;
			sql.exec(`UPDATE meta SET value = ? WHERE key = 'revision'`, String(next));
			sql.exec('UPDATE record SET content = ?, revision = ? WHERE id = ?', input.content, next, input.id);
			return { ok: true, value: { revision: next } };
		});
	}

	async read(): Promise<Snapshot> {
		const sql = this.ctx.storage.sql;
		const records = sql
			.exec<{ id: string; content: string; revision: number; create_key: string | null }>(
				'SELECT id, content, revision, create_key FROM record ORDER BY rowid'
			)
			.toArray()
			.map((r) => ({ id: r.id, content: r.content, revision: r.revision, createKey: r.create_key }));
		const summary = sql
			.exec<{ record_count: number; last_record_id: string | null }>(
				'SELECT record_count, last_record_id FROM summary WHERE id = 1'
			)
			.one();
		return {
			revision: this.revision(),
			records,
			summary: { count: summary.record_count, lastRecordId: summary.last_record_id },
			consistent: summary.record_count === records.length
		};
	}

	/** Seeds N synthetic rows (one transaction) for measurement; returns cursor + size metrics. */
	async measure(rows: number): Promise<Record<string, number>> {
		const sql = this.ctx.storage.sql;
		const before = sql.databaseSize;
		const seed = sql.exec(`SELECT 1`); // cursor metrics are available on any cursor
		seed.toArray();
		let written = 0;
		this.ctx.storage.transactionSync(() => {
			for (let i = 0; i < rows; i++) {
				const c = sql.exec(
					'INSERT INTO record (id, content, revision, create_key, payload_hash) VALUES (?, ?, 1, ?, ?)',
					`measure-${i}`,
					'x'.repeat(200),
					`measure-key-${i}`,
					'h'.repeat(64)
				);
				written += c.rowsWritten;
			}
		});
		const after = sql.databaseSize;
		const count = sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM record');
		const countN = count.one().n;
		const countRead = count.rowsRead;
		const all = sql.exec('SELECT * FROM record');
		all.toArray();
		const allRead = all.rowsRead;
		const point = sql.exec('SELECT * FROM record WHERE id = ?', 'measure-0');
		point.toArray();
		const byKey = sql.exec('SELECT * FROM record WHERE create_key = ?', 'measure-key-0');
		byKey.toArray();
		// One representative append (revision bump + insert + COUNT-maintained summary), cursor metrics summed.
		let appendRead = 0;
		let appendWritten = 0;
		this.ctx.storage.transactionSync(() => {
			const cursors = [
				sql.exec(`SELECT value FROM meta WHERE key='revision'`),
				sql.exec(`UPDATE meta SET value = '9999' WHERE key='revision'`),
				sql.exec(
					'INSERT INTO record (id, content, revision, create_key, payload_hash) VALUES (?, ?, 1, ?, ?)',
					'append-probe',
					'y'.repeat(200),
					'append-probe-key',
					'h'.repeat(64)
				),
				sql.exec(`UPDATE summary SET record_count = (SELECT COUNT(*) FROM record), last_record_id = 'append-probe' WHERE id = 1`)
			];
			for (const c of cursors) {
				c.toArray();
				appendRead += c.rowsRead;
				appendWritten += c.rowsWritten;
			}
		});
		return {
			appendProbeRowsRead: appendRead,
			appendProbeRowsWritten: appendWritten,
			rowsInserted: rows,
			rowsWrittenReportedByCursors: written,
			databaseSizeBefore: before,
			databaseSizeAfter: after,
			countStarValue: countN,
			countStarRowsRead: countRead,
			fullScanRowsRead: allRead,
			pointLookupByPkRowsRead: point.rowsRead,
			pointLookupByUniqueIndexRowsRead: byKey.rowsRead
		};
	}

	async runtimeInfo(): Promise<Record<string, string | boolean | null>> {
		return {
			isWellFormedAvailable: typeof (String.prototype as { isWellFormed?: unknown }).isWellFormed === 'function',
			wellFormedResult: 'ab'.isWellFormed() && !'a\uD800b'.isWellFormed() ? 'correct' : 'WRONG',
			userAgent: typeof navigator === 'undefined' ? null : navigator.userAgent,
			objectId: this.ctx.id.toString(),
			objectName: (this.ctx.id as { name?: string }).name ?? null,
			jurisdiction: (this.ctx.id as { jurisdiction?: string }).jurisdiction ?? null
		};
	}
}

export default {
	fetch(): Response {
		return new Response('Not found', { status: 404 });
	}
} satisfies ExportedHandler<Env>;
```

### `src/routes/api/__spike/[op]/+server.ts (temporary app-side route)`

```ts
// TASK-048a TEMPORARY experimental route. Synthetic identities only. Removed after verification.
import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import type { AppendInput, EditInput } from '../../../../../spike-do/src/worker';

export const POST: RequestHandler = async ({ params, request, platform }) => {
	// Synthetic identity supplied by the experiment driver (NOT the production auth path).
	const user = request.headers.get('x-spike-user');
	if (!user) error(400, 'x-spike-user required');
	const env = platform?.env;
	if (!env?.SPIKE_STORE) error(503, 'SPIKE_STORE binding unavailable');
	const jurisdiction = request.headers.get('x-spike-jurisdiction');
	const namespace = jurisdiction === 'eu' ? env.SPIKE_STORE.jurisdiction('eu') : env.SPIKE_STORE;

	const stub = namespace.get(namespace.idFromName(user)); // typed: DurableObjectStub<SpikeStore>
	const body: unknown = await request.json().catch(() => ({}));
	try {
		switch (params.op) {
			case 'append':
				return json(await stub.append(body as AppendInput));
			case 'edit':
				return json(await stub.edit(body as EditInput));
			case 'read':
				return json(await stub.read());
			case 'measure':
				return json(await stub.measure(Number((body as { rows?: number }).rows ?? 100)));
			case 'runtime':
				return json(await stub.runtimeInfo());
			case 'ids': {
				let eu: string | { error: string };
				try {
					eu = env.SPIKE_STORE.jurisdiction('eu').idFromName(user).toString();
				} catch (e) {
					eu = { error: (e as Error).message };
				}
				return json({ plain: namespace.idFromName(user).toString(), eu });
			}
			default:
				error(404, 'unknown op');
		}
	} catch (e) {
		if (e && typeof e === 'object' && 'status' in e) throw e;
		const err = e as Error;
		return json({ platformError: { name: err.name, message: err.message } }, { status: 500 });
	}
};
```

### `spike-do/scripts/experiments.mjs`

```js
// TASK-048a experiment driver. Usage: node spike-do/scripts/experiments.mjs <baseUrl> [repetitions] [phase]
// phase: "all" (default) | "write" (persistence phase 1) | "verify" (persistence phase 2)
import assert from 'node:assert/strict';

const base = process.argv[2] ?? 'http://localhost:5173';
const REPS = Number(process.argv[3] ?? 25);
const phase = process.argv[4] ?? 'all';
const run = process.env.SPIKE_RUN ?? Date.now().toString(36);
const results = [];

async function call(user, op, body = {}, extra = {}) {
	const res = await fetch(`${base}/api/__spike/${op}`, {
		method: 'POST',
		headers: { 'content-type': 'application/json', 'x-spike-user': user, ...extra },
		body: JSON.stringify(body)
	});
	const text = await res.text();
	let parsed;
	try { parsed = JSON.parse(text); } catch { parsed = { raw: text }; }
	return { status: res.status, body: parsed };
}
const ok = (r) => { assert.equal(r.status, 200, JSON.stringify(r)); return r.body; };

async function experiment(name, reps, fn) {
	let passed = 0;
	for (let i = 0; i < reps; i++) {
		try { await fn(`${run}-${name}-${i}`, i); passed++; }
		catch (e) { results.push({ name, reps, passed, failure: String(e.message ?? e).slice(0, 400) }); console.log(`FAIL ${name} #${i}: ${e.message}`); return; }
	}
	results.push({ name, reps, passed });
	console.log(`PASS ${name} (${passed}/${reps})`);
}

if (phase === 'all') {
	await experiment('concurrent-conflicting-edits', REPS, async (user) => {
		const a = ok(await call(user, 'append', { content: 'base' })).value;
		const [r1, r2] = await Promise.all([
			call(user, 'edit', { id: a.id, expectedRevision: a.revision, content: 'winner-A', delayMs: 5 }),
			call(user, 'edit', { id: a.id, expectedRevision: a.revision, content: 'winner-B', delayMs: 5 })
		]);
		const b1 = ok(r1), b2 = ok(r2);
		const wins = [b1, b2].filter((r) => r.ok), losses = [b1, b2].filter((r) => !r.ok);
		assert.equal(wins.length, 1); assert.equal(losses.length, 1);
		assert.equal(losses[0].code, 'REVISION_CONFLICT');
		const snap = ok(await call(user, 'read'));
		const expected = b1.ok ? 'winner-A' : 'winner-B';
		assert.equal(snap.records[0].content, expected);
		assert.equal(snap.revision, a.revision + 1);
		assert.equal(snap.records[0].revision, a.revision + 1);
		assert.equal(losses[0].currentRevision, a.revision + 1);
	});

	await experiment('concurrent-independent-appends', REPS, async (user) => {
		const rs = await Promise.all([1, 2, 3, 4].map((n) => call(user, 'append', { content: `rec-${n}`, delayMs: n % 2 })));
		const bodies = rs.map(ok); assert.ok(bodies.every((b) => b.ok));
		const snap = ok(await call(user, 'read'));
		assert.equal(snap.records.length, 4); assert.equal(snap.revision, 4);
		assert.equal(snap.summary.count, 4); assert.equal(snap.consistent, true);
		assert.deepEqual([...snap.records.map((r) => r.revision)].sort(), [1, 2, 3, 4]);
	});

	await experiment('rollback-thrown-platform-error', REPS, async (user) => {
		ok(await call(user, 'append', { content: 'keep' }));
		const before = ok(await call(user, 'read'));
		const r = await call(user, 'append', { content: 'doomed', fault: 'throw-after-writes' });
		assert.equal(r.status, 500); // platform error is a thrown exception across RPC, NOT an expected result
		assert.ok(r.body.platformError, JSON.stringify(r.body));
		globalThis.__lastPlatformError = r.body.platformError;
		const after = ok(await call(user, 'read'));
		assert.deepEqual(after, before);
	});

	await experiment('rollback-rejected-result-via-sentinel', REPS, async (user) => {
		ok(await call(user, 'append', { content: 'keep' }));
		const before = ok(await call(user, 'read'));
		const r = ok(await call(user, 'append', { content: 'doomed', fault: 'reject-after-writes' }));
		assert.deepEqual(r, { ok: false, code: 'INJECTED_DOMAIN_FAILURE' });
		assert.deepEqual(ok(await call(user, 'read')), before);
	});

	await experiment('NEGATIVE-CONTROL-return-rejected-inside-txn-commits', 3, async (user) => {
		const r = ok(await call(user, 'append', { content: 'leaks', fault: 'return-rejected-inside-txn' }));
		assert.equal(r.ok, false);
		const snap = ok(await call(user, 'read'));
		// The pitfall: a rejected RESULT returned from inside the callback still commits the writes.
		assert.equal(snap.records.length, 1); assert.equal(snap.revision, 1);
	});

	await experiment('unique-retry-key-concurrent-identical', REPS, async (user) => {
		const rs = (await Promise.all(Array.from({ length: 5 }, () => call(user, 'append', { content: 'same', key: 'K1', delayMs: 3 })))).map(ok);
		assert.ok(rs.every((r) => r.ok));
		assert.equal(rs.filter((r) => !r.value.replay).length, 1);
		assert.equal(rs.filter((r) => r.value.replay).length, 4);
		assert.equal(new Set(rs.map((r) => r.value.id)).size, 1);
		const snap = ok(await call(user, 'read'));
		assert.equal(snap.records.length, 1); assert.equal(snap.revision, 1);
		const reuse = ok(await call(user, 'append', { content: 'different', key: 'K1' }));
		assert.deepEqual(reuse, { ok: false, code: 'RETRY_KEY_REUSED' });
		assert.equal(ok(await call(user, 'read')).revision, 1);
	});

	await experiment('atomic-capacity', REPS, async (user) => {
		const CAP = 5;
		const rs = (await Promise.all(Array.from({ length: 14 }, (_, n) => call(user, 'append', { content: `c${n}`, capacity: CAP, delayMs: n % 3 })))).map(ok);
		assert.equal(rs.filter((r) => r.ok).length, CAP);
		assert.ok(rs.filter((r) => !r.ok).every((r) => r.code === 'CAPACITY_REACHED'));
		const snap = ok(await call(user, 'read'));
		assert.equal(snap.records.length, CAP); assert.equal(snap.summary.count, CAP); assert.equal(snap.revision, CAP);
	});

	await experiment('user-isolation', REPS, async (user) => {
		const A = `${user}-A`, B = `${user}-B`;
		const [ra, rb] = (await Promise.all([call(A, 'append', { content: 'secret-A' }), call(B, 'append', { content: 'secret-B', key: 'shared-key' })])).map(ok);
		const sa = ok(await call(A, 'read')), sb = ok(await call(B, 'read'));
		assert.equal(sa.records.length, 1); assert.equal(sb.records.length, 1);
		assert.equal(sa.records[0].content, 'secret-A'); assert.equal(sb.records[0].content, 'secret-B');
		// B cannot edit A's record by id (not found in B's object), A's record untouched
		const x = ok(await call(B, 'edit', { id: ra.value.id, expectedRevision: ra.value.revision, content: 'hijack' }));
		assert.deepEqual(x, { ok: false, code: 'NOT_FOUND' });
		assert.equal(ok(await call(A, 'read')).records[0].content, 'secret-A');
		// the same create key is independent per user object
		const again = ok(await call(A, 'append', { content: 'secret-A2', key: 'shared-key' }));
		assert.equal(again.ok && !again.value.replay, true);
		const ids = ok(await call(A, 'ids'));
		const idsB = ok(await call(B, 'ids'));
		assert.notEqual(ids.plain, idsB.plain);
	});

	await experiment('read-after-write', REPS, async (user, i) => {
		for (let n = 1; n <= 5; n++) {
			const w = ok(await call(user, 'append', { content: `raw-${n}` }));
			const snap = ok(await call(user, 'read'));
			assert.equal(snap.revision, n);
			assert.ok(snap.records.some((r) => r.id === w.value.id));
		}
		const last = ok(await call(user, 'read')).records.at(-1);
		const e = ok(await call(user, 'edit', { id: last.id, expectedRevision: last.revision, content: 'edited' }));
		assert.equal(ok(await call(user, 'read')).records.at(-1).content, 'edited');
		assert.equal(e.value.revision, 6);
	});

	await experiment('append-vs-edit-race-no-lost-update', REPS, async (user) => {
		const base1 = ok(await call(user, 'append', { content: 'r0' })).value;
		const rs = (await Promise.all([
			call(user, 'edit', { id: base1.id, expectedRevision: base1.revision, content: 'edited', delayMs: 2 }),
			call(user, 'append', { content: 'appended', delayMs: 1 })
		])).map(ok);
		assert.ok(rs.every((r) => r.ok));
		const snap = ok(await call(user, 'read'));
		assert.equal(snap.records.length, 2); assert.equal(snap.revision, 3); assert.equal(snap.consistent, true);
		assert.equal(snap.records.find((r) => r.id === base1.id).content, 'edited');
	});
}

if (phase === 'write') {
	const user = `${run}-persist`;
	ok(await call(user, 'append', { content: 'persisted-1', key: 'P1' }));
	ok(await call(user, 'append', { content: 'persisted-2' }));
	console.log(`WROTE user=${user}`);
}
if (phase === 'verify') {
	const user = `${run}-persist`;
	const snap = ok(await call(user, 'read'));
	assert.equal(snap.records.length, 2); assert.equal(snap.revision, 2);
	assert.deepEqual(snap.records.map((r) => r.content), ['persisted-1', 'persisted-2']);
	assert.equal(ok(await call(user, 'append', { content: 'persisted-1', key: 'P1' })).value.replay, true);
	console.log(`PASS persistence-across-restart`);
}

if (globalThis.__lastPlatformError) console.log('Observed platform error as seen by the app:', JSON.stringify(globalThis.__lastPlatformError));
const failed = results.filter((r) => r.failure);
console.log(JSON.stringify(results));
process.exit(failed.length ? 1 : 0);
```

### `spike-do/scripts/supervise.mjs`

```js
// TASK-048a: single-command supervisor for the two-process local workflow.
//   node spike-do/scripts/supervise.mjs dev     [--run "<cmd>"]
//   node spike-do/scripts/supervise.mjs preview [--run "<cmd>"]
// Startup order: storage Worker (B) first, wait until its port accepts connections, then the app (A).
// Failure propagation: if either child exits (or fails to become ready) the other is stopped and the
// supervisor exits non-zero. Signals (SIGINT/SIGTERM/SIGHUP) stop both process GROUPS. --run executes a
// command once both are ready, tears everything down, and exits with that command's exit code (CI mode).
import { spawn } from 'node:child_process';
import net from 'node:net';

const mode = process.argv[2];
if (mode !== 'dev' && mode !== 'preview') { console.error('usage: supervise.mjs dev|preview [--run "<cmd>"]'); process.exit(2); }
const runIdx = process.argv.indexOf('--run');
const runCmd = runIdx > -1 ? process.argv[runIdx + 1] : undefined;
const STATE = process.env.SPIKE_STATE_DIR ?? '/tmp/spike-state';
const B_PORT = 8801;
const A_PORT = mode === 'dev' ? 5173 : 4173;
const READY_TIMEOUT_MS = 60_000;

const children = new Map(); // name -> ChildProcess
const groups = new Set(); // every process-group id ever started: the group can outlive its leader (orphaned workerd)
let shuttingDown = false;
let exitCode = 0;

function start(name, command, args) {
	const child = spawn(command, args, { stdio: ['ignore', 'inherit', 'inherit'], detached: true }); // own process group
	children.set(name, child);
	groups.add(child.pid);
	child.on('exit', (code, signal) => {
		children.delete(name);
		if (!shuttingDown) {
			console.error(`[supervise] ${name} exited unexpectedly (code=${code}, signal=${signal}); stopping everything`);
			shutdown(code || 1);
		}
	});
	return child;
}
function groupAlive(pgid) { try { process.kill(-pgid, 0); return true; } catch { return false; } }
async function shutdown(code) {
	if (shuttingDown) return;
	shuttingDown = true;
	exitCode = code;
	for (const pgid of groups) try { process.kill(-pgid, 'SIGINT'); } catch { /* gone */ }
	const deadline = Date.now() + 8000;
	while ([...groups].some(groupAlive) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
	for (const pgid of groups) try { process.kill(-pgid, 'SIGKILL'); } catch { /* gone: no orphans left */ }
	process.exit(exitCode);
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => shutdown(130));

// `localhost` may resolve to ::1 (Vite) or 127.0.0.1 (wrangler); probe both.
function probe(port, host) {
	return new Promise((resolve) => {
		const s = net.connect({ port, host }, () => { s.destroy(); resolve(true); });
		s.on('error', () => resolve(false));
	});
}
async function portOpen(port) {
	return (await probe(port, '127.0.0.1')) || (await probe(port, '::1'));
}
async function waitForPort(name, port) {
	const deadline = Date.now() + READY_TIMEOUT_MS;
	while (Date.now() < deadline) {
		if (shuttingDown) return false;
		if (await portOpen(port)) { console.error(`[supervise] ${name} ready on :${port}`); return true; }
		await new Promise((r) => setTimeout(r, 250));
	}
	console.error(`[supervise] ${name} not ready within ${READY_TIMEOUT_MS} ms`);
	return false;
}

if (await portOpen(B_PORT) || await portOpen(A_PORT)) {
	console.error(`[supervise] port ${B_PORT} or ${A_PORT} already in use; refusing to start`);
	process.exit(1);
}
start('storage-worker', 'npx', ['wrangler', 'dev', '-c', 'spike-do/wrangler.jsonc', '--port', String(B_PORT), '--inspector-port', '9230', '--persist-to', `${STATE}/do`]);
if (!(await waitForPort('storage-worker', B_PORT))) await shutdown(1);
if (mode === 'dev') start('app', 'npx', ['vite', 'dev', '--port', String(A_PORT), '--strictPort']);
else start('app', 'npx', ['wrangler', 'dev', '.svelte-kit/cloudflare/_worker.js', '--port', String(A_PORT), '--inspector-port', '9231', '--persist-to', `${STATE}/app-preview`]);
if (!(await waitForPort('app', A_PORT))) await shutdown(1);

if (runCmd) {
	const t = spawn(runCmd, { shell: true, stdio: 'inherit', env: { ...process.env, SPIKE_BASE_URL: `http://localhost:${A_PORT}` } });
	t.on('exit', (code) => shutdown(code ?? 1));
} else {
	console.error(`[supervise] both processes running; Ctrl-C to stop`);
}
```

## Integration-test harness (isolated directory `/tmp/spike-vp2`, outside the repository)

### `wrangler.jsonc (storage Worker, same as above minus `preview_urls`)`

```jsonc
{
	"name": "spike-research-store",
	"main": "src/worker.ts",
	"compatibility_date": "2026-09-03",
	"workers_dev": false,
	"durable_objects": { "bindings": [{ "name": "SPIKE_STORE", "class_name": "SpikeStore" }] },
	"migrations": [{ "tag": "v1", "new_sqlite_classes": ["SpikeStore"] }]
}
```

### `../../../../../tmp/spike-vp2/vitest.config.ts`

```ts
import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';
export default defineConfig({
	plugins: [cloudflareTest({ wrangler: { configPath: './wrangler.jsonc' } })],
	test: { include: ['test/**/*.test.ts'] }
});
```

### `../../../../../tmp/spike-vp2/test/store.test.ts`

```ts
import { env } from 'cloudflare:workers';
import { runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import type { SpikeStore } from '../src/worker';

const stubFor = (name: string) =>
	(env as unknown as { SPIKE_STORE: DurableObjectNamespace<SpikeStore> }).SPIKE_STORE.get(
		(env as unknown as { SPIKE_STORE: DurableObjectNamespace<SpikeStore> }).SPIKE_STORE.idFromName(name)
	);
let n = 0;
const fresh = () => `vpw-${Date.now()}-${n++}`;

describe('real workerd + SQLite DO storage via vitest-pool-workers', () => {
	it('conflicting concurrent edits: one winner, one conflict, revision +1', async () => {
		for (let i = 0; i < 20; i++) {
			const s = stubFor(fresh());
			const a = await s.append({ content: 'base' });
			if (!a.ok) throw new Error('append failed');
			const [r1, r2] = await Promise.all([
				s.edit({ id: a.value.id, expectedRevision: a.value.revision, content: 'A', delayMs: 5 }),
				s.edit({ id: a.value.id, expectedRevision: a.value.revision, content: 'B', delayMs: 5 })
			]);
			expect([r1.ok, r2.ok].filter(Boolean)).toHaveLength(1);
			const snap = await s.read();
			expect(snap.revision).toBe(a.value.revision + 1);
			expect(snap.records[0].content).toBe(r1.ok ? 'A' : 'B');
		}
	});

	it('rollback after writes leaves revision, records and summary unchanged', async () => {
		const s = stubFor(fresh());
		await s.append({ content: 'keep' });
		const before = await s.read();
		// call in-isolate so the intentional throw is not reported by the pool as an uncaught RPC error
		await runInDurableObject(s, async (instance: SpikeStore) => {
			await expect(instance.append({ content: 'doomed', fault: 'throw-after-writes' })).rejects.toThrow('injected platform-style failure');
		});
		expect(await s.read()).toEqual(before);
		expect(await s.append({ content: 'doomed', fault: 'reject-after-writes' })).toEqual({ ok: false, code: 'INJECTED_DOMAIN_FAILURE' });
		expect(await s.read()).toEqual(before);
	});

	it('atomic capacity under concurrency', async () => {
		const s = stubFor(fresh());
		const rs = await Promise.all(Array.from({ length: 14 }, (_, k) => s.append({ content: `c${k}`, capacity: 5, delayMs: k % 3 })));
		expect(rs.filter((r) => r.ok)).toHaveLength(5);
		expect((await s.read()).records).toHaveLength(5);
	});

	it('unique retry key and user isolation', async () => {
		const a = stubFor(fresh());
		const rs = await Promise.all(Array.from({ length: 5 }, () => a.append({ content: 'same', key: 'K', delayMs: 2 })));
		expect(rs.filter((r) => r.ok && !r.value.replay)).toHaveLength(1);
		expect(await a.append({ content: 'other', key: 'K' })).toEqual({ ok: false, code: 'RETRY_KEY_REUSED' });
		const b = stubFor(fresh());
		expect((await b.read()).records).toHaveLength(0);
	});
});
```

### `../../../../../tmp/spike-vp2/wrangler.cross.jsonc`

```jsonc
{ "name": "caller", "compatibility_date": "2026-09-03" }
```

### `../../../../../tmp/spike-vp2/vitest.cross.config.ts`

```ts
import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';
export default defineConfig({
	plugins: [
		cloudflareTest({
			wrangler: { configPath: './wrangler.cross.jsonc' },
			miniflare: {
				durableObjects: { SPIKE_STORE: { className: 'SpikeStore', scriptName: 'spike-research-store', useSQLite: true } },
				workers: [
					{
						name: 'spike-research-store',
						modules: true,
						scriptPath: 'dist/store.mjs',
						compatibilityDate: '2026-09-03',
						durableObjects: { SPIKE_STORE: { className: 'SpikeStore', useSQLite: true } }
					}
				]
			}
		})
	],
	test: { include: ['test-cross/**/*.test.ts'] }
});
```

### `../../../../../tmp/spike-vp2/test-cross/cross.test.ts`

```ts
import { env } from 'cloudflare:workers';
import { expect, it } from 'vitest';
import type { SpikeStore } from '../src/worker';
const ns = (env as unknown as { SPIKE_STORE: DurableObjectNamespace<SpikeStore> }).SPIKE_STORE;
it('cross-script RPC to a DO living in another Worker, real SQLite', async () => {
	const s = ns.get(ns.idFromName(`cross-${Date.now()}`));
	const a = await s.append({ content: 'x' });
	expect(a.ok).toBe(true);
	const [r1, r2] = await Promise.all([
		s.edit({ id: (a as { value: { id: string } }).value.id, expectedRevision: 1, content: 'A', delayMs: 5 }),
		s.edit({ id: (a as { value: { id: string } }).value.id, expectedRevision: 1, content: 'B', delayMs: 5 })
	]);
	expect([r1.ok, r2.ok].filter(Boolean)).toHaveLength(1);
	expect((await s.read()).revision).toBe(2);
});
```

## Temporary application-side configuration diffs

```diff
--- wrangler.jsonc
+++ wrangler.jsonc
@@
+	"durable_objects": {
+		"bindings": [
+			{ "name": "SPIKE_STORE", "class_name": "SpikeStore", "script_name": "spike-research-store" }
+		]
+	},

--- vite.config.ts
+++ vite.config.ts
-			adapter: adapter()
+			adapter: adapter({ platformProxy: { persist: { path: '/tmp/spike-state/app' } } })
```
