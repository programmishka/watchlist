import type { FiscalPeriod } from '../shared/fiscalPeriod';
import type { ResearchReviewDto } from '../shared/researchApi';
import {
	formatFiscalPeriod,
	formatReviewDate,
	formatReviewFrequency,
	REVIEW_TYPE_LABELS,
	safeHttpUrl,
	THESIS_STATUS_LABELS,
	thesisGlyph,
	type ResearchIndicatorGlyph
} from './researchPresentation';

/**
 * Pure, DOM-free helpers of the Research history presentation (TASK-053): the
 * order-preserving page merge and the read-only presentation of one historical
 * review. Nothing here calls the API, holds state or runs a scheduling rule.
 *
 * A historical review is a **record**. Its plan is the snapshot the server
 * stored when the review was written (`effectivePlannedPeriod`); it is never
 * recomputed from today's data, never compared with the current schedule and
 * never turned into a calendar due date.
 */

// ---------------------------------------------------------------------------
// Paging
// ---------------------------------------------------------------------------

/**
 * Appends a page to the reviews already loaded, in the server's order (which is
 * never changed here). A review whose identity is already present is skipped, so
 * a repeated entry can never be rendered twice; the first occurrence wins.
 */
export function mergeHistoryPage(
	loaded: readonly ResearchReviewDto[],
	incoming: readonly ResearchReviewDto[]
): readonly ResearchReviewDto[] {
	const seen = new Set(loaded.map((review) => review.id));
	const added: ResearchReviewDto[] = [];
	for (const review of incoming) {
		if (!seen.has(review.id)) {
			seen.add(review.id);
			added.push(review);
		}
	}
	return added.length === 0 ? loaded : [...loaded, ...added];
}

// ---------------------------------------------------------------------------
// The plan recorded with a review
// ---------------------------------------------------------------------------

export type HistoricalPlanSource = 'automatic' | 'manual';

/**
 * The plan that was in effect after a review was written, as stored.
 *
 * - `planned`: the stored snapshot names a period. `source` is stated only
 *   when the review itself proves it: a stored manual period equal to the
 *   snapshot is *manual*, a snapshot without any stored manual period is
 *   *automatic*. A review that carries a manual period different from its
 *   snapshot (a backdated review keeps its own manual period as a record only)
 *   proves nothing about how the snapshot arose, so `source` stays absent.
 * - `not-scheduled`: the stored snapshot names no period. `noFrequency` records
 *   that the review itself has no review frequency, the one reason the review
 *   can show without consulting other reviews.
 *
 * `recordedManualPeriod` is a manual period stored on the review that is *not*
 * the plan after this review.
 */
export type HistoricalPlan =
	| {
			readonly kind: 'planned';
			readonly period: FiscalPeriod;
			readonly source?: HistoricalPlanSource;
			readonly recordedManualPeriod?: FiscalPeriod;
	  }
	| {
			readonly kind: 'not-scheduled';
			readonly noFrequency: boolean;
			readonly recordedManualPeriod?: FiscalPeriod;
	  };

function samePeriod(a: FiscalPeriod, b: FiscalPeriod): boolean {
	return a.fiscalYear === b.fiscalYear && a.period === b.period;
}

export function historicalPlanOf(review: ResearchReviewDto): HistoricalPlan {
	const planned = review.effectivePlannedPeriod;
	const manual = review.nextReviewPeriodOverride;

	if (planned === undefined) {
		return {
			kind: 'not-scheduled',
			noFrequency: review.reviewFrequency === undefined,
			...(manual !== undefined && { recordedManualPeriod: manual })
		};
	}
	if (manual === undefined) {
		return { kind: 'planned', period: planned, source: 'automatic' };
	}
	return samePeriod(manual, planned)
		? { kind: 'planned', period: planned, source: 'manual' }
		: { kind: 'planned', period: planned, recordedManualPeriod: manual };
}

export const HISTORICAL_PLAN_LABEL = 'Plan after this review';

const PLAN_SOURCE_LABELS: Readonly<Record<HistoricalPlanSource, string>> = {
	automatic: 'Automatic',
	manual: 'Manual'
};

// ---------------------------------------------------------------------------
// One entry
// ---------------------------------------------------------------------------

export interface HistoryEntryPresentation {
	readonly id: string;
	/** The review date in the browser locale (date-only). */
	readonly dateText: string;
	readonly isCurrent: boolean;
	readonly thesisLabel: string;
	readonly thesisGlyph: ResearchIndicatorGlyph;
	readonly typeLabel: string;
	/** The reviewed reporting period; absent when the review has none. */
	readonly reportingPeriodText?: string;
	readonly frequencyText: string;
	readonly plan: {
		readonly label: string;
		/** `FY2027`, or `Not scheduled`. */
		readonly valueText: string;
		/** `Automatic` or `Manual`, only where the stored review supports it. */
		readonly sourceText?: string;
		/** The only reason a review can state on its own. */
		readonly reasonText?: string;
		/** A manual period stored with the review that is not its plan. */
		readonly recordedManualText?: string;
	};
	readonly monitoringFocus?: string;
	readonly comment?: string;
	readonly sourceUrl?: string;
	/** The link target; only for an absolute http(s) address. */
	readonly sourceHref?: string;
	/** One line naming the entry, e.g. for a list item's accessible description. */
	readonly summaryText: string;
}

/**
 * `currentReviewId` is the authoritative identity of the current review (the
 * detail's `summary.currentReviewId`). An entry is *current* only by that
 * identity, never because it is first in the list or has the latest date.
 */
export function presentHistoryEntry(
	review: ResearchReviewDto,
	currentReviewId: string | undefined,
	locale?: string | readonly string[]
): HistoryEntryPresentation {
	const plan = historicalPlanOf(review);
	const dateText = formatReviewDate(review.reviewedAt, locale);
	const thesisLabel = THESIS_STATUS_LABELS[review.thesisStatus];
	const typeLabel = REVIEW_TYPE_LABELS[review.reviewType];
	const isCurrent = currentReviewId !== undefined && review.id === currentReviewId;
	const reportingPeriodText =
		review.reportingPeriod === undefined ? undefined : formatFiscalPeriod(review.reportingPeriod);

	const valueText = plan.kind === 'planned' ? formatFiscalPeriod(plan.period) : 'Not scheduled';
	const sourceText =
		plan.kind === 'planned' && plan.source !== undefined
			? PLAN_SOURCE_LABELS[plan.source]
			: undefined;
	const reasonText =
		plan.kind === 'not-scheduled' && plan.noFrequency ? 'No review frequency was set.' : undefined;
	const recordedManualText =
		plan.recordedManualPeriod === undefined
			? undefined
			: `Manual period entered with this review: ${formatFiscalPeriod(plan.recordedManualPeriod)}`;

	const sourceHref = safeHttpUrl(review.sourceUrl);

	return {
		id: review.id,
		dateText,
		isCurrent,
		thesisLabel,
		thesisGlyph: thesisGlyph(review.thesisStatus),
		typeLabel,
		...(reportingPeriodText !== undefined && { reportingPeriodText }),
		frequencyText: formatReviewFrequency(review.reviewFrequency),
		plan: {
			label: HISTORICAL_PLAN_LABEL,
			valueText,
			...(sourceText !== undefined && { sourceText }),
			...(reasonText !== undefined && { reasonText }),
			...(recordedManualText !== undefined && { recordedManualText })
		},
		...(review.monitoringFocus !== undefined && { monitoringFocus: review.monitoringFocus }),
		...(review.comment !== undefined && { comment: review.comment }),
		...(review.sourceUrl !== undefined && { sourceUrl: review.sourceUrl }),
		...(sourceHref !== undefined && { sourceHref }),
		summaryText: [
			dateText,
			isCurrent ? 'current review' : undefined,
			thesisLabel,
			typeLabel,
			reportingPeriodText
		]
			.filter((part) => part !== undefined)
			.join(', ')
	};
}

/** The History tab label: the authoritative review count when it is known. */
export function historyTabLabel(reviewCount: number | undefined): string {
	return reviewCount === undefined ? 'History' : `History (${reviewCount})`;
}
