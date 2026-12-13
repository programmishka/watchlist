import type { FiscalPeriod } from '../shared/fiscalPeriod';
import { isValidReviewDate } from '../shared/researchValidation';
import { parseStockSymbol } from '../shared/stockSymbol';
import type { StockAllocationResponse, WatchlistStock } from './watchlistApi';
import type {
	NextReviewPeriodSource,
	ResearchSummary,
	ReviewFrequency,
	ReviewType,
	ThesisStatus
} from '../shared/research';

/**
 * Pure, DOM-free Research presentation helpers (TASK-051): English labels,
 * indicator state/presentation and stable-code error wording. Nothing here
 * calls the API or holds state, and nothing derives a business rule.
 */

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------

export const THESIS_STATUS_LABELS: Readonly<Record<ThesisStatus, string>> = {
	INTACT: 'Intact',
	UNDER_OBSERVATION: 'Under observation',
	AT_RISK: 'At risk'
};

export const REVIEW_FREQUENCY_LABELS: Readonly<Record<ReviewFrequency, string>> = {
	ANNUALLY: 'Annually',
	SEMI_ANNUALLY: 'Semi-annually',
	QUARTERLY: 'Quarterly'
};

export const REVIEW_TYPE_LABELS: Readonly<Record<ReviewType, string>> = {
	EARNINGS: 'Earnings review',
	EVENT_DRIVEN: 'Event-driven review'
};

/** Shown wherever a date, period or value is missing. Never a fabricated value. */
export const MISSING_RESEARCH_VALUE = '—';

/**
 * User-facing fiscal period: `FY2027` for a full year, `Q3 FY2026` and
 * `H1 FY2026` otherwise. The **reported** label is preserved: a stored `Q4` or
 * `H2` is never shown as `FY`. Presentation only; scheduling output stays the
 * domain's responsibility.
 */
export function formatFiscalPeriod(period: FiscalPeriod | undefined): string {
	if (period === undefined) {
		return MISSING_RESEARCH_VALUE;
	}
	return period.period === 'FY'
		? `FY${period.fiscalYear}`
		: `${period.period} FY${period.fiscalYear}`;
}

/**
 * Date-only review date in the browser's locale (`13.12.2026` in de-DE,
 * `12/13/2026` in en-US). The validated `YYYY-MM-DD` is turned into a UTC
 * instant and formatted in UTC, so no timezone can move the calendar day. A
 * missing value is a dash; a malformed one is returned unchanged rather than
 * guessed. Drafts, the API and storage keep `YYYY-MM-DD`.
 */
export function formatReviewDate(
	value: string | undefined,
	locale?: string | readonly string[]
): string {
	if (value === undefined) {
		return MISSING_RESEARCH_VALUE;
	}
	if (!isValidReviewDate(value)) {
		return value;
	}
	const [year, month, day] = value.split('-').map(Number);
	return new Intl.DateTimeFormat(locale as string | string[] | undefined, {
		timeZone: 'UTC',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).format(new Date(Date.UTC(year, month - 1, day)));
}

/**
 * How the next review period was established. `Not scheduled` means no period
 * could be determined (no frequency, no earnings review yet, or the calendar
 * limit); it is **never** a calendar due date and never "overdue".
 */
export type ScheduleKind = 'automatic' | 'manual' | 'not-scheduled';

export function scheduleKindOf(source: NextReviewPeriodSource | undefined): ScheduleKind {
	return source === 'override' ? 'manual' : source === 'automatic' ? 'automatic' : 'not-scheduled';
}

export const SCHEDULE_KIND_LABELS: Readonly<Record<ScheduleKind, string>> = {
	automatic: 'Automatic schedule',
	manual: 'Manual schedule',
	'not-scheduled': 'Not scheduled'
};

export function nextReviewScheduleLabel(source: NextReviewPeriodSource | undefined): string {
	return SCHEDULE_KIND_LABELS[scheduleKindOf(source)];
}

/** `Not set` for a review without a frequency (a wording, not a stored value). */
export function formatReviewFrequency(frequency: ReviewFrequency | undefined): string {
	return frequency === undefined ? 'Not set' : REVIEW_FREQUENCY_LABELS[frequency];
}

// ---------------------------------------------------------------------------
// Indicator
// ---------------------------------------------------------------------------

/**
 * The six distinguishable states of a stock's Research status (TASK-051 §4).
 * `unknown` is **never** "Not assessed": the symbol is not covered by an
 * authoritative response (for example beyond a truncated membership).
 */
export type ResearchIndicatorState =
	| { readonly kind: 'loading' }
	| { readonly kind: 'unavailable' }
	| { readonly kind: 'unknown'; readonly truncated: boolean }
	| { readonly kind: 'not-assessed' }
	| { readonly kind: 'assessed'; readonly summary: ResearchSummary };

export type ResearchIndicatorGlyph =
	'loading' | 'unavailable' | 'unknown' | 'not-assessed' | 'intact' | 'observation' | 'risk';

export interface ResearchIndicatorPresentation {
	/** Short visible/spoken status: `Intact`, `Not assessed`, `Research unavailable`, … */
	readonly label: string;
	/** Selects the glyph shape; the shape is a non-colour cue. */
	readonly glyph: ResearchIndicatorGlyph;
	/** Longer description of the state. */
	readonly description: string;
	/** The complete native hover tooltip: the status with everything the Table cannot show. */
	readonly tooltip: string;
}

type IndicatorBase = Omit<ResearchIndicatorPresentation, 'tooltip'>;

const NOT_COVERED_DESCRIPTION =
	'Research status is not loaded for this stock. Open details to check it.';

export function presentIndicator(state: ResearchIndicatorState): ResearchIndicatorPresentation {
	const base = describeIndicator(state);
	// An assessed description already starts with the thesis; the other states
	// name themselves first.
	return {
		...base,
		tooltip: state.kind === 'assessed' ? base.description : `${base.label}. ${base.description}`
	};
}

function describeIndicator(state: ResearchIndicatorState): IndicatorBase {
	switch (state.kind) {
		case 'loading':
			return {
				label: 'Loading research',
				glyph: 'loading',
				description: 'Research status is loading.'
			};
		case 'unavailable':
			return {
				label: 'Research unavailable',
				glyph: 'unavailable',
				description: 'Research status could not be loaded. This is not the same as Not assessed.'
			};
		case 'unknown':
			return {
				label: 'Research not loaded',
				glyph: 'unknown',
				description: state.truncated
					? 'Research status is only loaded for the first 1,000 stocks of this watchlist.'
					: NOT_COVERED_DESCRIPTION
			};
		case 'not-assessed':
			return {
				label: 'Not assessed',
				glyph: 'not-assessed',
				description: 'No research review has been recorded for this stock.'
			};
		case 'assessed': {
			const { summary } = state;
			const label = THESIS_STATUS_LABELS[summary.thesisStatus];
			const next =
				summary.nextReviewPeriod === undefined
					? ' Not scheduled.'
					: ` Next review period: ${formatFiscalPeriod(summary.nextReviewPeriod)} (${nextReviewScheduleLabel(summary.nextReviewPeriodSource)}).`;
			const glyph: ResearchIndicatorGlyph =
				summary.thesisStatus === 'INTACT'
					? 'intact'
					: summary.thesisStatus === 'UNDER_OBSERVATION'
						? 'observation'
						: 'risk';
			return {
				label,
				glyph,
				description: `Thesis: ${label}. Last review ${formatReviewDate(summary.lastFundamentalReviewDate)}.${next}`
			};
		}
	}
}

/** Accessible name of the per-stock control: always the symbol and the status. */
export function indicatorAccessibleName(symbol: string, state: ResearchIndicatorState): string {
	return `Research for ${symbol}: ${presentIndicator(state).label}. Open details`;
}

// ---------------------------------------------------------------------------
// Error wording (stable codes only; server message text is never displayed)
// ---------------------------------------------------------------------------

const ERROR_MESSAGES: Readonly<Record<string, string>> = {
	NETWORK_ERROR: 'Unable to reach the server. Check your connection and try again.',
	INVALID_RESPONSE: 'The server sent a response that could not be read.',
	UNAUTHENTICATED: 'Your session is no longer valid. Reload the page and sign in again.',
	PERSISTENCE_ERROR: 'Research is temporarily unavailable.',
	INTERNAL_ERROR: 'Research is temporarily unavailable.',
	INVALID_SYMBOL: 'This symbol cannot be researched.',
	WATCHLIST_NOT_FOUND: 'This watchlist no longer exists.',
	RESEARCH_CONFLICT: 'This research changed since you opened it.',
	RESEARCH_REVIEW_NOT_EDITABLE: 'The review you were correcting is no longer the current review.',
	RESEARCH_REVIEW_NOT_FOUND: 'The review you were correcting no longer exists.',
	RESEARCH_RETRY_KEY_REUSED: 'This save clashed with an earlier attempt. Try saving again.',
	RESEARCH_HISTORY_LIMIT_REACHED: 'This stock already has the maximum of 200 reviews.',
	RESEARCH_SYMBOL_LIMIT_REACHED: 'You have reached the maximum of 1,000 researched stocks.',
	STORAGE_BUDGET_EXCEEDED:
		'The research storage limit has been reached, so nothing more can be added.',
	PAYLOAD_TOO_LARGE: 'The review is too large to save. Shorten the text and try again.',
	INVALID_RESEARCH_REVIEW: 'The server rejected some fields of this review.'
};

export const GENERIC_RESEARCH_ERROR_MESSAGE = 'Research could not complete this request.';

export function researchErrorMessage(code: string): string {
	return ERROR_MESSAGES[code] ?? GENERIC_RESEARCH_ERROR_MESSAGE;
}

/** Wording for the server's closed vocabulary of field-rejection reasons. */
const FIELD_REASON_MESSAGES: Readonly<Record<string, string>> = {
	REQUIRED: 'This field is required.',
	INVALID_TYPE: 'This value has the wrong type.',
	INVALID_ENUM: 'Choose one of the listed options.',
	INVALID_FISCAL_YEAR: 'Enter a fiscal year between 1900 and 2100.',
	INVALID_FISCAL_PERIOD: 'Choose a fiscal period.',
	REPORTING_PERIOD_REQUIRED: 'Earnings reviews need a reporting period.',
	INVALID_DATE: 'Enter a real date between 1900 and 2100.',
	TOO_LONG: 'This text is too long.',
	MALFORMED_UNICODE: 'This text contains invalid Unicode characters.',
	CONTROL_CHARACTER: 'Remove control characters from this text.',
	INVALID_URL: 'Enter a complete web address, for example https://example.com/report.',
	URL_SCHEME_NOT_ALLOWED: 'Only http and https links are allowed.',
	URL_CREDENTIALS_NOT_ALLOWED: 'Remove the user name and password from the link.',
	URL_UNSAFE_CHARACTER: 'The link must not contain a backslash or a double quote.',
	INVALID_GENERATION: 'This research changed since you opened it. Reload and try again.',
	INVALID_REVISION: 'This research changed since you opened it. Reload and try again.',
	INVALID_RETRY_KEY: 'This save could not be identified. Try saving again.',
	DATE_IN_FUTURE: 'The review date is later than the server allows (UTC today plus one day).'
};

export function fieldReasonMessage(reason: string): string {
	return FIELD_REASON_MESSAGES[reason] ?? 'This value was rejected.';
}

// ---------------------------------------------------------------------------
// Read-only Valuation context shown beside the Research detail
// ---------------------------------------------------------------------------

/**
 * The Valuation values the drawer shows for orientation. They are copied from
 * the already loaded Watchlist row for display only: never persisted with a
 * review and never recalculated.
 */
export interface ResearchValuationContext {
	readonly name?: string;
	readonly price?: number;
	readonly currency?: string;
	readonly targetPrice?: number;
	readonly distanceToTarget?: number;
	readonly savingsAmount?: number;
}

/** Plain-text-only link target: an absolute http(s) URL, otherwise `undefined`. */
export function safeHttpUrl(value: string | undefined): string | undefined {
	if (value === undefined) {
		return undefined;
	}
	try {
		const url = new URL(value);
		return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : undefined;
	} catch {
		return undefined;
	}
}

/**
 * Finds the loaded Watchlist row of a Research symbol and copies the values
 * the drawer shows. Matching uses the canonical symbol, so a legacy stored
 * `aapl` still matches the Research identity `AAPL`. `undefined` when the
 * stock is not in the loaded Watchlist (Research is independent of membership).
 */
export function valuationContextFor(
	stocks: readonly WatchlistStock[] | undefined,
	researchSymbol: string,
	allocationBySymbol: ReadonlyMap<string, StockAllocationResponse> | undefined
): ResearchValuationContext | undefined {
	const stock = stocks?.find(
		(candidate) => parseStockSymbol(candidate.symbol).symbol === researchSymbol
	);
	if (stock === undefined) {
		return undefined;
	}
	return {
		name: stock.name,
		price: stock.price,
		currency: stock.currency,
		targetPrice: stock.targetPrice,
		distanceToTarget: stock.distanceToTarget,
		savingsAmount: allocationBySymbol?.get(stock.symbol)?.savingsAmount
	};
}

/**
 * Why no next review period exists, from the summary alone: a statement of the
 * missing input, never a prediction and never an overdue notice.
 */
export function notScheduledReason(summary: ResearchSummary): string {
	if (summary.reviewFrequency === undefined) {
		return 'No review frequency is set.';
	}
	if (summary.lastReviewedEarningsPeriod === undefined) {
		return 'No earnings review with a reporting period has been recorded yet.';
	}
	return 'No further period can be scheduled.';
}

/** The glyph a stored thesis status is drawn with (shared by the indicator, header and thesis options). */
export function thesisGlyph(status: ThesisStatus): ResearchIndicatorGlyph {
	return status === 'INTACT' ? 'intact' : status === 'UNDER_OBSERVATION' ? 'observation' : 'risk';
}

/** Option text of a fiscal period label; the stored label itself never changes. */
export const FISCAL_PERIOD_OPTION_TEXT: Readonly<Record<string, string>> = {
	FY: 'FY (full year)'
};
