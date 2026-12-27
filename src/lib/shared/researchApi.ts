import type { FiscalPeriod } from './fiscalPeriod';
import type {
	AppendReviewDraft,
	EditCurrentReviewDraft,
	ResearchErrorCode,
	ResearchSummary,
	ReviewDate,
	ReviewFrequency,
	ReviewType,
	ThesisStatus
} from './research';

/**
 * Client-safe transport types of the Research REST API (TASK-050). No server,
 * Cloudflare, SvelteKit or Svelte import: the browser may import these. The
 * pure `ResearchSummary` stays free of storage metadata; versions travel
 * beside it in explicit version objects.
 *
 * The authoritative description of every endpoint, status code and example is
 * `docs/development/research-api.md`.
 */

// ---------------------------------------------------------------------------
// Versions
// ---------------------------------------------------------------------------

/**
 * The user-wide version of the Research store. `generation` is an **opaque
 * recovery epoch**: compare it for equality only, never order it. A changed
 * generation means every cached summary, detail, cursor and pending retry
 * intent is obsolete and must be reloaded. `revision` is a per-user counter that
 * increases once per accepted mutation; it is only comparable within one
 * generation.
 */
export interface ResearchStoreVersionDto {
	readonly generation: string;
	readonly revision: number;
}

/** A symbol's version: the store version plus the symbol's own state revision (`0` while unassessed). */
export interface ResearchSymbolVersionDto extends ResearchStoreVersionDto {
	readonly symbolRevision: number;
}

// ---------------------------------------------------------------------------
// Reviews and preview context
// ---------------------------------------------------------------------------

/** A stored review as the API returns it. `effectivePlannedPeriod` is the plan snapshot recorded at write time. */
export interface ResearchReviewDto {
	readonly id: string;
	readonly createdAt: string;
	readonly reviewedAt: ReviewDate;
	readonly reviewType: ReviewType;
	readonly reportingPeriod?: FiscalPeriod;
	readonly thesisStatus: ThesisStatus;
	/** Resolved when the review was written; absent means no frequency was ever established. */
	readonly reviewFrequency?: ReviewFrequency;
	readonly nextReviewPeriodOverride?: FiscalPeriod;
	readonly monitoringFocus?: string;
	readonly comment?: string;
	readonly reassessmentTriggers?: string;
	readonly effectivePlannedPeriod?: FiscalPeriod;
	/** The mutation revision of this review's last change. Informational; never a precondition. */
	readonly lastModifiedRevision: number;
}

/**
 * The scheduling-only projection of a review (no free text, no snapshot):
 * everything the shared pure lifecycle needs to order a review and derive the
 * anchor.
 */
export interface ResearchSchedulingReviewDto {
	readonly id: string;
	readonly createdAt: string;
	readonly reviewedAt: ReviewDate;
	readonly reviewType: ReviewType;
	readonly reportingPeriod?: FiscalPeriod;
	readonly thesisStatus: ThesisStatus;
	readonly reviewFrequency?: ReviewFrequency;
	readonly nextReviewPeriodOverride?: FiscalPeriod;
}

/**
 * The smallest context that makes a non-authoritative preview of an append or
 * of a correction of the current review exact, without loading history:
 *
 * - `alternativeCurrent` — the review that would become current if the current
 *   review were set aside (absent when it is the only review);
 * - `alternativeAnchor` — the earnings anchor that would remain if the current
 *   review stopped contributing (absent when no other review is an EARNINGS
 *   review with a period).
 *
 * Together with `currentReview` and `summary.reviewCount` they are sufficient
 * for `previewAppendReview` and `previewCurrentReviewCorrection`
 * (`researchPreview.ts`), which run the shared lifecycle over them. The preview
 * is **not authoritative**; the server recomputes against current storage.
 */
export interface ResearchPreviewContextDto {
	readonly alternativeCurrent?: ResearchSchedulingReviewDto;
	readonly alternativeAnchor?: ResearchSchedulingReviewDto;
}

// ---------------------------------------------------------------------------
// Responses
// ---------------------------------------------------------------------------

export interface ResearchAssessedDetailDto {
	readonly assessed: true;
	readonly symbol: string;
	readonly version: ResearchSymbolVersionDto;
	readonly summary: ResearchSummary;
	readonly currentReview: ResearchReviewDto;
	readonly previewContext: ResearchPreviewContextDto;
}

/** Confirmed absence of Research for the symbol (HTTP 200, never 404). `version.symbolRevision` is `0`. */
export interface ResearchUnassessedDetailDto {
	readonly assessed: false;
	readonly symbol: string;
	readonly version: ResearchSymbolVersionDto;
}

export type ResearchDetailResponse = ResearchAssessedDetailDto | ResearchUnassessedDetailDto;

export type ResearchSummaryUnavailableReason = 'INVALID_SYMBOL';

/**
 * One entry per stored Watchlist membership, in stored order. `symbol` is the
 * symbol exactly as stored in the Watchlist (it may be a legacy, non-canonical
 * form); `researchSymbol` is the canonical Research identity it was looked up
 * under. Two stored forms of one stock (`aapl`, `AAPL`) are two entries that
 * share one lookup and one summary.
 *
 * `UNAVAILABLE` is never "Not assessed": the symbol could not be looked up.
 */
export type ResearchSummaryEntryDto =
	| {
			readonly status: 'ASSESSED';
			readonly symbol: string;
			readonly researchSymbol: string;
			readonly symbolRevision: number;
			readonly summary: ResearchSummary;
	  }
	| {
			/** Confirmed by an authoritative read: the symbol has no Research. */
			readonly status: 'NOT_ASSESSED';
			readonly symbol: string;
			readonly researchSymbol: string;
	  }
	| {
			readonly status: 'UNAVAILABLE';
			readonly symbol: string;
			readonly reason: ResearchSummaryUnavailableReason;
	  };

export interface ResearchSummariesResponse {
	readonly watchlistId: string;
	/** Present on every successful response, including an empty Watchlist: use it to discard stale responses. */
	readonly version: ResearchStoreVersionDto;
	readonly entries: readonly ResearchSummaryEntryDto[];
	/**
	 * `true` when the stored Watchlist holds more symbols than the capacity
	 * policy allows (a legacy over-capacity document). `entries` then covers
	 * the first 1,000 stored symbols only; a symbol without an entry is
	 * **unknown**, never Not assessed.
	 */
	readonly membershipTruncated: boolean;
}

export interface ResearchHistoryResponse {
	readonly symbol: string;
	readonly version: ResearchSymbolVersionDto;
	/**
	 * `true` when the supplied cursor belongs to an earlier state of this symbol
	 * (same generation). `reviews` is then empty and there is no `nextCursor`:
	 * discard the loaded pages and reload from the first page.
	 */
	readonly historyChanged: boolean;
	readonly reviews: readonly ResearchReviewDto[];
	/** Present only when more reviews follow. Opaque; at most 256 characters. */
	readonly nextCursor?: string;
}

export interface ResearchMutationResponse {
	/** `true` when a recognized retry returned the current state without writing. */
	readonly replayed: boolean;
	/** The affected review as it is stored now. */
	readonly review: ResearchReviewDto;
	/** The authoritative state of the symbol after the mutation (or replay). */
	readonly detail: ResearchAssessedDetailDto;
}

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

/**
 * `POST /api/research/{symbol}/reviews`. The review fields are the pure
 * `AppendReviewDraft`: omit `reviewFrequency` to inherit, send `null` for
 * "no frequency"; omit `nextReviewPeriodOverride` for the lifecycle default,
 * send `null` to clear. `expectedSymbolRevision` is optional (omit it so
 * independent appends can both succeed); when present it is enforced atomically.
 */
export type AppendResearchReviewRequest = AppendReviewDraft & {
	readonly retryKey: string;
	readonly expectedGeneration: string;
	readonly expectedSymbolRevision?: number;
};

/**
 * `PUT /api/research/{symbol}/reviews/{reviewId}`: a full-representation
 * correction. Both three-state fields and `expectedSymbolRevision` are
 * mandatory; echo the existing value to preserve it.
 */
export type EditResearchReviewRequest = EditCurrentReviewDraft & {
	readonly retryKey: string;
	readonly expectedGeneration: string;
	readonly expectedSymbolRevision: number;
};

// ---------------------------------------------------------------------------
// Error details
// ---------------------------------------------------------------------------

/** Closed vocabulary of per-field reasons. Messages never echo request values. */
export type ResearchFieldErrorReason =
	| ResearchErrorCode
	| 'INVALID_GENERATION'
	| 'INVALID_REVISION'
	| 'INVALID_RETRY_KEY'
	/** The review date is later than the current UTC date plus one day (O10b). */
	| 'DATE_IN_FUTURE';

export interface ResearchFieldErrorDto {
	/** Dotted path of the request field, e.g. `reviewedAt` or `reportingPeriod.fiscalYear`. */
	readonly field: string;
	readonly reason: ResearchFieldErrorReason;
}

/** Details of `INVALID_RESEARCH_REVIEW`. */
export interface ResearchValidationDetails {
	readonly fields: readonly ResearchFieldErrorDto[];
}

/**
 * Details of a version conflict: the **current** version of the requesting
 * user's own store, so the client can reload and retry with fresh
 * preconditions. `symbolRevision` is absent for a generation mismatch (the
 * symbol was not read).
 */
export interface ResearchConflictDetails {
	readonly current: {
		readonly generation: string;
		readonly revision: number;
		readonly symbolRevision?: number;
	};
}

export type ApiErrorDetails = ResearchValidationDetails | ResearchConflictDetails;
