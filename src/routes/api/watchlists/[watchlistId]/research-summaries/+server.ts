import { env } from 'cloudflare:workers';
import { dev } from '$app/env';
import { requireUserId } from '#lib/server/api/auth.js';
import { createResearchServices } from '#lib/server/composition/createApplicationServices.js';
import { mapErrorToResponse } from '#lib/server/api/errorMapping.js';
import { getResearchSummaries } from '#lib/server/api/researchHandlers.js';
import { requireValidWatchlistId } from '#lib/server/watchlist/watchlistIdBoundary.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, params }) => {
	try {
		const userId = requireUserId(locals);
		const watchlistId = requireValidWatchlistId(params.watchlistId);
		const { researchQueryService } = createResearchServices(env, { developmentBuild: dev });
		return await getResearchSummaries(userId, watchlistId, researchQueryService);
	} catch (error) {
		return mapErrorToResponse(error);
	}
};
