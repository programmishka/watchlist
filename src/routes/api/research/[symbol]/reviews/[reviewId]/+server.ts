import { env } from 'cloudflare:workers';
import { dev } from '$app/env';
import { requireUserId } from '#lib/server/api/auth.js';
import { createResearchServices } from '#lib/server/composition/createApplicationServices.js';
import { mapErrorToResponse } from '#lib/server/api/errorMapping.js';
import { editResearchReview } from '#lib/server/api/researchHandlers.js';
import { parseEditReviewRequest } from '#lib/server/api/researchRequests.js';
import { MAX_RESEARCH_REQUEST_BODY_BYTES, parseJsonBody } from '#lib/server/api/requestBody.js';
import {
	requireCanonicalResearchSymbol,
	requireResearchReviewId
} from '#lib/server/research/researchBoundary.js';
import type { RequestHandler } from './$types';

export const PUT: RequestHandler = async ({ locals, params, request }) => {
	try {
		const userId = requireUserId(locals);
		const symbol = requireCanonicalResearchSymbol(params.symbol);
		const reviewId = requireResearchReviewId(params.reviewId);
		const body = await parseJsonBody(request, MAX_RESEARCH_REQUEST_BODY_BYTES);
		const input = parseEditReviewRequest(symbol, reviewId, body);
		const { researchMutationService } = createResearchServices(env, {
			developmentBuild: dev
		});
		return await editResearchReview(userId, input, researchMutationService);
	} catch (error) {
		return mapErrorToResponse(error);
	}
};
