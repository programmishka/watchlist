import { describe, expect, it } from 'vitest';
import {
	previewAppendReview,
	previewCurrentReviewCorrection,
	previewFirstReview
} from '../shared/researchPreview';
import { buildPlanPreview } from './researchPlanPreview';
import {
	newReviewValues,
	parseReviewForm,
	reviewValuesFromReview,
	type ReviewFormValues
} from './researchDraft';
import { assessedDetail, review, unassessedDetail } from './researchTestFixtures';

const NOW = new Date(2026, 11, 13);

function appendValues(overrides: Partial<ReviewFormValues> = {}): ReviewFormValues {
	return {
		...newReviewValues(NOW),
		reviewedAt: '2026-12-10',
		fiscalYear: '2026',
		period: 'Q4',
		thesisStatus: 'AT_RISK',
		frequency: 'QUARTERLY',
		...overrides
	};
}

describe('buildPlanPreview', () => {
	it('is exactly the shared first-review preview for a confirmed absence', () => {
		const detail = unassessedDetail('AAPL');
		const parsed = parseReviewForm(appendValues(), 'append');
		if (!parsed.ok || parsed.mode !== 'append') throw new Error('invalid');

		const view = buildPlanPreview(detail, parsed);
		const direct = previewFirstReview('AAPL', parsed.draft);

		expect(view.kind).toBe('ready');
		expect(view.kind === 'ready' && direct.ok && view.after).toEqual(direct.ok && direct.value);
		expect(view).toMatchObject({ becomesCurrent: true, anchorChange: 'new' });
	});

	it('is exactly the shared append preview and labels a new current review', () => {
		const detail = assessedDetail('AAPL');
		const parsed = parseReviewForm(appendValues(), 'append');
		if (!parsed.ok || parsed.mode !== 'append') throw new Error('invalid');

		const view = buildPlanPreview(detail, parsed);
		const direct = previewAppendReview(
			{
				summary: detail.summary,
				currentReview: detail.currentReview,
				previewContext: detail.previewContext
			},
			parsed.draft
		);

		expect(view.kind === 'ready' && direct.ok && view.after).toEqual(direct.ok && direct.value);
		expect(view).toMatchObject({
			kind: 'ready',
			becomesCurrent: true,
			anchorChange: 'moves',
			after: { thesisStatus: 'AT_RISK', reviewCount: 2 }
		});
	});

	it('shows a backdated append as not becoming current and leaves the live plan alone', () => {
		const detail = assessedDetail('AAPL');
		const parsed = parseReviewForm(
			appendValues({ reviewedAt: '2025-01-01', fiscalYear: '2025', period: 'Q1' }),
			'append'
		);
		if (!parsed.ok) throw new Error('invalid');

		const view = buildPlanPreview(detail, parsed);

		expect(view).toMatchObject({
			kind: 'ready',
			becomesCurrent: false,
			anchorChange: 'unchanged',
			after: { thesisStatus: 'INTACT', currentReviewId: 'review-1' }
		});
	});

	it('an event-driven review does not shift the earnings anchor', () => {
		const detail = assessedDetail('AAPL');
		const parsed = parseReviewForm(
			appendValues({ reviewType: 'EVENT_DRIVEN', fiscalYear: '2027', period: 'Q4' }),
			'append'
		);
		if (!parsed.ok) throw new Error('invalid');

		const view = buildPlanPreview(detail, parsed);

		expect(view).toMatchObject({
			kind: 'ready',
			anchorChange: 'unchanged',
			after: { lastReviewedEarningsPeriod: { fiscalYear: 2026, period: 'Q3' } }
		});
	});

	it('previews a correction that changes the anchor and handles fiscal rollover', () => {
		const detail = assessedDetail('AAPL', {
			review: { reviewFrequency: 'QUARTERLY' },
			alternativeAnchor: {
				id: 'older',
				createdAt: '2026-06-01T00:00:00.000Z',
				reviewedAt: '2026-05-01',
				reviewType: 'EARNINGS',
				reportingPeriod: { fiscalYear: 2026, period: 'Q1' },
				thesisStatus: 'INTACT',
				reviewFrequency: 'QUARTERLY'
			}
		});
		const parsed = parseReviewForm(
			{ ...reviewValuesFromReview(detail.currentReview), period: 'FY' },
			'edit'
		);
		if (!parsed.ok || parsed.mode !== 'edit') throw new Error('invalid');

		const view = buildPlanPreview(detail, parsed);
		const direct = previewCurrentReviewCorrection(
			{
				summary: detail.summary,
				currentReview: detail.currentReview,
				previewContext: detail.previewContext
			},
			parsed.draft
		);

		expect(view.kind === 'ready' && direct.ok && view.after).toEqual(direct.ok && direct.value);
		expect(view).toMatchObject({
			kind: 'ready',
			anchorChange: 'moves',
			demotesCorrectedReview: false,
			after: { lastReviewedEarningsPeriod: { fiscalYear: 2026, period: 'FY' } }
		});
		// Q4/FY with a quarterly plan rolls over into the next fiscal year.
		expect(view.kind === 'ready' && view.after.nextReviewPeriod).toEqual({
			fiscalYear: 2027,
			period: 'Q1'
		});
	});

	it('flags a manual override at or before the automatic checkpoint, without rejecting it', () => {
		const detail = assessedDetail('AAPL');
		const earlier = parseReviewForm(
			appendValues({
				overrideChoice: 'SET',
				overrideFiscalYear: '2026',
				overridePeriod: 'Q1'
			}),
			'append'
		);
		const same = parseReviewForm(
			appendValues({ overrideChoice: 'SET', overrideFiscalYear: '2027', overridePeriod: 'Q1' }),
			'append'
		);
		const later = parseReviewForm(
			appendValues({ overrideChoice: 'SET', overrideFiscalYear: '2028', overridePeriod: 'Q1' }),
			'append'
		);
		if (!earlier.ok || !same.ok || !later.ok) throw new Error('invalid');

		const earlierView = buildPlanPreview(detail, earlier);
		const sameView = buildPlanPreview(detail, same);
		const laterView = buildPlanPreview(detail, later);

		expect(earlierView.kind === 'ready' && earlierView.overrideWarning).toContain('earlier');
		expect(sameView.kind === 'ready' && sameView.overrideWarning).toContain('same checkpoint');
		expect(laterView.kind === 'ready' && laterView.overrideWarning).toBeUndefined();
		expect(earlierView.kind === 'ready' && earlierView.after.nextReviewPeriodSource).toBe(
			'override'
		);
	});

	it('shows no result for an invalid draft or a correction of an unassessed symbol', () => {
		const invalid = parseReviewForm(appendValues({ thesisStatus: '' }), 'append');
		expect(buildPlanPreview(assessedDetail('AAPL'), invalid)).toEqual({ kind: 'none' });

		const correction = parseReviewForm(
			{ ...reviewValuesFromReview(review()), frequency: 'NONE', overrideChoice: 'NONE' },
			'edit'
		);
		expect(buildPlanPreview(unassessedDetail('AAPL'), correction)).toEqual({ kind: 'none' });
	});
});
