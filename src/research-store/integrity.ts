import { deriveResearchSummary, selectCurrentReview } from '../lib/shared/researchSummary';
import { MAX_REVIEWS_PER_SYMBOL } from '../lib/shared/research';
import { reviewLogicalSize } from './logicalSize';
import {
	deriveCorrectionIds,
	loadSummaryRow,
	recordFromRow,
	summaryFromRow,
	type StoredReviewRow,
	type SummaryRow
} from './reviewRows';
import { SqlRunner, type StoreStorage } from './sqlRunner';

/**
 * Consistency oracle for tests and operator diagnostics: recomputes every
 * maintained value from the complete stored history and reports each
 * disagreement as a short, closed-vocabulary code (never row content). It is a
 * plain function over storage, **not** an RPC method, and it never repairs
 * anything: the summary is maintained transactionally, not repaired.
 *
 * An empty result means: the symbol counter equals the number of summary rows;
 * every review counter equals the real number of rows; every summary row equals
 * the summary derived by the shared pure functions from the complete history
 * (including the correction context); every stored logical size matches the
 * recomputed one; and no revision exceeds the store's revision counter.
 */
export function checkIntegrity(storage: StoreStorage): string[] {
	return storage.transactionSync(() => {
		const runner = new SqlRunner(storage.sql);
		const problems: string[] = [];
		const state = runner.first<{ generation: string; revision: number; symbol_count: number }>(
			'SELECT generation, revision, symbol_count FROM store_state WHERE id = 1'
		);
		if (state === undefined) {
			return ['store_state_missing'];
		}
		const summaries = runner.all<SummaryRow>('SELECT * FROM symbol_summary');
		if (summaries.length !== state.symbol_count) {
			problems.push('symbol_counter_mismatch');
		}
		const orphan = runner.first<{ symbol: string }>(
			'SELECT DISTINCT symbol FROM review WHERE symbol NOT IN (SELECT symbol FROM symbol_summary)'
		);
		if (orphan !== undefined) {
			problems.push('review_without_summary');
		}
		for (const row of summaries) {
			const reviewRows = runner.all<StoredReviewRow>(
				'SELECT * FROM review WHERE symbol = ?',
				row.symbol
			);
			const reviews = reviewRows.map(recordFromRow);
			if (reviewRows.length !== row.review_count) {
				problems.push(`review_counter_mismatch:${row.symbol}`);
			}
			if (reviewRows.length > MAX_REVIEWS_PER_SYMBOL) {
				problems.push(`over_review_capacity:${row.symbol}`);
			}
			const derived = deriveResearchSummary(row.symbol, reviews);
			const stored = loadSummaryRow(runner, row.symbol);
			if (
				derived === undefined ||
				stored === undefined ||
				JSON.stringify(derived) !== JSON.stringify(summaryFromRow(stored))
			) {
				problems.push(`summary_mismatch:${row.symbol}`);
			} else {
				const current = selectCurrentReview(reviews);
				const correction = deriveCorrectionIds(reviews, derived.currentReviewId);
				if (
					current === undefined ||
					correction.alternativeCurrentId !== stored.alternative_current_id ||
					correction.alternativeAnchorId !== stored.alternative_anchor_id
				) {
					problems.push(`correction_context_mismatch:${row.symbol}`);
				}
			}
			for (const reviewRow of reviewRows) {
				if (
					reviewRow.logical_size !==
					reviewLogicalSize(recordFromRow(reviewRow), reviewRow.source_url)
				) {
					problems.push(`logical_size_mismatch:${row.symbol}`);
				}
				if (reviewRow.last_modified_revision > row.state_revision) {
					problems.push(`review_revision_ahead_of_symbol:${row.symbol}`);
				}
			}
			if (row.state_revision > state.revision) {
				problems.push(`symbol_revision_ahead_of_store:${row.symbol}`);
			}
		}
		return problems;
	});
}
