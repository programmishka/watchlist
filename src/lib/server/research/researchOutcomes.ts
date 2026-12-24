import type { DiagnosticLogger } from '../diagnostics/DiagnosticLogger';
import { ResearchRejectedError, ResearchStoreContractError } from './researchErrors';
import { reportResearchAnomaly, type ResearchOperation } from './researchDiagnostics';
import type { StoreOutcome } from './researchStoreContract';

/**
 * Turns a discriminated store outcome into a value or an application error
 * (TASK-050). Classification is by the **typed outcome code only**: thrown
 * errors never reach this function (the repository already mapped them to a
 * generic `PersistenceError`) and nothing is ever classified by message text.
 */
export function unwrapStoreOutcome<T>(
	outcome: StoreOutcome<T>,
	operation: ResearchOperation,
	logger: DiagnosticLogger
): T {
	switch (outcome.status) {
		case 'ok':
			return outcome.value;
		case 'invalid':
			// The application validated the same input with the same validators first, so this is a
			// contract drift, not a client mistake. The field list is deliberately not logged.
			reportResearchAnomaly(logger, operation, 'store_rejected_input');
			throw new ResearchStoreContractError();
		case 'rejected': {
			const rejection = outcome.rejection;
			switch (rejection.code) {
				case 'GENERATION_MISMATCH':
					throw new ResearchRejectedError('CONFLICT', {
						generation: rejection.current.generation,
						revision: rejection.current.revision
					});
				case 'REVISION_CONFLICT':
					throw new ResearchRejectedError('CONFLICT', symbolVersion(rejection.current));
				case 'REVIEW_NOT_FOUND':
					throw new ResearchRejectedError('REVIEW_NOT_FOUND', symbolVersion(rejection.current));
				case 'REVIEW_NOT_CURRENT':
					throw new ResearchRejectedError('REVIEW_NOT_EDITABLE', symbolVersion(rejection.current));
				case 'RETRY_KEY_REUSED':
					throw new ResearchRejectedError('RETRY_KEY_REUSED');
				case 'REVIEW_LIMIT_REACHED':
					throw new ResearchRejectedError('HISTORY_LIMIT_REACHED');
				case 'SYMBOL_LIMIT_REACHED':
					throw new ResearchRejectedError('SYMBOL_LIMIT_REACHED');
				case 'STORAGE_BUDGET_EXCEEDED':
					throw new ResearchRejectedError('STORAGE_BUDGET_EXCEEDED');
				case 'INVALID_CURSOR':
					throw new ResearchRejectedError('INVALID_CURSOR');
				case 'REVISION_EXHAUSTED':
					// Practically unreachable (2^53 − 1 mutations) and not fixable by the client.
					reportResearchAnomaly(logger, operation, 'revision_exhausted');
					throw new ResearchStoreContractError();
				case 'HISTORY_CHANGED':
					// Only the history read can legitimately return this and it handles it itself.
					reportResearchAnomaly(logger, operation, 'unexpected_store_outcome');
					throw new ResearchStoreContractError();
				default:
					return assertNever(rejection, operation, logger);
			}
		}
		default:
			return assertNever(outcome, operation, logger);
	}
}

function symbolVersion(current: { generation: string; revision: number; symbolRevision: number }) {
	return {
		generation: current.generation,
		revision: current.revision,
		symbolRevision: current.symbolRevision
	};
}

function assertNever(_value: never, operation: ResearchOperation, logger: DiagnosticLogger): never {
	reportResearchAnomaly(logger, operation, 'unexpected_store_outcome');
	throw new ResearchStoreContractError();
}
