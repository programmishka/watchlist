import { describe, expect, it } from 'vitest';
import type { ResearchSummary } from '../shared/research';
import {
	buildOverviewRows,
	countOverviewRows,
	DEFAULT_RESEARCH_FILTERS,
	DEFAULT_RESEARCH_SORT,
	filterOverviewRows,
	isResearchFilterActive,
	overviewCountText,
	overviewModeForWidth,
	presentOverviewRow,
	RESEARCH_OVERVIEW_COLUMNS,
	RESEARCH_STATUS_KEYS,
	RESEARCH_TABLE_BREAKPOINT_PX,
	sortOverviewRows,
	statusKeyOf,
	toggleOverviewSort,
	toggleStatusFilter,
	type ResearchOverviewRow,
	type ResearchOverviewSortColumn,
	type ResearchStatusKey
} from './researchOverview';
import type { ResearchIndicatorState } from './researchPresentation';
import { summary } from './researchTestFixtures';

function assessed(overrides: Partial<ResearchSummary> = {}): ResearchIndicatorState {
	return { kind: 'assessed', summary: summary('X', overrides) };
}

const STATES: Readonly<Record<ResearchStatusKey, ResearchIndicatorState>> = {
	intact: assessed({ thesisStatus: 'INTACT' }),
	'under-observation': assessed({ thesisStatus: 'UNDER_OBSERVATION' }),
	'at-risk': assessed({ thesisStatus: 'AT_RISK' }),
	'not-assessed': { kind: 'not-assessed' },
	loading: { kind: 'loading' },
	unavailable: { kind: 'unavailable' },
	'not-loaded': { kind: 'unknown', truncated: false }
};

function row(
	symbol: string,
	state: ResearchIndicatorState,
	name: string | null = symbol
): ResearchOverviewRow {
	return buildOverviewRows([{ symbol, name: name ?? undefined }], () => state)[0];
}

function symbols(rows: readonly ResearchOverviewRow[]): string[] {
	return rows.map((entry) => entry.symbol);
}

function sorted(
	rows: readonly ResearchOverviewRow[],
	column: ResearchOverviewSortColumn,
	direction: 'asc' | 'desc'
): string[] {
	return symbols(sortOverviewRows(rows, { column, direction }));
}

describe('seven-state classification', () => {
	it('maps every indicator state to its own key and never confuses technical states with Not assessed', () => {
		for (const key of RESEARCH_STATUS_KEYS) {
			expect(statusKeyOf(STATES[key])).toBe(key);
		}
		expect(statusKeyOf({ kind: 'unknown', truncated: true })).toBe('not-loaded');
	});
});

describe('count reconciliation', () => {
	it('counts each row once so confirmed + technical equals the membership', () => {
		const rows = buildOverviewRows(
			[
				{ symbol: 'A' },
				{ symbol: 'B' },
				{ symbol: 'C' },
				{ symbol: 'D' },
				{ symbol: 'E' },
				{ symbol: 'F' },
				{ symbol: 'G' },
				{ symbol: 'H' }
			],
			(symbol) =>
				STATES[
					(
						{
							A: 'intact',
							B: 'intact',
							C: 'under-observation',
							D: 'at-risk',
							E: 'not-assessed',
							F: 'loading',
							G: 'unavailable',
							H: 'not-loaded'
						} as const
					)[symbol as 'A']
				]
		);
		const counts = countOverviewRows(rows);
		expect(counts.total).toBe(8);
		expect(counts.byStatus).toEqual({
			intact: 2,
			'under-observation': 1,
			'at-risk': 1,
			'not-assessed': 1,
			loading: 1,
			unavailable: 1,
			'not-loaded': 1
		});
		expect(counts.confirmed).toBe(5);
		expect(counts.technical).toBe(3);
		expect(counts.confirmed + counts.technical).toBe(counts.total);
		expect(Object.values(counts.byStatus).reduce((a, b) => a + b, 0)).toBe(counts.total);
	});

	it('has zero counts for an empty membership', () => {
		const counts = countOverviewRows([]);
		expect(counts.total).toBe(0);
		expect(counts.confirmed + counts.technical).toBe(0);
		expect(Object.values(counts.byStatus).every((count) => count === 0)).toBe(true);
	});

	it('counts the whole membership regardless of filters (incomplete coverage stays visible)', () => {
		const rows = [
			row('A', STATES.intact),
			row('B', STATES['not-loaded']),
			row('C', STATES.loading)
		];
		const counts = countOverviewRows(rows);
		expect(counts.byStatus.intact).toBe(1);
		expect(counts.technical).toBe(2);
		// Filtering is a separate step that never alters the counts of the unfiltered rows.
		expect(filterOverviewRows(rows, { nameFilter: '', statusFilter: 'intact' })).toHaveLength(1);
		expect(countOverviewRows(rows)).toEqual(counts);
	});
});

describe('filter composition', () => {
	const rows = [
		row('AAPL', STATES.intact, 'Apple Inc.'),
		row('MSFT', STATES.intact, 'Microsoft'),
		row('APLD', STATES['at-risk'], 'Applied Digital'),
		row('NONAME', STATES['not-assessed'], null),
		row('LOAD', STATES.loading, 'Apple Loading')
	];

	it('matches the company name case-insensitively on the name only', () => {
		expect(symbols(filterOverviewRows(rows, { nameFilter: 'APPLE', statusFilter: 'all' }))).toEqual(
			['AAPL', 'LOAD']
		);
		expect(filterOverviewRows(rows, { nameFilter: 'msft', statusFilter: 'all' })).toHaveLength(0);
	});

	it('never matches a stock without a name against a non-empty filter', () => {
		expect(filterOverviewRows(rows, { nameFilter: 'x', statusFilter: 'all' })).toHaveLength(0);
		expect(filterOverviewRows(rows, DEFAULT_RESEARCH_FILTERS)).toHaveLength(5);
		expect(filterOverviewRows(rows, { nameFilter: '   ', statusFilter: 'all' })).toHaveLength(5);
	});

	it('combines name and status with AND', () => {
		expect(
			symbols(filterOverviewRows(rows, { nameFilter: 'app', statusFilter: 'intact' }))
		).toEqual(['AAPL']);
		expect(
			symbols(filterOverviewRows(rows, { nameFilter: 'app', statusFilter: 'at-risk' }))
		).toEqual(['APLD']);
	});

	it('exposes technical states as filterable statuses', () => {
		expect(symbols(filterOverviewRows(rows, { nameFilter: '', statusFilter: 'loading' }))).toEqual([
			'LOAD'
		]);
		expect(filterOverviewRows(rows, { nameFilter: '', statusFilter: 'unavailable' })).toEqual([]);
	});

	it('bounds an over-long filter like the Valuation filter does', () => {
		const long = 'a'.repeat(100) + 'zzz';
		const named = [row('LONG', STATES.intact, 'a'.repeat(100))];
		expect(filterOverviewRows(named, { nameFilter: long, statusFilter: 'all' })).toHaveLength(1);
	});

	it('reports whether a filter is active', () => {
		expect(isResearchFilterActive(DEFAULT_RESEARCH_FILTERS)).toBe(false);
		expect(isResearchFilterActive({ nameFilter: '  ', statusFilter: 'all' })).toBe(false);
		expect(isResearchFilterActive({ nameFilter: 'a', statusFilter: 'all' })).toBe(true);
		expect(isResearchFilterActive({ nameFilter: '', statusFilter: 'loading' })).toBe(true);
	});

	it('selecting the selected tile restores All statuses', () => {
		expect(toggleStatusFilter('all', 'intact')).toBe('intact');
		expect(toggleStatusFilter('intact', 'intact')).toBe('all');
		expect(toggleStatusFilter('intact', 'at-risk')).toBe('at-risk');
	});

	it('words counts like the Valuation footer', () => {
		expect(overviewCountText(5, 5, false)).toBe('Total: 5 stocks');
		expect(overviewCountText(5, 1, true)).toBe('Total: 5 stocks · Filtered: 1 stock');
	});
});

describe('sorting', () => {
	it('defaults to company name ascending', () => {
		expect(DEFAULT_RESEARCH_SORT).toEqual({ column: 'name', direction: 'asc' });
	});

	it('sorts symbol and name case-insensitively in both directions, missing names last', () => {
		const rows = [
			row('B', STATES.intact, 'beta'),
			row('N', STATES.intact, null),
			row('A', STATES.intact, 'Alpha'),
			row('C', STATES.intact, 'gamma')
		];
		expect(sorted(rows, 'name', 'asc')).toEqual(['A', 'B', 'C', 'N']);
		expect(sorted(rows, 'name', 'desc')).toEqual(['C', 'B', 'A', 'N']);
		expect(sorted(rows, 'symbol', 'asc')).toEqual(['A', 'B', 'C', 'N']);
		expect(sorted(rows, 'symbol', 'desc')).toEqual(['N', 'C', 'B', 'A']);
	});

	it('orders thesis status At risk, Under observation, Intact, Not assessed, then technical states last in both directions', () => {
		const rows = [
			row('INT', STATES.intact),
			row('LOAD', STATES.loading),
			row('NA', STATES['not-assessed']),
			row('RISK', STATES['at-risk']),
			row('OFF', STATES.unavailable),
			row('OBS', STATES['under-observation']),
			row('UNK', STATES['not-loaded'])
		];
		expect(sorted(rows, 'thesisStatus', 'asc')).toEqual([
			'RISK',
			'OBS',
			'INT',
			'NA',
			'LOAD',
			'OFF',
			'UNK'
		]);
		expect(sorted(rows, 'thesisStatus', 'desc')).toEqual([
			'NA',
			'INT',
			'OBS',
			'RISK',
			'LOAD',
			'OFF',
			'UNK'
		]);
	});

	it('sorts Last review by the canonical date, not by its formatted text', () => {
		const rows = [
			row('NEW', assessed({ lastFundamentalReviewDate: '2026-12-01' })),
			row('NONE', STATES['not-assessed']),
			row('OLD', assessed({ lastFundamentalReviewDate: '2025-01-31' })),
			row('MID', assessed({ lastFundamentalReviewDate: '2026-03-09' }))
		];
		expect(sorted(rows, 'lastReview', 'asc')).toEqual(['OLD', 'MID', 'NEW', 'NONE']);
		expect(sorted(rows, 'lastReview', 'desc')).toEqual(['NEW', 'MID', 'OLD', 'NONE']);
	});

	it('compares fiscal year first, then the shared checkpoint, and treats Q2/H1 and Q4/H2/FY as equal', () => {
		const rows = [
			row('Y27', assessed({ lastReviewedEarningsPeriod: { fiscalYear: 2027, period: 'Q1' } })),
			row('Q4', assessed({ lastReviewedEarningsPeriod: { fiscalYear: 2026, period: 'Q4' } })),
			row('H1', assessed({ lastReviewedEarningsPeriod: { fiscalYear: 2026, period: 'H1' } })),
			row('Q2', assessed({ lastReviewedEarningsPeriod: { fiscalYear: 2026, period: 'Q2' } })),
			row('FY', assessed({ lastReviewedEarningsPeriod: { fiscalYear: 2026, period: 'FY' } })),
			row('Q3', assessed({ lastReviewedEarningsPeriod: { fiscalYear: 2026, period: 'Q3' } })),
			row('NONE', assessed({ lastReviewedEarningsPeriod: undefined })),
			row('Y25', assessed({ lastReviewedEarningsPeriod: { fiscalYear: 2025, period: 'FY' } }))
		];
		// Equivalent checkpoints keep their input order (stable ties), in both directions.
		expect(sorted(rows, 'latestEarningsPeriod', 'asc')).toEqual([
			'Y25',
			'H1',
			'Q2',
			'Q3',
			'Q4',
			'FY',
			'Y27',
			'NONE'
		]);
		expect(sorted(rows, 'latestEarningsPeriod', 'desc')).toEqual([
			'Y27',
			'Q4',
			'FY',
			'Q3',
			'H1',
			'Q2',
			'Y25',
			'NONE'
		]);
	});

	it('sorts the next review period the same way and keeps unscheduled stocks last', () => {
		const rows = [
			row('LATE', assessed({ nextReviewPeriod: { fiscalYear: 2027, period: 'H1' } })),
			row('NONE', assessed({ nextReviewPeriod: undefined, nextReviewPeriodSource: undefined })),
			row('EARLY', assessed({ nextReviewPeriod: { fiscalYear: 2026, period: 'Q3' } })),
			row('UNK', STATES.unavailable)
		];
		expect(sorted(rows, 'nextReviewPeriod', 'asc')).toEqual(['EARLY', 'LATE', 'NONE', 'UNK']);
		expect(sorted(rows, 'nextReviewPeriod', 'desc')).toEqual(['LATE', 'EARLY', 'NONE', 'UNK']);
	});

	it('orders review frequency shortest cadence first and keeps a missing frequency last', () => {
		const rows = [
			row('ANN', assessed({ reviewFrequency: 'ANNUALLY' })),
			row('NONE', assessed({ reviewFrequency: undefined })),
			row('QTR', assessed({ reviewFrequency: 'QUARTERLY' })),
			row('SEMI', assessed({ reviewFrequency: 'SEMI_ANNUALLY' }))
		];
		expect(sorted(rows, 'reviewFrequency', 'asc')).toEqual(['QTR', 'SEMI', 'ANN', 'NONE']);
		expect(sorted(rows, 'reviewFrequency', 'desc')).toEqual(['ANN', 'SEMI', 'QTR', 'NONE']);
	});

	it('is stable for equal values and never mutates its input', () => {
		const rows = [
			row('B', STATES.intact, 'Same'),
			row('A', STATES.intact, 'same'),
			row('C', STATES.intact, 'SAME')
		];
		const copy = [...rows];
		expect(sorted(rows, 'name', 'asc')).toEqual(['B', 'A', 'C']);
		expect(sorted(rows, 'name', 'desc')).toEqual(['B', 'A', 'C']);
		expect(rows).toEqual(copy);
	});

	it('toggles the direction of the active column and starts others ascending', () => {
		expect(toggleOverviewSort({ column: 'name', direction: 'asc' }, 'name')).toEqual({
			column: 'name',
			direction: 'desc'
		});
		expect(toggleOverviewSort({ column: 'name', direction: 'desc' }, 'symbol')).toEqual({
			column: 'symbol',
			direction: 'asc'
		});
	});

	it('offers the seven columns in display order', () => {
		expect(RESEARCH_OVERVIEW_COLUMNS.map((column) => column.label)).toEqual([
			'Symbol',
			'Name',
			'Thesis status',
			'Last review',
			'Latest reviewed earnings period',
			'Review frequency',
			'Next review period'
		]);
	});
});

describe('cell wording', () => {
	it('words an assessed stock from its summary alone', () => {
		const cells = presentOverviewRow(
			row(
				'X',
				assessed({
					lastFundamentalReviewDate: '2026-12-01',
					lastReviewedEarningsPeriod: { fiscalYear: 2026, period: 'Q4' },
					reviewFrequency: 'SEMI_ANNUALLY',
					nextReviewPeriod: { fiscalYear: 2027, period: 'H1' },
					nextReviewPeriodSource: 'override'
				})
			)
		);
		expect(cells.lastReview.text).toMatch(/2026/);
		// The reported label is preserved: Q4 is not shown as FY.
		expect(cells.latestEarningsPeriod.text).toBe('Q4 FY2026');
		expect(cells.reviewFrequency.text).toBe('Semi-annually');
		expect(cells.nextReviewPeriod).toMatchObject({
			text: 'H1 FY2027',
			schedule: 'Manual schedule',
			missing: false
		});
		expect(cells.nextReviewPeriod.title).toContain('not a calendar due date');
	});

	it('words a confirmed absence in words and unknown data as the placeholder', () => {
		const unscheduled = presentOverviewRow(
			row(
				'X',
				assessed({
					reviewFrequency: undefined,
					nextReviewPeriod: undefined,
					nextReviewPeriodSource: undefined
				})
			)
		);
		expect(unscheduled.nextReviewPeriod).toMatchObject({ text: 'Not scheduled', missing: true });
		expect(unscheduled.nextReviewPeriod.title).toBe('No review frequency is set.');
		expect(unscheduled.reviewFrequency.text).toBe('Not set');

		for (const key of ['not-assessed', 'loading', 'unavailable', 'not-loaded'] as const) {
			const cells = presentOverviewRow(row('X', STATES[key]));
			for (const cell of [
				cells.lastReview,
				cells.latestEarningsPeriod,
				cells.reviewFrequency,
				cells.nextReviewPeriod
			]) {
				expect(cell.text).toBe('—');
				expect(cell.missing).toBe(true);
				expect(cell.title).toBeTruthy();
			}
		}
	});
});

describe('responsive mode', () => {
	it('switches to the table exactly at the measured breakpoint', () => {
		expect(RESEARCH_TABLE_BREAKPOINT_PX).toBe(1056);
		expect(overviewModeForWidth(RESEARCH_TABLE_BREAKPOINT_PX - 1)).toBe('cards');
		expect(overviewModeForWidth(RESEARCH_TABLE_BREAKPOINT_PX)).toBe('table');
	});
});
