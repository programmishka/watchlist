import { getUserIdViolation } from '../lib/server/persistence/UserId';

/**
 * Configuration of the Research recovery gate (ADR-017). Three storage-Worker
 * Secrets, read only inside the storage Worker and validated at every object
 * start. A missing or malformed value never opens anything: it closes every
 * Research object (Valuation is unaffected).
 *
 * - `RESEARCH_STORE_RECOVERY_EPOCH` (mandatory): a UTC timestamp label
 *   `E-YYYYMMDDTHHMMZ`. Changing it renews every object's generation once.
 *   Values only ever move forward; they are never reused or reverted.
 * - `RESEARCH_STORE_HOLD` (mandatory): exactly `off` to serve, `on` to close
 *   all Research while a recovery is in progress.
 * - `RESEARCH_STORE_RECOVERY_PLAN` (only during a recovery): one operator plan
 *   for one target object, as JSON.
 */
export interface RecoveryEnvironment {
	readonly RESEARCH_STORE_RECOVERY_EPOCH?: unknown;
	readonly RESEARCH_STORE_HOLD?: unknown;
	readonly RESEARCH_STORE_RECOVERY_PLAN?: unknown;
}

/** The jurisdiction of every deployed Research object (ADR-014). */
export const RECOVERY_JURISDICTION = 'eu';

/** Point-in-time recovery reaches back 30 days. */
export const RESTORE_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

export type RecoveryPhase = 'quiesce' | 'restore' | 'open' | 'cancel';

export type RestorePoint =
	| { readonly kind: 'time'; readonly at: number }
	| { readonly kind: 'bookmark'; readonly bookmark: string };

export interface RecoveryPlan {
	/** Operator-chosen label, logged; never an identity. */
	readonly id: string;
	/** The user's verified Access `sub`, exactly as issued. Never logged. */
	readonly target: string;
	readonly phase: RecoveryPhase;
	/** Present exactly for the `restore` phase. */
	readonly restorePoint?: RestorePoint;
}

export type RecoverySetting = 'epoch' | 'hold' | 'plan';

export type RecoveryConfiguration =
	| {
			readonly valid: true;
			readonly epoch: string;
			readonly hold: boolean;
			readonly plan: RecoveryPlan | undefined;
	  }
	| { readonly valid: false; readonly invalid: readonly RecoverySetting[] };

const EPOCH = /^E-[0-9]{8}T[0-9]{4}Z$/;
const PLAN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const BOOKMARK = /^[0-9A-Za-z-]{1,256}$/;
const UTC_INSTANT = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]{1,3})?)?Z$/;
const PHASES: readonly RecoveryPhase[] = ['quiesce', 'restore', 'open', 'cancel'];

/** Epoch labels compare lexically, which for this fixed format is chronological. */
export function isRecoveryEpoch(value: unknown): value is string {
	return typeof value === 'string' && EPOCH.test(value);
}

export function parseHold(value: unknown): boolean | undefined {
	if (value === 'off') {
		return false;
	}
	if (value === 'on') {
		return true;
	}
	return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseRestorePoint(plan: Record<string, unknown>): RestorePoint | undefined {
	const hasTime = 'restoreAt' in plan;
	const hasBookmark = 'restoreBookmark' in plan;
	if (hasTime === hasBookmark) {
		return undefined;
	}
	if (hasTime) {
		const value = plan.restoreAt;
		if (typeof value !== 'string' || !UTC_INSTANT.test(value)) {
			return undefined;
		}
		const at = Date.parse(value);
		return Number.isFinite(at) ? { kind: 'time', at } : undefined;
	}
	const bookmark = plan.restoreBookmark;
	return typeof bookmark === 'string' && BOOKMARK.test(bookmark)
		? { kind: 'bookmark', bookmark }
		: undefined;
}

/**
 * Parses the plan Secret. `undefined` means no recovery is in progress;
 * `'invalid'` means a plan exists but cannot be trusted. Unknown keys, a
 * restore point outside the `restore` phase and an unusable target identity
 * are all invalid.
 */
export function parseRecoveryPlan(raw: unknown): RecoveryPlan | undefined | 'invalid' {
	if (raw === undefined) {
		return undefined;
	}
	if (typeof raw !== 'string') {
		return 'invalid';
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return 'invalid';
	}
	if (!isRecord(parsed)) {
		return 'invalid';
	}
	const { plan: id, target, phase } = parsed;
	const allowed = new Set(['plan', 'target', 'phase', 'restoreAt', 'restoreBookmark']);
	if (
		Object.keys(parsed).some((key) => !allowed.has(key)) ||
		typeof id !== 'string' ||
		!PLAN_ID.test(id) ||
		getUserIdViolation(target) !== undefined ||
		!PHASES.includes(phase as RecoveryPhase)
	) {
		return 'invalid';
	}
	const base = { id, target: target as string, phase: phase as RecoveryPhase };
	if (phase !== 'restore') {
		return 'restoreAt' in parsed || 'restoreBookmark' in parsed ? 'invalid' : base;
	}
	const restorePoint = parseRestorePoint(parsed);
	return restorePoint === undefined ? 'invalid' : { ...base, restorePoint };
}

export function readRecoveryConfiguration(env: RecoveryEnvironment): RecoveryConfiguration {
	const epoch = env.RESEARCH_STORE_RECOVERY_EPOCH;
	const hold = parseHold(env.RESEARCH_STORE_HOLD);
	const plan = parseRecoveryPlan(env.RESEARCH_STORE_RECOVERY_PLAN);
	const invalid: RecoverySetting[] = [];
	if (!isRecoveryEpoch(epoch)) {
		invalid.push('epoch');
	}
	if (hold === undefined) {
		invalid.push('hold');
	}
	if (plan === 'invalid') {
		invalid.push('plan');
	}
	if (!isRecoveryEpoch(epoch) || hold === undefined || plan === 'invalid') {
		return { valid: false, invalid };
	}
	return { valid: true, epoch, hold, plan };
}

/** The identity facts an object knows about itself (`ctx.id`). */
export interface ObjectIdentity {
	readonly name?: string;
	readonly jurisdiction?: string;
}

/**
 * Whether this object is the plan's target: the object was addressed with
 * `idFromName(target)` in the expected jurisdiction. The object naming and the
 * jurisdiction are unchanged; nothing outside the object computes an ID.
 */
export function isRecoveryTarget(
	identity: ObjectIdentity,
	plan: RecoveryPlan,
	jurisdiction: string | undefined
): boolean {
	return (
		identity.name !== undefined &&
		identity.name === plan.target &&
		identity.jurisdiction === jurisdiction
	);
}
