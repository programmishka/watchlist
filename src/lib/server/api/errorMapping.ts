import { json } from '@sveltejs/kit';
import { InvalidTotalSavingsError } from '../domain/investmentAllocation';
import { MarketDataProviderError } from '../market-data/MarketDataProvider';
import { PersistenceError } from '../persistence/PersistenceError';
import { MAX_TARGET_PRICES_PER_USER } from '../target-price/TargetPriceService';
import {
	InvalidSymbolError as InvalidTargetPriceSymbolError,
	InvalidTargetPriceError,
	TargetPriceLimitReachedError
} from '../target-price/TargetPriceServiceErrors';
import { MAX_STOCKS_PER_WATCHLIST, MAX_WATCHLISTS_PER_USER } from '../watchlist/WatchlistService';
import {
	DuplicateSymbolError,
	InvalidSymbolError as InvalidWatchlistSymbolError,
	InvalidWatchlistNameError,
	NoActiveWatchlistError,
	SymbolNotFoundError,
	UnknownStockSymbolError,
	WatchlistLimitReachedError,
	WatchlistNotFoundError,
	WatchlistStockLimitReachedError
} from '../watchlist/WatchlistServiceErrors';
import type { ApiErrorDetails } from '../../shared/researchApi';
import {
	InvalidResearchClockError,
	InvalidResearchSymbolError,
	ResearchRejectedError,
	ResearchValidationError,
	type ResearchRejectionKind
} from '../research/researchErrors';
import type { ApiErrorCode, ApiErrorResponse } from './ApiError';
import { InvalidRequestError, PayloadTooLargeError, UnauthenticatedError } from './errors';

function errorResponse(
	status: number,
	code: ApiErrorCode,
	message: string,
	details?: ApiErrorDetails
): Response {
	const body: ApiErrorResponse = {
		error: { code, message, ...(details !== undefined && { details }) }
	};
	return json(body, { status });
}

/**
 * Final mapping of the Research rejection kinds (TASK-050). Messages are fixed
 * and generic; the only detail ever attached is the requesting user's own
 * current version, so a client can reload and retry with fresh preconditions.
 */
const RESEARCH_REJECTIONS: Record<
	ResearchRejectionKind,
	{ status: number; code: ApiErrorCode; message: string; withVersion: boolean }
> = {
	CONFLICT: {
		status: 409,
		code: 'RESEARCH_CONFLICT',
		message: 'The research data changed. Reload it and try again.',
		withVersion: true
	},
	REVIEW_NOT_FOUND: {
		status: 404,
		code: 'RESEARCH_REVIEW_NOT_FOUND',
		message: 'The review does not exist.',
		withVersion: false
	},
	REVIEW_NOT_EDITABLE: {
		status: 409,
		code: 'RESEARCH_REVIEW_NOT_EDITABLE',
		message: 'Only the current review can be corrected.',
		withVersion: true
	},
	RETRY_KEY_REUSED: {
		status: 409,
		code: 'RESEARCH_RETRY_KEY_REUSED',
		message: 'The retry key was already used for a different request.',
		withVersion: false
	},
	HISTORY_LIMIT_REACHED: {
		status: 409,
		code: 'RESEARCH_HISTORY_LIMIT_REACHED',
		message: 'This stock has reached the maximum number of reviews.',
		withVersion: false
	},
	SYMBOL_LIMIT_REACHED: {
		status: 409,
		code: 'RESEARCH_SYMBOL_LIMIT_REACHED',
		message: 'The maximum number of researched stocks has been reached.',
		withVersion: false
	},
	STORAGE_BUDGET_EXCEEDED: {
		status: 409,
		code: 'STORAGE_BUDGET_EXCEEDED',
		message: 'The research storage budget has been reached.',
		withVersion: false
	},
	INVALID_CURSOR: {
		status: 400,
		code: 'INVALID_CURSOR',
		message: 'The history cursor is invalid.',
		withVersion: false
	}
};

/**
 * Centralizes error-to-HTTP mapping so individual routes don't each
 * reproduce this `instanceof` chain. Business/domain/provider error classes
 * remain independent of HTTP; this is the one place that translates them.
 */
export function mapErrorToResponse(error: unknown): Response {
	if (error instanceof UnauthenticatedError) {
		return errorResponse(401, 'UNAUTHENTICATED', 'Authentication is required.');
	}
	if (error instanceof InvalidRequestError) {
		return errorResponse(400, 'INVALID_REQUEST', error.message);
	}
	if (error instanceof PayloadTooLargeError) {
		return errorResponse(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large.');
	}
	if (error instanceof ResearchValidationError) {
		return errorResponse(400, 'INVALID_RESEARCH_REVIEW', 'The research review is invalid.', {
			fields: error.fields
		});
	}
	if (error instanceof InvalidResearchSymbolError) {
		return errorResponse(400, 'INVALID_SYMBOL', 'The stock symbol is invalid.');
	}
	if (error instanceof ResearchRejectedError) {
		const rejection = RESEARCH_REJECTIONS[error.kind];
		return errorResponse(
			rejection.status,
			rejection.code,
			rejection.message,
			rejection.withVersion && error.current !== undefined ? { current: error.current } : undefined
		);
	}
	if (error instanceof InvalidResearchClockError) {
		return errorResponse(500, 'INTERNAL_ERROR', 'An unexpected error occurred.');
	}
	if (error instanceof InvalidWatchlistNameError) {
		return errorResponse(400, 'INVALID_WATCHLIST_NAME', 'The watchlist name is invalid.');
	}
	if (error instanceof InvalidWatchlistSymbolError) {
		return errorResponse(
			400,
			'INVALID_STOCK_SYMBOL',
			'Invalid stock symbol format. Use letters, numbers, dots, or hyphens.'
		);
	}
	if (error instanceof InvalidTargetPriceSymbolError) {
		return errorResponse(400, 'INVALID_SYMBOL', 'The stock symbol is invalid.');
	}
	if (error instanceof InvalidTargetPriceError) {
		return errorResponse(400, 'INVALID_TARGET_PRICE', 'The target price is invalid.');
	}
	if (error instanceof InvalidTotalSavingsError) {
		return errorResponse(400, 'INVALID_TOTAL_SAVINGS', 'The total savings amount is invalid.');
	}
	if (error instanceof WatchlistNotFoundError) {
		return errorResponse(404, 'WATCHLIST_NOT_FOUND', 'The watchlist does not exist.');
	}
	if (error instanceof SymbolNotFoundError) {
		return errorResponse(
			404,
			'SYMBOL_NOT_FOUND',
			'The stock symbol was not found in this watchlist.'
		);
	}
	if (error instanceof DuplicateSymbolError) {
		return errorResponse(409, 'DUPLICATE_SYMBOL', 'The symbol already exists in this watchlist.');
	}
	if (error instanceof WatchlistStockLimitReachedError) {
		return errorResponse(
			409,
			'WATCHLIST_STOCK_LIMIT_REACHED',
			`This watchlist can contain up to ${MAX_STOCKS_PER_WATCHLIST.toLocaleString('en-US')} stocks.`
		);
	}
	if (error instanceof WatchlistLimitReachedError) {
		return errorResponse(
			409,
			'WATCHLIST_LIMIT_REACHED',
			`You can have up to ${MAX_WATCHLISTS_PER_USER.toLocaleString('en-US')} watchlists. Existing watchlists can still be edited or deleted.`
		);
	}
	if (error instanceof TargetPriceLimitReachedError) {
		return errorResponse(
			409,
			'TARGET_PRICE_LIMIT_REACHED',
			`You can store target prices for up to ${MAX_TARGET_PRICES_PER_USER.toLocaleString('en-US')} stocks, including stocks removed from watchlists. Existing target prices can still be changed, or cleared to free up space.`
		);
	}
	if (error instanceof NoActiveWatchlistError) {
		return errorResponse(409, 'NO_ACTIVE_WATCHLIST', 'There is no active watchlist.');
	}
	if (error instanceof UnknownStockSymbolError) {
		return errorResponse(422, 'UNKNOWN_STOCK_SYMBOL', 'This is not a supported stock symbol.');
	}
	if (error instanceof MarketDataProviderError) {
		return errorResponse(503, 'MARKET_DATA_UNAVAILABLE', 'Market data is currently unavailable.');
	}
	if (error instanceof PersistenceError) {
		return errorResponse(500, 'PERSISTENCE_ERROR', 'A persistence error occurred.');
	}

	return errorResponse(500, 'INTERNAL_ERROR', 'An unexpected error occurred.');
}
