import { newGeneration, renewGeneration } from './generation';
import { checkIntegrity } from './integrity';
import {
	isRecoveryEpoch,
	isRecoveryTarget,
	parseRecoveryPlan,
	readRecoveryConfiguration,
	RECOVERY_JURISDICTION,
	RESTORE_WINDOW_MS,
	type ObjectIdentity,
	type RecoveryEnvironment,
	type RecoveryPlan
} from './recoveryConfig';
import { SqlRunner, type StoreStorage } from './sqlRunner';

/**
 * The Research recovery gate (ADR-017), evaluated once at every object start,
 * after `ensureSchema` and before any request is served. It is plain code over
 * storage and configuration: no RPC method, no HTTP route, no extra Worker.
 *
 * 1. **Configuration.** A missing or malformed epoch, hold or plan closes the
 *    object and writes nothing.
 * 2. **Recovery epoch.** If the stored epoch differs from the configured one,
 *    the generation is renewed and the new epoch recorded in **one**
 *    transaction. A restored database always carries an earlier epoch, so its
 *    first start renews the generation whether or not the plan still exists.
 *    A configured epoch *older* than the stored one (a revert) closes the
 *    object instead.
 * 3. **Plan.** Only the target object acts on the plan; any other object
 *    holding recovery markers stays closed.
 * 4. **Global hold.** While it is `on`, every object is closed.
 *
 * Every closed outcome makes each RPC call fail generically before storage is
 * touched. Logged outcomes carry the plan label, bookmarks, the epoch and
 * aggregate counts only; never the target identity, an object ID or content.
 */

export interface PointInTimeRecovery {
	currentBookmark(): Promise<string>;
	bookmarkForTime(at: number): Promise<string>;
	/** Arms a restore for the next start and resolves to the undo bookmark. */
	arm(bookmark: string): Promise<string>;
	/** Restarts the object so that an armed restore takes effect. */
	restart(): void;
}

/** Cloudflare's in-object point-in-time recovery API. `workerd` does not implement it. */
export function platformRecovery(ctx: DurableObjectState): PointInTimeRecovery {
	return {
		currentBookmark: () => ctx.storage.getCurrentBookmark(),
		bookmarkForTime: (at) => ctx.storage.getBookmarkForTime(at),
		arm: (bookmark) => ctx.storage.onNextSessionRestoreBookmark(bookmark),
		restart: () => ctx.abort('Research recovery: restore armed.')
	};
}

export type ClosedReason =
	'not_started' | 'configuration_invalid' | 'epoch_reverted' | 'recovery_closed' | 'global_hold';

export type RecoveryGate =
	{ readonly serve: true } | { readonly serve: false; readonly reason: ClosedReason };

export const NOT_STARTED: RecoveryGate = { serve: false, reason: 'not_started' };

const closed = (reason: ClosedReason): RecoveryGate => ({ serve: false, reason });

/** `meta` key of the epoch this object last saw. */
export const EPOCH_KEY = 'recovery_epoch';

type MarkerKey = 'quiesced' | 'restored' | 'finished';

/**
 * `meta` keys of the recovery markers. The quiesce marker is written after the
 * restore point, so the restore itself removes it: its absence is the proof
 * that the restore took effect.
 */
export const MARKER_KEYS: Readonly<Record<MarkerKey, string>> = {
	quiesced: 'recovery_quiesced',
	restored: 'recovery_restored',
	finished: 'recovery_finished'
};

interface Marker {
	readonly plan: string;
	readonly bookmark?: string;
	readonly epoch?: string;
	readonly outcome?: 'completed' | 'cancelled';
}

type RecoveryLogFields = Record<string, string | number | readonly string[] | undefined>;

function log(fields: RecoveryLogFields): void {
	console.warn('research_store_recovery', fields);
}

const UPSERT_META = `INSERT INTO meta (key, value) VALUES (?, ?)
	ON CONFLICT (key) DO UPDATE SET value = excluded.value`;

export type EpochOutcome = 'unchanged' | 'recorded' | 'renewed' | 'reverted';

/**
 * Step 2: brings the object to the configured epoch. Renewal and the new epoch
 * are one transaction, so an interrupted renewal leaves both unchanged and the
 * next start renews again. A freshly created object only records the epoch:
 * its generation was created in this start and has never been handed out.
 */
export function applyRecoveryEpoch(
	storage: StoreStorage,
	epoch: string,
	options: { readonly created?: boolean; readonly generate?: () => string } = {}
): EpochOutcome {
	return storage.transactionSync(() => {
		const runner = new SqlRunner(storage.sql);
		const stored = runner.first<{ value: string }>(
			'SELECT value FROM meta WHERE key = ?',
			EPOCH_KEY
		)?.value;
		if (stored === epoch) {
			return 'unchanged';
		}
		// An unreadable stored value is treated like an absent one: renewing is the safe direction.
		if (isRecoveryEpoch(stored) && stored > epoch) {
			return 'reverted';
		}
		runner.run(UPSERT_META, EPOCH_KEY, epoch);
		if (options.created) {
			return 'recorded';
		}
		renewGeneration(storage, options.generate ?? newGeneration);
		return 'renewed';
	});
}

function parseMarker(value: string): Marker | undefined {
	try {
		const marker: unknown = JSON.parse(value);
		return typeof marker === 'object' &&
			marker !== null &&
			typeof (marker as Marker).plan === 'string'
			? (marker as Marker)
			: undefined;
	} catch {
		return undefined;
	}
}

function readMarkers(runner: SqlRunner): Partial<Record<MarkerKey, Marker>> | 'corrupt' {
	const markers: Partial<Record<MarkerKey, Marker>> = {};
	for (const name of Object.keys(MARKER_KEYS) as MarkerKey[]) {
		const value = runner.first<{ value: string }>(
			'SELECT value FROM meta WHERE key = ?',
			MARKER_KEYS[name]
		)?.value;
		if (value === undefined) {
			continue;
		}
		const marker = parseMarker(value);
		if (marker === undefined) {
			return 'corrupt';
		}
		markers[name] = marker;
	}
	return markers;
}

function writeMarkers(
	storage: StoreStorage,
	put: Partial<Record<MarkerKey, Marker>>,
	remove: readonly MarkerKey[]
): void {
	storage.transactionSync(() => {
		const runner = new SqlRunner(storage.sql);
		for (const key of remove) {
			runner.run('DELETE FROM meta WHERE key = ?', MARKER_KEYS[key]);
		}
		for (const [key, marker] of Object.entries(put) as [MarkerKey, Marker][]) {
			runner.run(UPSERT_META, MARKER_KEYS[key], JSON.stringify(marker));
		}
	});
}

/** Aggregate counts for confirming the target and the restored state; no content. */
function counts(runner: SqlRunner) {
	const state = runner.first<{ revision: number; symbol_count: number }>(
		'SELECT revision, symbol_count FROM store_state WHERE id = 1'
	);
	const reviews = runner.first<{ n: number }>('SELECT COUNT(*) AS n FROM review');
	return {
		revision: state?.revision ?? 0,
		symbols: state?.symbol_count ?? 0,
		reviews: reviews?.n ?? 0
	};
}

interface TargetContext {
	readonly storage: StoreStorage;
	readonly runner: SqlRunner;
	readonly plan: RecoveryPlan;
	readonly epoch: string;
	readonly pitr: PointInTimeRecovery;
	readonly now: () => number;
	readonly quiesced?: Marker;
	readonly restored?: Marker;
	readonly report: (outcome: string, fields?: RecoveryLogFields) => void;
}

async function quiesce(context: TargetContext): Promise<boolean> {
	const { storage, runner, plan, epoch, quiesced, restored, report } = context;
	if (quiesced !== undefined) {
		report('quiesced', { bookmark: quiesced.bookmark, epoch: quiesced.epoch, ...counts(runner) });
		return false;
	}
	if (restored !== undefined) {
		report('already_restored');
		return false;
	}
	const current = counts(runner);
	if (current.revision === 0 && current.reviews === 0) {
		// A wrong or never-used identity: an empty object. Nothing is written.
		report('target_empty');
		return false;
	}
	// The bookmark is taken BEFORE the marker is written, so every permitted restore point predates it.
	const bookmark = await context.pitr.currentBookmark();
	writeMarkers(storage, { quiesced: { plan: plan.id, bookmark, epoch } }, ['restored']);
	report('quiesced', { bookmark, epoch, ...current });
	return false;
}

async function restore(context: TargetContext): Promise<boolean> {
	const { storage, runner, plan, epoch, pitr, quiesced, restored, report } = context;
	if (restored !== undefined) {
		// Already restored and renewed: never a second restore.
		report('restored', counts(runner));
		return false;
	}
	if (quiesced === undefined) {
		// The quiesce marker of this plan is gone: the armed restore has taken effect. The epoch
		// step of this start has already renewed the generation (the restored epoch is older).
		writeMarkers(storage, { restored: { plan: plan.id } }, ['quiesced']);
		report('restored', { problems: checkIntegrity(storage).length, ...counts(runner) });
		return false;
	}
	if (quiesced.epoch === undefined || !(epoch > quiesced.epoch)) {
		report('epoch_not_bumped', { epoch });
		return false;
	}
	const point = plan.restorePoint;
	let bookmark: string;
	if (point?.kind === 'bookmark') {
		bookmark = point.bookmark;
	} else if (point?.kind === 'time') {
		const now = context.now();
		if (point.at > now || point.at < now - RESTORE_WINDOW_MS) {
			report('restore_point_out_of_range');
			return false;
		}
		try {
			bookmark = await pitr.bookmarkForTime(point.at);
		} catch {
			report('restore_point_unavailable');
			return false;
		}
	} else {
		return false;
	}
	if (quiesced.bookmark === undefined || !(bookmark < quiesced.bookmark)) {
		report('restore_point_not_before_quiesce', { bookmark, quiesceBookmark: quiesced.bookmark });
		return false;
	}
	let undoBookmark: string;
	try {
		undoBookmark = await pitr.arm(bookmark);
	} catch {
		report('arm_failed', { bookmark });
		return false;
	}
	report('restore_armed', { bookmark, undoBookmark });
	pitr.restart();
	return false;
}

function open(context: TargetContext): boolean {
	const { storage, runner, plan, quiesced, restored, report } = context;
	if (restored === undefined) {
		report(quiesced !== undefined ? 'not_restored' : 'no_recovery_state');
		return false;
	}
	const problems = checkIntegrity(storage);
	if (problems.length > 0) {
		// Nothing is repaired; the object stays closed for investigation or an undo.
		report('validation_failed', { problems: problems.length });
		return false;
	}
	writeMarkers(storage, { finished: { plan: plan.id, outcome: 'completed' } }, [
		'quiesced',
		'restored'
	]);
	report('completed', counts(runner));
	return true;
}

function cancel(context: TargetContext): boolean {
	const { storage, plan, quiesced, restored, report } = context;
	if (quiesced === undefined) {
		// Without the quiesce marker the database may already be restored: never reopen it here.
		report(restored !== undefined ? 'cancel_after_restore' : 'cancel_refused');
		return false;
	}
	writeMarkers(storage, { finished: { plan: plan.id, outcome: 'cancelled' } }, [
		'quiesced',
		'restored'
	]);
	report('cancelled');
	return true;
}

async function targetStep(
	storage: StoreStorage,
	plan: RecoveryPlan,
	epoch: string,
	pitr: PointInTimeRecovery,
	now: () => number
): Promise<boolean> {
	const runner = new SqlRunner(storage.sql);
	const report = (outcome: string, fields: RecoveryLogFields = {}) =>
		log({ outcome, plan: plan.id, phase: plan.phase, ...fields });
	const markers = readMarkers(runner);
	if (markers === 'corrupt') {
		report('marker_corrupt');
		return false;
	}
	const finished = markers.finished?.plan === plan.id ? markers.finished : undefined;
	if (finished !== undefined) {
		const finishingPhase = finished.outcome === 'cancelled' ? 'cancel' : 'open';
		if (plan.phase === finishingPhase) {
			return true; // idempotent repetition of the finishing command
		}
		report('plan_already_finished');
		return false;
	}
	const context: TargetContext = {
		storage,
		runner,
		plan,
		epoch,
		pitr,
		now,
		report,
		quiesced: markers.quiesced?.plan === plan.id ? markers.quiesced : undefined,
		restored: markers.restored?.plan === plan.id ? markers.restored : undefined
	};
	switch (plan.phase) {
		case 'quiesce':
			return quiesce(context);
		case 'restore':
			return restore(context);
		case 'open':
			return open(context);
		case 'cancel':
			return cancel(context);
	}
}

/** Any object that is not the plan's target: closed while it holds an unfinished recovery. */
function bystanderStep(storage: StoreStorage): boolean {
	const markers = readMarkers(new SqlRunner(storage.sql));
	if (markers === 'corrupt') {
		log({ outcome: 'marker_corrupt' });
		return false;
	}
	const active = markers.quiesced ?? markers.restored;
	if (active !== undefined) {
		log({ outcome: 'marker_without_plan', plan: active.plan });
		return false;
	}
	return true;
}

export interface RecoveryStart {
	readonly storage: StoreStorage;
	readonly identity: ObjectIdentity;
	readonly env: RecoveryEnvironment;
	readonly pitr: PointInTimeRecovery;
	/** Jurisdiction a target must be in; `undefined` only for `workerd` tests (no jurisdictions). */
	readonly jurisdiction: string | undefined;
	/** The schema was created in this start (the object was empty). */
	readonly created: boolean;
	readonly now?: () => number;
}

export async function startRecoveryGate(start: RecoveryStart): Promise<RecoveryGate> {
	const config = readRecoveryConfiguration(start.env);
	if (!config.valid) {
		log({ outcome: 'configuration_invalid', invalid: config.invalid });
		return closed('configuration_invalid');
	}
	const epoch = applyRecoveryEpoch(start.storage, config.epoch, { created: start.created });
	if (epoch === 'reverted') {
		log({ outcome: 'epoch_reverted', epoch: config.epoch });
		return closed('epoch_reverted');
	}
	if (epoch === 'renewed') {
		log({ outcome: 'generation_renewed', epoch: config.epoch });
	}
	const plan = config.plan;
	const serve =
		plan !== undefined && isRecoveryTarget(start.identity, plan, start.jurisdiction)
			? await targetStep(start.storage, plan, config.epoch, start.pitr, start.now ?? Date.now)
			: bystanderStep(start.storage);
	if (!serve) {
		return closed('recovery_closed');
	}
	return config.hold ? closed('global_hold') : { serve: true };
}

/** The part of the storage Worker's own namespace binding the wake needs. */
export interface RecoveryNamespace {
	jurisdiction(jurisdiction: typeof RECOVERY_JURISDICTION): {
		idFromName(name: string): DurableObjectId;
		get(id: DurableObjectId): { getSummaries(symbols: readonly string[]): Promise<unknown> };
	};
}

/**
 * The `scheduled` handler's only task: while a valid plan exists, start its
 * target object so that the gate evaluates the current phase. It calls an
 * existing read method with no symbols, reads nothing from the result and
 * ignores the (expected) failure; the object logs the outcome. Without a valid
 * plan it does nothing. Returns whether a target was woken.
 */
export async function wakeRecoveryTarget(
	env: RecoveryEnvironment & { readonly RESEARCH_STORE?: RecoveryNamespace }
): Promise<boolean> {
	const plan = parseRecoveryPlan(env.RESEARCH_STORE_RECOVERY_PLAN);
	if (plan === undefined || plan === 'invalid' || env.RESEARCH_STORE === undefined) {
		return false;
	}
	const namespace = env.RESEARCH_STORE.jurisdiction(RECOVERY_JURISDICTION);
	try {
		await namespace.get(namespace.idFromName(plan.target)).getSummaries([]);
	} catch {
		// Expected while the target is closed.
	}
	return true;
}
