import { env } from 'cloudflare:workers';
import { requireUserId } from '#lib/server/api/auth.js';
import { createApplicationServices } from '#lib/server/composition/createApplicationServices.js';
import { mapErrorToResponse } from '#lib/server/api/errorMapping.js';
import { removeStock } from '#lib/server/api/watchlistHandlers.js';
import { requireValidRemovalSymbol } from '#lib/server/watchlist/removalSymbolBoundary.js';
import { requireValidWatchlistId } from '#lib/server/watchlist/watchlistIdBoundary.js';
import type { RequestHandler } from './$types';

export const DELETE: RequestHandler = async ({ locals, params }) => {
	try {
		const userId = requireUserId(locals);
		const watchlistId = requireValidWatchlistId(params.watchlistId);
		const symbol = requireValidRemovalSymbol(params.symbol);
		const { watchlistService, watchlistQueryService } = createApplicationServices(env);
		return await removeStock(userId, watchlistId, symbol, watchlistService, watchlistQueryService);
	} catch (error) {
		return mapErrorToResponse(error);
	}
};
