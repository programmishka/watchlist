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
		expect(reviewLogicalSize(base)).toBe(
			new TextEncoder().encode(
				'["r1","2026-01-01T00:00:00.000Z","2026-01-15","EARNINGS",[2025,"Q4"],"INTACT",null,null,null,null,null,null]'
			).length
		);
	});

	it('counts bytes, not characters', () => {
		const ascii = reviewLogicalSize({ ...base, comment: 'e' });
		expect(reviewLogicalSize({ ...base, comment: 'é' })).toBe(ascii + 1);
		expect(reviewLogicalSize({ ...base, comment: '€' })).toBe(ascii + 2);
		expect(reviewLogicalSize({ ...base, comment: '😀' })).toBe(ascii + 3);
	});

	it('grows and shrinks with content and treats a changed value of equal length as neutral', () => {
		const short = reviewLogicalSize({ ...base, comment: 'abc' });
		expect(reviewLogicalSize({ ...base, comment: 'abcd' })).toBeGreaterThan(short);
		expect(reviewLogicalSize({ ...base, comment: 'ab' })).toBeLessThan(short);
		expect(reviewLogicalSize({ ...base, comment: 'xyz' })).toBe(short);
		expect(reviewLogicalSize({ ...base, thesisStatus: 'INTACT', reviewedAt: '2026-02-20' })).toBe(
			reviewLogicalSize(base)
		);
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
		expect(reviewLogicalSize(reordered)).toBe(reviewLogicalSize(base));
		expect(reviewLogicalSize({ ...base, comment: undefined })).toBe(reviewLogicalSize(base));
	});

	it('includes the plan snapshot but no storage metadata', () => {
		expect(
			reviewLogicalSize({ ...base, effectivePlannedPeriod: { fiscalYear: 2026, period: 'H1' } })
		).toBeGreaterThan(reviewLogicalSize(base));
		// Revision numbers, retry keys and hashes are not part of the record at all.
		expect(Object.keys(base)).not.toContain('lastModifiedRevision');
	});
});
