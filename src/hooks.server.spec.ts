import { describe, expect, it, vi } from 'vitest';
import type { Handle } from '@sveltejs/kit/hooks';

/**
 * `DevelopmentAuthenticationContext` is re-imported here (rather than
 * statically at the top of this file) so that after `vi.resetModules()` it
 * comes from the same fresh module registry entry as the one
 * `./hooks.server` sees — otherwise `instanceof` would compare two distinct
 * class objects and fail even when the selection logic is correct.
 */
async function importHooksWithDevFlag(devValue: boolean) {
	vi.resetModules();
	vi.doMock('$app/env', () => ({ dev: devValue }));
	const [hooks, developmentAuth] = await Promise.all([
		import('./hooks.server'),
		import('#lib/server/auth/DevelopmentAuthenticationContext.js')
	]);
	return {
		...hooks,
		DevelopmentAuthenticationContext: developmentAuth.DevelopmentAuthenticationContext
	};
}

function fakeEvent(request: Request): Parameters<Handle>[0]['event'] {
	return { request, platform: undefined } as unknown as Parameters<Handle>[0]['event'];
}

describe('selectAuthenticationContext (local/production selection)', () => {
	it('selects DevelopmentAuthenticationContext when the build-time dev flag is true', async () => {
		const { selectAuthenticationContext, DevelopmentAuthenticationContext } =
			await importHooksWithDevFlag(true);

		const request = new Request('https://watchlist.example.test/');
		const context = selectAuthenticationContext(fakeEvent(request));

		expect(context).toBeInstanceOf(DevelopmentAuthenticationContext);
	});

	it('ignores request-controlled bypass attempts and still selects the production context when dev is false', async () => {
		const { selectAuthenticationContext, DevelopmentAuthenticationContext } =
			await importHooksWithDevFlag(false);

		const request = new Request('https://watchlist.example.test/?dev=true&local=true', {
			headers: { 'X-Development-User': 'true', 'X-Debug-Auth': 'true' }
		});
		const context = selectAuthenticationContext(fakeEvent(request));

		expect(context).not.toBeInstanceOf(DevelopmentAuthenticationContext);
	});

	it('never returns the development user through the production path, even with an attempted bypass header and a fake token', async () => {
		const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
		const { selectAuthenticationContext } = await importHooksWithDevFlag(false);

		const request = new Request('https://watchlist.example.test/?dev=true', {
			headers: {
				'X-Development-User': 'local-development-user',
				'Cf-Access-Jwt-Assertion': 'not-a-real-jwt'
			}
		});
		const context = selectAuthenticationContext(fakeEvent(request));
		const result = await context.getAuthenticatedUser();

		expect(result).toEqual({ status: 'unauthenticated' });
		consoleError.mockRestore();
	});
});

/**
 * TASK-072 (SDI-04, SDI-06): the `handle` hook as the default-deny API boundary and the
 * centralized response policy. The production authentication factory is replaced by a counting
 * stub, so each test controls the verification result and can count verifications.
 */
type StubResult =
	| { status: 'authenticated'; user: { id: string; email?: string } }
	| { status: 'unauthenticated' }
	| { status: 'invalid-identity' }
	| Error;

async function importHandleWith(result: StubResult) {
	vi.resetModules();
	vi.doMock('$app/env', () => ({ dev: false }));
	const getAuthenticatedUser = vi.fn(async () => {
		if (result instanceof Error) throw result;
		return result;
	});
	const factory = vi.fn(() => ({ getAuthenticatedUser }));
	vi.doMock('#lib/server/auth/CloudflareAccessJwtAuthenticationContext.js', () => ({
		createCloudflareAccessJwtAuthenticationContext: factory
	}));
	const { handle } = await import('./hooks.server');
	return { handle, getAuthenticatedUser, factory };
}

function hookEvent(path: string, options: { method?: string; routeId?: string | null } = {}) {
	const url = new URL(`https://watchlist.example.test${path}`);
	return {
		request: new Request(url, { method: options.method ?? 'GET' }),
		url,
		route: { id: options.routeId ?? null },
		locals: {} as App.Locals
	} as unknown as Parameters<Handle>[0]['event'];
}

const AUTHENTICATED: StubResult = { status: 'authenticated', user: { id: 'user-1' } };

function expectBaselineHeaders(response: Response) {
	expect(response.headers.get('x-content-type-options')).toBe('nosniff');
	expect(response.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
	expect(response.headers.get('x-frame-options')).toBe('DENY');
}

function expectApiHeaders(response: Response) {
	expectBaselineHeaders(response);
	expect(response.headers.get('cache-control')).toBe('no-store');
	expect(response.headers.get('content-security-policy')).toBe(
		"default-src 'none'; frame-ancestors 'none'"
	);
}

function expectDocumentHeaders(response: Response) {
	expectBaselineHeaders(response);
	expect(response.headers.get('cache-control')).toBe('no-store');
}

/** A document as SvelteKit renders it: `text/html` without parameters. */
function htmlResponse(body: string | null, init: ResponseInit = {}): Response {
	const headers = new Headers(init.headers);
	if (!headers.has('content-type')) headers.set('content-type', 'text/html');
	return new Response(body, { ...init, headers });
}

const DOCUMENT_CSP = "script-src 'self' 'nonce-abc'; frame-ancestors 'none'";

describe('handle: default-deny API authentication (TASK-072, SDI-06)', () => {
	it.each([
		['/api', null],
		['/api/', null],
		['/api/watchlists', '/api/watchlists'],
		['/api/watchlists/wl-1/stocks/AAPL', '/api/watchlists/[watchlistId]/stocks/[symbol]'],
		['/api/research/AAPL/reviews', '/api/research/[symbol]/reviews'],
		['/api/route-that-does-not-exist', null],
		['/api/future-handler-without-auth-call', '/api/future-handler-without-auth-call'],
		['/%61pi/watchlists', '/api/watchlists'],
		['/%61pi/not-routed', null],
		['/api/%E0%A4%A', null],
		['/elsewhere', '/api/matched-by-route-id-only']
	])(
		'answers %s (route %s) with 401 UNAUTHENTICATED before any handler runs',
		async (path, routeId) => {
			const { handle } = await importHandleWith({ status: 'unauthenticated' });
			const resolve = vi.fn(async () => new Response('handler reached'));

			const response = await handle({ event: hookEvent(path, { routeId }), resolve });

			expect(resolve).not.toHaveBeenCalled();
			expect(response.status).toBe(401);
			expect(await response.json()).toEqual({
				error: { code: 'UNAUTHENTICATED', message: 'Authentication is required.' }
			});
			expectApiHeaders(response);
		}
	);

	it.each(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD'])(
		'denies an unauthenticated %s before method dispatch (no 404/405 disclosure)',
		async (method) => {
			const { handle } = await importHandleWith({ status: 'unauthenticated' });
			const resolve = vi.fn(async () => new Response(null, { status: 405 }));

			const response = await handle({
				event: hookEvent('/api/watchlists/active', { method, routeId: '/api/watchlists/active' }),
				resolve
			});

			expect(resolve).not.toHaveBeenCalled();
			expect(response.status).toBe(401);
		}
	);

	it.each([
		['an invalid identity', { status: 'invalid-identity' } as StubResult],
		['a blank verified subject', { status: 'authenticated', user: { id: '   ' } } as StubResult],
		[
			'an over-long subject',
			{ status: 'authenticated', user: { id: 'a'.repeat(494) } } as StubResult
		],
		['a throwing authentication context', new Error('unexpected: token=secret-token-value')]
	])('fails closed for %s', async (_label, result) => {
		const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
		const { handle } = await importHandleWith(result);
		const resolve = vi.fn(async () => new Response('handler reached'));

		const response = await handle({
			event: hookEvent('/api/watchlists', { routeId: '/api/watchlists' }),
			resolve
		});

		expect(resolve).not.toHaveBeenCalled();
		expect(response.status).toBe(401);
		expect(String(consoleError.mock.calls)).not.toContain('secret-token-value');
		consoleError.mockRestore();
	});

	it.each(['/', '/api-example', '/apiary', '/x/api/watchlists', '/API/watchlists'])(
		'does not treat %s as an API request: the page pipeline decides',
		async (path) => {
			const { handle } = await importHandleWith({ status: 'unauthenticated' });
			const resolve = vi.fn(async () => htmlResponse('<html></html>'));

			const response = await handle({ event: hookEvent(path), resolve });

			expect(resolve).toHaveBeenCalledTimes(1);
			expect(response.status).toBe(200);
			// The document policy (TASK-076), not the API policy: no API CSP is added.
			expectDocumentHeaders(response);
			expect(response.headers.get('content-security-policy')).toBeNull();
		}
	);

	it('lets an authenticated API request through, verifying the token exactly once', async () => {
		const { handle, getAuthenticatedUser, factory } = await importHandleWith(AUTHENTICATED);
		const event = hookEvent('/api/watchlists', { routeId: '/api/watchlists' });
		const resolve = vi.fn(async (resolvedEvent: typeof event) =>
			Response.json({ seenUser: resolvedEvent.locals.user?.id })
		);

		const response = await handle({ event, resolve });

		expect(resolve).toHaveBeenCalledTimes(1);
		expect(factory).toHaveBeenCalledTimes(1);
		expect(getAuthenticatedUser).toHaveBeenCalledTimes(1);
		expect(await response.json()).toEqual({ seenUser: 'user-1' });
		expectApiHeaders(response);
	});

	it('still authenticates page requests once, without denying them', async () => {
		const { handle, getAuthenticatedUser } = await importHandleWith({ status: 'unauthenticated' });
		const resolve = vi.fn(async () => new Response('<html></html>'));

		await handle({ event: hookEvent('/'), resolve });

		expect(getAuthenticatedUser).toHaveBeenCalledTimes(1);
		expect(resolve).toHaveBeenCalledTimes(1);
	});
});

describe('handle: API response policy (TASK-072, SDI-04)', () => {
	it.each([
		[200, 'success'],
		[201, 'created'],
		[400, 'validation error'],
		[404, 'not found (framework or application)'],
		[405, 'method not allowed (framework)'],
		[409, 'conflict'],
		[413, 'payload too large'],
		[500, 'persistence or internal error'],
		[503, 'provider unavailable']
	])('sets no-store on an authenticated %i (%s) response', async (status) => {
		const { handle } = await importHandleWith(AUTHENTICATED);
		const resolve = vi.fn(async () => Response.json({ status }, { status }));

		const response = await handle({
			event: hookEvent('/api/watchlists', { routeId: '/api/watchlists' }),
			resolve
		});

		expect(response.status).toBe(status);
		expect(await response.json()).toEqual({ status });
		expectApiHeaders(response);
	});

	it('replaces a weaker Cache-Control a handler might set, keeping unrelated headers', async () => {
		const { handle } = await importHandleWith(AUTHENTICATED);
		const resolve = vi.fn(
			async () =>
				new Response('{}', {
					headers: {
						'cache-control': 'public, max-age=3600',
						'content-type': 'application/json',
						etag: '"v1"'
					}
				})
		);

		const response = await handle({
			event: hookEvent('/api/watchlists', { routeId: '/api/watchlists' }),
			resolve
		});

		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(response.headers.get('content-type')).toBe('application/json');
		expect(response.headers.get('etag')).toBe('"v1"');
	});

	it('copies a response with immutable headers, preserving status and body', async () => {
		const { handle } = await importHandleWith(AUTHENTICATED);
		const immutable = Response.redirect('https://watchlist.example.test/elsewhere', 302);
		expect(() => immutable.headers.set('x-test', '1')).toThrow();
		const resolve = vi.fn(async () => immutable);

		const response = await handle({
			event: hookEvent('/api/watchlists', { routeId: '/api/watchlists' }),
			resolve
		});

		expect(response.status).toBe(302);
		expect(response.headers.get('location')).toBe('https://watchlist.example.test/elsewhere');
		expectApiHeaders(response);
	});

	it('keeps a document CSP set by SvelteKit and adds the baseline headers and the document cache policy', async () => {
		const { handle } = await importHandleWith(AUTHENTICATED);
		const resolve = vi.fn(async () =>
			htmlResponse('<html></html>', { headers: { 'content-security-policy': DOCUMENT_CSP } })
		);

		const response = await handle({ event: hookEvent('/', { routeId: '/' }), resolve });

		expect(response.headers.get('content-security-policy')).toBe(DOCUMENT_CSP);
		expectDocumentHeaders(response);
	});
});

/**
 * TASK-076: every HTML document the SvelteKit server produces, page or error page, GET or HEAD,
 * is `no-store`. The category comes from the response's media type, so non-HTML responses and
 * redirects keep whatever caching they had, and `/api` keeps its own policy.
 */
describe('handle: document cache policy (TASK-076)', () => {
	it.each(['text/html', 'text/html; charset=utf-8', 'Text/HTML;Charset=UTF-8'])(
		'sets no-store on a %s document without touching its status, body, CSP or other headers',
		async (contentType) => {
			const { handle } = await importHandleWith(AUTHENTICATED);
			const body = '<!doctype html><div class="app-root">loading</div>';
			const document = new Response(body, {
				status: 200,
				headers: {
					'content-type': contentType,
					'content-security-policy': DOCUMENT_CSP,
					link: '</_app/immutable/entry/start.js>; rel="modulepreload"'
				}
			});
			const resolve = vi.fn(async () => document);

			const response = await handle({ event: hookEvent('/', { routeId: '/' }), resolve });

			// Headers are set in place: the body stream is neither read nor reconstructed.
			expect(response).toBe(document);
			expect(response.status).toBe(200);
			expectDocumentHeaders(response);
			expect(response.headers.get('content-type')).toBe(contentType);
			expect(response.headers.get('content-security-policy')).toBe(DOCUMENT_CSP);
			expect(response.headers.get('link')).toBe(
				'</_app/immutable/entry/start.js>; rel="modulepreload"'
			);
			expect(await response.text()).toBe(body);
		}
	);

	it('replaces a conflicting Cache-Control on a document, keeping unrelated headers', async () => {
		const { handle } = await importHandleWith(AUTHENTICATED);
		const resolve = vi.fn(async () =>
			htmlResponse('<html></html>', {
				headers: { 'cache-control': 'public, max-age=3600', etag: '"v1"', vary: 'Accept' }
			})
		);

		const response = await handle({ event: hookEvent('/', { routeId: '/' }), resolve });

		expectDocumentHeaders(response);
		expect(response.headers.get('etag')).toBe('"v1"');
		expect(response.headers.get('vary')).toBe('Accept');
	});

	it.each([
		[404, 'text/html', 'rendered error page (unknown path)'],
		[400, 'text/html', 'rendered error page (malformed URI)'],
		[500, 'text/html; charset=utf-8', 'static error page (SvelteKit error template)']
	])('sets no-store on an HTML %i error document (%s, %s)', async (status, contentType) => {
		const { handle } = await importHandleWith(AUTHENTICATED);
		const resolve = vi.fn(async () =>
			htmlResponse(`<h1>${status}</h1>`, {
				status,
				headers: { 'content-type': contentType, 'content-security-policy': DOCUMENT_CSP }
			})
		);

		const response = await handle({ event: hookEvent('/does-not-exist'), resolve });

		expect(response.status).toBe(status);
		expect(await response.text()).toBe(`<h1>${status}</h1>`);
		expectDocumentHeaders(response);
		expect(response.headers.get('content-security-policy')).toBe(DOCUMENT_CSP);
	});

	it('sets no-store on a HEAD response for a document', async () => {
		const { handle } = await importHandleWith(AUTHENTICATED);
		const resolve = vi.fn(async () =>
			htmlResponse(null, { headers: { 'content-security-policy': DOCUMENT_CSP } })
		);

		const response = await handle({
			event: hookEvent('/', { method: 'HEAD', routeId: '/' }),
			resolve
		});

		expect(response.status).toBe(200);
		expect(response.body).toBeNull();
		expectDocumentHeaders(response);
		expect(response.headers.get('content-security-policy')).toBe(DOCUMENT_CSP);
	});

	it.each([
		['authenticated', AUTHENTICATED],
		['unauthenticated', { status: 'unauthenticated' } as StubResult],
		['invalid identity', { status: 'invalid-identity' } as StubResult]
	])(
		'applies the document policy independently of the authentication result (%s)',
		async (_label, result) => {
			const { handle } = await importHandleWith(result);
			const resolve = vi.fn(async () => htmlResponse('<html></html>'));

			const response = await handle({ event: hookEvent('/', { routeId: '/' }), resolve });

			expectDocumentHeaders(response);
		}
	);

	it('copies a document whose headers are immutable, preserving status and body', async () => {
		const { handle } = await importHandleWith(AUTHENTICATED);
		// A `fetch` response has immutable headers; a `data:` URL needs no network.
		const immutable = await fetch('data:text/html;charset=utf-8,%3Cp%3Eshell%3C%2Fp%3E');
		expect(() => immutable.headers.set('x-test', '1')).toThrow();
		const resolve = vi.fn(async () => immutable);

		const response = await handle({ event: hookEvent('/', { routeId: '/' }), resolve });

		expect(response.status).toBe(200);
		expect(await response.text()).toBe('<p>shell</p>');
		expectDocumentHeaders(response);
	});

	it.each([
		['text/javascript; charset=utf-8', 'public, immutable, max-age=31536000'],
		['text/css; charset=utf-8', 'public, immutable, max-age=31536000'],
		['application/json', 'no-cache'],
		['text/plain; charset=utf-8', 'public, max-age=0, must-revalidate'],
		['image/svg+xml', 'public, max-age=60'],
		['font/woff2', null],
		['text/plain; profile="text/html"', null]
	])(
		'keeps the Cache-Control of a non-HTML %s response outside /api (%s)',
		async (contentType, cacheControl) => {
			const { handle } = await importHandleWith(AUTHENTICATED);
			const headers = new Headers({ 'content-type': contentType });
			if (cacheControl !== null) headers.set('cache-control', cacheControl);
			const resolve = vi.fn(async () => new Response('x', { headers }));

			const response = await handle({ event: hookEvent('/resource'), resolve });

			expect(response.headers.get('cache-control')).toBe(cacheControl);
			expect(response.headers.get('content-security-policy')).toBeNull();
			expectBaselineHeaders(response);
		}
	);

	it('keeps a response without a Content-Type unchanged apart from the baseline headers', async () => {
		const { handle } = await importHandleWith(AUTHENTICATED);
		const resolve = vi.fn(async () => new Response(null, { status: 204 }));

		const response = await handle({ event: hookEvent('/'), resolve });

		expect(response.status).toBe(204);
		expect(response.headers.get('cache-control')).toBeNull();
		expectBaselineHeaders(response);
	});

	it.each([
		[
			'SvelteKit redirect',
			() => new Response(undefined, { status: 303, headers: { location: '/elsewhere' } }),
			303,
			'/elsewhere'
		],
		[
			'redirect with immutable headers',
			() => Response.redirect('https://watchlist.example.test/elsewhere', 302),
			302,
			'https://watchlist.example.test/elsewhere'
		]
	])('leaves a page %s without a cache policy', async (_label, redirect, status, location) => {
		const { handle } = await importHandleWith(AUTHENTICATED);
		const resolve = vi.fn(async () => redirect());

		const response = await handle({ event: hookEvent('/somewhere'), resolve });

		expect(response.status).toBe(status);
		expect(response.headers.get('location')).toBe(location);
		expect(response.headers.get('cache-control')).toBeNull();
		expect(response.headers.get('content-security-policy')).toBeNull();
		expectBaselineHeaders(response);
	});

	it('keeps the API policy, not the document policy, for an HTML error page under /api', async () => {
		const { handle } = await importHandleWith(AUTHENTICATED);
		const resolve = vi.fn(async () =>
			htmlResponse('<h1>404</h1>', {
				status: 404,
				headers: { 'content-security-policy': DOCUMENT_CSP }
			})
		);

		const response = await handle({ event: hookEvent('/api/route-that-does-not-exist'), resolve });

		expect(response.status).toBe(404);
		expect(await response.text()).toBe('<h1>404</h1>');
		expectApiHeaders(response);
	});
});
