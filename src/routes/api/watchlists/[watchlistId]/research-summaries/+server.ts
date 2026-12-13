import { dev } from '$app/environment';
import { requireUserId } from '$lib/server/api/auth';
import { createResearchServices } from '$lib/server/composition/createApplicationServices';
import { mapErrorToResponse } from '$lib/server/api/errorMapping';
import { getResearchSummaries } from '$lib/server/api/researchHandlers';
import { requireValidWatchlistId } from '$lib/server/watchlist/watchlistIdBoundary';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, platform, params }) => {
	try {
		const userId = requireUserId(locals);
		const watchlistId = requireValidWatchlistId(params.watchlistId);
		const { researchQueryService } = createResearchServices(platform, { developmentBuild: dev });
		return await getResearchSummaries(userId, watchlistId, researchQueryService);
	} catch (error) {
		return mapErrorToResponse(error);
	}
};
