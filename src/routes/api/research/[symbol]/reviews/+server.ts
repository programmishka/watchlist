import { env } from 'cloudflare:workers';
import { dev } from '$app/env';
import { requireUserId } from '#lib/server/api/auth.js';
import { createResearchServices } from '#lib/server/composition/createApplicationServices.js';
import { mapErrorToResponse } from '#lib/server/api/errorMapping.js';
import { appendResearchReview, getResearchHistory } from '#lib/server/api/researchHandlers.js';
import { parseAppendReviewRequest, parseHistoryQuery } from '#lib/server/api/researchRequests.js';
import { MAX_RESEARCH_REQUEST_BODY_BYTES, parseJsonBody } from '#lib/server/api/requestBody.js';
import { requireCanonicalResearchSymbol } from '#lib/server/research/researchBoundary.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, params, url }) => {
	try {
		const userId = requireUserId(locals);
		const symbol = requireCanonicalResearchSymbol(params.symbol);
		const query = parseHistoryQuery(url.searchParams);
		const { researchQueryService } = createResearchServices(env, { developmentBuild: dev });
		return await getResearchHistory(userId, symbol, query, researchQueryService);
	} catch (error) {
		return mapErrorToResponse(error);
	}
};

export const POST: RequestHandler = async ({ locals, params, request }) => {
	try {
		const userId = requireUserId(locals);
		const symbol = requireCanonicalResearchSymbol(params.symbol);
		const body = await parseJsonBody(request, MAX_RESEARCH_REQUEST_BODY_BYTES);
		const input = parseAppendReviewRequest(symbol, body);
		const { researchMutationService } = createResearchServices(env, {
			developmentBuild: dev
		});
		return await appendResearchReview(userId, input, researchMutationService);
	} catch (error) {
		return mapErrorToResponse(error);
	}
};
