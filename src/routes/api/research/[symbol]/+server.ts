import { dev } from '$app/environment';
import { requireUserId } from '$lib/server/api/auth';
import { createResearchServices } from '$lib/server/composition/createApplicationServices';
import { mapErrorToResponse } from '$lib/server/api/errorMapping';
import { getResearchDetail } from '$lib/server/api/researchHandlers';
import { requireCanonicalResearchSymbol } from '$lib/server/research/researchBoundary';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, platform, params }) => {
	try {
		const userId = requireUserId(locals);
		const symbol = requireCanonicalResearchSymbol(params.symbol);
		const { researchQueryService } = createResearchServices(platform, { developmentBuild: dev });
		return await getResearchDetail(userId, symbol, researchQueryService);
	} catch (error) {
		return mapErrorToResponse(error);
	}
};
