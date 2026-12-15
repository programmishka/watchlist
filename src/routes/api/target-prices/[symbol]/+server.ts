import { env } from 'cloudflare:workers';
import { requireUserId } from '#lib/server/api/auth.js';
import { createApplicationServices } from '#lib/server/composition/createApplicationServices.js';
import { mapErrorToResponse } from '#lib/server/api/errorMapping.js';
import { parseJsonBody, requireNumberField } from '#lib/server/api/requestBody.js';
import { setTargetPrice } from '#lib/server/api/targetPriceHandlers.js';
import type { RequestHandler } from './$types';

export const PUT: RequestHandler = async ({ locals, params, request }) => {
	try {
		const userId = requireUserId(locals);
		const body = await parseJsonBody(request);
		const targetPrice = requireNumberField(body, 'targetPrice');
		const { targetPriceService, marketDataProvider } = createApplicationServices(env);
		return await setTargetPrice(
			userId,
			params.symbol,
			targetPrice,
			targetPriceService,
			marketDataProvider
		);
	} catch (error) {
		return mapErrorToResponse(error);
	}
};
