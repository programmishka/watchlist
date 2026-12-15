import { env } from 'cloudflare:workers';
import { dev } from '$app/env';
import { requireUserId } from '#lib/server/api/auth.js';
import { createResearchServices } from '#lib/server/composition/createApplicationServices.js';
import { mapErrorToResponse } from '#lib/server/api/errorMapping.js';
import { getResearchDetail } from '#lib/server/api/researchHandlers.js';
import { requireCanonicalResearchSymbol } from '#lib/server/research/researchBoundary.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, params }) => {
	try {
		const userId = requireUserId(locals);
		const symbol = requireCanonicalResearchSymbol(params.symbol);
		const { researchQueryService } = createResearchServices(env, { developmentBuild: dev });
		return await getResearchDetail(userId, symbol, researchQueryService);
	} catch (error) {
		return mapErrorToResponse(error);
	}
};
