import type { FiscalPeriod } from './fiscalPeriod';

/**
 * Pure Stock Research domain types (TASK-048). No Svelte, HTTP, KV, SQL,
 * Durable Object, provider, or server-only imports; no storage or transport
 * metadata (revision, sequence, retry IDs/hashes) ever enters this module.
 *
 * Research identity is the authenticated user plus a canonical stock symbol,
 * independent of Watchlist membership. No Watchlist ID, price, currency,
 * Target Price, investment factor, or savings amount belongs to a review.
 * Identity enforcement is the responsibility of later layers.
 */

export const REVIEW_TYPES = ['EARNINGS', 'EVENT_DRIVEN'] as const;
export type ReviewType = (typeof REVIEW_TYPES)[number];

/**
 * `NOT_ASSESSED` is deliberately absent: it is derived from a *confirmed*
 * absence of reviews and is never a stored thesis.
 */
export const THESIS_STATUSES = ['INTACT', 'UNDER_OBSERVATION', 'AT_RISK'] as const;
export type ThesisStatus = (typeof THESIS_STATUSES)[number];

export const REVIEW_FREQUENCIES = ['ANNUALLY', 'SEMI_ANNUALLY', 'QUARTERLY'] as const;
export type ReviewFrequency = (typeof REVIEW_FREQUENCIES)[number];

/** Date-only `YYYY-MM-DD`; never a `Date`, never converted through a timezone. */
export type ReviewDate = string;

// ---------------------------------------------------------------------------
// Limits (§8). The capacity and pagination values are *policy constants*
// only: atomic enforcement against authoritative storage belongs to TASK-049.
// ---------------------------------------------------------------------------

/** UTF-16 code units, measured after normalization. */
export const MAX_MONITORING_FOCUS_LENGTH = 250;
/** UTF-16 code units, measured after line-ending normalization and trimming. */
export const MAX_REVIEW_COMMENT_LENGTH = 1000;
/** UTF-16 code units of the *normalized* (`URL.href`) value, not of the raw input. */
export const MAX_SOURCE_URL_LENGTH = 2048;
/**
 * Defensive bound on the raw Source URL string handed to the URL parser. It
 * equals the future 8 KiB research transport cap (one UTF-16 code unit is at
 * least one byte), so it can never reject anything the transport would have
 * admitted, yet it keeps this pure validator bounded on its own.
 */
export const MAX_SOURCE_URL_INPUT_LENGTH = 8192;

export const MAX_REVIEWS_PER_SYMBOL = 200;
export const MAX_RESEARCHED_SYMBOLS_PER_USER = 1000;
export const HISTORY_PAGE_SIZE_DEFAULT = 20;
export const HISTORY_PAGE_SIZE_MAX = 25;

// ---------------------------------------------------------------------------
// Resolved review types (what a history contains)
// ---------------------------------------------------------------------------

/**
 * The business content of one review. `reviewFrequency` and
 * `nextReviewPeriodOverride` are the **resolved** values stored on this
 * review: omission/inheritance was settled when the review was constructed,
 * so no later derivation ever has to search older reviews for them.
 */
export interface ResearchReviewCore {
	readonly reviewedAt: ReviewDate;
	readonly reviewType: ReviewType;
	/** Required for EARNINGS. For EVENT_DRIVEN it is contextual only and never feeds the anchor. */
	readonly reportingPeriod?: FiscalPeriod;
	readonly thesisStatus: ThesisStatus;
	/** Resolved when the review was constructed; `undefined` means no frequency was ever established. */
	readonly reviewFrequency?: ReviewFrequency;
	readonly nextReviewPeriodOverride?: FiscalPeriod;
	readonly monitoringFocus?: string;
	readonly comment?: string;
	readonly sourceUrl?: string;
}

/** The minimum a pure function needs to establish a deterministic total order. */
export interface IdentifiedResearchReview extends ResearchReviewCore {
	readonly id: string;
	/** Canonical ISO-8601 UTC instant (`Date.prototype.toISOString()` form). Injected, never read from a clock. */
	readonly createdAt: string;
}

/**
 * A review as the lifecycle produces it: identified, plus the business
 * snapshot of the live plan immediately after this review was created or
 * last corrected (R5). The snapshot is a *record*, never an input to current
 * scheduling, and is unrelated to storage revision metadata.
 */
export interface ResearchReviewRecord extends IdentifiedResearchReview {
	readonly effectivePlannedPeriod?: FiscalPeriod;
}

// ---------------------------------------------------------------------------
// Draft / command types (what a caller asks for)
// ---------------------------------------------------------------------------

export interface ReviewDraftFields {
	readonly reviewedAt: ReviewDate;
	readonly reviewType: ReviewType;
	readonly reportingPeriod?: FiscalPeriod;
	readonly thesisStatus: ThesisStatus;
	readonly monitoringFocus?: string;
	readonly comment?: string;
	readonly sourceUrl?: string;
}

/**
 * Append command. Three-state fields:
 *
 * - `reviewFrequency`: omitted → inherit from the chronological predecessor;
 *   `null` → explicitly no frequency; value → set.
 * - `nextReviewPeriodOverride`: omitted → lifecycle default (T1–T3);
 *   `null` → explicitly clear; period → set.
 */
export interface AppendReviewDraft extends ReviewDraftFields {
	readonly reviewFrequency?: ReviewFrequency | null;
	readonly nextReviewPeriodOverride?: FiscalPeriod | null;
}

/**
 * Edit-current command: a full-representation correction. Both three-state
 * fields must state their intent explicitly (`null` or a value); a caller
 * that wants to preserve the existing value sends it back unchanged.
 */
export interface EditCurrentReviewDraft extends ReviewDraftFields {
	readonly reviewFrequency: ReviewFrequency | null;
	readonly nextReviewPeriodOverride: FiscalPeriod | null;
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

export type NextReviewPeriodSource = 'automatic' | 'override';

/**
 * Pure domain summary. Carries no storage revision: a `VersionedResearchSummary`
 * belongs to a later storage/transport boundary and is never fabricated here.
 */
export interface ResearchSummary {
	readonly symbol: string;
	readonly thesisStatus: ThesisStatus;
	/** The current review's resolved frequency. */
	readonly reviewFrequency?: ReviewFrequency;
	readonly lastFundamentalReviewDate: ReviewDate;
	/** The earnings anchor, with its original stored period label. */
	readonly lastReviewedEarningsPeriod?: FiscalPeriod;
	readonly nextReviewPeriod?: FiscalPeriod;
	readonly nextReviewPeriodSource?: NextReviewPeriodSource;
	readonly currentReviewId: string;
	readonly reviewCount: number;
}

// ---------------------------------------------------------------------------
// Typed results
// ---------------------------------------------------------------------------

export type ResearchErrorCode =
	| 'REQUIRED'
	| 'INVALID_TYPE'
	| 'INVALID_ENUM'
	| 'INVALID_FISCAL_YEAR'
	| 'INVALID_FISCAL_PERIOD'
	| 'REPORTING_PERIOD_REQUIRED'
	| 'INVALID_DATE'
	| 'TOO_LONG'
	| 'MALFORMED_UNICODE'
	| 'CONTROL_CHARACTER'
	| 'INVALID_URL'
	| 'URL_SCHEME_NOT_ALLOWED'
	| 'URL_CREDENTIALS_NOT_ALLOWED'
	| 'URL_UNSAFE_CHARACTER'
	| 'INVALID_SYMBOL'
	| 'INVALID_REVIEW_ID'
	| 'INVALID_CREATED_AT'
	| 'DUPLICATE_REVIEW_ID'
	| 'REVIEW_NOT_FOUND'
	| 'REVIEW_NOT_CURRENT';

/** Machine-readable only: user-facing wording belongs to the API/UI layer. */
export interface ResearchError {
	/** Dotted field path, e.g. `reviewedAt` or `reportingPeriod.fiscalYear`. */
	readonly field: string;
	readonly code: ResearchErrorCode;
}

export type ResearchResult<T> =
	| { readonly ok: true; readonly value: T }
	| { readonly ok: false; readonly errors: readonly ResearchError[] };
