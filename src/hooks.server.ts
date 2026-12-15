import type { Handle } from '@sveltejs/kit/hooks';
import { env } from 'cloudflare:workers';
import { dev } from '$app/env';
import { DevelopmentAuthenticationContext } from '#lib/server/auth/DevelopmentAuthenticationContext.js';
import { createCloudflareAccessJwtAuthenticationContext } from '#lib/server/auth/CloudflareAccessJwtAuthenticationContext.js';
import type { AuthenticationContext } from '#lib/server/auth/AuthenticationContext.js';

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

export const handle: Handle = async ({ event, resolve }) => {
	const authenticationContext = selectAuthenticationContext(event);
	const result = await authenticationContext.getAuthenticatedUser();

	event.locals.user = result.status === 'authenticated' ? result.user : undefined;

	return resolve(event);
};
