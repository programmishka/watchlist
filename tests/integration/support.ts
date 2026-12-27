import { env } from 'cloudflare:workers';
import { runInDurableObject } from 'cloudflare:test';
import { expect } from 'vitest';
import type {
	AppendReviewCommand,
	AssessedResearchDetail,
	EditCurrentReviewCommand,
	ResearchMutationResult,
	StoreOutcome
} from '../../src/lib/server/research/researchStoreContract';
import type { AppendReviewDraft, EditCurrentReviewDraft } from '../../src/lib/shared/research';
import { checkIntegrity } from '../../src/research-store/integrity';
import type { ResearchStoreLimits } from '../../src/research-store/limits';
import type { ResearchStore } from '../../src/research-store/ResearchStore';
import type { TunableResearchStore } from './worker';

const bindings = env as unknown as Cloudflare.Env;

let counter = 0;
/** A unique synthetic user name per call; every user is a separate Durable Object. */
export const freshUser = (prefix = 'user') => `${prefix}-${Date.now()}-${counter++}`;

export const storeFor = (user: string): DurableObjectStub<ResearchStore> =>
	bindings.RESEARCH_STORE.get(bindings.RESEARCH_STORE.idFromName(user));

export const tunableStoreFor = (user: string): DurableObjectStub<TunableResearchStore> =>
	bindings.TUNABLE_RESEARCH_STORE.get(bindings.TUNABLE_RESEARCH_STORE.idFromName(user));

export const namespaces = bindings;

export function ok<T>(outcome: StoreOutcome<T>): T {
	expect(outcome.status).toBe('ok');
	if (outcome.status !== 'ok') {
		throw new Error(`expected ok, got ${JSON.stringify(outcome)}`);
	}
	return outcome.value;
}

export function rejection(outcome: StoreOutcome<unknown>) {
	expect(outcome.status).toBe('rejected');
	if (outcome.status !== 'rejected') {
		throw new Error(`expected rejected, got ${JSON.stringify(outcome)}`);
	}
	return outcome.rejection;
}

type Store = Pick<ResearchStore, 'getDetail' | 'appendReview' | 'editCurrentReview'>;

export async function generationOf(store: Store): Promise<string> {
	return ok(await store.getDetail('AAPL')).generation;
}

let sequence = 0;
export const nextId = (prefix = 'rev') => `${prefix}-${sequence++}`;

/** Deterministic, strictly increasing creation instants. */
export const instant = (n: number) =>
	new Date(Date.UTC(2026, 0, 1, 0, 0, 0) + n * 1000).toISOString();

export const earnings = (
	reviewedAt: string,
	fiscalYear: number,
	period: 'Q1' | 'Q2' | 'Q3' | 'Q4' | 'H1' | 'H2' | 'FY',
	extra: Partial<AppendReviewDraft> = {}
): AppendReviewDraft => ({
	reviewedAt,
	reviewType: 'EARNINGS',
	reportingPeriod: { fiscalYear, period },
	thesisStatus: 'INTACT',
	...extra
});

export const eventDriven = (
	reviewedAt: string,
	extra: Partial<AppendReviewDraft> = {}
): AppendReviewDraft => ({
	reviewedAt,
	reviewType: 'EVENT_DRIVEN',
	thesisStatus: 'INTACT',
	...extra
});

export function appendCommand(
	generation: string,
	overrides: Partial<AppendReviewCommand> = {}
): AppendReviewCommand {
	const n = sequence++;
	return {
		symbol: 'AAPL',
		expectedGeneration: generation,
		retryKey: `key-${n}`,
		reviewId: `rev-${n}`,
		createdAt: instant(n),
		draft: earnings('2026-01-15', 2025, 'Q4', { reviewFrequency: 'QUARTERLY' }),
		...overrides
	};
}

export function editCommand(
	generation: string,
	detail: Pick<AssessedResearchDetail, 'symbolRevision' | 'currentReview'>,
	overrides: Omit<Partial<EditCurrentReviewCommand>, 'draft'> & {
		draft?: Partial<EditCurrentReviewDraft>;
	} = {}
): EditCurrentReviewCommand {
	const { draft, ...rest } = overrides;
	const current = detail.currentReview.review;
	return {
		symbol: 'AAPL',
		reviewId: current.id,
		expectedGeneration: generation,
		expectedSymbolRevision: detail.symbolRevision,
		retryKey: `edit-${sequence++}`,
		draft: {
			reviewedAt: current.reviewedAt,
			reviewType: current.reviewType,
			...(current.reportingPeriod && { reportingPeriod: current.reportingPeriod }),
			thesisStatus: current.thesisStatus,
			reviewFrequency: current.reviewFrequency ?? null,
			nextReviewPeriodOverride: current.nextReviewPeriodOverride ?? null,
			...(current.monitoringFocus && { monitoringFocus: current.monitoringFocus }),
			...(current.comment && { comment: current.comment }),
			...(current.reassessmentTriggers && { reassessmentTriggers: current.reassessmentTriggers }),
			...draft
		},
		...rest
	};
}

export async function appendOk(
	store: Store,
	generation: string,
	overrides: Partial<AppendReviewCommand> = {}
): Promise<ResearchMutationResult> {
	return ok(await store.appendReview(appendCommand(generation, overrides)));
}

// ---------------------------------------------------------------------------
// Inspection helpers (run inside the Durable Object via runInDurableObject)
// ---------------------------------------------------------------------------

type AnyStore = DurableObjectStub<ResearchStore> | DurableObjectStub<TunableResearchStore>;

/** Every row of every Research table, in a stable order: the oracle for "nothing changed" and "everything rolled back". */
export async function dumpTables(store: AnyStore) {
	return runInDurableObject(store as DurableObjectStub<ResearchStore>, (_instance, state) => {
		const sql = state.storage.sql;
		return {
			store_state: sql.exec('SELECT * FROM store_state').toArray(),
			review: sql.exec('SELECT * FROM review ORDER BY symbol, id').toArray(),
			symbol_summary: sql.exec('SELECT * FROM symbol_summary ORDER BY symbol').toArray(),
			meta: sql.exec('SELECT * FROM meta ORDER BY key').toArray(),
			databaseSize: sql.databaseSize
		};
	});
}

/** Recomputes every maintained value from stored history and returns the disagreements (empty = consistent). */
export async function integrityProblems(store: AnyStore): Promise<string[]> {
	return runInDurableObject(store as DurableObjectStub<ResearchStore>, (_instance, state) =>
		checkIntegrity(state.storage)
	);
}

export async function tune(
	store: DurableObjectStub<TunableResearchStore>,
	limits: Partial<ResearchStoreLimits>
): Promise<void> {
	await runInDurableObject(store, (instance) => {
		instance.tuning.limits = { ...instance.tuning.limits, ...limits };
	});
}

export async function databaseSizeOf(store: AnyStore): Promise<number> {
	return runInDurableObject(
		store as DurableObjectStub<ResearchStore>,
		(_instance, state) => state.storage.sql.databaseSize
	);
}
