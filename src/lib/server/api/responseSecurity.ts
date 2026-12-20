/**
 * Application-controlled HTTP response policy (TASK-072, SDI-04 and SDI-06), applied once in
 * `hooks.server.ts` to every response the SvelteKit server produces. Static assets served by the
 * Workers asset router (`/_app/immutable/*`, `static/`) never pass through here and keep the
 * adapter's `_headers` caching; edge policies such as HSTS stay with Cloudflare.
 */

/** Sent on every application response (documents, API, framework error pages). */
export const BASELINE_SECURITY_HEADERS: Readonly<Record<string, string>> = {
	'x-content-type-options': 'nosniff',
	'referrer-policy': 'strict-origin-when-cross-origin',
	// Legacy counterpart of the documents' CSP `frame-ancestors 'none'`; nothing embeds the app.
	'x-frame-options': 'DENY'
};

/**
 * Sent additionally on every `/api` response, success or error. API data is per-user and must
 * never be stored by a browser or shared cache; JSON never needs to load or embed anything.
 */
export const API_RESPONSE_HEADERS: Readonly<Record<string, string>> = {
	'cache-control': 'no-store',
	'content-security-policy': "default-src 'none'; frame-ancestors 'none'"
};

function isApiPath(path: string): boolean {
	return path === '/api' || path.startsWith('/api/');
}

function decodePath(pathname: string): string {
	try {
		return decodeURIComponent(pathname);
	} catch {
		return pathname;
	}
}

/**
 * Whether a request addresses the API: `/api` or a descendant (`/api-example` is not one).
 * Deliberately broad, because the answer decides default-deny authentication: any one of the
 * raw path, the percent-decoded path SvelteKit routes on, or the matched route ID is enough.
 * A request for an unmatched `/api/…` path is therefore an API request too.
 */
export function isApiRequest(url: URL, routeId: string | null): boolean {
	return (
		isApiPath(url.pathname) ||
		isApiPath(decodePath(url.pathname)) ||
		(routeId !== null && isApiPath(routeId))
	);
}

/**
 * Adds the policy headers, replacing any value a handler set for the same header (Research
 * handlers already send `no-store`). Status and body are preserved. A response whose headers are
 * immutable (for example one obtained through `fetch`) is copied first.
 */
export function withSecurityHeaders(response: Response, isApi: boolean): Response {
	const headers = isApi
		? { ...BASELINE_SECURITY_HEADERS, ...API_RESPONSE_HEADERS }
		: BASELINE_SECURITY_HEADERS;
	let target = response;
	try {
		applyHeaders(target.headers, headers);
	} catch {
		target = new Response(response.body, response);
		applyHeaders(target.headers, headers);
	}
	return target;
}

function applyHeaders(target: Headers, headers: Readonly<Record<string, string>>): void {
	for (const [name, value] of Object.entries(headers)) {
		target.set(name, value);
	}
}
