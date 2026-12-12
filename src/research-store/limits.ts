import { MAX_RESEARCHED_SYMBOLS_PER_USER, MAX_REVIEWS_PER_SYMBOL } from '../lib/shared/research';

/**
 * Capacity and storage limits enforced atomically inside each mutation
 * (ADR-016). The values are injectable so integration tests can exercise exact
 * boundaries with tiny budgets instead of building huge databases; the
 * deployed object always uses `DEFAULT_RESEARCH_STORE_LIMITS`.
 */
export interface ResearchStoreLimits {
	readonly maxReviewsPerSymbol: number;
	readonly maxSymbols: number;
	/** Maximum physical database size (`sql.databaseSize`, bytes) after a mutation that grows logical content. */
	readonly storageBudgetBytes: number;
}

/** Approved storage budget per user object (ADR-016): 500,000,000 bytes, against a 1 GB planning ceiling. */
export const RESEARCH_STORAGE_BUDGET_BYTES = 500_000_000;

export const DEFAULT_RESEARCH_STORE_LIMITS: ResearchStoreLimits = Object.freeze({
	maxReviewsPerSymbol: MAX_REVIEWS_PER_SYMBOL,
	maxSymbols: MAX_RESEARCHED_SYMBOLS_PER_USER,
	storageBudgetBytes: RESEARCH_STORAGE_BUDGET_BYTES
});
