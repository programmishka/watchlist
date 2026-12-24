import {
	MAX_FISCAL_YEAR,
	MIN_FISCAL_YEAR,
	type FiscalPeriod,
	type FiscalPeriodLabel
} from '../shared/fiscalPeriod';
import {
	MAX_MONITORING_FOCUS_LENGTH,
	MAX_REVIEW_COMMENT_LENGTH,
	MAX_SOURCE_URL_LENGTH,
	type AppendReviewDraft,
	type EditCurrentReviewDraft,
	type ResearchError,
	type ReviewFrequency,
	type ReviewType,
	type ThesisStatus
} from '../shared/research';
import type { ResearchDetailResponse, ResearchReviewDto } from '../shared/researchApi';
import { isReviewDateInFuture } from '../shared/researchDatePolicy';
import { suggestedReviewFrequency } from '../shared/researchSchedule';
import {
	isValidReviewDate,
	validateAppendReviewDraft,
	validateEditCurrentReviewDraft
} from '../shared/researchValidation';
import { fieldReasonMessage, REVIEW_FREQUENCY_LABELS } from './researchPresentation';

/**
 * The review form's model and its translation to the shared draft types
 * (TASK-051 §6). Pure: no DOM, no clock (the caller passes `now`), no network.
 *
 * Validation is **not** re-implemented here. The text is turned into the
 * `unknown` input the shared validators accept and they decide; this module
 * only maps their `(field, code)` errors to form fields and wording. Browser
 * validation is advisory: the server validates independently and stays
 * authoritative (including the O10b future-date rule).
 */

export type ReviewFormMode = 'append' | 'edit';

/** Append only: `INHERIT` omits the field (the lifecycle inherits it); `NONE` sends an explicit `null`. */
export type FrequencyChoice = 'INHERIT' | 'NONE' | ReviewFrequency;

/** Append only for `DEFAULT` (omit: lifecycle default); `NONE` is an explicit `null`; `SET` a period. */
export type OverrideChoice = 'DEFAULT' | 'NONE' | 'SET';

export interface ReviewFormValues {
	readonly reviewedAt: string;
	readonly reviewType: ReviewType;
	readonly fiscalYear: string;
	readonly period: FiscalPeriodLabel | '';
	readonly thesisStatus: ThesisStatus | '';
	readonly frequency: FrequencyChoice;
	readonly overrideChoice: OverrideChoice;
	readonly overrideFiscalYear: string;
	readonly overridePeriod: FiscalPeriodLabel | '';
	readonly monitoringFocus: string;
	readonly comment: string;
	readonly sourceUrl: string;
}

/** Form fields an error can attach to. `form` is a message about the whole draft. */
export type ReviewFormField =
	| 'reviewedAt'
	| 'reviewType'
	| 'reportingPeriod'
	| 'fiscalYear'
	| 'period'
	| 'thesisStatus'
	| 'frequency'
	| 'override'
	| 'overrideFiscalYear'
	| 'overridePeriod'
	| 'monitoringFocus'
	| 'comment'
	| 'sourceUrl'
	| 'form';

export type ReviewFormErrors = Partial<Record<ReviewFormField, string>>;

export type ParsedReviewForm =
	| { readonly ok: true; readonly mode: 'append'; readonly draft: AppendReviewDraft }
	| { readonly ok: true; readonly mode: 'edit'; readonly draft: EditCurrentReviewDraft }
	| { readonly ok: false; readonly errors: ReviewFormErrors };

// ---------------------------------------------------------------------------
// Initial values
// ---------------------------------------------------------------------------

function pad(value: number, width: number): string {
	return String(value).padStart(width, '0');
}

/**
 * The user's **local** calendar date as `YYYY-MM-DD` (a sensible default for a
 * new draft). It is built from local date parts, never through UTC, and is not
 * a date the server relies on.
 */
export function localDateString(now: Date): string {
	return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1, 2)}-${pad(now.getDate(), 2)}`;
}

/**
 * A new-review draft: local today, an earnings review, nothing chosen yet except
 * the suggested fiscal year, when the caller has one (see
 * {@link buildFormContext}). It is part of the starting values, so an untouched
 * form is not dirty; the user can change it or choose "Choose…" to leave the
 * period unset.
 */
export function newReviewValues(now: Date, fiscalYear?: number): ReviewFormValues {
	return {
		reviewedAt: localDateString(now),
		reviewType: 'EARNINGS',
		fiscalYear: fiscalYear === undefined ? '' : String(fiscalYear),
		period: '',
		thesisStatus: '',
		frequency: 'INHERIT',
		overrideChoice: 'DEFAULT',
		overrideFiscalYear: '',
		overridePeriod: '',
		monitoringFocus: '',
		comment: '',
		sourceUrl: ''
	};
}

/**
 * A correction draft that **echoes** every stored value, so that nothing is
 * cleared by omission: frequency and override are always explicit.
 */
export function reviewValuesFromReview(review: ResearchReviewDto): ReviewFormValues {
	const override = review.nextReviewPeriodOverride;
	return {
		reviewedAt: review.reviewedAt,
		reviewType: review.reviewType,
		fiscalYear:
			review.reportingPeriod === undefined ? '' : String(review.reportingPeriod.fiscalYear),
		period: review.reportingPeriod?.period ?? '',
		thesisStatus: review.thesisStatus,
		frequency: review.reviewFrequency ?? 'NONE',
		overrideChoice: override === undefined ? 'NONE' : 'SET',
		overrideFiscalYear: override === undefined ? '' : String(override.fiscalYear),
		overridePeriod: override?.period ?? '',
		monitoringFocus: review.monitoringFocus ?? '',
		comment: review.comment ?? '',
		sourceUrl: review.sourceUrl ?? ''
	};
}

export function reviewValuesEqual(a: ReviewFormValues, b: ReviewFormValues): boolean {
	return (Object.keys(a) as (keyof ReviewFormValues)[]).every((key) => a[key] === b[key]);
}

/** The thesis-based frequency suggestion. Assistance only: never applied automatically. */
export function suggestedFrequencyFor(thesis: ThesisStatus | ''): ReviewFrequency | undefined {
	return thesis === '' ? undefined : suggestedReviewFrequency(thesis);
}

// ---------------------------------------------------------------------------
// Parsing through the shared validators
// ---------------------------------------------------------------------------

function periodInput(year: string, period: string, required: boolean): unknown {
	const trimmedYear = year.trim();
	if (!required && trimmedYear === '' && period === '') {
		return undefined;
	}
	return {
		// A non-numeric year becomes NaN, which the shared validator rejects as
		// INVALID_FISCAL_YEAR; nothing is rounded or inferred.
		fiscalYear: /^[0-9]{1,4}$/.test(trimmedYear) ? Number(trimmedYear) : Number.NaN,
		period: period === '' ? undefined : period
	};
}

function rawDraftInput(values: ReviewFormValues): Record<string, unknown> {
	const raw: Record<string, unknown> = {
		reviewedAt: values.reviewedAt === '' ? undefined : values.reviewedAt,
		reviewType: values.reviewType,
		thesisStatus: values.thesisStatus === '' ? undefined : values.thesisStatus,
		// A fiscal year alone is not a reporting period: for an event-driven review, where the
		// period is optional, no chosen period means none is recorded (the year may be preselected).
		reportingPeriod:
			values.reviewType === 'EVENT_DRIVEN' && values.period === ''
				? undefined
				: periodInput(values.fiscalYear, values.period, false),
		monitoringFocus: values.monitoringFocus,
		comment: values.comment,
		sourceUrl: values.sourceUrl
	};

	// Explicit intent (TASK-051 §6): omitted / null / value are three different things.
	if (values.frequency === 'NONE') {
		raw.reviewFrequency = null;
	} else if (values.frequency !== 'INHERIT') {
		raw.reviewFrequency = values.frequency;
	}
	// `INHERIT` stays omitted. On a correction the shared validator then reports
	// REQUIRED, which is the intended guard against clearing by omission.

	if (values.overrideChoice === 'NONE') {
		raw.nextReviewPeriodOverride = null;
	} else if (values.overrideChoice === 'SET') {
		raw.nextReviewPeriodOverride = periodInput(
			values.overrideFiscalYear,
			values.overridePeriod,
			true
		);
	}
	return raw;
}

function formFieldFor(field: string): ReviewFormField {
	if (field === 'reviewedAt' || field === 'reviewType' || field === 'thesisStatus') {
		return field;
	}
	// A sub-field error belongs to exactly one control; only a whole-period error
	// (nothing chosen at all) concerns the group.
	if (field === 'reportingPeriod.fiscalYear') {
		return 'fiscalYear';
	}
	if (field === 'reportingPeriod.period') {
		return 'period';
	}
	if (field === 'reportingPeriod' || field.startsWith('reportingPeriod.')) {
		return 'reportingPeriod';
	}
	if (field === 'reviewFrequency') {
		return 'frequency';
	}
	if (field === 'nextReviewPeriodOverride.fiscalYear') {
		return 'overrideFiscalYear';
	}
	if (field === 'nextReviewPeriodOverride.period') {
		return 'overridePeriod';
	}
	if (field === 'nextReviewPeriodOverride' || field.startsWith('nextReviewPeriodOverride.')) {
		return 'override';
	}
	if (field === 'monitoringFocus' || field === 'comment' || field === 'sourceUrl') {
		return field;
	}
	return 'form';
}

/** Length of the URL as the shared validator normalizes it, when it can be parsed at all. */
function normalizedUrlLength(raw: string): number | undefined {
	try {
		return new URL(raw.trim()).href.length;
	} catch {
		return undefined;
	}
}

function errorMessage(
	field: ReviewFormField,
	code: string,
	values: ReviewFormValues,
	subField: string
): string {
	if (field === 'fiscalYear' || field === 'overrideFiscalYear') {
		return `Choose a fiscal year between ${MIN_FISCAL_YEAR} and ${MAX_FISCAL_YEAR}.`;
	}
	if (field === 'period' || field === 'overridePeriod') {
		return 'Choose a period.';
	}
	if (code === 'REQUIRED') {
		switch (field) {
			case 'reviewedAt':
				return 'Enter the review date.';
			case 'thesisStatus':
				return 'Choose a thesis status.';
			case 'frequency':
				return 'Choose a review frequency.';
			case 'reportingPeriod':
				return subField.endsWith('.period')
					? 'Choose a fiscal period.'
					: 'Enter the fiscal year and period.';
			case 'override':
				return 'Enter the fiscal year and period of the manual override.';
		}
	}
	if (code === 'INVALID_ENUM' && field === 'thesisStatus') {
		return 'Choose a thesis status.';
	}
	if (code === 'TOO_LONG') {
		switch (field) {
			case 'monitoringFocus':
				return `Use at most ${MAX_MONITORING_FOCUS_LENGTH} characters.`;
			case 'comment':
				return `Use at most ${MAX_REVIEW_COMMENT_LENGTH.toLocaleString('en')} characters.`;
			case 'sourceUrl': {
				const length = normalizedUrlLength(values.sourceUrl);
				return length === undefined
					? `The link must be at most ${MAX_SOURCE_URL_LENGTH.toLocaleString('en')} characters.`
					: `The normalized link is ${length.toLocaleString('en')} characters; the maximum is ${MAX_SOURCE_URL_LENGTH.toLocaleString('en')}.`;
			}
		}
	}
	if (code === 'CONTROL_CHARACTER' && field !== 'comment') {
		return 'This field must be a single line without tabs or other control characters.';
	}
	if (code === 'CONTROL_CHARACTER') {
		return 'Remove tabs and other control characters. Line breaks are allowed.';
	}
	return fieldReasonMessage(code);
}

/**
 * Maps the server's closed vocabulary of field rejections (`details.fields`)
 * onto form fields, so a server rejection is shown next to the input.
 */
export function mapServerFieldErrors(
	fields: readonly { readonly field: string; readonly reason: string }[]
): ReviewFormErrors {
	const result: ReviewFormErrors = {};
	for (const { field, reason } of fields) {
		result[formFieldFor(field)] ??= fieldReasonMessage(reason);
	}
	return result;
}

function mapErrors(errors: readonly ResearchError[], values: ReviewFormValues): ReviewFormErrors {
	const result: ReviewFormErrors = {};
	for (const error of errors) {
		const field = formFieldFor(error.field);
		// Keep the first message per field: it is the most fundamental one.
		result[field] ??= errorMessage(field, error.code, values, error.field);
	}
	return result;
}

/**
 * Validates the form through the shared validators and returns either the
 * normalized shared draft (ready to become a request) or field errors. Nothing
 * is truncated or rounded.
 */
export function parseReviewForm(values: ReviewFormValues, mode: ReviewFormMode): ParsedReviewForm {
	const raw = rawDraftInput(values);
	if (mode === 'append') {
		const result = validateAppendReviewDraft(raw);
		return result.ok
			? { ok: true, mode: 'append', draft: result.value }
			: { ok: false, errors: mapErrors(result.errors, values) };
	}
	const result = validateEditCurrentReviewDraft(raw);
	return result.ok
		? { ok: true, mode: 'edit', draft: result.value }
		: { ok: false, errors: mapErrors(result.errors, values) };
}

/**
 * Advisory only: the browser clock is **not** the authority. The server
 * decides with its own UTC clock (O10b: UTC today + 1 day). Returns a warning
 * to show, never a validation failure.
 */
export function futureDateAdvisory(values: ReviewFormValues, now: Date): string | undefined {
	if (!isValidReviewDate(values.reviewedAt)) {
		return undefined;
	}
	return isReviewDateInFuture(values.reviewedAt, now) === true
		? 'This date is later than tomorrow (UTC). The server will reject dates beyond UTC today plus one day.'
		: undefined;
}

// ---------------------------------------------------------------------------
// Semantic comparison (unchanged-correction suppression)
// ---------------------------------------------------------------------------

function samePeriod(
	a: FiscalPeriod | undefined | null,
	b: FiscalPeriod | undefined | null
): boolean {
	if (a === undefined || a === null || b === undefined || b === null) {
		return (a ?? undefined) === (b ?? undefined);
	}
	return a.fiscalYear === b.fiscalYear && a.period === b.period;
}

/**
 * `true` when the validated, normalized correction draft would store exactly
 * what the review already holds. The comparison is semantic (normalized
 * values and explicit intent), not a comparison of the formatted text: an
 * accepted no-op correction is still a revisioned mutation on the server
 * (ADR-015), so the client does not send one.
 */
export function isUnchangedCorrection(
	review: ResearchReviewDto,
	draft: EditCurrentReviewDraft
): boolean {
	return (
		review.reviewedAt === draft.reviewedAt &&
		review.reviewType === draft.reviewType &&
		review.thesisStatus === draft.thesisStatus &&
		samePeriod(review.reportingPeriod, draft.reportingPeriod) &&
		(review.reviewFrequency ?? null) === draft.reviewFrequency &&
		samePeriod(review.nextReviewPeriodOverride ?? null, draft.nextReviewPeriodOverride) &&
		review.monitoringFocus === draft.monitoringFocus &&
		review.comment === draft.comment &&
		review.sourceUrl === draft.sourceUrl
	);
}

// ---------------------------------------------------------------------------
// Form context and intent choices
// ---------------------------------------------------------------------------

/**
 * What the form needs to know about the symbol to offer the right choices:
 * no rule, only the stored facts the choices are worded around. The mapping of
 * a choice to the three-state payload stays in {@link rawDraftInput}.
 */
export interface ReviewFormContext {
	readonly mode: ReviewFormMode;
	/** The symbol has no review yet. */
	readonly isFirstReview: boolean;
	/** The current review's resolved frequency (what an omitted frequency inherits). */
	readonly existingFrequency?: ReviewFrequency;
	/** The current review's manual next-review period. */
	readonly existingOverride?: FiscalPeriod;
	/**
	 * The suggested reporting fiscal year, which also centres the year window: the current
	 * calendar year for a first review, the last reviewed fiscal year (else the calendar year)
	 * for a later one, the stored year for a correction. A new review starts with it selected.
	 */
	readonly reportingYearAnchor: number;
	/** Centre of the convenient fiscal-year window for the manual next-review period. */
	readonly overrideYearAnchor: number;
}

function clampFiscalYear(year: number): number {
	return Math.min(MAX_FISCAL_YEAR, Math.max(MIN_FISCAL_YEAR, year));
}

/**
 * Builds the form context from the authoritative detail. The current calendar
 * year (from the injected clock) only **suggests** where the year list starts;
 * it is never inferred as the company's reporting period, and nothing is
 * pre-selected. A correction centres on the stored value, so it stays visible.
 */
export function buildFormContext(
	detail: ResearchDetailResponse | undefined,
	mode: ReviewFormMode,
	now: Date
): ReviewFormContext {
	const calendarYear = clampFiscalYear(now.getFullYear());
	if (detail === undefined || !detail.assessed) {
		return {
			mode,
			isFirstReview: true,
			reportingYearAnchor: calendarYear,
			overrideYearAnchor: calendarYear
		};
	}
	const { currentReview, summary } = detail;
	// The last reviewed fiscal year: the latest reviewed earnings period, else the current
	// review's own reporting period.
	const lastReviewedYear =
		summary.lastReviewedEarningsPeriod?.fiscalYear ?? currentReview.reportingPeriod?.fiscalYear;
	const reportingYearAnchor =
		mode === 'edit'
			? (currentReview.reportingPeriod?.fiscalYear ?? lastReviewedYear ?? calendarYear)
			: (lastReviewedYear ?? calendarYear);
	return {
		mode,
		isFirstReview: false,
		...(currentReview.reviewFrequency !== undefined && {
			existingFrequency: currentReview.reviewFrequency
		}),
		...(currentReview.nextReviewPeriodOverride !== undefined && {
			existingOverride: currentReview.nextReviewPeriodOverride
		}),
		reportingYearAnchor,
		overrideYearAnchor:
			currentReview.nextReviewPeriodOverride?.fiscalYear ??
			summary.nextReviewPeriod?.fiscalYear ??
			reportingYearAnchor
	};
}

export interface ReviewChoice<T extends string> {
	readonly value: T;
	readonly label: string;
}

/**
 * The frequency radios. `INHERIT` (omit) exists for an append only; a
 * correction always states the value. "Not set" and "No scheduled review" stay
 * two choices: omission and an explicit `null` are different intents even when
 * the stored result is the same.
 */
export function frequencyChoices(context: ReviewFormContext): ReviewChoice<FrequencyChoice>[] {
	const choices: ReviewChoice<FrequencyChoice>[] = [];
	if (context.mode === 'append') {
		choices.push({
			value: 'INHERIT',
			label:
				context.existingFrequency === undefined
					? 'Not set'
					: `Keep existing (${REVIEW_FREQUENCY_LABELS[context.existingFrequency]})`
		});
	}
	for (const value of ['ANNUALLY', 'SEMI_ANNUALLY', 'QUARTERLY'] as const) {
		choices.push({ value, label: REVIEW_FREQUENCY_LABELS[value] });
	}
	choices.push({ value: 'NONE', label: 'No scheduled review' });
	return choices;
}

/** The form's manual-period fields describe exactly this period. */
export function manualPeriodMatches(
	values: Pick<ReviewFormValues, 'overrideFiscalYear' | 'overridePeriod'>,
	period: FiscalPeriod | undefined
): boolean {
	return (
		period !== undefined &&
		values.overrideFiscalYear.trim() === String(period.fiscalYear) &&
		values.overridePeriod === period.period
	);
}

/**
 * The next-review-period radios, worded for what is stored. Only choices that
 * apply are offered: "Keep existing manual period" exists only when there is
 * one, and the explicit "Reset" (a `null`) only then as well. A draft already
 * holding another choice keeps it representable.
 */
export function overrideChoices(
	context: ReviewFormContext,
	values: ReviewFormValues
): ReviewChoice<OverrideChoice>[] {
	const existing = context.existingOverride;
	const choices: ReviewChoice<OverrideChoice>[] = [];
	const manualLabel =
		existing === undefined
			? 'Set period manually'
			: // Choosing it offers the existing period, so it reads as "keep" until the fields differ.
				values.overrideChoice === 'SET' && !manualPeriodMatches(values, existing)
				? 'Change manual period'
				: 'Keep existing manual period';

	if (context.mode === 'append') {
		choices.push({
			value: 'DEFAULT',
			label: existing === undefined ? 'Use automatic schedule' : 'Apply standard handling'
		});
		choices.push({ value: 'SET', label: manualLabel });
		if (existing !== undefined) {
			choices.push({ value: 'NONE', label: 'Reset to automatic schedule' });
		} else if (values.overrideChoice === 'NONE') {
			choices.push({ value: 'NONE', label: 'Clear any manual period' });
		}
	} else if (existing !== undefined) {
		choices.push({ value: 'SET', label: manualLabel });
		choices.push({ value: 'NONE', label: 'Reset to automatic schedule' });
	} else {
		choices.push({ value: 'NONE', label: 'Use automatic schedule' });
		choices.push({ value: 'SET', label: manualLabel });
	}
	return choices;
}

/**
 * The value changes for picking a next-review-period choice. Leaving `SET`
 * restores the manual fields to their starting state (the stored period of a
 * correction, otherwise empty) so toggling back and forth never leaves stray
 * input behind. Choosing `SET` offers the existing manual period, so keeping
 * it is one click and changing it starts from it.
 */
export function overridePatchFor(
	choice: OverrideChoice,
	values: ReviewFormValues,
	context: ReviewFormContext,
	automaticPeriod?: FiscalPeriod
): Partial<ReviewFormValues> {
	const existing = context.existingOverride;
	if (choice === 'SET') {
		if (values.overrideChoice === 'SET') {
			return {};
		}
		if (existing !== undefined) {
			return {
				overrideChoice: 'SET',
				overrideFiscalYear: String(existing.fiscalYear),
				overridePeriod: existing.period
			};
		}
		// Nothing stored: start from the automatically calculated fiscal year, when there is one.
		// Only the year is suggested; the period stays the user's choice.
		return {
			overrideChoice: 'SET',
			...(automaticPeriod !== undefined &&
				values.overrideFiscalYear === '' && {
					overrideFiscalYear: String(automaticPeriod.fiscalYear)
				})
		};
	}
	const restore = context.mode === 'edit' ? existing : undefined;
	return {
		overrideChoice: choice,
		overrideFiscalYear: restore === undefined ? '' : String(restore.fiscalYear),
		overridePeriod: restore === undefined ? '' : restore.period
	};
}
