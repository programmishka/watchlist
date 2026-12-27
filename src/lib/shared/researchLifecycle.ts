import { copyFiscalPeriod, type FiscalPeriod } from './fiscalPeriod';
import type {
	AppendReviewDraft,
	EditCurrentReviewDraft,
	IdentifiedResearchReview,
	ResearchError,
	ResearchResult,
	ResearchReviewRecord,
	ResearchSummary,
	ReviewDraftFields,
	ReviewFrequency
} from './research';
import { compareReviewOrder, deriveResearchSummary, selectCurrentReview } from './researchSummary';
import {
	validateAppendReviewDraft,
	validateCreatedAt,
	validateEditCurrentReviewDraft,
	validateResearchSymbol,
	validateReviewId
} from './researchValidation';

/**
 * Pure review lifecycle (TASK-048): the two V4 write intents — **append** a
 * new review and **edit the current review** — as deterministic transitions
 * over a symbol's complete history. This is the single implementation of the
 * lifecycle rules; the future transactional store and the client preview must
 * reuse it rather than re-implement it in SQL or UI code.
 *
 * Out of scope on purpose: storage, concurrency, revision/idempotency checks,
 * capacity enforcement, and the future-date clock policy. Identity (`id`) and
 * the creation instant (`createdAt`) are **injected** by the caller; nothing
 * here reads a clock or generates a random value. Inputs are never mutated;
 * untouched existing reviews are returned by reference, unchanged.
 *
 * ## Resolved frequency (supersedes Revision 2 R4.3 / R4.2 T7's lookup)
 *
 * A review's frequency is resolved **when the review is constructed** and
 * stored on it; the current review alone is authoritative for the live
 * frequency (see `researchSummary.ts`). Derivation never searches older
 * reviews.
 *
 * - Append, draft `reviewFrequency` omitted → the chronological predecessor's
 *   resolved frequency (the previous current review, for a new current
 *   review; the immediately preceding review, for a backdated one); none if
 *   there is no predecessor. `null` → explicitly none. A value → that value.
 * - Edit current: the draft must state `null` or a value (the UI echoes the
 *   existing one to preserve it). If the edit demotes the current review, the
 *   newly selected current review supplies its own stored frequency.
 *
 * ## Override transitions (R4.2 T1–T11)
 *
 * New *current* review, draft override omitted:
 * EARNINGS clears the previous override (T1); EVENT_DRIVEN inherits the
 * previous current review's override only when the resolved frequency is
 * unchanged (T2), otherwise clears it (T3). An explicit period sets it and an
 * explicit `null` clears it (T4/T5). A *non-current* append never touches the
 * current review's override, thesis or frequency (T7); its own explicit
 * override is kept as history only. Overrides are never rejected for being at
 * the same or an earlier checkpoint than the automatic result (T9/T10) — see
 * `compareOverrideToAutomatic`.
 *
 * ## Snapshots (R5)
 *
 * `effectivePlannedPeriod` on the appended/corrected review records the live
 * plan *immediately after* that mutation (for a backdated append: the plan
 * derived from the unchanged current review, not an invented forecast). No
 * other review's snapshot is ever rewritten, and snapshots are never an input
 * to derivation.
 */

export interface AppendReviewInput {
	readonly symbol: string;
	/** The symbol's complete history, previously produced by this lifecycle. */
	readonly reviews: readonly ResearchReviewRecord[];
	readonly draft: AppendReviewDraft;
	/** Caller-supplied identity (e.g. a server-generated UUID). */
	readonly id: string;
	/** Caller-supplied canonical ISO-8601 UTC instant. */
	readonly createdAt: string;
}

export interface EditCurrentReviewInput {
	readonly symbol: string;
	readonly reviews: readonly ResearchReviewRecord[];
	/** Must identify the current review; any other review is immutable. */
	readonly reviewId: string;
	readonly draft: EditCurrentReviewDraft;
}

export interface ReviewMutation {
	/** The complete resulting history: input order preserved; an append is added last. */
	readonly reviews: readonly ResearchReviewRecord[];
	/** The appended or corrected review, including its new plan snapshot. */
	readonly review: ResearchReviewRecord;
	/** The live summary derived from the complete resulting history. */
	readonly summary: ResearchSummary;
}

function failWith(errors: readonly ResearchError[]): ResearchResult<never> {
	return { ok: false, errors };
}

function collectErrors<T>(result: ResearchResult<T>, errors: ResearchError[]): T | undefined {
	if (result.ok) {
		return result.value;
	}
	errors.push(...result.errors);
	return undefined;
}

/** Assembles a review, omitting absent optional keys so equality stays exact. */
function buildReview(
	id: string,
	createdAt: string,
	fields: ReviewDraftFields,
	reviewFrequency: ReviewFrequency | undefined,
	nextReviewPeriodOverride: FiscalPeriod | undefined,
	effectivePlannedPeriod: FiscalPeriod | undefined
): ResearchReviewRecord {
	return {
		id,
		createdAt,
		reviewedAt: fields.reviewedAt,
		reviewType: fields.reviewType,
		thesisStatus: fields.thesisStatus,
		...(fields.reportingPeriod !== undefined && {
			reportingPeriod: copyFiscalPeriod(fields.reportingPeriod)
		}),
		...(reviewFrequency !== undefined && { reviewFrequency }),
		...(nextReviewPeriodOverride !== undefined && {
			nextReviewPeriodOverride: copyFiscalPeriod(nextReviewPeriodOverride)
		}),
		...(fields.monitoringFocus !== undefined && { monitoringFocus: fields.monitoringFocus }),
		...(fields.comment !== undefined && { comment: fields.comment }),
		...(fields.reassessmentTriggers !== undefined && {
			reassessmentTriggers: fields.reassessmentTriggers
		}),
		...(effectivePlannedPeriod !== undefined && {
			effectivePlannedPeriod: copyFiscalPeriod(effectivePlannedPeriod)
		})
	};
}

/** The greatest existing review that orders strictly before `candidate`. */
function chronologicalPredecessor(
	reviews: readonly ResearchReviewRecord[],
	candidate: IdentifiedResearchReview
): ResearchReviewRecord | undefined {
	let predecessor: ResearchReviewRecord | undefined;
	for (const review of reviews) {
		if (
			compareReviewOrder(review, candidate) < 0 &&
			(predecessor === undefined || compareReviewOrder(review, predecessor) > 0)
		) {
			predecessor = review;
		}
	}
	return predecessor;
}

/** Appends a review. Never modifies, reorders, or re-snapshots an existing review. */
export function appendReview(input: AppendReviewInput): ResearchResult<ReviewMutation> {
	const errors: ResearchError[] = [];
	const symbol = collectErrors(validateResearchSymbol(input.symbol), errors);
	const id = collectErrors(validateReviewId(input.id), errors);
	const createdAt = collectErrors(validateCreatedAt(input.createdAt), errors);
	const draft = collectErrors(validateAppendReviewDraft(input.draft), errors);

	if (id !== undefined && input.reviews.some((review) => review.id === id)) {
		errors.push({ field: 'id', code: 'DUPLICATE_REVIEW_ID' });
	}
	if (
		errors.length > 0 ||
		symbol === undefined ||
		id === undefined ||
		createdAt === undefined ||
		draft === undefined
	) {
		return failWith(errors);
	}

	const existing = input.reviews;
	const previousCurrent = selectCurrentReview(existing);

	// Ordering key only: frequency/override are not part of the order.
	const orderKey = buildReview(id, createdAt, draft, undefined, undefined, undefined);
	const becomesCurrent =
		previousCurrent === undefined || compareReviewOrder(orderKey, previousCurrent) > 0;
	const predecessor = chronologicalPredecessor(existing, orderKey);

	// Frequency: omitted inherits the chronological predecessor's resolved value.
	const resolvedFrequency: ReviewFrequency | undefined =
		draft.reviewFrequency === undefined
			? predecessor?.reviewFrequency
			: (draft.reviewFrequency ?? undefined);

	// Override.
	let resolvedOverride: FiscalPeriod | undefined;
	if (draft.nextReviewPeriodOverride !== undefined) {
		// Explicit period sets; explicit null clears. For a non-current append
		// this is retained as historical data only and cannot drive the live plan.
		resolvedOverride = draft.nextReviewPeriodOverride ?? undefined;
	} else if (
		becomesCurrent &&
		draft.reviewType === 'EVENT_DRIVEN' &&
		previousCurrent !== undefined &&
		previousCurrent.reviewFrequency === resolvedFrequency
	) {
		// T2: preserve the existing plan. (EARNINGS → T1, changed frequency →
		// T3, non-current → T7: all leave the override absent.)
		resolvedOverride = previousCurrent.nextReviewPeriodOverride;
	}

	const unsnapshotted = buildReview(
		id,
		createdAt,
		draft,
		resolvedFrequency,
		resolvedOverride,
		undefined
	);
	const summary = deriveResearchSummary(symbol, [...existing, unsnapshotted]);
	if (summary === undefined) {
		// Unreachable: the history now contains the appended review.
		return failWith([{ field: 'reviews', code: 'REVIEW_NOT_FOUND' }]);
	}

	const review = buildReview(
		id,
		createdAt,
		draft,
		resolvedFrequency,
		resolvedOverride,
		summary.nextReviewPeriod
	);
	return { ok: true, value: { reviews: [...existing, review], review, summary } };
}

/**
 * Corrects the current review in place: `id` and `createdAt` are preserved,
 * the mutable content is replaced by the (full-representation) draft, and the
 * review's plan snapshot is recomputed. Omitted reassessment triggers keep the
 * current review's text; `null` clears it. Any non-current review is immutable.
 * The summary is re-derived from the complete resulting history, so a
 * correction that demotes the current review or moves the earnings anchor is
 * fully reflected.
 */
export function editCurrentReview(input: EditCurrentReviewInput): ResearchResult<ReviewMutation> {
	const errors: ResearchError[] = [];
	const symbol = collectErrors(validateResearchSymbol(input.symbol), errors);
	const reviewId = collectErrors(validateReviewId(input.reviewId, 'reviewId'), errors);
	const draft = collectErrors(validateEditCurrentReviewDraft(input.draft), errors);

	const existing = input.reviews;
	const current = selectCurrentReview(existing);
	if (reviewId !== undefined) {
		if (!existing.some((review) => review.id === reviewId)) {
			errors.push({ field: 'reviewId', code: 'REVIEW_NOT_FOUND' });
		} else if (current?.id !== reviewId) {
			errors.push({ field: 'reviewId', code: 'REVIEW_NOT_CURRENT' });
		}
	}
	if (errors.length > 0 || symbol === undefined || draft === undefined || current === undefined) {
		return failWith(errors);
	}

	const { reassessmentTriggers: triggersIntent, ...draftFields } = draft;
	const reassessmentTriggers =
		triggersIntent === undefined ? current.reassessmentTriggers : (triggersIntent ?? undefined);
	const fields: ReviewDraftFields = {
		...draftFields,
		...(reassessmentTriggers !== undefined && { reassessmentTriggers })
	};

	const unsnapshotted = buildReview(
		current.id,
		current.createdAt,
		fields,
		draft.reviewFrequency ?? undefined,
		draft.nextReviewPeriodOverride ?? undefined,
		undefined
	);
	const edited = existing.map((review) => (review.id === current.id ? unsnapshotted : review));
	const summary = deriveResearchSummary(symbol, edited);
	if (summary === undefined) {
		// Unreachable: the history still contains the corrected review.
		return failWith([{ field: 'reviews', code: 'REVIEW_NOT_FOUND' }]);
	}

	const review = buildReview(
		current.id,
		current.createdAt,
		fields,
		draft.reviewFrequency ?? undefined,
		draft.nextReviewPeriodOverride ?? undefined,
		summary.nextReviewPeriod
	);
	return {
		ok: true,
		value: {
			reviews: existing.map((candidate) => (candidate.id === current.id ? review : candidate)),
			review,
			summary
		}
	};
}
