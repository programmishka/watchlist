import { describe, expect, it } from 'vitest';
import { InvestmentAllocationService } from '../investment-allocation/InvestmentAllocationService';
import { AddStockToWatchlistService } from '../watchlist/AddStockToWatchlistService';
import { WatchlistQueryService } from '../watchlist/WatchlistQueryService';
import { WatchlistService } from '../watchlist/WatchlistService';
import { TargetPriceService } from '../target-price/TargetPriceService';
import { ResearchMutationService } from '../research/ResearchMutationService';
import { ResearchQueryService } from '../research/ResearchQueryService';
import { ResearchStorageConfigurationError } from '../research/researchStorageConfig';
import {
	createApplicationServices,
	createResearchServices,
	PlatformUnavailableError
} from './createApplicationServices';

class FakeKv {
	async get(): Promise<string | null> {
		return null;
	}
	async put(): Promise<void> {}
}

describe('createApplicationServices', () => {
	it('throws PlatformUnavailableError when platform is undefined', () => {
		expect(() => createApplicationServices(undefined)).toThrow(PlatformUnavailableError);
	});

	it('throws PlatformUnavailableError when the WATCHLIST_KV binding is missing', () => {
		const platform = { env: {} } as unknown as App.Platform;

		expect(() => createApplicationServices(platform)).toThrow(PlatformUnavailableError);
	});

	it('constructs the full application service graph from a KV binding, without live network access', () => {
		const platform = { env: { WATCHLIST_KV: new FakeKv() } } as unknown as App.Platform;

		const services = createApplicationServices(platform);

		expect(services.watchlistService).toBeInstanceOf(WatchlistService);
		expect(services.targetPriceService).toBeInstanceOf(TargetPriceService);
		expect(services.addStockToWatchlistService).toBeInstanceOf(AddStockToWatchlistService);
		expect(services.watchlistQueryService).toBeInstanceOf(WatchlistQueryService);
		expect(services.investmentAllocationService).toBeInstanceOf(InvestmentAllocationService);
		expect(services.marketDataProvider).toBeDefined();
	});
});

const namespaceDouble = {
	idFromName: () => ({}),
	get: () => ({}),
	jurisdiction: () => namespaceDouble
};

describe('createApplicationServices without Research infrastructure (TASK-050)', () => {
	it('builds the Valuation graph from the KV binding alone, with no Research binding or variable', () => {
		const platform = { env: { WATCHLIST_KV: new FakeKv() } } as unknown as App.Platform;
		expect(() => createApplicationServices(platform)).not.toThrow();
		expect(Object.keys(createApplicationServices(platform)).sort()).toEqual([
			'addStockToWatchlistService',
			'investmentAllocationService',
			'marketDataProvider',
			'targetPriceService',
			'watchlistQueryService',
			'watchlistService'
		]);
	});

	it('still builds when the Research configuration is wrong', () => {
		const platform = {
			env: { WATCHLIST_KV: new FakeKv(), RESEARCH_STORE_JURISDICTION: 'definitely-wrong' }
		} as unknown as App.Platform;
		expect(() => createApplicationServices(platform)).not.toThrow();
	});
});

describe('createResearchServices', () => {
	const platform = (env: Record<string, unknown>) => ({ env }) as unknown as App.Platform;

	it('throws PlatformUnavailableError without a platform or without the KV binding', () => {
		expect(() => createResearchServices(undefined, { developmentBuild: true })).toThrow(
			PlatformUnavailableError
		);
		expect(() =>
			createResearchServices(
				platform({ RESEARCH_STORE: namespaceDouble, RESEARCH_STORE_JURISDICTION: 'eu' }),
				{ developmentBuild: true }
			)
		).toThrow(PlatformUnavailableError);
	});

	it('fails closed as a configuration PersistenceError when the Research binding is missing', () => {
		expect(() =>
			createResearchServices(
				platform({ WATCHLIST_KV: new FakeKv(), RESEARCH_STORE_JURISDICTION: 'eu' }),
				{ developmentBuild: false }
			)
		).toThrow(ResearchStorageConfigurationError);
	});

	it('fails closed for any deployed jurisdiction other than "eu", and never falls back', () => {
		for (const jurisdiction of [undefined, '', 'us', 'EU', 'none']) {
			expect(() =>
				createResearchServices(
					platform({
						WATCHLIST_KV: new FakeKv(),
						RESEARCH_STORE: namespaceDouble,
						RESEARCH_STORE_JURISDICTION: jurisdiction
					}),
					{ developmentBuild: false }
				)
			).toThrow(ResearchStorageConfigurationError);
		}
	});

	it('builds the query and mutation services without any market-data or exchange-rate provider', () => {
		const services = createResearchServices(
			platform({
				WATCHLIST_KV: new FakeKv(),
				RESEARCH_STORE: namespaceDouble,
				RESEARCH_STORE_JURISDICTION: 'eu'
			}),
			{ developmentBuild: false }
		);
		expect(services.researchQueryService).toBeInstanceOf(ResearchQueryService);
		expect(services.researchMutationService).toBeInstanceOf(ResearchMutationService);
		expect(Object.keys(services).sort()).toEqual([
			'researchMutationService',
			'researchQueryService'
		]);
	});

	it('accepts the build-time development flag instead of a jurisdiction variable', () => {
		expect(() =>
			createResearchServices(
				platform({ WATCHLIST_KV: new FakeKv(), RESEARCH_STORE: namespaceDouble }),
				{ developmentBuild: true }
			)
		).not.toThrow();
	});
});
