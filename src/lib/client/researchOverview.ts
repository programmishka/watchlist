import type { FiscalPeriod } from '../shared/fiscalPeriod';
import type { ResearchSummary, ReviewFrequency } from '../shared/research';
import { compareFiscalCheckpoints } from '../shared/researchSchedule';
import { formatStockCount, MAX_COMPANY_NAME_FILTER_LENGTH } from './watchlistFilter';
import {
	formatFiscalPeriod,
	formatReviewDate,
	formatReviewFrequency,
	MISSING_RESEARCH_VALUE,
	notScheduledReason,
	nextReviewScheduleLabel,
	presentIndicator,
	THESIS_STATUS_LABELS,
	type ResearchIndicatorState
} from './researchPresentation';

/**
 * Pure, DOM-free model of the Research Overview (TASK-052): the row model, the
 * seven-state classification, count reconciliation, filtering, semantic
 * sorting and the cell wording. It derives everything from the indicator
 * states the Research workspace already holds (the existing summaries); it
 * calls no API and holds no state, and it never infers a due date, an
 * overdue status or a cross-company urgency from a fiscal period.
 */

// ---------------------------------------------------------------------------
// Seven-state classification
// ---------------------------------------------------------------------------

/**
 * The seven states of a stock's Research status. The first four are
 * *confirmed*; the last three are *technical* (no authoritative answer): they
 * are never counted as Not assessed.
 */
export const RESEARCH_STATUS_KEYS = [
	'intact',
	'under-observation',
	'at-risk',
	'not-assessed',
	'loading',
	'unavailable',
	'not-loaded'
] as const;
export type ResearchStatusKey = (typeof RESEARCH_STATUS_KEYS)[number];

/** The four dashboard tiles, in display order. */
export const CONFIRMED_STATUS_KEYS = [
	'intact',
	'under-observation',
	'at-risk',
	'not-assessed'
] as const satisfies readonly ResearchStatusKey[];

export const TECHNICAL_STATUS_KEYS = [
	'loading',
	'unavailable',
	'not-loaded'
] as const satisfies readonly ResearchStatusKey[];

export type ResearchStatusFilter = 'all' | ResearchStatusKey;

export const RESEARCH_STATUS_LABELS: Readonly<Record<ResearchStatusKey, string>> = {
	intact: THESIS_STATUS_LABELS.INTACT,
	'under-observation': THESIS_STATUS_LABELS.UNDER_OBSERVATION,
	'at-risk': THESIS_STATUS_LABELS.AT_RISK,
	'not-assessed': 'Not assessed',
	loading: 'Loading research',
	unavailable: 'Research unavailable',
	'not-loaded': 'Research not loaded'
};

export function isTechnicalStatus(key: ResearchStatusKey): boolean {
	return (TECHNICAL_STATUS_KEYS as readonly string[]).includes(key);
}

export function statusKeyOf(state: ResearchIndicatorState): ResearchStatusKey {
	switch (state.kind) {
		case 'loading':
			return 'loading';
		case 'unavailable':
			return 'unavailable';
		case 'unknown':
			return 'not-loaded';
		case 'not-assessed':
			return 'not-assessed';
		case 'assessed':
			return state.summary.thesisStatus === 'INTACT'
				? 'intact'
				: state.summary.thesisStatus === 'UNDER_OBSERVATION'
					? 'under-observation'
					: 'at-risk';
	}
}

// ---------------------------------------------------------------------------
// Row model and counts
// ---------------------------------------------------------------------------

/** What the page knows of one member of the active Watchlist: nothing but identity and name. */
export interface ResearchOverviewStock {
	readonly symbol: string;
	readonly name?: string;
}

export interface ResearchOverviewRow {
	/** The symbol exactly as the Watchlist stores and shows it. */
	readonly symbol: string;
	readonly name?: string;
	readonly state: ResearchIndicatorState;
	readonly status: ResearchStatusKey;
	/** Present only for an assessed stock. */
	readonly summary?: ResearchSummary;
}

export function buildOverviewRows(
	stocks: readonly ResearchOverviewStock[],
	stateFor: (symbol: string) => ResearchIndicatorState
): ResearchOverviewRow[] {
	return stocks.map((stock) => {
		const state = stateFor(stock.symbol);
		return {
			symbol: stock.symbol,
			name: stock.name,
			state,
			status: statusKeyOf(state),
			summary: state.kind === 'assessed' ? state.summary : undefined
		};
	});
}

export interface ResearchOverviewCounts {
	/** The complete active membership, never the filtered rows. */
	readonly total: number;
	readonly byStatus: Readonly<Record<ResearchStatusKey, number>>;
	/** Intact + Under observation + At risk + Not assessed. */
	readonly confirmed: number;
	/** Loading + unavailable + not loaded: stocks without an authoritative answer. */
	readonly technical: number;
}

/**
 * Counts every row exactly once, so `confirmed + technical === total` always
 * holds, including for symbols beyond a truncated membership response.
 */
export function countOverviewRows(rows: readonly ResearchOverviewRow[]): ResearchOverviewCounts {
	const byStatus = Object.fromEntries(RESEARCH_STATUS_KEYS.map((key) => [key, 0])) as Record<
		ResearchStatusKey,
		number
	>;
	for (const row of rows) {
		byStatus[row.status]++;
	}
	const confirmed = CONFIRMED_STATUS_KEYS.reduce((sum, key) => sum + byStatus[key], 0);
	const technical = TECHNICAL_STATUS_KEYS.reduce((sum, key) => sum + byStatus[key], 0);
	return { total: rows.length, byStatus, confirmed, technical };
}

// ---------------------------------------------------------------------------
// Filtering
// ---------------------------------------------------------------------------

export interface ResearchOverviewFilters {
	readonly nameFilter: string;
	readonly statusFilter: ResearchStatusFilter;
}

export const DEFAULT_RESEARCH_FILTERS: ResearchOverviewFilters = Object.freeze({
	nameFilter: '',
	statusFilter: 'all'
});

export function isResearchFilterActive(filters: ResearchOverviewFilters): boolean {
	return filters.nameFilter.trim() !== '' || filters.statusFilter !== 'all';
}

/**
 * Company-name matching reuses the Valuation semantics: case-insensitive
 * substring on the name only, the bounded input length, a stock without a
 * name never matching a non-empty filter. Combined with the status filter by
 * AND.
 */
export function filterOverviewRows(
	rows: readonly ResearchOverviewRow[],
	filters: ResearchOverviewFilters
): ResearchOverviewRow[] {
	const needle = filters.nameFilter.trim().slice(0, MAX_COMPANY_NAME_FILTER_LENGTH).toLowerCase();
	return rows.filter(
		(row) =>
			(filters.statusFilter === 'all' || row.status === filters.statusFilter) &&
			(needle === '' || (row.name?.toLowerCase().includes(needle) ?? false))
	);
}

/** Selecting the selected tile again restores All statuses. */
export function toggleStatusFilter(
	current: ResearchStatusFilter,
	selected: ResearchStatusKey
): ResearchStatusFilter {
	return current === selected ? 'all' : selected;
}

/** `Total: N stocks · Filtered: M stocks`, with the existing Valuation wording. */
export function overviewCountText(total: number, filtered: number, isFiltered: boolean): string {
	return formatStockCount(total, filtered, isFiltered);
}

// ---------------------------------------------------------------------------
// Sorting
// ---------------------------------------------------------------------------

export type ResearchOverviewSortColumn =
	| 'symbol'
	| 'name'
	| 'thesisStatus'
	| 'lastReview'
	| 'latestEarningsPeriod'
	| 'reviewFrequency'
	| 'nextReviewPeriod';

export type ResearchSortDirection = 'asc' | 'desc';

export interface ResearchOverviewSort {
	readonly column: ResearchOverviewSortColumn;
	readonly direction: ResearchSortDirection;
}

/** Company name ascending, matching the Valuation default. */
export const DEFAULT_RESEARCH_SORT: ResearchOverviewSort = Object.freeze({
	column: 'name',
	direction: 'asc'
});

export interface ResearchOverviewColumn {
	readonly key: ResearchOverviewSortColumn;
	readonly label: string;
}

/** The seven columns in display order; the Table headers and the Cards sort selector share this list. */
export const RESEARCH_OVERVIEW_COLUMNS: readonly ResearchOverviewColumn[] = [
	{ key: 'symbol', label: 'Symbol' },
	{ key: 'name', label: 'Name' },
	{ key: 'thesisStatus', label: 'Thesis status' },
	{ key: 'lastReview', label: 'Last review' },
	{ key: 'latestEarningsPeriod', label: 'Latest reviewed earnings period' },
	{ key: 'reviewFrequency', label: 'Review frequency' },
	{ key: 'nextReviewPeriod', label: 'Next review period' }
];

/**
 * Thesis status, ascending: At risk, Under observation, Intact, Not assessed.
 * The three technical states have no rank: they are unknown, not a position
 * in this order, so they sort after every confirmed state in both directions.
 */
const THESIS_SORT_RANK: Readonly<Partial<Record<ResearchStatusKey, number>>> = {
	'at-risk': 0,
	'under-observation': 1,
	intact: 2,
	'not-assessed': 3
};

/**
 * Review frequency, ascending: the shortest cadence first (Quarterly,
 * Semi-annually, Annually). A review without a frequency is missing.
 */
const FREQUENCY_SORT_RANK: Readonly<Record<ReviewFrequency, number>> = {
	QUARTERLY: 0,
	SEMI_ANNUALLY: 1,
	ANNUALLY: 2
};

const collator = new Intl.Collator(undefined, { sensitivity: 'base' });

/** `undefined` is a missing value, which always sorts last. */
type SortValue =
	| { kind: 'text'; value: string }
	| { kind: 'number'; value: number }
	| { kind: 'period'; value: FiscalPeriod };

function sortValueOf(
	row: ResearchOverviewRow,
	column: ResearchOverviewSortColumn
): SortValue | undefined {
	switch (column) {
		case 'symbol':
			return { kind: 'text', value: row.symbol };
		case 'name':
			return row.name === undefined ? undefined : { kind: 'text', value: row.name };
		case 'thesisStatus': {
			const rank = THESIS_SORT_RANK[row.status];
			return rank === undefined ? undefined : { kind: 'number', value: rank };
		}
		case 'lastReview':
			// The canonical date-only `YYYY-MM-DD` orders correctly as text, in any locale.
			return row.summary === undefined
				? undefined
				: { kind: 'text', value: row.summary.lastFundamentalReviewDate };
		case 'latestEarningsPeriod':
			return row.summary?.lastReviewedEarningsPeriod === undefined
				? undefined
				: { kind: 'period', value: row.summary.lastReviewedEarningsPeriod };
		case 'reviewFrequency':
			return row.summary?.reviewFrequency === undefined
				? undefined
				: { kind: 'number', value: FREQUENCY_SORT_RANK[row.summary.reviewFrequency] };
		case 'nextReviewPeriod':
			return row.summary?.nextReviewPeriod === undefined
				? undefined
				: { kind: 'period', value: row.summary.nextReviewPeriod };
	}
}

function compareValues(a: SortValue, b: SortValue, column: ResearchOverviewSortColumn): number {
	if (a.kind === 'number' && b.kind === 'number') {
		return a.value - b.value;
	}
	if (a.kind === 'period' && b.kind === 'period') {
		// Fiscal year, then the shared checkpoint: Q2/H1 and Q4/H2/FY are equivalent (a tie).
		return compareFiscalCheckpoints(a.value, b.value);
	}
	if (a.kind === 'text' && b.kind === 'text') {
		return column === 'lastReview'
			? a.value < b.value
				? -1
				: a.value > b.value
					? 1
					: 0
			: collator.compare(a.value, b.value);
	}
	return 0;
}

/**
 * Sorts by semantic values (never formatted strings). Returns a new array.
 * Missing values (and the technical states, for the thesis column) sort last
 * in both directions; equal values keep their input order in both directions.
 */
export function sortOverviewRows(
	rows: readonly ResearchOverviewRow[],
	sort: ResearchOverviewSort
): ResearchOverviewRow[] {
	const { column, direction } = sort;
	return rows
		.map((row, index) => ({ row, index, value: sortValueOf(row, column) }))
		.sort((a, b) => {
			if (a.value === undefined || b.value === undefined) {
				if (a.value === undefined && b.value === undefined) {
					return a.index - b.index;
				}
				return a.value === undefined ? 1 : -1;
			}
			const result = compareValues(a.value, b.value, column);
			if (result === 0) {
				return a.index - b.index;
			}
			return direction === 'asc' ? result : -result;
		})
		.map(({ row }) => row);
}

/**
 * First activation of a column sorts ascending; activating the active column
 * toggles the direction (the Valuation convention).
 */
export function toggleOverviewSort(
	current: ResearchOverviewSort,
	column: ResearchOverviewSortColumn
): ResearchOverviewSort {
	if (current.column === column) {
		return { column, direction: current.direction === 'asc' ? 'desc' : 'asc' };
	}
	return { column, direction: 'asc' };
}

// ---------------------------------------------------------------------------
// Cell wording
// ---------------------------------------------------------------------------

export interface OverviewCell {
	readonly text: string;
	/** Native tooltip with the full or explanatory text. */
	readonly title?: string;
	/** No value: the dash placeholder, or a confirmed absence worded in words. */
	readonly missing: boolean;
}

export interface OverviewNextPeriodCell extends OverviewCell {
	/** `Automatic schedule` / `Manual schedule`; absent when nothing is scheduled. */
	readonly schedule?: string;
}

export interface OverviewRowPresentation {
	readonly lastReview: OverviewCell;
	readonly latestEarningsPeriod: OverviewCell;
	readonly reviewFrequency: OverviewCell;
	readonly nextReviewPeriod: OverviewNextPeriodCell;
}

function dash(title: string | undefined): OverviewCell {
	return { text: MISSING_RESEARCH_VALUE, title, missing: true };
}

/**
 * The text of the four review cells. Only a *confirmed* absence is worded
 * (Not scheduled, Not set); everything the application cannot know (not
 * assessed, loading, unavailable, not loaded) is the dash placeholder with an
 * explanation, so unknown data is never presented as a fact. A fiscal period
 * is shown as reported and is never a calendar due date.
 */
export function presentOverviewRow(row: ResearchOverviewRow): OverviewRowPresentation {
	const summary = row.summary;
	if (summary === undefined) {
		const reason =
			row.status === 'not-assessed'
				? 'No research review has been recorded for this stock.'
				: presentIndicator(row.state).description;
		return {
			lastReview: dash(reason),
			latestEarningsPeriod: dash(reason),
			reviewFrequency: dash(reason),
			nextReviewPeriod: dash(reason)
		};
	}

	const earnings = summary.lastReviewedEarningsPeriod;
	const next = summary.nextReviewPeriod;
	return {
		lastReview: {
			text: formatReviewDate(summary.lastFundamentalReviewDate),
			missing: false
		},
		latestEarningsPeriod:
			earnings === undefined
				? dash('No earnings review with a reporting period has been recorded yet.')
				: { text: formatFiscalPeriod(earnings), missing: false },
		reviewFrequency: {
			text: formatReviewFrequency(summary.reviewFrequency),
			missing: summary.reviewFrequency === undefined
		},
		nextReviewPeriod:
			next === undefined
				? { text: 'Not scheduled', title: notScheduledReason(summary), missing: true }
				: {
						text: formatFiscalPeriod(next),
						schedule: nextReviewScheduleLabel(summary.nextReviewPeriodSource),
						title: `${formatFiscalPeriod(next)} (${nextReviewScheduleLabel(summary.nextReviewPeriodSource)}). A fiscal period, not a calendar due date.`,
						missing: false
					}
	};
}

// ---------------------------------------------------------------------------
// Responsive presentation
// ---------------------------------------------------------------------------

export type ResearchOverviewMode = 'table' | 'cards';

/**
 * Table/Cards breakpoint of the Research Overview, measured independently of
 * the Valuation breakpoint (see `ARCHITECTURE.md`, Research Overview). The
 * Research table's minimum width is `RESEARCH_TABLE_MIN_WIDTH_REM`; the page
 * reserves 2rem of horizontal inset around it. 67rem: explicit columns sized
 * for the widest fallback font (see `ResearchOverviewTable.svelte`) plus an
 * 11rem floor for Name, so the breakpoint is 1104 px (TASK-063).
 */
export const RESEARCH_TABLE_MIN_WIDTH_REM = 67;
export const RESEARCH_TABLE_BREAKPOINT_PX = (RESEARCH_TABLE_MIN_WIDTH_REM + 2) * 16;

export function overviewModeForWidth(width: number): ResearchOverviewMode {
	return width >= RESEARCH_TABLE_BREAKPOINT_PX ? 'table' : 'cards';
}
