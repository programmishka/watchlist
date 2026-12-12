import type { DiagnosticLogger } from '../diagnostics/DiagnosticLogger';
import { DurableObjectResearchRepository } from './DurableObjectResearchRepository';
import type { ResearchRepository } from './ResearchRepository';
import { createResearchObjectResolver } from './researchStorageConfig';

/**
 * Builds the production `ResearchRepository` from the Worker's bindings
 * (ADR-013, ADR-014). `developmentBuild` must be SvelteKit's build-time `dev`
 * flag and nothing else: it is the only way the default (non-jurisdiction)
 * namespace is selected besides the visibly named local-preview value, and
 * neither can be influenced by a request. A missing binding or a jurisdiction
 * other than `eu` throws before any object is addressed.
 *
 * Not wired into `createApplicationServices` yet: the Research application
 * service, routes and DTOs belong to TASK-050, so no running code path uses
 * this factory.
 */
export function createResearchRepository(
	env: Pick<Env, 'RESEARCH_STORE' | 'RESEARCH_STORE_JURISDICTION'> | undefined,
	options: { readonly developmentBuild: boolean },
	logger?: DiagnosticLogger
): ResearchRepository {
	return new DurableObjectResearchRepository(createResearchObjectResolver(env, options), logger);
}
