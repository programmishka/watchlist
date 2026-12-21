import {
	describeProviderError,
	NoopDiagnosticLogger,
	type DiagnosticLogger
} from '../diagnostics/DiagnosticLogger';
import {
	ExchangeRateProviderError,
	type ExchangeRateBatchResult,
	type ExchangeRateProvider
} from './ExchangeRateProvider';
import { startDeadline, untilAborted } from '../provider-timeout/providerTimeout';

const FRANKFURTER_LATEST_URL = 'https://api.frankfurter.dev/v1/latest';
const PROVIDER_NAME = 'frankfurter';

/** The minimal HTTP response shape this adapter needs, so tests can supply a fake without a full Response polyfill. */
export interface HttpResponseLike {
	ok: boolean;
	status: number;
	json(): Promise<unknown>;
}

export type HttpFetch = (url: string, init: { signal: AbortSignal }) => Promise<HttpResponseLike>;

/**
 * Timeout of the one Frankfurter request, covering the response headers and
 * body (TASK-074). The signal cancels the actual `fetch`; a timeout is handled
 * like any other provider failure (`FX_PROVIDER_UNAVAILABLE`).
 */
export const FRANKFURTER_REQUEST_TIMEOUT_MS = 5_000;

/** Frankfurter-specific response shape. Stays local to this adapter. */
interface FrankfurterLatestResponse {
	amount: number;
	base: string;
	date: string;
	rates: Record<string, unknown>;
}

function isFrankfurterLatestResponse(value: unknown): value is FrankfurterLatestResponse {
	return (
		typeof value === 'object' &&
		value !== null &&
		'rates' in value &&
		typeof (value as { rates: unknown }).rates === 'object' &&
		(value as { rates: unknown }).rates !== null
	);
}

function defaultFetch(url: string, init: { signal: AbortSignal }): Promise<HttpResponseLike> {
	// A bare `globalThis.fetch` reference loses its receiver; calling it
	// detached throws "Illegal invocation" under the Cloudflare Workers
	// runtime (confirmed via a TASK-013 `wrangler dev` smoke test), even
	// though it works fine in Node and browsers. Wrapping preserves `this`.
	return globalThis.fetch(url, init);
}

export class FrankfurterAdapter implements ExchangeRateProvider {
	constructor(
		private readonly fetchImpl: HttpFetch = defaultFetch,
		private readonly logger: DiagnosticLogger = new NoopDiagnosticLogger(),
		private readonly timeoutMs: number = FRANKFURTER_REQUEST_TIMEOUT_MS
	) {}

	async getRatesToUsd(currencies: string[]): Promise<ExchangeRateBatchResult> {
		const requested = new Set(currencies);
		const wantsUsd = requested.has('USD');
		const nonUsdCurrencies = [...requested].filter((currency) => currency !== 'USD');

		const ratesToUsd: Record<string, number> = {};
		if (wantsUsd) {
			ratesToUsd.USD = 1;
		}

		if (nonUsdCurrencies.length === 0) {
			return { ratesToUsd, missing: [] };
		}

		const url = `${FRANKFURTER_LATEST_URL}?base=USD&symbols=${nonUsdCurrencies.join(',')}`;

		const timeout = startDeadline(this.timeoutMs, 'Request timeout');
		try {
			return await this.requestRates(url, nonUsdCurrencies, ratesToUsd, timeout.signal);
		} finally {
			timeout.clear();
		}
	}

	private async requestRates(
		url: string,
		nonUsdCurrencies: string[],
		ratesToUsd: Record<string, number>,
		signal: AbortSignal
	): Promise<ExchangeRateBatchResult> {
		let response: HttpResponseLike;
		try {
			response = await untilAborted(this.fetchImpl(url, { signal }), signal);
		} catch (error) {
			this.logger.error('fx_provider_failure', {
				provider: PROVIDER_NAME,
				operation: 'getRatesToUsd',
				currencies: nonUsdCurrencies,
				...describeProviderError(error)
			});
			throw new ExchangeRateProviderError('Failed to reach the exchange-rate provider', {
				cause: error
			});
		}

		if (!response.ok) {
			this.logger.error('fx_provider_failure', {
				provider: PROVIDER_NAME,
				operation: 'getRatesToUsd',
				currencies: nonUsdCurrencies,
				errorCategory: 'unexpected_status',
				errorMessage: `status ${response.status}`
			});
			throw new ExchangeRateProviderError(
				`Exchange-rate provider returned an unexpected status: ${response.status}`
			);
		}

		let body: unknown;
		try {
			body = await untilAborted(response.json(), signal);
		} catch (error) {
			this.logger.error('fx_provider_failure', {
				provider: PROVIDER_NAME,
				operation: 'getRatesToUsd',
				currencies: nonUsdCurrencies,
				...describeProviderError(error)
			});
			throw new ExchangeRateProviderError('Exchange-rate provider returned an invalid response', {
				cause: error
			});
		}

		if (!isFrankfurterLatestResponse(body)) {
			this.logger.error('fx_provider_failure', {
				provider: PROVIDER_NAME,
				operation: 'getRatesToUsd',
				currencies: nonUsdCurrencies,
				errorCategory: 'invalid_response_shape',
				errorMessage: 'Exchange-rate provider returned an unexpected shape'
			});
			throw new ExchangeRateProviderError('Exchange-rate provider returned an unexpected shape');
		}

		const missing: string[] = [];
		for (const currency of nonUsdCurrencies) {
			const usdToCurrency = body.rates[currency];
			if (
				typeof usdToCurrency !== 'number' ||
				!Number.isFinite(usdToCurrency) ||
				usdToCurrency <= 0
			) {
				missing.push(currency);
				continue;
			}
			ratesToUsd[currency] = 1 / usdToCurrency;
		}

		return { ratesToUsd, missing };
	}
}
