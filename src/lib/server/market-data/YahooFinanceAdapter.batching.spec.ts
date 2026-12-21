import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
	DiagnosticContext,
	DiagnosticEventName,
	DiagnosticLogger
} from '../diagnostics/DiagnosticLogger';
import {
	MarketDataProviderError,
	type MarketDataBatchResult,
	type MarketDataProvider
} from './MarketDataProvider';
import {
	partitionSymbols,
	YAHOO_REQUEST_BOUNDS,
	YahooFinanceAdapter,
	type YahooQuoteClient,
	type YahooQuoteRequestOptions,
	type YahooRequestBounds
} from './YahooFinanceAdapter';

/**
 * TASK-074: bounded, partial-failure-tolerant batch retrieval. Every test is
 * deterministic: a controlled fake client (deferred responses, recorded
 * signals), fake timers for timeouts and the deadline, no network.
 */

const FIXED_URL_BYTES =
	'https://query2.finance.yahoo.com/v7/finance/quote?symbols='.length + '&crumb='.length + 64;

class FakeDiagnosticLogger implements DiagnosticLogger {
	warnCalls: { event: DiagnosticEventName; context: DiagnosticContext }[] = [];
	errorCalls: { event: DiagnosticEventName; context: DiagnosticContext }[] = [];
	warn(event: DiagnosticEventName, context: DiagnosticContext): void {
		this.warnCalls.push({ event, context });
	}
	error(event: DiagnosticEventName, context: DiagnosticContext): void {
		this.errorCalls.push({ event, context });
	}
}

interface Deferred<T> {
	promise: Promise<T>;
	resolve(value: T): void;
	reject(error: unknown): void;
}

function deferred<T>(): Deferred<T> {
	let resolve!: (value: T) => void;
	let reject!: (error: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

interface RecordedCall {
	symbols: string[];
	signal: AbortSignal;
	response: Deferred<unknown>;
	settled: boolean;
}

/**
 * Records each batch call; the test settles it explicitly. Like real `fetch`,
 * a call rejects with the signal's reason when its signal aborts.
 */
class ControlledClient {
	readonly calls: RecordedCall[] = [];
	inFlight = 0;
	maxInFlight = 0;

	readonly client: YahooQuoteClient = {
		quote: ((
			query: string | string[],
			_queryOptions: undefined,
			options: YahooQuoteRequestOptions
		) => {
			const signal = options.fetchOptions.signal as AbortSignal;
			const call: RecordedCall = {
				symbols: typeof query === 'string' ? [query] : [...query],
				signal,
				response: deferred<unknown>(),
				settled: false
			};
			this.calls.push(call);
			this.inFlight++;
			this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
			signal.addEventListener('abort', () => call.response.reject(signal.reason), { once: true });
			const done = () => {
				if (!call.settled) {
					call.settled = true;
					this.inFlight--;
				}
			};
			call.response.promise.then(done, done);
			return call.response.promise;
		}) as YahooQuoteClient['quote']
	};

	/** Answers call `index` with one quote per requested symbol, in reverse order. */
	answer(index: number, transform: (symbols: string[]) => unknown[] = quotesFor): void {
		const call = this.calls[index];
		call.response.resolve(transform([...call.symbols].reverse()));
	}

	fail(index: number, error: unknown = new Error('HTTP 500')): void {
		this.calls[index].response.reject(error);
	}
}

function quoteFor(symbol: string) {
	return {
		symbol,
		regularMarketPrice: priceOf(symbol),
		currency: 'USD',
		longName: `Name ${symbol}`
	};
}

function quotesFor(symbols: string[]) {
	return symbols.map(quoteFor);
}

/** A deterministic, symbol-specific price, so misattribution is detectable. */
function priceOf(symbol: string): number {
	let hash = 0;
	for (const char of symbol) {
		hash = (hash * 31 + char.charCodeAt(0)) % 100_000;
	}
	return hash + 1;
}

function symbols(count: number, length = 0, prefix = 'S'): string[] {
	return Array.from({ length: count }, (_, index) => {
		const base = `${prefix}${index}`;
		return length > base.length ? base + 'X'.repeat(length - base.length) : base;
	});
}

/** An automatically answering client that tracks concurrency and calls. */
function autoClient(
	respond: (symbols: string[], callIndex: number) => unknown[] | Error = quotesFor
) {
	const controlled = new ControlledClient();
	const client: YahooQuoteClient = {
		quote: ((
			query: string | string[],
			queryOptions: undefined,
			options: YahooQuoteRequestOptions
		) => {
			const promise = controlled.client.quote(query as string[], queryOptions, options);
			const index = controlled.calls.length - 1;
			queueMicrotask(() => {
				const call = controlled.calls[index];
				const result = respond([...call.symbols].reverse(), index);
				if (result instanceof Error) {
					call.response.reject(result);
				} else {
					call.response.resolve(result);
				}
			});
			return promise;
		}) as YahooQuoteClient['quote']
	};
	return { controlled, client };
}

async function flush(): Promise<void> {
	for (let i = 0; i < 20; i++) {
		await Promise.resolve();
	}
}

afterEach(() => {
	vi.useRealTimers();
});

describe('partitionSymbols', () => {
	const bounds = YAHOO_REQUEST_BOUNDS;

	it('keeps a small Watchlist in one request, in first-occurrence order', () => {
		expect(partitionSymbols(['AAPL', 'SAP.DE', 'AAPL', 'TOM.OL'], bounds)).toEqual({
			requests: [['AAPL', 'SAP.DE', 'TOM.OL']],
			oversized: []
		});
	});

	it('splits exactly at the symbol-count boundary', () => {
		const exact = partitionSymbols(symbols(200), bounds);
		expect(exact.requests.map((request) => request.length)).toEqual([200]);

		const onePast = partitionSymbols(symbols(201), bounds);
		expect(onePast.requests.map((request) => request.length)).toEqual([200, 1]);
	});

	it('splits 1,000 symbols into five requests without dropping or duplicating any', () => {
		const input = symbols(1_000);
		const { requests, oversized } = partitionSymbols(input, bounds);

		expect(requests).toHaveLength(5);
		expect(requests.flat()).toEqual(input);
		expect(oversized).toEqual([]);
	});

	it('bounds 1,000 maximum-length (20-character) symbols by count; every URL stays within the budget', () => {
		const input = symbols(1_000, 20);
		const { requests } = partitionSymbols(input, bounds);

		expect(requests).toHaveLength(5);
		expect(requests.flat()).toEqual(input);
		for (const request of requests) {
			const encoded = new URLSearchParams({ symbols: request.join(',') }).toString().length;
			expect(FIXED_URL_BYTES - 'symbols='.length + encoded).toBeLessThanOrEqual(bounds.maxUrlBytes);
		}
	});

	it('splits by encoded URL size, counting separators and escaping, before the count limit', () => {
		// 100 characters that each encode to three bytes (`^` → `%5E`).
		const wide = Array.from(
			{ length: 30 },
			(_, index) => `${index}`.padStart(3, '0') + '^'.repeat(97)
		);
		const { requests } = partitionSymbols(wide, bounds);

		expect(requests.length).toBeGreaterThan(1);
		expect(requests.flat()).toEqual(wide);
		for (const request of requests) {
			const url =
				'https://query2.finance.yahoo.com/v7/finance/quote?' +
				new URLSearchParams({ symbols: request.join(','), crumb: 'c'.repeat(64) }).toString();
			expect(url.length).toBeLessThanOrEqual(bounds.maxUrlBytes);
		}
		// The split is tight: one more symbol would not have fitted.
		const first = requests[0];
		const withNext = [...first, requests[1][0]];
		const tooLong =
			'https://query2.finance.yahoo.com/v7/finance/quote?' +
			new URLSearchParams({ symbols: withNext.join(','), crumb: 'c'.repeat(64) }).toString();
		expect(tooLong.length).toBeGreaterThan(bounds.maxUrlBytes);
	});

	it('fills a request up to the exact byte budget', () => {
		const tight = { maxSymbolsPerRequest: 1_000, maxUrlBytes: FIXED_URL_BYTES + 4 + 3 + 4 };
		expect(partitionSymbols(['AAAA', 'BBBB', 'CCCC'], tight).requests).toEqual([
			['AAAA', 'BBBB'],
			['CCCC']
		]);
	});

	it('never requests a symbol that cannot fit alone, and terminates', () => {
		const huge = 'X'.repeat(bounds.maxUrlBytes);
		const { requests, oversized } = partitionSymbols(['AAPL', huge, 'MSFT'], bounds);

		expect(requests).toEqual([['AAPL', 'MSFT']]);
		expect(oversized).toEqual([huge]);
	});

	it('is deterministic', () => {
		const input = [...symbols(450, 12), ...symbols(10, 3)];
		expect(partitionSymbols(input, bounds)).toEqual(partitionSymbols(input, bounds));
	});
});

describe('YahooFinanceAdapter.getQuotes — request bounds', () => {
	it('makes no request for an empty Watchlist', async () => {
		const { controlled, client } = autoClient();
		const result = await new YahooFinanceAdapter(client).getQuotes([]);

		expect(result).toEqual({ found: [], missing: [], failed: [] });
		expect(controlled.calls).toHaveLength(0);
	});

	it('keeps a single symbol and a small Watchlist on one request', async () => {
		for (const input of [['AAPL'], symbols(25), symbols(200)]) {
			const { controlled, client } = autoClient();
			const result = await new YahooFinanceAdapter(client).getQuotes(input);

			expect(controlled.calls).toHaveLength(1);
			expect(controlled.calls[0].symbols).toEqual(input);
			expect(result.found.map((quote) => quote.symbol).sort()).toEqual([...input].sort());
			expect(result.missing).toEqual([]);
			expect(result.failed).toEqual([]);
		}
	});

	it('requests a duplicated symbol once and keeps the existing missing semantics for duplicates', async () => {
		const { controlled, client } = autoClient((requested) =>
			quotesFor(requested.filter((symbol) => symbol !== 'GONE'))
		);
		const result = await new YahooFinanceAdapter(client).getQuotes([
			'AAPL',
			'GONE',
			'AAPL',
			'GONE'
		]);

		expect(controlled.calls.map((call) => call.symbols)).toEqual([['AAPL', 'GONE']]);
		expect(result.found.map((quote) => quote.symbol)).toEqual(['AAPL']);
		expect(result.missing).toEqual(['GONE', 'GONE']);
		expect(result.failed).toEqual([]);
	});

	it('retrieves 1,000 symbols in five requests, at most two in flight, the first alone', async () => {
		const controlled = new ControlledClient();
		const adapter = new YahooFinanceAdapter(controlled.client);
		const input = symbols(1_000);

		const pending = adapter.getQuotes(input);
		await flush();
		expect(controlled.calls).toHaveLength(1); // the first request runs alone
		controlled.answer(0);
		await flush();
		expect(controlled.calls).toHaveLength(3);
		expect(controlled.inFlight).toBe(2);
		controlled.answer(2); // out-of-order completion
		await flush();
		expect(controlled.calls).toHaveLength(4);
		controlled.answer(3);
		controlled.answer(1);
		await flush();
		expect(controlled.calls).toHaveLength(5);
		controlled.answer(4);
		const result = await pending;

		expect(controlled.maxInFlight).toBe(2);
		expect(controlled.calls.flatMap((call) => call.symbols)).toEqual(input);
		expect(result.found).toHaveLength(1_000);
		expect(result.missing).toEqual([]);
		expect(result.failed).toEqual([]);
		for (const quote of result.found) {
			expect(quote.price).toBe(priceOf(quote.symbol));
		}
	});

	it('caps the requests per call; symbols beyond the cap are reported as failed, never silently dropped', async () => {
		const { controlled, client } = autoClient();
		const logger = new FakeDiagnosticLogger();
		const input = symbols(2_050);

		const result = await new YahooFinanceAdapter(client, logger).getQuotes(input);

		expect(controlled.calls).toHaveLength(YAHOO_REQUEST_BOUNDS.maxRequestsPerBatch);
		expect(result.found).toHaveLength(2_000);
		expect(result.failed).toEqual(input.slice(2_000));
		expect(result.missing).toEqual(input.slice(2_000));
		expect(logger.warnCalls).toEqual([
			{
				event: 'market_data_request_skipped',
				context: {
					provider: 'yahoo-finance',
					operation: 'getQuotes',
					reason: 'request_budget_exhausted',
					symbolCount: 50
				}
			}
		]);
	});

	it('reports a symbol too long for any request as missing (not failed) without requesting it', async () => {
		const { controlled, client } = autoClient();
		const logger = new FakeDiagnosticLogger();
		const huge = 'L'.repeat(YAHOO_REQUEST_BOUNDS.maxUrlBytes);

		const result = await new YahooFinanceAdapter(client, logger).getQuotes(['AAPL', huge]);

		expect(controlled.calls.map((call) => call.symbols)).toEqual([['AAPL']]);
		expect(result.missing).toEqual([huge]);
		expect(result.failed).toEqual([]);
		expect(logger.warnCalls[0]).toEqual({
			event: 'market_data_request_skipped',
			context: {
				provider: 'yahoo-finance',
				operation: 'getQuotes',
				reason: 'symbol_exceeds_url_budget',
				symbolCount: 1
			}
		});
	});

	it('makes no request when the only symbol is oversized', async () => {
		const { controlled, client } = autoClient();
		const huge = 'L'.repeat(YAHOO_REQUEST_BOUNDS.maxUrlBytes);

		const result = await new YahooFinanceAdapter(client).getQuotes([huge]);

		expect(controlled.calls).toHaveLength(0);
		expect(result).toEqual({ found: [], missing: [huge], failed: [] });
	});
});

describe('YahooFinanceAdapter.getQuotes — partial failure and identity', () => {
	it('throws, as before, when the first request fails, and starts no further request', async () => {
		const { controlled, client } = autoClient(() => new Error('HTTP 429'));
		const logger = new FakeDiagnosticLogger();

		await expect(new YahooFinanceAdapter(client, logger).getQuotes(symbols(1_000))).rejects.toThrow(
			MarketDataProviderError
		);
		expect(controlled.calls).toHaveLength(1);
		expect(logger.errorCalls).toEqual([
			{
				event: 'market_data_provider_failure',
				context: {
					provider: 'yahoo-finance',
					operation: 'getQuotes',
					symbolCount: 200,
					errorCategory: 'Error',
					errorMessage: 'HTTP 429'
				}
			}
		]);
	});

	it('keeps every successful request when a later one fails', async () => {
		const input = symbols(1_000);
		const { client } = autoClient((requested, index) =>
			index === 2 ? new Error('HTTP 502') : quotesFor(requested)
		);
		const logger = new FakeDiagnosticLogger();

		const result = await new YahooFinanceAdapter(client, logger).getQuotes(input);
		const failedRequest = input.slice(400, 600);

		expect(result.found.map((quote) => quote.symbol).sort()).toEqual(
			input.filter((symbol) => !failedRequest.includes(symbol)).sort()
		);
		expect(result.failed).toEqual(failedRequest);
		expect(result.missing).toEqual(failedRequest);
		expect(logger.errorCalls).toEqual([
			{
				event: 'market_data_provider_failure',
				context: {
					provider: 'yahoo-finance',
					operation: 'getQuotes',
					symbolCount: 200,
					errorCategory: 'Error',
					errorMessage: 'HTTP 502'
				}
			}
		]);
	});

	it('treats a malformed (non-list) response as a failed request', async () => {
		const input = symbols(400);
		const { client } = autoClient((requested, index) =>
			index === 1 ? ({ unexpected: true } as unknown as unknown[]) : quotesFor(requested)
		);

		const result = await new YahooFinanceAdapter(client).getQuotes(input);

		expect(result.found).toHaveLength(200);
		expect(result.failed).toEqual(input.slice(200));
	});

	it('ignores unexpected, foreign-request and malformed entries; never misattributes', async () => {
		const input = symbols(400);
		const { client } = autoClient((requested, index) => {
			const quotes: unknown[] = quotesFor(requested.filter((symbol) => symbol !== input[5]));
			if (index === 0) {
				// A quote for a symbol of the other request, with a wrong price.
				quotes.push({ ...quoteFor(input[300]), regularMarketPrice: -1 });
				quotes.push({ symbol: 'NOT-REQUESTED', regularMarketPrice: 1 });
				quotes.push(null, 42, { regularMarketPrice: 7 }, { symbol: 123 });
			}
			return quotes;
		});

		const result = await new YahooFinanceAdapter(client).getQuotes(input);

		expect(result.found).toHaveLength(399);
		expect(result.found.some((quote) => quote.symbol === 'NOT-REQUESTED')).toBe(false);
		for (const quote of result.found) {
			expect(quote.price).toBe(priceOf(quote.symbol));
		}
		expect(result.missing).toEqual([input[5]]);
		expect(result.failed).toEqual([]);
	});

	it('returns found data by request order, independent of completion order', async () => {
		const controlled = new ControlledClient();
		const pending = new YahooFinanceAdapter(controlled.client).getQuotes(symbols(600));
		await flush();
		controlled.answer(0);
		await flush();
		controlled.answer(2);
		await flush();
		controlled.answer(1);
		const result = await pending;

		const firstOf = (from: number) =>
			result.found.findIndex((quote) => quote.symbol === `S${from}`);
		expect(firstOf(0)).toBeLessThan(firstOf(200));
		expect(firstOf(200)).toBeLessThan(firstOf(400));
	});
});

describe('YahooFinanceAdapter — timeouts and the deadline', () => {
	const bounds: YahooRequestBounds = YAHOO_REQUEST_BOUNDS;

	it('cancels a hung single-batch request at the request timeout and fails as a provider error', async () => {
		vi.useFakeTimers();
		const controlled = new ControlledClient();
		const logger = new FakeDiagnosticLogger();
		const pending = new YahooFinanceAdapter(controlled.client, logger).getQuotes(['AAPL']);
		const assertion = expect(pending).rejects.toThrow(MarketDataProviderError);

		await vi.advanceTimersByTimeAsync(bounds.requestTimeoutMs - 1);
		expect(controlled.calls[0].signal.aborted).toBe(false);
		await vi.advanceTimersByTimeAsync(1);
		await assertion;

		expect(controlled.calls[0].signal.aborted).toBe(true);
		expect(controlled.calls[0].signal.reason).toMatchObject({ name: 'TimeoutError' });
		expect(logger.errorCalls[0].context).toMatchObject({
			operation: 'getQuotes',
			errorCategory: 'TimeoutError'
		});
		expect(vi.getTimerCount()).toBe(0);
	});

	it('returns at the timeout even if the transport ignores the signal', async () => {
		vi.useFakeTimers();
		const never: YahooQuoteClient = {
			quote: (() => new Promise<never>(() => {})) as YahooQuoteClient['quote']
		};
		const pending = new YahooFinanceAdapter(never).getQuote('AAPL');
		const assertion = expect(pending).rejects.toThrow(MarketDataProviderError);

		await vi.advanceTimersByTimeAsync(bounds.requestTimeoutMs);
		await assertion;
		expect(vi.getTimerCount()).toBe(0);
	});

	it('applies the request timeout to getQuote and resolveSymbol', async () => {
		vi.useFakeTimers();
		for (const call of [
			(adapter: YahooFinanceAdapter) => adapter.getQuote('AAPL'),
			(adapter: YahooFinanceAdapter) => adapter.resolveSymbol('AAPL')
		]) {
			const controlled = new ControlledClient();
			const pending = call(new YahooFinanceAdapter(controlled.client));
			const assertion = expect(pending).rejects.toThrow(MarketDataProviderError);
			await vi.advanceTimersByTimeAsync(bounds.requestTimeoutMs);
			await assertion;
			expect(controlled.calls[0].signal.aborted).toBe(true);
		}
	});

	it('keeps completed requests, cancels the in-flight ones and starts nothing after the deadline', async () => {
		vi.useFakeTimers();
		const controlled = new ControlledClient();
		const logger = new FakeDiagnosticLogger();
		// A legacy over-limit Watchlist: 1,400 symbols, seven requests.
		const input = symbols(1_400);
		const pending = new YahooFinanceAdapter(controlled.client, logger).getQuotes(input);

		await vi.advanceTimersByTimeAsync(4_900);
		controlled.answer(0); // requests 1 and 2 start at 4.9 s
		await vi.advanceTimersByTimeAsync(4_800);
		controlled.answer(1);
		controlled.answer(2); // requests 3 and 4 start at 9.7 s
		await flush();
		expect(controlled.calls).toHaveLength(5);
		await vi.advanceTimersByTimeAsync(300); // the deadline expires at 10 s
		const result = await pending;

		expect(controlled.calls).toHaveLength(5);
		expect(controlled.calls[3].signal.aborted).toBe(true);
		expect(controlled.calls[4].signal.aborted).toBe(true);
		expect(controlled.calls[3].signal.reason).toMatchObject({
			name: 'TimeoutError',
			message: expect.stringContaining('Batch deadline')
		});
		expect(result.found).toHaveLength(600);
		expect(result.failed).toEqual(input.slice(600));
		expect(result.missing).toEqual(input.slice(600));
		expect(logger.warnCalls).toEqual([
			{
				event: 'market_data_request_skipped',
				context: {
					provider: 'yahoo-finance',
					operation: 'getQuotes',
					reason: 'deadline_exceeded',
					symbolCount: 400
				}
			}
		]);
		expect(logger.errorCalls.map((call) => call.context.errorCategory)).toEqual([
			'TimeoutError',
			'TimeoutError'
		]);

		// Nothing is started later, and no timer is left behind.
		await vi.advanceTimersByTimeAsync(60_000);
		expect(controlled.calls).toHaveLength(5);
		expect(vi.getTimerCount()).toBe(0);
	});

	it('does not start the first request once the deadline has passed it by its own timeout', async () => {
		vi.useFakeTimers();
		const controlled = new ControlledClient();
		const adapter = new YahooFinanceAdapter(controlled.client, undefined, {
			...bounds,
			requestTimeoutMs: 20_000
		});
		const pending = adapter.getQuotes(symbols(600));
		const assertion = expect(pending).rejects.toThrow(MarketDataProviderError);

		await vi.advanceTimersByTimeAsync(bounds.batchDeadlineMs);
		await assertion;
		expect(controlled.calls).toHaveLength(1);
		expect(controlled.calls[0].signal.aborted).toBe(true);
	});
});

/**
 * Negative controls: the checks below are run against deliberately wrong
 * implementations to show that they detect unbounded fan-out and positional
 * merging. They are not alternatives to the adapter.
 */
describe('negative controls', () => {
	async function observe(makeProvider: (client: YahooQuoteClient) => MarketDataProvider) {
		const input = symbols(1_000);
		const { controlled, client } = autoClient((requested) =>
			// Response order differs from request order, and one symbol is absent.
			quotesFor(requested.filter((symbol) => symbol !== 'S7'))
		);
		const result = await makeProvider(client).getQuotes(input);
		const violations: string[] = [];
		if (controlled.maxInFlight > YAHOO_REQUEST_BOUNDS.maxConcurrentRequests) {
			violations.push('unbounded concurrency');
		}
		if (
			controlled.calls.some(
				(call) => call.symbols.length > YAHOO_REQUEST_BOUNDS.maxSymbolsPerRequest
			)
		) {
			violations.push('oversized request');
		}
		if (result.found.some((quote) => quote.price !== priceOf(quote.symbol))) {
			violations.push('misattributed data');
		}
		if (!result.missing.includes('S7')) {
			violations.push('missing symbol not reported');
		}
		return violations;
	}

	/** Splits correctly but sends every request at once (unbounded `Promise.all`). */
	function unboundedProvider(client: YahooQuoteClient): MarketDataProvider {
		return {
			async getQuotes(input: string[]): Promise<MarketDataBatchResult> {
				const requests = partitionSymbols(input, YAHOO_REQUEST_BOUNDS).requests;
				const signal = new AbortController().signal;
				const responses = await Promise.all(
					requests.map((request) => client.quote(request, undefined, { fetchOptions: { signal } }))
				);
				const found = responses
					.flat()
					.map((quote) => ({ symbol: quote.symbol, price: quote.regularMarketPrice }));
				const foundSymbols = new Set(found.map((quote) => quote.symbol));
				return { found, missing: input.filter((symbol) => !foundSymbols.has(symbol)) };
			},
			getQuote: async () => undefined,
			resolveSymbol: async () => undefined
		};
	}

	/** Sends one request at a time but merges by response position. */
	function positionalProvider(client: YahooQuoteClient): MarketDataProvider {
		return {
			async getQuotes(input: string[]): Promise<MarketDataBatchResult> {
				const found = [];
				const signal = new AbortController().signal;
				for (const request of partitionSymbols(input, YAHOO_REQUEST_BOUNDS).requests) {
					const quotes = await client.quote(request, undefined, { fetchOptions: { signal } });
					found.push(
						...quotes.map((quote, index) => ({
							symbol: request[index],
							price: quote.regularMarketPrice
						}))
					);
				}
				const foundSymbols = new Set(found.map((quote) => quote.symbol));
				return { found, missing: input.filter((symbol) => !foundSymbols.has(symbol)) };
			},
			getQuote: async () => undefined,
			resolveSymbol: async () => undefined
		};
	}

	it('the adapter passes every check', async () => {
		expect(await observe((client) => new YahooFinanceAdapter(client))).toEqual([]);
	});

	it('detects unbounded concurrency', async () => {
		expect(await observe(unboundedProvider)).toContain('unbounded concurrency');
	});

	it('detects positional merging', async () => {
		expect(await observe(positionalProvider)).toEqual(
			expect.arrayContaining(['misattributed data', 'missing symbol not reported'])
		);
	});
});
