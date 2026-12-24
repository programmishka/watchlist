import { env } from 'cloudflare:workers';
import { requireUserId } from '#lib/server/api/auth.js';
import { createApplicationServices } from '#lib/server/composition/createApplicationServices.js';
import { mapErrorToResponse } from '#lib/server/api/errorMapping.js';
import { parseJsonBody, requireStringField } from '#lib/server/api/requestBody.js';
import { addStock } from '#lib/server/api/watchlistHandlers.js';
import { requireValidWatchlistId } from '#lib/server/watchlist/watchlistIdBoundary.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, params, request }) => {
	try {
		const userId = requireUserId(locals);
		const watchlistId = requireValidWatchlistId(params.watchlistId);
		const body = await parseJsonBody(request);
		const symbol = requireStringField(body, 'symbol');
		const { addStockToWatchlistService, watchlistQueryService } = createApplicationServices(env);
		return await addStock(
			userId,
			watchlistId,
			symbol,
			addStockToWatchlistService,
			watchlistQueryService
		);
	} catch (error) {
		return mapErrorToResponse(error);
	}
};
