import { InvalidRequestError } from '../api/errors';
import { parseStockSymbol } from '../../shared/stockSymbol';
import { validateReviewId } from '../../shared/researchValidation';
import { InvalidResearchSymbolError } from './researchErrors';

/**
 * Path-parameter boundaries of the Research API (TASK-050). They run in the
 * route, before any service or storage work.
 */

/**
 * The canonical Research symbol of a path parameter: trimmed, uppercased and
 * validated with the one shared grammar (at most 20 characters). The result is
 * the only symbol identity that reaches the repository.
 */
export function requireCanonicalResearchSymbol(raw: string): string {
	const parsed = parseStockSymbol(raw);
	if (!parsed.valid) {
		throw new InvalidResearchSymbolError();
	}
	return parsed.symbol;
}

/** A review ID path parameter: 1–64 characters of `[A-Za-z0-9_-]` (the shared review-ID grammar). */
export function requireResearchReviewId(raw: string): string {
	const result = validateReviewId(raw, 'reviewId');
	if (!result.ok) {
		throw new InvalidRequestError('The review ID is invalid.');
	}
	return result.value;
}
