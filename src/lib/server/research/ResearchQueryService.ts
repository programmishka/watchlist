import { NoopDiagnosticLogger, type DiagnosticLogger } from '../diagnostics/DiagnosticLogger';
import type { WatchlistRepository } from '../persistence/WatchlistRepository';
import { WatchlistNotFoundError } from '../watchlist/WatchlistServiceErrors';
import { MAX_STOCKS_PER_WATCHLIST } from '../watchlist/WatchlistService';
import { parseStockSymbol } from '../../shared/stockSymbol';
import type { ResearchSummary } from '../../shared/research';
import type { ResearchRepository } from './ResearchRepository';
import { reportResearchAnomaly } from './researchDiagnostics';
import { unwrapStoreOutcome } from './researchOutcomes';
import type {
	ResearchDetail,
	ResearchHistoryPage,
	ResearchHistoryRequest,
	ResearchStoreVersion,
	SymbolVersion
} from './researchStoreContract';

/** One stored Watchlist membership and what Research knows about it. */
export type ResearchMembershipEntry =
	| {
			readonly status: 'ASSESSED';
			readonly symbol: string;
			readonly researchSymbol: string;
			readonly symbolRevision: number;
			readonly summary: ResearchSummary;
	  }
	| {
			readonly status: 'NOT_ASSESSED';
			readonly symbol: string;
			readonly researchSymbol: string;
	  }
	| { readonly status: 'UNAVAILABLE'; readonly symbol: string; readonly reason: 'INVALID_SYMBOL' };

export interface ResearchSummariesView {
	readonly watchlistId: string;
	readonly version: ResearchStoreVersion;
	readonly entries: readonly ResearchMembershipEntry[];
	readonly membershipTruncated: boolean;
}

export type ResearchHistoryView =
	| { readonly historyChanged: false; readonly page: ResearchHistoryPage }
	| { readonly historyChanged: true; readonly current: SymbolVersion };

/**
 * Read side of Research (TASK-050). Depends on the `ResearchRepository` and,
 * for Watchlist membership lookup only, the `WatchlistRepository`. It makes no
 * provider call, builds no HTTP response and requires no Watchlist membership
 * for a symbol: Research is scoped to user + canonical symbol (B1, B4).
 *
 * Symbols arrive canonical (the route applies `requireCanonicalResearchSymbol`);
 * the store re-validates and never normalizes identity.
 */
export class ResearchQueryService {
	constructor(
		private readonly researchRepository: ResearchRepository,
		private readonly watchlistRepository: WatchlistRepository,
		private readonly logger: DiagnosticLogger = new NoopDiagnosticLogger()
	) {}

	/**
	 * Summaries for the stored membership of one owned Watchlist (it need not be
	 * the active one: the UI may switch while a request is in flight).
	 *
	 * Mapping to the stored membership (the contract the client relies on):
	 *
	 * - the **first `MAX_STOCKS_PER_WATCHLIST` stored symbols** are processed, in
	 *   stored order; a legacy document beyond the capacity policy is flagged with
	 *   `membershipTruncated` and its remaining symbols get **no entry** (unknown,
	 *   never Not assessed);
	 * - each stored symbol is canonicalized with the shared `parseStockSymbol`; a
	 *   symbol that is invalid even after normalization becomes `UNAVAILABLE`
	 *   (`INVALID_SYMBOL`) and is **never** looked up or reported as Not assessed;
	 * - lookup identities are **deduplicated** (`aapl` and `AAPL` share one
	 *   lookup) and sent in **one** batched repository call, even when none is
	 *   valid or the Watchlist is empty, so the response always carries the
	 *   authoritative version;
	 * - a canonical symbol absent from the batch result is *confirmed* Not
	 *   assessed by that authoritative read; a storage failure is thrown and is
	 *   never an empty success.
	 */
	async getWatchlistSummaries(userId: string, watchlistId: string): Promise<ResearchSummariesView> {
		const document = await this.watchlistRepository.get(userId);
		const watchlist = document.watchlists.find((candidate) => candidate.id === watchlistId);
		if (watchlist === undefined) {
			throw new WatchlistNotFoundError(watchlistId);
		}

		const membershipTruncated = watchlist.symbols.length > MAX_STOCKS_PER_WATCHLIST;
		if (membershipTruncated) {
			reportResearchAnomaly(this.logger, 'getSummaries', 'membership_truncated', 'warn');
		}
		const stored = watchlist.symbols.slice(0, MAX_STOCKS_PER_WATCHLIST);

		const resolved = stored.map((symbol) => ({ symbol, parsed: parseStockSymbol(symbol) }));
		if (resolved.some((entry) => !entry.parsed.valid)) {
			reportResearchAnomaly(this.logger, 'getSummaries', 'invalid_stored_symbol', 'warn');
		}
		const lookups = [
			...new Set(resolved.filter((entry) => entry.parsed.valid).map((entry) => entry.parsed.symbol))
		];

		const result = unwrapStoreOutcome(
			await this.researchRepository.getSummaries(userId, lookups),
			'getSummaries',
			this.logger
		);
		const bySymbol = new Map(result.summaries.map((entry) => [entry.summary.symbol, entry]));

		const entries = resolved.map((entry): ResearchMembershipEntry => {
			if (!entry.parsed.valid) {
				return { status: 'UNAVAILABLE', symbol: entry.symbol, reason: 'INVALID_SYMBOL' };
			}
			const found = bySymbol.get(entry.parsed.symbol);
			return found === undefined
				? { status: 'NOT_ASSESSED', symbol: entry.symbol, researchSymbol: entry.parsed.symbol }
				: {
						status: 'ASSESSED',
						symbol: entry.symbol,
						researchSymbol: entry.parsed.symbol,
						symbolRevision: found.symbolRevision,
						summary: found.summary
					};
		});

		return {
			watchlistId,
			version: { generation: result.generation, revision: result.revision },
			entries,
			membershipTruncated
		};
	}

	/** Authoritative detail of one canonical symbol, including a confirmed `assessed: false` state. */
	async getDetail(userId: string, symbol: string): Promise<ResearchDetail> {
		return unwrapStoreOutcome(
			await this.researchRepository.getDetail(userId, symbol),
			'getDetail',
			this.logger
		);
	}

	/**
	 * One keyset page. A cursor from an earlier state of the symbol (same
	 * generation) yields `historyChanged: true` and no records, as a non-blocking
	 * "reload from the first page" signal. A cursor from another generation is a
	 * conflict (`ResearchRejectedError('CONFLICT')`); a malformed one is
	 * `INVALID_CURSOR`.
	 */
	async getHistory(userId: string, request: ResearchHistoryRequest): Promise<ResearchHistoryView> {
		const outcome = await this.researchRepository.getHistory(userId, request);
		if (outcome.status === 'rejected' && outcome.rejection.code === 'HISTORY_CHANGED') {
			return { historyChanged: true, current: outcome.rejection.current };
		}
		return {
			historyChanged: false,
			page: unwrapStoreOutcome(outcome, 'getHistory', this.logger)
		};
	}
}
