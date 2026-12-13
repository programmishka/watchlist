import type {
	AppendReviewDraft,
	EditCurrentReviewDraft,
	ResearchResult,
	ResearchReviewRecord,
	ResearchSummary
} from './research';
import type { ResearchSchedulingReviewDto } from './researchApi';
import { appendReview, editCurrentReview } from './researchLifecycle';

/**
 * Non-authoritative previews of the two Research write intents (TASK-050),
 * computed **without the complete history**.
 *
 * ## Why a reduced history is exact
 *
 * The live summary depends on exactly three things: the current review (the
 * maximum under `(reviewedAt, createdAt, id)`), the earnings anchor (the
 * maximum under `(checkpoint, review order)` among EARNINGS reviews) and the
 * review count. Let `C` be the current review and `rest` the history without
 * it. The detail response carries `C`, `alternativeCurrent = max(rest)` and
 * `alternativeAnchor = anchor(rest)`. Then, for any candidate review `X`:
 *
 * - the new current review is `max(C, X)` for an append, or `max(X', max(rest))`
 *   for a correction `X'` of `C` — `max(rest)` is `alternativeCurrent`;
 * - the new anchor is `max(anchor(rest), C?, X)` (append) or
 *   `max(anchor(rest), X')` (correction) — both maxima over a union of sets
 *   equal the maximum of the maxima, under a strict total order;
 * - an appended review that becomes current inherits frequency and override from
 *   the previous current review `C` (its chronological predecessor), which is in
 *   the reduced set; a review that does **not** become current changes neither
 *   thesis, frequency nor override of the live summary.
 *
 * So the real, shared lifecycle run over `{C, alternativeCurrent,
 * alternativeAnchor}` yields the same summary as over the full history, except
 * for `reviewCount`, which is patched from the known count. **This module adds
 * no scheduling rule:** it only adapts inputs and calls `appendReview` /
 * `editCurrentReview`. Equivalence with the full-history functions is proven in
 * `researchPreview.spec.ts` (and against the real storage in the integration
 * suite).
 *
 * ## Limits
 *
 * - The result is a **preview**: the server recomputes against current storage
 *   and may disagree if the symbol changed (the version preconditions detect
 *   that).
 * - An appended review's *own* stored frequency is not reported for a backdated
 *   append (its chronological predecessor may not be in the reduced set); it
 *   never influences the live summary.
 * - A candidate append is assumed to be created **after** every existing review:
 *   on an equal review date the new review becomes current. The server's clock
 *   makes this true in practice; the default creation instant is the largest
 *   canonical instant.
 */

export interface ResearchPreviewInput {
	readonly summary: ResearchSummary;
	readonly currentReview: ResearchSchedulingReviewDto;
	readonly previewContext: {
		readonly alternativeCurrent?: ResearchSchedulingReviewDto;
		readonly alternativeAnchor?: ResearchSchedulingReviewDto;
	};
}

/** Later than any real creation instant, so a candidate sorts after every existing review on a date tie. */
export const PREVIEW_CANDIDATE_CREATED_AT = '9999-12-31T23:59:59.999Z';

function reducedHistory(input: ResearchPreviewInput): ResearchReviewRecord[] {
	const byId = new Map<string, ResearchReviewRecord>();
	for (const review of [
		input.currentReview,
		input.previewContext.alternativeCurrent,
		input.previewContext.alternativeAnchor
	]) {
		if (review !== undefined && !byId.has(review.id)) {
			byId.set(review.id, review);
		}
	}
	return [...byId.values()];
}

function candidateId(existing: readonly ResearchReviewRecord[]): string {
	let id = 'preview-candidate';
	while (existing.some((review) => review.id === id)) {
		id += '-x';
	}
	return id.slice(0, 64);
}

/** Preview of appending `draft` to the symbol described by `input` (a detail response of an assessed symbol). */
export function previewAppendReview(
	input: ResearchPreviewInput,
	draft: AppendReviewDraft,
	options: { readonly createdAt?: string } = {}
): ResearchResult<ResearchSummary> {
	const reviews = reducedHistory(input);
	const result = appendReview({
		symbol: input.summary.symbol,
		reviews,
		draft,
		id: candidateId(reviews),
		createdAt: options.createdAt ?? PREVIEW_CANDIDATE_CREATED_AT
	});
	if (!result.ok) {
		return result;
	}
	return {
		ok: true,
		value: { ...result.value.summary, reviewCount: input.summary.reviewCount + 1 }
	};
}

/** Preview of the first review of a confirmed unassessed symbol (empty history; no context is needed). */
export function previewFirstReview(
	symbol: string,
	draft: AppendReviewDraft,
	options: { readonly createdAt?: string } = {}
): ResearchResult<ResearchSummary> {
	const result = appendReview({
		symbol,
		reviews: [],
		draft,
		id: 'preview-candidate',
		createdAt: options.createdAt ?? PREVIEW_CANDIDATE_CREATED_AT
	});
	return result.ok ? { ok: true, value: result.value.summary } : result;
}

/** Preview of correcting the current review with the full-representation `draft`. */
export function previewCurrentReviewCorrection(
	input: ResearchPreviewInput,
	draft: EditCurrentReviewDraft
): ResearchResult<ResearchSummary> {
	const result = editCurrentReview({
		symbol: input.summary.symbol,
		reviews: reducedHistory(input),
		reviewId: input.currentReview.id,
		draft
	});
	if (!result.ok) {
		return result;
	}
	return {
		ok: true,
		value: { ...result.value.summary, reviewCount: input.summary.reviewCount }
	};
}
