/**
 * Yahoo reports GBp-quoted stocks with `price` in pence while treating
 * `annualDividend` as GBP for this calculation (1 GBP = 100 pence). This is
 * a fixed unit relationship, not an FX conversion — see ARCHITECTURE.md
 * §19.1. It applies only to dividend-yield calculation, never to
 * `StockMarketData.marketCap` (that is a separate, FX-based rule; see
 * TASK-005 / ARCHITECTURE.md §18).
 */
export function normalizeAnnualDividendForYield(
	annualDividend: number,
	currency: string | undefined
): number {
	return currency === 'GBp' ? annualDividend * 100 : annualDividend;
}

/**
 * Availability is explicit (TASK-060): the yield is `undefined` when the
 * dividend is missing, negative or non-finite, when the price is missing or
 * not a finite positive number, or when the result is not a finite
 * non-negative number. It is never replaced by `0`. A numeric `0` is returned
 * only for an explicit zero dividend with a valid price, i.e. a confirmed
 * zero yield; a zero must therefore never be passed in as a stand-in for
 * "unknown" (see the provider boundary in `YahooFinanceAdapter`).
 */
export function calculateDividendYield(
	annualDividend: number | undefined,
	price: number | undefined,
	currency: string | undefined
): number | undefined {
	if (annualDividend === undefined || !Number.isFinite(annualDividend) || annualDividend < 0) {
		return undefined;
	}
	if (price === undefined || !Number.isFinite(price) || price <= 0) {
		return undefined;
	}

	const normalizedAnnualDividend = normalizeAnnualDividendForYield(annualDividend, currency);
	const dividendYield = normalizedAnnualDividend / price;

	return Number.isFinite(dividendYield) && dividendYield >= 0 ? dividendYield : undefined;
}
