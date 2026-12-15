import { env } from 'cloudflare:workers';
import { requireUserId } from '#lib/server/api/auth.js';
import { createApplicationServices } from '#lib/server/composition/createApplicationServices.js';
import { mapErrorToResponse } from '#lib/server/api/errorMapping.js';
import { parseJsonBody } from '#lib/server/api/requestBody.js';
import {
	calculateInvestmentAllocation,
	requireValidTotalSavings
} from '#lib/server/api/investmentAllocationHandlers.js';
import { requireValidWatchlistId } from '#lib/server/watchlist/watchlistIdBoundary.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, params, request }) => {
	try {
		const userId = requireUserId(locals);
		const watchlistId = requireValidWatchlistId(params.watchlistId);
		const body = await parseJsonBody(request);
		const totalSavings = requireValidTotalSavings(body);
		const { investmentAllocationService } = createApplicationServices(env);
		return await calculateInvestmentAllocation(
			userId,
			watchlistId,
			totalSavings,
			investmentAllocationService
		);
	} catch (error) {
		return mapErrorToResponse(error);
	}
};
