import { ConsoleDiagnosticLogger } from '../diagnostics/DiagnosticLogger';
import { FrankfurterAdapter } from '../exchange-rates/FrankfurterAdapter';
import type { ExchangeRateProvider } from '../exchange-rates/ExchangeRateProvider';
import { YahooFinanceAdapter } from '../market-data/YahooFinanceAdapter';
import type { MarketDataProvider } from '../market-data/MarketDataProvider';
import { InvestmentAllocationService } from '../investment-allocation/InvestmentAllocationService';
import { CloudflareKvTargetPriceRepository } from '../persistence/CloudflareKvTargetPriceRepository';
import { CloudflareKvWatchlistRepository } from '../persistence/CloudflareKvWatchlistRepository';
import { createResearchRepository } from '../research/createResearchRepository';
import { systemClock, type Clock } from '../research/researchClock';
import { ResearchMutationService } from '../research/ResearchMutationService';
import { ResearchQueryService } from '../research/ResearchQueryService';
import { TargetPriceService } from '../target-price/TargetPriceService';
import { AddStockToWatchlistService } from '../watchlist/AddStockToWatchlistService';
import { WatchlistQueryService } from '../watchlist/WatchlistQueryService';
import { WatchlistService } from '../watchlist/WatchlistService';

/** Thrown when the Cloudflare platform bindings required to construct services are unavailable. Maps to HTTP 500. */
export class PlatformUnavailableError extends Error {
	constructor() {
		super(
			'The Cloudflare platform bindings required to construct application services are unavailable.'
		);
		this.name = 'PlatformUnavailableError';
	}
}

export interface ApplicationServices {
	watchlistService: WatchlistService;
	targetPriceService: TargetPriceService;
	addStockToWatchlistService: AddStockToWatchlistService;
	watchlistQueryService: WatchlistQueryService;
	investmentAllocationService: InvestmentAllocationService;
	/** Exposed directly for the Target Price route's post-save distance refresh (TASK-013 §18/§19). */
	marketDataProvider: MarketDataProvider;
}

/**
 * The application composition root. Constructs one request-scoped instance
 * of each concrete repository/provider/service from the current request's
 * Cloudflare platform bindings — never a mutable global, never a fallback
 * that silently bypasses the real KV binding.
 */
export function createApplicationServices(platform: App.Platform | undefined): ApplicationServices {
	const kv = platform?.env?.WATCHLIST_KV;
	if (!kv) {
		throw new PlatformUnavailableError();
	}

	// One diagnostic logger per request, shared by every provider/service that
	// can emit an anomaly diagnostic (TASK-040) — mirrors the existing
	// per-request instantiation of the rest of this graph.
	const diagnosticLogger = new ConsoleDiagnosticLogger();

	const watchlistRepository = new CloudflareKvWatchlistRepository(kv);
	const targetPriceRepository = new CloudflareKvTargetPriceRepository(kv);
	const marketDataProvider: MarketDataProvider = new YahooFinanceAdapter(
		undefined,
		diagnosticLogger
	);
	const exchangeRateProvider: ExchangeRateProvider = new FrankfurterAdapter(
		undefined,
		diagnosticLogger
	);

	const watchlistService = new WatchlistService(watchlistRepository);
	const targetPriceService = new TargetPriceService(targetPriceRepository);
	const addStockToWatchlistService = new AddStockToWatchlistService(
		marketDataProvider,
		watchlistService
	);
	const watchlistQueryService = new WatchlistQueryService(
		watchlistRepository,
		targetPriceRepository,
		marketDataProvider,
		exchangeRateProvider,
		diagnosticLogger
	);
	// Reuses the same watchlistQueryService instance above — no second
	// WatchlistQueryService/repository/provider graph is constructed solely
	// for investment allocation (TASK-015 §6).
	const investmentAllocationService = new InvestmentAllocationService(watchlistQueryService);

	return {
		watchlistService,
		targetPriceService,
		addStockToWatchlistService,
		watchlistQueryService,
		investmentAllocationService,
		marketDataProvider
	};
}

export interface ResearchServices {
	researchQueryService: ResearchQueryService;
	researchMutationService: ResearchMutationService;
}

export interface ResearchCompositionOptions {
	/**
	 * SvelteKit's build-time `dev` flag and nothing else (ADR-014): it is one of
	 * the two explicit, request-independent ways to select the local default
	 * namespace. Passed in so this module never imports `$app/environment`.
	 */
	readonly developmentBuild: boolean;
	/** Injected server clock (O10b); defaults to the system clock. */
	readonly clock?: Clock;
	/** Injected review-ID generator; defaults to `crypto.randomUUID()`. */
	readonly generateReviewId?: () => string;
}

/**
 * Composition of the Research application services (TASK-050), deliberately
 * **separate** from `createApplicationServices`: Valuation routes never build a
 * Research repository, so a missing or misconfigured Research binding cannot
 * affect them, and Research requests never build a market-data or exchange-rate
 * provider. A missing binding or a wrong jurisdiction fails closed with a
 * `PersistenceError` (`500 PERSISTENCE_ERROR`) before any object is addressed.
 * Watchlist membership lookup (summaries only) reads the user's KV document and
 * therefore needs `WATCHLIST_KV` as well.
 */
export function createResearchServices(
	platform: App.Platform | undefined,
	options: ResearchCompositionOptions
): ResearchServices {
	if (!platform?.env) {
		throw new PlatformUnavailableError();
	}
	const kv = platform.env.WATCHLIST_KV;
	if (!kv) {
		throw new PlatformUnavailableError();
	}

	const diagnosticLogger = new ConsoleDiagnosticLogger();
	const researchRepository = createResearchRepository(
		platform.env,
		{ developmentBuild: options.developmentBuild },
		diagnosticLogger
	);

	return {
		researchQueryService: new ResearchQueryService(
			researchRepository,
			new CloudflareKvWatchlistRepository(kv),
			diagnosticLogger
		),
		researchMutationService: new ResearchMutationService(
			researchRepository,
			options.clock ?? systemClock,
			options.generateReviewId ?? (() => crypto.randomUUID()),
			diagnosticLogger
		)
	};
}
