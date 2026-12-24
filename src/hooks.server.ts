import type { Handle } from '@sveltejs/kit/hooks';
import { env } from 'cloudflare:workers';
import { dev } from '$app/env';
import { DevelopmentAuthenticationContext } from '#lib/server/auth/DevelopmentAuthenticationContext.js';
import { createCloudflareAccessJwtAuthenticationContext } from '#lib/server/auth/CloudflareAccessJwtAuthenticationContext.js';
import type { AuthenticationContext } from '#lib/server/auth/AuthenticationContext.js';
import type { AuthenticatedUser } from '#lib/server/auth/AuthenticatedUser.js';
import { requireUserId } from '#lib/server/api/auth.js';
import { mapErrorToResponse } from '#lib/server/api/errorMapping.js';
import { isApiRequest, withSecurityHeaders } from '#lib/server/api/responseSecurity.js';

/**
 * `dev` is a build-time constant (true only for `npm run dev`'s Vite dev
 * server) — it cannot be influenced by request headers, cookies, or query
 * parameters, which is what makes it safe as the local/production
 * authentication switch (TASK-026 §38-41).
 */
export function selectAuthenticationContext(
	event: Parameters<Handle>[0]['event']
): AuthenticationContext {
	if (dev) {
		return new DevelopmentAuthenticationContext();
	}
	// The Worker's own configuration (`cloudflare:workers`), never request data.
	return createCloudflareAccessJwtAuthenticationContext(event.request, env);
}

/** Verifies the request exactly once; any unexpected failure fails closed. */
async function authenticate(
	event: Parameters<Handle>[0]['event']
): Promise<AuthenticatedUser | undefined> {
	try {
		const result = await selectAuthenticationContext(event).getAuthenticatedUser();
		return result.status === 'authenticated' ? result.user : undefined;
	} catch {
		console.error('Authentication failed unexpectedly. Failing closed.');
		return undefined;
	}
}

/**
 * Default-deny API boundary (TASK-072, SDI-06): every `/api` request, including one for a route
 * that does not exist and any future handler, is rejected with the standard
 * `401 UNAUTHENTICATED` before routing, method dispatch, services, storage or providers unless
 * the verified identity satisfies `requireUserId`. Handlers keep their own `requireUserId` call
 * as defense in depth; it only reads `locals`, so the token is verified once per request.
 *
 * SvelteKit's CSRF origin check (`403`) and trailing-slash redirects (`308`) run before this
 * hook and are framework-generated, so they precede authentication and carry none of the
 * headers below.
 */
export const handle: Handle = async ({ event, resolve }) => {
	const apiRequest = isApiRequest(event.url, event.route.id);
	event.locals.user = await authenticate(event);

	if (apiRequest) {
		try {
			requireUserId(event.locals);
		} catch (error) {
			return withSecurityHeaders(mapErrorToResponse(error), true);
		}
	}

	return withSecurityHeaders(await resolve(event), apiRequest);
};
