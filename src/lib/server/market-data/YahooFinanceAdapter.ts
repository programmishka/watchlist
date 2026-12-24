import YahooFinance from 'yahoo-finance2';
import {
	describeProviderError,
	NoopDiagnosticLogger,
	type DiagnosticLogger
} from '../diagnostics/DiagnosticLogger';
import {
	MarketDataProviderError,
	type MarketDataBatchResult,
	type MarketDataProvider,
	type ResolvedMarketSymbol,
	type StockMarketData
} from './MarketDataProvider';
import { runWithTimeout, startDeadline } from '../provider-timeout/providerTimeout';

const PROVIDER_NAME = 'yahoo-finance';

/**
 * The subset of Yahoo's quote fields this adapter maps. Kept minimal and
 * independent of yahoo-finance2's own `Quote` union type so this file is the
 * only place that needs to understand Yahoo's field names/shape.
 *
 * `quoteType` (TASK-030) is the verified Yahoo discriminator field
 * (`quote.schema.d.ts`/`quote.d.ts` in the installed `yahoo-finance2@4.0.2`)
 * used only inside `resolveSymbol()` below to distinguish a supported
 * `"EQUITY"` from other instrument classes (`ETF`, `MUTUALFUND`, `OPTION`,
 * `FUTURE`, `INDEX`, `CRYPTOCURRENCY`, `CURRENCY`, ...); it is never mapped
 * into `StockMarketData` or exposed outside this adapter.
 */
interface YahooQuoteFields {
	symbol: string;
	quoteType?: string;
	longName?: string;
	regularMarketPrice?: number;
	currency?: string;
	trailingAnnualDividendRate?: number;
	marketCap?: number;
}

/**
 * yahoo-finance2's per-call module options as used here: `fetchOptions` is
 * spread into the `RequestInit` of every `fetch` the call makes — the quote
 * request and any cookie, crumb or consent request it needs first — so the
 * signal cancels the actual transport (verified against 4.0.2, TASK-074).
 */
export interface YahooQuoteRequestOptions {
	fetchOptions: Pick<RequestInit, 'signal'>;
}

/**
 * The slice of yahoo-finance2's client this adapter depends on. Declared
 * locally (rather than importing yahoo-finance2's class type) so tests can
 * supply a fake without touching the network. `quote(symbol)` is typed to
 * resolve to `undefined` for an unknown symbol — yahoo-finance2's own types
 * claim `Promise<Quote>`, but TASK-002 empirically found it resolves to
 * `undefined` instead of throwing (see docs/spikes/002-yahoo-finance.md).
 */
export interface YahooQuoteClient {
	quote(
		symbol: string,
		queryOptions: undefined,
		moduleOptions: YahooQuoteRequestOptions
	): Promise<YahooQuoteFields | undefined>;
	quote(
		symbols: string[],
		queryOptions: undefined,
		moduleOptions: YahooQuoteRequestOptions
	): Promise<YahooQuoteFields[]>;
}

/**
 * Adapts a yahoo-finance2 instance to `YahooQuoteClient`. A wrapper because
 * TypeScript cannot assign the library's overload set to the narrower one
 * above, although each call shape used here type-checks against it.
 */
export function toYahooQuoteClient(
	yahooFinance: InstanceType<typeof YahooFinance>
): YahooQuoteClient {
	return {
		quote: ((
			query: string | string[],
			queryOptions: undefined,
			moduleOptions: YahooQuoteRequestOptions
		) =>
			typeof query === 'string'
				? yahooFinance.quote(query, queryOptions, moduleOptions)
				: yahooFinance.quote(query, queryOptions, moduleOptions)) as YahooQuoteClient['quote']
	};
}

function createDefaultClient(): YahooQuoteClient {
	return toYahooQuoteClient(new YahooFinance({ suppressNotices: ['yahooSurvey'] }));
}

/**
 * Bounds of Yahoo market-data retrieval (TASK-074; rationale in
 * ARCHITECTURE.md, "Market data and exchange-rate integration"). Yahoo
 * documents none of these limits, so the values are conservative assumptions.
 */
export interface YahooRequestBounds {
	/** Symbols per quote request. */
	readonly maxSymbolsPerRequest: number;
	/** Complete encoded quote URL, including the fixed part and a reserve for the crumb parameter. */
	readonly maxUrlBytes: number;
	/** Quote requests in flight at once; the first request of a `getQuotes` call always runs alone. */
	readonly maxConcurrentRequests: number;
	/** Quote requests per `getQuotes` call; symbols beyond them are reported as `failed`. */
	readonly maxRequestsPerBatch: number;
	/** Per client call, including the cookie and crumb requests that call makes. */
	readonly requestTimeoutMs: number;
	/** Whole `getQuotes` call: no request starts after it, requests in flight are cancelled. */
	readonly batchDeadlineMs: number;
}

export const YAHOO_REQUEST_BOUNDS: YahooRequestBounds = Object.freeze({
	maxSymbolsPerRequest: 200,
	maxUrlBytes: 8_000,
	maxConcurrentRequests: 2,
	maxRequestsPerBatch: 10,
	requestTimeoutMs: 5_000,
	batchDeadlineMs: 10_000
});

/**
 * The fixed part of the quote URL yahoo-finance2 4.0.2 builds: default host,
 * path, then `symbols` (comma-joined) and the `crumb` parameter, encoded with
 * `URLSearchParams`. A test checks the real library's URLs against the budget.
 */
const QUOTE_URL_PREFIX = 'https://query2.finance.yahoo.com/v7/finance/quote?symbols=';
/** `&crumb=` plus a reserve for the encoded crumb value, whose length Yahoo does not document. */
const CRUMB_PARAMETER_RESERVE_BYTES = '&crumb='.length + 64;
const FIXED_URL_BYTES = QUOTE_URL_PREFIX.length + CRUMB_PARAMETER_RESERVE_BYTES;

/** Length of `value` encoded as yahoo-finance2 encodes it (form encoding is per character, so lengths add up). */
function encodedParameterLength(value: string): number {
	return new URLSearchParams({ v: value }).toString().length - 'v='.length;
}

const SEPARATOR_BYTES = encodedParameterLength(',');

export interface SymbolPartition {
	/** Deduplicated symbols in first-occurrence order, split into requests. */
	requests: string[][];
	/** Symbols that cannot be requested within `maxUrlBytes` even alone. */
	oversized: string[];
}

/**
 * Deterministically splits symbols into quote requests bounded by both
 * `maxSymbolsPerRequest` and the encoded URL size. Duplicates are requested
 * once. A symbol that does not fit even alone is never sent (no oversized
 * request) and is returned in `oversized`.
 */
export function partitionSymbols(
	symbols: readonly string[],
	bounds: Pick<YahooRequestBounds, 'maxSymbolsPerRequest' | 'maxUrlBytes'>
): SymbolPartition {
	const requests: string[][] = [];
	const oversized: string[] = [];
	let current: string[] = [];
	let currentBytes = FIXED_URL_BYTES;

	for (const symbol of new Set(symbols)) {
		const symbolBytes = encodedParameterLength(symbol);
		if (FIXED_URL_BYTES + symbolBytes > bounds.maxUrlBytes) {
			oversized.push(symbol);
			continue;
		}
		if (
			current.length > 0 &&
			(current.length >= bounds.maxSymbolsPerRequest ||
				currentBytes + SEPARATOR_BYTES + symbolBytes > bounds.maxUrlBytes)
		) {
			requests.push(current);
			current = [];
			currentBytes = FIXED_URL_BYTES;
		}
		currentBytes += (current.length > 0 ? SEPARATOR_BYTES : 0) + symbolBytes;
		current.push(symbol);
	}
	if (current.length > 0) {
		requests.push(current);
	}
	return { requests, oversized };
}

function isRequestedQuote(requested: Set<string>) {
	return (quote: unknown): quote is YahooQuoteFields =>
		typeof quote === 'object' &&
		quote !== null &&
		typeof (quote as { symbol?: unknown }).symbol === 'string' &&
		requested.has((quote as { symbol: string }).symbol);
}

/**
 * Yahoo documents `trailingAnnualDividendRate` only as the "Trailing 12-month
 * annual dividend rate" and does not say whether `0` means "no dividend" or
 * "no data". TASK-002 observed `0` for `RELIANCE.NS`, which has a real
 * dividend history (alongside a missing `marketCap`). An explicit `0` is
 * therefore not reliable evidence of a zero dividend and is reported as
 * unavailable (TASK-060); `-0` is covered too. Invalid values (negative,
 * non-finite) are passed through for the domain function to reject.
 */
function mapAnnualDividend(rate: number | undefined): number | undefined {
	return rate === 0 ? undefined : rate;
}

function mapYahooQuote(quote: YahooQuoteFields): StockMarketData {
	return {
		symbol: quote.symbol,
		name: quote.longName,
		price: quote.regularMarketPrice,
		currency: quote.currency,
		annualDividend: mapAnnualDividend(quote.trailingAnnualDividendRate),
		marketCap: quote.marketCap
	};
}

export class YahooFinanceAdapter implements MarketDataProvider {
	constructor(
		private readonly client: YahooQuoteClient = createDefaultClient(),
		private readonly logger: DiagnosticLogger = new NoopDiagnosticLogger(),
		private readonly bounds: YahooRequestBounds = YAHOO_REQUEST_BOUNDS
	) {}

	async getQuote(symbol: string): Promise<StockMarketData | undefined> {
		let quote: YahooQuoteFields | undefined;
		try {
			quote = await runWithTimeout(this.bounds.requestTimeoutMs, (signal) =>
				this.client.quote(symbol, undefined, { fetchOptions: { signal } })
			);
		} catch (error) {
			this.logger.error('market_data_provider_failure', {
				provider: PROVIDER_NAME,
				operation: 'getQuote',
				symbol,
				...describeProviderError(error)
			});
			throw new MarketDataProviderError(`Failed to retrieve market data for symbol "${symbol}"`, {
				cause: error
			});
		}

		return quote ? mapYahooQuote(quote) : undefined;
	}

	async resolveSymbol(symbol: string): Promise<ResolvedMarketSymbol | undefined> {
		let quote: YahooQuoteFields | undefined;
		try {
			quote = await runWithTimeout(this.bounds.requestTimeoutMs, (signal) =>
				this.client.quote(symbol, undefined, { fetchOptions: { signal } })
			);
		} catch (error) {
			this.logger.error('market_data_provider_failure', {
				provider: PROVIDER_NAME,
				operation: 'resolveSymbol',
				symbol,
				...describeProviderError(error)
			});
			throw new MarketDataProviderError(`Failed to resolve symbol "${symbol}"`, {
				cause: error
			});
		}

		if (!quote || quote.symbol !== symbol || quote.quoteType !== 'EQUITY') {
			return undefined;
		}

		return { symbol: quote.symbol };
	}

	/**
	 * One bounded quote request. Only quotes for symbols of this request are
	 * kept, so data is attributed by symbol, never by position or across
	 * requests; a response that is not a list counts as a failed request.
	 */
	private async requestQuotes(
		symbols: string[],
		deadline: AbortSignal
	): Promise<StockMarketData[]> {
		const quotes: unknown = await runWithTimeout(
			this.bounds.requestTimeoutMs,
			(signal) => this.client.quote(symbols, undefined, { fetchOptions: { signal } }),
			deadline
		);
		if (!Array.isArray(quotes)) {
			throw new TypeError('Unexpected quote batch response');
		}
		return quotes.filter(isRequestedQuote(new Set(symbols))).map(mapYahooQuote);
	}

	private logBatchFailure(symbolCount: number, error: unknown): void {
		this.logger.error('market_data_provider_failure', {
			provider: PROVIDER_NAME,
			operation: 'getQuotes',
			symbolCount,
			...describeProviderError(error)
		});
	}

	private logSkipped(reason: string, symbolCount: number): void {
		if (symbolCount > 0) {
			this.logger.warn('market_data_request_skipped', {
				provider: PROVIDER_NAME,
				operation: 'getQuotes',
				reason,
				symbolCount
			});
		}
	}

	/**
	 * Bounded batch retrieval (TASK-074). The first request runs alone: if it
	 * fails, nothing was retrieved and the call throws, exactly as a failed
	 * single batch did before; it also establishes the cookie and crumb once.
	 * Further requests run at most `maxConcurrentRequests` at a time until the
	 * deadline; a failed, timed-out or unstarted request leaves its symbols in
	 * `failed` while every completed request's data is kept.
	 */
	async getQuotes(symbols: string[]): Promise<MarketDataBatchResult> {
		if (symbols.length === 0) {
			return { found: [], missing: [], failed: [] };
		}

		const { requests: partitioned, oversized } = partitionSymbols(symbols, this.bounds);
		const requests = partitioned.slice(0, this.bounds.maxRequestsPerBatch);
		const overBudget = partitioned.slice(this.bounds.maxRequestsPerBatch).flat();
		this.logSkipped('symbol_exceeds_url_budget', oversized.length);
		this.logSkipped('request_budget_exhausted', overBudget.length);

		/** Per request, by request index: its quotes, or `undefined` if not retrieved. */
		const results: (StockMarketData[] | undefined)[] = requests.map(() => undefined);

		if (requests.length > 0) {
			const deadline = startDeadline(this.bounds.batchDeadlineMs, 'Batch deadline');
			try {
				try {
					results[0] = await this.requestQuotes(requests[0], deadline.signal);
				} catch (error) {
					this.logBatchFailure(requests[0].length, error);
					throw new MarketDataProviderError('Failed to retrieve market data batch', {
						cause: error
					});
				}

				let next = 1;
				const worker = async () => {
					while (next < requests.length && !deadline.signal.aborted) {
						const index = next++;
						try {
							results[index] = await this.requestQuotes(requests[index], deadline.signal);
						} catch (error) {
							this.logBatchFailure(requests[index].length, error);
						}
					}
				};
				const workerCount = Math.min(this.bounds.maxConcurrentRequests, requests.length - 1);
				await Promise.all(Array.from({ length: workerCount }, worker));
				this.logSkipped('deadline_exceeded', requests.slice(next).flat().length);
			} finally {
				deadline.clear();
			}
		}

		const found = results.flatMap((quotes) => quotes ?? []);
		const notRetrieved = new Set([
			...requests.flatMap((request, index) => (results[index] ? [] : request)),
			...overBudget
		]);
		const foundSymbols = new Set(found.map((quote) => quote.symbol));
		const missing = symbols.filter((symbol) => !foundSymbols.has(symbol));
		const failed = symbols.filter((symbol) => notRetrieved.has(symbol));

		return { found, missing, failed };
	}
}
