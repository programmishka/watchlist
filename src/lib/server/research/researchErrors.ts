import type { ResearchConflictDetails, ResearchFieldErrorDto } from '../../shared/researchApi';
import { PersistenceError } from '../persistence/PersistenceError';

/**
 * Application-level Research errors (TASK-050). They know nothing about HTTP;
 * `mapErrorToResponse` is the one place that translates them. Messages are
 * fixed and never contain request values, user identity or storage detail.
 */

/** The path symbol is not a canonical stock symbol (after trim and uppercase). */
export class InvalidResearchSymbolError extends Error {
	constructor() {
		super('The Research symbol is invalid.');
		this.name = 'InvalidResearchSymbolError';
	}
}

/** One or more request fields are invalid. `fields` uses a closed reason vocabulary and never echoes values. */
export class ResearchValidationError extends Error {
	constructor(readonly fields: readonly ResearchFieldErrorDto[]) {
		super('The Research review is invalid.');
		this.name = 'ResearchValidationError';
	}
}

/**
 * The expected, typed outcomes of the store that the client can act on. Each
 * kind maps to one HTTP status and error code in `errorMapping.ts`.
 */
export type ResearchRejectionKind =
	/** Generation mismatch or stale symbol revision: reload, then retry with fresh preconditions. */
	| 'CONFLICT'
	/** The review to correct does not exist for the symbol. */
	| 'REVIEW_NOT_FOUND'
	/** The review exists but is not the current review; history is immutable. */
	| 'REVIEW_NOT_EDITABLE'
	/** The retry key was recognized with a different intent. */
	| 'RETRY_KEY_REUSED'
	| 'HISTORY_LIMIT_REACHED'
	| 'SYMBOL_LIMIT_REACHED'
	| 'STORAGE_BUDGET_EXCEEDED'
	/** Malformed or foreign history cursor. */
	| 'INVALID_CURSOR';

export class ResearchRejectedError extends Error {
	constructor(
		readonly kind: ResearchRejectionKind,
		/** The current version of the requesting user's own store, when the store reported one. */
		readonly current?: ResearchConflictDetails['current']
	) {
		super(`The Research operation was rejected (${kind}).`);
		this.name = 'ResearchRejectedError';
	}
}

/**
 * The store answered with something the application cannot act on and cannot
 * blame on the client: input the application had already validated, an
 * exhausted revision counter, or an outcome outside the contract. It is a
 * `PersistenceError`, so it surfaces as the generic `500 PERSISTENCE_ERROR`.
 */
export class ResearchStoreContractError extends PersistenceError {
	constructor() {
		super('The Research store returned an unusable outcome.');
		this.name = 'ResearchStoreContractError';
	}
}

/** The injected server clock produced no usable instant. The operation fails; validation is never skipped. */
export class InvalidResearchClockError extends Error {
	constructor() {
		super('The server clock is unusable.');
		this.name = 'InvalidResearchClockError';
	}
}
