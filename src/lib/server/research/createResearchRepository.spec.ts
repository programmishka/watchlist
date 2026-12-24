import { describe, expect, it } from 'vitest';
import { PersistenceError } from '../persistence/PersistenceError';
import { createResearchRepository } from './createResearchRepository';
import { ResearchStorageConfigurationError } from './researchStorageConfig';

const namespace = () => ({
	idFromName: () => ({}) as DurableObjectId,
	get: () => ({
		getDetail: async () => ({ status: 'invalid', errors: [] })
	}),
	jurisdiction: () => namespace()
});

describe('createResearchRepository', () => {
	it('throws a configuration PersistenceError for a deployed environment without the EU jurisdiction', () => {
		const env = {
			RESEARCH_STORE: namespace() as unknown as Env['RESEARCH_STORE'],
			RESEARCH_STORE_JURISDICTION: 'us' as 'eu'
		};
		expect(() => createResearchRepository(env, { developmentBuild: false })).toThrow(
			ResearchStorageConfigurationError
		);
		expect(() => createResearchRepository(env, { developmentBuild: false })).toThrow(
			PersistenceError
		);
		expect(() => createResearchRepository(undefined, { developmentBuild: false })).toThrow(
			ResearchStorageConfigurationError
		);
	});

	it('builds a repository for the EU configuration and for the local development build', async () => {
		const env = {
			RESEARCH_STORE: namespace() as unknown as Env['RESEARCH_STORE'],
			RESEARCH_STORE_JURISDICTION: 'eu' as const
		};
		for (const developmentBuild of [false, true]) {
			const repository = createResearchRepository(env, { developmentBuild });
			expect(await repository.getDetail('user', 'AAPL')).toEqual({ status: 'invalid', errors: [] });
		}
	});
});
