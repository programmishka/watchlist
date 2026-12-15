import { env } from 'cloudflare:workers';
import { requireUserId } from '#lib/server/api/auth.js';
import { createApplicationServices } from '#lib/server/composition/createApplicationServices.js';
import { mapErrorToResponse } from '#lib/server/api/errorMapping.js';
import { parseJsonBody, requireStringField } from '#lib/server/api/requestBody.js';
import { deleteActiveWatchlist, selectActiveWatchlist } from '#lib/server/api/watchlistHandlers.js';
import { requireValidWatchlistId } from '#lib/server/watchlist/watchlistIdBoundary.js';
import type { RequestHandler } from './$types';

export const PUT: RequestHandler = async ({ locals, request }) => {
	try {
		const userId = requireUserId(locals);
		const body = await parseJsonBody(request);
		const watchlistId = requireValidWatchlistId(requireStringField(body, 'watchlistId'));
		const { watchlistService } = createApplicationServices(env);
		return await selectActiveWatchlist(userId, watchlistId, watchlistService);
	} catch (error) {
		return mapErrorToResponse(error);
	}
};

export const DELETE: RequestHandler = async ({ locals }) => {
	try {
		const userId = requireUserId(locals);
		const { watchlistService } = createApplicationServices(env);
		return await deleteActiveWatchlist(userId, watchlistService);
	} catch (error) {
		return mapErrorToResponse(error);
	}
};
