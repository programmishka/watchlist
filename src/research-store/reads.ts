import type {
	AssessedResearchDetail,
	ResearchDetail,
	ResearchHistoryPage,
	ResearchStoreVersion,
	StoreOutcome,
	SymbolVersion,
	VersionedResearchSummary
} from '../lib/server/research/researchStoreContract';
import { encodeHistoryCursor, decodeHistoryCursor } from './cursor';
import {
	correctionContextFromRow,
	loadHistoryRows,
	loadReview,
	loadSummaryRow,
	loadSummaryRows,
	StoredDataCorruptionError,
	summaryFromRow,
	versionedFromRow
} from './reviewRows';
import { SqlRunner, type SqlMeter, type StoreStorage } from './sqlRunner';

/**
 * Read operations. A read that needs several queries (state, summary row,
 * review rows) runs them **synchronously inside one `transactionSync`**:
 * nothing can interleave between the statements (a Durable Object processes
 * no other event while synchronous code runs, and the transaction makes the
 * snapshot explicit), so the version, the summary and the reviews of one
 * response always describe one single state. Reads never write and never
 * advance a revision.
 */

export interface StoreState {
	readonly generation: string;
	readonly revision: number;
	readonly symbolCount: number;
}

export function readStoreState(runner: SqlRunner): StoreState {
	const row = runner.first<{ generation: string; revision: number; symbol_count: number }>(
		'SELECT generation, revision, symbol_count FROM store_state WHERE id = 1'
	);
	if (row === undefined || !Number.isSafeInteger(row.revision)) {
		throw new StoredDataCorruptionError();
	}
	return { generation: row.generation, revision: row.revision, symbolCount: row.symbol_count };
}

export const toVersion = (state: StoreState): ResearchStoreVersion => ({
	generation: state.generation,
	revision: state.revision
});

export const toSymbolVersion = (state: StoreState, symbolRevision: number): SymbolVersion => ({
	generation: state.generation,
	revision: state.revision,
	symbolRevision
});

/** Authoritative detail of one symbol, read through the maintained summary row (a handful of rows). */
export function readDetail(runner: SqlRunner, symbol: string, state: StoreState): ResearchDetail {
	const row = loadSummaryRow(runner, symbol);
	if (row === undefined) {
		return { assessed: false, symbol, ...toSymbolVersion(state, 0) };
	}
	const current = loadReview(runner, symbol, row.current_review_id);
	if (current === undefined) {
		throw new StoredDataCorruptionError();
	}
	return {
		assessed: true,
		symbol,
		...toSymbolVersion(state, row.state_revision),
		summary: summaryFromRow(row),
		currentReview: versionedFromRow(current),
		correctionContext: correctionContextFromRow(runner, row)
	};
}

export function readAssessedDetail(
	runner: SqlRunner,
	symbol: string,
	state: StoreState
): AssessedResearchDetail {
	const detail = readDetail(runner, symbol, state);
	if (!detail.assessed) {
		throw new StoredDataCorruptionError();
	}
	return detail;
}

export function readSummaries(
	storage: StoreStorage,
	symbols: readonly string[],
	meter?: SqlMeter
): { generation: string; revision: number; summaries: VersionedResearchSummary[] } {
	return storage.transactionSync(() => {
		const runner = new SqlRunner(storage.sql, meter);
		const state = readStoreState(runner);
		const bySymbol = new Map(
			(symbols.length === 0 ? [] : loadSummaryRows(runner, symbols)).map((row) => [
				row.symbol,
				{ summary: summaryFromRow(row), symbolRevision: row.state_revision }
			])
		);
		const summaries: VersionedResearchSummary[] = [];
		for (const symbol of symbols) {
			const found = bySymbol.get(symbol);
			if (found !== undefined) {
				summaries.push(found);
			}
		}
		return { ...toVersion(state), summaries };
	});
}

export function readDetailSnapshot(
	storage: StoreStorage,
	symbol: string,
	meter?: SqlMeter
): ResearchDetail {
	return storage.transactionSync(() => {
		const runner = new SqlRunner(storage.sql, meter);
		return readDetail(runner, symbol, readStoreState(runner));
	});
}

export function readHistory(
	storage: StoreStorage,
	input: { symbol: string; limit: number; cursor?: string },
	meter?: SqlMeter
): StoreOutcome<ResearchHistoryPage> {
	return storage.transactionSync(() => {
		const runner = new SqlRunner(storage.sql, meter);
		const state = readStoreState(runner);
		const summary = loadSummaryRow(runner, input.symbol);
		const symbolRevision = summary?.state_revision ?? 0;
		const current = toSymbolVersion(state, symbolRevision);

		let after: { reviewedAt: string; createdAt: string; id: string } | undefined;
		if (input.cursor !== undefined) {
			const cursor = decodeHistoryCursor(input.cursor);
			if (cursor === undefined || cursor.symbol !== input.symbol) {
				return { status: 'rejected', rejection: { code: 'INVALID_CURSOR' } };
			}
			if (cursor.generation !== state.generation) {
				return {
					status: 'rejected',
					rejection: { code: 'GENERATION_MISMATCH', current: toVersion(state) }
				};
			}
			if (cursor.symbolRevision !== symbolRevision) {
				return { status: 'rejected', rejection: { code: 'HISTORY_CHANGED', current } };
			}
			after = cursor;
		}

		const rows =
			summary === undefined ? [] : loadHistoryRows(runner, input.symbol, input.limit, after);
		const page = rows.slice(0, input.limit);
		const last = page[page.length - 1];
		return {
			status: 'ok',
			value: {
				symbol: input.symbol,
				...current,
				reviews: page.map(versionedFromRow),
				...(rows.length > input.limit &&
					last !== undefined && {
						nextCursor: encodeHistoryCursor({
							generation: state.generation,
							symbol: input.symbol,
							symbolRevision,
							reviewedAt: last.reviewed_at,
							createdAt: last.created_at,
							id: last.id
						})
					})
			}
		};
	});
}
