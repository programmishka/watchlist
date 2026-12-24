import { describe, expect, it } from 'vitest';
import type { FiscalPeriod, FiscalPeriodLabel } from './fiscalPeriod';
import type { IdentifiedResearchReview, ResearchReviewRecord } from './research';
import {
	compareReviewOrder,
	deriveResearchSummary,
	effectiveReviewFrequency,
	selectCurrentReview,
	selectEarningsAnchor
} from './researchSummary';

const p = (fiscalYear: number, period: FiscalPeriodLabel): FiscalPeriod => ({
	fiscalYear,
	period
});

function review(
	id: string,
	reviewedAt: string,
	overrides: Partial<ResearchReviewRecord> = {}
): ResearchReviewRecord {
	return {
		id,
		reviewedAt,
		createdAt: `${reviewedAt}T10:00:00.000Z`,
		reviewType: 'EVENT_DRIVEN',
		thesisStatus: 'INTACT',
		...overrides
	};
}

function earnings(
	id: string,
	reviewedAt: string,
	reportingPeriod: FiscalPeriod,
	overrides: Partial<ResearchReviewRecord> = {}
): ResearchReviewRecord {
	return review(id, reviewedAt, { reviewType: 'EARNINGS', reportingPeriod, ...overrides });
}

function deepFreeze<T>(value: T): T {
	if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
		Object.freeze(value);
		for (const child of Object.values(value)) {
			deepFreeze(child);
		}
	}
	return value;
}

describe('compareReviewOrder / selectCurrentReview', () => {
	it('returns undefined for an empty history', () => {
		expect(selectCurrentReview([])).toBeUndefined();
		expect(selectEarningsAnchor([])).toBeUndefined();
		expect(effectiveReviewFrequency([])).toBeUndefined();
		expect(deriveResearchSummary('AAPL', [])).toBeUndefined();
	});

	it('orders by reviewedAt first, regardless of createdAt', () => {
		const older = review('a', '2026-05-01', { createdAt: '2026-12-01T00:00:00.000Z' });
		const newer = review('b', '2026-06-01', { createdAt: '2026-01-01T00:00:00.000Z' });
		expect(selectCurrentReview([older, newer])?.id).toBe('b');
		expect(selectCurrentReview([newer, older])?.id).toBe('b');
	});

	it('breaks reviewedAt ties by createdAt', () => {
		const first = review('z', '2026-06-01', { createdAt: '2026-06-01T08:00:00.000Z' });
		const second = review('a', '2026-06-01', { createdAt: '2026-06-01T09:00:00.000Z' });
		expect(selectCurrentReview([first, second])?.id).toBe('a');
		expect(selectCurrentReview([second, first])?.id).toBe('a');
	});

	it('breaks reviewedAt and createdAt ties by id', () => {
		const a = review('review-a', '2026-06-01');
		const b = review('review-b', '2026-06-01');
		expect(selectCurrentReview([a, b])?.id).toBe('review-b');
		expect(selectCurrentReview([b, a])?.id).toBe('review-b');
	});

	it('compares ids ordinally, not by locale', () => {
		// Ordinal: 'B' (0x42) < 'a' (0x61). A locale-aware comparison would put 'a' first.
		const upper = review('B', '2026-06-01');
		const lower = review('a', '2026-06-01');
		expect(compareReviewOrder(upper, lower)).toBeLessThan(0);
		expect(selectCurrentReview([upper, lower])?.id).toBe('a');
	});

	it('is independent of input order (all permutations)', () => {
		const reviews = [
			review('a', '2026-01-01'),
			review('b', '2026-03-01'),
			review('c', '2026-03-01', { createdAt: '2026-03-01T11:00:00.000Z' })
		];
		const permutations = [
			[0, 1, 2],
			[0, 2, 1],
			[1, 0, 2],
			[1, 2, 0],
			[2, 0, 1],
			[2, 1, 0]
		];
		for (const order of permutations) {
			expect(selectCurrentReview(order.map((index) => reviews[index]))?.id).toBe('c');
		}
	});

	it('returns the same object instance as the input element', () => {
		const only = review('a', '2026-01-01');
		expect(selectCurrentReview([only])).toBe(only);
	});
});

describe('selectEarningsAnchor', () => {
	it('is the highest (fiscalYear, checkpoint), independent of review date (PO example)', () => {
		const q3 = earnings('q3', '2026-11-24', p(2026, 'Q3'));
		const q1 = earnings('q1', '2026-12-02', p(2026, 'Q1'));
		expect(selectCurrentReview([q3, q1])?.id).toBe('q1');
		expect(selectEarningsAnchor([q3, q1])?.id).toBe('q3');
	});

	it('prefers a higher fiscal year over a higher checkpoint', () => {
		const old = earnings('old', '2027-01-01', p(2025, 'FY'));
		const next = earnings('next', '2026-01-01', p(2026, 'Q1'));
		expect(selectEarningsAnchor([old, next])?.id).toBe('next');
	});

	it('breaks equivalent-checkpoint ties by review order and keeps the stored label', () => {
		const q4 = earnings('q4', '2027-02-01', p(2026, 'Q4'));
		const fy = earnings('fy', '2027-03-01', p(2026, 'FY'));
		expect(selectEarningsAnchor([q4, fy])?.reportingPeriod).toEqual(p(2026, 'FY'));
		expect(selectEarningsAnchor([fy, q4])?.reportingPeriod).toEqual(p(2026, 'FY'));

		const fyFirst = earnings('fy', '2027-02-01', p(2026, 'FY'));
		const q4Later = earnings('q4', '2027-03-01', p(2026, 'Q4'));
		expect(selectEarningsAnchor([fyFirst, q4Later])?.reportingPeriod).toEqual(p(2026, 'Q4'));
	});

	it('never lets an EVENT_DRIVEN contextual period contribute', () => {
		const earningsReview = earnings('e', '2026-05-01', p(2026, 'Q1'));
		const event = review('ev', '2026-06-01', { reportingPeriod: p(2026, 'Q3') });
		expect(selectEarningsAnchor([earningsReview, event])?.id).toBe('e');
		expect(selectEarningsAnchor([event])).toBeUndefined();
	});

	it('ignores an EARNINGS record without a valid reportingPeriod instead of throwing', () => {
		const broken = review('broken', '2026-05-01', { reviewType: 'EARNINGS' });
		const invalid = review('invalid', '2026-05-02', {
			reviewType: 'EARNINGS',
			reportingPeriod: { fiscalYear: 3000, period: 'Q1' }
		});
		const good = earnings('good', '2026-05-03', p(2026, 'Q1'));
		expect(selectEarningsAnchor([broken, invalid])).toBeUndefined();
		expect(selectEarningsAnchor([broken, invalid, good])?.id).toBe('good');
	});

	it('is independent of input order', () => {
		const reviews = [
			earnings('a', '2026-01-01', p(2026, 'Q2')),
			earnings('b', '2026-02-01', p(2026, 'Q3')),
			earnings('c', '2026-03-01', p(2026, 'Q1'))
		];
		expect(selectEarningsAnchor(reviews)?.id).toBe('b');
		expect(selectEarningsAnchor([...reviews].reverse())?.id).toBe('b');
	});

	it('a later review of older earnings changes the current review but not the anchor', () => {
		const history = [
			earnings('q3', '2026-11-24', p(2026, 'Q3'), { thesisStatus: 'INTACT' }),
			earnings('q1', '2026-12-02', p(2026, 'Q1'), { thesisStatus: 'AT_RISK' })
		];
		const summary = deriveResearchSummary('AAPL', history);
		expect(summary?.thesisStatus).toBe('AT_RISK');
		expect(summary?.lastReviewedEarningsPeriod).toEqual(p(2026, 'Q3'));
	});

	it('a backdated non-current EARNINGS review can advance the anchor', () => {
		const current = earnings('current', '2026-05-10', p(2026, 'Q1'), {
			reviewFrequency: 'QUARTERLY'
		});
		const backdated = earnings('backdated', '2026-02-01', p(2026, 'Q3'), {
			createdAt: '2026-12-01T00:00:00.000Z'
		});
		expect(selectCurrentReview([current, backdated])?.id).toBe('current');
		expect(selectEarningsAnchor([current, backdated])?.id).toBe('backdated');
		expect(deriveResearchSummary('AAPL', [current, backdated])?.nextReviewPeriod).toEqual(
			p(2026, 'FY')
		);
	});
});

describe('effectiveReviewFrequency', () => {
	it('is the current review frequency only', () => {
		const reviews = [
			review('a', '2026-01-01', { reviewFrequency: 'QUARTERLY' }),
			review('b', '2026-02-01') // current, no frequency
		];
		expect(effectiveReviewFrequency(reviews)).toBeUndefined();
	});

	it('never searches older reviews: August annual, November current, backdated October quarterly', () => {
		const august = earnings('aug', '2026-08-10', p(2026, 'Q2'), { reviewFrequency: 'ANNUALLY' });
		const november = review('nov', '2026-11-10', { reviewFrequency: 'ANNUALLY' });
		const october = review('oct', '2026-10-05', {
			createdAt: '2026-12-01T00:00:00.000Z',
			reviewFrequency: 'QUARTERLY'
		});
		const history = [august, november, october];
		expect(selectCurrentReview(history)?.id).toBe('nov');
		expect(effectiveReviewFrequency(history)).toBe('ANNUALLY');
		expect(deriveResearchSummary('AAPL', history)?.reviewFrequency).toBe('ANNUALLY');
	});

	it('does not fall back to an older declared frequency when the current review has none', () => {
		const older = review('a', '2026-01-01', { reviewFrequency: 'ANNUALLY' });
		const current = review('b', '2026-02-01');
		expect(effectiveReviewFrequency([older, current])).toBeUndefined();
	});
});

describe('deriveResearchSummary', () => {
	it('summarizes the documented fields from the complete history', () => {
		const history = [
			earnings('e', '2027-11-02', p(2027, 'Q3'), { reviewFrequency: 'QUARTERLY' }),
			review('ev1', '2027-11-20', { reviewFrequency: 'QUARTERLY' }),
			review('ev2', '2027-12-05', {
				thesisStatus: 'UNDER_OBSERVATION',
				reviewFrequency: 'QUARTERLY',
				reportingPeriod: p(2027, 'Q4')
			})
		];
		expect(deriveResearchSummary('AAPL', history)).toEqual({
			symbol: 'AAPL',
			thesisStatus: 'UNDER_OBSERVATION',
			reviewFrequency: 'QUARTERLY',
			lastFundamentalReviewDate: '2027-12-05',
			lastReviewedEarningsPeriod: p(2027, 'Q3'),
			nextReviewPeriod: p(2027, 'FY'),
			nextReviewPeriodSource: 'automatic',
			currentReviewId: 'ev2',
			reviewCount: 3
		});
	});

	it('reports an override as the plan and as the source', () => {
		const history = [
			earnings('e', '2026-05-01', p(2026, 'Q1'), {
				reviewFrequency: 'QUARTERLY',
				nextReviewPeriodOverride: p(2026, 'Q4')
			})
		];
		const summary = deriveResearchSummary('AAPL', history);
		expect(summary?.nextReviewPeriod).toEqual(p(2026, 'Q4'));
		expect(summary?.nextReviewPeriodSource).toBe('override');
	});

	it('lets an override win without any anchor or frequency', () => {
		const summary = deriveResearchSummary('AAPL', [
			review('a', '2026-05-01', { nextReviewPeriodOverride: p(2027, 'H1') })
		]);
		expect(summary?.nextReviewPeriod).toEqual(p(2027, 'H1'));
		expect(summary?.nextReviewPeriodSource).toBe('override');
		expect(summary?.lastReviewedEarningsPeriod).toBeUndefined();
	});

	it('omits the plan, its source and the frequency when there is nothing to schedule from', () => {
		const summary = deriveResearchSummary('AAPL', [review('a', '2026-05-01')]);
		expect(summary).toEqual({
			symbol: 'AAPL',
			thesisStatus: 'INTACT',
			lastFundamentalReviewDate: '2026-05-01',
			currentReviewId: 'a',
			reviewCount: 1
		});
		expect(summary).not.toHaveProperty('nextReviewPeriod');
		expect(summary).not.toHaveProperty('nextReviewPeriodSource');
		expect(summary).not.toHaveProperty('reviewFrequency');
	});

	it('has no automatic plan without a frequency even when an anchor exists', () => {
		const summary = deriveResearchSummary('AAPL', [earnings('e', '2026-05-01', p(2026, 'Q1'))]);
		expect(summary?.lastReviewedEarningsPeriod).toEqual(p(2026, 'Q1'));
		expect(summary?.nextReviewPeriod).toBeUndefined();
	});

	it('only reads the current review override (an older review override is inert)', () => {
		const older = review('a', '2026-01-01', { nextReviewPeriodOverride: p(2030, 'FY') });
		const current = earnings('b', '2026-02-01', p(2026, 'Q1'), { reviewFrequency: 'ANNUALLY' });
		const summary = deriveResearchSummary('AAPL', [older, current]);
		expect(summary?.nextReviewPeriod).toEqual(p(2026, 'FY'));
		expect(summary?.nextReviewPeriodSource).toBe('automatic');
	});

	it('never reads stored plan snapshots', () => {
		const base = [
			earnings('e', '2026-05-01', p(2026, 'Q1'), { reviewFrequency: 'QUARTERLY' }),
			review('b', '2026-06-01', { reviewFrequency: 'QUARTERLY' })
		];
		const withSnapshots = base.map((item, index) => ({
			...item,
			effectivePlannedPeriod: p(2099, index === 0 ? 'Q1' : 'Q3')
		}));
		expect(deriveResearchSummary('AAPL', withSnapshots)).toEqual(
			deriveResearchSummary('AAPL', base)
		);
	});

	it('carries no storage metadata and no revision', () => {
		const summary = deriveResearchSummary('AAPL', [
			earnings('e', '2026-05-01', p(2026, 'Q1'), { reviewFrequency: 'QUARTERLY' })
		]);
		expect(Object.keys(summary ?? {}).sort()).toEqual(
			[
				'symbol',
				'thesisStatus',
				'reviewFrequency',
				'lastFundamentalReviewDate',
				'lastReviewedEarningsPeriod',
				'nextReviewPeriod',
				'nextReviewPeriodSource',
				'currentReviewId',
				'reviewCount'
			].sort()
		);
		expect(summary).not.toHaveProperty('revision');
	});

	it('does not mutate frozen input and does not alias input periods', () => {
		const history = deepFreeze([
			earnings('e', '2026-05-01', p(2026, 'Q1'), {
				reviewFrequency: 'QUARTERLY',
				nextReviewPeriodOverride: p(2026, 'Q4')
			})
		]);
		const summary = deriveResearchSummary('AAPL', history);
		expect(summary?.lastReviewedEarningsPeriod).not.toBe(history[0].reportingPeriod);
		expect(summary?.nextReviewPeriod).not.toBe(history[0].nextReviewPeriodOverride);
	});

	it('is deterministic', () => {
		const history = [
			earnings('e', '2026-05-01', p(2026, 'Q1'), { reviewFrequency: 'QUARTERLY' }),
			review('b', '2026-06-01', { reviewFrequency: 'QUARTERLY' })
		];
		expect(deriveResearchSummary('AAPL', history)).toEqual(deriveResearchSummary('AAPL', history));
		expect(deriveResearchSummary('AAPL', [...history].reverse())).toEqual(
			deriveResearchSummary('AAPL', history)
		);
	});

	it('uses the supplied symbol verbatim', () => {
		expect(deriveResearchSummary('SAP.DE', [review('a', '2026-05-01')])?.symbol).toBe('SAP.DE');
	});
});

describe('correction preview alternatives (documented information needs)', () => {
	const history: readonly IdentifiedResearchReview[] = [
		earnings('older', '2026-05-01', p(2026, 'Q1'), { reviewFrequency: 'ANNUALLY' }),
		earnings('current', '2026-09-01', p(2026, 'Q3'), { reviewFrequency: 'QUARTERLY' })
	];

	it('the alternative anchor if the current review stops contributing is derivable from the rest', () => {
		const rest = history.filter((item) => item.id !== 'current');
		expect(selectEarningsAnchor(history)?.id).toBe('current');
		expect(selectEarningsAnchor(rest)?.id).toBe('older');
	});

	it('the review that becomes current if the current one is demoted is derivable from the rest', () => {
		const rest = history.filter((item) => item.id !== 'current');
		expect(selectCurrentReview(rest)?.id).toBe('older');
		expect(effectiveReviewFrequency(rest)).toBe('ANNUALLY');
	});

	it('a loaded page is not the complete history: a partial page can give a wrong anchor', () => {
		const page = [history[0]];
		expect(selectEarningsAnchor(page)?.id).not.toBe(selectEarningsAnchor(history)?.id);
	});
});
