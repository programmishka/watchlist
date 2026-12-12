import { isValidStockSymbol } from '../lib/shared/stockSymbol';
import {
	GENERATION_PATTERN,
	MAX_HISTORY_CURSOR_LENGTH
} from '../lib/server/research/researchStoreContract';
import {
	isValidReviewDate,
	validateCreatedAt,
	validateReviewId
} from '../lib/shared/researchValidation';

/**
 * Keyset cursor for history pagination (TASK-049, ADR-015).
 *
 * Wire form (at most 256 characters, plain ASCII, URL-safe):
 *
 *   1~<generation>~<symbol>~<symbolRevision>~<reviewedAt>~<createdAt>~<reviewId>
 *
 * It is bound to the **generation** (recovery epoch), the **symbol** and the
 * symbol's **state revision** at which the page was produced, and carries the
 * ordering key `(reviewedAt, createdAt, id)` of the last review returned. The
 * worst legal value is 205 characters. A cursor is untrusted client input: it
 * is parsed strictly and only ever *bound* as SQL parameters, never
 * interpolated. It is an opaque token to clients; the layout may change
 * behind the leading version digit.
 */
export interface HistoryCursor {
	readonly generation: string;
	readonly symbol: string;
	readonly symbolRevision: number;
	readonly reviewedAt: string;
	readonly createdAt: string;
	readonly id: string;
}

const CURSOR_VERSION = '1';
const SEPARATOR = '~';
const REVISION_PATTERN = /^(?:0|[1-9][0-9]{0,15})$/;

export function encodeHistoryCursor(cursor: HistoryCursor): string {
	return [
		CURSOR_VERSION,
		cursor.generation,
		cursor.symbol,
		String(cursor.symbolRevision),
		cursor.reviewedAt,
		cursor.createdAt,
		cursor.id
	].join(SEPARATOR);
}

/** Returns `undefined` for anything that is not exactly a cursor this module could have produced. */
export function decodeHistoryCursor(value: unknown): HistoryCursor | undefined {
	if (typeof value !== 'string' || value.length === 0 || value.length > MAX_HISTORY_CURSOR_LENGTH) {
		return undefined;
	}
	const parts = value.split(SEPARATOR);
	if (parts.length !== 7 || parts[0] !== CURSOR_VERSION) {
		return undefined;
	}
	const [, generation, symbol, revision, reviewedAt, createdAt, id] = parts;
	if (
		!GENERATION_PATTERN.test(generation) ||
		!isValidStockSymbol(symbol) ||
		!REVISION_PATTERN.test(revision) ||
		!isValidReviewDate(reviewedAt) ||
		!validateCreatedAt(createdAt).ok ||
		!validateReviewId(id).ok
	) {
		return undefined;
	}
	const symbolRevision = Number(revision);
	if (!Number.isSafeInteger(symbolRevision)) {
		return undefined;
	}
	return { generation, symbol, symbolRevision, reviewedAt, createdAt, id };
}
