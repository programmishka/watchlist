import { json } from '@sveltejs/kit';
import type {
	AppendResearchReviewInput,
	EditResearchReviewInput,
	ResearchMutationService
} from '../research/ResearchMutationService';
import type { ResearchQueryService } from '../research/ResearchQueryService';
import {
	toDetailResponse,
	toHistoryResponse,
	toMutationResponse,
	toSummariesResponse
} from './researchDto';
import type { ResearchHistoryQuery } from './researchRequests';

/**
 * Research responses are per-user and versioned: they must never be stored by a
 * shared or browser cache and then shown as current.
 */
const NO_STORE = { 'cache-control': 'no-store' } as const;

export async function getResearchSummaries(
	userId: string,
	watchlistId: string,
	researchQueryService: ResearchQueryService
): Promise<Response> {
	const view = await researchQueryService.getWatchlistSummaries(userId, watchlistId);
	return json(toSummariesResponse(view), { headers: NO_STORE });
}

export async function getResearchDetail(
	userId: string,
	symbol: string,
	researchQueryService: ResearchQueryService
): Promise<Response> {
	const detail = await researchQueryService.getDetail(userId, symbol);
	return json(toDetailResponse(detail), { headers: NO_STORE });
}

export async function getResearchHistory(
	userId: string,
	symbol: string,
	query: ResearchHistoryQuery,
	researchQueryService: ResearchQueryService
): Promise<Response> {
	const view = await researchQueryService.getHistory(userId, { symbol, ...query });
	return json(toHistoryResponse(view, symbol), { headers: NO_STORE });
}

/** `201 Created`, or `200 OK` when a recognized retry returned the current state without writing. */
export async function appendResearchReview(
	userId: string,
	input: AppendResearchReviewInput,
	researchMutationService: ResearchMutationService
): Promise<Response> {
	const result = await researchMutationService.appendReview(userId, input);
	return json(toMutationResponse(result), {
		status: result.replayed ? 200 : 201,
		headers: NO_STORE
	});
}

/** Always `200 OK`, including a replay. */
export async function editResearchReview(
	userId: string,
	input: EditResearchReviewInput,
	researchMutationService: ResearchMutationService
): Promise<Response> {
	const result = await researchMutationService.editCurrentReview(userId, input);
	return json(toMutationResponse(result), { headers: NO_STORE });
}
