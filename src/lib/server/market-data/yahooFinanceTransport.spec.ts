import { afterEach, describe, expect, it, vi } from 'vitest';
import YahooFinance from 'yahoo-finance2';
import { ExtendedCookieJar } from 'yahoo-finance2/lib/cookieJar';
import { MarketDataProviderError } from './MarketDataProvider';
import {
	toYahooQuoteClient,
	YAHOO_REQUEST_BOUNDS,
	YahooFinanceAdapter
} from './YahooFinanceAdapter';

/**
 * TASK-074: the adapter driven through the real, installed yahoo-finance2
 * against a fake `fetch` that imitates Yahoo's cookie page, crumb endpoint and
 * quote endpoint with synthetic data. No network. Verifies what the adapter's
 * bounds rely on inside the library: the signal reaches every `fetch` the
 * library makes, aborting cancels the transport call, the library does not
 * retry, and the URLs it builds stay within the budget.
 */

interface FetchRecord {
	url: string;
	kind: 'cookie' | 'crumb' | 'quote' | 'other';
	signal: AbortSignal | undefined;
	aborted: boolean;
}

const SYNTHETIC_CRUMB = 'SyntheticCrumb01';

function kindOf(url: string): FetchRecord['kind'] {
	if (url.startsWith('https://finance.yahoo.com/quote/')) return 'cookie';
	if (url.startsWith('https://query1.finance.yahoo.com/v1/test/getcrumb')) return 'crumb';
	if (url.startsWith('https://query2.finance.yahoo.com/v7/finance/quote?')) return 'quote';
	return 'other';
}

function syntheticQuote(symbol: string) {
	return {
		symbol,
		language: 'en-US',
		region: 'US',
		quoteType: 'EQUITY',
		triggerable: true,
		marketState: 'REGULAR',
		tradeable: false,
		exchange: 'NMS',
		exchangeTimezoneName: 'America/New_York',
		exchangeTimezoneShortName: 'EST',
		gmtOffSetMilliseconds: -18_000_000,
		market: 'us_market',
		esgPopulated: false,
		sourceInterval: 15,
		exchangeDataDelayedBy: 0,
		fullExchangeName: 'NasdaqGS',
		currency: 'USD',
		regularMarketPrice: 100,
		longName: `Synthetic ${symbol}`
	};
}

interface FakeYahooOptions {
	/** Quote requests whose response never arrives (by quote-request index). */
	hangQuote?: (index: number) => boolean;
	/** Quote requests answered with an HTTP error. */
	failQuote?: (index: number) => number | undefined;
}

function fakeYahoo(options: FakeYahooOptions = {}) {
	const records: FetchRecord[] = [];
	let quoteIndex = 0;
	let quotesInFlight = 0;
	let maxQuotesInFlight = 0;

	const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = String(input);
		const record: FetchRecord = {
			url,
			kind: kindOf(url),
			signal: init?.signal ?? undefined,
			aborted: false
		};
		records.push(record);
		const signal = init?.signal ?? undefined;
		const abortable = <T>(work: Promise<T>) =>
			new Promise<T>((resolve, reject) => {
				if (signal?.aborted) {
					record.aborted = true;
					reject(signal.reason);
					return;
				}
				signal?.addEventListener(
					'abort',
					() => {
						record.aborted = true;
						reject(signal.reason);
					},
					{ once: true }
				);
				work.then(resolve, reject);
			});

		if (record.kind === 'cookie') {
			return abortable(
				Promise.resolve(
					new Response('<html></html>', {
						status: 200,
						headers: {
							'set-cookie': `A3=d=synthetic; Expires=${new Date(Date.now() + 86_400_000).toUTCString()}; Domain=.yahoo.com; Path=/; Secure`
						}
					})
				)
			);
		}
		if (record.kind === 'crumb') {
			return abortable(Promise.resolve(new Response(SYNTHETIC_CRUMB, { status: 200 })));
		}
		if (record.kind === 'quote') {
			const index = quoteIndex++;
			quotesInFlight++;
			maxQuotesInFlight = Math.max(maxQuotesInFlight, quotesInFlight);
			const symbols = new URL(url).searchParams.get('symbols')?.split(',') ?? [];
			const status = options.failQuote?.(index);
			const work = options.hangQuote?.(index)
				? new Promise<Response>(() => {})
				: Promise.resolve(
						status
							? new Response('Too Many Requests', { status })
							: Response.json({
									quoteResponse: { result: symbols.map(syntheticQuote), error: null }
								})
					);
			const settled = abortable(work);
			settled.then(
				() => quotesInFlight--,
				() => quotesInFlight--
			);
			return settled;
		}
		return new Response('not found', { status: 404 });
	}) as typeof fetch;

	const silentLogger = { info() {}, warn() {}, error() {}, debug() {}, dir() {} };
	const yahooFinance = new YahooFinance({
		fetch: fetchImpl,
		cookieJar: new ExtendedCookieJar(),
		logger: silentLogger,
		suppressNotices: ['yahooSurvey']
	});

	return {
		records,
		client: toYahooQuoteClient(yahooFinance),
		quoteRecords: () => records.filter((record) => record.kind === 'quote'),
		maxQuotesInFlight: () => maxQuotesInFlight
	};
}

function symbols(count: number, length: number): string[] {
	return Array.from({ length: count }, (_, index) => `T${index}`.padEnd(length, 'Z'));
}

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe('YahooFinanceAdapter with the real yahoo-finance2 transport', () => {
	it('retrieves 1,000 maximum-length symbols in five quote requests within the URL budget, plus one cookie and one crumb request', async () => {
		const yahoo = fakeYahoo();
		const input = symbols(1_000, 20);

		const result = await new YahooFinanceAdapter(yahoo.client).getQuotes(input);

		expect(result.found).toHaveLength(1_000);
		expect(result.failed).toEqual([]);
		expect(yahoo.records.map((record) => record.kind)).toEqual([
			'cookie',
			'crumb',
			'quote',
			'quote',
			'quote',
			'quote',
			'quote'
		]);
		const quoteUrls = yahoo.quoteRecords().map((record) => record.url);
		for (const url of quoteUrls) {
			expect(url.length).toBeLessThanOrEqual(YAHOO_REQUEST_BOUNDS.maxUrlBytes);
			expect(new URL(url).searchParams.get('crumb')).toBe(SYNTHETIC_CRUMB);
		}
		expect(
			quoteUrls.flatMap((url) => new URL(url).searchParams.get('symbols')!.split(','))
		).toEqual(input);
		expect(yahoo.maxQuotesInFlight()).toBeLessThanOrEqual(
			YAHOO_REQUEST_BOUNDS.maxConcurrentRequests
		);
	});

	it('reuses the cookie and crumb on a second call of the same client (warm isolate)', async () => {
		const yahoo = fakeYahoo();
		const adapter = new YahooFinanceAdapter(yahoo.client);
		await adapter.getQuotes(['AAPL']);
		const before = yahoo.records.length;

		await adapter.getQuotes(['MSFT']);

		expect(yahoo.records.slice(before).map((record) => record.kind)).toEqual(['quote']);
	});

	it('passes the request signal to the cookie, crumb and quote fetches', async () => {
		const yahoo = fakeYahoo();
		await new YahooFinanceAdapter(yahoo.client).getQuote('AAPL');

		expect(yahoo.records.map((record) => record.kind)).toEqual(['cookie', 'crumb', 'quote']);
		for (const record of yahoo.records) {
			expect(record.signal).toBeInstanceOf(AbortSignal);
		}
		// One signal per client call: the bootstrap requests share the quote's timeout.
		expect(new Set(yahoo.records.map((record) => record.signal)).size).toBe(1);
	});

	it('cancels the actual fetch when the request times out', async () => {
		vi.useFakeTimers();
		const yahoo = fakeYahoo({ hangQuote: () => true });
		const pending = new YahooFinanceAdapter(yahoo.client).getQuotes(['AAPL', 'MSFT']);
		const assertion = expect(pending).rejects.toThrow(MarketDataProviderError);

		await vi.advanceTimersByTimeAsync(YAHOO_REQUEST_BOUNDS.requestTimeoutMs);
		await assertion;

		const [quote] = yahoo.quoteRecords();
		expect(quote.aborted).toBe(true);
		expect(quote.signal?.reason).toMatchObject({ name: 'TimeoutError' });
	});

	it('does not retry a failed quote request inside the library', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const yahoo = fakeYahoo({ failQuote: () => 429 });

		await expect(new YahooFinanceAdapter(yahoo.client).getQuotes(['AAPL'])).rejects.toThrow(
			MarketDataProviderError
		);

		expect(yahoo.quoteRecords()).toHaveLength(1);
		// Residual library behaviour (reported in TASK-074): on a non-OK status
		// yahoo-finance2 prints the full request URL, including the crumb, with
		// `console.error`, outside the application's diagnostics allowlist.
		expect(console.error).toHaveBeenCalledWith(expect.stringContaining(`crumb=${SYNTHETIC_CRUMB}`));
	});

	it('keeps successful requests when a later quote request fails, with one attempt each', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const yahoo = fakeYahoo({ failQuote: (index) => (index === 1 ? 503 : undefined) });
		const input = symbols(600, 6);

		const result = await new YahooFinanceAdapter(yahoo.client).getQuotes(input);

		expect(yahoo.quoteRecords()).toHaveLength(3);
		expect(result.found).toHaveLength(400);
		expect(result.failed).toEqual(input.slice(200, 400));
	});
});
