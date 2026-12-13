import type { FiscalPeriod } from '../shared/fiscalPeriod';
import type { ResearchSummary } from '../shared/research';
import type { ResearchDetailResponse } from '../shared/researchApi';
import {
	previewAppendReview,
	previewCurrentReviewCorrection,
	previewFirstReview,
	type ResearchPreviewInput
} from '../shared/researchPreview';
import { compareOverrideToAutomatic, nextAutomaticReviewPeriod } from '../shared/researchSchedule';
import type { ParsedReviewForm } from './researchDraft';
import { formatFiscalPeriod } from './researchPresentation';

/**
 * View model of the non-authoritative pre-save preview (TASK-051 §7).
 *
 * It only **adapts** the detail response and the validated draft to the shared
 * `researchPreview.ts` helpers, which run the real shared lifecycle over the
 * API's correction context (`currentReview`, `alternativeCurrent`,
 * `alternativeAnchor`) without loading history. No scheduling rule lives here.
 * The server recomputes against current storage after the save, and its result
 * replaces this preview.
 */

export type PlanPreviewView =
	| { readonly kind: 'none' }
	| {
			readonly kind: 'ready';
			/** The summary the symbol has today (absent for a first review). */
			readonly before?: ResearchSummary;
			/** The summary the lifecycle would produce. */
			readonly after: ResearchSummary;
			/** Append: the new review becomes the current one. Correction: always `true` unless demoted. */
			readonly becomesCurrent: boolean;
			/** Correction only: the corrected review stops being the current review. */
			readonly demotesCorrectedReview: boolean;
			readonly anchorChange: 'unchanged' | 'moves' | 'new';
			readonly overrideWarning?: string;
	  };

/** Placeholder identity of the candidate review in a preview (see `researchPreview.ts`). */
const CANDIDATE_ID_PREFIX = 'preview-candidate';

function samePeriod(a: FiscalPeriod | undefined, b: FiscalPeriod | undefined): boolean {
	return a === undefined || b === undefined
		? a === b
		: a.fiscalYear === b.fiscalYear && a.period === b.period;
}

/**
 * Warns (never rejects) when the live plan is a manual override at or before
 * the automatic checkpoint. Only meaningful when the previewed review decides
 * the live plan, so callers skip it for a backdated append or a demoted
 * correction.
 */
function overrideWarningFor(after: ResearchSummary): string | undefined {
	if (after.nextReviewPeriodSource !== 'override') {
		return undefined;
	}
	const override = after.nextReviewPeriod;
	const automatic = nextAutomaticReviewPeriod(
		after.lastReviewedEarningsPeriod,
		after.reviewFrequency
	);
	const comparison = compareOverrideToAutomatic(override, automatic);
	if (comparison === 'EARLIER') {
		return `The manual period ${formatFiscalPeriod(override)} is earlier than the automatic plan ${formatFiscalPeriod(automatic)}. It is allowed and will be kept.`;
	}
	if (comparison === 'SAME_CHECKPOINT') {
		return `The manual period ${formatFiscalPeriod(override)} is at the same checkpoint as the automatic plan ${formatFiscalPeriod(automatic)}. It is allowed and will be kept.`;
	}
	return undefined;
}

/**
 * Builds the preview for the validated draft against the **authoritative**
 * detail the draft is based on. Returns `none` for an invalid draft (no
 * misleading computed result) or when the intent does not fit the detail (a
 * correction of an unassessed symbol).
 */
export function buildPlanPreview(
	detail: ResearchDetailResponse,
	parsed: ParsedReviewForm
): PlanPreviewView {
	if (!parsed.ok) {
		return { kind: 'none' };
	}

	if (!detail.assessed) {
		if (parsed.mode !== 'append') {
			return { kind: 'none' };
		}
		const result = previewFirstReview(detail.symbol, parsed.draft);
		if (!result.ok) {
			return { kind: 'none' };
		}
		return {
			kind: 'ready',
			after: result.value,
			becomesCurrent: true,
			demotesCorrectedReview: false,
			anchorChange: result.value.lastReviewedEarningsPeriod === undefined ? 'unchanged' : 'new',
			overrideWarning: overrideWarningFor(result.value)
		};
	}

	const input: ResearchPreviewInput = {
		summary: detail.summary,
		currentReview: detail.currentReview,
		previewContext: detail.previewContext
	};
	const result =
		parsed.mode === 'append'
			? previewAppendReview(input, parsed.draft)
			: previewCurrentReviewCorrection(input, parsed.draft);
	if (!result.ok) {
		return { kind: 'none' };
	}

	const after = result.value;
	const before = detail.summary;
	const becomesCurrent =
		parsed.mode === 'append'
			? after.currentReviewId.startsWith(CANDIDATE_ID_PREFIX)
			: after.currentReviewId === detail.currentReview.id;
	const anchorChange = samePeriod(
		before.lastReviewedEarningsPeriod,
		after.lastReviewedEarningsPeriod
	)
		? 'unchanged'
		: before.lastReviewedEarningsPeriod === undefined
			? 'new'
			: 'moves';

	return {
		kind: 'ready',
		before,
		after,
		becomesCurrent,
		demotesCorrectedReview: parsed.mode === 'edit' && !becomesCurrent,
		anchorChange,
		// A backdated append or a demoted correction does not decide the live plan.
		overrideWarning: becomesCurrent ? overrideWarningFor(after) : undefined
	};
}
