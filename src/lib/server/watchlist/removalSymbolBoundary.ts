import { isWellFormedUnicode, utf8ByteLength } from '../../shared/utf8';
import { InvalidSymbolError } from './WatchlistServiceErrors';

/**
 * Bounds for the `{symbol}` path parameter of stock **removal**
 * (`DELETE /api/watchlists/{id}/stocks/{symbol}`).
 *
 * Removal deliberately keeps its legacy semantics: the symbol is only
 * trimmed and then matched exactly against the stored list. It is not
 * uppercased, not checked against the canonical admission grammar
 * (`#lib/shared/stockSymbol.ts`, 20 characters) and never reaches a provider,
 * so symbols persisted before canonicalization (for example lowercase or
 * mixed-case ones) stay removable. This module only adds a size and
 * well-formedness bound; it never truncates or rewrites the value.
 *
 * The limits are deliberately far above any provider-resolved symbol (every
 * persisted symbol passed provider resolution at admission) and far below
 * anything that could matter for resource use. They are UTF-8 byte limits,
 * not UTF-16 code-unit counts.
 */
export const MAX_REMOVAL_SYMBOL_RAW_BYTES = 1_024;
export const MAX_REMOVAL_SYMBOL_BYTES = 256;

/**
 * Validates the decoded path parameter and returns the trimmed symbol to
 * match. The raw value is bounded before trimming so surrounding whitespace
 * cannot bypass the bound. Rejects with `InvalidSymbolError` (mapped to
 * `400 INVALID_STOCK_SYMBOL`, the code removal already used for an empty
 * symbol) before any service construction, repository access or provider call.
 */
export function requireValidRemovalSymbol(raw: string): string {
	if (!isWellFormedUnicode(raw) || utf8ByteLength(raw) > MAX_REMOVAL_SYMBOL_RAW_BYTES) {
		throw new InvalidSymbolError('(rejected removal symbol)');
	}
	const trimmed = raw.trim();
	if (trimmed.length === 0 || utf8ByteLength(trimmed) > MAX_REMOVAL_SYMBOL_BYTES) {
		throw new InvalidSymbolError('(rejected removal symbol)');
	}
	return trimmed;
}
