import {
	isValidGeneration,
	isValidRetryKey,
	isValidRevision,
	MAX_SUMMARY_BATCH_SYMBOLS,
	type StoreInputError
} from '../lib/server/research/researchStoreContract';
import {
	HISTORY_PAGE_SIZE_DEFAULT,
	HISTORY_PAGE_SIZE_MAX,
	type AppendReviewDraft,
	type EditCurrentReviewDraft
} from '../lib/shared/research';
import {
	validateAppendReviewDraft,
	validateCreatedAt,
	validateEditCurrentReviewDraft,
	validateReviewId
} from '../lib/shared/researchValidation';
import { isValidStockSymbol } from '../lib/shared/stockSymbol';
import { canonicalAppendIntent, canonicalEditIntent, sha256Hex } from './requestHash';

/**
 * Asynchronous preparation that happens **before** any transaction: strict
 * structural validation of untrusted RPC input, normalization through the
 * shared validators, and the SHA-256 of the canonical intent. Nothing here is
 * authoritative (state may change before the transaction runs), and nothing
 * in the transaction awaits.
 *
 * The store never normalizes identity: a symbol must already be canonical
 * (callers normalize with the shared `parseStockSymbol`), so `aapl` or `AAPL `
 * can never become a second Research identity by accident.
 */

export type Prepared<T> =
	| { readonly ok: true; readonly value: T }
	| { readonly ok: false; readonly errors: readonly StoreInputError[] };

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const invalidCommand = (): Prepared<never> => ({
	ok: false,
	errors: [{ field: 'command', code: 'INVALID_COMMAND' }]
});

export function validateCanonicalSymbol(
	value: unknown,
	field = 'symbol'
): StoreInputError | undefined {
	return typeof value === 'string' && isValidStockSymbol(value)
		? undefined
		: { field, code: 'INVALID_SYMBOL' };
}

export function prepareSymbols(value: unknown): Prepared<readonly string[]> {
	if (!Array.isArray(value)) {
		return invalidCommand();
	}
	if (value.length > MAX_SUMMARY_BATCH_SYMBOLS) {
		return { ok: false, errors: [{ field: 'symbols', code: 'TOO_MANY_SYMBOLS' }] };
	}
	const errors: StoreInputError[] = [];
	value.forEach((symbol, index) => {
		const error = validateCanonicalSymbol(symbol, `symbols[${index}]`);
		if (error !== undefined) {
			errors.push(error);
		}
	});
	if (errors.length > 0) {
		return { ok: false, errors };
	}
	// Duplicates are harmless; answer each symbol once, in first-seen order.
	return { ok: true, value: [...new Set(value as string[])] };
}

export function prepareHistoryRequest(
	value: unknown
): Prepared<{ symbol: string; limit: number; cursor?: string }> {
	if (!isRecord(value)) {
		return invalidCommand();
	}
	const errors: StoreInputError[] = [];
	const symbolError = validateCanonicalSymbol(value.symbol);
	if (symbolError !== undefined) {
		errors.push(symbolError);
	}
	let limit = HISTORY_PAGE_SIZE_DEFAULT;
	if (value.limit !== undefined) {
		if (
			typeof value.limit === 'number' &&
			Number.isInteger(value.limit) &&
			value.limit >= 1 &&
			value.limit <= HISTORY_PAGE_SIZE_MAX
		) {
			limit = value.limit;
		} else {
			errors.push({ field: 'limit', code: 'INVALID_LIMIT' });
		}
	}
	if (value.cursor !== undefined && typeof value.cursor !== 'string') {
		// An unparseable cursor is a typed rejection (INVALID_CURSOR) when it is a string; a non-string is a malformed call.
		errors.push({ field: 'cursor', code: 'INVALID_TYPE' });
	}
	if (errors.length > 0) {
		return { ok: false, errors };
	}
	return {
		ok: true,
		value: {
			symbol: value.symbol as string,
			limit,
			...(value.cursor !== undefined && { cursor: value.cursor as string })
		}
	};
}

export interface PreparedAppend {
	readonly symbol: string;
	readonly expectedGeneration: string;
	readonly expectedSymbolRevision?: number;
	readonly retryKey: string;
	readonly requestHash: string;
	readonly reviewId: string;
	readonly createdAt: string;
	readonly draft: AppendReviewDraft;
}

export interface PreparedEdit {
	readonly symbol: string;
	readonly reviewId: string;
	readonly expectedGeneration: string;
	readonly expectedSymbolRevision: number;
	readonly retryKey: string;
	readonly requestHash: string;
	readonly draft: EditCurrentReviewDraft;
}

function commonErrors(command: Record<string, unknown>): StoreInputError[] {
	const errors: StoreInputError[] = [];
	const symbolError = validateCanonicalSymbol(command.symbol);
	if (symbolError !== undefined) {
		errors.push(symbolError);
	}
	if (!isValidGeneration(command.expectedGeneration)) {
		errors.push({ field: 'expectedGeneration', code: 'INVALID_GENERATION' });
	}
	if (!isValidRetryKey(command.retryKey)) {
		errors.push({ field: 'retryKey', code: 'INVALID_RETRY_KEY' });
	}
	return errors;
}

export async function prepareAppend(command: unknown): Promise<Prepared<PreparedAppend>> {
	if (!isRecord(command)) {
		return invalidCommand();
	}
	const errors = commonErrors(command);
	if (
		command.expectedSymbolRevision !== undefined &&
		!isValidRevision(command.expectedSymbolRevision)
	) {
		errors.push({ field: 'expectedSymbolRevision', code: 'INVALID_REVISION' });
	}
	const reviewId = validateReviewId(command.reviewId, 'reviewId');
	if (!reviewId.ok) {
		errors.push(...reviewId.errors);
	}
	const createdAt = validateCreatedAt(command.createdAt);
	if (!createdAt.ok) {
		errors.push(...createdAt.errors);
	}
	const draft = validateAppendReviewDraft(command.draft);
	if (!draft.ok) {
		errors.push(...draft.errors);
	}
	if (errors.length > 0 || !reviewId.ok || !createdAt.ok || !draft.ok) {
		return { ok: false, errors };
	}
	const symbol = command.symbol as string;
	const expectedSymbolRevision = command.expectedSymbolRevision as number | undefined;
	return {
		ok: true,
		value: {
			symbol,
			expectedGeneration: command.expectedGeneration as string,
			...(expectedSymbolRevision !== undefined && { expectedSymbolRevision }),
			retryKey: command.retryKey as string,
			requestHash: await sha256Hex(
				canonicalAppendIntent({ symbol, expectedSymbolRevision, draft: draft.value })
			),
			reviewId: reviewId.value,
			createdAt: createdAt.value,
			draft: draft.value
		}
	};
}

export async function prepareEdit(command: unknown): Promise<Prepared<PreparedEdit>> {
	if (!isRecord(command)) {
		return invalidCommand();
	}
	const errors = commonErrors(command);
	if (!isValidRevision(command.expectedSymbolRevision)) {
		errors.push({ field: 'expectedSymbolRevision', code: 'INVALID_REVISION' });
	}
	const reviewId = validateReviewId(command.reviewId, 'reviewId');
	if (!reviewId.ok) {
		errors.push(...reviewId.errors);
	}
	const draft = validateEditCurrentReviewDraft(command.draft);
	if (!draft.ok) {
		errors.push(...draft.errors);
	}
	if (errors.length > 0 || !reviewId.ok || !draft.ok) {
		return { ok: false, errors };
	}
	const symbol = command.symbol as string;
	const expectedSymbolRevision = command.expectedSymbolRevision as number;
	return {
		ok: true,
		value: {
			symbol,
			reviewId: reviewId.value,
			expectedGeneration: command.expectedGeneration as string,
			expectedSymbolRevision,
			retryKey: command.retryKey as string,
			requestHash: await sha256Hex(
				canonicalEditIntent({
					symbol,
					reviewId: reviewId.value,
					expectedSymbolRevision,
					draft: draft.value
				})
			),
			draft: draft.value
		}
	};
}
