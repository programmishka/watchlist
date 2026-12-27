import type {
	CorrectionContext,
	SchedulingReview,
	VersionedReview
} from '../lib/server/research/researchStoreContract';
import { copyFiscalPeriod, isFiscalPeriod, type FiscalPeriod } from '../lib/shared/fiscalPeriod';
import type {
	NextReviewPeriodSource,
	ResearchReviewRecord,
	ResearchSummary,
	ReviewFrequency,
	ReviewType,
	ThesisStatus
} from '../lib/shared/research';
import { selectCurrentReview, selectEarningsAnchor } from '../lib/shared/researchSummary';
import { reviewLogicalSize } from './logicalSize';
import type { SqlRunner } from './sqlRunner';

/**
 * SQL access and row mapping for reviews and maintained summaries. This is the
 * only module that knows the table layout besides `schema.ts`. Every external
 * value is a bound parameter; the only interpolated text are fixed column
 * lists defined here.
 */

export class StoredDataCorruptionError extends Error {
	constructor() {
		super('Stored Research data is inconsistent.');
		this.name = 'StoredDataCorruptionError';
	}
}

type Nullable<T> = T | null;

export interface ReviewRow extends Record<string, SqlStorageValue> {
	symbol: string;
	id: string;
	created_at: string;
	reviewed_at: string;
	review_type: string;
	reporting_year: Nullable<number>;
	reporting_period: Nullable<string>;
	thesis_status: string;
	review_frequency: Nullable<string>;
	override_year: Nullable<number>;
	override_period: Nullable<string>;
	monitoring_focus: Nullable<string>;
	comment: Nullable<string>;
	reassessment_triggers: Nullable<string>;
	planned_year: Nullable<number>;
	planned_period: Nullable<string>;
	logical_size: number;
	last_modified_revision: number;
}

/**
 * A review row including the retired `source_url` column. Legacy Source link
 * values are kept, never written and never mapped into the domain; only the
 * logical size still accounts for them.
 */
export interface StoredReviewRow extends ReviewRow {
	source_url: Nullable<string>;
}

export type SchedulingRow = Pick<
	ReviewRow,
	| 'id'
	| 'created_at'
	| 'reviewed_at'
	| 'review_type'
	| 'reporting_year'
	| 'reporting_period'
	| 'thesis_status'
	| 'review_frequency'
	| 'override_year'
	| 'override_period'
>;

const SCHEDULING_COLUMNS =
	'id, created_at, reviewed_at, review_type, reporting_year, reporting_period, thesis_status, review_frequency, override_year, override_period';
const REVIEW_COLUMNS = `symbol, ${SCHEDULING_COLUMNS}, monitoring_focus, comment, reassessment_triggers, planned_year, planned_period, logical_size, last_modified_revision`;

function period(year: Nullable<number>, label: Nullable<string>): FiscalPeriod | undefined {
	if (year === null && label === null) {
		return undefined;
	}
	const candidate = { fiscalYear: year, period: label };
	if (!isFiscalPeriod(candidate)) {
		throw new StoredDataCorruptionError();
	}
	return copyFiscalPeriod(candidate);
}

function schedulingFromRow(row: SchedulingRow): SchedulingReview {
	const reportingPeriod = period(row.reporting_year, row.reporting_period);
	const override = period(row.override_year, row.override_period);
	return {
		id: row.id,
		createdAt: row.created_at,
		reviewedAt: row.reviewed_at,
		reviewType: row.review_type as ReviewType,
		thesisStatus: row.thesis_status as ThesisStatus,
		...(reportingPeriod !== undefined && { reportingPeriod }),
		...(row.review_frequency !== null && {
			reviewFrequency: row.review_frequency as ReviewFrequency
		}),
		...(override !== undefined && { nextReviewPeriodOverride: override })
	};
}

/** Maps a full row to the domain record, omitting absent optional keys exactly like the lifecycle does. */
export function recordFromRow(row: ReviewRow): ResearchReviewRecord {
	const planned = period(row.planned_year, row.planned_period);
	return {
		...schedulingFromRow(row),
		...(row.monitoring_focus !== null && { monitoringFocus: row.monitoring_focus }),
		...(row.comment !== null && { comment: row.comment }),
		...(row.reassessment_triggers !== null && {
			reassessmentTriggers: row.reassessment_triggers
		}),
		...(planned !== undefined && { effectivePlannedPeriod: planned })
	};
}

export function versionedFromRow(row: ReviewRow): VersionedReview {
	return { review: recordFromRow(row), lastModifiedRevision: row.last_modified_revision };
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

/**
 * The scheduling fields of every review of a symbol: the "complete history"
 * the shared lifecycle and summary functions need. Free text is not loaded:
 * it is irrelevant to scheduling and can be several kilobytes per review. The
 * number of rows read is the symbol's review count, bounded by the 200-review
 * capacity.
 */
export function loadSchedulingHistory(runner: SqlRunner, symbol: string): SchedulingReview[] {
	return runner
		.all<SchedulingRow>(`SELECT ${SCHEDULING_COLUMNS} FROM review WHERE symbol = ?`, symbol)
		.map(schedulingFromRow);
}

export function loadReview(runner: SqlRunner, symbol: string, id: string): ReviewRow | undefined {
	return runner.first<ReviewRow>(
		`SELECT ${REVIEW_COLUMNS} FROM review WHERE symbol = ? AND id = ?`,
		symbol,
		id
	);
}

function loadScheduling(
	runner: SqlRunner,
	symbol: string,
	id: Nullable<string>
): SchedulingReview | undefined {
	if (id === null) {
		return undefined;
	}
	const row = runner.first<SchedulingRow>(
		`SELECT ${SCHEDULING_COLUMNS} FROM review WHERE symbol = ? AND id = ?`,
		symbol,
		id
	);
	if (row === undefined) {
		throw new StoredDataCorruptionError();
	}
	return schedulingFromRow(row);
}

/**
 * One page of history in the domain order. `after` is a keyset position
 * (strictly after it in `DESC` order). Fetches `limit + 1` rows so the caller
 * can tell whether another page follows.
 */
export function loadHistoryRows(
	runner: SqlRunner,
	symbol: string,
	limit: number,
	after?: { reviewedAt: string; createdAt: string; id: string }
): ReviewRow[] {
	const order = 'ORDER BY reviewed_at DESC, created_at DESC, id DESC LIMIT ?';
	if (after === undefined) {
		return runner.all<ReviewRow>(
			`SELECT ${REVIEW_COLUMNS} FROM review WHERE symbol = ? ${order}`,
			symbol,
			limit + 1
		);
	}
	return runner.all<ReviewRow>(
		`SELECT ${REVIEW_COLUMNS} FROM review
		 WHERE symbol = ? AND (reviewed_at, created_at, id) < (?, ?, ?) ${order}`,
		symbol,
		after.reviewedAt,
		after.createdAt,
		after.id,
		limit + 1
	);
}

// ---------------------------------------------------------------------------
// Summary rows (maintained in the mutation transaction)
// ---------------------------------------------------------------------------

export interface SummaryRow extends Record<string, SqlStorageValue> {
	symbol: string;
	review_count: number;
	state_revision: number;
	current_review_id: string;
	thesis_status: string;
	review_frequency: Nullable<string>;
	last_review_date: string;
	anchor_year: Nullable<number>;
	anchor_period: Nullable<string>;
	next_year: Nullable<number>;
	next_period: Nullable<string>;
	next_source: Nullable<string>;
	alternative_current_id: Nullable<string>;
	alternative_anchor_id: Nullable<string>;
}

const SUMMARY_COLUMNS =
	'symbol, review_count, state_revision, current_review_id, thesis_status, review_frequency, last_review_date, anchor_year, anchor_period, next_year, next_period, next_source, alternative_current_id, alternative_anchor_id';

export function loadSummaryRow(runner: SqlRunner, symbol: string): SummaryRow | undefined {
	return runner.first<SummaryRow>(
		`SELECT ${SUMMARY_COLUMNS} FROM symbol_summary WHERE symbol = ?`,
		symbol
	);
}

/**
 * Summaries of many symbols, one primary-key lookup each. Measured on real
 * SQLite (TASK-049): a lookup reads exactly one row per symbol, whereas an
 * `IN (...)` list costs two rows per symbol and `json_each` three, and a Durable
 * Object statement accepts at most 100 bound parameters anyway. The statements
 * are synchronous local calls inside one snapshot, not billed requests. Only
 * the requested symbols are read; there is no scan over all of a user's
 * summaries and no history is loaded.
 */
export function loadSummaryRows(runner: SqlRunner, symbols: readonly string[]): SummaryRow[] {
	const rows: SummaryRow[] = [];
	for (const symbol of symbols) {
		const row = loadSummaryRow(runner, symbol);
		if (row !== undefined) {
			rows.push(row);
		}
	}
	return rows;
}

export function summaryFromRow(row: SummaryRow): ResearchSummary {
	const anchor = period(row.anchor_year, row.anchor_period);
	const next = period(row.next_year, row.next_period);
	return {
		symbol: row.symbol,
		thesisStatus: row.thesis_status as ThesisStatus,
		...(row.review_frequency !== null && {
			reviewFrequency: row.review_frequency as ReviewFrequency
		}),
		lastFundamentalReviewDate: row.last_review_date,
		...(anchor !== undefined && { lastReviewedEarningsPeriod: anchor }),
		...(next !== undefined &&
			row.next_source !== null && {
				nextReviewPeriod: next,
				nextReviewPeriodSource: row.next_source as NextReviewPeriodSource
			}),
		currentReviewId: row.current_review_id,
		reviewCount: row.review_count
	};
}

export function correctionContextFromRow(runner: SqlRunner, row: SummaryRow): CorrectionContext {
	const alternativeCurrent = loadScheduling(runner, row.symbol, row.alternative_current_id);
	const alternativeAnchor = loadScheduling(runner, row.symbol, row.alternative_anchor_id);
	return {
		...(alternativeCurrent !== undefined && { alternativeCurrent }),
		...(alternativeAnchor !== undefined && { alternativeAnchor })
	};
}

/**
 * The correction context of a complete history, derived with the shared pure
 * functions: the review that would become current and the anchor that would
 * remain if the current review were set aside.
 */
export function deriveCorrectionIds(
	history: readonly SchedulingReview[],
	currentReviewId: string
): { alternativeCurrentId: Nullable<string>; alternativeAnchorId: Nullable<string> } {
	const rest = history.filter((review) => review.id !== currentReviewId);
	return {
		alternativeCurrentId: selectCurrentReview(rest)?.id ?? null,
		alternativeAnchorId: selectEarningsAnchor(rest)?.id ?? null
	};
}

export interface SummaryWrite {
	readonly summary: ResearchSummary;
	readonly stateRevision: number;
	readonly alternativeCurrentId: Nullable<string>;
	readonly alternativeAnchorId: Nullable<string>;
}

function summaryParams(write: SummaryWrite): SqlStorageValue[] {
	const { summary } = write;
	return [
		summary.reviewCount,
		write.stateRevision,
		summary.currentReviewId,
		summary.thesisStatus,
		summary.reviewFrequency ?? null,
		summary.lastFundamentalReviewDate,
		summary.lastReviewedEarningsPeriod?.fiscalYear ?? null,
		summary.lastReviewedEarningsPeriod?.period ?? null,
		summary.nextReviewPeriod?.fiscalYear ?? null,
		summary.nextReviewPeriod?.period ?? null,
		summary.nextReviewPeriodSource ?? null,
		write.alternativeCurrentId,
		write.alternativeAnchorId
	];
}

export function insertSummaryRow(runner: SqlRunner, write: SummaryWrite): void {
	runner.run(
		`INSERT INTO symbol_summary (review_count, state_revision, current_review_id, thesis_status,
			review_frequency, last_review_date, anchor_year, anchor_period, next_year, next_period,
			next_source, alternative_current_id, alternative_anchor_id, symbol)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		...summaryParams(write),
		write.summary.symbol
	);
}

export function updateSummaryRow(runner: SqlRunner, write: SummaryWrite): void {
	runner.run(
		`UPDATE symbol_summary SET review_count = ?, state_revision = ?, current_review_id = ?,
			thesis_status = ?, review_frequency = ?, last_review_date = ?, anchor_year = ?,
			anchor_period = ?, next_year = ?, next_period = ?, next_source = ?,
			alternative_current_id = ?, alternative_anchor_id = ?
		 WHERE symbol = ?`,
		...summaryParams(write),
		write.summary.symbol
	);
}

// ---------------------------------------------------------------------------
// Review writes
// ---------------------------------------------------------------------------

export interface RetryIdentity {
	readonly generation: string;
	readonly key: string;
	readonly hash: string;
}

export function insertReview(
	runner: SqlRunner,
	symbol: string,
	review: ResearchReviewRecord,
	revision: number,
	create: RetryIdentity
): void {
	runner.run(
		`INSERT INTO review (symbol, id, created_at, reviewed_at, review_type, reporting_year,
			reporting_period, thesis_status, review_frequency, override_year, override_period,
			monitoring_focus, comment, reassessment_triggers, planned_year, planned_period, logical_size,
			last_modified_revision, create_generation, create_key, create_hash)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		symbol,
		review.id,
		review.createdAt,
		review.reviewedAt,
		review.reviewType,
		review.reportingPeriod?.fiscalYear ?? null,
		review.reportingPeriod?.period ?? null,
		review.thesisStatus,
		review.reviewFrequency ?? null,
		review.nextReviewPeriodOverride?.fiscalYear ?? null,
		review.nextReviewPeriodOverride?.period ?? null,
		review.monitoringFocus ?? null,
		review.comment ?? null,
		review.reassessmentTriggers ?? null,
		review.effectivePlannedPeriod?.fiscalYear ?? null,
		review.effectivePlannedPeriod?.period ?? null,
		// A new review never has a Source link.
		reviewLogicalSize(review, null),
		revision,
		create.generation,
		create.key,
		create.hash
	);
}

/**
 * Column-level correction of the current review. Only the mutable content, the
 * plan snapshot, the size, the last-modified revision and the latest edit
 * retry identity are written; `id`, `created_at`, the immutable create retry
 * identity and the retired `source_url` are never touched, and columns added
 * by a newer deployment are left alone. `logicalSize` must account for the
 * row's retained Source link (see `reviewLogicalSize`).
 */
export function updateReviewContent(
	runner: SqlRunner,
	symbol: string,
	review: ResearchReviewRecord,
	logicalSize: number,
	revision: number,
	edit: RetryIdentity
): void {
	runner.run(
		`UPDATE review SET reviewed_at = ?, review_type = ?, reporting_year = ?, reporting_period = ?,
			thesis_status = ?, review_frequency = ?, override_year = ?, override_period = ?,
			monitoring_focus = ?, comment = ?, reassessment_triggers = ?, planned_year = ?, planned_period = ?,
			logical_size = ?, last_modified_revision = ?, edit_generation = ?, edit_key = ?, edit_hash = ?
		 WHERE symbol = ? AND id = ?`,
		review.reviewedAt,
		review.reviewType,
		review.reportingPeriod?.fiscalYear ?? null,
		review.reportingPeriod?.period ?? null,
		review.thesisStatus,
		review.reviewFrequency ?? null,
		review.nextReviewPeriodOverride?.fiscalYear ?? null,
		review.nextReviewPeriodOverride?.period ?? null,
		review.monitoringFocus ?? null,
		review.comment ?? null,
		review.reassessmentTriggers ?? null,
		review.effectivePlannedPeriod?.fiscalYear ?? null,
		review.effectivePlannedPeriod?.period ?? null,
		logicalSize,
		revision,
		edit.generation,
		edit.key,
		edit.hash,
		symbol,
		review.id
	);
}

// ---------------------------------------------------------------------------
// Retry lookup
// ---------------------------------------------------------------------------

export interface RecognizedRetry {
	readonly reviewId: string;
	readonly hash: string;
}

export function findCreateRetry(
	runner: SqlRunner,
	generation: string,
	symbol: string,
	key: string
): RecognizedRetry | undefined {
	const row = runner.first<{ id: string; create_hash: string }>(
		'SELECT id, create_hash FROM review WHERE create_generation = ? AND symbol = ? AND create_key = ?',
		generation,
		symbol,
		key
	);
	return row === undefined ? undefined : { reviewId: row.id, hash: row.create_hash };
}

export function findEditRetry(
	runner: SqlRunner,
	generation: string,
	symbol: string,
	key: string
): RecognizedRetry | undefined {
	const row = runner.first<{ id: string; edit_hash: string }>(
		'SELECT id, edit_hash FROM review WHERE edit_generation = ? AND symbol = ? AND edit_key = ?',
		generation,
		symbol,
		key
	);
	return row === undefined ? undefined : { reviewId: row.id, hash: row.edit_hash };
}
