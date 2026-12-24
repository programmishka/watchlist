import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// SvelteKit's build-time `dev` flag decides local versus deployed namespace selection
// (ADR-014). The test controls it explicitly, like the hooks tests do.
const environment = vi.hoisted(() => ({ dev: true }));
vi.mock('$app/env', () => ({
	get dev() {
		return environment.dev;
	}
}));

import type { ApiErrorResponse } from '#lib/server/api/ApiError.js';
import { MAX_RESEARCH_REQUEST_BODY_BYTES } from '#lib/server/api/requestBody.js';
import {
	GENERATION,
	assessedDetail,
	mutationResult,
	ok,
	reviewOf,
	summaryOf
} from '#lib/server/research/researchTestDoubles.js';
import type { StoreOutcome } from '#lib/server/research/researchStoreContract.js';
import { withEnv } from 'cloudflare:workers';
import { GET as watchlistGetRoute } from './watchlists/[watchlistId]/+server';
import { GET as summariesGetRoute } from './watchlists/[watchlistId]/research-summaries/+server';
import { GET as detailGetRoute } from './research/[symbol]/+server';
import {
	GET as historyGetRoute,
	POST as reviewPostRoute
} from './research/[symbol]/reviews/+server';
import { PUT as reviewPutRoute } from './research/[symbol]/reviews/[reviewId]/+server';

// Adapter-cloudflare 8 provides bindings through `cloudflare:workers`, not `event.platform`
// (TASK-067). The fixtures keep describing a request's bindings as `platform.env`; each wrapped
// handler runs inside `withEnv` with exactly those bindings (none: composition fails closed).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function withBindings<H extends (event: any) => unknown>(handler: H): H {
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	return ((event: any) => withEnv(event?.platform?.env ?? {}, () => handler(event))) as H;
}
const watchlistGet = withBindings(watchlistGetRoute);
const summariesGet = withBindings(summariesGetRoute);
const detailGet = withBindings(detailGetRoute);
const historyGet = withBindings(historyGetRoute);
const reviewPost = withBindings(reviewPostRoute);
const reviewPut = withBindings(reviewPutRoute);

// ---------------------------------------------------------------------------
// Fakes
// ---------------------------------------------------------------------------

class FakeKv {
	puts = 0;
	reads: string[] = [];
	constructor(private readonly store = new Map<string, string>()) {}
	async get(key: string) {
		this.reads.push(key);
		return this.store.get(key) ?? null;
	}
	async put(key: string, value: string) {
		this.puts++;
		this.store.set(key, value);
	}
	seed(userId: string, symbolsByWatchlist: Record<string, string[]>) {
		this.store.set(
			`user:${userId}:watchlists`,
			JSON.stringify({
				activeWatchlistId: Object.keys(symbolsByWatchlist)[0],
				watchlists: Object.entries(symbolsByWatchlist).map(([id, symbols]) => ({
					id,
					name: id,
					symbols
				}))
			})
		);
	}
}

type Spy = ReturnType<typeof vi.fn>;
interface ScriptedStore {
	getSummaries: Spy;
	getDetail: Spy;
	getHistory: Spy;
	appendReview: Spy;
	editCurrentReview: Spy;
}

const emptyOutcomes = (): StoreOutcome<never> => {
	throw new Error('unscripted store call');
};

function scriptedStore(): ScriptedStore {
	return {
		getSummaries: vi.fn(async () => emptyOutcomes()),
		getDetail: vi.fn(async () => emptyOutcomes()),
		getHistory: vi.fn(async () => emptyOutcomes()),
		appendReview: vi.fn(async () => emptyOutcomes()),
		editCurrentReview: vi.fn(async () => emptyOutcomes())
	} as never;
}

/** A Durable Object namespace double: one scripted store per object name, recording the addressing used. */
function fakeNamespace() {
	const stores = new Map<string, ScriptedStore>();
	const addressing: Array<{ jurisdiction?: string; name?: string }> = [];
	const build = (jurisdiction?: string) => ({
		jurisdiction: (value: string) => build(value),
		idFromName: (name: string) => {
			addressing.push({ jurisdiction, name });
			return { name } as unknown as DurableObjectId;
		},
		get: (id: DurableObjectId) => {
			const name = (id as unknown as { name: string }).name;
			if (!stores.has(name)) stores.set(name, scriptedStore());
			return stores.get(name)!;
		}
	});
	return {
		namespace: build(),
		addressing,
		storeFor(name: string): ScriptedStore {
			if (!stores.has(name)) stores.set(name, scriptedStore());
			return stores.get(name)!;
		}
	};
}

function platformWith(options: { kv?: FakeKv; namespace?: unknown; jurisdiction?: string } = {}) {
	return {
		env: {
			WATCHLIST_KV: options.kv ?? new FakeKv(),
			...(options.namespace !== undefined && { RESEARCH_STORE: options.namespace }),
			RESEARCH_STORE_JURISDICTION: options.jurisdiction ?? 'eu'
		}
	};
}

const USER = { id: 'user-1' };

function event(overrides: Record<string, unknown> = {}) {
	return {
		locals: { user: USER },
		platform: undefined,
		params: {},
		url: new URL('https://example.test/'),
		request: new Request('https://example.test', { method: 'GET' }),
		...overrides
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
	} as any;
}

const bodyRequest = (method: 'POST' | 'PUT', body: unknown, raw = false) =>
	new Request('https://example.test', {
		method,
		body: raw ? (body as string) : JSON.stringify(body)
	});

const validDraft = (overrides: Record<string, unknown> = {}) => ({
	retryKey: 'retry-1',
	expectedGeneration: GENERATION,
	reviewedAt: '2026-01-15',
	reviewType: 'EARNINGS',
	reportingPeriod: { fiscalYear: 2025, period: 'Q4' },
	thesisStatus: 'INTACT',
	...overrides
});
const validEdit = (overrides: Record<string, unknown> = {}) =>
	validDraft({
		expectedSymbolRevision: 1,
		reviewFrequency: null,
		nextReviewPeriodOverride: null,
		...overrides
	});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const jsonOf = async (response: Response): Promise<any> => response.json();

async function errorOf(response: Response) {
	const body = (await response.json()) as ApiErrorResponse;
	return { status: response.status, code: body.error.code, body };
}

const ROUTES: Array<
	[
		string,
		(e: ReturnType<typeof event>) => Promise<Response>,
		Record<string, unknown>,
		'GET' | 'POST' | 'PUT'
	]
> = [
	['GET research-summaries', summariesGet as never, { watchlistId: 'wl-1' }, 'GET'],
	['GET research detail', detailGet as never, { symbol: 'AAPL' }, 'GET'],
	['GET research history', historyGet as never, { symbol: 'AAPL' }, 'GET'],
	['POST research review', reviewPost as never, { symbol: 'AAPL' }, 'POST'],
	['PUT research review', reviewPut as never, { symbol: 'AAPL', reviewId: 'review-1' }, 'PUT']
];

function routeEvent(
	method: 'GET' | 'POST' | 'PUT',
	params: Record<string, unknown>,
	overrides: Record<string, unknown> = {}
) {
	return event({
		params,
		request:
			method === 'GET'
				? undefined
				: bodyRequest(method, method === 'PUT' ? validEdit() : validDraft()),
		...overrides
	});
}

let fetchSpy: ReturnType<typeof vi.spyOn>;
let consoleSpy: Array<ReturnType<typeof vi.spyOn>>;

beforeEach(() => {
	environment.dev = true;
	fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
		throw new Error('network access is forbidden in this test');
	});
	consoleSpy = [
		vi.spyOn(console, 'warn').mockImplementation(() => {}),
		vi.spyOn(console, 'error').mockImplementation(() => {}),
		vi.spyOn(console, 'log').mockImplementation(() => {})
	];
});
afterEach(() => {
	vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// Authentication and identity
// ---------------------------------------------------------------------------

describe('Research routes: authentication first', () => {
	it.each(ROUTES)(
		'%s returns 401 without an authenticated user, before any other work',
		async (_label, call, params, method) => {
			const harness = fakeNamespace();
			const kv = new FakeKv();
			const result = await errorOf(
				await call(
					routeEvent(method, params, {
						locals: {},
						platform: platformWith({ kv, namespace: harness.namespace })
					})
				)
			);
			expect(result).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
			expect(kv.reads).toEqual([]);
			expect(harness.addressing).toEqual([]);
		}
	);

	it.each([
		['POST', reviewPost, { symbol: 'AAPL' }],
		['PUT', reviewPut, { symbol: 'AAPL', reviewId: 'review-1' }]
	] as const)(
		'an unauthenticated oversized %s returns 401, not 413 (401 precedence)',
		async (method, call, params) => {
			const response = await (call as never as (e: unknown) => Promise<Response>)(
				event({
					locals: {},
					params,
					request: bodyRequest(method, 'x'.repeat(MAX_RESEARCH_REQUEST_BODY_BYTES * 2), true)
				})
			);
			expect((await errorOf(response)).code).toBe('UNAUTHENTICATED');
		}
	);

	const INVALID_IDS: Array<[string, unknown]> = [
		['empty', ''],
		['whitespace-only', '   '],
		['over-long (494 bytes)', 'a'.repeat(494)],
		['malformed Unicode', 'user-\ud800'],
		['not a string', 42]
	];
	for (const [label, id] of INVALID_IDS) {
		it.each(ROUTES)(
			`%s returns 401 for a ${label} identity and addresses no object`,
			async (_l, call, params, method) => {
				const harness = fakeNamespace();
				const kv = new FakeKv();
				const response = await call(
					routeEvent(method, params, {
						locals: { user: { id } },
						platform: platformWith({ kv, namespace: harness.namespace })
					})
				);
				expect((await errorOf(response)).code).toBe('UNAUTHENTICATED');
				expect(harness.addressing).toEqual([]);
				expect(kv.reads).toEqual([]);
			}
		);
	}

	it('never accepts a client-supplied user or object ID', async () => {
		const harness = fakeNamespace();
		harness.storeFor('user-1').appendReview.mockResolvedValue(ok(mutationResult()));
		const response = await reviewPost(
			event({
				params: { symbol: 'AAPL' },
				platform: platformWith({ namespace: harness.namespace }),
				request: bodyRequest(
					'POST',
					validDraft({ userId: 'user-2', objectId: 'x', user: { id: 'user-2' } })
				)
			})
		);
		expect(response.status).toBe(201);
		expect(harness.addressing).toEqual([{ jurisdiction: undefined, name: 'user-1' }]);
		// A user ID in the query string is an unsupported parameter: rejected, never used.
		expect(
			(
				await historyGet(
					event({
						params: { symbol: 'AAPL' },
						platform: platformWith({ namespace: harness.namespace }),
						url: new URL('https://example.test/?userId=user-2')
					})
				)
			).status
		).toBe(400);
		expect(harness.storeFor('user-1').getHistory).not.toHaveBeenCalled();
	});
});

// ---------------------------------------------------------------------------
// Early rejection (platform deliberately undefined: reaching composition would be 500)
// ---------------------------------------------------------------------------

describe('Research routes: validation precedes service construction and storage', () => {
	it.each([
		['an empty symbol', ' '],
		['a malformed symbol', 'SAP..DE'],
		['a 21-character symbol', 'A'.repeat(21)],
		['a symbol with a space', 'AA PL'],
		['a symbol with SQL-ish text', "AAPL';--"],
		['a very long symbol', 'A'.repeat(10_000)]
	])('rejects %s with 400 INVALID_SYMBOL on every symbol route', async (_label, symbol) => {
		for (const [, call, params, method] of ROUTES.slice(1)) {
			const result = await errorOf(await call(routeEvent(method, { ...params, symbol })));
			expect(result).toMatchObject({ status: 400, code: 'INVALID_SYMBOL' });
		}
	});

	it('canonicalizes the path symbol (trim, uppercase) before addressing storage', async () => {
		const harness = fakeNamespace();
		harness.storeFor('user-1').getDetail.mockResolvedValue(
			ok({
				assessed: false,
				symbol: 'BRK-B',
				generation: GENERATION,
				revision: 1,
				symbolRevision: 0
			})
		);
		const response = await detailGet(
			event({
				params: { symbol: ' brk-b ' },
				platform: platformWith({ namespace: harness.namespace })
			})
		);
		expect(response.status).toBe(200);
		expect(harness.storeFor('user-1').getDetail).toHaveBeenCalledWith('BRK-B');
	});

	it('rejects a malformed review ID on PUT before any other work', async () => {
		for (const reviewId of ['a'.repeat(65), 'bad id', 'x/y', 'é']) {
			const result = await errorOf(
				await reviewPut(routeEvent('PUT', { symbol: 'AAPL', reviewId }))
			);
			expect(result).toMatchObject({ status: 400, code: 'INVALID_REQUEST' });
		}
	});

	it('rejects a 65-character Watchlist ID before any work', async () => {
		const result = await errorOf(
			await summariesGet(event({ params: { watchlistId: 'a'.repeat(65) } }))
		);
		expect(result).toMatchObject({ status: 400, code: 'INVALID_REQUEST' });
	});

	it.each([
		['malformed JSON', '{ nope'],
		['an empty body', ''],
		['a JSON array', '[]'],
		['JSON null', 'null'],
		['a JSON string', '"text"'],
		['a JSON number', '12']
	])('rejects %s with 400 INVALID_REQUEST', async (_label, raw) => {
		for (const [, call, params, method] of ROUTES.slice(3)) {
			const result = await errorOf(
				await call(event({ params, request: bodyRequest(method as 'POST', raw, true) }))
			);
			expect(result).toMatchObject({ status: 400, code: 'INVALID_REQUEST' });
		}
	});

	it('rejects invalid drafts with INVALID_RESEARCH_REVIEW and field reasons, without echoing values', async () => {
		const result = await errorOf(
			await reviewPost(
				event({
					params: { symbol: 'AAPL' },
					request: bodyRequest('POST', {
						...validDraft(),
						retryKey: 'bad key',
						reviewedAt: '2026-02-30',
						comment: 'SECRET-COMMENT\u0007'
					})
				})
			)
		);
		expect(result.status).toBe(400);
		expect(result.code).toBe('INVALID_RESEARCH_REVIEW');
		expect(result.body.error.details).toEqual({
			fields: expect.arrayContaining([
				{ field: 'retryKey', reason: 'INVALID_RETRY_KEY' },
				{ field: 'reviewedAt', reason: 'INVALID_DATE' },
				{ field: 'comment', reason: 'CONTROL_CHARACTER' }
			])
		});
		expect(JSON.stringify(result.body)).not.toMatch(/SECRET|bad key/);
	});

	it('rejects an edit without explicit frequency/override intent or a revision precondition', async () => {
		const result = await errorOf(
			await reviewPut(
				event({
					params: { symbol: 'AAPL', reviewId: 'review-1' },
					request: bodyRequest('PUT', validDraft())
				})
			)
		);
		expect(result.code).toBe('INVALID_RESEARCH_REVIEW');
		expect(result.body.error.details).toEqual({
			fields: expect.arrayContaining([
				{ field: 'reviewFrequency', reason: 'REQUIRED' },
				{ field: 'nextReviewPeriodOverride', reason: 'REQUIRED' },
				{ field: 'expectedSymbolRevision', reason: 'REQUIRED' }
			])
		});
	});

	it.each([
		['limit=26'],
		['limit=0'],
		['limit=abc'],
		['limit=1&limit=2'],
		['offset=3'],
		['cursor='],
		[`cursor=${'c'.repeat(257)}`]
	])('rejects the history query "%s" with 400 INVALID_REQUEST', async (query) => {
		const result = await errorOf(
			await historyGet(
				event({ params: { symbol: 'AAPL' }, url: new URL(`https://example.test/?${query}`) })
			)
		);
		expect(result).toMatchObject({ status: 400, code: 'INVALID_REQUEST' });
	});
});

// ---------------------------------------------------------------------------
// Transport boundary: 8 KiB for Research writes only
// ---------------------------------------------------------------------------

describe('Research routes: request-body limit', () => {
	const padded = (target: number, overrides: Record<string, unknown> = {}) => {
		const base = JSON.stringify({ ...validDraft(overrides), padding: '' });
		return JSON.stringify({
			...validDraft(overrides),
			padding: 'p'.repeat(target - new TextEncoder().encode(base).byteLength)
		});
	};

	it('an authenticated 8,193-byte body is 413 before JSON parsing, even if it is not JSON', async () => {
		for (const [call, params, method] of [
			[reviewPost, { symbol: 'AAPL' }, 'POST'],
			[reviewPut, { symbol: 'AAPL', reviewId: 'review-1' }, 'PUT']
		] as const) {
			const garbage = '{ not json ' + 'x'.repeat(MAX_RESEARCH_REQUEST_BODY_BYTES);
			const result = await errorOf(
				await (call as never as (e: unknown) => Promise<Response>)(
					event({ params, request: bodyRequest(method, garbage, true) })
				)
			);
			expect(result).toMatchObject({ status: 413, code: 'PAYLOAD_TOO_LARGE' });
		}
	});

	it('exactly 8,192 bytes passes the transport boundary (and then reaches field validation/the store)', async () => {
		const harness = fakeNamespace();
		harness.storeFor('user-1').appendReview.mockResolvedValue(ok(mutationResult()));
		const body = padded(8192);
		expect(new TextEncoder().encode(body).byteLength).toBe(8192);
		const response = await reviewPost(
			event({
				params: { symbol: 'AAPL' },
				platform: platformWith({ namespace: harness.namespace }),
				request: bodyRequest('POST', body, true)
			})
		);
		expect(response.status).toBe(201);
		expect(new TextEncoder().encode(padded(8193)).byteLength).toBe(8193);
		expect(
			(
				await errorOf(
					await reviewPost(
						event({ params: { symbol: 'AAPL' }, request: bodyRequest('POST', padded(8193), true) })
					)
				)
			).status
		).toBe(413);
	});

	it('the 4 KiB limit of every other JSON endpoint is unchanged', async () => {
		// Covered byte-for-byte in requestBody.spec.ts; here a >4 KiB Research body is accepted
		// while the Research limit stays the only one that differs.
		const harness = fakeNamespace();
		harness.storeFor('user-1').appendReview.mockResolvedValue(ok(mutationResult()));
		const response = await reviewPost(
			event({
				params: { symbol: 'AAPL' },
				platform: platformWith({ namespace: harness.namespace }),
				request: bodyRequest('POST', padded(5000), true)
			})
		);
		expect(response.status).toBe(201);
	});
});

// ---------------------------------------------------------------------------
// Happy paths, status codes, DTO safety
// ---------------------------------------------------------------------------

describe('Research routes: responses', () => {
	it('GET research-summaries returns versioned entries for the owned Watchlist and sets no-store', async () => {
		const kv = new FakeKv();
		kv.seed('user-1', { 'wl-1': ['AAPL', 'MSFT', 'bad symbol'] });
		const harness = fakeNamespace();
		harness.storeFor('user-1').getSummaries.mockResolvedValue(
			ok({
				generation: GENERATION,
				revision: 5,
				summaries: [{ summary: summaryOf('AAPL'), symbolRevision: 3 }]
			})
		);

		const response = await summariesGet(
			event({
				params: { watchlistId: 'wl-1' },
				platform: platformWith({ kv, namespace: harness.namespace })
			})
		);

		expect(response.status).toBe(200);
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(await response.json()).toEqual({
			watchlistId: 'wl-1',
			version: { generation: GENERATION, revision: 5 },
			membershipTruncated: false,
			entries: [
				{
					status: 'ASSESSED',
					symbol: 'AAPL',
					researchSymbol: 'AAPL',
					symbolRevision: 3,
					summary: summaryOf('AAPL')
				},
				{ status: 'NOT_ASSESSED', symbol: 'MSFT', researchSymbol: 'MSFT' },
				{ status: 'UNAVAILABLE', symbol: 'bad symbol', reason: 'INVALID_SYMBOL' }
			]
		});
		expect(kv.puts).toBe(0);
	});

	it('GET research-summaries: a foreign or unknown Watchlist is 404 WATCHLIST_NOT_FOUND and the store is untouched', async () => {
		const kv = new FakeKv();
		kv.seed('user-2', { 'foreign-wl': ['TSLA'] });
		const harness = fakeNamespace();
		for (const watchlistId of ['foreign-wl', 'nope']) {
			const result = await errorOf(
				await summariesGet(
					event({
						params: { watchlistId },
						platform: platformWith({ kv, namespace: harness.namespace })
					})
				)
			);
			expect(result).toMatchObject({ status: 404, code: 'WATCHLIST_NOT_FOUND' });
		}
		expect(harness.storeFor('user-1').getSummaries).not.toHaveBeenCalled();
	});

	it('GET detail: confirmed absence is 200 assessed:false with the first-append version, never 404', async () => {
		const harness = fakeNamespace();
		harness.storeFor('user-1').getDetail.mockResolvedValue(
			ok({
				assessed: false,
				symbol: 'AAPL',
				generation: GENERATION,
				revision: 12,
				symbolRevision: 0
			})
		);
		const response = await detailGet(
			event({
				params: { symbol: 'AAPL' },
				platform: platformWith({ namespace: harness.namespace })
			})
		);
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({
			assessed: false,
			symbol: 'AAPL',
			version: { generation: GENERATION, revision: 12, symbolRevision: 0 }
		});
	});

	it('GET detail: an assessed symbol returns summary, current review, version and preview context only', async () => {
		const harness = fakeNamespace();
		const alternative = reviewOf({ id: 'older', reviewedAt: '2025-10-01' }).review;
		harness.storeFor('user-1').getDetail.mockResolvedValue(
			ok({
				...assessedDetail('AAPL', { revision: 9, symbolRevision: 4 }),
				correctionContext: { alternativeCurrent: alternative, alternativeAnchor: alternative },
				// Fields that must never be exposed, simulating a future storage-side addition.
				requestHash: 'deadbeef',
				objectId: 'obj-1',
				row: { id: 1 }
			} as never)
		);
		const response = await detailGet(
			event({
				params: { symbol: 'AAPL' },
				platform: platformWith({ namespace: harness.namespace })
			})
		);
		const text = await response.text();
		expect(text).not.toMatch(/deadbeef|obj-1|"row"/);
		const body = JSON.parse(text);
		expect(body).toMatchObject({
			assessed: true,
			symbol: 'AAPL',
			version: { generation: GENERATION, revision: 9, symbolRevision: 4 },
			currentReview: { id: 'review-1', lastModifiedRevision: 1 },
			previewContext: { alternativeCurrent: { id: 'older' }, alternativeAnchor: { id: 'older' } }
		});
		// The scheduling projection carries no free text, URL or snapshot.
		expect(Object.keys(body.previewContext.alternativeCurrent).sort()).toEqual(
			[
				'createdAt',
				'id',
				'reportingPeriod',
				'reviewFrequency',
				'reviewType',
				'reviewedAt',
				'thesisStatus'
			].sort()
		);
	});

	it('GET history: page, cursor, version and historyChanged; defaults are left to the store', async () => {
		const harness = fakeNamespace();
		const store = harness.storeFor('user-1');
		store.getHistory.mockResolvedValue(
			ok({
				symbol: 'AAPL',
				generation: GENERATION,
				revision: 4,
				symbolRevision: 4,
				reviews: [reviewOf(), reviewOf({ id: 'review-0' })],
				nextCursor: 'next-1'
			})
		);
		const response = await historyGet(
			event({
				params: { symbol: 'aapl' },
				url: new URL('https://example.test/?limit=2&cursor=abc'),
				platform: platformWith({ namespace: harness.namespace })
			})
		);
		expect(store.getHistory).toHaveBeenCalledWith({ symbol: 'AAPL', limit: 2, cursor: 'abc' });
		const body = await jsonOf(response);
		expect(body).toMatchObject({
			symbol: 'AAPL',
			version: { generation: GENERATION, revision: 4, symbolRevision: 4 },
			historyChanged: false,
			nextCursor: 'next-1'
		});
		expect(body.reviews).toHaveLength(2);

		store.getHistory.mockClear();
		store.getHistory.mockResolvedValue(
			ok({ symbol: 'AAPL', generation: GENERATION, revision: 4, symbolRevision: 0, reviews: [] })
		);
		const empty = await jsonOf(
			await historyGet(
				event({
					params: { symbol: 'AAPL' },
					platform: platformWith({ namespace: harness.namespace })
				})
			)
		);
		expect(store.getHistory).toHaveBeenCalledWith({ symbol: 'AAPL' });
		expect(empty.reviews).toEqual([]);
		expect('nextCursor' in empty).toBe(false);
	});

	it('GET history: a cursor of an earlier state is 200 historyChanged:true with no records; another generation is a 409 conflict', async () => {
		const harness = fakeNamespace();
		const store = harness.storeFor('user-1');
		store.getHistory.mockResolvedValueOnce({
			status: 'rejected',
			rejection: {
				code: 'HISTORY_CHANGED',
				current: { generation: GENERATION, revision: 8, symbolRevision: 7 }
			}
		});
		const changed = await historyGet(
			event({
				params: { symbol: 'AAPL' },
				url: new URL('https://example.test/?cursor=old'),
				platform: platformWith({ namespace: harness.namespace })
			})
		);
		expect(changed.status).toBe(200);
		expect(await changed.json()).toEqual({
			symbol: 'AAPL',
			version: { generation: GENERATION, revision: 8, symbolRevision: 7 },
			historyChanged: true,
			reviews: []
		});

		store.getHistory.mockResolvedValueOnce({
			status: 'rejected',
			rejection: { code: 'GENERATION_MISMATCH', current: { generation: GENERATION, revision: 2 } }
		});
		const mismatch = await errorOf(
			await historyGet(
				event({
					params: { symbol: 'AAPL' },
					url: new URL('https://example.test/?cursor=older'),
					platform: platformWith({ namespace: harness.namespace })
				})
			)
		);
		expect(mismatch).toMatchObject({ status: 409, code: 'RESEARCH_CONFLICT' });
		expect(mismatch.body.error.details).toEqual({
			current: { generation: GENERATION, revision: 2 }
		});

		store.getHistory.mockResolvedValueOnce({
			status: 'rejected',
			rejection: { code: 'INVALID_CURSOR' }
		});
		expect(
			(
				await errorOf(
					await historyGet(
						event({
							params: { symbol: 'AAPL' },
							url: new URL('https://example.test/?cursor=junk'),
							platform: platformWith({ namespace: harness.namespace })
						})
					)
				)
			).code
		).toBe('INVALID_CURSOR');
	});

	it('POST: 201 on a new review, 200 on a replay, with replay indication and the resulting detail', async () => {
		const harness = fakeNamespace();
		const store = harness.storeFor('user-1');
		store.appendReview.mockResolvedValueOnce(ok(mutationResult()));
		store.appendReview.mockResolvedValueOnce(ok(mutationResult({ replayed: true })));
		const call = () =>
			reviewPost(
				event({
					params: { symbol: 'aapl' },
					platform: platformWith({ namespace: harness.namespace }),
					request: bodyRequest('POST', validDraft({ expectedSymbolRevision: 0 }))
				})
			);

		const created = await call();
		expect(created.status).toBe(201);
		const createdBody = await jsonOf(created);
		expect(createdBody).toMatchObject({
			replayed: false,
			review: { id: 'review-1' },
			detail: { assessed: true, symbol: 'AAPL', version: { generation: GENERATION } }
		});

		const replay = await call();
		expect(replay.status).toBe(200);
		expect((await jsonOf(replay)).replayed).toBe(true);

		// The service generated identity and instant; the client's fields never reach the store.
		const command = store.appendReview.mock.calls[0][0];
		expect(command.reviewId).toMatch(/^[0-9a-f-]{36}$/);
		expect(command.createdAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
		expect(command.symbol).toBe('AAPL');
		expect(command.expectedSymbolRevision).toBe(0);
	});

	it("PUT: 200 for an edit and for a replay; the symbol revision precondition is the client's own", async () => {
		const harness = fakeNamespace();
		const store = harness.storeFor('user-1');
		store.editCurrentReview.mockResolvedValue(ok(mutationResult({ replayed: true })));
		const response = await reviewPut(
			event({
				params: { symbol: 'AAPL', reviewId: 'review-1' },
				platform: platformWith({ namespace: harness.namespace }),
				request: bodyRequest(
					'PUT',
					validEdit({ expectedSymbolRevision: 4, reviewFrequency: 'QUARTERLY' })
				)
			})
		);
		expect(response.status).toBe(200);
		expect((await jsonOf(response)).replayed).toBe(true);
		expect(store.editCurrentReview).toHaveBeenCalledWith(
			expect.objectContaining({
				symbol: 'AAPL',
				reviewId: 'review-1',
				expectedGeneration: GENERATION,
				expectedSymbolRevision: 4,
				retryKey: 'retry-1'
			})
		);
		expect(store.getDetail).not.toHaveBeenCalled();
	});

	it('mutation responses never expose retry identities, hashes or storage fields', async () => {
		const harness = fakeNamespace();
		harness.storeFor('user-1').appendReview.mockResolvedValue(
			ok({
				...mutationResult(),
				requestHash: 'deadbeef',
				createRetryKey: 'client-retry-key',
				storageKey: 'user:user-1:x'
			} as never)
		);
		const text = await (
			await reviewPost(
				event({
					params: { symbol: 'AAPL' },
					platform: platformWith({ namespace: harness.namespace }),
					request: bodyRequest('POST', validDraft())
				})
			)
		).text();
		expect(text).not.toMatch(/deadbeef|client-retry-key|user:user-1/);
	});

	it.each([
		['REVIEW_NOT_FOUND', 404, 'RESEARCH_REVIEW_NOT_FOUND'],
		['REVIEW_NOT_CURRENT', 409, 'RESEARCH_REVIEW_NOT_EDITABLE'],
		['REVISION_CONFLICT', 409, 'RESEARCH_CONFLICT'],
		['RETRY_KEY_REUSED', 409, 'RESEARCH_RETRY_KEY_REUSED'],
		['REVIEW_LIMIT_REACHED', 409, 'RESEARCH_HISTORY_LIMIT_REACHED'],
		['SYMBOL_LIMIT_REACHED', 409, 'RESEARCH_SYMBOL_LIMIT_REACHED'],
		['STORAGE_BUDGET_EXCEEDED', 409, 'STORAGE_BUDGET_EXCEEDED']
	])('PUT maps the store rejection %s to %i %s', async (code, status, apiCode) => {
		const harness = fakeNamespace();
		const current = { generation: GENERATION, revision: 3, symbolRevision: 2 };
		harness.storeFor('user-1').editCurrentReview.mockResolvedValue({
			status: 'rejected',
			rejection: { code, current } as never
		});
		const result = await errorOf(
			await reviewPut(
				event({
					params: { symbol: 'AAPL', reviewId: 'review-1' },
					platform: platformWith({ namespace: harness.namespace }),
					request: bodyRequest('PUT', validEdit())
				})
			)
		);
		expect(result).toMatchObject({ status, code: apiCode });
	});
});

// ---------------------------------------------------------------------------
// O10b through the real route clock
// ---------------------------------------------------------------------------

describe('Research routes: O10b with the real server clock', () => {
	const dayOffset = (days: number) =>
		new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

	it('accepts today and tomorrow; rejects the day after tomorrow with DATE_IN_FUTURE and never reaches the store', async () => {
		const harness = fakeNamespace();
		const store = harness.storeFor('user-1');
		store.appendReview.mockResolvedValue(ok(mutationResult()));
		const attempt = (reviewedAt: string) =>
			reviewPost(
				event({
					params: { symbol: 'AAPL' },
					platform: platformWith({ namespace: harness.namespace }),
					request: bodyRequest('POST', validDraft({ reviewedAt }))
				})
			);

		expect((await attempt(dayOffset(0))).status).toBe(201);
		expect((await attempt(dayOffset(1))).status).toBe(201);
		const rejected = await errorOf(await attempt(dayOffset(3)));
		expect(rejected).toMatchObject({ status: 400, code: 'INVALID_RESEARCH_REVIEW' });
		expect(rejected.body.error.details).toEqual({
			fields: [{ field: 'reviewedAt', reason: 'DATE_IN_FUTURE' }]
		});
		expect(store.appendReview).toHaveBeenCalledTimes(2);
	});
});

// ---------------------------------------------------------------------------
// Isolation, infrastructure failure and configuration
// ---------------------------------------------------------------------------

describe('Research routes: user isolation', () => {
	it('two users with identical symbols and review IDs address different objects', async () => {
		const harness = fakeNamespace();
		for (const id of ['user-1', 'user-2']) {
			harness.storeFor(id).editCurrentReview.mockResolvedValue(ok(mutationResult()));
		}
		for (const id of ['user-1', 'user-2']) {
			await reviewPut(
				event({
					locals: { user: { id } },
					params: { symbol: 'AAPL', reviewId: 'review-1' },
					platform: platformWith({ namespace: harness.namespace }),
					request: bodyRequest('PUT', validEdit())
				})
			);
		}
		expect(harness.storeFor('user-1').editCurrentReview).toHaveBeenCalledTimes(1);
		expect(harness.storeFor('user-2').editCurrentReview).toHaveBeenCalledTimes(1);
		expect(harness.addressing.map((entry) => entry.name)).toEqual(['user-1', 'user-2']);
	});

	it('uses the identity exactly as issued (case, whitespace and Unicode forms stay distinct)', async () => {
		const harness = fakeNamespace();
		const ids = ['User', 'user', ' user', 'Zoë-用户-😀'];
		for (const id of ids) {
			harness.storeFor(id).getDetail.mockResolvedValue(
				ok({
					assessed: false,
					symbol: 'AAPL',
					generation: GENERATION,
					revision: 0,
					symbolRevision: 0
				})
			);
			await detailGet(
				event({
					locals: { user: { id } },
					params: { symbol: 'AAPL' },
					platform: platformWith({ namespace: harness.namespace })
				})
			);
		}
		expect(harness.addressing.map((entry) => entry.name)).toEqual(ids);
	});
});

describe('Research routes: infrastructure failures are generic and private', () => {
	const SECRET =
		'SELECT comment FROM review -- SECRET-COMMENT https://secret.example/x user-secret-id retry-secret';

	it.each([
		['getDetail', () => detailGet],
		['getSummaries', () => summariesGet],
		['getHistory', () => historyGet],
		['appendReview', () => reviewPost],
		['editCurrentReview', () => reviewPut]
	] as const)(
		'a thrown %s failure is 500 PERSISTENCE_ERROR with no detail and no logged secret',
		async (operation, pick) => {
			const kv = new FakeKv();
			kv.seed('user-secret-id', { 'wl-1': ['AAPL'] });
			const harness = fakeNamespace();
			harness.storeFor('user-secret-id')[operation].mockRejectedValue(new Error(SECRET));
			const call = pick() as never as (e: unknown) => Promise<Response>;
			const params =
				operation === 'getSummaries'
					? { watchlistId: 'wl-1' }
					: operation === 'editCurrentReview'
						? { symbol: 'AAPL', reviewId: 'review-1' }
						: { symbol: 'AAPL' };
			const request =
				operation === 'appendReview'
					? bodyRequest('POST', validDraft({ retryKey: 'retry-secret', comment: 'SECRET-COMMENT' }))
					: operation === 'editCurrentReview'
						? bodyRequest('PUT', validEdit({ retryKey: 'retry-secret', comment: 'SECRET-COMMENT' }))
						: new Request('https://example.test');

			const response = await call(
				event({
					locals: { user: { id: 'user-secret-id' } },
					params,
					request,
					platform: platformWith({ kv, namespace: harness.namespace })
				})
			);

			const text = await response.text();
			expect(response.status).toBe(500);
			expect(JSON.parse(text).error).toEqual({
				code: 'PERSISTENCE_ERROR',
				message: 'A persistence error occurred.'
			});
			expect(text).not.toMatch(/SECRET|SELECT|user-secret-id|retry-secret/);

			const logged = JSON.stringify(
				consoleSpy.flatMap((spy) => (spy.mock.calls as unknown[][]).flat())
			);
			expect(logged).toContain('research_persistence_failure');
			expect(logged).not.toMatch(/SECRET|SELECT|user-secret-id|retry-secret|secret\.example/);
		}
	);
});

describe('Research routes: fail-closed configuration (deployed mode)', () => {
	beforeEach(() => {
		environment.dev = false;
	});

	it.each(ROUTES)(
		'%s returns 500 PERSISTENCE_ERROR when the Research binding is missing',
		async (_l, call, params, method) => {
			const result = await errorOf(
				await call(routeEvent(method, params, { platform: platformWith({ jurisdiction: 'eu' }) }))
			);
			expect(result).toMatchObject({ status: 500, code: 'PERSISTENCE_ERROR' });
		}
	);

	it.each(ROUTES)(
		'%s returns 500 PERSISTENCE_ERROR for a wrong jurisdiction and addresses no object',
		async (_l, call, params, method) => {
			for (const jurisdiction of ['', 'us', 'EU', 'local_development_only_default_namespace']) {
				const harness = fakeNamespace();
				const result = await errorOf(
					await call(
						routeEvent(method, params, {
							platform: platformWith({ namespace: harness.namespace, jurisdiction })
						})
					)
				);
				expect(result).toMatchObject({ status: 500, code: 'PERSISTENCE_ERROR' });
				expect(harness.addressing).toEqual([]);
			}
		}
	);

	it('a deployed build addresses the EU jurisdiction only', async () => {
		const harness = fakeNamespace();
		harness.storeFor('user-1').getDetail.mockResolvedValue(
			ok({
				assessed: false,
				symbol: 'AAPL',
				generation: GENERATION,
				revision: 0,
				symbolRevision: 0
			})
		);
		await detailGet(
			event({
				params: { symbol: 'AAPL' },
				platform: platformWith({ namespace: harness.namespace, jurisdiction: 'eu' })
			})
		);
		expect(harness.addressing).toEqual([{ jurisdiction: 'eu', name: 'user-1' }]);
	});
});

// ---------------------------------------------------------------------------
// Independence from Valuation, providers and Valuation data
// ---------------------------------------------------------------------------

describe('Research is independent of Valuation', () => {
	it('Valuation routes work without any Research binding or configuration', async () => {
		environment.dev = false;
		const kv = new FakeKv();
		kv.seed('user-1', { 'wl-1': [] });
		const response = await watchlistGet(
			event({
				params: { watchlistId: 'wl-1' },
				platform: { env: { WATCHLIST_KV: kv } } // no RESEARCH_STORE, no jurisdiction
			})
		);
		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({ id: 'wl-1', stocks: [] });
	});

	it('all five Research endpoints complete without any market-data or FX request and without writing Valuation KV', async () => {
		const kv = new FakeKv();
		kv.seed('user-1', { 'wl-1': ['AAPL', 'MSFT'] });
		const writesBefore = kv.puts;
		const harness = fakeNamespace();
		const store = harness.storeFor('user-1');
		store.getSummaries.mockResolvedValue(
			ok({ generation: GENERATION, revision: 1, summaries: [] })
		);
		store.getDetail.mockResolvedValue(ok(assessedDetail()));
		store.getHistory.mockResolvedValue(
			ok({
				symbol: 'AAPL',
				generation: GENERATION,
				revision: 1,
				symbolRevision: 1,
				reviews: [reviewOf()]
			})
		);
		store.appendReview.mockResolvedValue(ok(mutationResult()));
		store.editCurrentReview.mockResolvedValue(ok(mutationResult()));
		const platform = platformWith({ kv, namespace: harness.namespace });

		const responses = [
			await summariesGet(event({ params: { watchlistId: 'wl-1' }, platform })),
			await detailGet(event({ params: { symbol: 'AAPL' }, platform })),
			await historyGet(event({ params: { symbol: 'AAPL' }, platform })),
			await reviewPost(
				event({ params: { symbol: 'AAPL' }, platform, request: bodyRequest('POST', validDraft()) })
			),
			await reviewPut(
				event({
					params: { symbol: 'AAPL', reviewId: 'review-1' },
					platform,
					request: bodyRequest('PUT', validEdit())
				})
			)
		];

		expect(responses.map((response) => response.status)).toEqual([200, 200, 200, 201, 200]);
		expect(fetchSpy).not.toHaveBeenCalled();
		expect(kv.puts).toBe(writesBefore);
		// Only the membership document of the authenticated user was read.
		expect(new Set(kv.reads)).toEqual(new Set(['user:user-1:watchlists']));
	});
});
