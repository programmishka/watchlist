import { env } from 'cloudflare:workers';
import { requireUserId } from '#lib/server/api/auth.js';
import { createApplicationServices } from '#lib/server/composition/createApplicationServices.js';
import { mapErrorToResponse } from '#lib/server/api/errorMapping.js';
import { deleteWatchlist, getComposedWatchlist } from '#lib/server/api/watchlistHandlers.js';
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

/**
 * TASK-069 (SDI-01): deletion is addressed by the path ID only; the stored
 * active selection never chooses the target. The obsolete
 * `DELETE /api/watchlists/active` has no handler and is answered `405`.
 */
export const DELETE: RequestHandler = async ({ locals, params }) => {
	try {
		const userId = requireUserId(locals);
		const watchlistId = requireValidWatchlistId(params.watchlistId);
		const { watchlistService } = createApplicationServices(env);
		return await deleteWatchlist(userId, watchlistId, watchlistService);
	} catch (error) {
		return mapErrorToResponse(error);
	}
};
