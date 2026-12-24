import { MAX_REVIEW_YEAR, MIN_REVIEW_YEAR } from './researchValidation';
import type { ReviewDate } from './research';

/**
 * Future-date policy for review dates (decision O10b, TASK-050): a review date
 * is accepted when it is **no later than the current UTC calendar date plus one
 * calendar day, inclusive**. Real time zones run at most 14 hours ahead of UTC,
 * so a user's local "today" is never rejected, and no user time-zone setting is
 * needed.
 *
 * Pure and dependency-free (no clock is read here; the instant is injected), so
 * the one rule can be shared. The **server** applies it authoritatively with its
 * own injected clock; a browser may use it only for non-authoritative early
 * feedback. Only UTC calendar arithmetic is used: never locale parsing, local
 * time zones or the browser's time as an authority.
 *
 * The structural validator (`validateReviewDate`: real Gregorian date,
 * `YYYY-MM-DD`, years 1900–2100) runs first and independently; this policy
 * assumes a structurally valid date and compares it to the maximum.
 */
export const FUTURE_REVIEW_DATE_TOLERANCE_DAYS = 1;

const MILLISECONDS_PER_DAY = 86_400_000;

function pad(value: number, width: number): string {
	return String(value).padStart(width, '0');
}

/**
 * The latest acceptable review date for the instant `now`
 * (UTC date + {@link FUTURE_REVIEW_DATE_TOLERANCE_DAYS}), or `undefined` when the
 * instant is unusable: not a finite number, not a valid `Date`, or a UTC year
 * outside the supported review-year range. An unusable clock must never be
 * treated as "no limit", so callers fail the operation instead.
 */
export function latestAcceptableReviewDate(now: Date | number): ReviewDate | undefined {
	const milliseconds = typeof now === 'number' ? now : now instanceof Date ? now.getTime() : NaN;
	if (!Number.isFinite(milliseconds)) {
		return undefined;
	}
	const today = new Date(milliseconds);
	const year = today.getUTCFullYear();
	if (Number.isNaN(year) || year < MIN_REVIEW_YEAR || year > MAX_REVIEW_YEAR) {
		return undefined;
	}
	// Start of the current UTC day, then whole-day arithmetic: no DST, no local zone.
	const startOfTodayUtc = Date.UTC(year, today.getUTCMonth(), today.getUTCDate());
	const limit = new Date(
		startOfTodayUtc + FUTURE_REVIEW_DATE_TOLERANCE_DAYS * MILLISECONDS_PER_DAY
	);
	return `${pad(limit.getUTCFullYear(), 4)}-${pad(limit.getUTCMonth() + 1, 2)}-${pad(limit.getUTCDate(), 2)}`;
}

/**
 * Whether a **structurally valid** `YYYY-MM-DD` date lies beyond the tolerance.
 * Fixed-width ISO dates compare chronologically as plain strings. Returns
 * `undefined` for an unusable clock (see {@link latestAcceptableReviewDate}).
 */
export function isReviewDateInFuture(date: ReviewDate, now: Date | number): boolean | undefined {
	const latest = latestAcceptableReviewDate(now);
	return latest === undefined ? undefined : date > latest;
}
