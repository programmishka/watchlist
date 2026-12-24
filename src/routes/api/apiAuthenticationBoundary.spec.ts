import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { Handle } from '@sveltejs/kit/hooks';
import { withEnv } from 'cloudflare:workers';

/**
 * TASK-072 (SDI-06): the default-deny API boundary exercised with the real `handle` hook and the
 * real `+server.ts` modules, discovered from the file system rather than from a hand-written list.
 * Authentication is a counting stub of the production factory; every other part (hook, guards,
 * handlers, services, KV repositories) is real. Bindings are in-memory spies.
 */
const auth = vi.hoisted(() => ({
	userId: undefined as string | undefined,
	verifications: 0
}));

vi.mock('$app/env', () => ({ dev: false }));
vi.mock('#lib/server/auth/CloudflareAccessJwtAuthenticationContext.js', () => ({
	createCloudflareAccessJwtAuthenticationContext: () => ({
		async getAuthenticatedUser() {
			auth.verifications += 1;
			return auth.userId === undefined
				? { status: 'unauthenticated' }
				: { status: 'authenticated', user: { id: auth.userId } };
		}
	})
}));

const { handle } = await import('../../hooks.server');

type RouteModule = Record<string, unknown>;
const routeModules = import.meta.glob<RouteModule>('./**/+server.ts', { eager: true });
const HTTP_METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] as const;

/** `./watchlists/[watchlistId]/+server.ts` → `/api/watchlists/[watchlistId]` */
function routeIdOf(file: string): string {
	return `/api/${file.slice(2).replace(/\/?\+server\.ts$/, '')}`.replace(/\/$/, '');
}

const handlers = Object.entries(routeModules).flatMap(([file, module]) =>
	HTTP_METHODS.filter((method) => typeof module[method] === 'function').map((method) => ({
		routeId: routeIdOf(file),
		method,
		handler: module[method] as (event: unknown) => Promise<Response>
	}))
);

class SpyKv {
	readonly store = new Map<string, string>();
	readonly get = vi.fn(async (key: string) => this.store.get(key) ?? null);
	readonly put = vi.fn(async (key: string, value: string) => {
		this.store.set(key, value);
	});
}

let kv: SpyKv;
let researchStoreAccess: Mock<(property: string | symbol) => void>;
let fetchSpy: Mock<() => Promise<never>>;
let bindings: Record<string, unknown>;

beforeEach(() => {
	auth.userId = undefined;
	auth.verifications = 0;
	kv = new SpyKv();
	researchStoreAccess = vi.fn();
	// Any access to the Durable Object namespace is recorded.
	const researchStore = new Proxy(
		{},
		{
			get: (_target, property) => {
				researchStoreAccess(property);
				return undefined;
			}
		}
	);
	bindings = {
		WATCHLIST_KV: kv,
		RESEARCH_STORE: researchStore,
		RESEARCH_STORE_JURISDICTION: 'eu'
	};
	// Market data and FX providers reach the network only through fetch.
	fetchSpy = vi.fn(async () => {
		throw new Error('network access is not allowed in this test');
	});
	vi.stubGlobal('fetch', fetchSpy);
});

afterEach(() => {
	vi.unstubAllGlobals();
});

function concretePath(routeId: string): string {
	return routeId
		.replace(/\[watchlistId\]/g, 'wl-1')
		.replace(/\[symbol\]/g, 'AAPL')
		.replace(/\[reviewId\]/g, 'review-1');
}

function paramsOf(routeId: string): Record<string, string> {
	const params: Record<string, string> = {};
	if (routeId.includes('[watchlistId]')) params.watchlistId = 'wl-1';
	if (routeId.includes('[symbol]')) params.symbol = 'AAPL';
	if (routeId.includes('[reviewId]')) params.reviewId = 'review-1';
	return params;
}

/** Runs one request through the real hook; `resolve` dispatches to `handler` with the bindings. */
async function send(
	routeId: string,
	method: string,
	handler: (event: unknown) => Promise<Response>,
	options: { path?: string; body?: unknown; headers?: Record<string, string> } = {}
) {
	const url = new URL(`https://watchlist.example.test${options.path ?? concretePath(routeId)}`);
	const request = new Request(url, {
		method,
		headers: options.headers,
		body: options.body === undefined ? undefined : JSON.stringify(options.body)
	});
	const event = {
		request,
		url,
		route: { id: routeId },
		params: paramsOf(routeId),
		locals: {} as App.Locals
	};
	const dispatched = vi.fn((resolvedEvent: unknown) =>
		withEnv(bindings, () => handler(resolvedEvent))
	);
	const response = await handle({
		event: event as unknown as Parameters<Handle>[0]['event'],
		resolve: dispatched as unknown as Parameters<Handle>[0]['resolve']
	});
	return { response, dispatched };
}

function handlerFor(routeId: string, method: string) {
	const found = handlers.find((entry) => entry.routeId === routeId && entry.method === method);
	if (!found) throw new Error(`no handler ${method} ${routeId}`);
	return found.handler;
}

describe('API route inventory (TASK-072)', () => {
	it('finds exactly the known fifteen handlers, all under /api', () => {
		const inventory = handlers.map(({ method, routeId }) => `${method} ${routeId}`).sort();

		expect(inventory).toEqual(
			[
				'GET /api/research/[symbol]',
				'GET /api/research/[symbol]/reviews',
				'POST /api/research/[symbol]/reviews',
				'PUT /api/research/[symbol]/reviews/[reviewId]',
				'DELETE /api/target-prices/[symbol]',
				'PUT /api/target-prices/[symbol]',
				'GET /api/watchlists',
				'POST /api/watchlists',
				'DELETE /api/watchlists/[watchlistId]',
				'GET /api/watchlists/[watchlistId]',
				'POST /api/watchlists/[watchlistId]/investment-allocation',
				'GET /api/watchlists/[watchlistId]/research-summaries',
				'POST /api/watchlists/[watchlistId]/stocks',
				'DELETE /api/watchlists/[watchlistId]/stocks/[symbol]',
				'PUT /api/watchlists/active'
			].sort()
		);
	});
});

describe('Unauthenticated requests never reach a handler, storage or a provider (TASK-072)', () => {
	it.each(handlers.map((entry) => [`${entry.method} ${entry.routeId}`, entry] as const))(
		'%s → 401 with no-store, before dispatch',
		async (_label, { routeId, method, handler }) => {
			const withBody = method === 'POST' || method === 'PUT';
			const { response, dispatched } = await send(routeId, method, handler, {
				body: withBody ? { name: 'x', symbol: 'AAPL', watchlistId: 'wl-1' } : undefined
			});

			expect(response.status).toBe(401);
			expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
				'UNAUTHENTICATED'
			);
			expect(response.headers.get('cache-control')).toBe('no-store');
			expect(dispatched).not.toHaveBeenCalled();
			expect(kv.get).not.toHaveBeenCalled();
			expect(kv.put).not.toHaveBeenCalled();
			expect(researchStoreAccess).not.toHaveBeenCalled();
			expect(fetchSpy).not.toHaveBeenCalled();
			expect(auth.verifications).toBe(1);
		}
	);

	it('protects a newly added handler that forgets its own authentication call', async () => {
		// A stand-in for a future `src/routes/api/**/+server.ts` that reads storage without calling
		// `requireUserId`. Nothing about it is registered anywhere: the path alone protects it.
		const futureHandler = vi.fn(async () => {
			await kv.get('user:anyone:watchlists');
			return Response.json({ leaked: true });
		});

		const denied = await send('/api/future-export', 'GET', futureHandler);
		expect(denied.response.status).toBe(401);
		expect(futureHandler).not.toHaveBeenCalled();
		expect(kv.get).not.toHaveBeenCalled();

		auth.userId = 'user-a';
		const allowed = await send('/api/future-export', 'GET', futureHandler);
		expect(allowed.response.status).toBe(200);
		expect(allowed.response.headers.get('cache-control')).toBe('no-store');
		expect(futureHandler).toHaveBeenCalledTimes(1);
	});
});

describe('Authenticated requests keep their contracts and user isolation (TASK-072)', () => {
	it('isolates users and ignores client-supplied identity, verifying once per request', async () => {
		auth.userId = 'user-a';
		const created = await send('/api/watchlists', 'POST', handlerFor('/api/watchlists', 'POST'), {
			body: { name: 'Main' }
		});
		expect(created.response.status).toBe(200);
		expect(created.response.headers.get('cache-control')).toBe('no-store');

		auth.userId = 'user-b';
		const other = await send('/api/watchlists', 'GET', handlerFor('/api/watchlists', 'GET'), {
			path: '/api/watchlists?userId=user-a',
			headers: { 'X-User-Id': 'user-a', 'Cf-Access-Authenticated-User-Email': 'a@example.test' }
		});
		expect(await other.response.json()).toEqual({ watchlists: [] });

		auth.userId = 'user-a';
		const own = await send('/api/watchlists', 'GET', handlerFor('/api/watchlists', 'GET'));
		const ownBody = (await own.response.json()) as { watchlists: { name: string }[] };
		expect(ownBody.watchlists.map((watchlist) => watchlist.name)).toEqual(['Main']);
		expect(own.response.headers.get('cache-control')).toBe('no-store');

		expect(auth.verifications).toBe(3);
		expect([...kv.store.keys()]).toEqual(['user:user-a:watchlists']);
	});

	it.each([
		[
			'404 WATCHLIST_NOT_FOUND',
			'/api/watchlists/[watchlistId]',
			'DELETE',
			undefined,
			404,
			'WATCHLIST_NOT_FOUND'
		],
		[
			'400 INVALID_WATCHLIST_NAME',
			'/api/watchlists',
			'POST',
			{ name: '' },
			400,
			'INVALID_WATCHLIST_NAME'
		],
		[
			'500 PERSISTENCE_ERROR (Research binding unusable)',
			'/api/research/[symbol]',
			'GET',
			undefined,
			500,
			'PERSISTENCE_ERROR'
		]
	])(
		'keeps the %s contract and adds no-store',
		async (_label, routeId, method, body, status, code) => {
			auth.userId = 'user-a';
			if (routeId.startsWith('/api/research')) bindings.RESEARCH_STORE = undefined;

			const { response } = await send(routeId, method, handlerFor(routeId, method), { body });

			expect(response.status).toBe(status);
			expect(((await response.json()) as { error: { code: string } }).error.code).toBe(code);
			expect(response.headers.get('cache-control')).toBe('no-store');
			expect(response.headers.get('x-content-type-options')).toBe('nosniff');
		}
	);

	it('adds no-store to a Valuation success that previously had no Cache-Control', async () => {
		auth.userId = 'user-a';
		const { response } = await send('/api/watchlists', 'GET', handlerFor('/api/watchlists', 'GET'));

		expect(response.status).toBe(200);
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(response.headers.get('content-type')).toContain('application/json');
	});
});
