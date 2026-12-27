import { describe, expect, it } from 'vitest';
import type { AppendReviewDraft, EditCurrentReviewDraft } from '../lib/shared/research';
import { canonicalAppendIntent, canonicalEditIntent, sha256Hex } from './requestHash';

const draft: AppendReviewDraft = {
	reviewedAt: '2026-01-15',
	reviewType: 'EARNINGS',
	reportingPeriod: { fiscalYear: 2025, period: 'Q4' },
	thesisStatus: 'INTACT'
};
const editDraft: EditCurrentReviewDraft = {
	...draft,
	reviewFrequency: null,
	nextReviewPeriodOverride: null
};

const append = (overrides: Partial<Parameters<typeof canonicalAppendIntent>[0]> = {}) =>
	canonicalAppendIntent({ symbol: 'AAPL', draft, ...overrides });

describe('canonical retry intent', () => {
	it('hashes with SHA-256 (known vector)', async () => {
		expect(await sha256Hex('abc')).toBe(
			'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
		);
	});

	it('does not depend on property order', () => {
		const reordered: AppendReviewDraft = {
			thesisStatus: 'INTACT',
			reportingPeriod: { period: 'Q4', fiscalYear: 2025 },
			reviewType: 'EARNINGS',
			reviewedAt: '2026-01-15'
		};
		expect(append({ draft: reordered })).toBe(append());
	});

	it('keeps omitted, null and explicit values apart for every three-state field', () => {
		const variants = [
			append(),
			append({ draft: { ...draft, reviewFrequency: null } }),
			append({ draft: { ...draft, reviewFrequency: 'QUARTERLY' } }),
			append({ draft: { ...draft, nextReviewPeriodOverride: null } }),
			append({ draft: { ...draft, nextReviewPeriodOverride: { fiscalYear: 2026, period: 'FY' } } }),
			append({ draft: { ...draft, comment: 'x' } }),
			append({ draft: { ...draft, monitoringFocus: 'x' } }),
			append({ draft: { ...draft, reassessmentTriggers: 'x' } }),
			append({ draft: { ...draft, comment: 'x', reassessmentTriggers: 'x' } })
		];
		expect(new Set(variants).size).toBe(variants.length);
	});

	it('keeps an edit that omits the reassessment triggers apart from one that clears them', () => {
		const edit = (reassessment: { reassessmentTriggers?: string | null }) =>
			canonicalEditIntent({
				symbol: 'AAPL',
				reviewId: 'r1',
				expectedSymbolRevision: 3,
				draft: { ...editDraft, ...reassessment }
			});
		const variants = [
			edit({}),
			edit({ reassessmentTriggers: null }),
			edit({ reassessmentTriggers: 'x' })
		];
		expect(new Set(variants).size).toBe(variants.length);
	});

	it('includes the symbol, the operation and applicable preconditions', () => {
		const variants = [
			append(),
			append({ symbol: 'MSFT' }),
			append({ expectedSymbolRevision: 0 }),
			append({ expectedSymbolRevision: 3 }),
			canonicalEditIntent({
				symbol: 'AAPL',
				reviewId: 'r1',
				expectedSymbolRevision: 3,
				draft: editDraft
			}),
			canonicalEditIntent({
				symbol: 'AAPL',
				reviewId: 'r2',
				expectedSymbolRevision: 3,
				draft: editDraft
			}),
			canonicalEditIntent({
				symbol: 'AAPL',
				reviewId: 'r1',
				expectedSymbolRevision: 4,
				draft: editDraft
			}),
			canonicalEditIntent({
				symbol: 'AAPL',
				reviewId: 'r1',
				expectedSymbolRevision: 3,
				draft: { ...editDraft, reviewFrequency: 'ANNUALLY' }
			})
		];
		expect(new Set(variants).size).toBe(variants.length);
	});

	it('ignores server-generated values: identity and creation time cannot reach the intent', () => {
		const withExtras = {
			symbol: 'AAPL',
			draft,
			reviewId: 'generated-1',
			createdAt: '2026-01-01T00:00:00.000Z',
			expectedGeneration: 'g'.repeat(22)
		};
		expect(canonicalAppendIntent(withExtras)).toBe(append());
	});

	it('is pinned: an accidental change of the canonical form is a deliberate, reviewed event', () => {
		// These two forms predate the reassessment triggers and the retirement of Source link; they
		// must stay identical so that a retry spanning that deployment is still recognized.
		expect(append({ expectedSymbolRevision: 7 })).toBe(
			'["research-intent",1,"append","AAPL",[2,7],["2026-01-15","EARNINGS",[2,[2025,"Q4"]],"INTACT",[0],[0],[0],[0],[0]]]'
		);
		expect(
			canonicalEditIntent({
				symbol: 'AAPL',
				reviewId: 'r1',
				expectedSymbolRevision: 2,
				draft: editDraft
			})
		).toBe(
			'["research-intent",1,"edit","AAPL","r1",2,["2026-01-15","EARNINGS",[2,[2025,"Q4"]],"INTACT",[1],[1],[0],[0],[0]]]'
		);
		expect(append({ draft: { ...draft, reassessmentTriggers: 'Guidance cut' } })).toBe(
			'["research-intent",1,"append","AAPL",[0],["2026-01-15","EARNINGS",[2,[2025,"Q4"]],"INTACT",[0],[0],[0],[0],[0],[2,"Guidance cut"]]]'
		);
	});
});
