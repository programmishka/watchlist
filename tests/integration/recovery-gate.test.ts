import { withEnv } from 'cloudflare:workers';
import { evictDurableObject, runInDurableObject } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { ApiErrorResponse } from '../../src/lib/server/api/ApiError';
import { applyRecoveryEpoch, MARKER_KEYS } from '../../src/research-store/recovery';
import storageWorker from '../../src/research-store/worker';
import { GET as watchlistGet } from '../../src/routes/api/watchlists/[watchlistId]/+server';
import { GET as summariesGet } from '../../src/routes/api/watchlists/[watchlistId]/research-summaries/+server';
import {
	appendCommand,
	appendOk,
	dumpTables,
	editCommand,
	eventDriven,
	freshUser,
	instant,
	integrityProblems,
	namespaces,
	ok,
	rejection
} from './support';
import { recoveryHarnesses, type RecoveryHarness } from './worker';

/**
 * The recovery gate (TASK-073, ADR-017) on real `workerd` and SQLite, through
 * real RPC and real object restarts (`evictDurableObject`).
 *
 * SIMULATED, not Cloudflare PITR: `workerd` implements neither point-in-time
 * recovery nor jurisdictions. `RecoverableResearchStore` records arming and
 * restarts instead of performing them, and `simulateRestore` replaces every
 * table, `meta` included, with a snapshot taken at the restore point (the
 * whole-database semantics TASK-048b observed remotely). Bookmarks are real
 * `getCurrentBookmark()` values. The real restore, restart and time lookup are
 * remote-only checks (TASK-073 record).
 */

const E1 = 'E-20260601T0000Z';
const E2 = 'E-20260602T0000Z';
const FAILED = 'Research store operation failed.';

const ns = namespaces.RECOVERABLE_RESEARCH_STORE;
type Stub = DurableObjectStub<import('./worker').RecoverableResearchStore>;
const stubFor = (user: string): Stub => ns.get(ns.idFromName(user));

/**
 * One Worker-wide configuration shared by every object of a test. It overrides
 * the test project's defaults; a key set to `undefined` models an absent Secret.
 */
type WorkerConfig = {
	RESEARCH_STORE_RECOVERY_EPOCH?: unknown;
	RESEARCH_STORE_HOLD?: unknown;
	RESEARCH_STORE_RECOVERY_PLAN?: unknown;
};

function register(user: string, config: WorkerConfig): RecoveryHarness {
	const harness: RecoveryHarness = { config, armed: [], restarts: 0 };
	recoveryHarnesses.set(user, harness);
	return harness;
}

/** A configuration change deploys a new version: every running object restarts. */
async function restart(...users: string[]): Promise<void> {
	for (const user of users) {
		await evictDurableObject(stubFor(user));
	}
}

/** Starts an object and reports whether it serves. */
async function serves(user: string): Promise<boolean> {
	try {
		await stubFor(user).getSummaries([]);
		return true;
	} catch (error) {
		expect((error as Error).message).toBe(FAILED);
		return false;
	}
}

const planFor = (user: string, phase: string, extra: Record<string, unknown> = {}) =>
	JSON.stringify({ plan: `R-${user.slice(-6)}`, target: user, phase, ...extra });

type Row = Record<string, SqlStorageValue>;
const TABLES = ['meta', 'store_state', 'review', 'symbol_summary'] as const;
type Snapshot = Record<(typeof TABLES)[number], Row[]> & { bookmark: string };

const snapshot = (user: string): Promise<Snapshot> =>
	runInDurableObject(stubFor(user), async (_instance, state) => {
		const rows = Object.fromEntries(
			TABLES.map((table) => [table, state.storage.sql.exec(`SELECT * FROM ${table}`).toArray()])
		) as Record<(typeof TABLES)[number], Row[]>;
		return { ...rows, bookmark: await state.storage.getCurrentBookmark() };
	});

/** Simulated platform restore: the whole database returns to the snapshot. */
const simulateRestore = (user: string, point: Snapshot): Promise<void> =>
	runInDurableObject(stubFor(user), (_instance, state) => {
		const sql = state.storage.sql;
		state.storage.transactionSync(() => {
			for (const table of TABLES) {
				sql.exec(`DELETE FROM ${table}`);
				for (const row of point[table]) {
					const columns = Object.keys(row);
					sql.exec(
						`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
						...columns.map((column) => row[column])
					);
				}
			}
		});
	});

const markers = (user: string) =>
	runInDurableObject(stubFor(user), (_instance, state) =>
		Object.fromEntries(
			state.storage.sql
				.exec(`SELECT key, value FROM meta WHERE key IN (?, ?, ?)`, ...Object.values(MARKER_KEYS))
				.toArray()
				.map((row) => [row.key, JSON.parse(String(row.value))])
		)
	);

const storedGeneration = (user: string) =>
	runInDurableObject(stubFor(user), (_instance, state) =>
		String(state.storage.sql.exec('SELECT generation FROM store_state').one().generation)
	);

let warn: MockInstance<typeof console.warn>;
let error: MockInstance<typeof console.error>;
beforeEach(() => {
	warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
	error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
	vi.restoreAllMocks();
});

type Logged = Record<string, unknown>;
const recoveryEvents = (): Logged[] =>
	warn.mock.calls
		.filter(([event]) => event === 'research_store_recovery')
		.map(([, fields]) => fields as Logged);
const outcomes = () => recoveryEvents().map((fields) => fields.outcome);
const closedCategories = () =>
	error.mock.calls
		.filter(([event]) => event === 'research_store_failure')
		.map(([, fields]) => (fields as Logged).errorCategory);
const clearLogs = () => {
	warn.mockClear();
	error.mockClear();
};

/** Two users with research; A has later work an old client still holds. */
async function seed() {
	const a = freshUser('target');
	const b = freshUser('bystander');
	const config: WorkerConfig = { RESEARCH_STORE_RECOVERY_EPOCH: E1, RESEARCH_STORE_HOLD: 'off' };
	register(a, config);
	register(b, config);
	const storeA = stubFor(a);
	const generation = ok(await storeA.getDetail('AAPL')).generation;
	await appendOk(storeA, generation, { reviewId: 'r1', createdAt: instant(1) });
	await appendOk(storeA, generation, {
		reviewId: 'r2',
		createdAt: instant(2),
		draft: eventDriven('2026-02-01')
	});
	const bGeneration = ok(await stubFor(b).getDetail('AAPL')).generation;
	await appendOk(stubFor(b), bGeneration, { reviewId: 'b1', createdAt: instant(3) });
	const restorePoint = await snapshot(a);

	// After the restore point: a late append (its retry identity) and what an old client holds.
	const late = appendCommand(generation, {
		reviewId: 'r3',
		createdAt: instant(4),
		retryKey: 'LATE-CREATE',
		draft: eventDriven('2026-03-01', { comment: 'written after the restore point' })
	});
	ok(await storeA.appendReview(late));
	const seenByOldClient = ok(await storeA.getDetail('AAPL'));
	if (!seenByOldClient.assessed) throw new Error('unexpected');
	const oldCursor = ok(await storeA.getHistory({ symbol: 'AAPL', limit: 1 })).nextCursor!;
	const bTables = await dumpTables(stubFor(b));
	return { a, b, config, generation, restorePoint, late, seenByOldClient, oldCursor, bTables };
}

describe('recovery gate: complete procedure under the global hold', () => {
	it('restores one user, survives accidental plan removal after arming, renews atomically and reopens only explicitly', async () => {
		const s = await seed();
		const harness = recoveryHarnesses.get(s.a)!;
		harness.bookmarkForTime = s.restorePoint.bookmark;
		const restoreAt = new Date(Date.now() - 60_000).toISOString();

		// 1. Global hold: every Research object closes; data is untouched.
		s.config.RESEARCH_STORE_HOLD = 'on';
		await restart(s.a, s.b);
		expect(await serves(s.a)).toBe(false);
		expect(await serves(s.b)).toBe(false);
		expect(closedCategories()).toEqual(['global_hold', 'global_hold']);

		// 2. Quiesce the target (repeated: idempotent, same bookmark).
		s.config.RESEARCH_STORE_RECOVERY_PLAN = planFor(s.a, 'quiesce');
		await restart(s.a, s.b);
		expect(await serves(s.a)).toBe(false);
		expect(await serves(s.b)).toBe(false);
		const [quiesced] = recoveryEvents();
		expect(quiesced).toMatchObject({ outcome: 'quiesced', epoch: E1, revision: 3, reviews: 3 });
		await restart(s.a);
		await serves(s.a);
		expect(recoveryEvents().at(-1)).toMatchObject({
			outcome: 'quiesced',
			bookmark: quiesced.bookmark
		});
		expect(outcomes()).toEqual(['quiesced', 'quiesced']); // the bystander logs nothing

		// 3. Restore before the epoch bump: refused, nothing armed.
		clearLogs();
		s.config.RESEARCH_STORE_RECOVERY_PLAN = planFor(s.a, 'restore', { restoreAt });
		await restart(s.a);
		expect(await serves(s.a)).toBe(false);
		expect(outcomes()).toEqual(['epoch_not_bumped']);
		expect(harness.armed).toEqual([]);

		// 4. Bump the epoch: every object renews once; the target arms the restore and restarts.
		clearLogs();
		const before = { a: await storedGeneration(s.a), b: await storedGeneration(s.b) };
		s.config.RESEARCH_STORE_RECOVERY_EPOCH = E2;
		await restart(s.a, s.b);
		expect(await serves(s.a)).toBe(false);
		expect(await serves(s.b)).toBe(false);
		expect(outcomes()).toEqual(['generation_renewed', 'restore_armed', 'generation_renewed']);
		expect(recoveryEvents()[1]).toMatchObject({
			bookmark: s.restorePoint.bookmark,
			undoBookmark: 'undo-1'
		});
		expect(harness.armed).toEqual([s.restorePoint.bookmark]);
		expect(harness.restarts).toBe(1);
		expect(await storedGeneration(s.a)).not.toBe(before.a);
		expect(await storedGeneration(s.b)).not.toBe(before.b);

		// 5. ACCIDENT: the plan Secret is deleted after arming, before the first post-restore start.
		clearLogs();
		delete s.config.RESEARCH_STORE_RECOVERY_PLAN;
		await simulateRestore(s.a, s.restorePoint);
		await restart(s.a, s.b);
		// The restored database carries the old epoch: its first start renews the generation.
		expect(await serves(s.a)).toBe(false); // still closed: the hold is independent of the plan
		expect(await serves(s.b)).toBe(false);
		expect(outcomes()).toEqual(['generation_renewed']);
		const renewed = await storedGeneration(s.a);
		expect(renewed).not.toBe(s.generation);
		expect(await markers(s.a)).toEqual({}); // the quiesce marker went with the restore

		// 6. The operator restores the plan: the restore is recognized, validated, not repeated.
		clearLogs();
		s.config.RESEARCH_STORE_RECOVERY_PLAN = planFor(s.a, 'restore', { restoreAt });
		await restart(s.a);
		expect(await serves(s.a)).toBe(false);
		expect(recoveryEvents()).toEqual([
			expect.objectContaining({ outcome: 'restored', problems: 0, revision: 2, reviews: 2 })
		]);
		await restart(s.a);
		await serves(s.a);
		expect(outcomes()).toEqual(['restored', 'restored']);
		expect(harness.armed).toHaveLength(1);
		expect(await storedGeneration(s.a)).toBe(renewed); // no second renewal

		// 7. Explicit open: validation passes and completion is recorded, but the hold still closes it.
		clearLogs();
		s.config.RESEARCH_STORE_RECOVERY_PLAN = planFor(s.a, 'open');
		await restart(s.a);
		expect(await serves(s.a)).toBe(false);
		expect(outcomes()).toEqual(['completed']);
		expect(closedCategories().at(-1)).toBe('global_hold');

		// 8. Release the hold: both users serve again.
		s.config.RESEARCH_STORE_HOLD = 'off';
		await restart(s.a, s.b);
		expect(await serves(s.a)).toBe(true);
		expect(await serves(s.b)).toBe(true);

		// Restored content under a new generation; every stale client artefact is refused.
		const storeA = stubFor(s.a);
		const detail = ok(await storeA.getDetail('AAPL'));
		expect(detail.generation).toBe(renewed);
		expect(detail.revision).toBe(2);
		expect(
			rejection(
				await storeA.editCurrentReview(
					editCommand(s.generation, s.seenByOldClient, { draft: { comment: 'stale' } })
				)
			).code
		).toBe('GENERATION_MISMATCH');
		expect(rejection(await storeA.appendReview(s.late)).code).toBe('GENERATION_MISMATCH');
		expect(rejection(await storeA.getHistory({ symbol: 'AAPL', cursor: s.oldCursor })).code).toBe(
			'GENERATION_MISMATCH'
		);
		await appendOk(storeA, renewed, { createdAt: instant(5) });
		expect(await integrityProblems(storeA)).toEqual([]);

		// The bystander's data is unchanged apart from its single renewal.
		const bAfter = await dumpTables(stubFor(s.b));
		expect(bAfter.review).toEqual(s.bTables.review);
		expect(bAfter.symbol_summary).toEqual(s.bTables.symbol_summary);
		expect(bAfter.store_state[0].generation).not.toBe(s.bTables.store_state[0].generation);

		// 9. Repeating `open`, then deleting the plan, keeps it open; the plan cannot run again.
		await restart(s.a);
		expect(await serves(s.a)).toBe(true);
		delete s.config.RESEARCH_STORE_RECOVERY_PLAN;
		await restart(s.a);
		expect(await serves(s.a)).toBe(true);
		clearLogs();
		s.config.RESEARCH_STORE_RECOVERY_PLAN = planFor(s.a, 'quiesce');
		await restart(s.a);
		expect(await serves(s.a)).toBe(false);
		expect(outcomes()).toEqual(['plan_already_finished']);

		// Logs never carry the target identity.
		expect(JSON.stringify([warn.mock.calls, error.mock.calls])).not.toContain(s.a);
	});
});

describe('recovery gate: negative controls', () => {
	it('WITHOUT the epoch bump the restored object would keep its pre-recovery generation (arming is refused)', async () => {
		const s = await seed();
		s.config.RESEARCH_STORE_RECOVERY_PLAN = planFor(s.a, 'quiesce');
		await restart(s.a);
		await serves(s.a);
		s.config.RESEARCH_STORE_RECOVERY_PLAN = planFor(s.a, 'restore', {
			restoreBookmark: s.restorePoint.bookmark
		});
		await restart(s.a);
		await serves(s.a);
		expect(recoveryHarnesses.get(s.a)!.armed).toEqual([]);
		// Had the platform restored anyway, nothing would renew: the hazard the bump exists for.
		delete s.config.RESEARCH_STORE_RECOVERY_PLAN;
		await simulateRestore(s.a, s.restorePoint);
		await restart(s.a);
		expect(await serves(s.a)).toBe(true);
		expect(await storedGeneration(s.a)).toBe(s.generation);
	});

	it('a reverted epoch reproduces the hazard in the restored object but closes every object that saw the newer value', async () => {
		const s = await seed();
		s.config.RESEARCH_STORE_RECOVERY_EPOCH = E2;
		await restart(s.a, s.b);
		await serves(s.b);
		clearLogs();
		// The restored database carries E1; reverting the configuration to E1 skips its renewal.
		await simulateRestore(s.a, s.restorePoint);
		s.config.RESEARCH_STORE_RECOVERY_EPOCH = E1;
		await restart(s.a, s.b);
		expect(await serves(s.a)).toBe(true);
		expect(await storedGeneration(s.a)).toBe(s.generation);
		// The revert is visible: the bystander refuses to serve and writes nothing.
		const bBefore = await dumpTables(stubFor(s.b));
		expect(await serves(s.b)).toBe(false);
		expect(outcomes()).toContain('epoch_reverted');
		expect(closedCategories()).toContain('epoch_reverted');
		expect(await dumpTables(stubFor(s.b))).toEqual(bBefore);
	});

	it('WITHOUT the hold an accidental plan removal reopens the restored object unvalidated (renewed, not closed)', async () => {
		const s = await seed();
		s.config.RESEARCH_STORE_RECOVERY_PLAN = planFor(s.a, 'quiesce');
		await restart(s.a);
		await serves(s.a);
		s.config.RESEARCH_STORE_RECOVERY_EPOCH = E2;
		s.config.RESEARCH_STORE_RECOVERY_PLAN = planFor(s.a, 'restore', {
			restoreBookmark: s.restorePoint.bookmark
		});
		await restart(s.a);
		await serves(s.a);
		delete s.config.RESEARCH_STORE_RECOVERY_PLAN;
		await simulateRestore(s.a, s.restorePoint);
		await restart(s.a);
		expect(await serves(s.a)).toBe(true); // the case the mandatory hold closes
		expect(await storedGeneration(s.a)).not.toBe(s.generation);
	});
});

describe('recovery gate: configuration fails closed', () => {
	it.each([
		['a missing epoch', { RESEARCH_STORE_HOLD: 'off' }],
		[
			'a malformed epoch',
			{ RESEARCH_STORE_RECOVERY_EPOCH: '2026-06-01', RESEARCH_STORE_HOLD: 'off' }
		],
		['a missing hold', { RESEARCH_STORE_RECOVERY_EPOCH: E1 }],
		['a malformed hold', { RESEARCH_STORE_RECOVERY_EPOCH: E1, RESEARCH_STORE_HOLD: 'false' }],
		[
			'a malformed plan',
			{
				RESEARCH_STORE_RECOVERY_EPOCH: E1,
				RESEARCH_STORE_HOLD: 'off',
				RESEARCH_STORE_RECOVERY_PLAN: '{'
			}
		]
	])('%s closes every object and writes nothing', async (_label, broken) => {
		const s = await seed();
		const before = { a: await dumpTables(stubFor(s.a)), b: await dumpTables(stubFor(s.b)) };
		// Explicit `undefined` overrides model an absent Secret (the test project has defaults).
		Object.assign(s.config, {
			RESEARCH_STORE_RECOVERY_EPOCH: undefined,
			RESEARCH_STORE_HOLD: undefined,
			...broken
		});
		await restart(s.a, s.b);
		expect(await serves(s.a)).toBe(false);
		expect(await serves(s.b)).toBe(false);
		expect(outcomes()).toEqual(['configuration_invalid', 'configuration_invalid']);
		expect(closedCategories()).toEqual(['configuration_invalid', 'configuration_invalid']);
		expect(await dumpTables(stubFor(s.a))).toEqual(before.a);
		expect(await dumpTables(stubFor(s.b))).toEqual(before.b);
		// A corrected configuration serves again.
		Object.assign(s.config, { RESEARCH_STORE_RECOVERY_EPOCH: E1, RESEARCH_STORE_HOLD: 'off' });
		delete s.config.RESEARCH_STORE_RECOVERY_PLAN;
		await restart(s.a, s.b);
		expect(await serves(s.a)).toBe(true);
		expect(await serves(s.b)).toBe(true);
	});
});

describe('recovery gate: atomic renewal and interruption', () => {
	it('an interrupted renewal leaves generation and epoch unchanged; the next start renews', async () => {
		const s = await seed();
		const before = await dumpTables(stubFor(s.a));
		const thrown = await runInDurableObject(stubFor(s.a), (_instance, state) => {
			try {
				applyRecoveryEpoch(state.storage, E2, {
					generate: () => {
						throw new Error('simulated interruption inside the renewal');
					}
				});
				return undefined;
			} catch (caught) {
				return (caught as Error).message;
			}
		});
		expect(thrown).toBe('simulated interruption inside the renewal');
		expect(await dumpTables(stubFor(s.a))).toEqual(before);

		s.config.RESEARCH_STORE_RECOVERY_EPOCH = E2;
		await restart(s.a);
		expect(await serves(s.a)).toBe(true);
		expect(await storedGeneration(s.a)).not.toBe(s.generation);
		expect(outcomes()).toEqual(['generation_renewed']);
		// A further start with the same epoch changes nothing.
		const settled = await dumpTables(stubFor(s.a));
		await restart(s.a);
		expect(await serves(s.a)).toBe(true);
		expect(await dumpTables(stubFor(s.a))).toEqual(settled);
	});

	it('a new object records the epoch without renewing; an existing one without an epoch renews once', async () => {
		const user = freshUser('fresh');
		register(user, { RESEARCH_STORE_RECOVERY_EPOCH: E1, RESEARCH_STORE_HOLD: 'off' });
		expect(await serves(user)).toBe(true);
		expect(outcomes()).toEqual([]);
		// An object from before the gate existed (no stored epoch) renews at its first start.
		const generation = await storedGeneration(user);
		await runInDurableObject(stubFor(user), (_instance, state) => {
			state.storage.sql.exec(`DELETE FROM meta WHERE key = 'recovery_epoch'`);
		});
		await restart(user);
		expect(await serves(user)).toBe(true);
		expect(outcomes()).toEqual(['generation_renewed']);
		expect(await storedGeneration(user)).not.toBe(generation);
	});
});

describe('recovery gate: refusals, repeated and failed commands', () => {
	it('keeps the object closed and unrepaired when validation fails after a restore', async () => {
		const s = await seed();
		s.config.RESEARCH_STORE_HOLD = 'on';
		s.config.RESEARCH_STORE_RECOVERY_PLAN = planFor(s.a, 'quiesce');
		await restart(s.a);
		await serves(s.a);
		s.config.RESEARCH_STORE_RECOVERY_EPOCH = E2;
		s.config.RESEARCH_STORE_RECOVERY_PLAN = planFor(s.a, 'restore', {
			restoreBookmark: s.restorePoint.bookmark
		});
		await restart(s.a);
		await serves(s.a);
		await simulateRestore(s.a, s.restorePoint);
		// The restored state is inconsistent (a deliberately corrupted counter).
		await runInDurableObject(stubFor(s.a), (_instance, state) => {
			state.storage.sql.exec('UPDATE store_state SET symbol_count = 7');
		});
		clearLogs();
		await restart(s.a);
		await serves(s.a);
		expect(recoveryEvents().at(-1)).toMatchObject({ outcome: 'restored', problems: 1 });
		s.config.RESEARCH_STORE_RECOVERY_PLAN = planFor(s.a, 'open');
		s.config.RESEARCH_STORE_HOLD = 'off';
		await restart(s.a);
		expect(await serves(s.a)).toBe(false);
		expect(recoveryEvents().at(-1)).toMatchObject({ outcome: 'validation_failed', problems: 1 });
		expect(closedCategories().at(-1)).toBe('recovery_closed');
		expect(await integrityProblems(stubFor(s.a))).toEqual(['symbol_counter_mismatch']);
		// Deleting the plan does not reopen it either: the marker stays.
		delete s.config.RESEARCH_STORE_RECOVERY_PLAN;
		await restart(s.a);
		expect(await serves(s.a)).toBe(false);
		expect(outcomes().at(-1)).toBe('marker_without_plan');
	});

	it('refuses premature or unsafe steps and treats repeated commands idempotently', async () => {
		const s = await seed();
		const harness = recoveryHarnesses.get(s.a)!;
		const step = async (phase: string, extra: Record<string, unknown> = {}) => {
			clearLogs();
			s.config.RESEARCH_STORE_RECOVERY_PLAN = planFor(s.a, phase, extra);
			await restart(s.a);
			const open = await serves(s.a);
			return { open, outcome: outcomes().at(-1) };
		};
		expect(await step('open')).toEqual({ open: false, outcome: 'no_recovery_state' });
		expect(await step('cancel')).toEqual({ open: false, outcome: 'cancel_refused' });
		expect(await step('quiesce')).toEqual({ open: false, outcome: 'quiesced' });
		expect(await step('open')).toEqual({ open: false, outcome: 'not_restored' });
		s.config.RESEARCH_STORE_RECOVERY_EPOCH = E2;
		// A restore point that does not predate the quiesce marker, or lies outside the window.
		const later = await snapshot(s.a);
		expect(await step('restore', { restoreBookmark: later.bookmark })).toMatchObject({
			outcome: 'restore_point_not_before_quiesce'
		});
		const future = new Date(Date.now() + 3_600_000).toISOString();
		expect(await step('restore', { restoreAt: future })).toMatchObject({
			outcome: 'restore_point_out_of_range'
		});
		// The time lookup fails (as it does on workerd and did remotely in TASK-048b).
		expect(
			await step('restore', { restoreAt: new Date(Date.now() - 60_000).toISOString() })
		).toMatchObject({ outcome: 'restore_point_unavailable' });
		expect(harness.armed).toEqual([]);
		// Cancel before any restore reopens without a data change; repeating it is harmless.
		const before = await dumpTables(stubFor(s.a));
		expect(await step('cancel')).toEqual({ open: true, outcome: 'cancelled' });
		expect(await step('cancel')).toEqual({ open: true, outcome: undefined });
		const after = await dumpTables(stubFor(s.a));
		expect(after.review).toEqual(before.review);
		expect(after.store_state).toEqual(before.store_state);
		expect(await step('quiesce')).toEqual({ open: false, outcome: 'plan_already_finished' });
	});

	it('refuses to cancel once a restore has taken effect, even if it was armed just before', async () => {
		const s = await seed();
		s.config.RESEARCH_STORE_RECOVERY_PLAN = planFor(s.a, 'quiesce');
		await restart(s.a);
		await serves(s.a);
		s.config.RESEARCH_STORE_RECOVERY_EPOCH = E2;
		s.config.RESEARCH_STORE_RECOVERY_PLAN = planFor(s.a, 'restore', {
			restoreBookmark: s.restorePoint.bookmark
		});
		await restart(s.a);
		await serves(s.a);
		// The cancel deploys a new version; the armed restore applies at that restart.
		s.config.RESEARCH_STORE_RECOVERY_PLAN = planFor(s.a, 'cancel');
		await simulateRestore(s.a, s.restorePoint);
		clearLogs();
		await restart(s.a);
		expect(await serves(s.a)).toBe(false);
		expect(outcomes()).toEqual(['generation_renewed', 'cancel_refused']);
	});

	it('does not touch a never-used target and keeps other objects with stale markers closed', async () => {
		const s = await seed();
		const nobody = freshUser('nobody');
		register(nobody, s.config);
		s.config.RESEARCH_STORE_RECOVERY_PLAN = planFor(nobody, 'quiesce');
		await restart(s.a, s.b);
		expect(await serves(nobody)).toBe(false);
		expect(outcomes()).toEqual(['target_empty']);
		expect(await markers(nobody)).toEqual({});
		// Not targeted: A and B serve normally while another object is in recovery.
		expect(await serves(s.a)).toBe(true);
		expect(await serves(s.b)).toBe(true);
		// A marker left in a non-target object keeps it closed.
		await runInDurableObject(stubFor(s.b), (_instance, state) => {
			state.storage.sql.exec(
				`INSERT INTO meta (key, value) VALUES (?, ?)`,
				MARKER_KEYS.quiesced,
				JSON.stringify({ plan: 'R-old', bookmark: 'x', epoch: E1 })
			);
		});
		clearLogs();
		await restart(s.b);
		expect(await serves(s.b)).toBe(false);
		expect(recoveryEvents()).toEqual([{ outcome: 'marker_without_plan', plan: 'R-old' }]);
	});
});

describe('recovery gate: operator wake and Valuation', () => {
	it('the scheduled handler wakes only the planned target, and does nothing without a valid plan', async () => {
		const s = await seed();
		const addressed: string[] = [];
		const namespace = {
			jurisdiction(jurisdiction: string) {
				addressed.push(jurisdiction);
				return {
					idFromName: (name: string) => ns.idFromName(name),
					get: (id: DurableObjectId) => ns.get(id)
				};
			}
		};
		s.config.RESEARCH_STORE_RECOVERY_PLAN = planFor(s.a, 'quiesce');
		await restart(s.a);
		const scheduled = storageWorker.scheduled as unknown as (
			controller: unknown,
			env: unknown
		) => Promise<void>;
		await scheduled(
			{},
			{
				RESEARCH_STORE: namespace,
				RESEARCH_STORE_RECOVERY_PLAN: s.config.RESEARCH_STORE_RECOVERY_PLAN
			}
		);
		expect(addressed).toEqual(['eu']);
		expect(outcomes()).toEqual(['quiesced']);
		expect(Object.keys(await markers(s.a))).toEqual([MARKER_KEYS.quiesced]);

		for (const plan of [undefined, '{', planFor(s.a, 'restore')]) {
			await scheduled({}, { RESEARCH_STORE: namespace, RESEARCH_STORE_RECOVERY_PLAN: plan });
		}
		expect(addressed).toEqual(['eu']);
	});

	it('Valuation is served while the Research hold closes every Research object', async () => {
		const user = freshUser('valuation');
		register(user, { RESEARCH_STORE_RECOVERY_EPOCH: E1, RESEARCH_STORE_HOLD: 'on' });
		const kv = {
			documents: new Map([
				[
					`user:${user}:watchlists`,
					JSON.stringify({
						activeWatchlistId: 'wl-1',
						watchlists: [{ id: 'wl-1', name: 'Main', symbols: [] }]
					})
				]
			]),
			async get(key: string) {
				return this.documents.get(key) ?? null;
			},
			async put(key: string, value: string) {
				this.documents.set(key, value);
			}
		};
		const call = (handler: unknown) =>
			withEnv({ WATCHLIST_KV: kv, RESEARCH_STORE: ns }, () =>
				(handler as (event: unknown) => Promise<Response>)({
					locals: { user: { id: user } },
					params: { watchlistId: 'wl-1' },
					request: new Request('https://example.test'),
					url: new URL('https://example.test/api/watchlists/wl-1')
				})
			) as Promise<Response>;
		const research = await call(summariesGet);
		expect(research.status).toBe(500);
		expect(((await research.json()) as ApiErrorResponse).error.code).toBe('PERSISTENCE_ERROR');
		const valuation = await call(watchlistGet);
		expect(valuation.status).toBe(200);
		expect(await valuation.json()).toMatchObject({ id: 'wl-1', stocks: [] });
		expect(closedCategories()).toEqual(['global_hold']);
	});
});
