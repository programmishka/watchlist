import { isFiscalPeriodLabel, isFiscalYear, type FiscalPeriod } from './fiscalPeriod';
import {
	MAX_MONITORING_FOCUS_LENGTH,
	MAX_REVIEW_COMMENT_LENGTH,
	MAX_SOURCE_URL_INPUT_LENGTH,
	MAX_SOURCE_URL_LENGTH,
	REVIEW_FREQUENCIES,
	REVIEW_TYPES,
	THESIS_STATUSES,
	type AppendReviewDraft,
	type EditCurrentReviewDraft,
	type ResearchError,
	type ResearchErrorCode,
	type ResearchResult,
	type ReviewDate,
	type ReviewDraftFields,
	type ReviewFrequency,
	type ReviewType,
	type ThesisStatus
} from './research';
import { parseStockSymbol } from './stockSymbol';

/**
 * Shared pure validation for Stock Research input (TASK-048). Validates
 * actual runtime values (inputs are `unknown`), never throws, never performs
 * I/O, and consults no clock.
 *
 * ## Deliberately out of scope here
 *
 * - **Future-date policy (O10b).** Whether `reviewedAt` may lie in the future
 *   depends on the current time, so it is *not* part of this structural
 *   validator. The proposed rule — reject a date after `todayUTC + 1 day`,
 *   using the server clock only — is **not yet approved**; its authoritative
 *   enforcement is deferred to TASK-050 (the application service, where the
 *   clock is injected).
 * - **Capacity** (200 reviews/symbol, 1,000 symbols/user): TASK-049.
 * - **Transport size** (8 KiB research cap, 4 KiB default): a future API
 *   requirement; no request-body change is made here.
 *
 * ## Free-text rules (exact behavior)
 *
 * For every free-text field the order is: type check → bounded-length guard
 * (URL only) → **scan the raw value** for malformed Unicode and control
 * characters → (comment only: line-ending normalization happens *before* the
 * scan) → trim → measure → store. Scanning precedes trimming because
 * `String.prototype.trim` removes `\t \n \v \f \r`, which would otherwise
 * hide prohibited characters at the edges.
 *
 * - Rejected: lone surrogates (malformed Unicode) and C0 (U+0000–U+001F),
 *   DEL (U+007F) and C1 (U+0080–U+009F) controls — including TAB.
 * - Only the comment may contain LF; its CRLF and lone CR are normalized to
 *   LF first. Monitoring Focus and Source URL accept no control characters.
 * - Lengths are UTF-16 code units (`string.length`), measured after
 *   normalization and trimming; an astral character counts as two.
 * - No Unicode (NFC/NFKC) normalization is applied and no HTML is
 *   interpreted.
 * - `undefined`, `null`, and text that is empty after trimming all normalize
 *   to **absence** (`undefined`).
 */

// ---------------------------------------------------------------------------
// Result helpers
// ---------------------------------------------------------------------------

function ok<T>(value: T): ResearchResult<T> {
	return { ok: true, value };
}

function fail<T>(field: string, code: ResearchErrorCode): ResearchResult<T> {
	return { ok: false, errors: [{ field, code }] };
}

function isPlainObjectLike(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// ---------------------------------------------------------------------------
// Review date (date-only, no timezone)
// ---------------------------------------------------------------------------

export const MIN_REVIEW_YEAR = 1900;
export const MAX_REVIEW_YEAR = 2100;

const REVIEW_DATE_PATTERN = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;

function isLeapYear(year: number): boolean {
	return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
	if (month === 2) {
		return isLeapYear(year) ? 29 : 28;
	}
	return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

/**
 * Structural check: strict `YYYY-MM-DD`, a real calendar date (leap years
 * included), year 1900–2100. Pure string/integer arithmetic — no `Date`, no
 * timezone, no clock.
 */
export function isValidReviewDate(value: unknown): value is ReviewDate {
	if (typeof value !== 'string') {
		return false;
	}
	const match = REVIEW_DATE_PATTERN.exec(value);
	if (match === null) {
		return false;
	}
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	return (
		year >= MIN_REVIEW_YEAR &&
		year <= MAX_REVIEW_YEAR &&
		month >= 1 &&
		month <= 12 &&
		day >= 1 &&
		day <= daysInMonth(year, month)
	);
}

export function validateReviewDate(
	value: unknown,
	field = 'reviewedAt'
): ResearchResult<ReviewDate> {
	if (value === undefined || value === null) {
		return fail(field, 'REQUIRED');
	}
	if (typeof value !== 'string') {
		return fail(field, 'INVALID_TYPE');
	}
	return isValidReviewDate(value) ? ok(value) : fail(field, 'INVALID_DATE');
}

// ---------------------------------------------------------------------------
// Enums and fiscal periods
// ---------------------------------------------------------------------------

function validateEnum<T extends string>(
	value: unknown,
	allowed: readonly T[],
	field: string
): ResearchResult<T> {
	if (value === undefined || value === null) {
		return fail(field, 'REQUIRED');
	}
	if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
		return fail(field, 'INVALID_ENUM');
	}
	return ok(value as T);
}

export function validateFiscalPeriod(value: unknown, field: string): ResearchResult<FiscalPeriod> {
	if (value === undefined || value === null) {
		return fail(field, 'REQUIRED');
	}
	if (!isPlainObjectLike(value)) {
		return fail(field, 'INVALID_TYPE');
	}
	const errors: ResearchError[] = [];
	if (!isFiscalYear(value.fiscalYear)) {
		errors.push({ field: `${field}.fiscalYear`, code: 'INVALID_FISCAL_YEAR' });
	}
	if (!isFiscalPeriodLabel(value.period)) {
		errors.push({ field: `${field}.period`, code: 'INVALID_FISCAL_PERIOD' });
	}
	if (errors.length > 0) {
		return { ok: false, errors };
	}
	// Fresh object: never alias the caller's input.
	return ok({
		fiscalYear: value.fiscalYear as number,
		period: value.period as FiscalPeriod['period']
	});
}

// ---------------------------------------------------------------------------
// Free text
// ---------------------------------------------------------------------------

/**
 * Scans for the first prohibited character. Returns `undefined` when the text
 * is clean. A well-formed surrogate pair is allowed; a lone high or low
 * surrogate is malformed. All C0, DEL and C1 controls are prohibited except
 * LF when `allowLf` is set. (A scan loop rather than a regex keeps the
 * control-character ranges explicit and lint-clean.)
 */
function findProhibitedCharacter(value: string, allowLf: boolean): ResearchErrorCode | undefined {
	for (let index = 0; index < value.length; index++) {
		const unit = value.charCodeAt(index);
		if (unit >= 0xd800 && unit <= 0xdbff) {
			const next = value.charCodeAt(index + 1);
			if (next >= 0xdc00 && next <= 0xdfff) {
				index++;
				continue;
			}
			return 'MALFORMED_UNICODE';
		}
		if (unit >= 0xdc00 && unit <= 0xdfff) {
			return 'MALFORMED_UNICODE';
		}
		if (unit <= 0x1f || (unit >= 0x7f && unit <= 0x9f)) {
			if (allowLf && unit === 0x0a) {
				continue;
			}
			return 'CONTROL_CHARACTER';
		}
	}
	return undefined;
}

function validateOptionalText(
	value: unknown,
	field: string,
	maxLength: number,
	multiline: boolean
): ResearchResult<string | undefined> {
	if (value === undefined || value === null) {
		return ok(undefined);
	}
	if (typeof value !== 'string') {
		return fail(field, 'INVALID_TYPE');
	}

	// CR and CRLF become LF *before* the scan so LF is the only permitted
	// control. This cannot hide a prohibited character: it only rewrites CR.
	const text = multiline ? value.replace(/\r\n?/g, '\n') : value;

	const prohibited = findProhibitedCharacter(text, multiline);
	if (prohibited !== undefined) {
		return fail(field, prohibited);
	}

	const trimmed = text.trim();
	if (trimmed.length === 0) {
		return ok(undefined);
	}
	if (trimmed.length > maxLength) {
		return fail(field, 'TOO_LONG');
	}
	return ok(trimmed);
}

/** Single line, no control characters, ≤ 250 UTF-16 code units after trimming. */
export function validateMonitoringFocus(
	value: unknown,
	field = 'monitoringFocus'
): ResearchResult<string | undefined> {
	return validateOptionalText(value, field, MAX_MONITORING_FOCUS_LENGTH, false);
}

/** LF allowed (CR/CRLF → LF), no other control characters, ≤ 1,000 UTF-16 code units. */
export function validateReviewComment(
	value: unknown,
	field = 'comment'
): ResearchResult<string | undefined> {
	return validateOptionalText(value, field, MAX_REVIEW_COMMENT_LENGTH, true);
}

/**
 * Source URL: absolute `http`/`https`, no credentials, never fetched. The
 * value is normalized with `URL.href` and the 2,048 limit applies to the
 * **normalized** string. Returns the normalized href, never the raw input.
 *
 * Normalized hrefs are always ASCII (IDN hosts become punycode; other
 * characters are percent-encoded), but ASCII alone does not imply one JSON
 * byte per character: a literal `\` survives in a query or fragment and
 * costs two bytes in canonical JSON. A maximal 2,048-character backslash
 * fragment would push a worst-case create body past the 8 KiB transport cap
 * (measured: 8,197 bytes). To keep every accepted payload within the cap, a
 * normalized URL containing `\` (or `"`) is rejected with
 * `URL_UNSAFE_CHARACTER`. This is a policy decision flagged for Product
 * Owner confirmation; real URLs essentially never contain a literal
 * backslash (the encoded form `%5C` is unaffected).
 */
export function validateSourceUrl(
	value: unknown,
	field = 'sourceUrl'
): ResearchResult<string | undefined> {
	if (value === undefined || value === null) {
		return ok(undefined);
	}
	if (typeof value !== 'string') {
		return fail(field, 'INVALID_TYPE');
	}
	if (value.length > MAX_SOURCE_URL_INPUT_LENGTH) {
		return fail(field, 'TOO_LONG');
	}

	const prohibited = findProhibitedCharacter(value, false);
	if (prohibited !== undefined) {
		return fail(field, prohibited);
	}

	const trimmed = value.trim();
	if (trimmed.length === 0) {
		return ok(undefined);
	}

	let url: URL;
	try {
		url = new URL(trimmed);
	} catch {
		return fail(field, 'INVALID_URL');
	}

	if (url.protocol !== 'http:' && url.protocol !== 'https:') {
		return fail(field, 'URL_SCHEME_NOT_ALLOWED');
	}
	if (url.username !== '' || url.password !== '') {
		return fail(field, 'URL_CREDENTIALS_NOT_ALLOWED');
	}

	const normalized = url.href;
	if (normalized.length > MAX_SOURCE_URL_LENGTH) {
		return fail(field, 'TOO_LONG');
	}
	if (normalized.includes('\\') || normalized.includes('"')) {
		return fail(field, 'URL_UNSAFE_CHARACTER');
	}
	return ok(normalized);
}

// ---------------------------------------------------------------------------
// Identity-ish inputs supplied by the caller of the lifecycle
// ---------------------------------------------------------------------------

/** Normalizes with the existing `parseStockSymbol` rule; introduces no second grammar. */
export function validateResearchSymbol(value: unknown, field = 'symbol'): ResearchResult<string> {
	if (typeof value !== 'string') {
		return fail(field, value === undefined || value === null ? 'REQUIRED' : 'INVALID_TYPE');
	}
	const parsed = parseStockSymbol(value);
	return parsed.valid ? ok(parsed.symbol) : fail(field, 'INVALID_SYMBOL');
}

const REVIEW_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** Caller-supplied review identity: 1–64 characters of `[A-Za-z0-9_-]` (UUIDs qualify). */
export function validateReviewId(value: unknown, field = 'id'): ResearchResult<string> {
	if (typeof value !== 'string') {
		return fail(field, value === undefined || value === null ? 'REQUIRED' : 'INVALID_TYPE');
	}
	return REVIEW_ID_PATTERN.test(value) ? ok(value) : fail(field, 'INVALID_REVIEW_ID');
}

const CREATED_AT_PATTERN = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$/;

/**
 * Caller-supplied creation instant. Must be the canonical
 * `Date.prototype.toISOString()` form so that plain string comparison is
 * chronological. Only parses the supplied string — never reads the clock.
 */
export function validateCreatedAt(value: unknown, field = 'createdAt'): ResearchResult<string> {
	if (typeof value !== 'string') {
		return fail(field, value === undefined || value === null ? 'REQUIRED' : 'INVALID_TYPE');
	}
	if (!CREATED_AT_PATTERN.test(value)) {
		return fail(field, 'INVALID_CREATED_AT');
	}
	const time = Date.parse(value);
	if (Number.isNaN(time) || new Date(time).toISOString() !== value) {
		return fail(field, 'INVALID_CREATED_AT');
	}
	return ok(value);
}

// ---------------------------------------------------------------------------
// Drafts
// ---------------------------------------------------------------------------

interface DraftFieldOutcome {
	readonly fields: ReviewDraftFields | undefined;
	readonly errors: readonly ResearchError[];
}

function collect<T>(result: ResearchResult<T>, errors: ResearchError[]): T | undefined {
	if (result.ok) {
		return result.value;
	}
	errors.push(...result.errors);
	return undefined;
}

function validateDraftFields(input: Record<string, unknown>): DraftFieldOutcome {
	const errors: ResearchError[] = [];

	const reviewedAt = collect(validateReviewDate(input.reviewedAt), errors);
	const reviewType = collect<ReviewType>(
		validateEnum(input.reviewType, REVIEW_TYPES, 'reviewType'),
		errors
	);
	const thesisStatus = collect<ThesisStatus>(
		validateEnum(input.thesisStatus, THESIS_STATUSES, 'thesisStatus'),
		errors
	);

	let reportingPeriod: FiscalPeriod | undefined;
	if (input.reportingPeriod === undefined || input.reportingPeriod === null) {
		if (reviewType === 'EARNINGS') {
			errors.push({ field: 'reportingPeriod', code: 'REPORTING_PERIOD_REQUIRED' });
		}
	} else {
		reportingPeriod = collect(
			validateFiscalPeriod(input.reportingPeriod, 'reportingPeriod'),
			errors
		);
	}

	const monitoringFocus = collect(validateMonitoringFocus(input.monitoringFocus), errors);
	const comment = collect(validateReviewComment(input.comment), errors);
	const sourceUrl = collect(validateSourceUrl(input.sourceUrl), errors);

	if (
		errors.length > 0 ||
		reviewedAt === undefined ||
		reviewType === undefined ||
		thesisStatus === undefined
	) {
		return { fields: undefined, errors };
	}

	return {
		errors,
		fields: {
			reviewedAt,
			reviewType,
			thesisStatus,
			...(reportingPeriod !== undefined && { reportingPeriod }),
			...(monitoringFocus !== undefined && { monitoringFocus }),
			...(comment !== undefined && { comment }),
			...(sourceUrl !== undefined && { sourceUrl })
		}
	};
}

/** `undefined` → undefined (omitted), `null` → null, otherwise a validated frequency. */
function validateFrequencyIntent(
	value: unknown,
	errors: ResearchError[]
): ReviewFrequency | null | undefined {
	if (value === undefined || value === null) {
		return value;
	}
	return collect<ReviewFrequency>(
		validateEnum(value, REVIEW_FREQUENCIES, 'reviewFrequency'),
		errors
	);
}

function validateOverrideIntent(
	value: unknown,
	errors: ResearchError[]
): FiscalPeriod | null | undefined {
	if (value === undefined || value === null) {
		return value;
	}
	return collect(validateFiscalPeriod(value, 'nextReviewPeriodOverride'), errors);
}

/**
 * Validates and normalizes an append command. `reviewFrequency` and
 * `nextReviewPeriodOverride` keep their three states (omitted / `null` /
 * value). Unknown properties are ignored. All field errors are collected.
 */
export function validateAppendReviewDraft(input: unknown): ResearchResult<AppendReviewDraft> {
	if (!isPlainObjectLike(input)) {
		return fail('draft', input === undefined || input === null ? 'REQUIRED' : 'INVALID_TYPE');
	}
	const { fields, errors: fieldErrors } = validateDraftFields(input);
	const errors = [...fieldErrors];
	const reviewFrequency = validateFrequencyIntent(input.reviewFrequency, errors);
	const nextReviewPeriodOverride = validateOverrideIntent(input.nextReviewPeriodOverride, errors);

	if (fields === undefined || errors.length > 0) {
		return { ok: false, errors };
	}
	return ok({
		...fields,
		...(reviewFrequency !== undefined && { reviewFrequency }),
		...(nextReviewPeriodOverride !== undefined && { nextReviewPeriodOverride })
	});
}

/**
 * Validates and normalizes an edit-current command. Unlike append, both
 * three-state fields **must** be stated explicitly (`null` or a value);
 * omission is `REQUIRED`, so a client can never wipe a deliberate choice by
 * forgetting a field.
 */
export function validateEditCurrentReviewDraft(
	input: unknown
): ResearchResult<EditCurrentReviewDraft> {
	if (!isPlainObjectLike(input)) {
		return fail('draft', input === undefined || input === null ? 'REQUIRED' : 'INVALID_TYPE');
	}
	const { fields, errors: fieldErrors } = validateDraftFields(input);
	const errors = [...fieldErrors];

	if (input.reviewFrequency === undefined) {
		errors.push({ field: 'reviewFrequency', code: 'REQUIRED' });
	}
	if (input.nextReviewPeriodOverride === undefined) {
		errors.push({ field: 'nextReviewPeriodOverride', code: 'REQUIRED' });
	}
	const reviewFrequency = validateFrequencyIntent(input.reviewFrequency, errors);
	const nextReviewPeriodOverride = validateOverrideIntent(input.nextReviewPeriodOverride, errors);

	if (
		fields === undefined ||
		errors.length > 0 ||
		reviewFrequency === undefined ||
		nextReviewPeriodOverride === undefined
	) {
		return { ok: false, errors };
	}
	return ok({ ...fields, reviewFrequency, nextReviewPeriodOverride });
}
