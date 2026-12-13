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
import {
	formatFiscalPeriod,
	formatReviewFrequency,
	THESIS_STATUS_LABELS
} from './researchPresentation';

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
			/**
			 * The live plan after the review equals the one before: the same
			 * frequency, next review period and source. Compared on the shared
			 * lifecycle's results, so it is only `true` when the schedule is
			 * genuinely preserved (never assumed from the review type).
			 */
			readonly scheduleUnchanged: boolean;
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
			scheduleUnchanged: false,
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
		scheduleUnchanged:
			before.reviewFrequency === after.reviewFrequency &&
			before.nextReviewPeriodSource === after.nextReviewPeriodSource &&
			samePeriod(before.nextReviewPeriod, after.nextReviewPeriod),
		// A backdated append or a demoted correction does not decide the live plan.
		overrideWarning: becomesCurrent ? overrideWarningFor(after) : undefined
	};
}

// ---------------------------------------------------------------------------
// What the preview tells the user (presentation of the shared result)
// ---------------------------------------------------------------------------

export interface PreviewRow {
	readonly key: 'thesis' | 'frequency' | 'anchor' | 'manual';
	readonly label: string;
	readonly value: string;
	/** What it was or where it comes from, when that is part of the consequence. */
	readonly detail?: string;
}

export interface PreviewHighlights {
	readonly rows: readonly PreviewRow[];
	/** Explanations that the actual preview result supports; never a generic rule. */
	readonly notes: readonly string[];
}

/**
 * Chooses what a `ready` preview shows beyond the next review period (which the
 * schedule section presents): the resulting thesis, and frequency, latest
 * reviewed earnings period and manual period only where they change. Every note
 * is derived from the compared results, so nothing is claimed that the shared
 * lifecycle did not produce.
 */
export function previewHighlights(
	preview: Extract<PlanPreviewView, { kind: 'ready' }>,
	context: { readonly mode: 'append' | 'edit'; readonly eventDriven: boolean }
): PreviewHighlights {
	const { before, after } = preview;
	const rows: PreviewRow[] = [];
	const notes: string[] = [];

	rows.push({
		key: 'thesis',
		label: 'Current thesis',
		value: THESIS_STATUS_LABELS[after.thesisStatus],
		...(before !== undefined &&
			before.thesisStatus !== after.thesisStatus && {
				detail: `was ${THESIS_STATUS_LABELS[before.thesisStatus]}`
			})
	});

	if (before === undefined || before.reviewFrequency !== after.reviewFrequency) {
		rows.push({
			key: 'frequency',
			label: 'Review frequency',
			value: formatReviewFrequency(after.reviewFrequency),
			...(before !== undefined && {
				detail: `was ${formatReviewFrequency(before.reviewFrequency)}`
			})
		});
	}

	if (preview.anchorChange !== 'unchanged') {
		rows.push({
			key: 'anchor',
			label: 'Latest reviewed earnings period',
			value: formatFiscalPeriod(after.lastReviewedEarningsPeriod),
			...(preview.anchorChange === 'moves' &&
				before !== undefined && {
					detail: `moves from ${formatFiscalPeriod(before.lastReviewedEarningsPeriod)}`
				})
		});
	}

	const beforeManual =
		before?.nextReviewPeriodSource === 'override' ? before.nextReviewPeriod : undefined;
	const afterManual =
		after.nextReviewPeriodSource === 'override' ? after.nextReviewPeriod : undefined;
	if (!samePeriod(beforeManual, afterManual)) {
		rows.push({
			key: 'manual',
			label: 'Manual period',
			value: afterManual === undefined ? 'Reset' : formatFiscalPeriod(afterManual),
			...(beforeManual !== undefined && { detail: `was ${formatFiscalPeriod(beforeManual)}` })
		});
	}

	if (context.mode === 'append' && !preview.becomesCurrent) {
		notes.push(
			'Current thesis remains unchanged. This review is dated earlier than the current review, so it is added to the history only; the current review and schedule stay as they are.'
		);
	}
	if (preview.demotesCorrectedReview) {
		notes.push(
			'After this correction the corrected review is no longer the current review; the previous review becomes current.'
		);
	}
	if (context.eventDriven && preview.anchorChange === 'unchanged') {
		notes.push(
			'Latest reviewed earnings period is unchanged: an event-driven review does not move it.'
		);
	}
	if (
		before !== undefined &&
		preview.becomesCurrent &&
		context.eventDriven &&
		preview.scheduleUnchanged
	) {
		notes.push(
			afterManual === undefined
				? 'Regular review schedule remains unchanged.'
				: 'Manual schedule remains unchanged.'
		);
	}
	if (afterManual !== undefined && !samePeriod(beforeManual, afterManual)) {
		notes.push('Manual schedule: the manual period replaces the automatic one.');
	}
	// `preview.overrideWarning` is shown with the schedule it concerns, not here.
	return { rows, notes };
}

/**
 * The automatically calculated next review period of a ready preview (from the
 * shared scheduling function over the resulting anchor and frequency), whether or
 * not a manual period currently wins. `undefined` when none can be calculated.
 */
export function automaticPeriodOf(preview: PlanPreviewView): FiscalPeriod | undefined {
	return preview.kind === 'ready'
		? nextAutomaticReviewPeriod(
				preview.after.lastReviewedEarningsPeriod,
				preview.after.reviewFrequency
			)
		: undefined;
}
