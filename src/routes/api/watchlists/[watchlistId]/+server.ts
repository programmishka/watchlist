import { env } from 'cloudflare:workers';
import { requireUserId } from '#lib/server/api/auth.js';
import { createApplicationServices } from '#lib/server/composition/createApplicationServices.js';
import { mapErrorToResponse } from '#lib/server/api/errorMapping.js';
import { getComposedWatchlist } from '#lib/server/api/watchlistHandlers.js';
import { requireValidWatchlistId } from '#lib/server/watchlist/watchlistIdBoundary.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, params }) => {
	try {
		const userId = requireUserId(locals);
		const watchlistId = requireValidWatchlistId(params.watchlistId);
		const { watchlistQueryService } = createApplicationServices(env);
		return await getComposedWatchlist(userId, watchlistId, watchlistQueryService);
	} catch (error) {
		return mapErrorToResponse(error);
	}
};
