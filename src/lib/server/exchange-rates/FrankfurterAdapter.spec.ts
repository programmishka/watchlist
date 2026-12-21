import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
	DiagnosticContext,
	DiagnosticEventName,
	DiagnosticLogger
} from '../diagnostics/DiagnosticLogger';
import { ExchangeRateProviderError } from './ExchangeRateProvider';
import {
	FRANKFURTER_REQUEST_TIMEOUT_MS,
	FrankfurterAdapter,
	type HttpFetch,
	type HttpResponseLike
} from './FrankfurterAdapter';

function jsonResponse(body: unknown, status = 200): HttpResponseLike {
	return { ok: status >= 200 && status < 300, status, json: async () => body };
}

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

describe('FrankfurterAdapter', () => {
	it('maps a successful multi-currency response into rates to USD', async () => {
		const fetchImpl = vi.fn<HttpFetch>(async () =>
			jsonResponse({
				amount: 1,
				base: 'USD',
				date: '2026-09-02',
				rates: { EUR: 0.86371, CHF: 0.81396, GBP: 0.74167 }
			})
		);
		const adapter = new FrankfurterAdapter(fetchImpl);

		const result = await adapter.getRatesToUsd(['EUR', 'CHF', 'GBP']);

		expect(result.ratesToUsd.EUR).toBeCloseTo(1 / 0.86371);
		expect(result.ratesToUsd.CHF).toBeCloseTo(1 / 0.81396);
		expect(result.ratesToUsd.GBP).toBeCloseTo(1 / 0.74167);
		expect(result.missing).toEqual([]);
	});

	it('issues a single request for multiple distinct currencies', async () => {
		const fetchImpl = vi.fn<HttpFetch>(async () =>
			jsonResponse({ amount: 1, base: 'USD', date: '2026-09-02', rates: { EUR: 0.86, CHF: 0.81 } })
		);
		const adapter = new FrankfurterAdapter(fetchImpl);

		await adapter.getRatesToUsd(['EUR', 'CHF', 'EUR', 'CHF']);

		expect(fetchImpl).toHaveBeenCalledTimes(1);
		const [url] = fetchImpl.mock.calls[0];
		expect(url).toContain('base=USD');
		expect(url).toContain('symbols=EUR,CHF');
	});

	it('resolves USD to 1 without an external request', async () => {
		const fetchImpl = vi.fn<HttpFetch>();
		const adapter = new FrankfurterAdapter(fetchImpl);

		const result = await adapter.getRatesToUsd(['USD']);

		expect(result).toEqual({ ratesToUsd: { USD: 1 }, missing: [] });
		expect(fetchImpl).not.toHaveBeenCalled();
	});

	it('includes USD alongside fetched rates without sending USD to the provider', async () => {
		const fetchImpl = vi.fn<HttpFetch>(async () =>
			jsonResponse({ amount: 1, base: 'USD', date: '2026-09-02', rates: { EUR: 0.86 } })
		);
		const adapter = new FrankfurterAdapter(fetchImpl);

		const result = await adapter.getRatesToUsd(['USD', 'EUR']);

		expect(result.ratesToUsd.USD).toBe(1);
		expect(result.ratesToUsd.EUR).toBeCloseTo(1 / 0.86);
		const [url] = fetchImpl.mock.calls[0];
		expect(url).not.toContain('USD,');
		expect(url).not.toContain(',USD');
	});

	it('avoids any request for an empty currency list', async () => {
		const fetchImpl = vi.fn<HttpFetch>();
		const adapter = new FrankfurterAdapter(fetchImpl);

		const result = await adapter.getRatesToUsd([]);

		expect(result).toEqual({ ratesToUsd: {}, missing: [] });
		expect(fetchImpl).not.toHaveBeenCalled();
	});

	it('identifies a requested currency the response omits', async () => {
		const fetchImpl = vi.fn<HttpFetch>(async () =>
			jsonResponse({ amount: 1, base: 'USD', date: '2026-09-02', rates: { EUR: 0.86 } })
		);
		const adapter = new FrankfurterAdapter(fetchImpl);

		const result = await adapter.getRatesToUsd(['EUR', 'NOTACURRENCY']);

		expect(Object.keys(result.ratesToUsd)).toEqual(['EUR']);
		expect(result.missing).toEqual(['NOTACURRENCY']);
	});

	it('treats a non-positive or non-finite provider rate as missing rather than inverting it', async () => {
		const fetchImpl = vi.fn<HttpFetch>(async () =>
			jsonResponse({
				amount: 1,
				base: 'USD',
				date: '2026-09-02',
				rates: { EUR: 0, CHF: -1, GBP: Number.NaN }
			})
		);
		const adapter = new FrankfurterAdapter(fetchImpl);

		const result = await adapter.getRatesToUsd(['EUR', 'CHF', 'GBP']);

		expect(result.ratesToUsd).toEqual({});
		expect(result.missing.sort()).toEqual(['CHF', 'EUR', 'GBP']);
	});

	it('throws ExchangeRateProviderError when the network request fails, preserving the cause', async () => {
		const originalError = new Error('network down');
		const fetchImpl = vi.fn<HttpFetch>(async () => {
			throw originalError;
		});
		const adapter = new FrankfurterAdapter(fetchImpl);

		await expect(adapter.getRatesToUsd(['EUR'])).rejects.toThrow(ExchangeRateProviderError);
		try {
			await adapter.getRatesToUsd(['EUR']);
			expect.unreachable();
		} catch (error) {
			expect(error).toBeInstanceOf(ExchangeRateProviderError);
			expect((error as ExchangeRateProviderError).cause).toBe(originalError);
		}
	});

	it('throws ExchangeRateProviderError for a non-OK HTTP status', async () => {
		const fetchImpl = vi.fn<HttpFetch>(async () => jsonResponse({ message: 'error' }, 500));
		const adapter = new FrankfurterAdapter(fetchImpl);

		await expect(adapter.getRatesToUsd(['EUR'])).rejects.toThrow(ExchangeRateProviderError);
	});

	it('throws ExchangeRateProviderError for an unexpected response shape', async () => {
		const fetchImpl = vi.fn<HttpFetch>(async () => jsonResponse({ unexpected: true }));
		const adapter = new FrankfurterAdapter(fetchImpl);

		await expect(adapter.getRatesToUsd(['EUR'])).rejects.toThrow(ExchangeRateProviderError);
	});
});

describe('FrankfurterAdapter provider-failure diagnostics (TASK-040)', () => {
	it('does not emit a diagnostic on a successful lookup', async () => {
		const fetchImpl = vi.fn<HttpFetch>(async () =>
			jsonResponse({ amount: 1, base: 'USD', date: '2026-09-02', rates: { EUR: 0.86 } })
		);
		const logger = new FakeDiagnosticLogger();
		const adapter = new FrankfurterAdapter(fetchImpl, logger);

		await adapter.getRatesToUsd(['EUR']);

		expect(logger.errorCalls).toEqual([]);
	});

	it('emits fx_provider_failure when the network request fails', async () => {
		const fetchImpl = vi.fn<HttpFetch>(async () => {
			throw new TypeError('network down');
		});
		const logger = new FakeDiagnosticLogger();
		const adapter = new FrankfurterAdapter(fetchImpl, logger);

		await expect(adapter.getRatesToUsd(['EUR'])).rejects.toThrow(ExchangeRateProviderError);

		expect(logger.errorCalls).toEqual([
			{
				event: 'fx_provider_failure',
				context: {
					provider: 'frankfurter',
					operation: 'getRatesToUsd',
					currencies: ['EUR'],
					errorCategory: 'TypeError',
					errorMessage: 'network down'
				}
			}
		]);
	});

	it('emits fx_provider_failure for a non-OK HTTP status', async () => {
		const fetchImpl = vi.fn<HttpFetch>(async () => jsonResponse({ message: 'error' }, 503));
		const logger = new FakeDiagnosticLogger();
		const adapter = new FrankfurterAdapter(fetchImpl, logger);

		await expect(adapter.getRatesToUsd(['EUR'])).rejects.toThrow(ExchangeRateProviderError);

		expect(logger.errorCalls).toEqual([
			{
				event: 'fx_provider_failure',
				context: {
					provider: 'frankfurter',
					operation: 'getRatesToUsd',
					currencies: ['EUR'],
					errorCategory: 'unexpected_status',
					errorMessage: 'status 503'
				}
			}
		]);
	});

	it('emits fx_provider_failure for an unexpected response shape', async () => {
		const fetchImpl = vi.fn<HttpFetch>(async () => jsonResponse({ unexpected: true }));
		const logger = new FakeDiagnosticLogger();
		const adapter = new FrankfurterAdapter(fetchImpl, logger);

		await expect(adapter.getRatesToUsd(['EUR'])).rejects.toThrow(ExchangeRateProviderError);

		expect(logger.errorCalls).toEqual([
			{
				event: 'fx_provider_failure',
				context: {
					provider: 'frankfurter',
					operation: 'getRatesToUsd',
					currencies: ['EUR'],
					errorCategory: 'invalid_response_shape',
					errorMessage: 'Exchange-rate provider returned an unexpected shape'
				}
			}
		]);
	});
});

describe('FrankfurterAdapter request timeout (TASK-074)', () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it('passes a signal to fetch and leaves no timer after a successful request', async () => {
		vi.useFakeTimers();
		const fetchImpl = vi.fn<HttpFetch>(async () =>
			jsonResponse({ amount: 1, base: 'USD', date: '2026-09-02', rates: { EUR: 0.8 } })
		);

		await new FrankfurterAdapter(fetchImpl).getRatesToUsd(['EUR']);

		expect(fetchImpl.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
		expect(fetchImpl.mock.calls[0][1].signal.aborted).toBe(false);
		expect(vi.getTimerCount()).toBe(0);
	});

	it('aborts a hung request at the timeout and fails as a provider error', async () => {
		vi.useFakeTimers();
		let signal: AbortSignal | undefined;
		const fetchImpl: HttpFetch = (_url, init) => {
			signal = init.signal;
			return new Promise(() => {});
		};
		const logger = new FakeDiagnosticLogger();
		const pending = new FrankfurterAdapter(fetchImpl, logger).getRatesToUsd(['EUR', 'USD']);
		const assertion = expect(pending).rejects.toThrow(ExchangeRateProviderError);

		await vi.advanceTimersByTimeAsync(FRANKFURTER_REQUEST_TIMEOUT_MS - 1);
		expect(signal?.aborted).toBe(false);
		await vi.advanceTimersByTimeAsync(1);
		await assertion;

		expect(signal?.aborted).toBe(true);
		expect(logger.errorCalls[0]).toMatchObject({
			event: 'fx_provider_failure',
			context: { currencies: ['EUR'], errorCategory: 'TimeoutError' }
		});
	});

	it('also bounds a response body that never completes', async () => {
		vi.useFakeTimers();
		const fetchImpl: HttpFetch = async () => ({
			ok: true,
			status: 200,
			json: () => new Promise(() => {})
		});
		const pending = new FrankfurterAdapter(fetchImpl).getRatesToUsd(['EUR']);
		const assertion = expect(pending).rejects.toThrow(ExchangeRateProviderError);

		await vi.advanceTimersByTimeAsync(FRANKFURTER_REQUEST_TIMEOUT_MS);
		await assertion;
	});

	it('makes no request, and needs no timer, for USD only', async () => {
		vi.useFakeTimers();
		const fetchImpl = vi.fn<HttpFetch>();

		expect(await new FrankfurterAdapter(fetchImpl).getRatesToUsd(['USD'])).toEqual({
			ratesToUsd: { USD: 1 },
			missing: []
		});
		expect(fetchImpl).not.toHaveBeenCalled();
		expect(vi.getTimerCount()).toBe(0);
	});
});
