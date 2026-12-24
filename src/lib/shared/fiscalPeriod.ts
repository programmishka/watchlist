/**
 * Fiscal-period vocabulary for Stock Research (TASK-048). Pure and
 * dependency-free so it can be imported unchanged by the browser, the
 * SvelteKit Worker, and any future storage implementation.
 *
 * A fiscal period is a *company-reported label*. It is never inferred from a
 * calendar date and never rewritten (a stored `Q4` stays `Q4`, a stored `Q2`
 * stays `Q2`).
 */
export const FISCAL_PERIOD_LABELS = ['Q1', 'Q2', 'Q3', 'Q4', 'H1', 'H2', 'FY'] as const;

export type FiscalPeriodLabel = (typeof FISCAL_PERIOD_LABELS)[number];

export interface FiscalPeriod {
	/** Company-reported fiscal year label. Never inferred from a calendar date. */
	readonly fiscalYear: number;
	readonly period: FiscalPeriodLabel;
}

export const MIN_FISCAL_YEAR = 1900;
export const MAX_FISCAL_YEAR = 2100;

export function isFiscalPeriodLabel(value: unknown): value is FiscalPeriodLabel {
	return typeof value === 'string' && (FISCAL_PERIOD_LABELS as readonly string[]).includes(value);
}

export function isFiscalYear(value: unknown): value is number {
	return (
		typeof value === 'number' &&
		Number.isInteger(value) &&
		value >= MIN_FISCAL_YEAR &&
		value <= MAX_FISCAL_YEAR
	);
}

/**
 * Runtime shape check: a non-array object with an in-range integer
 * `fiscalYear` and a known `period` label. Extra properties are ignored.
 */
export function isFiscalPeriod(value: unknown): value is FiscalPeriod {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		return false;
	}
	const candidate = value as { fiscalYear?: unknown; period?: unknown };
	return isFiscalYear(candidate.fiscalYear) && isFiscalPeriodLabel(candidate.period);
}

/** Returns a fresh object so callers can never alias (and mutate) an input period. */
export function copyFiscalPeriod(period: FiscalPeriod): FiscalPeriod {
	return { fiscalYear: period.fiscalYear, period: period.period };
}
