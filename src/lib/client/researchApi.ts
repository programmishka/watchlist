import type {
	AppendResearchReviewRequest,
	ApiErrorDetails,
	ResearchAssessedDetailDto,
	EditResearchReviewRequest,
	ResearchDetailResponse,
	ResearchHistoryResponse,
	ResearchMutationResponse,
	ResearchSummariesResponse
} from '../shared/researchApi';
import { THESIS_STATUSES, REVIEW_TYPES } from '../shared/research';

/**
 * Typed HTTP client of the Stock Research REST API (TASK-051). Transport only:
 * URLs, methods, JSON and mapping failures to `ResearchApiError`. It imports
 * client-safe shared transport types and nothing from `$lib/server`.
 *
 * The authoritative contract is `docs/development/research-api.md`. History
 * paging (TASK-053) is transport only here: the cursor is opaque and is passed
 * through unchanged; its lifecycle lives in `ResearchWorkspace`.
 */

/**
 * Client representation of the stable API error shape. In addition to the
 * code/message/status that `WatchlistApiError` carries, it preserves the
 * narrowly typed Research `details` (field reasons, current version) so the
 * workspace can tell a field rejection from a version conflict.
 *
 * `code` values that the server never sends are produced locally:
 * `NETWORK_ERROR` (the request did not complete, status `0`) and
 * `INVALID_RESPONSE` (a success status with an unusable body). Both mean the
 * outcome of a mutation is **unknown**.
 */
export class ResearchApiError extends Error {
	readonly code: string;
	readonly status: number;
	readonly details?: ApiErrorDetails;

	constructor(code: string, message: string, status: number, details?: ApiErrorDetails) {
		super(message);
		this.name = 'ResearchApiError';
		this.code = code;
		this.status = status;
		this.details = details;
	}
}

/**
 * `true` when the outcome of a **mutation** is unknown: the request may or may
 * not have been committed, so only an identical retry (same key, same payload,
 * same preconditions) or a fresh authoritative read can resolve it. A
 * definitive rejection (400, 401, 404, 409, 413) wrote nothing.
 */
export function isAmbiguousMutationFailure(error: ResearchApiError): boolean {
	return (
		error.status === 0 ||
		error.status >= 500 ||
		error.status === 408 ||
		error.status === 429 ||
		error.code === 'NETWORK_ERROR' ||
		error.code === 'INVALID_RESPONSE'
	);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function requestJson<T>(
	input: string,
	init: RequestInit | undefined,
	isExpectedShape: (value: unknown) => value is T
): Promise<T> {
	let response: Response;
	try {
		response = await fetch(input, init);
	} catch {
		throw new ResearchApiError(
			'NETWORK_ERROR',
			'Unable to reach the server. Check your connection and try again.',
			0
		);
	}

	if (!response.ok) {
		const body: unknown = await response.json().catch(() => undefined);
		const error = isRecord(body) && isRecord(body.error) ? body.error : undefined;
		throw new ResearchApiError(
			typeof error?.code === 'string' ? error.code : 'UNKNOWN_ERROR',
			typeof error?.message === 'string' ? error.message : 'An unexpected error occurred.',
			response.status,
			isRecord(error?.details) ? (error.details as unknown as ApiErrorDetails) : undefined
		);
	}

	let body: unknown;
	try {
		body = await response.json();
	} catch {
		body = undefined;
	}
	if (!isExpectedShape(body)) {
		throw new ResearchApiError(
			'INVALID_RESPONSE',
			'The server sent a response that could not be read.',
			response.status
		);
	}
	return body;
}

// ---------------------------------------------------------------------------
// Shape guards. They check what the client dereferences, not the whole DTO: the
// server owns the contract, the client only refuses to act on a body that
// cannot be what the contract says (it becomes `INVALID_RESPONSE`).
// ---------------------------------------------------------------------------

function hasStoreVersion(value: unknown): boolean {
	return (
		isRecord(value) &&
		typeof value.generation === 'string' &&
		typeof value.revision === 'number' &&
		(value.symbolRevision === undefined || typeof value.symbolRevision === 'number')
	);
}

function isSummariesResponse(value: unknown): value is ResearchSummariesResponse {
	return (
		isRecord(value) &&
		typeof value.watchlistId === 'string' &&
		hasStoreVersion(value.version) &&
		typeof value.membershipTruncated === 'boolean' &&
		Array.isArray(value.entries) &&
		value.entries.every(
			(entry) =>
				isRecord(entry) &&
				typeof entry.symbol === 'string' &&
				(entry.status === 'UNAVAILABLE' ||
					(typeof entry.researchSymbol === 'string' &&
						(entry.status === 'NOT_ASSESSED' ||
							(entry.status === 'ASSESSED' &&
								typeof entry.symbolRevision === 'number' &&
								isRecord(entry.summary)))))
		)
	);
}

function isAssessedDetail(value: unknown): value is ResearchAssessedDetailDto {
	return (
		isRecord(value) &&
		value.assessed === true &&
		typeof value.symbol === 'string' &&
		hasStoreVersion(value.version) &&
		isRecord(value.summary) &&
		isRecord(value.currentReview) &&
		typeof value.currentReview.id === 'string' &&
		isRecord(value.previewContext)
	);
}

function isDetailResponse(value: unknown): value is ResearchDetailResponse {
	return (
		isAssessedDetail(value) ||
		(isRecord(value) &&
			value.assessed === false &&
			typeof value.symbol === 'string' &&
			hasStoreVersion(value.version))
	);
}

function isReviewDto(value: unknown): boolean {
	return (
		isRecord(value) &&
		typeof value.id === 'string' &&
		typeof value.createdAt === 'string' &&
		typeof value.reviewedAt === 'string' &&
		(REVIEW_TYPES as readonly unknown[]).includes(value.reviewType) &&
		(THESIS_STATUSES as readonly unknown[]).includes(value.thesisStatus)
	);
}

function isHistoryResponse(value: unknown): value is ResearchHistoryResponse {
	return (
		isRecord(value) &&
		typeof value.symbol === 'string' &&
		hasStoreVersion(value.version) &&
		isRecord(value.version) &&
		typeof value.version.symbolRevision === 'number' &&
		typeof value.historyChanged === 'boolean' &&
		Array.isArray(value.reviews) &&
		value.reviews.every(isReviewDto) &&
		(value.nextCursor === undefined || typeof value.nextCursor === 'string')
	);
}

function isMutationResponse(value: unknown): value is ResearchMutationResponse {
	return (
		isRecord(value) &&
		typeof value.replayed === 'boolean' &&
		isRecord(value.review) &&
		typeof value.review.id === 'string' &&
		isAssessedDetail(value.detail)
	);
}

function jsonInit(method: 'POST' | 'PUT', body: unknown): RequestInit {
	return {
		method,
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body)
	};
}

/** `GET /api/watchlists/{watchlistId}/research-summaries` */
export function loadResearchSummaries(watchlistId: string): Promise<ResearchSummariesResponse> {
	return requestJson(
		`/api/watchlists/${encodeURIComponent(watchlistId)}/research-summaries`,
		undefined,
		isSummariesResponse
	);
}

/** `GET /api/research/{symbol}`. Confirmed absence is a successful `assessed: false` response. */
export function loadResearchDetail(symbol: string): Promise<ResearchDetailResponse> {
	return requestJson(`/api/research/${encodeURIComponent(symbol)}`, undefined, isDetailResponse);
}

/**
 * `GET /api/research/{symbol}/reviews`: one keyset history page, newest first, in
 * the server's order. The page size is the server default (20). `cursor` is the
 * previous response's `nextCursor`: it is opaque and forwarded unchanged (only
 * URL-encoded for transport). Nothing is reordered, merged or interpreted here.
 */
export function loadResearchHistory(
	symbol: string,
	cursor?: string
): Promise<ResearchHistoryResponse> {
	const query = cursor === undefined ? '' : `?cursor=${encodeURIComponent(cursor)}`;
	return requestJson(
		`/api/research/${encodeURIComponent(symbol)}/reviews${query}`,
		undefined,
		isHistoryResponse
	);
}

/** `POST /api/research/{symbol}/reviews`: append a review (`201`, or `200` on replay). */
export function appendResearchReview(
	symbol: string,
	request: AppendResearchReviewRequest
): Promise<ResearchMutationResponse> {
	return requestJson(
		`/api/research/${encodeURIComponent(symbol)}/reviews`,
		jsonInit('POST', request),
		isMutationResponse
	);
}

/** `PUT /api/research/{symbol}/reviews/{reviewId}`: correct the current review. */
export function editResearchReview(
	symbol: string,
	reviewId: string,
	request: EditResearchReviewRequest
): Promise<ResearchMutationResponse> {
	return requestJson(
		`/api/research/${encodeURIComponent(symbol)}/reviews/${encodeURIComponent(reviewId)}`,
		jsonInit('PUT', request),
		isMutationResponse
	);
}

/** The injectable surface of the Research client (fake in unit tests). */
export interface ResearchApi {
	loadResearchSummaries: typeof loadResearchSummaries;
	loadResearchDetail: typeof loadResearchDetail;
	loadResearchHistory: typeof loadResearchHistory;
	appendResearchReview: typeof appendResearchReview;
	editResearchReview: typeof editResearchReview;
}

export const defaultResearchApi: ResearchApi = {
	loadResearchSummaries,
	loadResearchDetail,
	loadResearchHistory,
	appendResearchReview,
	editResearchReview
};
