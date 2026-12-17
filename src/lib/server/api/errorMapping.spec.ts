import { describe, expect, it } from 'vitest';
import { InvalidTotalSavingsError } from '../domain/investmentAllocation';
import { MarketDataProviderError } from '../market-data/MarketDataProvider';
import { PersistenceError } from '../persistence/PersistenceError';
import {
	InvalidSymbolError as InvalidTargetPriceSymbolError,
	InvalidTargetPriceError,
	TargetPriceLimitReachedError
} from '../target-price/TargetPriceServiceErrors';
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
import {
	InvalidResearchClockError,
	InvalidResearchSymbolError,
	ResearchRejectedError,
	ResearchStoreContractError,
	ResearchValidationError,
	type ResearchRejectionKind
} from '../research/researchErrors';
import { ResearchStorageConfigurationError } from '../research/researchStorageConfig';
import type { ApiErrorResponse } from './ApiError';
import { InvalidRequestError, PayloadTooLargeError, UnauthenticatedError } from './errors';
import { mapErrorToResponse } from './errorMapping';

async function statusAndCode(response: Response): Promise<{ status: number; code: string }> {
	const body = (await response.json()) as ApiErrorResponse;
	return { status: response.status, code: body.error.code };
}

describe('mapErrorToResponse', () => {
	it.each([
		[new UnauthenticatedError(), 401, 'UNAUTHENTICATED'],
		[new InvalidRequestError(), 400, 'INVALID_REQUEST'],
		[new PayloadTooLargeError(), 413, 'PAYLOAD_TOO_LARGE'],
		[new InvalidWatchlistNameError('  '), 400, 'INVALID_WATCHLIST_NAME'],
		[new InvalidWatchlistSymbolError(''), 400, 'INVALID_STOCK_SYMBOL'],
		[new InvalidTargetPriceSymbolError(''), 400, 'INVALID_SYMBOL'],
		[new InvalidTargetPriceError(-1), 400, 'INVALID_TARGET_PRICE'],
		[new InvalidTotalSavingsError(-1), 400, 'INVALID_TOTAL_SAVINGS'],
		[new WatchlistNotFoundError('wl-1'), 404, 'WATCHLIST_NOT_FOUND'],
		[new SymbolNotFoundError('AAPL', 'wl-1'), 404, 'SYMBOL_NOT_FOUND'],
		[new DuplicateSymbolError('AAPL', 'wl-1'), 409, 'DUPLICATE_SYMBOL'],
		[new WatchlistStockLimitReachedError('wl-1'), 409, 'WATCHLIST_STOCK_LIMIT_REACHED'],
		[new WatchlistLimitReachedError(), 409, 'WATCHLIST_LIMIT_REACHED'],
		[new TargetPriceLimitReachedError(), 409, 'TARGET_PRICE_LIMIT_REACHED'],
		[new NoActiveWatchlistError(), 409, 'NO_ACTIVE_WATCHLIST'],
		[new UnknownStockSymbolError('DOES-NOT-EXIST'), 422, 'UNKNOWN_STOCK_SYMBOL'],
		[new MarketDataProviderError('outage'), 503, 'MARKET_DATA_UNAVAILABLE'],
		[new PersistenceError('kv failure'), 500, 'PERSISTENCE_ERROR'],
		[new Error('anything else'), 500, 'INTERNAL_ERROR'],
		[new TypeError('unexpected'), 500, 'INTERNAL_ERROR']
	])('maps %o to %i %s', async (error, expectedStatus, expectedCode) => {
		const { status, code } = await statusAndCode(mapErrorToResponse(error));
		expect(status).toBe(expectedStatus);
		expect(code).toBe(expectedCode);
	});

	it('gives a clear user-facing message for the stock-limit error, naming the capacity', async () => {
		const response = mapErrorToResponse(new WatchlistStockLimitReachedError('wl-1'));
		const body = (await response.json()) as ApiErrorResponse;

		expect(body.error.message).toContain('1,000');
		expect(body.error.message.toLowerCase()).toContain('stocks');
	});

	it('names the Watchlist limit and says existing Watchlists can still be edited or deleted (TASK-061)', async () => {
		const response = mapErrorToResponse(new WatchlistLimitReachedError());
		const body = (await response.json()) as ApiErrorResponse;

		expect(body).toEqual({
			error: {
				code: 'WATCHLIST_LIMIT_REACHED',
				message:
					'You can have up to 50 watchlists. Existing watchlists can still be edited or deleted.'
			}
		});
	});

	it('names the Target Price limit without implying that removing a stock frees a slot (TASK-061)', async () => {
		const response = mapErrorToResponse(new TargetPriceLimitReachedError());
		const body = (await response.json()) as ApiErrorResponse;

		expect(body).toEqual({
			error: {
				code: 'TARGET_PRICE_LIMIT_REACHED',
				message:
					'You can store target prices for up to 5,000 stocks, including stocks removed from watchlists. Existing target prices can still be changed, or cleared to free up space.'
			}
		});
	});

	it('gives a generic public message for an oversized request body, not internal details', async () => {
		const response = mapErrorToResponse(new PayloadTooLargeError('internal buffer detail'));
		const body = (await response.json()) as ApiErrorResponse;

		expect(response.status).toBe(413);
		expect(body).toEqual({
			error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large.' }
		});
	});

	it('never leaks the original error message for unexpected errors', async () => {
		const response = mapErrorToResponse(new Error('leaked KV key: user:secret:watchlists'));
		const body = (await response.json()) as ApiErrorResponse;

		expect(body.error.message).not.toContain('leaked KV key');
		expect(body.error.message).toBe('An unexpected error occurred.');
	});
});

describe('mapErrorToResponse: Research (TASK-050)', () => {
	const version = { generation: 'AbCdEfGhIjKlMnOpQrStUv', revision: 9, symbolRevision: 4 };

	it.each([
		['CONFLICT', 409, 'RESEARCH_CONFLICT', true],
		['REVIEW_NOT_FOUND', 404, 'RESEARCH_REVIEW_NOT_FOUND', false],
		['REVIEW_NOT_EDITABLE', 409, 'RESEARCH_REVIEW_NOT_EDITABLE', true],
		['RETRY_KEY_REUSED', 409, 'RESEARCH_RETRY_KEY_REUSED', false],
		['HISTORY_LIMIT_REACHED', 409, 'RESEARCH_HISTORY_LIMIT_REACHED', false],
		['SYMBOL_LIMIT_REACHED', 409, 'RESEARCH_SYMBOL_LIMIT_REACHED', false],
		['STORAGE_BUDGET_EXCEEDED', 409, 'STORAGE_BUDGET_EXCEEDED', false],
		['INVALID_CURSOR', 400, 'INVALID_CURSOR', false]
	] as Array<[ResearchRejectionKind, number, string, boolean]>)(
		'maps the %s rejection to %i %s',
		async (kind, expectedStatus, expectedCode, carriesVersion) => {
			const response = mapErrorToResponse(new ResearchRejectedError(kind, version));
			const body = (await response.json()) as ApiErrorResponse;
			expect(response.status).toBe(expectedStatus);
			expect(body.error.code).toBe(expectedCode);
			// Only the conflict-recovery codes carry the requesting user's current version.
			expect(body.error.details).toEqual(carriesVersion ? { current: version } : undefined);
		}
	);

	it('carries no details when the store reported no version', async () => {
		const body = (await mapErrorToResponse(
			new ResearchRejectedError('CONFLICT')
		).json()) as ApiErrorResponse;
		expect(body.error.details).toBeUndefined();
		expect('details' in body.error).toBe(false);
	});

	it('maps validation errors with safe field reasons only', async () => {
		const response = mapErrorToResponse(
			new ResearchValidationError([
				{ field: 'reviewedAt', reason: 'DATE_IN_FUTURE' },
				{ field: 'reportingPeriod.fiscalYear', reason: 'INVALID_FISCAL_YEAR' }
			])
		);
		expect(response.status).toBe(400);
		expect(await response.json()).toEqual({
			error: {
				code: 'INVALID_RESEARCH_REVIEW',
				message: 'The research review is invalid.',
				details: {
					fields: [
						{ field: 'reviewedAt', reason: 'DATE_IN_FUTURE' },
						{ field: 'reportingPeriod.fiscalYear', reason: 'INVALID_FISCAL_YEAR' }
					]
				}
			}
		});
	});

	it('reuses the existing symbol code for a bad Research symbol', async () => {
		expect(await statusAndCode(mapErrorToResponse(new InvalidResearchSymbolError()))).toEqual({
			status: 400,
			code: 'INVALID_SYMBOL'
		});
	});

	it.each([
		['a store contract failure', new ResearchStoreContractError(), 'PERSISTENCE_ERROR'],
		[
			'a missing Research binding',
			new ResearchStorageConfigurationError('missing-binding'),
			'PERSISTENCE_ERROR'
		],
		['an unusable server clock', new InvalidResearchClockError(), 'INTERNAL_ERROR']
	])('maps %s to a generic 500 %s', async (_label, error, code) => {
		expect(await statusAndCode(mapErrorToResponse(error))).toEqual({ status: 500, code });
	});

	it('never lets exception text, SQL or request values reach the client', async () => {
		const secret = 'SELECT * FROM review WHERE comment = SECRET-COMMENT user-secret-id';
		for (const error of [
			new PersistenceError(secret),
			new ResearchStoreContractError(),
			new Error(secret)
		]) {
			const text = await mapErrorToResponse(error).text();
			expect(text).not.toMatch(/SECRET|SELECT|user-secret-id/);
		}
	});
});
