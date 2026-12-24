import type { DiagnosticLogger } from '../diagnostics/DiagnosticLogger';
import { PersistenceError } from '../persistence/PersistenceError';
import { InvalidUserIdError } from '../persistence/UserId';
import type { ResearchRepository } from './ResearchRepository';
import {
	ResearchStorageConfigurationError,
	type ResearchObjectResolver
} from './researchStorageConfig';
import type { ResearchStoreOperations } from './researchStoreContract';

type Operation = keyof ResearchStoreOperations;

/**
 * `ResearchRepository` backed by the per-user Durable Object (ADR-013). It is
 * the only class that knows a Durable Object exists.
 *
 * Error contract: typed outcomes of the store pass through unchanged. An
 * unusable user identity and a deployment misconfiguration propagate as their
 * own errors (an invariant violation and a configuration `PersistenceError`).
 * **Every other thrown error** — whatever its type, name or message, which are
 * unreliable across the development proxy and may embed SQL or row content — is
 * replaced by one generic `PersistenceError` without a cause; an allowlisted
 * diagnostic records only the operation. Errors are never classified by text.
 */
export class DurableObjectResearchRepository implements ResearchRepository {
	constructor(
		private readonly objects: ResearchObjectResolver<ResearchStoreOperations>,
		private readonly logger?: DiagnosticLogger
	) {}

	getSummaries(userId: string, symbols: readonly string[]) {
		return this.call('getSummaries', userId, (store) => store.getSummaries(symbols));
	}

	getDetail(userId: string, symbol: string) {
		return this.call('getDetail', userId, (store) => store.getDetail(symbol));
	}

	getHistory(userId: string, request: Parameters<ResearchRepository['getHistory']>[1]) {
		return this.call('getHistory', userId, (store) => store.getHistory(request));
	}

	appendReview(userId: string, command: Parameters<ResearchRepository['appendReview']>[1]) {
		return this.call('appendReview', userId, (store) => store.appendReview(command));
	}

	editCurrentReview(
		userId: string,
		command: Parameters<ResearchRepository['editCurrentReview']>[1]
	) {
		return this.call('editCurrentReview', userId, (store) => store.editCurrentReview(command));
	}

	private async call<T>(
		operation: Operation,
		userId: string,
		invoke: (store: ResearchStoreOperations) => Promise<T>
	): Promise<T> {
		try {
			return await invoke(this.objects.objectFor(userId));
		} catch (error) {
			if (
				error instanceof InvalidUserIdError ||
				error instanceof ResearchStorageConfigurationError
			) {
				throw error;
			}
			this.logger?.error('research_persistence_failure', {
				operation,
				reason: 'storage_call_failed'
			});
			throw new PersistenceError('Research storage operation failed.');
		}
	}
}
