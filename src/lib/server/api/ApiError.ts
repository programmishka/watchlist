import type { ApiErrorDetails } from '../../shared/researchApi';

export type ApiErrorCode =
	| 'UNAUTHENTICATED'
	| 'INVALID_REQUEST'
	| 'WATCHLIST_NOT_FOUND'
	| 'NO_ACTIVE_WATCHLIST'
	| 'INVALID_WATCHLIST_NAME'
	| 'INVALID_SYMBOL'
	| 'INVALID_STOCK_SYMBOL'
	| 'UNKNOWN_STOCK_SYMBOL'
	| 'DUPLICATE_SYMBOL'
	| 'SYMBOL_NOT_FOUND'
	| 'INVALID_TARGET_PRICE'
	| 'INVALID_TOTAL_SAVINGS'
	| 'WATCHLIST_STOCK_LIMIT_REACHED'
	| 'PAYLOAD_TOO_LARGE'
	| 'INVALID_RESEARCH_REVIEW'
	| 'INVALID_CURSOR'
	| 'RESEARCH_REVIEW_NOT_FOUND'
	| 'RESEARCH_CONFLICT'
	| 'RESEARCH_REVIEW_NOT_EDITABLE'
	| 'RESEARCH_RETRY_KEY_REUSED'
	| 'RESEARCH_HISTORY_LIMIT_REACHED'
	| 'RESEARCH_SYMBOL_LIMIT_REACHED'
	| 'STORAGE_BUDGET_EXCEEDED'
	| 'MARKET_DATA_UNAVAILABLE'
	| 'PERSISTENCE_ERROR'
	| 'INTERNAL_ERROR';

export interface ApiErrorResponse {
	error: {
		code: ApiErrorCode;
		message: string;
		/** Narrow, typed, user-scoped details (Research field reasons or the current version); absent otherwise. */
		details?: ApiErrorDetails;
	};
}
