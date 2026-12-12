import type {
	AppendReviewCommand,
	EditCurrentReviewCommand,
	ResearchDetail,
	ResearchHistoryPage,
	ResearchHistoryRequest,
	ResearchMutationResult,
	ResearchSummariesResult,
	StoreOutcome
} from './researchStoreContract';

/**
 * Application-owned persistence boundary for Stock Research (ADR-013). Callers
 * (the future Research application service, TASK-050) depend on this interface
 * only: no Cloudflare binding, RPC stub, SQL or Durable Object detail is
 * visible here.
 *
 * - The authenticated `userId` is always the first argument and is the only
 *   source of identity. It must satisfy the user-identity policy; a violating
 *   value is an internal invariant violation (`InvalidUserIdError`), never an
 *   authentication outcome and never silently normalized.
 * - Expected failures (stale generation or revision, key reuse, capacity,
 *   budget, invalid cursor, …) are **typed outcomes**. A confirmed empty state
 *   is an `ok` outcome with `assessed: false` or an absent summary.
 *   Infrastructure failures are **thrown** as `PersistenceError`, so confirmed
 *   absence can never be confused with an outage.
 * - The store requires canonical symbols and never normalizes identity;
 *   callers canonicalize with `parseStockSymbol` first.
 * - The store makes no provider call and requires no Watchlist membership.
 *
 * Read guarantees: every operation answers from one consistent snapshot of the
 * user's data (see the store's read rules). Pagination is **not** a snapshot
 * across requests: a page that follows a change of the symbol is rejected with
 * `HISTORY_CHANGED`.
 */
export interface ResearchRepository {
	/** Summaries for at most 1,000 canonical symbols. An absent symbol is confirmed unassessed. */
	getSummaries(
		userId: string,
		symbols: readonly string[]
	): Promise<StoreOutcome<ResearchSummariesResult>>;
	getDetail(userId: string, symbol: string): Promise<StoreOutcome<ResearchDetail>>;
	getHistory(
		userId: string,
		request: ResearchHistoryRequest
	): Promise<StoreOutcome<ResearchHistoryPage>>;
	appendReview(
		userId: string,
		command: AppendReviewCommand
	): Promise<StoreOutcome<ResearchMutationResult>>;
	editCurrentReview(
		userId: string,
		command: EditCurrentReviewCommand
	): Promise<StoreOutcome<ResearchMutationResult>>;
}
