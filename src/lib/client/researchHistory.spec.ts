import { describe, expect, it } from 'vitest';
import {
	historicalPlanOf,
	historyTabLabel,
	mergeHistoryPage,
	presentHistoryEntry
} from './researchHistory';
import { review, reviewRange } from './researchTestFixtures';

describe('mergeHistoryPage', () => {
	it('appends in the supplied order and never reorders', () => {
		const first = reviewRange('r', 2);
		const second = reviewRange('r', 2, 3);

		const merged = mergeHistoryPage(first, second);

		expect(merged.map((item) => item.id)).toEqual(['r-1', 'r-2', 'r-3', 'r-4']);
	});

	it('does not order by date: a later page with a newer date stays where the server put it', () => {
		const loaded = [review({ id: 'a', reviewedAt: '2026-01-01' })];
		const incoming = [review({ id: 'b', reviewedAt: '2026-12-31' })];

		expect(mergeHistoryPage(loaded, incoming).map((item) => item.id)).toEqual(['a', 'b']);
	});

	it('skips a review whose identity is already loaded, keeping the first occurrence', () => {
		const loaded = [review({ id: 'a', comment: 'first' })];
		const incoming = [review({ id: 'a', comment: 'again' }), review({ id: 'b' })];

		const merged = mergeHistoryPage(loaded, incoming);

		expect(merged.map((item) => item.id)).toEqual(['a', 'b']);
		expect(merged[0].comment).toBe('first');
	});

	it('removes duplicates inside one page and returns the same array when nothing is new', () => {
		const loaded = reviewRange('r', 2);

		expect(mergeHistoryPage([], [review({ id: 'x' }), review({ id: 'x' })])).toHaveLength(1);
		expect(mergeHistoryPage(loaded, [loaded[0]])).toBe(loaded);
	});
});

describe('historicalPlanOf: the plan is the stored snapshot, never recomputed', () => {
	it('reads an automatic plan when the snapshot exists and no manual period is stored', () => {
		const plan = historicalPlanOf(
			review({ effectivePlannedPeriod: { fiscalYear: 2027, period: 'FY' } })
		);

		expect(plan).toEqual({
			kind: 'planned',
			period: { fiscalYear: 2027, period: 'FY' },
			source: 'automatic'
		});
	});

	it('reads a manual plan only when the stored manual period is the snapshot', () => {
		const plan = historicalPlanOf(
			review({
				nextReviewPeriodOverride: { fiscalYear: 2027, period: 'Q2' },
				effectivePlannedPeriod: { fiscalYear: 2027, period: 'Q2' }
			})
		);

		expect(plan).toMatchObject({ kind: 'planned', source: 'manual' });
	});

	it('claims no source when the stored manual period differs from the snapshot (a backdated review)', () => {
		const plan = historicalPlanOf(
			review({
				nextReviewPeriodOverride: { fiscalYear: 2030, period: 'FY' },
				effectivePlannedPeriod: { fiscalYear: 2027, period: 'FY' }
			})
		);

		expect(plan).toEqual({
			kind: 'planned',
			period: { fiscalYear: 2027, period: 'FY' },
			recordedManualPeriod: { fiscalYear: 2030, period: 'FY' }
		});
		expect('source' in plan).toBe(false);
	});

	it('treats the same year with a different period label as a different period', () => {
		const plan = historicalPlanOf(
			review({
				nextReviewPeriodOverride: { fiscalYear: 2027, period: 'Q4' },
				effectivePlannedPeriod: { fiscalYear: 2027, period: 'FY' }
			})
		);

		expect('source' in plan).toBe(false);
	});

	it('reports a missing snapshot as not scheduled and names the one reason the review itself proves', () => {
		expect(
			historicalPlanOf(review({ effectivePlannedPeriod: undefined, reviewFrequency: undefined }))
		).toEqual({ kind: 'not-scheduled', noFrequency: true });
		expect(
			historicalPlanOf(review({ effectivePlannedPeriod: undefined, reviewFrequency: 'ANNUALLY' }))
		).toEqual({ kind: 'not-scheduled', noFrequency: false });
	});
});

describe('presentHistoryEntry', () => {
	const NOW_LOCALE = 'en-US';

	it('formats the stored values with the existing formatters and labels', () => {
		const entry = presentHistoryEntry(
			review({
				id: 'r1',
				reviewedAt: '2026-12-13',
				reviewType: 'EARNINGS',
				reportingPeriod: { fiscalYear: 2026, period: 'Q4' },
				thesisStatus: 'UNDER_OBSERVATION',
				reviewFrequency: 'SEMI_ANNUALLY',
				effectivePlannedPeriod: { fiscalYear: 2027, period: 'FY' }
			}),
			undefined,
			NOW_LOCALE
		);

		expect(entry).toMatchObject({
			dateText: '12/13/2026',
			thesisLabel: 'Under observation',
			thesisGlyph: 'observation',
			typeLabel: 'Earnings review',
			reportingPeriodText: 'Q4 FY2026',
			frequencyText: 'Semi-annually',
			plan: { label: 'Plan after this review', valueText: 'FY2027', sourceText: 'Automatic' }
		});
	});

	it('marks the current review by identity, not by position or date', () => {
		const older = review({ id: 'old', reviewedAt: '2026-01-01' });
		const newer = review({ id: 'new', reviewedAt: '2026-12-01' });

		expect(presentHistoryEntry(newer, 'old').isCurrent).toBe(false);
		expect(presentHistoryEntry(older, 'old').isCurrent).toBe(true);
		expect(presentHistoryEntry(older, undefined).isCurrent).toBe(false);
	});

	it('omits optional fields that are absent and never invents them', () => {
		const entry = presentHistoryEntry(
			review({
				reportingPeriod: undefined,
				monitoringFocus: undefined,
				comment: undefined,
				sourceUrl: undefined,
				reviewFrequency: undefined,
				effectivePlannedPeriod: undefined
			}),
			undefined
		);

		expect(entry.reportingPeriodText).toBeUndefined();
		expect(entry.monitoringFocus).toBeUndefined();
		expect(entry.comment).toBeUndefined();
		expect(entry.sourceUrl).toBeUndefined();
		expect(entry.sourceHref).toBeUndefined();
		expect(entry.frequencyText).toBe('Not set');
		expect(entry.plan).toEqual({
			label: 'Plan after this review',
			valueText: 'Not scheduled',
			reasonText: 'No review frequency was set.'
		});
	});

	it('does not turn a stored period into anything else: Q4 and H2 keep their labels', () => {
		expect(
			presentHistoryEntry(
				review({ effectivePlannedPeriod: { fiscalYear: 2027, period: 'H2' } }),
				undefined
			).plan.valueText
		).toBe('H2 FY2027');
	});

	it('links only an absolute http(s) source and keeps the stored text', () => {
		const safe = presentHistoryEntry(review({ sourceUrl: 'https://example.com/a?b=1' }), undefined);
		const unsafe = presentHistoryEntry(review({ sourceUrl: 'javascript:alert(1)' }), undefined);

		expect(safe.sourceHref).toBe('https://example.com/a?b=1');
		expect(unsafe.sourceHref).toBeUndefined();
		expect(unsafe.sourceUrl).toBe('javascript:alert(1)');
	});

	it('passes notes through as plain text (no markup interpretation)', () => {
		const entry = presentHistoryEntry(
			review({ comment: '<img src=x onerror=alert(1)>\nline 2', monitoringFocus: '<b>focus</b>' }),
			undefined
		);

		expect(entry.comment).toBe('<img src=x onerror=alert(1)>\nline 2');
		expect(entry.monitoringFocus).toBe('<b>focus</b>');
	});

	it('states a recorded manual period that is not the plan, in words that do not call it the plan', () => {
		const entry = presentHistoryEntry(
			review({
				nextReviewPeriodOverride: { fiscalYear: 2030, period: 'FY' },
				effectivePlannedPeriod: { fiscalYear: 2027, period: 'FY' }
			}),
			undefined
		);

		expect(entry.plan.sourceText).toBeUndefined();
		expect(entry.plan.recordedManualText).toBe('Manual period entered with this review: FY2030');
	});
});

describe('historyTabLabel', () => {
	it('shows the authoritative count when known and the bare label otherwise', () => {
		expect(historyTabLabel(3)).toBe('History (3)');
		expect(historyTabLabel(0)).toBe('History (0)');
		expect(historyTabLabel(undefined)).toBe('History');
	});
});
