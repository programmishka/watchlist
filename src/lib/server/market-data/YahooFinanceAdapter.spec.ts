import { describe, expect, it, vi } from 'vitest';
import type {
	DiagnosticContext,
	DiagnosticEventName,
	DiagnosticLogger
} from '../diagnostics/DiagnosticLogger';
import { MarketDataProviderError } from './MarketDataProvider';
import { YahooFinanceAdapter, type YahooQuoteClient } from './YahooFinanceAdapter';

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

function fakeClient(quote: (query: string | string[]) => Promise<unknown>): YahooQuoteClient {
	return { quote: vi.fn(quote) } as unknown as YahooQuoteClient;
}

const AAPL_QUOTE = {
	symbol: 'AAPL',
	longName: 'Apple Inc.',
	regularMarketPrice: 324.96,
	currency: 'USD',
	trailingAnnualDividendRate: 1.05,
	marketCap: 4_742_524_698_624
};

describe('YahooFinanceAdapter mapping', () => {
	it('maps all required Yahoo fields to the application-owned shape', async () => {
		const client = fakeClient(async () => AAPL_QUOTE);
		const adapter = new YahooFinanceAdapter(client);

		const result = await adapter.getQuote('AAPL');

		expect(result).toEqual({
			symbol: 'AAPL',
			name: 'Apple Inc.',
			price: 324.96,
			currency: 'USD',
			annualDividend: 1.05,
			marketCap: 4_742_524_698_624
		});
	});

	it('maps missing optional Yahoo fields to undefined rather than inventing values', async () => {
		const client = fakeClient(async () => ({ symbol: 'RELIANCE.NS' }));
		const adapter = new YahooFinanceAdapter(client);

		const result = await adapter.getQuote('RELIANCE.NS');

		expect(result).toEqual({
			symbol: 'RELIANCE.NS',
			name: undefined,
			price: undefined,
			currency: undefined,
			annualDividend: undefined,
			marketCap: undefined
		});
	});

	it('reports an explicit Yahoo dividend rate of 0 as unavailable, because Yahoo does not distinguish "no dividend" from "no data" (TASK-060)', async () => {
		for (const rate of [0, -0]) {
			const client = fakeClient(async () => ({ ...AAPL_QUOTE, trailingAnnualDividendRate: rate }));
			const result = await new YahooFinanceAdapter(client).getQuote('AAPL');

			expect(result?.annualDividend).toBeUndefined();
			expect(result?.price).toBe(324.96);
		}
	});

	it('applies the same dividend mapping in batch lookups', async () => {
		const client = fakeClient(async () => [
			{ ...AAPL_QUOTE, trailingAnnualDividendRate: 0 },
			{ ...AAPL_QUOTE, symbol: 'MSFT' }
		]);

		const { found } = await new YahooFinanceAdapter(client).getQuotes(['AAPL', 'MSFT']);

		expect(found.map((quote) => quote.annualDividend)).toEqual([undefined, 1.05]);
	});

	it('passes a positive dividend rate through unchanged and leaves invalid rates to the domain function', async () => {
		for (const rate of [1.05, -1, Number.NaN]) {
			const client = fakeClient(async () => ({ ...AAPL_QUOTE, trailingAnnualDividendRate: rate }));
			const result = await new YahooFinanceAdapter(client).getQuote('AAPL');

			expect(result?.annualDividend).toBe(rate);
		}
	});

	it('does not apply GBp or dividend-correction business rules to raw values', async () => {
		const client = fakeClient(async () => ({
			symbol: 'SHEL.L',
			longName: 'Shell plc',
			regularMarketPrice: 3412,
			currency: 'GBp',
			trailingAnnualDividendRate: 1.511,
			marketCap: 187_662_401_536
		}));
		const adapter = new YahooFinanceAdapter(client);

		const result = await adapter.getQuote('SHEL.L');

		expect(result?.currency).toBe('GBp');
		expect(result?.price).toBe(3412);
		expect(result?.annualDividend).toBe(1.511);
		expect(result?.marketCap).toBe(187_662_401_536);
	});
});

describe('YahooFinanceAdapter.getQuote', () => {
	it('returns mapped data for a valid symbol', async () => {
		const client = fakeClient(async () => AAPL_QUOTE);
		const adapter = new YahooFinanceAdapter(client);

		const result = await adapter.getQuote('AAPL');

		expect(result?.symbol).toBe('AAPL');
	});

	it('returns undefined for an unknown symbol without throwing', async () => {
		const client = fakeClient(async () => undefined);
		const adapter = new YahooFinanceAdapter(client);

		const result = await adapter.getQuote('NOTAREALSYMBOL123');

		expect(result).toBeUndefined();
	});

	it('throws MarketDataProviderError, preserving the cause, when the client fails', async () => {
		const originalError = new Error('network down');
		const client = fakeClient(async () => {
			throw originalError;
		});
		const adapter = new YahooFinanceAdapter(client);

		await expect(adapter.getQuote('AAPL')).rejects.toThrow(MarketDataProviderError);
		try {
			await adapter.getQuote('AAPL');
			expect.unreachable();
		} catch (error) {
			expect(error).toBeInstanceOf(MarketDataProviderError);
			expect((error as MarketDataProviderError).cause).toBe(originalError);
		}
	});
});

describe('YahooFinanceAdapter.resolveSymbol', () => {
	it('resolves a supported equity (exact symbol + quoteType EQUITY)', async () => {
		const client = fakeClient(async () => ({ ...AAPL_QUOTE, quoteType: 'EQUITY' }));
		const adapter = new YahooFinanceAdapter(client);

		const result = await adapter.resolveSymbol('AAPL');

		expect(result).toEqual({ symbol: 'AAPL' });
	});

	it('resolves an international exchange-suffixed equity', async () => {
		const client = fakeClient(async () => ({
			symbol: 'SAP.DE',
			quoteType: 'EQUITY',
			longName: 'SAP SE',
			regularMarketPrice: 184.94,
			currency: 'EUR'
		}));
		const adapter = new YahooFinanceAdapter(client);

		const result = await adapter.resolveSymbol('SAP.DE');

		expect(result).toEqual({ symbol: 'SAP.DE' });
	});

	it('resolves a numeric-ticker equity', async () => {
		const client = fakeClient(async () => ({
			symbol: '0700.HK',
			quoteType: 'EQUITY',
			longName: 'Tencent Holdings Limited'
		}));
		const adapter = new YahooFinanceAdapter(client);

		const result = await adapter.resolveSymbol('0700.HK');

		expect(result).toEqual({ symbol: '0700.HK' });
	});

	it('does not resolve when the provider returns a different symbol than requested', async () => {
		const client = fakeClient(async () => ({
			symbol: 'SOMETHING-ELSE',
			quoteType: 'EQUITY'
		}));
		const adapter = new YahooFinanceAdapter(client);

		const result = await adapter.resolveSymbol('AAPL');

		expect(result).toBeUndefined();
	});

	it('does not resolve a known non-equity instrument (e.g. an ETF)', async () => {
		const client = fakeClient(async () => ({
			symbol: 'SPY',
			quoteType: 'ETF',
			longName: 'SPDR S&P 500 ETF Trust'
		}));
		const adapter = new YahooFinanceAdapter(client);

		const result = await adapter.resolveSymbol('SPY');

		expect(result).toBeUndefined();
	});

	it('does not resolve an unknown symbol', async () => {
		const client = fakeClient(async () => undefined);
		const adapter = new YahooFinanceAdapter(client);

		const result = await adapter.resolveSymbol('NOTAREALSYMBOL123');

		expect(result).toBeUndefined();
	});

	it('throws MarketDataProviderError, preserving the cause, when the client fails', async () => {
		const originalError = new Error('network down');
		const client = fakeClient(async () => {
			throw originalError;
		});
		const adapter = new YahooFinanceAdapter(client);

		await expect(adapter.resolveSymbol('AAPL')).rejects.toThrow(MarketDataProviderError);
		try {
			await adapter.resolveSymbol('AAPL');
			expect.unreachable();
		} catch (error) {
			expect(error).toBeInstanceOf(MarketDataProviderError);
			expect((error as MarketDataProviderError).cause).toBe(originalError);
		}
	});
});

describe('YahooFinanceAdapter.getQuotes', () => {
	it('returns mapped data for multiple successful symbols', async () => {
		const client = fakeClient(async () => [
			AAPL_QUOTE,
			{
				symbol: 'SAP.DE',
				longName: 'SAP SE',
				regularMarketPrice: 184.94,
				currency: 'EUR',
				trailingAnnualDividendRate: 2.5,
				marketCap: 213_458_550_784
			}
		]);
		const adapter = new YahooFinanceAdapter(client);

		const result = await adapter.getQuotes(['AAPL', 'SAP.DE']);

		expect(result.found.map((quote) => quote.symbol)).toEqual(['AAPL', 'SAP.DE']);
		expect(result.missing).toEqual([]);
	});

	it('uses the batch capability instead of one call per symbol', async () => {
		const quote = vi.fn(async () => [AAPL_QUOTE]);
		const client = { quote } as unknown as YahooQuoteClient;
		const adapter = new YahooFinanceAdapter(client);

		await adapter.getQuotes(['AAPL', 'SAP.DE', 'TOM.OL']);

		expect(quote).toHaveBeenCalledTimes(1);
		expect(quote).toHaveBeenCalledWith(['AAPL', 'SAP.DE', 'TOM.OL'], undefined, {
			fetchOptions: { signal: expect.any(AbortSignal) }
		});
	});

	it('identifies a symbol Yahoo silently omitted from a batch result', async () => {
		const client = fakeClient(async () => [
			AAPL_QUOTE,
			{ symbol: 'SAP.DE', longName: 'SAP SE' },
			{ symbol: 'TOM.OL', longName: 'Tomra Systems ASA' }
		]);
		const adapter = new YahooFinanceAdapter(client);

		const result = await adapter.getQuotes([
			'AAPL',
			'SAP.DE',
			'THIS-SYMBOL-DOES-NOT-EXIST',
			'TOM.OL'
		]);

		expect(result.found.map((quote) => quote.symbol)).toEqual(['AAPL', 'SAP.DE', 'TOM.OL']);
		expect(result.missing).toEqual(['THIS-SYMBOL-DOES-NOT-EXIST']);
	});

	it('returns an empty result for an empty symbol list without calling the client', async () => {
		const quote = vi.fn();
		const client = { quote } as unknown as YahooQuoteClient;
		const adapter = new YahooFinanceAdapter(client);

		const result = await adapter.getQuotes([]);

		expect(result).toEqual({ found: [], missing: [], failed: [] });
		expect(quote).not.toHaveBeenCalled();
	});

	it('throws MarketDataProviderError when the batch request fails globally, not per-symbol', async () => {
		const originalError = new Error('provider unavailable');
		const client = fakeClient(async () => {
			throw originalError;
		});
		const adapter = new YahooFinanceAdapter(client);

		await expect(adapter.getQuotes(['AAPL', 'SAP.DE'])).rejects.toThrow(MarketDataProviderError);
		try {
			await adapter.getQuotes(['AAPL', 'SAP.DE']);
			expect.unreachable();
		} catch (error) {
			expect(error).toBeInstanceOf(MarketDataProviderError);
			expect((error as MarketDataProviderError).cause).toBe(originalError);
		}
	});
});

describe('YahooFinanceAdapter provider-failure diagnostics (TASK-040)', () => {
	it('emits market_data_provider_failure on a getQuote failure, without logging on success', async () => {
		const client = fakeClient(async () => AAPL_QUOTE);
		const logger = new FakeDiagnosticLogger();
		const adapter = new YahooFinanceAdapter(client, logger);

		await adapter.getQuote('AAPL');

		expect(logger.errorCalls).toEqual([]);

		const failingClient = fakeClient(async () => {
			throw new TypeError('network down');
		});
		const failingLogger = new FakeDiagnosticLogger();
		const failingAdapter = new YahooFinanceAdapter(failingClient, failingLogger);

		await expect(failingAdapter.getQuote('AAPL')).rejects.toThrow(MarketDataProviderError);

		expect(failingLogger.errorCalls).toEqual([
			{
				event: 'market_data_provider_failure',
				context: {
					provider: 'yahoo-finance',
					operation: 'getQuote',
					symbol: 'AAPL',
					errorCategory: 'TypeError',
					errorMessage: 'network down'
				}
			}
		]);
	});

	it('emits market_data_provider_failure on a getQuotes batch failure', async () => {
		const client = fakeClient(async () => {
			throw new Error('provider unavailable');
		});
		const logger = new FakeDiagnosticLogger();
		const adapter = new YahooFinanceAdapter(client, logger);

		await expect(adapter.getQuotes(['AAPL', 'SAP.DE'])).rejects.toThrow(MarketDataProviderError);

		expect(logger.errorCalls).toEqual([
			{
				event: 'market_data_provider_failure',
				context: {
					provider: 'yahoo-finance',
					operation: 'getQuotes',
					symbolCount: 2,
					errorCategory: 'Error',
					errorMessage: 'provider unavailable'
				}
			}
		]);
	});

	it('emits market_data_provider_failure on a resolveSymbol failure', async () => {
		const client = fakeClient(async () => {
			throw new Error('network down');
		});
		const logger = new FakeDiagnosticLogger();
		const adapter = new YahooFinanceAdapter(client, logger);

		await expect(adapter.resolveSymbol('AAPL')).rejects.toThrow(MarketDataProviderError);

		expect(logger.errorCalls).toEqual([
			{
				event: 'market_data_provider_failure',
				context: {
					provider: 'yahoo-finance',
					operation: 'resolveSymbol',
					symbol: 'AAPL',
					errorCategory: 'Error',
					errorMessage: 'network down'
				}
			}
		]);
	});
});
