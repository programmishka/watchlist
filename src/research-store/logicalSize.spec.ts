import { describe, expect, it } from 'vitest';
import type { ResearchReviewRecord } from '../lib/shared/research';
import { reviewLogicalSize } from './logicalSize';

const base: ResearchReviewRecord = {
	id: 'r1',
	createdAt: '2026-01-01T00:00:00.000Z',
	reviewedAt: '2026-01-15',
	reviewType: 'EARNINGS',
	reportingPeriod: { fiscalYear: 2025, period: 'Q4' },
	thesisStatus: 'INTACT'
};

describe('logical review size', () => {
	it('is the UTF-8 length of the documented JSON array', () => {
		expect(reviewLogicalSize(base, null)).toBe(
			new TextEncoder().encode(
				'["r1","2026-01-01T00:00:00.000Z","2026-01-15","EARNINGS",[2025,"Q4"],"INTACT",null,null,null,null,null,null]'
			).length
		);
	});

	it('keeps the size stored before the reassessment triggers existed, including a retired Source link', () => {
		const sourceLink = 'https://example.com/report';
		expect(reviewLogicalSize(base, sourceLink)).toBe(
			new TextEncoder().encode(
				`["r1","2026-01-01T00:00:00.000Z","2026-01-15","EARNINGS",[2025,"Q4"],"INTACT",null,null,null,null,"${sourceLink}",null]`
			).length
		);
	});

	it('appends the reassessment triggers only when present', () => {
		expect(reviewLogicalSize({ ...base, reassessmentTriggers: 'Guidance cut\n€' }, null)).toBe(
			reviewLogicalSize(base, null) + new TextEncoder().encode(',"Guidance cut\\n€"').length
		);
		expect(reviewLogicalSize({ ...base, reassessmentTriggers: undefined }, null)).toBe(
			reviewLogicalSize(base, null)
		);
	});

	it('counts bytes, not characters', () => {
		const ascii = reviewLogicalSize({ ...base, comment: 'e' }, null);
		expect(reviewLogicalSize({ ...base, comment: 'é' }, null)).toBe(ascii + 1);
		expect(reviewLogicalSize({ ...base, comment: '€' }, null)).toBe(ascii + 2);
		expect(reviewLogicalSize({ ...base, comment: '😀' }, null)).toBe(ascii + 3);
	});

	it('grows and shrinks with content and treats a changed value of equal length as neutral', () => {
		const short = reviewLogicalSize({ ...base, comment: 'abc' }, null);
		expect(reviewLogicalSize({ ...base, comment: 'abcd' }, null)).toBeGreaterThan(short);
		expect(reviewLogicalSize({ ...base, comment: 'ab' }, null)).toBeLessThan(short);
		expect(reviewLogicalSize({ ...base, comment: 'xyz' }, null)).toBe(short);
		expect(
			reviewLogicalSize({ ...base, thesisStatus: 'INTACT', reviewedAt: '2026-02-20' }, null)
		).toBe(reviewLogicalSize(base, null));
	});

	it('is deterministic and independent of key order and of absent optional keys', () => {
		const reordered: ResearchReviewRecord = {
			thesisStatus: 'INTACT',
			reportingPeriod: { period: 'Q4', fiscalYear: 2025 },
			reviewType: 'EARNINGS',
			reviewedAt: '2026-01-15',
			createdAt: '2026-01-01T00:00:00.000Z',
			id: 'r1'
		};
		expect(reviewLogicalSize(reordered, null)).toBe(reviewLogicalSize(base, null));
		expect(reviewLogicalSize({ ...base, comment: undefined }, null)).toBe(
			reviewLogicalSize(base, null)
		);
	});

	it('includes the plan snapshot but no storage metadata', () => {
		expect(
			reviewLogicalSize(
				{ ...base, effectivePlannedPeriod: { fiscalYear: 2026, period: 'H1' } },
				null
			)
		).toBeGreaterThan(reviewLogicalSize(base, null));
		// Revision numbers, retry keys and hashes are not part of the record at all.
		expect(Object.keys(base)).not.toContain('lastModifiedRevision');
	});
});
