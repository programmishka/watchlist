import { DurableObject } from 'cloudflare:workers';
import type {
	AppendReviewCommand,
	EditCurrentReviewCommand,
	ResearchDetail,
	ResearchHistoryPage,
	ResearchHistoryRequest,
	ResearchMutationResult,
	ResearchStoreOperations,
	ResearchSummariesResult,
	StoreOutcome
} from '../lib/server/research/researchStoreContract';
import { DEFAULT_RESEARCH_STORE_LIMITS, type ResearchStoreLimits } from './limits';
import { commitAppend, commitEdit } from './mutations';
import {
	prepareAppend,
	prepareEdit,
	prepareHistoryRequest,
	prepareSymbols,
	validateCanonicalSymbol
} from './prepare';
import { readDetailSnapshot, readHistory, readSummaries } from './reads';
import {
	NOT_STARTED,
	platformRecovery,
	startRecoveryGate,
	type ClosedReason,
	type PointInTimeRecovery,
	type RecoveryGate
} from './recovery';
import { RECOVERY_JURISDICTION, type RecoveryEnvironment } from './recoveryConfig';
import { StoredDataCorruptionError } from './reviewRows';
import { CorruptSchemaMetadataError, ensureSchema, UnsupportedSchemaVersionError } from './schema';

/**
 * Test-only seams: integration tests inject small limits, and a simulated
 * point-in-time recovery with the default namespace (`workerd` implements
 * neither PITR nor jurisdictions). Deployed objects use the defaults.
 */
export interface ResearchStoreOptions {
	readonly limits?: () => ResearchStoreLimits;
	readonly recovery?: {
		readonly pitr: PointInTimeRecovery;
		readonly jurisdiction: string | undefined;
	};
}

/** Thrown inside `#guard` while the recovery gate is closed; logged with its reason only. */
class ResearchStoreClosedError extends Error {
	constructor(readonly reason: ClosedReason) {
		super('Research store is closed.');
		this.name = 'ResearchStoreClosedError';
	}
}

type Operation = 'getSummaries' | 'getDetail' | 'getHistory' | 'appendReview' | 'editCurrentReview';

/**
 * Closed vocabulary for failure diagnostics. Error messages and names of
 * unexpected exceptions can embed SQL text or row content (notes, URLs), so
 * they are never logged, never forwarded and never used for classification.
 */
function failureCategory(error: unknown): string {
	if (error instanceof ResearchStoreClosedError) {
		return error.reason;
	}
	if (error instanceof UnsupportedSchemaVersionError) {
		return 'unsupported_schema';
	}
	if (error instanceof CorruptSchemaMetadataError || error instanceof StoredDataCorruptionError) {
		return 'corrupt_data';
	}
	return 'unexpected';
}

/**
 * The per-user Research object: one SQLite-backed Durable Object per
 * authenticated user holding all of that user's Research (ADR-013). The object
 * identity is the user, so no method takes a user ID and no method can reach
 * another user's data.
 *
 * Every public method of this class is reachable over RPC by any Worker bound
 * to it, so the class exposes **only** the five operations of
 * `ResearchStoreOperations`: no recovery, repair, export or administrative
 * method exists. Generation renewal and the integrity check are plain
 * functions over storage that no RPC caller can invoke.
 *
 * Recovery (ADR-017) is driven by storage-Worker configuration, never by a
 * caller: the recovery gate is evaluated at every start, after the schema and
 * before any request, and while it is closed every method fails generically
 * before touching storage.
 *
 * Expected failures are typed outcomes. Anything thrown is an infrastructure
 * failure: it is logged with allowlisted context only and rethrown as one
 * generic error, so SQL text, identities, notes and URLs never cross the
 * boundary. The adapter maps every thrown error to `PERSISTENCE_ERROR`.
 */
export class ResearchStore
	extends DurableObject<RecoveryEnvironment>
	implements ResearchStoreOperations
{
	readonly #limits: () => ResearchStoreLimits;
	/** Closed until the start below completes; a failed start never opens it. */
	#gate: RecoveryGate = NOT_STARTED;

	constructor(ctx: DurableObjectState, env: RecoveryEnvironment, options?: ResearchStoreOptions) {
		super(ctx, env);
		this.#limits = options?.limits ?? (() => DEFAULT_RESEARCH_STORE_LIMITS);
		const recovery = options?.recovery ?? {
			pitr: platformRecovery(ctx),
			jurisdiction: RECOVERY_JURISDICTION
		};
		// Schema creation and migration, then the recovery gate, complete before any
		// request is delivered. A newer, unsupported schema throws here and is never reset.
		ctx.blockConcurrencyWhile(async () => {
			const created = ensureSchema(ctx.storage) === 0;
			this.#gate = await startRecoveryGate({
				storage: ctx.storage,
				identity: ctx.id,
				env,
				created,
				...recovery
			});
		});
	}

	async getSummaries(symbols: readonly string[]): Promise<StoreOutcome<ResearchSummariesResult>> {
		return this.#guard('getSummaries', async () => {
			const prepared = prepareSymbols(symbols);
			if (!prepared.ok) {
				return { status: 'invalid', errors: prepared.errors };
			}
			return { status: 'ok', value: readSummaries(this.ctx.storage, prepared.value) };
		});
	}

	async getDetail(symbol: string): Promise<StoreOutcome<ResearchDetail>> {
		return this.#guard('getDetail', async () => {
			const error = validateCanonicalSymbol(symbol);
			if (error !== undefined) {
				return { status: 'invalid', errors: [error] };
			}
			return { status: 'ok', value: readDetailSnapshot(this.ctx.storage, symbol) };
		});
	}

	async getHistory(request: ResearchHistoryRequest): Promise<StoreOutcome<ResearchHistoryPage>> {
		return this.#guard('getHistory', async () => {
			const prepared = prepareHistoryRequest(request);
			if (!prepared.ok) {
				return { status: 'invalid', errors: prepared.errors };
			}
			return readHistory(this.ctx.storage, prepared.value);
		});
	}

	async appendReview(command: AppendReviewCommand): Promise<StoreOutcome<ResearchMutationResult>> {
		return this.#guard('appendReview', async () => {
			const prepared = await prepareAppend(command);
			if (!prepared.ok) {
				return { status: 'invalid', errors: prepared.errors };
			}
			// No await from here on: one synchronous transaction.
			return commitAppend(this.ctx.storage, this.#limits(), prepared.value);
		});
	}

	async editCurrentReview(
		command: EditCurrentReviewCommand
	): Promise<StoreOutcome<ResearchMutationResult>> {
		return this.#guard('editCurrentReview', async () => {
			const prepared = await prepareEdit(command);
			if (!prepared.ok) {
				return { status: 'invalid', errors: prepared.errors };
			}
			return commitEdit(this.ctx.storage, this.#limits(), prepared.value);
		});
	}

	async #guard<T>(operation: Operation, body: () => Promise<T>): Promise<T> {
		try {
			if (!this.#gate.serve) {
				throw new ResearchStoreClosedError(this.#gate.reason);
			}
			return await body();
		} catch (error) {
			console.error('research_store_failure', {
				operation,
				errorCategory: failureCategory(error)
			});
			// Deliberately without `cause`: the original error can embed SQL text or row content.
			// eslint-disable-next-line preserve-caught-error
			throw new Error('Research store operation failed.');
		}
	}
}
