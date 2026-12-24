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

## TASK-048b addendum — additional fixtures (isolated temp copy `/tmp/spike48b/repo`)

Added by TASK-048b; the TASK-048a sections above are unchanged. Extract the 048a files with a small script that reads the `### \`path\`` headings, then add these. Paths are relative to the temporary repository copy (made with `tar --exclude=node_modules --exclude=.svelte-kit --exclude=.wrangler --exclude=.git`; then `npm ci && npm i -D --save-exact @cloudflare/vitest-plugin@1.10.2`). None of this exists in the real repository.

### `spike-48b/store/wrangler.jsonc`

```jsonc
{
	"name": "watchlist-spike-research-store",
	"main": "src/worker.ts",
	"compatibility_date": "2026-09-03",
	"workers_dev": false,
	"preview_urls": false,
	"durable_objects": {
		"bindings": [
			{ "name": "SPIKE_STORE", "class_name": "SpikeStore" },
			{ "name": "MEASURE_STORE", "class_name": "MeasureStore" }
		]
	},
	"migrations": [{ "tag": "v1", "new_sqlite_classes": ["SpikeStore", "MeasureStore"] }]
}
```

### `spike-48b/store/src/measure.ts`

```ts
/** TASK-048b measurement fixture. Synthetic. NOT the Research schema. */
import { DurableObject } from 'cloudflare:workers';

export interface Metrics { rowsRead: number; rowsWritten: number }
const add = (m: Metrics, c: SqlStorageCursor<Record<string, SqlStorageValue>>) => {
	c.toArray();
	m.rowsRead += c.rowsRead;
	m.rowsWritten += c.rowsWritten;
};

export class MeasureStore extends DurableObject<Env> {
	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);
		ctx.blockConcurrencyWhile(async () => {
			ctx.storage.sql.exec(`
				CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
				INSERT OR IGNORE INTO meta (key, value) VALUES ('revision','0');
				CREATE TABLE IF NOT EXISTS review (
					id TEXT PRIMARY KEY,
					symbol TEXT NOT NULL,
					seq INTEGER NOT NULL,
					body TEXT NOT NULL,
					revision INTEGER NOT NULL
				);
				CREATE UNIQUE INDEX IF NOT EXISTS review_symbol_seq ON review (symbol, seq);
				CREATE TABLE IF NOT EXISTS symbol_summary (
					symbol TEXT PRIMARY KEY,
					review_count INTEGER NOT NULL,
					latest_id TEXT NOT NULL
				);
				CREATE TABLE IF NOT EXISTS user_counter (id INTEGER PRIMARY KEY CHECK (id=1), symbols INTEGER NOT NULL);
				INSERT OR IGNORE INTO user_counter (id, symbols) VALUES (1,0);
			`);
		});
	}

	/** Bulk seed (one transaction); returns metrics for the seeding itself and size. */
	seed(symbols: number, reviewsPerSymbol: number, bodyBytes: number): Record<string, number> {
		const sql = this.ctx.storage.sql;
		const m: Metrics = { rowsRead: 0, rowsWritten: 0 };
		const body = 'é'.repeat(Math.floor(bodyBytes / 2)); // 2-byte UTF-8 chars: worst-ish text encoding
		this.ctx.storage.transactionSync(() => {
			for (let s = 0; s < symbols; s++) {
				const symbol = `SYM${String(s).padStart(4, '0')}`;
				let last = '';
				for (let q = 1; q <= reviewsPerSymbol; q++) {
					last = `${symbol}-${q}`;
					add(m, sql.exec('INSERT INTO review (id,symbol,seq,body,revision) VALUES (?,?,?,?,?)', last, symbol, q, body, 1));
				}
				add(m, sql.exec('INSERT INTO symbol_summary (symbol,review_count,latest_id) VALUES (?,?,?)', symbol, reviewsPerSymbol, last));
			}
			add(m, sql.exec('UPDATE user_counter SET symbols = ? WHERE id=1', symbols));
		});
		return { ...m, databaseSize: sql.databaseSize };
	}

	/** Append variant A: COUNT(*) over the symbol's reviews (indexed range) to derive seq & summary. */
	appendCount(symbol: string, bodyBytes: number): Metrics & { databaseSize: number } {
		return this.append(symbol, bodyBytes, 'count');
	}
	/** Append variant B: transactionally maintained counter in symbol_summary. */
	appendCounter(symbol: string, bodyBytes: number): Metrics & { databaseSize: number } {
		return this.append(symbol, bodyBytes, 'counter');
	}
	private append(symbol: string, bodyBytes: number, mode: 'count' | 'counter') {
		const sql = this.ctx.storage.sql;
		const m: Metrics = { rowsRead: 0, rowsWritten: 0 };
		this.ctx.storage.transactionSync(() => {
			const rev = sql.exec(`SELECT value FROM meta WHERE key='revision'`);
			const next = Number(rev.one().value) + 1;
			add(m, rev);
			add(m, sql.exec(`UPDATE meta SET value=? WHERE key='revision'`, String(next)));
			let count: number;
			if (mode === 'count') {
				const c = sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM review WHERE symbol = ?', symbol);
				count = c.one().n;
				m.rowsRead += c.rowsRead;
			} else {
				const c = sql.exec<{ review_count: number }>('SELECT review_count FROM symbol_summary WHERE symbol = ?', symbol);
				const r = c.toArray()[0];
				m.rowsRead += c.rowsRead;
				count = r ? r.review_count : 0;
			}
			const id = `${symbol}-${count + 1}-${next}`;
			add(m, sql.exec('INSERT INTO review (id,symbol,seq,body,revision) VALUES (?,?,?,?,?)', id, symbol, count + 1, 'é'.repeat(bodyBytes / 2), next));
			add(m, sql.exec(
				`INSERT INTO symbol_summary (symbol,review_count,latest_id) VALUES (?,?,?)
				 ON CONFLICT(symbol) DO UPDATE SET review_count = review_count + 1, latest_id = excluded.latest_id`,
				symbol, count + 1, id));
		});
		return { ...m, databaseSize: sql.databaseSize };
	}
	editLatest(symbol: string): Metrics {
		const sql = this.ctx.storage.sql;
		const m: Metrics = { rowsRead: 0, rowsWritten: 0 };
		this.ctx.storage.transactionSync(() => {
			const l = sql.exec<{ latest_id: string }>('SELECT latest_id FROM symbol_summary WHERE symbol=?', symbol);
			const id = l.one().latest_id;
			add(m, l);
			add(m, sql.exec('UPDATE review SET body = ?, revision = revision + 1 WHERE id = ?', 'e'.repeat(200), id));
		});
		return m;
	}
	summaryRead(limit: number): Metrics & { returned: number } {
		const c = this.ctx.storage.sql.exec('SELECT symbol, review_count, latest_id FROM symbol_summary ORDER BY symbol LIMIT ?', limit);
		const rows = c.toArray();
		return { rowsRead: c.rowsRead, rowsWritten: c.rowsWritten, returned: rows.length };
	}
	historyPage(symbol: string, beforeSeq: number, limit: number): Metrics & { returned: number } {
		const c = this.ctx.storage.sql.exec('SELECT id, seq, body FROM review WHERE symbol = ? AND seq < ? ORDER BY seq DESC LIMIT ?', symbol, beforeSeq, limit);
		const rows = c.toArray();
		return { rowsRead: c.rowsRead, rowsWritten: c.rowsWritten, returned: rows.length };
	}
	countAll(): Metrics & { n: number } {
		const c = this.ctx.storage.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM review');
		const n = c.one().n;
		return { rowsRead: c.rowsRead, rowsWritten: c.rowsWritten, n };
	}
	countSymbolsViaSummary(): Metrics & { n: number } {
		const c = this.ctx.storage.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM symbol_summary');
		const n = c.one().n;
		return { rowsRead: c.rowsRead, rowsWritten: c.rowsWritten, n };
	}
	/** Size semantics probe: databaseSize vs actual page_count*page_size, and effect of uncommitted growth. */
	sizeProbe(): Record<string, number> {
		const sql = this.ctx.storage.sql;
		const out: Record<string, number> = { databaseSize: sql.databaseSize };
		try {
			const pc = sql.exec<{ page_count: number }>('PRAGMA page_count').one().page_count;
			const ps = sql.exec<{ page_size: number }>('PRAGMA page_size').one().page_size;
			out.pageCount = pc; out.pageSize = ps; out.pageCountTimesSize = pc * ps;
		} catch (e) { out.pragmaError = 1; }
		const before = sql.databaseSize;
		let inside = 0;
		try {
			this.ctx.storage.transactionSync(() => {
				for (let i = 0; i < 200; i++) sql.exec('INSERT INTO review (id,symbol,seq,body,revision) VALUES (?,?,?,?,1)', `probe-${i}`, 'PROBE', i, 'x'.repeat(2000));
				inside = sql.databaseSize;
				throw new Error('rollback probe');
			});
		} catch { /* expected */ }
		out.sizeBeforeTxn = before; out.sizeInsideTxnAfter200Inserts = inside; out.sizeAfterRollback = sql.databaseSize;
		return out;
	}
	/** Atomic admission experiment: reject append if databaseSize + estimated bytes exceeds budget. */
	appendWithSizeBudget(symbol: string, bodyBytes: number, budgetBytes: number): { ok: boolean; sizeBefore: number; sizeAfter: number } {
		const sql = this.ctx.storage.sql;
		let result = { ok: true, sizeBefore: 0, sizeAfter: 0 };
		this.ctx.storage.transactionSync(() => {
			result.sizeBefore = sql.databaseSize;
			if (sql.databaseSize + bodyBytes * 2 > budgetBytes) { result.ok = false; return; }
			const id = crypto.randomUUID();
			sql.exec('INSERT INTO review (id,symbol,seq,body,revision) VALUES (?,?,?,?,1)', id, symbol, Date.now() + Math.floor(Math.random()*1e6), 'é'.repeat(bodyBytes / 2));
			result.sizeAfter = sql.databaseSize;
		});
		return result;
	}

	/** Boundary behaviour: a storage-reducing correction (shorter body) is still allowed when full. */
	shrinkOne(): { updated: number; sizeBefore: number; sizeAfter: number } {
		const sql = this.ctx.storage.sql;
		const sizeBefore = sql.databaseSize;
		const row = sql.exec<{ id: string }>("SELECT id FROM review WHERE symbol = 'B' LIMIT 1").toArray()[0];
		let updated = 0;
		if (row) updated = sql.exec("UPDATE review SET body = 'x' WHERE id = ?", row.id).rowsWritten;
		return { updated, sizeBefore, sizeAfter: sql.databaseSize };
	}
}
```

### `vitest.research-store.config.ts`

```ts
import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';
export default defineConfig({
	plugins: [cloudflareTest({ wrangler: { configPath: './spike-48b/store/wrangler.jsonc' } })],
	test: { include: ['tests/integration/**/*.test.ts'], expect: { requireAssertions: true } }
});
```

### `tests/integration/store.test.ts`

```ts
import { env } from 'cloudflare:workers';
import { runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import type { SpikeStore } from '../../spike-48b/store/src/worker';
import type { MeasureStore } from '../../spike-48b/store/src/measure';

const e = env as unknown as {
	SPIKE_STORE: DurableObjectNamespace<SpikeStore>;
	MEASURE_STORE: DurableObjectNamespace<MeasureStore>;
};
const stubFor = (name: string) => e.SPIKE_STORE.get(e.SPIKE_STORE.idFromName(name));
let n = 0;
const fresh = () => `s48b-${Date.now()}-${n++}`;

describe('real SQLite DO (task 048b, synthetic)', () => {
	it('exactly one conflicting edit succeeds; independent appends both survive', async () => {
		for (let i = 0; i < 20; i++) {
			const s = stubFor(fresh());
			const a = await s.append({ content: 'base' });
			if (!a.ok) throw new Error('append failed');
			const [r1, r2, p1, p2] = await Promise.all([
				s.edit({ id: a.value.id, expectedRevision: a.value.revision, content: 'A', delayMs: 5 }),
				s.edit({ id: a.value.id, expectedRevision: a.value.revision, content: 'B', delayMs: 5 }),
				s.append({ content: 'ind1', delayMs: 2 }),
				s.append({ content: 'ind2', delayMs: 3 })
			]);
			expect([r1.ok, r2.ok].filter(Boolean)).toHaveLength(1);
			expect(p1.ok && p2.ok).toBe(true);
			const snap = await s.read();
			expect(snap.records).toHaveLength(3);
			expect(snap.revision).toBe(4);
			expect(snap.consistent).toBe(true);
		}
	});
	it('rollback, retry key and isolation', async () => {
		const s = stubFor(fresh());
		await s.append({ content: 'keep', key: 'K1' });
		const before = await s.read();
		await runInDurableObject(s, async (i: SpikeStore) => {
			await expect(i.append({ content: 'x', fault: 'throw-after-writes' })).rejects.toThrow();
		});
		expect(await s.read()).toEqual(before);
		expect(await s.append({ content: 'other', key: 'K1' })).toEqual({ ok: false, code: 'RETRY_KEY_REUSED' });
		expect((await stubFor(fresh()).read()).records).toHaveLength(0);
	});
	it('size probe: databaseSize semantics', async () => {
		const m = e.MEASURE_STORE.get(e.MEASURE_STORE.idFromName(fresh()));
		await m.seed(5, 10, 1000);
		const probe = await m.sizeProbe();
		console.log('SIZEPROBE', JSON.stringify(probe));
		expect(probe.databaseSize).toBeGreaterThan(0);
	});
	it('measurements', async () => {
		const out: Record<string, unknown> = {};
		for (const [symbols, per] of [[1, 10], [1, 200], [100, 20]] as const) {
			const m = e.MEASURE_STORE.get(e.MEASURE_STORE.idFromName(fresh()));
			const seeded = await m.seed(symbols, per, 4000);
			const key = `${symbols}x${per}`;
			out[key] = {
				seeded,
				appendCount: await m.appendCount('SYM0000', 4000),
				appendCounter: await m.appendCounter('SYM0000', 4000),
				edit: await m.editLatest('SYM0000'),
				summary: await m.summaryRead(100),
				history20: await m.historyPage('SYM0000', 1_000_000, 20),
				countAll: await m.countAll(),
				countSymbols: await m.countSymbolsViaSummary()
			};
		}
		console.log('MEASURE', JSON.stringify(out, null, 1));
		expect(Object.keys(out)).toHaveLength(3);
	});
	it('atomic size-budget admission rejects without partial write', async () => {
		const m = e.MEASURE_STORE.get(e.MEASURE_STORE.idFromName(fresh()));
		const budget = 400_000;
		const results = await Promise.all(Array.from({ length: 40 }, () => m.appendWithSizeBudget('B', 20_000, budget)));
		const ok = results.filter((r) => r.ok).length;
		const probe = await m.sizeProbe();
		console.log('BUDGET', JSON.stringify({ ok, rejected: 40 - ok, finalSize: probe.databaseSize, budget }));
		expect(ok).toBeGreaterThan(0);
		expect(ok).toBeLessThan(40);
	});
});
```

### `spike-48b/scripts/deploy-ordered.mjs`

```js
// Proposed `npm run deploy` shape: deploy storage Worker first; run app deploy ONLY if it succeeded.
import { spawnSync } from 'node:child_process';
const store = process.env.STORE_DEPLOY_CMD ?? 'wrangler deploy -c src/research-store/wrangler.jsonc';
const app = process.env.APP_DEPLOY_CMD ?? 'npm run build && wrangler deploy';
const run = (label, cmd) => {
	console.log(`[deploy] ${label}: ${cmd}`);
	const r = spawnSync(cmd, { shell: true, stdio: 'inherit' });
	return r.status ?? 1;
};
const s = run('store', store);
if (s !== 0) { console.error(`[deploy] store deployment failed (exit ${s}); app deployment NOT started`); process.exit(s); }
process.exit(run('app', app));
```

Note: `spike-48b/store/src/worker.ts` is the 048a `spike-do/src/worker.ts` plus one appended line: `export { MeasureStore } from './measure';`.

### Cross-script variant (TASK-048b)

Bundle the storage Worker first: `npx esbuild spike-48b/store/src/worker.ts --bundle --format=esm --platform=neutral --conditions=workerd --external:cloudflare:workers --outfile=dist/store.mjs` (esbuild is a transitive dependency; not a direct one).

#### `wrangler.cross.jsonc`

```jsonc
{ "name": "caller", "compatibility_date": "2026-09-03" }
```

#### `vitest.research-store.cross.config.ts`

```ts
import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';
export default defineConfig({
	plugins: [
		cloudflareTest({
			wrangler: { configPath: './wrangler.cross.jsonc' },
			miniflare: {
				durableObjects: { SPIKE_STORE: { className: 'SpikeStore', scriptName: 'watchlist-spike-research-store', useSQLite: true } },
				workers: [
					{
						name: 'watchlist-spike-research-store',
						modules: true,
						scriptPath: 'dist/store.mjs',
						compatibilityDate: '2026-09-03',
						durableObjects: { SPIKE_STORE: { className: 'SpikeStore', useSQLite: true } }
					}
				]
			}
		})
	],
	test: { include: ['tests/integration-cross/**/*.test.ts'], expect: { requireAssertions: true } }
});
```

#### `tests/integration-cross/cross.test.ts`

```ts
import { env } from 'cloudflare:workers';
import { expect, it } from 'vitest';
import type { SpikeStore } from '../../spike-48b/store/src/worker';
const ns = (env as unknown as { SPIKE_STORE: DurableObjectNamespace<SpikeStore> }).SPIKE_STORE;
it('cross-script RPC to a SQLite DO in another Worker: conflict + independent appends', async () => {
	const s = ns.get(ns.idFromName(`cross-${Date.now()}`));
	const a = await s.append({ content: 'x' });
	if (!a.ok) throw new Error('append failed');
	const [r1, r2, p1, p2] = await Promise.all([
		s.edit({ id: a.value.id, expectedRevision: 1, content: 'A', delayMs: 5 }),
		s.edit({ id: a.value.id, expectedRevision: 1, content: 'B', delayMs: 5 }),
		s.append({ content: 'i1', delayMs: 2 }),
		s.append({ content: 'i2', delayMs: 3 })
	]);
	expect([r1.ok, r2.ok].filter(Boolean)).toHaveLength(1);
	expect(p1.ok && p2.ok).toBe(true);
	const snap = await s.read();
	expect(snap.records).toHaveLength(3);
	expect(snap.revision).toBe(4);
});
```

## TASK-048b continuation addendum — remote fixtures (2026-12-11)

Used for the authorized remote phase. `measure.ts` above was updated in place with `shrinkOne()`. Extraction reproducibility was verified by rebuilding the temporary copy from this document after the system purged `/tmp`. The secret `SPIKE_TOKEN` is **not** in any file; it was generated locally and set with `wrangler secret put` from stdin.

### `spike-48b/store/wrangler.jsonc`

```jsonc
{
	"name": "watchlist-spike-research-store",
	"main": "src/worker.ts",
	"compatibility_date": "2026-09-03",
	"workers_dev": false,
	"preview_urls": false,
	"durable_objects": {
		"bindings": [
			{ "name": "SPIKE_STORE", "class_name": "SpikeStore" },
			{ "name": "MEASURE_STORE", "class_name": "MeasureStore" }
		]
	},
	"migrations": [{ "tag": "v1", "new_sqlite_classes": ["SpikeStore", "MeasureStore"] }]
}
```

### `spike-48b/app/wrangler.jsonc`

```jsonc
{
	"name": "watchlist-spike-app",
	"main": "src/index.ts",
	"compatibility_date": "2026-09-03",
	"workers_dev": true,
	"preview_urls": false,
	"durable_objects": {
		"bindings": [
			{ "name": "SPIKE_STORE", "class_name": "SpikeStore", "script_name": "watchlist-spike-research-store" },
			{ "name": "MEASURE_STORE", "class_name": "MeasureStore", "script_name": "watchlist-spike-research-store" }
		]
	}
}
```

### `spike-48b/app/src/index.ts`

```ts
/**
 * TASK-048b temporary app Worker. Synthetic data only.
 * - Every response is 404 unless a valid bearer token (Worker Secret SPIKE_TOKEN) is presented.
 * - Fails closed when the secret is missing.
 * - Fixed, bounded scenarios only: no arbitrary SQL, no arbitrary RPC dispatch.
 */
import type { SpikeStore } from '../../store/src/worker';

const NOT_FOUND = () => new Response('Not found', { status: 404 });
const SCENARIOS = ['info', 'jurisdiction', 'correctness', 'persist-write', 'persist-read', 'unexpected', 'measure', 'budget', 'pitr-probe', 'pitr-baseline', 'pitr-bookmark', 'pitr-mutate', 'pitr-arm', 'pitr-restart', 'pitr-verify'] as const;
type Scenario = (typeof SCENARIOS)[number];
const RUN_RE = /^[a-z0-9-]{1,24}$/;

function timingSafeEqual(a: string, b: string): boolean {
	const ea = new TextEncoder().encode(a);
	const eb = new TextEncoder().encode(b);
	if (ea.length !== eb.length) return false;
	return (crypto.subtle as SubtleCrypto & { timingSafeEqual(a: BufferSource, b: BufferSource): boolean }).timingSafeEqual(ea, eb);
}

type Loose = { readonly ok: boolean; readonly code?: string };
/** Generic mapping: never expose exception text. */
async function guarded(fn: () => PromiseLike<Loose>): Promise<Loose> {
	try {
		return await fn();
	} catch {
		return { ok: false, code: 'PERSISTENCE_ERROR' };
	}
}

export default {
	async fetch(request: Request, env: Env): Promise<Response> {
		const token = (env as unknown as { SPIKE_TOKEN?: string }).SPIKE_TOKEN;
		if (!token || token.length < 32) return NOT_FOUND(); // fail closed
		const header = request.headers.get('authorization') ?? '';
		const presented = header.startsWith('Bearer ') ? header.slice(7) : '';
		if (!timingSafeEqual(presented, token)) return NOT_FOUND();
		const url = new URL(request.url);
		if (request.method !== 'POST' || url.pathname !== '/run') return NOT_FOUND();
		const text = await request.text();
		if (text.length > 512) return new Response('Bad request', { status: 400 });
		let body: { scenario?: unknown; run?: unknown; bookmark?: unknown };
		try {
			body = JSON.parse(text);
		} catch {
			return new Response('Bad request', { status: 400 });
		}
		if (typeof body.scenario !== 'string' || !(SCENARIOS as readonly string[]).includes(body.scenario)) return new Response('Bad request', { status: 400 });
		if (typeof body.run !== 'string' || !RUN_RE.test(body.run)) return new Response('Bad request', { status: 400 });
		let result: unknown;
		try {
			const bookmark = typeof body.bookmark === 'string' && /^[\x21-\x7e]{1,128}$/.test(body.bookmark) ? body.bookmark : undefined;
			result = await run(body.scenario as Scenario, body.run as string, env, bookmark);
		} catch {
			result = { ok: false, code: 'PERSISTENCE_ERROR' };
		}
		return Response.json(result);
	}
} satisfies ExportedHandler<Env>;

const stub = (ns: DurableObjectNamespace<SpikeStore>, name: string) => ns.get(ns.idFromName(name));

async function run(scenario: Scenario, runId: string, env: Env, bookmark?: string): Promise<unknown> {
	const ns = env.SPIKE_STORE;
	switch (scenario) {
		case 'info':
			return { info: await stub(ns, `info-${runId}`).runtimeInfo() };
		case 'jurisdiction':
			return jurisdiction(ns, runId);
		case 'correctness':
			return correctness(ns, runId);
		case 'persist-write': {
			const s = stub(ns, `persist-${runId}`);
			const r = await s.append({ content: 'persisted', key: 'P1' });
			return { r };
		}
		case 'persist-read': {
			const s = stub(ns, `persist-${runId}`);
			const snap = await s.read();
			const replay = await s.append({ content: 'persisted', key: 'P1' });
			return { revision: snap.revision, records: snap.records.length, replay };
		}
		case 'unexpected': {
			const s = stub(ns, `unexpected-${runId}`);
			await s.append({ content: 'keep' });
			const before = await s.read();
			const mapped = await guarded(() => s.append({ content: 'doomed', fault: 'throw-after-writes' }));
			const after = await s.read();
			const leaked = JSON.stringify(mapped).includes('injected');
			return { mapped, stateUnchanged: JSON.stringify(before) === JSON.stringify(after), leaked };
		}
		case 'pitr-probe':
			return { probe: await stub(ns, `pitr-${runId}`).pitrProbe() };
		case 'pitr-baseline':
		case 'pitr-bookmark':
		case 'pitr-mutate':
		case 'pitr-arm':
		case 'pitr-restart':
		case 'pitr-verify':
			return pitr(env, scenario, runId, bookmark);
		case 'measure':
			return measure(env, runId);
		case 'budget':
			return budget(env, runId);
	}
}

async function jurisdiction(ns: DurableObjectNamespace<SpikeStore>, runId: string) {
	const name = `jur-${runId}`;
	const out: Record<string, unknown> = {};
	const d1 = ns.idFromName(name).toString();
	const d2 = ns.idFromName(name).toString();
	out.defaultStable = d1 === d2;
	try {
		const eu = ns.jurisdiction('eu');
		const e1 = eu.idFromName(name);
		const e2 = eu.idFromName(name);
		out.euStable = e1.toString() === e2.toString();
		out.euDiffersFromDefault = e1.toString() !== d1;
		const s = eu.get(e1);
		const a = await s.append({ content: 'eu-synthetic' });
		const snap = await s.read();
		const info = await s.runtimeInfo();
		out.euAppendOk = a.ok;
		out.euRecords = snap.records.length;
		out.euObjectJurisdictionReportedByRuntime = info.jurisdiction;
		const again = eu.get(eu.idFromName(name));
		out.euReadAfterReacquire = (await again.read()).records.length;
		// default namespace object of the same name is a different, empty object
		out.defaultSameNameRecords = (await stub(ns, name).read()).records.length;
	} catch (error) {
		out.euError = { name: (error as Error).name, message: String((error as Error).message).slice(0, 300) };
	}
	return out;
}

async function correctness(ns: DurableObjectNamespace<SpikeStore>, runId: string) {
	const reps = 10;
	const tally = { conflictOneWinner: 0, independentAppendsKept: 0, readAfterWrite: 0, rollback: 0, retryKey: 0, capacity: 0, isolation: 0, failures: [] as string[] };
	for (let i = 0; i < reps; i++) {
		const name = `corr-${runId}-${i}`;
		const s = stub(ns, name);
		const a = await s.append({ content: 'base' });
		if (!a.ok) { tally.failures.push('base append'); continue; }
		const [r1, r2, p1, p2] = await Promise.all([
			s.edit({ id: a.value.id, expectedRevision: a.value.revision, content: 'A', delayMs: 5 }),
			s.edit({ id: a.value.id, expectedRevision: a.value.revision, content: 'B', delayMs: 5 }),
			s.append({ content: 'ind1', delayMs: 2 }),
			s.append({ content: 'ind2', delayMs: 3 })
		]);
		const snap = await s.read();
		if ([r1.ok, r2.ok].filter(Boolean).length === 1) tally.conflictOneWinner++; else tally.failures.push(`conflict ${i}`);
		if (p1.ok && p2.ok && snap.records.length === 3 && snap.revision === 4 && snap.consistent) tally.independentAppendsKept++; else tally.failures.push(`independent ${i}`);
		// read-after-write
		const w = await s.append({ content: `raw-${i}` });
		const snap2 = await s.read();
		if (w.ok && snap2.records.some((r) => r.id === w.value.id)) tally.readAfterWrite++; else tally.failures.push(`raw ${i}`);
		// rollback (sentinel, expected rejection after writes) and unexpected throw
		const before = await s.read();
		const rej = await s.append({ content: 'x', fault: 'reject-after-writes' });
		const thrown = await guarded(() => s.append({ content: 'y', fault: 'throw-after-writes' }));
		const afterRb = await s.read();
		if (!rej.ok && rej.code === 'INJECTED_DOMAIN_FAILURE' && thrown.code === 'PERSISTENCE_ERROR' && JSON.stringify(before) === JSON.stringify(afterRb)) tally.rollback++; else tally.failures.push(`rollback ${i}`);
		// retry key
		const k = stub(ns, `corr-key-${runId}-${i}`);
		const ks = await Promise.all(Array.from({ length: 4 }, () => k.append({ content: 'same', key: 'K', delayMs: 2 })));
		const reuse = await k.append({ content: 'different', key: 'K' });
		if (ks.filter((r) => r.ok && !r.value.replay).length === 1 && ks.every((r) => r.ok) && !reuse.ok && reuse.code === 'RETRY_KEY_REUSED' && (await k.read()).records.length === 1) tally.retryKey++; else tally.failures.push(`key ${i}`);
		// capacity
		const c = stub(ns, `corr-cap-${runId}-${i}`);
		const cs = await Promise.all(Array.from({ length: 8 }, (_, n) => c.append({ content: `c${n}`, capacity: 3, delayMs: n % 3 })));
		if (cs.filter((r) => r.ok).length === 3 && (await c.read()).records.length === 3) tally.capacity++; else tally.failures.push(`cap ${i}`);
		// isolation
		const other = stub(ns, `corr-other-${runId}-${i}`);
		const oSnap = await other.read();
		const cross = await other.edit({ id: a.value.id, expectedRevision: 1, content: 'steal' });
		if (oSnap.records.length === 0 && !cross.ok && cross.code === 'NOT_FOUND' && s.id.toString() !== other.id.toString()) tally.isolation++; else tally.failures.push(`iso ${i}`);
	}
	return { reps, ...tally };
}

async function measure(env: Env, runId: string) {
	const out: Record<string, unknown> = {};
	for (const [symbols, per] of [[1, 10], [1, 200], [100, 20]] as const) {
		const ns = env.MEASURE_STORE;
		const m = ns.get(ns.idFromName(`measure-${runId}-${symbols}x${per}`));
		out[`${symbols}x${per}`] = {
			seeded: await m.seed(symbols, per, 4000),
			appendCount: await m.appendCount('SYM0000', 4000),
			appendCounter: await m.appendCounter('SYM0000', 4000),
			edit: await m.editLatest('SYM0000'),
			summary: await m.summaryRead(100),
			history20: await m.historyPage('SYM0000', 1_000_000, 20),
			countAll: await m.countAll(),
			countSymbols: await m.countSymbolsViaSummary()
		};
	}
	return out;
}

async function budget(env: Env, runId: string) {
	const ns = env.MEASURE_STORE;
	const m = ns.get(ns.idFromName(`budget-${runId}`));
	const budgetBytes = 400_000;
	const results = await Promise.all(Array.from({ length: 40 }, () => m.appendWithSizeBudget('B', 20_000, budgetBytes)));
	const ok = results.filter((r) => r.ok).length;
	const probe = await m.sizeProbe();
	// a storage-neutral/reducing correction (UPDATE to shorter body) must remain possible at the boundary
	const reduce = await m.shrinkOne();
	return { ok, rejected: 40 - ok, budgetBytes, finalSize: probe.databaseSize, probe, reduce };
}

/**
 * TASK-048b approved PITR experiment. Fixed object names derived from the run id (only `exp-1` is approved):
 * target `pitr-<run>`, isolation object `pitr-iso-<run>`. No production object can be addressed.
 */
async function pitr(env: Env, scenario: Scenario, runId: string, bookmark?: string) {
	if (runId !== 'exp-1') return { ok: false, code: 'NOT_APPROVED' };
	const ns = env.SPIKE_STORE;
	const target = stub(ns, `pitr-${runId}`);
	const iso = stub(ns, `pitr-iso-${runId}`);
	const view = async (s: typeof target) => {
		const snap = await s.read();
		return { revision: snap.revision, count: snap.summary.count, consistent: snap.consistent, records: snap.records.map((r) => ({ rev: r.revision, content: r.content, key: r.createKey })) };
	};
	switch (scenario) {
		case 'pitr-baseline': {
			const r = [await target.append({ content: 'r1', key: 'K1' }), await target.append({ content: 'r2', key: 'K2' }), await target.append({ content: 'r3', key: 'K3' })];
			const i = [await iso.append({ content: 'iso1', key: 'I1' }), await iso.append({ content: 'iso2', key: 'I2' })];
			return { appended: r.every((x) => x.ok) && i.every((x) => x.ok), target: await view(target), iso: await view(iso) };
		}
		case 'pitr-bookmark':
			return await target.bookmarks();
		case 'pitr-mutate': {
			const first = (await target.read()).records[0];
			const e = await target.edit({ id: first.id, expectedRevision: first.revision, content: 'r1-EDITED' });
			const a4 = await target.append({ content: 'r4', key: 'K4' });
			const a5 = await target.append({ content: 'r5', key: 'K5' });
			const isoAppend = await iso.append({ content: 'iso3-after-bookmark', key: 'I3' });
			return { editOk: e.ok, appendsOk: a4.ok && a5.ok, isoAppendOk: isoAppend.ok, target: await view(target), iso: await view(iso) };
		}
		case 'pitr-arm':
			if (!bookmark) return { ok: false, code: 'BOOKMARK_REQUIRED' };
			return { undoBookmark: await target.armRestore(bookmark) };
		case 'pitr-restart':
			try {
				await target.restart();
				await target.read(); // not reached if restart aborts the object
				return { restartRpc: 'returned' };
			} catch {
				return { restartRpc: 'failed-as-expected' };
			}
		case 'pitr-verify': {
			const restored = await view(target);
			const replayK3 = await target.append({ content: 'r3', key: 'K3' });
			const newK4 = await target.append({ content: 'r4-again', key: 'K4' });
			const post = await target.append({ content: 'post-restore' });
			return {
				restored,
				replayK3: replayK3.ok ? { replay: replayK3.value.replay } : replayK3,
				k4AfterRestore: newK4.ok ? { replay: newK4.value.replay, revision: newK4.value.revision } : newK4,
				postWrite: post.ok ? { revision: post.value.revision } : post,
				afterWrites: await view(target),
				iso: await view(iso)
			};
		}
		default:
			return { ok: false, code: 'NOT_APPROVED' };
	}
}
```

### `spike-48b/tsconfig.json`

```json
{
	"compilerOptions": { "target": "ES2024", "lib": ["ES2024"], "module": "ES2022", "moduleResolution": "bundler", "strict": true, "noEmit": true, "skipLibCheck": true, "types": [] },
	"include": ["app/src/**/*.ts", "store/src/**/*.ts", "worker-configuration.d.ts"]
}
```

### `spike-48b/store/src/worker.ts` — additions made after the extracted 048a content

Appended at the end of the extracted file (after `export { MeasureStore } from './measure';`): a comment line `// redeploy marker: TASK-048b compatible redeployment (no schema/class change)`. Inside `SpikeStore`, immediately before `runtimeInfo()`, these methods were added (read-only probe first, then the PITR experiment methods that were **deployed and executed** on 2026-12-11 with PO approval, on the synthetic object `pitr-exp-1` only):

```ts
	/** READ-ONLY PITR capability probe (TASK-048b). Captures bookmarks only; never restores. */
	async pitrProbe(): Promise<Record<string, string | number | boolean>> {
		const out: Record<string, string | number | boolean> = {};
		try {
			const b = await this.ctx.storage.getCurrentBookmark();
			out.currentBookmarkType = typeof b;
			out.currentBookmarkLength = String(b).length;
			const t = await this.ctx.storage.getBookmarkForTime(Date.now() - 1000);
			out.timeBookmarkType = typeof t;
			out.timeBookmarkLength = String(t).length;
			out.available = true;
		} catch (error) {
			out.available = false;
			out.errorName = (error as Error).name;
			out.errorMessage = String((error as Error).message).slice(0, 200);
		}
		return out;
	}

	/** TASK-048b PITR experiment (approved, synthetic object only). */
	async bookmarks(): Promise<{ current: string; forTime: string | null; forTimeError: string | null }> {
		const current = await this.ctx.storage.getCurrentBookmark();
		let forTime: string | null = null;
		let forTimeError: string | null = null;
		try {
			forTime = await this.ctx.storage.getBookmarkForTime(Date.now() - 3000);
		} catch (error) {
			forTimeError = String((error as Error).message).slice(0, 120);
		}
		return { current, forTime, forTimeError };
	}
	/** Arms a restore at the next restart and returns the undo bookmark. */
	async armRestore(bookmark: string): Promise<string> {
		return await this.ctx.storage.onNextSessionRestoreBookmark(bookmark);
	}
	/** Restarts the object (recovery completes on the next session). The in-flight call is expected to fail. */
	restart(): void {
		this.ctx.abort();
	}
```

The app Worker's PITR scenarios (`pitr-baseline`, `pitr-bookmark`, `pitr-mutate`, `pitr-arm`, `pitr-restart`, `pitr-verify`) are in `spike-48b/app/src/index.ts` above; they refuse every run id except `exp-1`. They were temporary and are **not** a production recovery API.

### Remote command sequence used (account-specific values redacted)

```bash
npx wrangler deploy -c spike-48b/store/wrangler.jsonc      # storage first (migration v1: new_sqlite_classes SpikeStore, MeasureStore)
npx wrangler deploy -c spike-48b/app/wrangler.jsonc        # then app (workers.dev, preview_urls:false)
npx wrangler secret put SPIKE_TOKEN -c spike-48b/app/wrangler.jsonc < <0600 file holding a random 64-hex token>
# client: curl -X POST https://watchlist-spike-app.<account-subdomain>.workers.dev/run -H "Authorization: Bearer $(cat <file>)" -d '{"scenario":"correctness","run":"c1"}'
```
