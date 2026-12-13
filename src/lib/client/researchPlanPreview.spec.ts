import { describe, expect, it } from 'vitest';
import {
	previewAppendReview,
	previewCurrentReviewCorrection,
	previewFirstReview
} from '../shared/researchPreview';
import { buildPlanPreview, previewHighlights, type PlanPreviewView } from './researchPlanPreview';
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

describe('previewHighlights (what the preview tells the user)', () => {
	const MANUAL = { fiscalYear: 2028, period: 'H1' } as const;

	function highlightsFor(
		detail: ReturnType<typeof assessedDetail> | ReturnType<typeof unassessedDetail>,
		values: ReviewFormValues,
		mode: 'append' | 'edit' = 'append'
	) {
		const parsed = parseReviewForm(values, mode);
		if (!parsed.ok) throw new Error('invalid draft');
		const view: PlanPreviewView = buildPlanPreview(detail, parsed);
		if (view.kind !== 'ready') throw new Error('no preview');
		return {
			view,
			...previewHighlights(view, { mode, eventDriven: values.reviewType === 'EVENT_DRIVEN' })
		};
	}

	const rowKeys = (rows: readonly { key: string }[]) => rows.map((row) => row.key);

	it('reports a first review through its resulting thesis, frequency and earnings period', () => {
		const { rows, notes } = highlightsFor(unassessedDetail('AAPL'), appendValues());
		expect(rowKeys(rows)).toEqual(['thesis', 'frequency', 'anchor']);
		expect(rows[1]).toMatchObject({ value: 'Quarterly' });
		expect(rows[2]).toMatchObject({ value: 'Q4 FY2026' });
		expect(notes).toEqual([]);
	});

	it('says the thesis stays unchanged for a non-current backdated review, and only then', () => {
		const detail = assessedDetail('AAPL');
		const backdated = highlightsFor(
			detail,
			appendValues({
				reviewedAt: '2025-01-01',
				fiscalYear: '2025',
				period: 'Q1',
				thesisStatus: 'AT_RISK'
			})
		);
		expect(backdated.view).toMatchObject({ becomesCurrent: false });
		expect(backdated.notes.join(' ')).toContain('Current thesis remains unchanged');
		expect(backdated.rows[0]).toMatchObject({ key: 'thesis', value: 'Intact' });
		expect(backdated.rows[0]).not.toHaveProperty('detail');

		const current = highlightsFor(detail, appendValues());
		expect(current.notes.join(' ')).not.toContain('Current thesis remains unchanged');
		expect(current.rows[0]).toMatchObject({ value: 'At risk', detail: 'was Intact' });
	});

	it('preserves the regular schedule only when an event-driven review actually does', () => {
		const detail = assessedDetail('AAPL');
		const kept = highlightsFor(
			detail,
			appendValues({ reviewType: 'EVENT_DRIVEN', fiscalYear: '', period: '', frequency: 'INHERIT' })
		);
		expect(kept.view).toMatchObject({ becomesCurrent: true, scheduleUnchanged: true });
		expect(kept.notes).toContain('Regular review schedule remains unchanged.');

		// A different frequency changes the schedule, so nothing is claimed to be preserved.
		const changed = highlightsFor(
			detail,
			appendValues({
				reviewType: 'EVENT_DRIVEN',
				fiscalYear: '',
				period: '',
				frequency: 'ANNUALLY'
			})
		);
		expect(changed.view).toMatchObject({ scheduleUnchanged: false });
		expect(changed.notes.join(' ')).not.toContain('remains unchanged');
		expect(rowKeys(changed.rows)).toContain('frequency');
	});

	it('keeps an existing manual period for an event-driven review with an unchanged frequency', () => {
		const detail = assessedDetail('AAPL', {
			review: { nextReviewPeriodOverride: MANUAL },
			summary: {
				nextReviewPeriod: MANUAL,
				nextReviewPeriodSource: 'override'
			}
		});
		const kept = highlightsFor(
			detail,
			appendValues({ reviewType: 'EVENT_DRIVEN', fiscalYear: '', period: '', frequency: 'INHERIT' })
		);
		expect(kept.view).toMatchObject({
			scheduleUnchanged: true,
			after: { nextReviewPeriodSource: 'override' }
		});
		expect(kept.notes).toContain('Manual schedule remains unchanged.');
		expect(rowKeys(kept.rows)).not.toContain('manual');
	});

	it('shows the reset of a manual period by an earnings review or a changed frequency', () => {
		const detail = assessedDetail('AAPL', {
			review: { nextReviewPeriodOverride: MANUAL },
			summary: {
				nextReviewPeriod: MANUAL,
				nextReviewPeriodSource: 'override'
			}
		});
		const earnings = highlightsFor(detail, appendValues({ frequency: 'INHERIT' }));
		expect(earnings.rows.find((row) => row.key === 'manual')).toMatchObject({
			value: 'Reset',
			detail: 'was H1 FY2028'
		});
		const frequency = highlightsFor(
			detail,
			appendValues({
				reviewType: 'EVENT_DRIVEN',
				fiscalYear: '',
				period: '',
				frequency: 'ANNUALLY'
			})
		);
		expect(frequency.rows.find((row) => row.key === 'manual')).toMatchObject({ value: 'Reset' });
		expect(frequency.notes.join(' ')).not.toContain('remains unchanged');
	});

	it('an explicit manual period wins and is described as the manual schedule', () => {
		const { view, rows, notes } = highlightsFor(
			assessedDetail('AAPL'),
			appendValues({ overrideChoice: 'SET', overrideFiscalYear: '2029', overridePeriod: 'FY' })
		);
		expect(view).toMatchObject({ after: { nextReviewPeriodSource: 'override' } });
		expect(rows.find((row) => row.key === 'manual')).toMatchObject({ value: 'FY2029' });
		expect(notes).toContain('Manual schedule: the manual period replaces the automatic one.');
	});

	it('lists an anchor that moves with where it moves from', () => {
		const { rows } = highlightsFor(assessedDetail('AAPL'), appendValues());
		expect(rows.find((row) => row.key === 'anchor')).toMatchObject({
			value: 'Q4 FY2026',
			detail: 'moves from Q3 FY2026'
		});
	});

	it('explains an event-driven review that leaves the earnings period alone', () => {
		const { notes } = highlightsFor(
			assessedDetail('AAPL'),
			appendValues({ reviewType: 'EVENT_DRIVEN', fiscalYear: '2027', period: 'Q4' })
		);
		expect(notes.join(' ')).toContain('does not move it');
	});

	it('explains a correction that demotes the corrected review', () => {
		const detail = assessedDetail('AAPL', {
			alternativeCurrent: {
				id: 'older',
				createdAt: '2026-06-01T00:00:00.000Z',
				reviewedAt: '2026-05-01',
				reviewType: 'EARNINGS',
				reportingPeriod: { fiscalYear: 2026, period: 'Q1' },
				thesisStatus: 'AT_RISK',
				reviewFrequency: 'QUARTERLY'
			}
		});
		const values = { ...reviewValuesFromReview(detail.currentReview), reviewedAt: '2025-01-01' };
		const { view, notes } = highlightsFor(detail, values, 'edit');
		expect(view).toMatchObject({ demotesCorrectedReview: true });
		expect(notes.join(' ')).toContain('no longer the current review');
	});
});
