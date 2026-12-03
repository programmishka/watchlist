import { describe, expect, it } from 'vitest';
import type { FiscalPeriod, FiscalPeriodLabel } from './fiscalPeriod';
import type { ReviewFrequency } from './research';
import {
	checkpointOf,
	compareFiscalCheckpoints,
	compareOverrideToAutomatic,
	nextAutomaticReviewPeriod,
	suggestedReviewFrequency
} from './researchSchedule';

const p = (fiscalYear: number, period: FiscalPeriodLabel): FiscalPeriod => ({
	fiscalYear,
	period
});

type Row = readonly [FiscalPeriodLabel, FiscalPeriod, FiscalPeriod, FiscalPeriod];

/**
 * The authoritative TASK-048 §3 matrix, anchor FY2026:
 * [anchor label, ANNUALLY, SEMI_ANNUALLY, QUARTERLY].
 */
const MATRIX: readonly Row[] = [
	['Q1', p(2026, 'FY'), p(2026, 'H1'), p(2026, 'Q2')],
	['Q2', p(2026, 'FY'), p(2026, 'FY'), p(2026, 'Q3')],
	['H1', p(2026, 'FY'), p(2026, 'FY'), p(2026, 'Q3')],
	['Q3', p(2026, 'FY'), p(2026, 'FY'), p(2026, 'FY')],
	['Q4', p(2027, 'FY'), p(2027, 'H1'), p(2027, 'Q1')],
	['H2', p(2027, 'FY'), p(2027, 'H1'), p(2027, 'Q1')],
	['FY', p(2027, 'FY'), p(2027, 'H1'), p(2027, 'Q1')]
];

const FREQUENCIES: readonly ReviewFrequency[] = ['ANNUALLY', 'SEMI_ANNUALLY', 'QUARTERLY'];

describe('checkpointOf', () => {
	it.each([
		['Q1', 1],
		['Q2', 2],
		['H1', 2],
		['Q3', 3],
		['Q4', 4],
		['H2', 4],
		['FY', 4]
	] as const)('maps %s to checkpoint %i', (label, checkpoint) => {
		expect(checkpointOf(label)).toBe(checkpoint);
	});
});

describe('nextAutomaticReviewPeriod — authoritative matrix (21 cells)', () => {
	const cells = MATRIX.flatMap(([label, annually, semiAnnually, quarterly]) =>
		FREQUENCIES.map(
			(frequency, index) => [label, frequency, [annually, semiAnnually, quarterly][index]] as const
		)
	);

	it('covers exactly 21 combinations', () => {
		expect(cells).toHaveLength(21);
	});

	it.each(cells)('anchor %s FY2026 + %s', (label, frequency, expected) => {
		expect(nextAutomaticReviewPeriod(p(2026, label), frequency)).toEqual(expected);
	});
});

describe('nextAutomaticReviewPeriod — equivalence and labels', () => {
	it.each(FREQUENCIES)('Q2 and H1 schedule identically for %s', (frequency) => {
		expect(nextAutomaticReviewPeriod(p(2026, 'Q2'), frequency)).toEqual(
			nextAutomaticReviewPeriod(p(2026, 'H1'), frequency)
		);
	});

	it.each(FREQUENCIES)('Q4, H2 and FY schedule identically for %s', (frequency) => {
		const fromQ4 = nextAutomaticReviewPeriod(p(2026, 'Q4'), frequency);
		expect(nextAutomaticReviewPeriod(p(2026, 'H2'), frequency)).toEqual(fromQ4);
		expect(nextAutomaticReviewPeriod(p(2026, 'FY'), frequency)).toEqual(fromQ4);
	});

	it('never emits Q4 or H2 as an automatic label', () => {
		const labels = new Set<string>();
		for (const [label] of MATRIX) {
			for (const frequency of FREQUENCIES) {
				for (const year of [1900, 2026, 2099]) {
					const next = nextAutomaticReviewPeriod(p(year, label), frequency);
					if (next) {
						labels.add(next.period);
					}
				}
			}
		}
		expect(labels.has('Q4')).toBe(false);
		expect(labels.has('H2')).toBe(false);
		expect([...labels].sort()).toEqual(['FY', 'H1', 'Q1', 'Q2', 'Q3']);
	});

	it('uses H1 for semi-annual checkpoint 2 and Q2 for quarterly checkpoint 2', () => {
		expect(nextAutomaticReviewPeriod(p(2026, 'Q1'), 'SEMI_ANNUALLY')).toEqual(p(2026, 'H1'));
		expect(nextAutomaticReviewPeriod(p(2026, 'Q1'), 'QUARTERLY')).toEqual(p(2026, 'Q2'));
	});
});

describe('nextAutomaticReviewPeriod — rollover and year boundaries', () => {
	it('rolls over by exactly one year to the first allowed checkpoint', () => {
		expect(nextAutomaticReviewPeriod(p(2026, 'FY'), 'ANNUALLY')).toEqual(p(2027, 'FY'));
		expect(nextAutomaticReviewPeriod(p(2026, 'FY'), 'SEMI_ANNUALLY')).toEqual(p(2027, 'H1'));
		expect(nextAutomaticReviewPeriod(p(2026, 'FY'), 'QUARTERLY')).toEqual(p(2027, 'Q1'));
	});

	it('works at the lower fiscal-year bound', () => {
		expect(nextAutomaticReviewPeriod(p(1900, 'Q1'), 'QUARTERLY')).toEqual(p(1900, 'Q2'));
		expect(nextAutomaticReviewPeriod(p(1900, 'FY'), 'QUARTERLY')).toEqual(p(1901, 'Q1'));
	});

	it('stays within 2100 when no rollover is needed', () => {
		expect(nextAutomaticReviewPeriod(p(2100, 'Q1'), 'QUARTERLY')).toEqual(p(2100, 'Q2'));
		expect(nextAutomaticReviewPeriod(p(2100, 'Q3'), 'QUARTERLY')).toEqual(p(2100, 'FY'));
		expect(nextAutomaticReviewPeriod(p(2100, 'Q1'), 'ANNUALLY')).toEqual(p(2100, 'FY'));
	});

	it.each(['Q4', 'H2', 'FY'] as const)(
		'returns undefined when %s of 2100 would roll beyond 2100, for every frequency',
		(label) => {
			for (const frequency of FREQUENCIES) {
				expect(nextAutomaticReviewPeriod(p(2100, label), frequency)).toBeUndefined();
			}
		}
	);
});

describe('nextAutomaticReviewPeriod — missing and invalid input', () => {
	it('returns undefined without an anchor', () => {
		expect(nextAutomaticReviewPeriod(undefined, 'QUARTERLY')).toBeUndefined();
	});

	it('returns undefined without a frequency', () => {
		expect(nextAutomaticReviewPeriod(p(2026, 'Q1'), undefined)).toBeUndefined();
	});

	it.each([
		['year below range', { fiscalYear: 1899, period: 'Q1' }],
		['year above range', { fiscalYear: 2101, period: 'Q1' }],
		['fractional year', { fiscalYear: 2026.5, period: 'Q1' }],
		['NaN year', { fiscalYear: Number.NaN, period: 'Q1' }],
		['string year', { fiscalYear: '2026', period: 'Q1' }],
		['unknown label', { fiscalYear: 2026, period: 'Q5' }],
		['lowercase label', { fiscalYear: 2026, period: 'q1' }],
		['prototype-key label', { fiscalYear: 2026, period: 'toString' }],
		['null', null],
		['array', []],
		['string', 'Q1 FY2026']
	])(
		'returns undefined for an invalid anchor (%s) without clamping or throwing',
		(_name, anchor) => {
			expect(
				nextAutomaticReviewPeriod(anchor as unknown as FiscalPeriod, 'QUARTERLY')
			).toBeUndefined();
		}
	);

	it.each(['annually', 'MONTHLY', '', 'toString', 5, null])(
		'returns undefined for an invalid frequency %j',
		(frequency) => {
			expect(
				nextAutomaticReviewPeriod(p(2026, 'Q1'), frequency as unknown as ReviewFrequency)
			).toBeUndefined();
		}
	);
});

describe('nextAutomaticReviewPeriod — purity', () => {
	it('does not mutate a frozen anchor and returns a fresh object', () => {
		const anchor = Object.freeze(p(2026, 'Q4'));
		const first = nextAutomaticReviewPeriod(anchor, 'ANNUALLY');
		const second = nextAutomaticReviewPeriod(anchor, 'ANNUALLY');
		expect(first).toEqual(p(2027, 'FY'));
		expect(first).not.toBe(anchor);
		expect(first).not.toBe(second);
		expect(anchor).toEqual(p(2026, 'Q4'));
	});

	it('is deterministic across repeated calls', () => {
		const results = Array.from({ length: 5 }, () =>
			nextAutomaticReviewPeriod(p(2026, 'Q2'), 'QUARTERLY')
		);
		for (const result of results) {
			expect(result).toEqual(p(2026, 'Q3'));
		}
	});
});

describe('compareFiscalCheckpoints', () => {
	it('orders by fiscal year first, then checkpoint', () => {
		expect(compareFiscalCheckpoints(p(2025, 'FY'), p(2026, 'Q1'))).toBeLessThan(0);
		expect(compareFiscalCheckpoints(p(2026, 'Q3'), p(2026, 'Q1'))).toBeGreaterThan(0);
	});

	it.each([
		[p(2026, 'Q2'), p(2026, 'H1')],
		[p(2026, 'Q4'), p(2026, 'FY')],
		[p(2026, 'H2'), p(2026, 'Q4')]
	])('treats equivalent checkpoints %j and %j as equal', (a, b) => {
		expect(compareFiscalCheckpoints(a, b)).toBe(0);
	});
});

describe('compareOverrideToAutomatic', () => {
	it.each([
		[p(2026, 'Q1'), p(2026, 'FY'), 'EARLIER'],
		[p(2025, 'FY'), p(2026, 'Q1'), 'EARLIER'],
		[p(2026, 'Q4'), p(2026, 'FY'), 'SAME_CHECKPOINT'],
		[p(2026, 'H1'), p(2026, 'Q2'), 'SAME_CHECKPOINT'],
		[p(2027, 'Q1'), p(2026, 'FY'), 'LATER']
	] as const)('classifies %j against automatic %j as %s', (override, automatic, expected) => {
		expect(compareOverrideToAutomatic(override, automatic)).toBe(expected);
	});

	it('returns undefined when there is nothing to compare against', () => {
		expect(compareOverrideToAutomatic(p(2026, 'Q1'), undefined)).toBeUndefined();
		expect(compareOverrideToAutomatic(undefined, p(2026, 'Q1'))).toBeUndefined();
	});
});

describe('suggestedReviewFrequency', () => {
	it.each([
		['INTACT', 'ANNUALLY'],
		['UNDER_OBSERVATION', 'SEMI_ANNUALLY'],
		['AT_RISK', 'QUARTERLY']
	] as const)('suggests %s → %s', (thesis, frequency) => {
		expect(suggestedReviewFrequency(thesis)).toBe(frequency);
	});
});
