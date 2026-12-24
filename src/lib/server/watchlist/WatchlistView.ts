/**
 * Display-ready stock data for one Watchlist entry. Does not include
 * `factor`/`savingsAmount`/`invested` — those belong to the separate,
 * user-triggered investment-allocation workflow, not the normal query.
 */
export interface WatchlistStock {
	symbol: string;
	name?: string;
	price?: number;
	/** The stock's raw market-data currency (e.g. "GBp"), not the FX-normalized code used internally for market-cap conversion. */
	currency?: string;
	targetPrice?: number;
	/**
	 * Undefined when the distance cannot be calculated (missing/invalid price
	 * or Target Price, TASK-031 §4) — never a fabricated `0`. A real `0` means
	 * current price exactly equals Target Price.
	 */
	distanceToTarget?: number;
	/** Undefined when unavailable (TASK-060) — never a fabricated `0`. A real `0` is a confirmed zero yield. */
	dividendYield?: number;
	marketCapBillionsUsd?: number;
}

/**
 * A missing individual market cap/FX rate is represented per-stock
 * (`marketCapBillionsUsd: undefined`), not as a warning.
 * `market-data-incomplete` (TASK-074): market data for some stocks could not
 * be retrieved (a batch request failed or ran out of time); those stocks show
 * unavailable values. A symbol the provider simply does not return is not a
 * retrieval failure and raises no warning.
 */
export type WatchlistQueryWarning = 'fx-provider-unavailable' | 'market-data-incomplete';

export interface WatchlistView {
	id: string;
	name: string;
	stocks: WatchlistStock[];
	warnings: WatchlistQueryWarning[];
}
