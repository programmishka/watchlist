import {
	MAX_FISCAL_YEAR,
	isFiscalPeriod,
	type FiscalPeriod,
	type FiscalPeriodLabel
} from './fiscalPeriod';
import { REVIEW_FREQUENCIES, type ReviewFrequency, type ThesisStatus } from './research';

/**
 * Fiscal review scheduling (TASK-048). Pure: no clock, no locale, no
 * mutation of inputs, never throws. Scheduling uses fixed fiscal checkpoints,
 * never elapsed calendar time and never the review date.
 */

export type Checkpoint = 1 | 2 | 3 | 4;

const CHECKPOINT_BY_PERIOD: Readonly<Record<FiscalPeriodLabel, Checkpoint>> = {
	Q1: 1,
	Q2: 2,
	H1: 2,
	Q3: 3,
	Q4: 4,
	H2: 4,
	FY: 4
};

const ALLOWED_CHECKPOINTS: Readonly<Record<ReviewFrequency, readonly Checkpoint[]>> = {
	ANNUALLY: [4],
	SEMI_ANNUALLY: [2, 4],
	QUARTERLY: [1, 2, 3, 4]
};

/** Q1=1; Q2/H1=2; Q3=3; Q4/H2/FY=4. */
export function checkpointOf(period: FiscalPeriodLabel): Checkpoint {
	return CHECKPOINT_BY_PERIOD[period];
}

function isReviewFrequency(value: unknown): value is ReviewFrequency {
	return typeof value === 'string' && (REVIEW_FREQUENCIES as readonly string[]).includes(value);
}

/**
 * Automatic output label for a scheduled checkpoint. Year-end is always `FY`
 * (never `Q4`/`H2`); checkpoint 2 is `H1` for semi-annual and `Q2` for
 * quarterly.
 */
function scheduledLabel(checkpoint: Checkpoint, frequency: ReviewFrequency): FiscalPeriodLabel {
	switch (checkpoint) {
		case 1:
			return 'Q1';
		case 2:
			return frequency === 'SEMI_ANNUALLY' ? 'H1' : 'Q2';
		case 3:
			return 'Q3';
		case 4:
			return 'FY';
	}
}

/**
 * Next automatic review period from the earnings anchor and the review
 * frequency: the next *strictly greater* allowed checkpoint in the anchor's
 * fiscal year, otherwise the first allowed checkpoint of the next fiscal
 * year.
 *
 * Returns `undefined` — never throws, never clamps — when the anchor or the
 * frequency is missing or invalid at runtime, or when rolling over would
 * exceed `MAX_FISCAL_YEAR`. Always returns a fresh object.
 */
export function nextAutomaticReviewPeriod(
	anchor: FiscalPeriod | undefined,
	frequency: ReviewFrequency | undefined
): FiscalPeriod | undefined {
	if (!isFiscalPeriod(anchor) || !isReviewFrequency(frequency)) {
		return undefined;
	}

	const allowed = ALLOWED_CHECKPOINTS[frequency];
	const anchorCheckpoint = checkpointOf(anchor.period);
	const next = allowed.find((candidate) => candidate > anchorCheckpoint);

	if (next !== undefined) {
		return { fiscalYear: anchor.fiscalYear, period: scheduledLabel(next, frequency) };
	}

	const rolledYear = anchor.fiscalYear + 1;
	if (rolledYear > MAX_FISCAL_YEAR) {
		return undefined;
	}
	return { fiscalYear: rolledYear, period: scheduledLabel(allowed[0], frequency) };
}

/**
 * Compares two periods by `(fiscalYear, checkpoint)` only — labels that share
 * a checkpoint (`Q2`/`H1`, `Q4`/`H2`/`FY`) compare equal. Negative when `a`
 * is earlier, positive when later, `0` when equivalent.
 */
export function compareFiscalCheckpoints(a: FiscalPeriod, b: FiscalPeriod): number {
	if (a.fiscalYear !== b.fiscalYear) {
		return a.fiscalYear < b.fiscalYear ? -1 : 1;
	}
	return checkpointOf(a.period) - checkpointOf(b.period);
}

export type OverrideComparison = 'EARLIER' | 'SAME_CHECKPOINT' | 'LATER';

/**
 * Helper for a future UI warning. A manual override is *always* valid —
 * including earlier than, or at the same checkpoint as, the automatic result
 * (e.g. a full-year follow-up after a Q4-only analysis) — so this never
 * rejects anything; it only classifies. `undefined` when either period is
 * missing or invalid (no automatic plan to compare against).
 */
export function compareOverrideToAutomatic(
	override: FiscalPeriod | undefined,
	automatic: FiscalPeriod | undefined
): OverrideComparison | undefined {
	if (!isFiscalPeriod(override) || !isFiscalPeriod(automatic)) {
		return undefined;
	}
	const comparison = compareFiscalCheckpoints(override, automatic);
	if (comparison < 0) {
		return 'EARLIER';
	}
	return comparison > 0 ? 'LATER' : 'SAME_CHECKPOINT';
}

/**
 * Thesis-based frequency *suggestion*: input assistance only. No domain
 * function applies it automatically or overrides an explicit selection.
 */
export function suggestedReviewFrequency(thesis: ThesisStatus): ReviewFrequency {
	switch (thesis) {
		case 'INTACT':
			return 'ANNUALLY';
		case 'UNDER_OBSERVATION':
			return 'SEMI_ANNUALLY';
		case 'AT_RISK':
			return 'QUARTERLY';
	}
}
