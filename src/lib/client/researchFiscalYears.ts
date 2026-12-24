import { MAX_FISCAL_YEAR, MIN_FISCAL_YEAR } from '../shared/fiscalPeriod';

/**
 * The bounded fiscal-year choices of the review form (TASK-051 follow-up).
 *
 * Every year the shared domain accepts (`MIN_FISCAL_YEAR`..`MAX_FISCAL_YEAR`,
 * for the reporting period and for a manual next-review period alike) stays
 * reachable. Only the **order** is convenient: a window of nearby years comes
 * first and the remaining years follow in two groups, so a historical or far
 * future year is never excluded. The bounds come from the shared module, never
 * from a copy.
 */

/** Years offered before / after the anchor in the convenient window. */
export const YEARS_BEFORE_ANCHOR = 4;
export const YEARS_AFTER_ANCHOR = 2;

export interface FiscalYearChoices {
	/** Newest first: `anchor + 2` down to `anchor - 4`, clamped to the domain bounds. */
	readonly nearby: readonly number[];
	/** Older than the window, newest first, down to the lower domain bound. */
	readonly earlier: readonly number[];
	/** Newer than the window, oldest first, up to the upper domain bound. */
	readonly later: readonly number[];
}

function clampYear(year: number): number {
	return Math.min(MAX_FISCAL_YEAR, Math.max(MIN_FISCAL_YEAR, Math.trunc(year)));
}

function descending(from: number, to: number): number[] {
	const years: number[] = [];
	for (let year = from; year >= to; year--) {
		years.push(year);
	}
	return years;
}

function ascending(from: number, to: number): number[] {
	const years: number[] = [];
	for (let year = from; year <= to; year++) {
		years.push(year);
	}
	return years;
}

/** Splits the whole domain range around `anchor`. Each year appears in exactly one group. */
export function fiscalYearChoices(anchor: number): FiscalYearChoices {
	const centre = clampYear(Number.isFinite(anchor) ? anchor : MIN_FISCAL_YEAR);
	const high = Math.min(MAX_FISCAL_YEAR, centre + YEARS_AFTER_ANCHOR);
	const low = Math.max(MIN_FISCAL_YEAR, centre - YEARS_BEFORE_ANCHOR);
	return {
		nearby: descending(high, low),
		earlier: descending(low - 1, MIN_FISCAL_YEAR),
		later: ascending(high + 1, MAX_FISCAL_YEAR)
	};
}

/** The draft's year text as a number when it is a year the domain accepts, otherwise `undefined`. */
export function parseFiscalYearText(text: string): number | undefined {
	if (!/^[0-9]{4}$/.test(text)) {
		return undefined;
	}
	const year = Number(text);
	return year >= MIN_FISCAL_YEAR && year <= MAX_FISCAL_YEAR ? year : undefined;
}
