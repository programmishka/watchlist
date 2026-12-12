import { PersistenceError } from '../persistence/PersistenceError';
import { assertValidUserId } from '../persistence/UserId';
import type { ResearchStoreOperations } from './researchStoreContract';

/**
 * Object identity and jurisdiction for the Research storage (ADR-014).
 *
 * - **Deployed:** the configured jurisdiction must be exactly `eu`. Object
 *   IDs are `namespace.jurisdiction('eu').idFromName(userId)` and nothing
 *   else: no keyed hash, no global fallback. A missing, empty, differently
 *   spelled or otherwise different value fails closed with a configuration
 *   error **before** any object is addressed. A jurisdiction names a different,
 *   empty object, so the default namespace is never a "close enough" fallback.
 * - **Local only:** `workerd` cannot emulate jurisdictions (it throws
 *   `Jurisdiction restrictions are not implemented in workerd.`), so local
 *   runs use the default namespace through exactly two explicit paths that a
 *   request can never influence: the build-time `developmentBuild` flag
 *   (SvelteKit's `dev`, never true in a deployed bundle), and the visibly named
 *   value `LOCAL_DEVELOPMENT_ONLY_DEFAULT_NAMESPACE` passed by the local
 *   `npm run preview` script (`--var`). Committed configuration and the deploy
 *   scripts never contain that value (a test enforces it).
 * - The user ID is validated with the shared identity policy and then used
 *   **exactly as issued**: never trimmed, case-folded, normalized, truncated or
 *   hashed.
 */

export const RESEARCH_EU_JURISDICTION = 'eu';
export const LOCAL_ONLY_DEFAULT_NAMESPACE = 'LOCAL_DEVELOPMENT_ONLY_DEFAULT_NAMESPACE';

export type ResearchStorageConfigurationReason = 'missing-binding' | 'invalid-jurisdiction';

/**
 * Deployment misconfiguration. It is a `PersistenceError`, so it surfaces as the
 * generic `500 PERSISTENCE_ERROR`; the message carries only a bounded reason
 * and never the configured value.
 */
export class ResearchStorageConfigurationError extends PersistenceError {
	constructor(readonly reason: ResearchStorageConfigurationReason) {
		super(`Research storage is not configured correctly (${reason}).`);
		this.name = 'ResearchStorageConfigurationError';
	}
}

/** The part of a Durable Object namespace the resolver uses. */
export interface ResearchObjectNamespace<Stub extends ResearchStoreOperations> {
	idFromName(name: string): DurableObjectId;
	get(id: DurableObjectId): Stub;
	jurisdiction(jurisdiction: 'eu'): ResearchObjectNamespace<Stub>;
}

export interface ResearchStorageEnvironment<Stub extends ResearchStoreOperations> {
	readonly RESEARCH_STORE?: ResearchObjectNamespace<Stub>;
	readonly RESEARCH_STORE_JURISDICTION?: string;
}

export interface ResearchObjectResolver<Stub extends ResearchStoreOperations> {
	/** The user's own object. Throws `InvalidUserIdError` for an unusable identity, before touching any namespace. */
	objectFor(userId: string): Stub;
}

export type ResearchStorageMode = 'eu' | 'local-default-namespace';

/** Decides the mode from configuration. Throws a configuration error instead of ever choosing a fallback. */
export function resolveResearchStorageMode(
	configuredJurisdiction: unknown,
	developmentBuild: boolean
): ResearchStorageMode {
	if (developmentBuild) {
		return 'local-default-namespace';
	}
	if (configuredJurisdiction === RESEARCH_EU_JURISDICTION) {
		return 'eu';
	}
	if (configuredJurisdiction === LOCAL_ONLY_DEFAULT_NAMESPACE) {
		return 'local-default-namespace';
	}
	throw new ResearchStorageConfigurationError('invalid-jurisdiction');
}

export function createResearchObjectResolver<Stub extends ResearchStoreOperations>(
	env: ResearchStorageEnvironment<Stub> | undefined,
	options: { readonly developmentBuild: boolean }
): ResearchObjectResolver<Stub> {
	const mode = resolveResearchStorageMode(
		env?.RESEARCH_STORE_JURISDICTION,
		options.developmentBuild
	);
	const binding = env?.RESEARCH_STORE;
	if (binding === undefined || binding === null) {
		throw new ResearchStorageConfigurationError('missing-binding');
	}
	return {
		objectFor(userId: string): Stub {
			assertValidUserId(userId);
			const namespace = mode === 'eu' ? binding.jurisdiction(RESEARCH_EU_JURISDICTION) : binding;
			return namespace.get(namespace.idFromName(userId));
		}
	};
}
