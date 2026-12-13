import {
	MAX_HISTORY_CURSOR_LENGTH,
	isValidGeneration,
	isValidRetryKey
} from '../research/researchStoreContract';
import { ResearchValidationError } from '../research/researchErrors';
import type {
	AppendResearchReviewInput,
	EditResearchReviewInput
} from '../research/ResearchMutationService';
import { HISTORY_PAGE_SIZE_MAX, type ResearchError } from '../../shared/research';
import type { ResearchFieldErrorDto } from '../../shared/researchApi';
import {
	validateAppendReviewDraft,
	validateEditCurrentReviewDraft
} from '../../shared/researchValidation';
import { InvalidRequestError } from './errors';

/**
 * Request parsing for the Research endpoints (TASK-050). Everything here is
 * structural and runs **before** any service is built or storage is touched.
 * Draft fields are validated by the shared validators (the one implementation
 * the store re-applies); version and retry metadata by the store contract's own
 * predicates. Allowed fields are mapped explicitly: raw input is never spread
 * into a command, unknown fields are ignored, strings are never coerced to
 * numbers and `null` is never turned into omission (except where a shared
 * three-state or optional-text rule defines it).
 */

function requireJsonObject(body: unknown): Record<string, unknown> {
	if (typeof body !== 'object' || body === null || Array.isArray(body)) {
		throw new InvalidRequestError('The request body must be a JSON object.');
	}
	return body as Record<string, unknown>;
}

const fromResearchErrors = (errors: readonly ResearchError[]): ResearchFieldErrorDto[] =>
	errors.map((error) => ({ field: error.field, reason: error.code }));

function requiredPrecondition(
	value: unknown,
	field: string,
	isValid: (candidate: unknown) => boolean,
	invalidReason: ResearchFieldErrorDto['reason'],
	errors: ResearchFieldErrorDto[]
): void {
	if (value === undefined || value === null) {
		errors.push({ field, reason: 'REQUIRED' });
	} else if (!isValid(value)) {
		errors.push({
			field,
			reason:
				typeof value === 'string' || typeof value === 'number' ? invalidReason : 'INVALID_TYPE'
		});
	}
}

const isRevision = (value: unknown): boolean =>
	typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/** Collects the retry key and the version preconditions shared by append and edit. */
function metadataErrors(
	body: Record<string, unknown>,
	expectedSymbolRevision: 'required' | 'optional'
): ResearchFieldErrorDto[] {
	const errors: ResearchFieldErrorDto[] = [];
	requiredPrecondition(body.retryKey, 'retryKey', isValidRetryKey, 'INVALID_RETRY_KEY', errors);
	requiredPrecondition(
		body.expectedGeneration,
		'expectedGeneration',
		isValidGeneration,
		'INVALID_GENERATION',
		errors
	);
	if (expectedSymbolRevision === 'required') {
		requiredPrecondition(
			body.expectedSymbolRevision,
			'expectedSymbolRevision',
			isRevision,
			'INVALID_REVISION',
			errors
		);
	} else if (body.expectedSymbolRevision !== undefined) {
		// Omission means "no symbol precondition"; an explicit null is not omission.
		requiredPrecondition(
			body.expectedSymbolRevision,
			'expectedSymbolRevision',
			isRevision,
			'INVALID_REVISION',
			errors
		);
	}
	return errors;
}

export function parseAppendReviewRequest(symbol: string, body: unknown): AppendResearchReviewInput {
	const object = requireJsonObject(body);
	const errors = metadataErrors(object, 'optional');
	const draft = validateAppendReviewDraft(object);
	if (!draft.ok) {
		errors.push(...fromResearchErrors(draft.errors));
	}
	if (errors.length > 0 || !draft.ok) {
		throw new ResearchValidationError(errors);
	}
	return {
		symbol,
		retryKey: object.retryKey as string,
		expectedGeneration: object.expectedGeneration as string,
		...(object.expectedSymbolRevision !== undefined && {
			expectedSymbolRevision: object.expectedSymbolRevision as number
		}),
		draft: draft.value
	};
}

export function parseEditReviewRequest(
	symbol: string,
	reviewId: string,
	body: unknown
): EditResearchReviewInput {
	const object = requireJsonObject(body);
	const errors = metadataErrors(object, 'required');
	const draft = validateEditCurrentReviewDraft(object);
	if (!draft.ok) {
		errors.push(...fromResearchErrors(draft.errors));
	}
	if (errors.length > 0 || !draft.ok) {
		throw new ResearchValidationError(errors);
	}
	return {
		symbol,
		reviewId,
		retryKey: object.retryKey as string,
		expectedGeneration: object.expectedGeneration as string,
		expectedSymbolRevision: object.expectedSymbolRevision as number,
		draft: draft.value
	};
}

export interface ResearchHistoryQuery {
	readonly limit?: number;
	readonly cursor?: string;
}

const SUPPORTED_HISTORY_PARAMETERS = new Set(['limit', 'cursor']);
const LIMIT_PATTERN = /^[1-9][0-9]?$/;

/**
 * Strict query parsing for history. A repeated parameter, an unsupported
 * parameter (for example `offset` or `page`), an empty value, a non-canonical
 * or out-of-range `limit` (1–25, plain decimal digits) and a `cursor` longer
 * than 256 characters are rejected as `400 INVALID_REQUEST`: nothing is
 * coerced. The cursor's content is opaque here; the store validates it.
 */
export function parseHistoryQuery(searchParams: URLSearchParams): ResearchHistoryQuery {
	const names = [...searchParams.keys()];
	for (const name of names) {
		if (!SUPPORTED_HISTORY_PARAMETERS.has(name)) {
			throw new InvalidRequestError('The query contains an unsupported parameter.');
		}
	}
	if (new Set(names).size !== names.length) {
		throw new InvalidRequestError('A query parameter must not be repeated.');
	}

	const rawLimit = searchParams.get('limit');
	const rawCursor = searchParams.get('cursor');

	let limit: number | undefined;
	if (rawLimit !== null) {
		const parsed = LIMIT_PATTERN.test(rawLimit) ? Number(rawLimit) : NaN;
		if (!(parsed >= 1 && parsed <= HISTORY_PAGE_SIZE_MAX)) {
			throw new InvalidRequestError(
				`The limit must be a whole number from 1 to ${HISTORY_PAGE_SIZE_MAX}.`
			);
		}
		limit = parsed;
	}
	if (
		rawCursor !== null &&
		(rawCursor.length === 0 || rawCursor.length > MAX_HISTORY_CURSOR_LENGTH)
	) {
		throw new InvalidRequestError(
			`The cursor must be 1 to ${MAX_HISTORY_CURSOR_LENGTH} characters long.`
		);
	}

	return {
		...(limit !== undefined && { limit }),
		...(rawCursor !== null && { cursor: rawCursor })
	};
}
