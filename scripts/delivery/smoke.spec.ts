import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
	documentPolicyDeviations,
	hasCloudflare1042Marker,
	immutableAssetPath,
	isImmutableCachePolicy,
	runSmokeTests,
	smokeTargets,
	versionElementText
} from './smoke.mjs';

const APP_VERSION = '11111111-1111-4111-8111-111111111111';
const STORE_VERSION = '22222222-2222-4222-8222-222222222222';
const targets = smokeTargets({
	accountSubdomain: 'example',
	appVersionId: APP_VERSION,
	storeVersionId: STORE_VERSION
});
const TOKEN = { id: 'client-id.access', secret: 'client-secret-value' };
const NONCE = '0VHu78cUEofgK1XiR1F+Jg==';

// Captured from the built application under `npm run preview` (SvelteKit SSR output and headers).
const CSP = `default-src 'self'; connect-src 'self'; font-src 'self'; img-src 'self' data:; object-src 'none'; script-src 'self' 'nonce-${NONCE}'; style-src 'self'; style-src-attr 'unsafe-hashes' 'sha256-S8qMpvofolR8Mpjy4kQvEm7m1q8clzU4dfDH0AmvZjo='; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`;
/** An explicit document fixture; variants are built from parts, never by filtering HTML. */
const ASSET_LINKS = `<link href="/_app/immutable/assets/0.abc.css" rel="stylesheet">
<link rel="modulepreload" href="/_app/immutable/entry/start.abc.js">`;
const page = (
	scripts = `<script nonce="${NONCE}">{ __sveltekit_x = {}; }</script>`,
	assets = ASSET_LINKS
) =>
	`<!doctype html><html lang="en"><head><title>Watchlist</title>
${assets}</head>
<body><div><main></main><footer class="app-footer"><p class="app-version svelte-1uha8ag"><span class="sr-only">Application version</span> <span>v4.1.0</span></p></footer></div> <!--[-1--><!--]-->
${scripts}</body></html>`;
const HTML = page();
const DOCUMENT_HEADERS = {
	'content-type': 'text/html',
	'cache-control': 'no-store',
	'content-security-policy': CSP,
	'x-content-type-options': 'nosniff',
	'x-frame-options': 'DENY',
	'referrer-policy': 'strict-origin-when-cross-origin'
};
const API_HEADERS = {
	'content-type': 'application/json',
	'cache-control': 'no-store',
	'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
	'x-content-type-options': 'nosniff',
	'x-frame-options': 'DENY',
	'referrer-policy': 'strict-origin-when-cross-origin'
};

type Handler = (url: URL) => Response;

function production(overrides: Partial<Record<string, Handler>> = {}) {
	const requests: Array<{
		url: string;
		authenticated: boolean;
		method: string;
		redirect?: string;
	}> = [];
	const reads: string[] = [];
	const handlers: Record<string, Handler> = {
		unauthenticated: () =>
			new Response(null, {
				status: 302,
				headers: { location: 'https://team.cloudflareaccess.com/cdn-cgi/access/login/x' }
			}),
		private: () => new Response('error code: 1042', { status: 404 }),
		document: () => new Response(HTML, { status: 200, headers: DOCUMENT_HEADERS }),
		api: () =>
			new Response(JSON.stringify({ error: { code: 'UNAUTHENTICATED', message: 'x' } }), {
				status: 401,
				headers: API_HEADERS
			}),
		asset: () =>
			new Response('x', {
				status: 200,
				headers: { 'cache-control': 'public, immutable, max-age=31536000' }
			}),
		...overrides
	};
	const fetch = async (input: string, init: RequestInit) => {
		const url = new URL(input);
		const headers = (init.headers ?? {}) as Record<string, string>;
		const authenticated = 'cf-access-client-secret' in headers;
		requests.push({
			url: input,
			authenticated,
			method: init.method ?? 'GET',
			redirect: init.redirect
		});
		let response: Response;
		if (!url.hostname.startsWith('watchlist.')) response = handlers.private(url);
		else if (!authenticated) response = handlers.unauthenticated(url);
		else if (url.pathname.startsWith('/api/')) response = handlers.api(url);
		else if (url.pathname.startsWith('/_app/immutable/')) response = handlers.asset(url);
		else response = handlers.document(url);
		// Records whether a response body was read (text or JSON).
		const track = (name: 'text' | 'json') => {
			const original = response[name].bind(response);
			Object.defineProperty(response, name, {
				value: () => {
					reads.push(url.pathname);
					return original();
				}
			});
		};
		track('text');
		track('json');
		return response;
	};
	return { fetch: fetch as unknown as typeof globalThis.fetch, requests, reads };
}

async function smoke(
	overrides: Partial<Record<string, Handler>> = {},
	serviceToken: typeof TOKEN | null = TOKEN,
	{ privateEndpointsDisabled = true, version = '4.1.0' } = {}
) {
	const mock = production(overrides);
	const result = await runSmokeTests({
		fetch: mock.fetch,
		targets,
		version,
		serviceToken: serviceToken ?? undefined,
		privateEndpointsDisabled,
		sleep: async () => {},
		propagationAttempts: 3
	});
	return { ...result, requests: mock.requests, reads: mock.reads };
}

function failed(result: { checks: Array<{ id: string; status: string }> }) {
	return result.checks.filter((item) => item.status === 'fail').map((item) => item.id);
}

// The real SSR document of the 4.0.0 application source, captured byte for byte from the built
// Worker under `npm run preview` (TASK-065, section 19.2). SvelteKit references its hashed assets
// relatively (`./_app/immutable/...`). Its CSP header equals CSP above, with this document's nonce.
const BUILT_DOCUMENT = readFileSync(
	new URL('./fixtures/document-4.0.0.html', import.meta.url),
	'utf8'
);
const BUILT_NONCE = /<script nonce="([^"]+)">/.exec(BUILT_DOCUMENT)?.[1] ?? '';
const BUILT_HEADERS = {
	...DOCUMENT_HEADERS,
	'content-security-policy': CSP.replace(NONCE, BUILT_NONCE)
};

const document =
	(html = HTML, headers: Record<string, string> = DOCUMENT_HEADERS) =>
	() =>
		new Response(html, { status: 200, headers });

describe('smoke tests', () => {
	it('pass against the expected production behaviour, with the data path reported unavailable', async () => {
		const result = await smoke();
		expect(failed(result)).toEqual([]);
		expect(result.ok).toBe(true);
		expect(result.authenticatedCoverage).toBe('document level (data path unavailable)');
		expect(
			result.checks.filter((item) => item.status === 'unavailable').map((item) => item.id)
		).toEqual(['authenticated-data', 'research-reachability']);
	});

	it('are bounded, read-only GET requests with manual redirects that never call a provider', async () => {
		const result = await smoke();
		expect(result.requests.every((request) => request.method === 'GET')).toBe(true);
		expect(result.requests.every((request) => request.redirect === 'manual')).toBe(true);
		expect(result.requests).toHaveLength(8);
		expect(result.requests.map((request) => new URL(request.url).pathname)).not.toContain(
			'/api/research'
		);
	});

	it('send the service token only to the application origin', async () => {
		const result = await smoke();
		for (const request of result.requests.filter((item) => item.authenticated)) {
			expect(new URL(request.url).origin).toBe(targets.app);
		}
	});

	it('fail when the application answers without Access (Access bypass)', async () => {
		const result = await smoke({
			unauthenticated: (url) =>
				url.pathname === '/' ? document()() : new Response('{}', { status: 401 })
		});
		expect(failed(result)).toEqual(['access-document', 'access-api']);
	});

	it('fail when the Access redirect points elsewhere', async () => {
		const result = await smoke({
			unauthenticated: () =>
				new Response(null, { status: 302, headers: { location: 'https://evil.example/login' } })
		});
		expect(failed(result)).toEqual(['access-document', 'access-api']);
	});

	it('fail when the storage Worker or a preview URL answers', async () => {
		const result = await smoke({ private: () => new Response('hello', { status: 200 }) });
		expect(failed(result)).toEqual(['store-private', 'store-preview', 'app-preview']);
	});

	it('accept HTTP 404 from a private endpoint only with the preflight confirming it is disabled', async () => {
		const passing = await smoke({
			private: () =>
				new Response('<!doctype html>', { status: 404, headers: { 'content-type': 'text/html' } })
		});
		expect(failed(passing)).toEqual([]);
		expect(passing.checks.find((item) => item.id === 'store-private')?.detail).toBe(
			'HTTP 404 (text/html), disabled per preflight'
		);
		// HTTP 404 alone never establishes private exposure: the storage Worker itself answers 404.
		const unconfirmed = await smoke(
			{ private: () => new Response('error code: 1042', { status: 404 }) },
			TOKEN,
			{ privateEndpointsDisabled: false }
		);
		expect(failed(unconfirmed)).toEqual(['store-private', 'store-preview', 'app-preview']);
		expect(unconfirmed.ok).toBe(false);
		expect(unconfirmed.checks.find((item) => item.id === 'store-private')?.detail).toBe(
			'HTTP 404 (text/plain), not confirmed disabled by the preflight, Cloudflare 1042'
		);
	});

	it('fail a private endpoint that answers anything but HTTP 404, even with the 1042 marker', async () => {
		for (const status of [200, 302, 401, 403, 500]) {
			const result = await smoke({
				private: () =>
					new Response('error code: 1042', {
						status,
						headers: { 'content-type': 'text/plain; charset=utf-8' }
					})
			});
			expect(failed(result)).toEqual(['store-private', 'store-preview', 'app-preview']);
			const detail = result.checks.find((item) => item.id === 'store-private')?.detail;
			expect(detail).toBe(`HTTP ${status} (text/plain), disabled per preflight, Cloudflare 1042`);
			expect(detail).not.toContain('workers.dev');
		}
	});

	it('pass against the real 4.0.0 document, checking the relatively referenced asset on the application origin', async () => {
		const result = await smoke({ document: document(BUILT_DOCUMENT, BUILT_HEADERS) }, TOKEN, {
			version: '4.0.0'
		});
		expect(failed(result)).toEqual([]);
		expect(result.ok).toBe(true);
		const asset = result.requests.find((item) => item.url.includes('/_app/immutable/'));
		expect(asset).toEqual({
			url: `${targets.app}/_app/immutable/entry/start.BgeZFvxj.js`,
			authenticated: true,
			method: 'GET',
			redirect: 'manual'
		});
		expect(result.requests).toHaveLength(8);
	});

	it('stop without reading the body when the machine identity is accepted as a user', async () => {
		const result = await smoke({
			api: () => new Response(JSON.stringify({ watchlists: ['private'] }), { status: 200 })
		});
		expect(result.ok).toBe(false);
		expect(result.stopped).toBe(true);
		expect(failed(result)).toEqual(['api-machine']);
		expect(result.reads).not.toContain('/api/watchlists');
		expect(result.checks.find((item) => item.id === 'api-machine')?.detail).toContain(
			'security incident'
		);
	});

	it('check the API status before its body and its security headers', async () => {
		const forbidden = await smoke({ api: () => new Response('{"secret":1}', { status: 403 }) });
		expect(failed(forbidden)).toEqual(['api-machine']);
		expect(forbidden.stopped).toBe(false);
		expect(forbidden.reads).not.toContain('/api/watchlists');
		const cacheable = await smoke({
			api: () =>
				new Response(JSON.stringify({ error: { code: 'UNAUTHENTICATED' } }), {
					status: 401,
					headers: { ...API_HEADERS, 'cache-control': 'max-age=60' }
				})
		});
		expect(failed(cacheable)).toEqual(['api-machine']);
	});

	it('require the exact version in the version element, after the bounded propagation wait', async () => {
		const stale = await smoke({ document: document(HTML.replace('v4.1.0', 'v4.0.0')) });
		expect(failed(stale)).toEqual(['document']);
		expect(stale.checks.find((item) => item.id === 'document')?.detail).toBe(
			'deviates: version element v4.1.0'
		);
		expect(
			stale.requests.filter((r) => new URL(r.url).pathname === '/' && r.authenticated)
		).toHaveLength(3);
		// The version elsewhere in the page is not enough.
		const elsewhere =
			HTML.replace('<span>v4.1.0</span>', '<span>v4.1.01</span>') + '<!-- v4.1.0 -->';
		expect(failed(await smoke({ document: document(elsewhere) }))).toEqual(['document']);
	});

	it('fail on a deviating document header or a report-only CSP', async () => {
		for (const headers of [
			{ ...DOCUMENT_HEADERS, 'cache-control': 'private' },
			{ ...DOCUMENT_HEADERS, 'x-frame-options': 'SAMEORIGIN' },
			{ ...DOCUMENT_HEADERS, 'content-security-policy-report-only': "default-src 'self'" }
		]) {
			expect(failed(await smoke({ document: document(HTML, headers) }))).toEqual(['document']);
		}
	});

	it('fail when the immutable asset policy is wrong', async () => {
		const result = await smoke({
			asset: () => new Response('x', { status: 200, headers: { 'cache-control': 'no-cache' } })
		});
		expect(failed(result)).toEqual(['immutable-asset']);
		expect(isImmutableCachePolicy('public, immutable, max-age=31536000')).toBe(true);
		expect(isImmutableCachePolicy('public, max-age=31536000')).toBe(false);
	});

	it('without a service token the mandatory authenticated checks are unavailable and the run is not verified', async () => {
		const result = await smoke({}, null);
		expect(result.ok).toBe(false);
		expect(result.authenticatedCoverage).toBe('none');
		expect(result.requests.every((request) => !request.authenticated)).toBe(true);
	});

	it('report timeouts and network errors without a hostname, token or body', async () => {
		const result = await runSmokeTests({
			fetch: (async () => {
				const error = new Error(
					'aborted https://watchlist.example.workers.dev client-secret-value'
				);
				error.name = 'TimeoutError';
				throw error;
			}) as unknown as typeof globalThis.fetch,
			targets,
			version: '4.1.0',
			serviceToken: TOKEN,
			sleep: async () => {},
			propagationAttempts: 1
		});
		const serialized = JSON.stringify(result);
		expect(result.ok).toBe(false);
		expect(serialized).not.toContain('example');
		expect(serialized).not.toContain(TOKEN.secret);
		expect(result.checks.find((item) => item.id === 'access-document')?.detail).toBe('timed out');
	});
});

describe('document policy', () => {
	it('reads the version element text only', () => {
		expect(versionElementText(HTML)).toBe('v4.1.0');
		expect(versionElementText('<p>v4.1.0</p>')).toBeUndefined();
		// Exactly one element, in its exact markup: a second element or altered markup fails closed.
		expect(versionElementText(HTML + HTML)).toBeUndefined();
		expect(
			versionElementText(HTML.replace('<span>v4.1.0</span>', '<span><b>v4.1.0</b></span>'))
		).toBeUndefined();
	});

	it('accepts the committed CSP with one script-src nonce that every script carries', () => {
		expect(documentPolicyDeviations(CSP, HTML)).toEqual([]);
	});

	it.each([
		['a missing directive', CSP.replace("; object-src 'none'", ''), HTML],
		['an extra source', CSP.replace("connect-src 'self'", "connect-src 'self' https:"), HTML],
		['unsafe-inline', CSP.replace("style-src 'self'", "style-src 'self' 'unsafe-inline'"), HTML],
		['an extra directive', `${CSP}; report-uri /x`, HTML],
		['no nonce', CSP.replace(` 'nonce-${NONCE}'`, ''), HTML],
		['two nonces', CSP.replace(`'nonce-${NONCE}'`, `'nonce-${NONCE}' 'nonce-other'`), HTML],
		['a script with another nonce', CSP, HTML.replace(`nonce="${NONCE}"`, 'nonce="other"')],
		[
			'a script without a nonce',
			CSP,
			HTML.replace('</body>', '<script src="/x.js"></script></body>')
		],
		['no script at all', CSP, page('')]
	])('rejects %s', (_name, csp, html) => {
		expect(documentPolicyDeviations(csp, html)).not.toEqual([]);
	});
});

describe('immutable asset discovery', () => {
	it('finds the first hashed asset of the real 4.0.0 document (relative reference)', () => {
		expect(immutableAssetPath(BUILT_DOCUMENT)).toBe('/_app/immutable/entry/start.BgeZFvxj.js');
	});

	it('accepts root-relative references', () => {
		expect(immutableAssetPath(HTML)).toBe('/_app/immutable/assets/0.abc.css');
	});

	it('never yields a path outside /_app/immutable/ on the application origin', () => {
		for (const reference of [
			'https://evil.example/_app/immutable/x.js',
			'//evil.example/_app/immutable/x.js',
			'./_app/immutable/../../api/watchlists.js',
			'./_app/immutable/%2e%2e/%2e%2e/api/watchlists.js',
			'../_app/immutable/x.js'
		]) {
			expect(immutableAssetPath(`<link rel="modulepreload" href="${reference}">`)).toBeUndefined();
		}
	});

	it('fails closed without a request when the document references no hashed asset', async () => {
		const none = await smoke({
			document: document(page(undefined, '<link rel="icon" href="./favicon.svg">'))
		});
		expect(failed(none)).toEqual(['immutable-asset']);
		expect(none.checks.find((item) => item.id === 'immutable-asset')?.detail).toBe(
			'no immutable asset referenced'
		);
		expect(none.requests.some((item) => item.url.includes('/_app/'))).toBe(false);
	});
});

describe('Cloudflare 1042 marker (diagnostic only)', () => {
	it('recognizes the plain-text and the HTML error page form, and nothing else', () => {
		expect(hasCloudflare1042Marker('error code: 1042')).toBe(true);
		expect(
			hasCloudflare1042Marker('<h1><span>Error</span><span class="cf-error-code">1042</span></h1>')
		).toBe(true);
		for (const body of ['', 'error code: 10420', '<h1>Not found</h1>']) {
			expect(hasCloudflare1042Marker(body)).toBe(false);
		}
	});
});
