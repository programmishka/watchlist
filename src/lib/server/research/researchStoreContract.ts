import type {
	AppendReviewDraft,
	EditCurrentReviewDraft,
	ResearchError,
	ResearchReviewRecord,
	ResearchSummary
} from '../../shared/research';

/**
 * Application-owned contract of the Research store (TASK-049, ADR-013,
 * ADR-015). It is implemented by the Durable Object in the separate storage
 * Worker (`src/research-store/`) and consumed through the
 * `ResearchRepository` adapter. It contains plain data types and a few pure
 * validators only: no Cloudflare binding, RPC stub, SQL or SvelteKit import.
 *
 * Everything crossing the Worker boundary is structured-cloneable data.
 * Expected failures are **typed outcomes**; thrown errors are reserved for
 * infrastructure failures and are mapped to a generic `PERSISTENCE_ERROR` by
 * the adapter. Storage metadata (generation, revisions) never enters the pure
 * domain types: it wraps them (`VersionedReview`).
 *
 * Evolution rule: RPC changes are additive (new optional input fields, new
 * output fields, new methods), so an older application version keeps working
 * while a newer storage Worker is rolling out. Removing or repurposing a
 * field, method or outcome code is a breaking change and needs a new method.
 */

// ---------------------------------------------------------------------------
// Opaque and bounded identifiers
// ---------------------------------------------------------------------------

/**
 * Client-generated retry key (ADR-015): 1–64 ASCII letters, digits,
 * underscore or hyphen. UUIDs qualify.
 */
export const RETRY_KEY_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * The storage generation is an opaque, randomly generated recovery epoch
 * (16 random bytes, base64url: 22 characters today). Clients must treat it as
 * an opaque string: it is compared for equality only and is **not** ordered.
 * The accepted shape is deliberately wider than today's output so a later
 * format change stays additive.
 */
export const GENERATION_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

export function isValidRetryKey(value: unknown): value is string {
	return typeof value === 'string' && RETRY_KEY_PATTERN.test(value);
}

export function isValidGeneration(value: unknown): value is string {
	return typeof value === 'string' && GENERATION_PATTERN.test(value);
}

/** A mutation revision: a non-negative safe integer. */
export function isValidRevision(value: unknown): value is number {
	return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/** Maximum number of symbols in one batch summary read. */
export const MAX_SUMMARY_BATCH_SYMBOLS = 1000;
/** Maximum length of a history cursor. */
export const MAX_HISTORY_CURSOR_LENGTH = 256;

// ---------------------------------------------------------------------------
// Versions
// ---------------------------------------------------------------------------

/**
 * The user-wide version of the store: the storage generation (a recovery
 * epoch, opaque) plus the mutation revision (a per-user counter that
 * increases exactly once per accepted content mutation). A bare revision does
 * not identify a state across a restore; the pair does.
 */
export interface ResearchStoreVersion {
	readonly generation: string;
	readonly revision: number;
}

/** A symbol's state revision: the mutation revision of its last accepted change; `0` while unassessed. */
export interface SymbolVersion extends ResearchStoreVersion {
	readonly symbolRevision: number;
}

/** A review together with storage metadata that never enters the domain. */
export interface VersionedReview {
	readonly review: ResearchReviewRecord;
	/** The mutation revision at which this review last changed (informational; not a precondition). */
	readonly lastModifiedRevision: number;
}

/** The fields scheduling needs, enough to re-run the shared pure functions. */
export type SchedulingReview = Pick<
	ResearchReviewRecord,
	| 'id'
	| 'createdAt'
	| 'reviewedAt'
	| 'reviewType'
	| 'reportingPeriod'
	| 'thesisStatus'
	| 'reviewFrequency'
	| 'nextReviewPeriodOverride'
>;

/**
 * What a client needs to preview a correction of the current review without
 * loading the whole history: the review that would become current, and the
 * review that would remain the earnings anchor, if the current review were
 * removed from the comparison. Both are derived by the shared pure functions
 * and maintained transactionally. The public DTO is `ResearchPreviewContextDto` (TASK-050).
 */
export interface CorrectionContext {
	readonly alternativeCurrent?: SchedulingReview;
	readonly alternativeAnchor?: SchedulingReview;
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

export interface VersionedResearchSummary {
	readonly summary: ResearchSummary;
	readonly symbolRevision: number;
}

/**
 * Summaries of the requested symbols. A requested symbol that is absent from
 * `summaries` is *confirmed* unassessed by this authoritative read; an
 * infrastructure failure is never reported this way (it is thrown instead).
 */
export interface ResearchSummariesResult extends ResearchStoreVersion {
	readonly summaries: readonly VersionedResearchSummary[];
}

export interface AssessedResearchDetail extends SymbolVersion {
	readonly assessed: true;
	readonly symbol: string;
	readonly summary: ResearchSummary;
	readonly currentReview: VersionedReview;
	readonly correctionContext: CorrectionContext;
}

/** Confirmed absence of Research for the symbol. `symbolRevision` is `0`. */
export interface UnassessedResearchDetail extends SymbolVersion {
	readonly assessed: false;
	readonly symbol: string;
}

export type ResearchDetail = AssessedResearchDetail | UnassessedResearchDetail;

export interface ResearchHistoryRequest {
	readonly symbol: string;
	/** Default 20, maximum 25. */
	readonly limit?: number;
	/** Opaque cursor from a previous page of the same symbol and generation. At most 256 characters. */
	readonly cursor?: string;
}

/**
 * One page of history in the order `(reviewedAt DESC, createdAt DESC, id DESC)`.
 * Pagination is **not a snapshot**: see `HISTORY_CHANGED`.
 */
export interface ResearchHistoryPage extends SymbolVersion {
	readonly symbol: string;
	readonly reviews: readonly VersionedReview[];
	/** Present only when more reviews follow. */
	readonly nextCursor?: string;
}

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

export interface AppendReviewCommand {
	readonly symbol: string;
	/** From an authoritative detail or summary read, including a confirmed empty state. */
	readonly expectedGeneration: string;
	/** Optional. When supplied it is enforced atomically; omit it so independent appends can both succeed. */
	readonly expectedSymbolRevision?: number;
	readonly retryKey: string;
	/** Server-generated identity and creation instant. They are not part of the retry intent. */
	readonly reviewId: string;
	readonly createdAt: string;
	readonly draft: AppendReviewDraft;
}

export interface EditCurrentReviewCommand {
	readonly symbol: string;
	readonly reviewId: string;
	readonly expectedGeneration: string;
	/** Mandatory: the symbol's state revision the correction was based on. */
	readonly expectedSymbolRevision: number;
	readonly retryKey: string;
	readonly draft: EditCurrentReviewDraft;
}

export interface ResearchMutationResult {
	/** `true` when a recognized retry returned the current state without writing. */
	readonly replayed: boolean;
	/** The affected review as it is now stored. */
	readonly review: VersionedReview;
	/** The authoritative state of the symbol after the mutation (or replay). */
	readonly detail: AssessedResearchDetail;
}

// ---------------------------------------------------------------------------
// Typed outcomes
// ---------------------------------------------------------------------------

export type StoreInputErrorCode =
	| 'INVALID_GENERATION'
	| 'INVALID_REVISION'
	| 'INVALID_RETRY_KEY'
	| 'INVALID_LIMIT'
	| 'TOO_MANY_SYMBOLS'
	| 'INVALID_COMMAND';

export interface StoreInputError {
	readonly field: string;
	readonly code: StoreInputErrorCode | ResearchError['code'];
}

export type StoreRejection =
	/** The caller's generation is not the current one. Nothing was read for or written to the symbol. */
	| { readonly code: 'GENERATION_MISMATCH'; readonly current: ResearchStoreVersion }
	/** The symbol's state revision differs from the expected one. Nothing was written. */
	| { readonly code: 'REVISION_CONFLICT'; readonly current: SymbolVersion }
	/** The edit target does not exist for the symbol (revision matched). */
	| { readonly code: 'REVIEW_NOT_FOUND'; readonly current: SymbolVersion }
	/** The edit target exists but is not the current review; historical reviews are immutable. */
	| { readonly code: 'REVIEW_NOT_CURRENT'; readonly current: SymbolVersion }
	/** The same retry key was recognized with a different intent. */
	| { readonly code: 'RETRY_KEY_REUSED' }
	| { readonly code: 'REVIEW_LIMIT_REACHED' }
	| { readonly code: 'SYMBOL_LIMIT_REACHED' }
	/** The actual post-mutation database size would exceed the storage budget. Everything was rolled back. */
	| { readonly code: 'STORAGE_BUDGET_EXCEEDED' }
	/** The mutation counter reached the largest safe integer; it never wraps. */
	| { readonly code: 'REVISION_EXHAUSTED' }
	/** Malformed, over-long or wrong-symbol history cursor. */
	| { readonly code: 'INVALID_CURSOR' }
	/** The cursor belongs to an earlier state of the symbol in the same generation. Reload from the first page. */
	| { readonly code: 'HISTORY_CHANGED'; readonly current: SymbolVersion };

export type StoreOutcome<T> =
	| { readonly status: 'ok'; readonly value: T }
	| { readonly status: 'invalid'; readonly errors: readonly StoreInputError[] }
	| { readonly status: 'rejected'; readonly rejection: StoreRejection };

/**
 * The operations of one user's Research object. The Durable Object
 * implements this per user; the object identity *is* the user, so no method
 * takes a user ID.
 */
export interface ResearchStoreOperations {
	getSummaries(symbols: readonly string[]): Promise<StoreOutcome<ResearchSummariesResult>>;
	getDetail(symbol: string): Promise<StoreOutcome<ResearchDetail>>;
	getHistory(request: ResearchHistoryRequest): Promise<StoreOutcome<ResearchHistoryPage>>;
	appendReview(command: AppendReviewCommand): Promise<StoreOutcome<ResearchMutationResult>>;
	editCurrentReview(
		command: EditCurrentReviewCommand
	): Promise<StoreOutcome<ResearchMutationResult>>;
}
