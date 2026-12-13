import { dev } from '$app/environment';
import { requireUserId } from '$lib/server/api/auth';
import { createResearchServices } from '$lib/server/composition/createApplicationServices';
import { mapErrorToResponse } from '$lib/server/api/errorMapping';
import { editResearchReview } from '$lib/server/api/researchHandlers';
import { parseEditReviewRequest } from '$lib/server/api/researchRequests';
import { MAX_RESEARCH_REQUEST_BODY_BYTES, parseJsonBody } from '$lib/server/api/requestBody';
import {
	requireCanonicalResearchSymbol,
	requireResearchReviewId
} from '$lib/server/research/researchBoundary';
import type { RequestHandler } from './$types';

export const PUT: RequestHandler = async ({ locals, platform, params, request }) => {
	try {
		const userId = requireUserId(locals);
		const symbol = requireCanonicalResearchSymbol(params.symbol);
		const reviewId = requireResearchReviewId(params.reviewId);
		const body = await parseJsonBody(request, MAX_RESEARCH_REQUEST_BODY_BYTES);
		const input = parseEditReviewRequest(symbol, reviewId, body);
		const { researchMutationService } = createResearchServices(platform, {
			developmentBuild: dev
		});
		return await editResearchReview(userId, input, researchMutationService);
	} catch (error) {
		return mapErrorToResponse(error);
	}
};
