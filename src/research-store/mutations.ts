import type {
	ResearchMutationResult,
	StoreInputError,
	StoreOutcome,
	StoreRejection
} from '../lib/server/research/researchStoreContract';
import type { ResearchError } from '../lib/shared/research';
import { appendReview, editCurrentReview } from '../lib/shared/researchLifecycle';
import type { ResearchStoreLimits } from './limits';
import { reviewLogicalSize } from './logicalSize';
import type { PreparedAppend, PreparedEdit } from './prepare';
import { readAssessedDetail, readStoreState, toSymbolVersion, toVersion } from './reads';
import {
	deriveCorrectionIds,
	findCreateRetry,
	findEditRetry,
	insertReview,
	insertSummaryRow,
	loadReview,
	loadSchedulingHistory,
	loadSummaryRow,
	StoredDataCorruptionError,
	updateReviewContent,
	updateSummaryRow,
	versionedFromRow,
	type StoredReviewRow
} from './reviewRows';
import { SqlRunner, type SqlMeter, type StoreStorage } from './sqlRunner';

/**
 * Transactional mutations (ADR-013, ADR-015, ADR-016).
 *
 * ## Transaction integrity
 *
 * Asynchronous work (validation, canonical hashing) is finished before these
 * functions run. Each mutation is **one synchronous `transactionSync`** with
 * no `await` inside: it reads the authoritative state, checks the
 * preconditions and capacities, calls the shared pure lifecycle, writes the
 * review, the summary, the revision, the retry identity and the counters, and
 * finally checks the actual physical size. Correctness comes from that atomic
 * read-check-write, never from assuming that requests are serialized:
 * asynchronous RPC calls of one user can interleave at their `await` points.
 *
 * **Every failure leaves through a private sentinel.** A rejection is *thrown*
 * as `Rollback` and caught **outside** `transactionSync`; merely *returning* a
 * rejection from inside the callback after writing would commit those writes
 * (demonstrated by TASK-048a's negative control). The sentinel is used even
 * for rejections that happen before the first write, so there is exactly one
 * way out of a failing mutation. Unexpected exceptions roll back the same way
 * and propagate; the adapter maps them to a generic `PERSISTENCE_ERROR`.
 *
 * ## Order of checks (ADR-015)
 *
 * 1. generation; 2. recognized retry identity (replay or key reuse);
 * 3. the symbol-revision precondition; 4. current-review identity (edit);
 * 5. capacity (200 reviews, 1,000 symbols); 6. counter overflow; 7. the pure
 * lifecycle; then the writes; then the physical size check. A replay therefore
 * never increments a revision or counter, never consumes capacity and is
 * answered even when the symbol is full or its original revision is stale.
 */

class Rollback extends Error {
	constructor(
		readonly outcome:
			| { readonly status: 'invalid'; readonly errors: readonly StoreInputError[] }
			| { readonly status: 'rejected'; readonly rejection: StoreRejection }
	) {
		super('rollback');
		this.name = 'Rollback';
	}
}

function reject(rejection: StoreRejection): never {
	throw new Rollback({ status: 'rejected', rejection });
}

function runTransaction(
	storage: StoreStorage,
	body: () => ResearchMutationResult
): StoreOutcome<ResearchMutationResult> {
	try {
		return { status: 'ok', value: storage.transactionSync(body) };
	} catch (error) {
		if (error instanceof Rollback) {
			return error.outcome;
		}
		throw error;
	}
}

function asInputErrors(errors: readonly ResearchError[]): StoreInputError[] {
	return errors.map(({ field, code }) => ({ field, code }));
}

function replay(
	runner: SqlRunner,
	symbol: string,
	reviewId: string,
	state: ReturnType<typeof readStoreState>
): ResearchMutationResult {
	const row = loadReview(runner, symbol, reviewId);
	if (row === undefined) {
		throw new StoredDataCorruptionError();
	}
	return {
		replayed: true,
		review: versionedFromRow(row),
		detail: readAssessedDetail(runner, symbol, state)
	};
}

function checkBudget(runner: SqlRunner, limits: ResearchStoreLimits): void {
	// The ACTUAL physical size after every write of this mutation (review row,
	// indexes, summary, counters, retry metadata), including the pending writes of
	// this transaction. Never an estimate. Throwing the sentinel rolls them all back.
	if (runner.databaseSize > limits.storageBudgetBytes) {
		reject({ code: 'STORAGE_BUDGET_EXCEEDED' });
	}
}

export function commitAppend(
	storage: StoreStorage,
	limits: ResearchStoreLimits,
	input: PreparedAppend,
	meter?: SqlMeter
): StoreOutcome<ResearchMutationResult> {
	return runTransaction(storage, () => {
		const runner = new SqlRunner(storage.sql, meter);
		const state = readStoreState(runner);
		const { symbol } = input;

		// 1. Generation: a request based on another recovery epoch never matches.
		if (input.expectedGeneration !== state.generation) {
			reject({ code: 'GENERATION_MISMATCH', current: toVersion(state) });
		}

		// 2. Recognized retry identity: scoped by generation, symbol and operation.
		const retry = findCreateRetry(runner, state.generation, symbol, input.retryKey);
		if (retry !== undefined) {
			if (retry.hash !== input.requestHash) {
				reject({ code: 'RETRY_KEY_REUSED' });
			}
			return replay(runner, symbol, retry.reviewId, state);
		}

		// 3. Optional symbol precondition (omitted: independent appends both succeed).
		const existing = loadSummaryRow(runner, symbol);
		const symbolRevision = existing?.state_revision ?? 0;
		if (
			input.expectedSymbolRevision !== undefined &&
			input.expectedSymbolRevision !== symbolRevision
		) {
			reject({ code: 'REVISION_CONFLICT', current: toSymbolVersion(state, symbolRevision) });
		}

		// 5. Capacity from the maintained counters (no COUNT(*)).
		if (existing !== undefined && existing.review_count >= limits.maxReviewsPerSymbol) {
			reject({ code: 'REVIEW_LIMIT_REACHED' });
		}
		if (existing === undefined && state.symbolCount >= limits.maxSymbols) {
			reject({ code: 'SYMBOL_LIMIT_REACHED' });
		}
		// 6. The mutation counter never wraps.
		if (state.revision >= Number.MAX_SAFE_INTEGER) {
			reject({ code: 'REVISION_EXHAUSTED' });
		}

		// 7. The shared pure lifecycle over the authoritative, complete history.
		const history = loadSchedulingHistory(runner, symbol);
		if (existing !== undefined && history.length !== existing.review_count) {
			throw new StoredDataCorruptionError();
		}
		const result = appendReview({
			symbol,
			reviews: history,
			draft: input.draft,
			id: input.reviewId,
			createdAt: input.createdAt
		});
		if (!result.ok) {
			throw new Rollback({ status: 'invalid', errors: asInputErrors(result.errors) });
		}
		const { review, summary, reviews } = result.value;

		// Writes.
		const revision = state.revision + 1;
		insertReview(runner, symbol, review, revision, {
			generation: state.generation,
			key: input.retryKey,
			hash: input.requestHash
		});
		const correction = deriveCorrectionIds(reviews, summary.currentReviewId);
		const write = { summary, stateRevision: revision, ...correction };
		if (existing === undefined) {
			insertSummaryRow(runner, write);
		} else {
			updateSummaryRow(runner, write);
		}
		runner.run(
			'UPDATE store_state SET revision = ?, symbol_count = ? WHERE id = 1',
			revision,
			state.symbolCount + (existing === undefined ? 1 : 0)
		);

		// An append always grows logical content: check the real size.
		checkBudget(runner, limits);

		const after = { ...state, revision };
		const row = loadReview(runner, symbol, review.id);
		if (row === undefined) {
			throw new StoredDataCorruptionError();
		}
		return {
			replayed: false,
			review: versionedFromRow(row),
			detail: readAssessedDetail(runner, symbol, after)
		};
	});
}

export function commitEdit(
	storage: StoreStorage,
	limits: ResearchStoreLimits,
	input: PreparedEdit,
	meter?: SqlMeter
): StoreOutcome<ResearchMutationResult> {
	return runTransaction(storage, () => {
		const runner = new SqlRunner(storage.sql, meter);
		const state = readStoreState(runner);
		const { symbol } = input;

		// 1. Generation.
		if (input.expectedGeneration !== state.generation) {
			reject({ code: 'GENERATION_MISMATCH', current: toVersion(state) });
		}

		// 2. Latest accepted edit retry identity, even when its revision is now stale.
		const retry = findEditRetry(runner, state.generation, symbol, input.retryKey);
		if (retry !== undefined) {
			if (retry.hash !== input.requestHash) {
				reject({ code: 'RETRY_KEY_REUSED' });
			}
			return replay(runner, symbol, retry.reviewId, state);
		}

		// 3. The symbol's state revision. Other symbols never cause a conflict here.
		const existing = loadSummaryRow(runner, symbol);
		const symbolRevision = existing?.state_revision ?? 0;
		const current = toSymbolVersion(state, symbolRevision);
		if (input.expectedSymbolRevision !== symbolRevision) {
			reject({ code: 'REVISION_CONFLICT', current });
		}
		// 4. Current-review identity, checked on the authoritative history.
		if (existing === undefined) {
			reject({ code: 'REVIEW_NOT_FOUND', current });
		}
		if (state.revision >= Number.MAX_SAFE_INTEGER) {
			reject({ code: 'REVISION_EXHAUSTED' });
		}

		const history = loadSchedulingHistory(runner, symbol);
		if (existing !== undefined && history.length !== existing.review_count) {
			throw new StoredDataCorruptionError();
		}
		const previous = runner.first<
			Pick<StoredReviewRow, 'logical_size' | 'source_url' | 'reassessment_triggers'>
		>(
			'SELECT logical_size, source_url, reassessment_triggers FROM review WHERE symbol = ? AND id = ?',
			symbol,
			input.reviewId
		);
		// The scheduling history carries no free text, so an omitted triggers
		// intent (an application that predates the field) is resolved here to
		// the stored text; the request hash still covers the omission itself.
		const storedTriggers = previous?.reassessment_triggers ?? undefined;
		const draft =
			input.draft.reassessmentTriggers === undefined && storedTriggers !== undefined
				? { ...input.draft, reassessmentTriggers: storedTriggers }
				: input.draft;
		const result = editCurrentReview({ symbol, reviews: history, reviewId: input.reviewId, draft });
		if (!result.ok) {
			if (result.errors.some((error) => error.code === 'REVIEW_NOT_FOUND')) {
				reject({ code: 'REVIEW_NOT_FOUND', current });
			}
			if (result.errors.some((error) => error.code === 'REVIEW_NOT_CURRENT')) {
				reject({ code: 'REVIEW_NOT_CURRENT', current });
			}
			throw new Rollback({ status: 'invalid', errors: asInputErrors(result.errors) });
		}
		const { review, summary, reviews } = result.value;
		if (previous === undefined) {
			throw new StoredDataCorruptionError();
		}

		// Writes: column-level, only the current review. An accepted no-op edit is
		// a revisioned mutation: it advances the revision and replaces the latest
		// edit retry identity, so a stale retry can never mutate later.
		const revision = state.revision + 1;
		const logicalSize = reviewLogicalSize(review, previous.source_url);
		updateReviewContent(runner, symbol, review, logicalSize, revision, {
			generation: state.generation,
			key: input.retryKey,
			hash: input.requestHash
		});
		const correction = deriveCorrectionIds(reviews, summary.currentReviewId);
		updateSummaryRow(runner, { summary, stateRevision: revision, ...correction });
		runner.run('UPDATE store_state SET revision = ? WHERE id = 1', revision);

		// Only a logically growing correction needs the physical size check.
		// Neutral and shrinking corrections are admitted at the budget boundary.
		if (logicalSize > previous.logical_size) {
			checkBudget(runner, limits);
		}

		const after = { ...state, revision };
		const row = loadReview(runner, symbol, review.id);
		if (row === undefined) {
			throw new StoredDataCorruptionError();
		}
		return {
			replayed: false,
			review: versionedFromRow(row),
			detail: readAssessedDetail(runner, symbol, after)
		};
	});
}
