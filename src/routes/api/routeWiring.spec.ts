import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiErrorResponse } from '#lib/server/api/ApiError.js';
import { MAX_JSON_REQUEST_BODY_BYTES } from '#lib/server/api/requestBody.js';
import { MAX_TARGET_PRICES_PER_USER } from '#lib/server/target-price/TargetPriceService.js';
import { MAX_WATCHLISTS_PER_USER } from '#lib/server/watchlist/WatchlistService.js';
import { withEnv } from 'cloudflare:workers';
import * as activeRouteModule from './watchlists/active/+server';
import { PUT as activePutRoute } from './watchlists/active/+server';
import {
	DELETE as watchlistDeleteRoute,
	GET as watchlistGetRoute
} from './watchlists/[watchlistId]/+server';
import { DELETE as stockDeleteRoute } from './watchlists/[watchlistId]/stocks/[symbol]/+server';
import { POST as stocksPostRoute } from './watchlists/[watchlistId]/stocks/+server';
import { GET as watchlistsGetRoute, POST as watchlistsPostRoute } from './watchlists/+server';
import { POST as investmentAllocationPostRoute } from './watchlists/[watchlistId]/investment-allocation/+server';
import {
	DELETE as targetPriceDeleteRoute,
	PUT as targetPricePutRoute
} from './target-prices/[symbol]/+server';

// Adapter-cloudflare 8 provides bindings through `cloudflare:workers`, not `event.platform`
// (TASK-067). The fixtures keep describing a request's bindings as `platform.env`; each wrapped
// handler runs inside `withEnv` with exactly those bindings (none: composition fails closed).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function withBindings<H extends (event: any) => unknown>(handler: H): H {
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	return ((event: any) => withEnv(event?.platform?.env ?? {}, () => handler(event))) as H;
}
const watchlistDelete = withBindings(watchlistDeleteRoute);
const activePut = withBindings(activePutRoute);
const watchlistGet = withBindings(watchlistGetRoute);
const stockDelete = withBindings(stockDeleteRoute);
const stocksPost = withBindings(stocksPostRoute);
const watchlistsGet = withBindings(watchlistsGetRoute);
const watchlistsPost = withBindings(watchlistsPostRoute);
const investmentAllocationPost = withBindings(investmentAllocationPostRoute);
const targetPricePut = withBindings(targetPricePutRoute);
const targetPriceDelete = withBindings(targetPriceDeleteRoute);

class FakeKv {
	private readonly store = new Map<string, string>();

	async get(key: string): Promise<string | null> {
		return this.store.get(key) ?? null;
	}

	async put(key: string, value: string): Promise<void> {
		this.store.set(key, value);
	}
}

function jsonRequest(body: unknown): Request {
	return new Request('https://example.test', {
		method: 'POST',
		body: JSON.stringify(body)
	});
}

function malformedRequest(): Request {
	return new Request('https://example.test', { method: 'POST', body: '{ not valid json' });
}

function oversizedRequest(): Request {
	// No Content-Length header is exposed on a string-bodied Request in this
	// runtime (verified separately), so this exercises the mandatory
	// streaming byte-count path, not the Content-Length fast path.
	const filler = 'x'.repeat(MAX_JSON_REQUEST_BODY_BYTES + 1);
	return new Request('https://example.test', {
		method: 'POST',
		body: JSON.stringify({ name: filler })
	});
}

// Only used for events that never reach createApplicationServices (auth/body
// validation failures short-circuit first), so `platform: undefined` is safe.
function unauthenticatedEvent(overrides: Record<string, unknown> = {}) {
	return {
		locals: {},
		platform: undefined,
		params: {},
		request: new Request('https://example.test', { method: 'GET' }),
		...overrides
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
	} as any;
}

async function expectApiError(response: Response, status: number, code: string) {
	const body = (await response.json()) as ApiErrorResponse;
	expect(response.status).toBe(status);
	expect(body.error.code).toBe(code);
}

describe('API route authentication wiring (real +server.ts handlers)', () => {
	it.each([
		['GET /api/watchlists', () => watchlistsGet(unauthenticatedEvent())],
		[
			'POST /api/watchlists',
			() => watchlistsPost(unauthenticatedEvent({ request: jsonRequest({ name: 'Main' }) }))
		],
		[
			'PUT /api/watchlists/active',
			() => activePut(unauthenticatedEvent({ request: jsonRequest({ watchlistId: 'wl-1' }) }))
		],
		[
			'DELETE /api/watchlists/[id]',
			() => watchlistDelete(unauthenticatedEvent({ params: { watchlistId: 'wl-1' } }))
		],
		[
			'GET /api/watchlists/[id]',
			() => watchlistGet(unauthenticatedEvent({ params: { watchlistId: 'wl-1' } }))
		],
		[
			'POST /api/watchlists/[id]/stocks',
			() =>
				stocksPost(
					unauthenticatedEvent({
						params: { watchlistId: 'wl-1' },
						request: jsonRequest({ symbol: 'AAPL' })
					})
				)
		],
		[
			'DELETE /api/watchlists/[id]/stocks/[symbol]',
			() => stockDelete(unauthenticatedEvent({ params: { watchlistId: 'wl-1', symbol: 'AAPL' } }))
		],
		[
			'PUT /api/target-prices/[symbol]',
			() =>
				targetPricePut(
					unauthenticatedEvent({
						params: { symbol: 'AAPL' },
						request: jsonRequest({ targetPrice: 100 })
					})
				)
		],
		[
			'DELETE /api/target-prices/[symbol]',
			() => targetPriceDelete(unauthenticatedEvent({ params: { symbol: 'AAPL' } }))
		],
		[
			'POST /api/watchlists/[id]/investment-allocation',
			() =>
				investmentAllocationPost(
					unauthenticatedEvent({
						params: { watchlistId: 'wl-1' },
						request: jsonRequest({ totalSavings: 1000 })
					})
				)
		]
	])('%s returns 401 UNAUTHENTICATED with no authenticated user', async (_label, callRoute) => {
		await expectApiError(await callRoute(), 401, 'UNAUTHENTICATED');
	});
});

describe('API route malformed-JSON handling (real +server.ts handlers)', () => {
	const authenticatedLocals = { user: { id: 'user-1' } };

	it.each([
		[
			'POST /api/watchlists',
			() =>
				watchlistsPost(
					unauthenticatedEvent({ locals: authenticatedLocals, request: malformedRequest() })
				)
		],
		[
			'PUT /api/watchlists/active',
			() =>
				activePut(
					unauthenticatedEvent({ locals: authenticatedLocals, request: malformedRequest() })
				)
		],
		[
			'POST /api/watchlists/[id]/stocks',
			() =>
				stocksPost(
					unauthenticatedEvent({
						locals: authenticatedLocals,
						params: { watchlistId: 'wl-1' },
						request: malformedRequest()
					})
				)
		],
		[
			'PUT /api/target-prices/[symbol]',
			() =>
				targetPricePut(
					unauthenticatedEvent({
						locals: authenticatedLocals,
						params: { symbol: 'AAPL' },
						request: malformedRequest()
					})
				)
		],
		[
			'POST /api/watchlists/[id]/investment-allocation',
			() =>
				investmentAllocationPost(
					unauthenticatedEvent({
						locals: authenticatedLocals,
						params: { watchlistId: 'wl-1' },
						request: malformedRequest()
					})
				)
		]
	])('%s returns 400 INVALID_REQUEST for malformed JSON', async (_label, callRoute) => {
		await expectApiError(await callRoute(), 400, 'INVALID_REQUEST');
	});
});

describe('API route oversized-body handling (TASK-039, real +server.ts handlers)', () => {
	const authenticatedLocals = { user: { id: 'user-1' } };

	it.each([
		[
			'POST /api/watchlists',
			() =>
				watchlistsPost(
					unauthenticatedEvent({
						locals: authenticatedLocals,
						request: oversizedRequest(),
						platform: undefined
					})
				)
		],
		[
			'PUT /api/watchlists/active',
			() =>
				activePut(
					unauthenticatedEvent({
						locals: authenticatedLocals,
						request: oversizedRequest(),
						platform: undefined
					})
				)
		],
		[
			'POST /api/watchlists/[id]/stocks',
			() =>
				stocksPost(
					unauthenticatedEvent({
						locals: authenticatedLocals,
						params: { watchlistId: 'wl-1' },
						request: oversizedRequest(),
						platform: undefined
					})
				)
		],
		[
			'PUT /api/target-prices/[symbol]',
			() =>
				targetPricePut(
					unauthenticatedEvent({
						locals: authenticatedLocals,
						params: { symbol: 'AAPL' },
						request: oversizedRequest(),
						platform: undefined
					})
				)
		],
		[
			'POST /api/watchlists/[id]/investment-allocation',
			() =>
				investmentAllocationPost(
					unauthenticatedEvent({
						locals: authenticatedLocals,
						params: { watchlistId: 'wl-1' },
						request: oversizedRequest(),
						platform: undefined
					})
				)
		]
	])(
		'%s returns 413 PAYLOAD_TOO_LARGE for an oversized body without constructing application services',
		async (_label, callRoute) => {
			// platform is deliberately undefined: if the body-size boundary ran
			// after createApplicationServices, this would fail with 500
			// INTERNAL_ERROR (PlatformUnavailableError) instead of the expected 413.
			await expectApiError(await callRoute(), 413, 'PAYLOAD_TOO_LARGE');
		}
	);

	it('still applies existing field validation for a small body with an invalid field, not 413', async () => {
		const kv = new FakeKv();
		const event = unauthenticatedEvent({
			locals: authenticatedLocals,
			request: new Request('https://example.test', {
				method: 'POST',
				body: JSON.stringify({ name: '' })
			}),
			platform: { env: { WATCHLIST_KV: kv } }
		});

		// An empty name is well under the byte limit; this must fail on the
		// existing INVALID_WATCHLIST_NAME field check, not the size boundary.
		await expectApiError(await watchlistsPost(event), 400, 'INVALID_WATCHLIST_NAME');
	});
});

describe('POST /api/watchlists/[id]/investment-allocation early validation (real +server.ts handler)', () => {
	const authenticatedLocals = { user: { id: 'user-1' } };

	it('returns 400 INVALID_TOTAL_SAVINGS for an invalid amount without constructing application services', async () => {
		const event = unauthenticatedEvent({
			locals: authenticatedLocals,
			params: { watchlistId: 'wl-1' },
			request: jsonRequest({ totalSavings: -1 }),
			platform: undefined
		});

		// platform is deliberately undefined: if validation happened after
		// createApplicationServices, this would fail with 500 INTERNAL_ERROR
		// (PlatformUnavailableError) instead of the expected 400.
		await expectApiError(await investmentAllocationPost(event), 400, 'INVALID_TOTAL_SAVINGS');
	});
});

describe('Watchlist ID boundary (TASK-038, real +server.ts handlers)', () => {
	const authenticatedLocals = { user: { id: 'user-1' } };
	const OVER_LIMIT_ID = 'a'.repeat(65);

	it.each([
		[
			'GET /api/watchlists/[id]',
			() =>
				watchlistGet(
					unauthenticatedEvent({
						locals: authenticatedLocals,
						params: { watchlistId: OVER_LIMIT_ID },
						platform: undefined
					})
				)
		],
		[
			'DELETE /api/watchlists/[id]',
			() =>
				watchlistDelete(
					unauthenticatedEvent({
						locals: authenticatedLocals,
						params: { watchlistId: OVER_LIMIT_ID },
						platform: undefined
					})
				)
		],
		[
			'POST /api/watchlists/[id]/stocks',
			() =>
				stocksPost(
					unauthenticatedEvent({
						locals: authenticatedLocals,
						params: { watchlistId: OVER_LIMIT_ID },
						request: jsonRequest({ symbol: 'AAPL' }),
						platform: undefined
					})
				)
		],
		[
			'DELETE /api/watchlists/[id]/stocks/[symbol]',
			() =>
				stockDelete(
					unauthenticatedEvent({
						locals: authenticatedLocals,
						params: { watchlistId: OVER_LIMIT_ID, symbol: 'AAPL' },
						platform: undefined
					})
				)
		],
		[
			'POST /api/watchlists/[id]/investment-allocation',
			() =>
				investmentAllocationPost(
					unauthenticatedEvent({
						locals: authenticatedLocals,
						params: { watchlistId: OVER_LIMIT_ID },
						request: jsonRequest({ totalSavings: 1000 }),
						platform: undefined
					})
				)
		],
		[
			'PUT /api/watchlists/active',
			() =>
				activePut(
					unauthenticatedEvent({
						locals: authenticatedLocals,
						request: jsonRequest({ watchlistId: OVER_LIMIT_ID }),
						platform: undefined
					})
				)
		]
	])(
		'%s returns 400 INVALID_REQUEST for a 65-character watchlistId without constructing application services',
		async (_label, callRoute) => {
			// platform is deliberately undefined: if validation happened after
			// createApplicationServices, this would fail with 500 INTERNAL_ERROR
			// (PlatformUnavailableError) instead of the expected 400.
			await expectApiError(await callRoute(), 400, 'INVALID_REQUEST');
		}
	);

	it('does not reject a well-formed 64-character watchlistId solely for length (falls through to WATCHLIST_NOT_FOUND)', async () => {
		const kv = new FakeKv();
		const event = unauthenticatedEvent({
			locals: authenticatedLocals,
			params: { watchlistId: 'a'.repeat(64) },
			platform: { env: { WATCHLIST_KV: kv } }
		});

		await expectApiError(await watchlistGet(event), 404, 'WATCHLIST_NOT_FOUND');
	});
});

describe('API route ownership (real +server.ts handlers, fake KV, no network)', () => {
	it('creates the watchlist under the authenticated user id, ignoring any client-supplied userId', async () => {
		const kv = new FakeKv();
		const event = unauthenticatedEvent({
			locals: { user: { id: 'user-1' } },
			platform: { env: { WATCHLIST_KV: kv } },
			request: jsonRequest({ name: 'Main', userId: 'user-2' })
		});

		const response = await watchlistsPost(event);
		expect(response.status).toBe(200);

		const persisted = await kv.get('user:user-1:watchlists');
		expect(persisted).not.toBeNull();
		expect(await kv.get('user:user-2:watchlists')).toBeNull();
	});
});

describe('Valuation capacity admission (TASK-061, real +server.ts handlers, fake KV, no network)', () => {
	const locals = { user: { id: 'user-1' } };

	class CountingKv extends FakeKv {
		puts = 0;
		override async put(key: string, value: string): Promise<void> {
			this.puts++;
			await super.put(key, value);
		}
	}

	function watchlistsDocument(count: number) {
		return {
			activeWatchlistId: 'wl-1',
			watchlists: Array.from({ length: count }, (_, index) => ({
				id: `wl-${index + 1}`,
				name: `List ${index + 1}`,
				symbols: []
			}))
		};
	}

	function targetPricesDocument(count: number) {
		return Object.fromEntries(Array.from({ length: count }, (_, index) => [`S${index + 1}`, 10]));
	}

	async function seededKv(key: string, value: unknown): Promise<CountingKv> {
		const kv = new CountingKv();
		await kv.put(key, JSON.stringify(value));
		kv.puts = 0;
		return kv;
	}

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it.each([
		['exactly at', MAX_WATCHLISTS_PER_USER],
		['above', MAX_WATCHLISTS_PER_USER + 2]
	])(
		'POST /api/watchlists %s the limit returns 409 WATCHLIST_LIMIT_REACHED without a write',
		async (_label, count) => {
			const kv = await seededKv('user:user-1:watchlists', watchlistsDocument(count));
			const before = await kv.get('user:user-1:watchlists');

			const response = await watchlistsPost(
				unauthenticatedEvent({
					locals,
					platform: { env: { WATCHLIST_KV: kv } },
					request: jsonRequest({ name: 'Another' })
				})
			);

			await expectApiError(response, 409, 'WATCHLIST_LIMIT_REACHED');
			expect(kv.puts).toBe(0);
			expect(await kv.get('user:user-1:watchlists')).toBe(before);
		}
	);

	it('POST /api/watchlists keeps name validation (400) ahead of capacity (409)', async () => {
		const kv = await seededKv(
			'user:user-1:watchlists',
			watchlistsDocument(MAX_WATCHLISTS_PER_USER)
		);

		const response = await watchlistsPost(
			unauthenticatedEvent({
				locals,
				platform: { env: { WATCHLIST_KV: kv } },
				request: jsonRequest({ name: '   ' })
			})
		);

		await expectApiError(response, 400, 'INVALID_WATCHLIST_NAME');
		expect(kv.puts).toBe(0);
	});

	it('GET /api/watchlists returns every Watchlist of a legacy over-limit document', async () => {
		const kv = await seededKv(
			'user:user-1:watchlists',
			watchlistsDocument(MAX_WATCHLISTS_PER_USER + 2)
		);

		const response = await watchlistsGet(
			unauthenticatedEvent({ locals, platform: { env: { WATCHLIST_KV: kv } } })
		);
		const body = (await response.json()) as { watchlists: unknown[] };

		expect(response.status).toBe(200);
		expect(body.watchlists).toHaveLength(MAX_WATCHLISTS_PER_USER + 2);
	});

	it('DELETE /api/watchlists/[id] still deletes at the limit', async () => {
		const kv = await seededKv(
			'user:user-1:watchlists',
			watchlistsDocument(MAX_WATCHLISTS_PER_USER)
		);

		const response = await watchlistDelete(
			unauthenticatedEvent({
				locals,
				params: { watchlistId: 'wl-1' },
				platform: { env: { WATCHLIST_KV: kv } }
			})
		);
		const body = (await response.json()) as { watchlists: unknown[] };

		expect(response.status).toBe(200);
		expect(body.watchlists).toHaveLength(MAX_WATCHLISTS_PER_USER - 1);
	});

	it('PUT /api/target-prices/[symbol] for a new symbol at the limit returns 409 TARGET_PRICE_LIMIT_REACHED without a write or provider request', async () => {
		const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network'));
		const kv = await seededKv(
			'user:user-1:target-prices',
			targetPricesDocument(MAX_TARGET_PRICES_PER_USER)
		);
		const before = await kv.get('user:user-1:target-prices');

		const response = await targetPricePut(
			unauthenticatedEvent({
				locals,
				params: { symbol: 'AAPL' },
				platform: { env: { WATCHLIST_KV: kv } },
				request: jsonRequest({ targetPrice: 100 })
			})
		);

		await expectApiError(response, 409, 'TARGET_PRICE_LIMIT_REACHED');
		expect(kv.puts).toBe(0);
		expect(await kv.get('user:user-1:target-prices')).toBe(before);
		expect(fetchSpy).not.toHaveBeenCalled();
	});

	it('PUT /api/target-prices/[symbol] keeps symbol and value validation (400) ahead of capacity (409)', async () => {
		const kv = await seededKv(
			'user:user-1:target-prices',
			targetPricesDocument(MAX_TARGET_PRICES_PER_USER)
		);
		const call = (symbol: string, targetPrice: number) =>
			targetPricePut(
				unauthenticatedEvent({
					locals,
					params: { symbol },
					platform: { env: { WATCHLIST_KV: kv } },
					request: jsonRequest({ targetPrice })
				})
			);

		await expectApiError(await call('SAP..DE', 100), 400, 'INVALID_SYMBOL');
		await expectApiError(await call('AAPL', 0), 400, 'INVALID_TARGET_PRICE');
		expect(kv.puts).toBe(0);
	});

	it('applies both limits per authenticated user', async () => {
		const kv = await seededKv(
			'user:user-1:watchlists',
			watchlistsDocument(MAX_WATCHLISTS_PER_USER)
		);

		const response = await watchlistsPost(
			unauthenticatedEvent({
				locals: { user: { id: 'user-2' } },
				platform: { env: { WATCHLIST_KV: kv } },
				request: jsonRequest({ name: 'First' })
			})
		);

		expect(response.status).toBe(200);
		expect(JSON.parse((await kv.get('user:user-1:watchlists')) as string).watchlists).toHaveLength(
			MAX_WATCHLISTS_PER_USER
		);
	});
});

/** KV double that fails the test if it is touched at all. */
class ForbiddenKv {
	calls = 0;
	async get(): Promise<string | null> {
		this.calls++;
		throw new Error('KV must not be touched');
	}
	async put(): Promise<void> {
		this.calls++;
		throw new Error('KV must not be touched');
	}
}

describe('Invalid authenticated identity (O13, real +server.ts handlers)', () => {
	const INVALID_IDS = [
		['empty', ''],
		['whitespace-only', '   '],
		['over-long (494 bytes)', 'a'.repeat(494)],
		['malformed Unicode', 'user-\ud800']
	];

	const routes: Array<[string, (event: ReturnType<typeof unauthenticatedEvent>) => unknown]> = [
		['GET /api/watchlists', (e) => watchlistsGet(e)],
		['POST /api/watchlists', (e) => watchlistsPost(e)],
		['PUT /api/watchlists/active', (e) => activePut(e)],
		['DELETE /api/watchlists/[id]', (e) => watchlistDelete(e)],
		['GET /api/watchlists/[id]', (e) => watchlistGet(e)],
		['POST /api/watchlists/[id]/stocks', (e) => stocksPost(e)],
		['DELETE /api/watchlists/[id]/stocks/[symbol]', (e) => stockDelete(e)],
		['POST /api/watchlists/[id]/investment-allocation', (e) => investmentAllocationPost(e)],
		['PUT /api/target-prices/[symbol]', (e) => targetPricePut(e)],
		['DELETE /api/target-prices/[symbol]', (e) => targetPriceDelete(e)]
	];

	for (const [idLabel, id] of INVALID_IDS) {
		it.each(routes)(
			`returns 401 for a %s with a ${idLabel} identity and never touches KV`,
			async (_route, call) => {
				const kv = new ForbiddenKv();
				const event = unauthenticatedEvent({
					locals: { user: { id } },
					platform: { env: { WATCHLIST_KV: kv } },
					params: { watchlistId: 'wl-1', symbol: 'AAPL' },
					request: jsonRequest({
						name: 'Main',
						watchlistId: 'wl-1',
						symbol: 'AAPL',
						targetPrice: 1,
						totalSavings: 1
					})
				});

				await expectApiError((await call(event)) as Response, 401, 'UNAUTHENTICATED');
				expect(kv.calls).toBe(0);
			}
		);
	}

	it('keeps two distinct accepted identities (case- and Unicode-distinct) isolated', async () => {
		const kv = new FakeKv();
		const ids = ['User', 'user', 'Zoë-用户-😀', 'a'.repeat(493)];
		for (const id of ids) {
			const response = await watchlistsPost(
				unauthenticatedEvent({
					locals: { user: { id } },
					platform: { env: { WATCHLIST_KV: kv } },
					request: jsonRequest({ name: `List of ${id.slice(0, 8)}` })
				})
			);
			expect(response.status).toBe(200);
		}

		for (const id of ids) {
			const stored = JSON.parse((await kv.get(`user:${id}:watchlists`)) as string);
			expect(stored.watchlists).toHaveLength(1);
			expect(stored.watchlists[0].name).toBe(`List of ${id.slice(0, 8)}`);
		}
	});
});

describe('Stock removal symbol boundary (O13/TASK-054, real +server.ts handler)', () => {
	const locals = { user: { id: 'user-1' } };

	async function seededKv(symbols: string[]) {
		const kv = new FakeKv();
		await kv.put(
			'user:user-1:watchlists',
			JSON.stringify({
				activeWatchlistId: 'wl-1',
				watchlists: [{ id: 'wl-1', name: 'Main', symbols }]
			})
		);
		return kv;
	}

	function removalEvent(symbol: string, kv: unknown) {
		return unauthenticatedEvent({
			locals,
			params: { watchlistId: 'wl-1', symbol },
			platform: kv === undefined ? undefined : { env: { WATCHLIST_KV: kv } }
		});
	}

	it.each([
		['empty', ''],
		['whitespace-only', '   '],
		['257 bytes', 'a'.repeat(257)],
		['over-long multibyte (260 bytes)', '😀'.repeat(65)],
		['1,025 raw bytes of padding', ' '.repeat(1020) + 'AAPLX'],
		['excess whitespace around a long symbol', ' '.repeat(1500) + 'AAPL'],
		['malformed Unicode', 'AA\ud800']
	])(
		'returns 400 INVALID_STOCK_SYMBOL for %s before any service, KV or provider work',
		async (_label, symbol) => {
			// platform undefined: reaching createApplicationServices would yield 500.
			await expectApiError(
				await stockDelete(removalEvent(symbol, undefined)),
				400,
				'INVALID_STOCK_SYMBOL'
			);

			const kv = new ForbiddenKv();
			await expectApiError(
				await stockDelete(removalEvent(symbol, kv)),
				400,
				'INVALID_STOCK_SYMBOL'
			);
			expect(kv.calls).toBe(0);
		}
	);

	it('removes a legacy lowercase symbol by exact match and returns the composed Watchlist', async () => {
		const kv = await seededKv(['aapl']);

		const response = await stockDelete(removalEvent('aapl', kv));

		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({ id: 'wl-1', stocks: [] });
		expect(
			JSON.parse((await kv.get('user:user-1:watchlists')) as string).watchlists[0].symbols
		).toEqual([]);
	});

	it('trims the path symbol before matching', async () => {
		const kv = await seededKv(['MSFT']);

		const response = await stockDelete(removalEvent('  MSFT  ', kv));

		expect(response.status).toBe(200);
	});

	it('does not uppercase: a case mismatch is SYMBOL_NOT_FOUND and removes nothing', async () => {
		const kv = await seededKv(['aapl']);

		await expectApiError(await stockDelete(removalEvent('AAPL', kv)), 404, 'SYMBOL_NOT_FOUND');

		expect(
			JSON.parse((await kv.get('user:user-1:watchlists')) as string).watchlists[0].symbols
		).toEqual(['aapl']);
	});

	it('removes a stored symbol at exactly 256 bytes (beyond the admission grammar)', async () => {
		const legacy = 'x'.repeat(256);
		const kv = await seededKv([legacy]);

		const response = await stockDelete(removalEvent(legacy, kv));

		expect(response.status).toBe(200);
	});

	it('accepts exactly 256 trimmed bytes with whitespace padding up to 1,024 raw bytes and reports absence as 404', async () => {
		const kv = await seededKv(['AAPL']);
		const symbol = ' '.repeat(384) + 'b'.repeat(256) + ' '.repeat(384);
		expect(new TextEncoder().encode(symbol).length).toBe(1024);

		await expectApiError(await stockDelete(removalEvent(symbol, kv)), 404, 'SYMBOL_NOT_FOUND');
	});

	it('returns 404 WATCHLIST_NOT_FOUND for a valid symbol in an unknown Watchlist', async () => {
		const kv = new FakeKv();

		await expectApiError(await stockDelete(removalEvent('AAPL', kv)), 404, 'WATCHLIST_NOT_FOUND');
	});

	it("does not touch another user's Watchlist containing the same symbol", async () => {
		const kv = await seededKv(['AAPL']);
		const other = JSON.stringify({
			activeWatchlistId: 'wl-1',
			watchlists: [{ id: 'wl-1', name: 'Other', symbols: ['AAPL'] }]
		});
		await kv.put('user:user-2:watchlists', other);

		const response = await stockDelete(removalEvent('AAPL', kv));

		expect(response.status).toBe(200);
		expect(await kv.get('user:user-2:watchlists')).toBe(other);
	});
});

describe('DELETE /api/watchlists/[id] (TASK-069, SDI-01, real +server.ts handlers, fake KV, no network)', () => {
	const KEY = 'user:user-1:watchlists';
	const PRICES_KEY = 'user:user-1:target-prices';

	class CountingKv extends FakeKv {
		puts = 0;
		gets = 0;
		failPuts = false;
		override async get(key: string): Promise<string | null> {
			this.gets++;
			return super.get(key);
		}
		override async put(key: string, value: string): Promise<void> {
			if (this.failPuts) {
				throw new Error('simulated KV write failure');
			}
			this.puts++;
			await super.put(key, value);
		}
	}

	const document = (activeWatchlistId: string | undefined) => ({
		activeWatchlistId,
		watchlists: [
			{ id: 'a', name: 'A', symbols: ['AAPL'] },
			{ id: 'b', name: 'B', symbols: ['MSFT'] },
			{ id: 'c', name: 'C', symbols: [] }
		]
	});

	async function seededKv(active: string | undefined = 'b'): Promise<CountingKv> {
		const kv = new CountingKv();
		await kv.put(KEY, JSON.stringify(document(active)));
		await kv.put(PRICES_KEY, JSON.stringify({ AAPL: 150, MSFT: 400 }));
		await kv.put(
			'user:user-2:watchlists',
			JSON.stringify({
				activeWatchlistId: 'foreign',
				watchlists: [{ id: 'foreign', name: 'Foreign', symbols: [] }]
			})
		);
		kv.puts = 0;
		return kv;
	}

	function remove(watchlistId: string, kv: unknown, userId = 'user-1') {
		return watchlistDelete(
			unauthenticatedEvent({
				locals: { user: { id: userId } },
				params: { watchlistId },
				platform: { env: { WATCHLIST_KV: kv } },
				request: new Request('https://example.test', { method: 'DELETE' })
			})
		);
	}

	it('exposes no DELETE handler on the obsolete /api/watchlists/active route (SvelteKit answers 405)', () => {
		expect('DELETE' in activeRouteModule).toBe(false);
		expect(Object.keys(activeRouteModule)).toEqual(['PUT']);
	});

	it('deletes the addressed Watchlist while another is active on the server (stale-tab scenario)', async () => {
		const kv = await seededKv('b');

		const response = await remove('a', kv);
		const body = (await response.json()) as { activeWatchlistId?: string; watchlists: unknown[] };

		expect(response.status).toBe(200);
		expect(body).toEqual({
			activeWatchlistId: 'b',
			watchlists: [
				{ id: 'b', name: 'B' },
				{ id: 'c', name: 'C' }
			]
		});
		const stored = JSON.parse((await kv.get(KEY)) as string);
		expect(stored.activeWatchlistId).toBe('b');
		expect(stored.watchlists).toEqual([
			{ id: 'b', name: 'B', symbols: ['MSFT'] },
			{ id: 'c', name: 'C', symbols: [] }
		]);
		expect(kv.puts).toBe(1);
	});

	it('selects the deterministic successor when the addressed Watchlist is the active one', async () => {
		const kv = await seededKv('b');

		const body = (await (await remove('b', kv)).json()) as { activeWatchlistId?: string };

		expect(body.activeWatchlistId).toBe('a');
	});

	it("keeps Target Prices and the other user's document untouched", async () => {
		const kv = await seededKv('b');
		const foreignBefore = await kv.get('user:user-2:watchlists');

		await remove('a', kv);

		expect(JSON.parse((await kv.get(PRICES_KEY)) as string)).toEqual({ AAPL: 150, MSFT: 400 });
		expect(await kv.get('user:user-2:watchlists')).toBe(foreignBefore);
	});

	it.each([
		['an unknown ID', 'zzz'],
		["another user's ID", 'foreign'],
		['the literal "active"', 'active']
	])('returns 404 WATCHLIST_NOT_FOUND for %s without a write', async (_label, id) => {
		const kv = await seededKv('b');
		const before = await kv.get(KEY);

		await expectApiError(await remove(id, kv), 404, 'WATCHLIST_NOT_FOUND');
		expect(kv.puts).toBe(0);
		expect(await kv.get(KEY)).toBe(before);
	});

	it('returns 400 INVALID_REQUEST for an over-long ID before any KV access', async () => {
		const kv = await seededKv('b');
		kv.gets = 0;

		await expectApiError(await remove('a'.repeat(65), kv), 400, 'INVALID_REQUEST');
		expect(kv.gets).toBe(0);
		expect(kv.puts).toBe(0);
	});

	it('returns 500 PERSISTENCE_ERROR, not success, when the write fails', async () => {
		const kv = await seededKv('b');
		const before = await kv.get(KEY);
		kv.failPuts = true;

		await expectApiError(await remove('a', kv), 500, 'PERSISTENCE_ERROR');
		expect(await kv.get(KEY)).toBe(before);
	});
});

describe('DELETE /api/target-prices/[symbol] (TASK-068, real +server.ts handlers, fake KV, no network)', () => {
	const locals = { user: { id: 'user-1' } };
	const KEY = 'user:user-1:target-prices';

	class CountingKv extends FakeKv {
		puts = 0;
		failPuts = false;
		override async put(key: string, value: string): Promise<void> {
			if (this.failPuts) {
				throw new Error('simulated KV write failure');
			}
			this.puts++;
			await super.put(key, value);
		}
	}

	async function seededKv(documents: Record<string, unknown>): Promise<CountingKv> {
		const kv = new CountingKv();
		for (const [key, value] of Object.entries(documents)) {
			await kv.put(key, JSON.stringify(value));
		}
		kv.puts = 0;
		return kv;
	}

	function targetPricesDocument(count: number) {
		return Object.fromEntries(Array.from({ length: count }, (_, index) => [`S${index + 1}`, 10]));
	}

	function clear(symbol: string, kv: unknown, overrides: Record<string, unknown> = {}) {
		return targetPriceDelete(
			unauthenticatedEvent({
				locals,
				params: { symbol },
				platform: kv === undefined ? undefined : { env: { WATCHLIST_KV: kv } },
				request: new Request('https://example.test', { method: 'DELETE' }),
				...overrides
			})
		);
	}

	function put(symbol: string, targetPrice: number, kv: unknown) {
		return targetPricePut(
			unauthenticatedEvent({
				locals,
				params: { symbol },
				platform: { env: { WATCHLIST_KV: kv } },
				request: jsonRequest({ targetPrice })
			})
		);
	}

	async function storedKeys(kv: FakeKv, key = KEY): Promise<string[]> {
		return Object.keys(JSON.parse((await kv.get(key)) as string));
	}

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('removes only the requested entry, returns { symbol, warnings: [] } and makes no provider request', async () => {
		const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network'));
		const kv = await seededKv({ [KEY]: { AAPL: 180, MSFT: 410.5 } });

		const response = await clear('aapl', kv);

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ symbol: 'AAPL', warnings: [] });
		expect(await kv.get(KEY)).toBe('{"MSFT":410.5}');
		expect(kv.puts).toBe(1);
		expect(fetchSpy).not.toHaveBeenCalled();
	});

	it('is idempotent: repeating the clear succeeds without another write', async () => {
		const kv = await seededKv({ [KEY]: { AAPL: 180 } });

		expect((await clear('AAPL', kv)).status).toBe(200);
		const repeated = await clear('AAPL', kv);

		expect(repeated.status).toBe(200);
		expect(await repeated.json()).toEqual({ symbol: 'AAPL', warnings: [] });
		expect(kv.puts).toBe(1);
		expect(await kv.get(KEY)).toBe('{}');
	});

	it('clears a price for a symbol that is in no Watchlist', async () => {
		const kv = await seededKv({
			[KEY]: { 'SAP.DE': 150 },
			'user:user-1:watchlists': { watchlists: [] }
		});

		expect((await clear('SAP.DE', kv)).status).toBe(200);
		expect(await kv.get(KEY)).toBe('{}');
	});

	it.each([
		['syntactically invalid', 'SAP..DE'],
		['over-length', 'A'.repeat(21)],
		['whitespace-only', '   ']
	])('returns 400 INVALID_SYMBOL for a %s symbol without a write', async (_label, symbol) => {
		const kv = await seededKv({ [KEY]: { AAPL: 180 } });

		await expectApiError(await clear(symbol, kv), 400, 'INVALID_SYMBOL');
		expect(kv.puts).toBe(0);
		expect(await kv.get(KEY)).toBe('{"AAPL":180}');
	});

	it('scopes the clear to the authenticated user, ignoring a client-supplied userId', async () => {
		const kv = await seededKv({
			[KEY]: { AAPL: 180 },
			'user:user-2:target-prices': { AAPL: 250 }
		});

		const response = await clear('AAPL', kv, {
			request: new Request('https://example.test/?userId=user-2', {
				method: 'DELETE',
				body: JSON.stringify({ userId: 'user-2' })
			})
		});

		expect(response.status).toBe(200);
		expect(await kv.get(KEY)).toBe('{}');
		expect(await kv.get('user:user-2:target-prices')).toBe('{"AAPL":250}');
	});

	it('maps a KV write failure to 500 PERSISTENCE_ERROR and keeps the entry', async () => {
		const kv = await seededKv({ [KEY]: { AAPL: 180 } });
		kv.failPuts = true;

		await expectApiError(await clear('AAPL', kv), 500, 'PERSISTENCE_ERROR');
		expect(await kv.get(KEY)).toBe('{"AAPL":180}');
	});

	it('fails closed with 500 when the KV binding is missing', async () => {
		await expectApiError(await clear('AAPL', undefined), 500, 'INTERNAL_ERROR');
	});

	it('releases one slot at the limit: a new entry is rejected before and admitted after the clear', async () => {
		vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network'));
		const kv = await seededKv({ [KEY]: targetPricesDocument(MAX_TARGET_PRICES_PER_USER) });

		await expectApiError(await put('AAPL', 100, kv), 409, 'TARGET_PRICE_LIMIT_REACHED');
		expect((await clear('S1', kv)).status).toBe(200);
		expect(await storedKeys(kv)).toHaveLength(MAX_TARGET_PRICES_PER_USER - 1);

		// The quote lookup fails (no network), so the save succeeds with a warning.
		expect((await put('AAPL', 100, kv)).status).toBe(200);
		const keys = await storedKeys(kv);
		expect(keys).toHaveLength(MAX_TARGET_PRICES_PER_USER);
		expect(keys).toContain('AAPL');
		expect(keys).not.toContain('S1');
		await expectApiError(await put('MSFT', 100, kv), 409, 'TARGET_PRICE_LIMIT_REACHED');
	});

	it('clears entries of a legacy over-limit document; a new entry is admitted only below the limit', async () => {
		vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network'));
		const kv = await seededKv({ [KEY]: targetPricesDocument(MAX_TARGET_PRICES_PER_USER + 1) });

		expect((await clear('S1', kv)).status).toBe(200);
		expect(await storedKeys(kv)).toHaveLength(MAX_TARGET_PRICES_PER_USER);
		await expectApiError(await put('AAPL', 100, kv), 409, 'TARGET_PRICE_LIMIT_REACHED');

		expect((await clear('S2', kv)).status).toBe(200);
		expect((await put('AAPL', 100, kv)).status).toBe(200);
		expect(await storedKeys(kv)).toHaveLength(MAX_TARGET_PRICES_PER_USER);
	});

	it('keeps PUT validation unchanged: zero is INVALID_TARGET_PRICE and never clears', async () => {
		const kv = await seededKv({ [KEY]: { AAPL: 180 } });

		await expectApiError(await put('AAPL', 0, kv), 400, 'INVALID_TARGET_PRICE');
		await expectApiError(await put('AAPL', -1, kv), 400, 'INVALID_TARGET_PRICE');
		expect(kv.puts).toBe(0);
		expect(await kv.get(KEY)).toBe('{"AAPL":180}');
	});
});
