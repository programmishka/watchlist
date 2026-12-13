import { dev } from '$app/environment';
import { requireUserId } from '$lib/server/api/auth';
import { createResearchServices } from '$lib/server/composition/createApplicationServices';
import { mapErrorToResponse } from '$lib/server/api/errorMapping';
import { appendResearchReview, getResearchHistory } from '$lib/server/api/researchHandlers';
import { parseAppendReviewRequest, parseHistoryQuery } from '$lib/server/api/researchRequests';
import { MAX_RESEARCH_REQUEST_BODY_BYTES, parseJsonBody } from '$lib/server/api/requestBody';
import { requireCanonicalResearchSymbol } from '$lib/server/research/researchBoundary';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, platform, params, url }) => {
	try {
		const userId = requireUserId(locals);
		const symbol = requireCanonicalResearchSymbol(params.symbol);
		const query = parseHistoryQuery(url.searchParams);
		const { researchQueryService } = createResearchServices(platform, { developmentBuild: dev });
		return await getResearchHistory(userId, symbol, query, researchQueryService);
	} catch (error) {
		return mapErrorToResponse(error);
	}
};

export const POST: RequestHandler = async ({ locals, platform, params, request }) => {
	try {
		const userId = requireUserId(locals);
		const symbol = requireCanonicalResearchSymbol(params.symbol);
		const body = await parseJsonBody(request, MAX_RESEARCH_REQUEST_BODY_BYTES);
		const input = parseAppendReviewRequest(symbol, body);
		const { researchMutationService } = createResearchServices(platform, {
			developmentBuild: dev
		});
		return await appendResearchReview(userId, input, researchMutationService);
	} catch (error) {
		return mapErrorToResponse(error);
	}
};
