import { copyFiscalPeriod, isFiscalPeriod, type FiscalPeriod } from './fiscalPeriod';
import type { IdentifiedResearchReview, ResearchSummary, ReviewFrequency } from './research';
import { compareFiscalCheckpoints, nextAutomaticReviewPeriod } from './researchSchedule';

/**
 * Pure derivation of the current review, the earnings anchor and the live
 * summary from a symbol's **complete** review history (TASK-048). Passing a
 * paginated subset yields a wrong answer by construction — callers must never
 * derive from a partial page.
 *
 * Two independent selections:
 *
 * - **Current review** — greatest `(reviewedAt, createdAt, id)`. It alone
 *   supplies the live thesis, the live (resolved) frequency, and the live
 *   override.
 * - **Earnings anchor** — greatest `(fiscalYear, checkpoint)` among EARNINGS
 *   reviews, regardless of review date; ties pick the original stored label
 *   by review order.
 *
 * ## What a later detail endpoint needs in order to preview a correction
 *
 * A correction of the current review can change the current review itself
 * (when `reviewedAt` is edited) and the earnings anchor (when `reviewType` or
 * `reportingPeriod` is edited). Both are re-derived by running these same
 * functions over the history with the draft applied — which requires the
 * **complete** history of the symbol, reduced to: `id`, `createdAt`,
 * `reviewedAt`, `reviewType`, `reportingPeriod`, `thesisStatus`,
 * `reviewFrequency`, `nextReviewPeriodOverride` (free text is not needed).
 * Equivalently, a server may return just two derived alternatives computed
 * over the history *without* the current review:
 * `selectCurrentReview(rest)` (the review that becomes current if the current
 * one is demoted) and `selectEarningsAnchor(rest)` (the anchor that remains
 * if the current review stops contributing). A loaded history *page* is never
 * sufficient. No endpoint or transport shape is decided here.
 */

/** Ordinal (UTF-16 code unit) comparison — never locale dependent. */
function compareOrdinal(a: string, b: string): number {
	if (a < b) {
		return -1;
	}
	return a > b ? 1 : 0;
}

/**
 * Chronological comparison under `(reviewedAt, createdAt, id)`, ascending:
 * negative when `a` is older than `b`, positive when newer, `0` only for the
 * same review. The *current* review is the maximum. `createdAt` is compared
 * as a string and therefore must be in the canonical fixed-width ISO-8601 UTC
 * form (validated by the lifecycle).
 */
export function compareReviewOrder(
	a: IdentifiedResearchReview,
	b: IdentifiedResearchReview
): number {
	return (
		compareOrdinal(a.reviewedAt, b.reviewedAt) ||
		compareOrdinal(a.createdAt, b.createdAt) ||
		compareOrdinal(a.id, b.id)
	);
}

/** The current review: maximal under `compareReviewOrder`; `undefined` for an empty history. */
export function selectCurrentReview<T extends IdentifiedResearchReview>(
	reviews: readonly T[]
): T | undefined {
	let current: T | undefined;
	for (const review of reviews) {
		if (current === undefined || compareReviewOrder(review, current) > 0) {
			current = review;
		}
	}
	return current;
}

/**
 * The earnings anchor review. Only EARNINGS reviews carrying a valid
 * `reportingPeriod` are candidates, so an EVENT_DRIVEN review's contextual
 * period can never advance it. The result keeps its original stored label.
 */
export function selectEarningsAnchor<T extends IdentifiedResearchReview>(
	reviews: readonly T[]
): T | undefined {
	let anchor: T | undefined;
	let anchorPeriod: FiscalPeriod | undefined;
	for (const review of reviews) {
		const period = review.reportingPeriod;
		if (review.reviewType !== 'EARNINGS' || !isFiscalPeriod(period)) {
			continue;
		}
		if (anchor === undefined || anchorPeriod === undefined) {
			anchor = review;
			anchorPeriod = period;
			continue;
		}
		const comparison = compareFiscalCheckpoints(period, anchorPeriod);
		if (comparison > 0 || (comparison === 0 && compareReviewOrder(review, anchor) > 0)) {
			anchor = review;
			anchorPeriod = period;
		}
	}
	return anchor;
}

/**
 * The live review frequency: the **current review's** resolved frequency and
 * nothing else. Older reviews are never searched — a frequency was resolved
 * and stored on each review when it was constructed, so a backdated review
 * can never change the live frequency.
 */
export function effectiveReviewFrequency(
	reviews: readonly IdentifiedResearchReview[]
): ReviewFrequency | undefined {
	return selectCurrentReview(reviews)?.reviewFrequency;
}

/**
 * Derives the live summary from the complete history. `symbol` is an explicit
 * parameter because reviews deliberately do not carry it. Returns `undefined`
 * for an empty history (the caller, having *confirmed* absence, may then show
 * "Not assessed"). Stored `effectivePlannedPeriod` snapshots are never read.
 * The result is a fresh object and carries no storage revision.
 */
export function deriveResearchSummary(
	symbol: string,
	reviews: readonly IdentifiedResearchReview[]
): ResearchSummary | undefined {
	const current = selectCurrentReview(reviews);
	if (current === undefined) {
		return undefined;
	}

	const anchorPeriod = selectEarningsAnchor(reviews)?.reportingPeriod;
	const frequency = current.reviewFrequency;
	const override = isFiscalPeriod(current.nextReviewPeriodOverride)
		? current.nextReviewPeriodOverride
		: undefined;
	const automatic = nextAutomaticReviewPeriod(anchorPeriod, frequency);

	const nextReviewPeriod = override ?? automatic;

	return {
		symbol,
		thesisStatus: current.thesisStatus,
		...(frequency !== undefined && { reviewFrequency: frequency }),
		lastFundamentalReviewDate: current.reviewedAt,
		...(anchorPeriod !== undefined && {
			lastReviewedEarningsPeriod: copyFiscalPeriod(anchorPeriod)
		}),
		...(nextReviewPeriod !== undefined && {
			nextReviewPeriod: copyFiscalPeriod(nextReviewPeriod),
			nextReviewPeriodSource:
				override !== undefined ? ('override' as const) : ('automatic' as const)
		}),
		currentReviewId: current.id,
		reviewCount: reviews.length
	};
}
