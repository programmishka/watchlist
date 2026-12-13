import type { FiscalPeriod, FiscalPeriodLabel } from '../shared/fiscalPeriod';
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
import type { ResearchReviewDto } from '../shared/researchApi';
import { isReviewDateInFuture } from '../shared/researchDatePolicy';
import { suggestedReviewFrequency } from '../shared/researchSchedule';
import {
	isValidReviewDate,
	validateAppendReviewDraft,
	validateEditCurrentReviewDraft
} from '../shared/researchValidation';
import { fieldReasonMessage } from './researchPresentation';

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
	| 'thesisStatus'
	| 'frequency'
	| 'override'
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

/** A blank new-review draft: local today, an earnings review, nothing chosen yet. */
export function newReviewValues(now: Date): ReviewFormValues {
	return {
		reviewedAt: localDateString(now),
		reviewType: 'EARNINGS',
		fiscalYear: '',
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
		reportingPeriod: periodInput(values.fiscalYear, values.period, false),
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
	if (field === 'reportingPeriod' || field.startsWith('reportingPeriod.')) {
		return 'reportingPeriod';
	}
	if (field === 'reviewFrequency') {
		return 'frequency';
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
