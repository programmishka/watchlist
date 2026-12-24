import { env } from 'cloudflare:workers';
import { requireUserId } from '#lib/server/api/auth.js';
import { createApplicationServices } from '#lib/server/composition/createApplicationServices.js';
import { mapErrorToResponse } from '#lib/server/api/errorMapping.js';
import { parseJsonBody, requireStringField } from '#lib/server/api/requestBody.js';
import { createWatchlist, listWatchlists } from '#lib/server/api/watchlistHandlers.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals }) => {
	try {
		const userId = requireUserId(locals);
		const { watchlistService } = createApplicationServices(env);
		return await listWatchlists(userId, watchlistService);
	} catch (error) {
		return mapErrorToResponse(error);
	}
};

export const POST: RequestHandler = async ({ locals, request }) => {
	try {
		const userId = requireUserId(locals);
		const body = await parseJsonBody(request);
		const name = requireStringField(body, 'name');
		const { watchlistService } = createApplicationServices(env);
		return await createWatchlist(userId, name, watchlistService);
	} catch (error) {
		return mapErrorToResponse(error);
	}
};
