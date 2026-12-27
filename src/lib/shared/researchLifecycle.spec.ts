import { beforeEach, describe, expect, it } from 'vitest';
import type { FiscalPeriod, FiscalPeriodLabel } from './fiscalPeriod';
import type {
	AppendReviewDraft,
	EditCurrentReviewDraft,
	ResearchError,
	ResearchResult,
	ResearchReviewRecord
} from './research';
import { appendReview, editCurrentReview, type ReviewMutation } from './researchLifecycle';
import { compareOverrideToAutomatic, nextAutomaticReviewPeriod } from './researchSchedule';
import { deriveResearchSummary, selectCurrentReview } from './researchSummary';

const SYMBOL = 'AAPL';

const p = (fiscalYear: number, period: FiscalPeriodLabel): FiscalPeriod => ({
	fiscalYear,
	period
});

let clock = 0;
/** Strictly increasing canonical instants: each later write is "created later". */
function nextCreatedAt(): string {
	clock += 1;
	return new Date(Date.UTC(2026, 11, 1, 0, 0, clock)).toISOString();
}

beforeEach(() => {
	clock = 0;
});

function unwrap<T>(result: ResearchResult<T>): T {
	if (!result.ok) {
		throw new Error(`Expected ok, got ${JSON.stringify(result.errors)}`);
	}
	return result.value;
}

function errorsOf<T>(result: ResearchResult<T>): readonly ResearchError[] {
	if (result.ok) {
		throw new Error('Expected failure');
	}
	return result.errors;
}

function earningsDraft(
	reviewedAt: string,
	reportingPeriod: FiscalPeriod,
	extras: Partial<AppendReviewDraft> = {}
): AppendReviewDraft {
	return { reviewedAt, reviewType: 'EARNINGS', reportingPeriod, thesisStatus: 'INTACT', ...extras };
}

function eventDraft(
	reviewedAt: string,
	extras: Partial<AppendReviewDraft> = {}
): AppendReviewDraft {
	return { reviewedAt, reviewType: 'EVENT_DRIVEN', thesisStatus: 'INTACT', ...extras };
}

function append(
	reviews: readonly ResearchReviewRecord[],
	id: string,
	draft: AppendReviewDraft,
	createdAt = nextCreatedAt()
): ReviewMutation {
	return unwrap(appendReview({ symbol: SYMBOL, reviews, draft, id, createdAt }));
}

function edit(
	reviews: readonly ResearchReviewRecord[],
	reviewId: string,
	draft: EditCurrentReviewDraft
): ReviewMutation {
	return unwrap(editCurrentReview({ symbol: SYMBOL, reviews, reviewId, draft }));
}

/** An edit draft that echoes the review unchanged, then applies `changes`. */
function echo(
	review: ResearchReviewRecord,
	changes: Partial<EditCurrentReviewDraft> = {}
): EditCurrentReviewDraft {
	return {
		reviewedAt: review.reviewedAt,
		reviewType: review.reviewType,
		thesisStatus: review.thesisStatus,
		...(review.reportingPeriod && { reportingPeriod: review.reportingPeriod }),
		...(review.monitoringFocus && { monitoringFocus: review.monitoringFocus }),
		...(review.comment && { comment: review.comment }),
		...(review.reassessmentTriggers && { reassessmentTriggers: review.reassessmentTriggers }),
		reviewFrequency: review.reviewFrequency ?? null,
		nextReviewPeriodOverride: review.nextReviewPeriodOverride ?? null,
		...changes
	};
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

describe('appendReview — first review', () => {
	it('creates an identified record, normalizes the symbol, and derives the summary and snapshot', () => {
		const createdAt = '2026-12-01T09:00:00.000Z';
		const result = unwrap(
			appendReview({
				symbol: ' aapl ',
				reviews: [],
				draft: earningsDraft('2026-11-02', p(2026, 'Q3'), {
					reviewFrequency: 'QUARTERLY',
					monitoringFocus: '  margins ',
					thesisStatus: 'UNDER_OBSERVATION'
				}),
				id: 'r1',
				createdAt
			})
		);
		expect(result.review).toEqual({
			id: 'r1',
			createdAt,
			reviewedAt: '2026-11-02',
			reviewType: 'EARNINGS',
			reportingPeriod: p(2026, 'Q3'),
			thesisStatus: 'UNDER_OBSERVATION',
			reviewFrequency: 'QUARTERLY',
			monitoringFocus: 'margins',
			effectivePlannedPeriod: p(2026, 'FY')
		});
		expect(result.reviews).toEqual([result.review]);
		expect(result.summary).toEqual({
			symbol: 'AAPL',
			thesisStatus: 'UNDER_OBSERVATION',
			reviewFrequency: 'QUARTERLY',
			lastFundamentalReviewDate: '2026-11-02',
			lastReviewedEarningsPeriod: p(2026, 'Q3'),
			nextReviewPeriod: p(2026, 'FY'),
			nextReviewPeriodSource: 'automatic',
			currentReviewId: 'r1',
			reviewCount: 1
		});
	});

	it('preserves the possibility of no frequency: no plan, no snapshot', () => {
		const result = append([], 'r1', earningsDraft('2026-11-02', p(2026, 'Q3')));
		expect(result.review).not.toHaveProperty('reviewFrequency');
		expect(result.review).not.toHaveProperty('effectivePlannedPeriod');
		expect(result.summary.nextReviewPeriod).toBeUndefined();
		expect(result.summary.lastReviewedEarningsPeriod).toEqual(p(2026, 'Q3'));
	});

	it('a first EVENT_DRIVEN review has no automatic plan; a manual override becomes the plan', () => {
		const none = append([], 'r1', eventDraft('2026-11-02', { reviewFrequency: 'QUARTERLY' }));
		expect(none.summary.nextReviewPeriod).toBeUndefined();

		const manual = append(
			[],
			'r1',
			eventDraft('2026-11-02', { nextReviewPeriodOverride: p(2027, 'H1') })
		);
		expect(manual.summary.nextReviewPeriod).toEqual(p(2027, 'H1'));
		expect(manual.summary.nextReviewPeriodSource).toBe('override');
		expect(manual.review.effectivePlannedPeriod).toEqual(p(2027, 'H1'));
	});

	it('a contextual EVENT_DRIVEN period never becomes the anchor', () => {
		const result = append(
			[],
			'r1',
			eventDraft('2026-11-02', { reportingPeriod: p(2026, 'Q3'), reviewFrequency: 'QUARTERLY' })
		);
		expect(result.review.reportingPeriod).toEqual(p(2026, 'Q3'));
		expect(result.summary.lastReviewedEarningsPeriod).toBeUndefined();
		expect(result.summary.nextReviewPeriod).toBeUndefined();
	});
});

describe('appendReview — resolved frequency', () => {
	it('omission inherits the previous current review resolved frequency', () => {
		const first = append(
			[],
			'r1',
			earningsDraft('2026-05-01', p(2026, 'Q1'), { reviewFrequency: 'QUARTERLY' })
		);
		const second = append(first.reviews, 'r2', eventDraft('2026-06-01'));
		expect(second.review.reviewFrequency).toBe('QUARTERLY');
		expect(second.summary.reviewFrequency).toBe('QUARTERLY');
		// Resolved, not looked up: it is stored on the review itself.
		expect(second.review).toHaveProperty('reviewFrequency', 'QUARTERLY');
	});

	it('an explicit frequency replaces the inherited one', () => {
		const first = append(
			[],
			'r1',
			earningsDraft('2026-05-01', p(2026, 'Q1'), { reviewFrequency: 'QUARTERLY' })
		);
		const second = append(
			first.reviews,
			'r2',
			eventDraft('2026-06-01', { reviewFrequency: 'ANNUALLY' })
		);
		expect(second.summary.reviewFrequency).toBe('ANNUALLY');
		expect(second.summary.nextReviewPeriod).toEqual(p(2026, 'FY'));
	});

	it('explicit null clears the frequency and later omissions inherit nothing', () => {
		const first = append(
			[],
			'r1',
			earningsDraft('2026-05-01', p(2026, 'Q1'), { reviewFrequency: 'QUARTERLY' })
		);
		const cleared = append(
			first.reviews,
			'r2',
			eventDraft('2026-06-01', { reviewFrequency: null })
		);
		expect(cleared.review).not.toHaveProperty('reviewFrequency');
		expect(cleared.summary.reviewFrequency).toBeUndefined();
		expect(cleared.summary.nextReviewPeriod).toBeUndefined();

		const after = append(cleared.reviews, 'r3', eventDraft('2026-07-01'));
		expect(after.review).not.toHaveProperty('reviewFrequency');
		expect(after.summary.reviewFrequency).toBeUndefined();
	});

	it('omission is distinct from null: omitted inherits, null clears', () => {
		const first = append(
			[],
			'r1',
			earningsDraft('2026-05-01', p(2026, 'Q1'), { reviewFrequency: 'ANNUALLY' })
		);
		expect(append(first.reviews, 'r2', eventDraft('2026-06-01')).review.reviewFrequency).toBe(
			'ANNUALLY'
		);
		expect(
			append(first.reviews, 'r2', eventDraft('2026-06-01', { reviewFrequency: null })).review
				.reviewFrequency
		).toBeUndefined();
	});

	it('regression: August annual, November current event (omitted), backdated October quarterly keeps ANNUALLY', () => {
		const august = append(
			[],
			'aug',
			earningsDraft('2026-08-10', p(2026, 'Q2'), { reviewFrequency: 'ANNUALLY' })
		);
		const november = append(august.reviews, 'nov', eventDraft('2026-11-10'));
		expect(november.review.reviewFrequency).toBe('ANNUALLY');

		const october = append(
			november.reviews,
			'oct',
			earningsDraft('2026-10-05', p(2026, 'Q3'), { reviewFrequency: 'QUARTERLY' })
		);
		expect(october.summary.currentReviewId).toBe('nov');
		expect(october.summary.reviewFrequency).toBe('ANNUALLY');
		// The backdated review advanced the anchor (Q3) but the live plan stays annual.
		expect(october.summary.lastReviewedEarningsPeriod).toEqual(p(2026, 'Q3'));
		expect(october.summary.nextReviewPeriod).toEqual(p(2026, 'FY'));
		// And its own stored frequency is its own explicit choice.
		expect(october.review.reviewFrequency).toBe('QUARTERLY');
	});

	it('a backdated omission resolves from its chronological predecessor, not from the current review', () => {
		const first = append(
			[],
			'jan',
			earningsDraft('2026-01-10', p(2025, 'FY'), { reviewFrequency: 'SEMI_ANNUALLY' })
		);
		const current = append(
			first.reviews,
			'nov',
			eventDraft('2026-11-10', { reviewFrequency: 'QUARTERLY' })
		);
		const backdated = append(current.reviews, 'jun', eventDraft('2026-06-01'));
		expect(backdated.review.reviewFrequency).toBe('SEMI_ANNUALLY');
		expect(backdated.summary.reviewFrequency).toBe('QUARTERLY');
	});

	it('a backdated omission with no predecessor resolves to no frequency', () => {
		const current = append(
			[],
			'nov',
			earningsDraft('2026-11-10', p(2026, 'Q3'), { reviewFrequency: 'QUARTERLY' })
		);
		const earliest = append(current.reviews, 'jan', eventDraft('2026-01-01'));
		expect(earliest.review).not.toHaveProperty('reviewFrequency');
		expect(earliest.summary.reviewFrequency).toBe('QUARTERLY');
	});

	it('does not apply thesis suggestions automatically', () => {
		const first = append(
			[],
			'r1',
			earningsDraft('2026-05-01', p(2026, 'Q1'), { reviewFrequency: 'ANNUALLY' })
		);
		const atRisk = append(
			first.reviews,
			'r2',
			eventDraft('2026-06-01', { thesisStatus: 'AT_RISK' })
		);
		expect(atRisk.summary.thesisStatus).toBe('AT_RISK');
		expect(atRisk.summary.reviewFrequency).toBe('ANNUALLY');
	});
});

describe('appendReview — override transitions for a new current review', () => {
	function withOverride() {
		return append(
			[],
			'base',
			earningsDraft('2026-05-01', p(2026, 'Q1'), {
				reviewFrequency: 'QUARTERLY',
				nextReviewPeriodOverride: p(2026, 'Q4')
			})
		);
	}

	it('T1: a new current EARNINGS review with the override absent clears the previous override', () => {
		const result = append(withOverride().reviews, 'r2', earningsDraft('2026-08-01', p(2026, 'Q2')));
		expect(result.review).not.toHaveProperty('nextReviewPeriodOverride');
		expect(result.summary.nextReviewPeriod).toEqual(p(2026, 'Q3'));
		expect(result.summary.nextReviewPeriodSource).toBe('automatic');
	});

	it('T1 variant: the plan derives from the authoritative anchor, which may be an older review', () => {
		const base = append(
			[],
			'q3',
			earningsDraft('2026-11-24', p(2026, 'Q3'), { reviewFrequency: 'QUARTERLY' })
		);
		const q1 = append(base.reviews, 'q1', earningsDraft('2026-12-02', p(2026, 'Q1')));
		expect(q1.summary.currentReviewId).toBe('q1');
		expect(q1.summary.lastReviewedEarningsPeriod).toEqual(p(2026, 'Q3'));
		expect(q1.summary.nextReviewPeriod).toEqual(p(2026, 'FY'));
	});

	it('T2: a new current EVENT_DRIVEN review with unchanged frequency inherits the override', () => {
		const result = append(withOverride().reviews, 'r2', eventDraft('2026-06-01'));
		expect(result.review.nextReviewPeriodOverride).toEqual(p(2026, 'Q4'));
		expect(result.summary.nextReviewPeriod).toEqual(p(2026, 'Q4'));
		expect(result.summary.nextReviewPeriodSource).toBe('override');
		expect(result.review.effectivePlannedPeriod).toEqual(p(2026, 'Q4'));
	});

	it('T2: restating the same frequency explicitly still counts as unchanged', () => {
		const result = append(
			withOverride().reviews,
			'r2',
			eventDraft('2026-06-01', { reviewFrequency: 'QUARTERLY' })
		);
		expect(result.summary.nextReviewPeriodSource).toBe('override');
	});

	it('T2: an inherited override is a copy, not an alias of the previous review period', () => {
		const base = withOverride();
		const result = append(base.reviews, 'r2', eventDraft('2026-06-01'));
		expect(result.review.nextReviewPeriodOverride).not.toBe(base.review.nextReviewPeriodOverride);
	});

	it('T3: a new current EVENT_DRIVEN review with a changed frequency clears the override', () => {
		const result = append(
			withOverride().reviews,
			'r2',
			eventDraft('2026-06-01', { reviewFrequency: 'ANNUALLY' })
		);
		expect(result.review).not.toHaveProperty('nextReviewPeriodOverride');
		expect(result.summary.nextReviewPeriod).toEqual(p(2026, 'FY'));
		expect(result.summary.nextReviewPeriodSource).toBe('automatic');
	});

	it('T3: clearing the frequency also counts as a change', () => {
		const result = append(
			withOverride().reviews,
			'r2',
			eventDraft('2026-06-01', { reviewFrequency: null })
		);
		expect(result.review).not.toHaveProperty('nextReviewPeriodOverride');
		expect(result.summary.nextReviewPeriod).toBeUndefined();
	});

	it('inherits an override when neither review ever had a frequency (unchanged: none → none)', () => {
		const first = append(
			[],
			'r1',
			eventDraft('2026-05-01', { nextReviewPeriodOverride: p(2027, 'H1') })
		);
		const second = append(first.reviews, 'r2', eventDraft('2026-06-01'));
		expect(second.summary.nextReviewPeriod).toEqual(p(2027, 'H1'));
		expect(second.summary.nextReviewPeriodSource).toBe('override');
	});

	it('T4: an explicit null clears the override, even where EVENT_DRIVEN would inherit it', () => {
		const result = append(
			withOverride().reviews,
			'r2',
			eventDraft('2026-06-01', { nextReviewPeriodOverride: null })
		);
		expect(result.review).not.toHaveProperty('nextReviewPeriodOverride');
		expect(result.summary.nextReviewPeriod).toEqual(p(2026, 'Q2'));
		expect(result.summary.nextReviewPeriodSource).toBe('automatic');
	});

	it('T4: an explicit null with no anchor leaves no plan', () => {
		const first = append(
			[],
			'r1',
			eventDraft('2026-05-01', { nextReviewPeriodOverride: p(2027, 'H1') })
		);
		const cleared = append(
			first.reviews,
			'r2',
			eventDraft('2026-06-01', { nextReviewPeriodOverride: null })
		);
		expect(cleared.summary.nextReviewPeriod).toBeUndefined();
		expect(cleared.summary.nextReviewPeriodSource).toBeUndefined();
	});

	it('T5: an explicit period replaces the override, for EARNINGS and EVENT_DRIVEN alike', () => {
		const earnings = append(
			withOverride().reviews,
			'r2',
			earningsDraft('2026-08-01', p(2026, 'Q2'), { nextReviewPeriodOverride: p(2027, 'Q1') })
		);
		expect(earnings.summary.nextReviewPeriod).toEqual(p(2027, 'Q1'));
		const event = append(
			withOverride().reviews,
			'r2',
			eventDraft('2026-08-01', { nextReviewPeriodOverride: p(2027, 'Q2') })
		);
		expect(event.summary.nextReviewPeriod).toEqual(p(2027, 'Q2'));
	});

	it('T8: a manual override wins even without an anchor or frequency', () => {
		const result = append(
			[],
			'r1',
			eventDraft('2026-05-01', { nextReviewPeriodOverride: p(2026, 'Q4') })
		);
		expect(result.summary.nextReviewPeriod).toEqual(p(2026, 'Q4'));
		expect(result.summary.nextReviewPeriodSource).toBe('override');
	});

	it('T9/T10: same-checkpoint and earlier overrides are accepted and classifiable for a warning', () => {
		const base = append(
			[],
			'r1',
			earningsDraft('2026-05-01', p(2026, 'Q3'), { reviewFrequency: 'QUARTERLY' })
		);
		const automatic = nextAutomaticReviewPeriod(p(2026, 'Q3'), 'QUARTERLY');
		expect(automatic).toEqual(p(2026, 'FY'));

		const same = append(
			base.reviews,
			'r2',
			eventDraft('2026-06-01', { nextReviewPeriodOverride: p(2026, 'Q4') })
		);
		expect(same.summary.nextReviewPeriod).toEqual(p(2026, 'Q4'));
		expect(compareOverrideToAutomatic(same.summary.nextReviewPeriod, automatic)).toBe(
			'SAME_CHECKPOINT'
		);

		const earlier = append(
			base.reviews,
			'r3',
			eventDraft('2026-06-01', { nextReviewPeriodOverride: p(2026, 'Q1') })
		);
		expect(earlier.summary.nextReviewPeriod).toEqual(p(2026, 'Q1'));
		expect(compareOverrideToAutomatic(earlier.summary.nextReviewPeriod, automatic)).toBe('EARLIER');
	});

	it('T11: an override outside 1900–2100 is rejected', () => {
		const result = appendReview({
			symbol: SYMBOL,
			reviews: [],
			draft: eventDraft('2026-05-01', { nextReviewPeriodOverride: p(2101, 'FY') }),
			id: 'r1',
			createdAt: nextCreatedAt()
		});
		expect(errorsOf(result)).toEqual([
			{ field: 'nextReviewPeriodOverride.fiscalYear', code: 'INVALID_FISCAL_YEAR' }
		]);
	});
});

describe('appendReview — backdated (non-current) append', () => {
	function current() {
		const base = append(
			[],
			'current',
			earningsDraft('2026-05-10', p(2026, 'Q1'), {
				reviewFrequency: 'QUARTERLY',
				thesisStatus: 'INTACT',
				nextReviewPeriodOverride: p(2026, 'Q4')
			})
		);
		return base;
	}

	it('cannot change the live thesis, frequency or override (T7)', () => {
		const base = current();
		const backdated = append(
			base.reviews,
			'old',
			earningsDraft('2026-02-01', p(2026, 'Q3'), {
				thesisStatus: 'AT_RISK',
				reviewFrequency: 'ANNUALLY',
				nextReviewPeriodOverride: p(2030, 'FY')
			})
		);
		expect(backdated.summary.currentReviewId).toBe('current');
		expect(backdated.summary.thesisStatus).toBe('INTACT');
		expect(backdated.summary.reviewFrequency).toBe('QUARTERLY');
		expect(backdated.summary.nextReviewPeriod).toEqual(p(2026, 'Q4'));
		expect(backdated.summary.nextReviewPeriodSource).toBe('override');
		// The current review is the identical object, untouched.
		expect(backdated.reviews[0]).toBe(base.review);
	});

	it('keeps its own explicit override as historical data only', () => {
		const backdated = append(
			current().reviews,
			'old',
			eventDraft('2026-02-01', { nextReviewPeriodOverride: p(2030, 'FY') })
		);
		expect(backdated.review.nextReviewPeriodOverride).toEqual(p(2030, 'FY'));
		expect(backdated.summary.nextReviewPeriod).toEqual(p(2026, 'Q4'));
	});

	it('does not inherit the current override or clear anything when its own override is absent', () => {
		const base = current();
		for (const draft of [eventDraft('2026-02-01'), earningsDraft('2026-02-01', p(2025, 'FY'))]) {
			const backdated = append(base.reviews, 'old', draft);
			expect(backdated.review).not.toHaveProperty('nextReviewPeriodOverride');
			expect(backdated.summary.nextReviewPeriod).toEqual(p(2026, 'Q4'));
		}
	});

	it('can advance the anchor and so recompute an automatic plan', () => {
		const base = append(
			[],
			'current',
			earningsDraft('2026-05-10', p(2026, 'Q1'), { reviewFrequency: 'QUARTERLY' })
		);
		expect(base.summary.nextReviewPeriod).toEqual(p(2026, 'Q2'));

		const backdated = append(base.reviews, 'old', earningsDraft('2026-02-01', p(2026, 'Q3')));
		expect(backdated.summary.currentReviewId).toBe('current');
		expect(backdated.summary.lastReviewedEarningsPeriod).toEqual(p(2026, 'Q3'));
		expect(backdated.summary.nextReviewPeriod).toEqual(p(2026, 'FY'));
		expect(backdated.summary.nextReviewPeriodSource).toBe('automatic');
	});

	it('leaves an override plan unchanged even when the anchor advances', () => {
		const backdated = append(current().reviews, 'old', earningsDraft('2026-02-01', p(2026, 'Q3')));
		expect(backdated.summary.lastReviewedEarningsPeriod).toEqual(p(2026, 'Q3'));
		expect(backdated.summary.nextReviewPeriod).toEqual(p(2026, 'Q4'));
		expect(backdated.summary.nextReviewPeriodSource).toBe('override');
	});

	it('snapshots the resulting live plan (from the current review), not an invented forecast', () => {
		const base = append(
			[],
			'current',
			earningsDraft('2026-05-10', p(2026, 'Q1'), { reviewFrequency: 'QUARTERLY' })
		);
		const backdated = append(
			base.reviews,
			'old',
			earningsDraft('2026-02-01', p(2026, 'Q3'), { reviewFrequency: 'ANNUALLY' })
		);
		expect(backdated.review.effectivePlannedPeriod).toEqual(backdated.summary.nextReviewPeriod);
		expect(backdated.review.effectivePlannedPeriod).toEqual(p(2026, 'FY'));
	});

	it('does not rewrite any existing snapshot', () => {
		const base = append(
			[],
			'current',
			earningsDraft('2026-05-10', p(2026, 'Q1'), { reviewFrequency: 'QUARTERLY' })
		);
		const backdated = append(base.reviews, 'old', earningsDraft('2026-02-01', p(2026, 'Q3')));
		expect(base.review.effectivePlannedPeriod).toEqual(p(2026, 'Q2'));
		expect(backdated.reviews[0]).toBe(base.review);
		expect(backdated.reviews[0].effectivePlannedPeriod).toEqual(p(2026, 'Q2'));
	});
});

describe('appendReview — ordering and identity', () => {
	it('a same-day review created later becomes current; one created earlier does not', () => {
		const first = append(
			[],
			'r1',
			earningsDraft('2026-06-01', p(2026, 'Q1'), {
				reviewFrequency: 'QUARTERLY',
				thesisStatus: 'INTACT'
			}),
			'2026-06-01T08:00:00.000Z'
		);
		const later = append(
			first.reviews,
			'r2',
			eventDraft('2026-06-01', { thesisStatus: 'AT_RISK' }),
			'2026-06-01T09:00:00.000Z'
		);
		expect(later.summary.currentReviewId).toBe('r2');

		const earlier = append(
			first.reviews,
			'r3',
			eventDraft('2026-06-01', { thesisStatus: 'AT_RISK' }),
			'2026-06-01T07:00:00.000Z'
		);
		expect(earlier.summary.currentReviewId).toBe('r1');
		expect(earlier.summary.thesisStatus).toBe('INTACT');
	});

	it('resolves an omitted frequency for a same-day, earlier-created review from the review before it in order', () => {
		const oldest = append(
			[],
			'r0',
			earningsDraft('2026-05-01', p(2026, 'Q1'), { reviewFrequency: 'ANNUALLY' }),
			'2026-05-01T08:00:00.000Z'
		);
		const current = append(
			oldest.reviews,
			'r1',
			eventDraft('2026-06-01', { reviewFrequency: 'QUARTERLY' }),
			'2026-06-01T08:00:00.000Z'
		);
		const sameDayEarlier = append(
			current.reviews,
			'r2',
			eventDraft('2026-06-01'),
			'2026-06-01T07:00:00.000Z'
		);
		expect(sameDayEarlier.review.reviewFrequency).toBe('ANNUALLY');
		expect(sameDayEarlier.summary.currentReviewId).toBe('r1');
	});

	it('appends last and preserves every existing review by reference', () => {
		const first = append(
			[],
			'r1',
			earningsDraft('2026-05-01', p(2026, 'Q1'), { reviewFrequency: 'QUARTERLY' })
		);
		const second = append(first.reviews, 'r2', eventDraft('2026-06-01'));
		const third = append(second.reviews, 'r3', eventDraft('2026-03-01'));
		expect(third.reviews).toHaveLength(3);
		expect(third.reviews[0]).toBe(first.review);
		expect(third.reviews[1]).toBe(second.review);
		expect(third.reviews[2]).toBe(third.review);
	});

	it('rejects a duplicate id', () => {
		const first = append([], 'r1', eventDraft('2026-05-01'));
		const result = appendReview({
			symbol: SYMBOL,
			reviews: first.reviews,
			draft: eventDraft('2026-06-01'),
			id: 'r1',
			createdAt: nextCreatedAt()
		});
		expect(errorsOf(result)).toEqual([{ field: 'id', code: 'DUPLICATE_REVIEW_ID' }]);
	});

	it('rejects invalid caller-supplied identity, instant, symbol and draft, collecting all errors', () => {
		const result = appendReview({
			symbol: 'AAPL!',
			reviews: [],
			draft: { reviewedAt: '2026-02-30' } as unknown as AppendReviewDraft,
			id: 'bad id',
			createdAt: '2026-12-01'
		});
		expect(errorsOf(result).map((error) => error.field)).toEqual([
			'symbol',
			'id',
			'createdAt',
			'reviewedAt',
			'reviewType',
			'thesisStatus'
		]);
	});

	it('validates the draft at runtime even if the static type was bypassed', () => {
		const result = appendReview({
			symbol: SYMBOL,
			reviews: [],
			draft: earningsDraft('2026-05-01', p(2026, 'Q1'), { comment: 'bad\u0000' }),
			id: 'r1',
			createdAt: nextCreatedAt()
		});
		expect(errorsOf(result)).toEqual([{ field: 'comment', code: 'CONTROL_CHARACTER' }]);
	});

	it('an EARNINGS draft without a reporting period is rejected', () => {
		const result = appendReview({
			symbol: SYMBOL,
			reviews: [],
			draft: { reviewedAt: '2026-05-01', reviewType: 'EARNINGS', thesisStatus: 'INTACT' },
			id: 'r1',
			createdAt: nextCreatedAt()
		});
		expect(errorsOf(result)).toEqual([
			{ field: 'reportingPeriod', code: 'REPORTING_PERIOD_REQUIRED' }
		]);
	});
});

describe('editCurrentReview', () => {
	function history() {
		const first = append(
			[],
			'older',
			earningsDraft('2026-05-01', p(2026, 'Q1'), {
				reviewFrequency: 'ANNUALLY',
				thesisStatus: 'INTACT'
			})
		);
		const second = append(
			first.reviews,
			'current',
			earningsDraft('2026-09-01', p(2026, 'Q3'), {
				reviewFrequency: 'QUARTERLY',
				thesisStatus: 'AT_RISK',
				nextReviewPeriodOverride: p(2027, 'Q1'),
				comment: 'original'
			})
		);
		return second.reviews;
	}

	it('preserves id and createdAt, replaces content, and recomputes only its own snapshot', () => {
		const reviews = history();
		const current = reviews[1];
		const olderSnapshot = reviews[0].effectivePlannedPeriod;
		const result = edit(
			reviews,
			'current',
			echo(current, { comment: 'corrected', nextReviewPeriodOverride: null })
		);

		expect(result.review.id).toBe('current');
		expect(result.review.createdAt).toBe(current.createdAt);
		expect(result.review.comment).toBe('corrected');
		expect(result.review).not.toHaveProperty('nextReviewPeriodOverride');
		// Snapshot recomputed to the corrected live plan: quarterly from Q3 → FY2026.
		expect(result.review.effectivePlannedPeriod).toEqual(p(2026, 'FY'));
		expect(current.effectivePlannedPeriod).toEqual(p(2027, 'Q1'));
		// The older review is untouched: same object, same snapshot.
		expect(result.reviews).toHaveLength(2);
		expect(result.reviews[0]).toBe(reviews[0]);
		expect(result.reviews[0].effectivePlannedPeriod).toEqual(olderSnapshot);
		expect(result.reviews[1]).toBe(result.review);
	});

	it('only the current review can be edited; historical entries are immutable', () => {
		const reviews = history();
		const result = editCurrentReview({
			symbol: SYMBOL,
			reviews,
			reviewId: 'older',
			draft: echo(reviews[0], { comment: 'rewrite history' })
		});
		expect(errorsOf(result)).toEqual([{ field: 'reviewId', code: 'REVIEW_NOT_CURRENT' }]);
	});

	it('reports an unknown review and an empty history as not found', () => {
		const reviews = history();
		expect(
			errorsOf(
				editCurrentReview({ symbol: SYMBOL, reviews, reviewId: 'missing', draft: echo(reviews[1]) })
			)
		).toEqual([{ field: 'reviewId', code: 'REVIEW_NOT_FOUND' }]);
		expect(
			errorsOf(
				editCurrentReview({ symbol: SYMBOL, reviews: [], reviewId: 'x', draft: echo(reviews[1]) })
			)
		).toEqual([{ field: 'reviewId', code: 'REVIEW_NOT_FOUND' }]);
	});

	it('rejects a malformed review id before looking anything up', () => {
		const reviews = history();
		expect(
			errorsOf(
				editCurrentReview({ symbol: SYMBOL, reviews, reviewId: 'bad id', draft: echo(reviews[1]) })
			)
		).toEqual([{ field: 'reviewId', code: 'INVALID_REVIEW_ID' }]);
	});

	describe('explicit intent for frequency and override', () => {
		it('rejects a draft that omits either three-state field', () => {
			const reviews = history();
			const { reviewFrequency: _f, nextReviewPeriodOverride: _o, ...rest } = echo(reviews[1]);
			void _f;
			void _o;
			const result = editCurrentReview({
				symbol: SYMBOL,
				reviews,
				reviewId: 'current',
				draft: rest as EditCurrentReviewDraft
			});
			expect(errorsOf(result)).toEqual([
				{ field: 'reviewFrequency', code: 'REQUIRED' },
				{ field: 'nextReviewPeriodOverride', code: 'REQUIRED' }
			]);
		});

		it('echoing the existing values preserves frequency and override exactly', () => {
			const reviews = history();
			const result = edit(
				reviews,
				'current',
				echo(reviews[1], { comment: 'only the note changed' })
			);
			expect(result.review.reviewFrequency).toBe('QUARTERLY');
			expect(result.review.nextReviewPeriodOverride).toEqual(p(2027, 'Q1'));
			expect(result.summary.nextReviewPeriod).toEqual(p(2027, 'Q1'));
			expect(result.summary.nextReviewPeriodSource).toBe('override');
		});

		it('T6: the override survives a frequency and thesis change when sent unchanged', () => {
			const reviews = history();
			const result = edit(
				reviews,
				'current',
				echo(reviews[1], { reviewFrequency: 'ANNUALLY', thesisStatus: 'INTACT' })
			);
			expect(result.summary.reviewFrequency).toBe('ANNUALLY');
			expect(result.summary.thesisStatus).toBe('INTACT');
			expect(result.summary.nextReviewPeriod).toEqual(p(2027, 'Q1'));
		});

		it('T4: an explicit null clears the override and the plan returns to automatic', () => {
			const reviews = history();
			const result = edit(reviews, 'current', echo(reviews[1], { nextReviewPeriodOverride: null }));
			expect(result.summary.nextReviewPeriodSource).toBe('automatic');
			expect(result.summary.nextReviewPeriod).toEqual(p(2026, 'FY'));
		});

		it('T4: clearing the override with no anchor or frequency leaves no plan', () => {
			const only = append(
				[],
				'only',
				eventDraft('2026-05-01', { nextReviewPeriodOverride: p(2027, 'H1') })
			);
			const result = edit(
				only.reviews,
				'only',
				echo(only.review, { nextReviewPeriodOverride: null })
			);
			expect(result.summary.nextReviewPeriod).toBeUndefined();
			expect(result.review).not.toHaveProperty('effectivePlannedPeriod');
		});

		it('T5: an explicit period replaces the override', () => {
			const reviews = history();
			const result = edit(
				reviews,
				'current',
				echo(reviews[1], { nextReviewPeriodOverride: p(2026, 'Q4') })
			);
			expect(result.summary.nextReviewPeriod).toEqual(p(2026, 'Q4'));
			expect(result.review.effectivePlannedPeriod).toEqual(p(2026, 'Q4'));
		});

		it('a changed frequency with the override cleared recomputes the automatic plan', () => {
			const reviews = history();
			const result = edit(
				reviews,
				'current',
				echo(reviews[1], { reviewFrequency: 'SEMI_ANNUALLY', nextReviewPeriodOverride: null })
			);
			expect(result.summary.nextReviewPeriod).toEqual(p(2026, 'FY'));
			const annual = edit(
				reviews,
				'current',
				echo(reviews[1], { reviewFrequency: 'ANNUALLY', nextReviewPeriodOverride: null })
			);
			expect(annual.summary.nextReviewPeriod).toEqual(p(2026, 'FY'));
		});

		it('an explicit null frequency clears it and removes the automatic plan', () => {
			const reviews = history();
			const result = edit(
				reviews,
				'current',
				echo(reviews[1], { reviewFrequency: null, nextReviewPeriodOverride: null })
			);
			expect(result.review).not.toHaveProperty('reviewFrequency');
			expect(result.summary.reviewFrequency).toBeUndefined();
			expect(result.summary.nextReviewPeriod).toBeUndefined();
		});
	});

	describe('corrections that change current identity or the anchor', () => {
		it('EARNINGS → EVENT_DRIVEN lowers the anchor to the remaining earnings review', () => {
			const reviews = history();
			const result = edit(
				reviews,
				'current',
				echo(reviews[1], {
					reviewType: 'EVENT_DRIVEN',
					reportingPeriod: undefined,
					nextReviewPeriodOverride: null
				})
			);
			expect(result.summary.lastReviewedEarningsPeriod).toEqual(p(2026, 'Q1'));
			// quarterly from Q1 FY2026 → Q2 FY2026
			expect(result.summary.nextReviewPeriod).toEqual(p(2026, 'Q2'));
		});

		it('EARNINGS → EVENT_DRIVEN removes the anchor entirely when it was the only earnings review', () => {
			const only = append(
				[],
				'only',
				earningsDraft('2026-05-01', p(2026, 'Q1'), { reviewFrequency: 'QUARTERLY' })
			);
			const result = edit(
				only.reviews,
				'only',
				echo(only.review, {
					reviewType: 'EVENT_DRIVEN',
					reportingPeriod: undefined
				})
			);
			expect(result.summary.lastReviewedEarningsPeriod).toBeUndefined();
			expect(result.summary.nextReviewPeriod).toBeUndefined();
		});

		it('EVENT_DRIVEN → EARNINGS requires a reporting period and can become the anchor', () => {
			const reviews = history();
			const event = append(reviews, 'event', eventDraft('2026-11-01'));
			const missing = editCurrentReview({
				symbol: SYMBOL,
				reviews: event.reviews,
				reviewId: 'event',
				draft: echo(event.review, { reviewType: 'EARNINGS', nextReviewPeriodOverride: null })
			});
			expect(errorsOf(missing)).toEqual([
				{ field: 'reportingPeriod', code: 'REPORTING_PERIOD_REQUIRED' }
			]);

			const fixed = edit(
				event.reviews,
				'event',
				echo(event.review, {
					reviewType: 'EARNINGS',
					reportingPeriod: p(2026, 'FY'),
					nextReviewPeriodOverride: null
				})
			);
			expect(fixed.summary.lastReviewedEarningsPeriod).toEqual(p(2026, 'FY'));
			expect(fixed.summary.nextReviewPeriod).toEqual(p(2027, 'Q1'));
		});

		it('changing the reporting period of the anchor review shifts the schedule', () => {
			const reviews = history();
			const result = edit(
				reviews,
				'current',
				echo(reviews[1], { reportingPeriod: p(2026, 'Q2'), nextReviewPeriodOverride: null })
			);
			expect(result.summary.lastReviewedEarningsPeriod).toEqual(p(2026, 'Q2'));
			expect(result.summary.nextReviewPeriod).toEqual(p(2026, 'Q3'));
		});

		it('editing the date so the review is demoted: the newly current review supplies its own resolved values', () => {
			const reviews = history();
			const result = edit(reviews, 'current', echo(reviews[1], { reviewedAt: '2026-03-01' }));
			expect(result.summary.currentReviewId).toBe('older');
			expect(result.summary.thesisStatus).toBe('INTACT');
			expect(result.summary.reviewFrequency).toBe('ANNUALLY');
			// 'older' carries no override, so the plan derives from the (still highest) Q3 anchor annually.
			expect(result.summary.lastReviewedEarningsPeriod).toEqual(p(2026, 'Q3'));
			expect(result.summary.nextReviewPeriod).toEqual(p(2026, 'FY'));
			expect(result.summary.nextReviewPeriodSource).toBe('automatic');
			// The edited review keeps its own stored values and records the post-correction live plan.
			expect(result.review.reviewFrequency).toBe('QUARTERLY');
			expect(result.review.nextReviewPeriodOverride).toEqual(p(2027, 'Q1'));
			expect(result.review.effectivePlannedPeriod).toEqual(p(2026, 'FY'));
			expect(result.reviews[0]).toBe(reviews[0]);
		});

		it('text-only corrections have no schedule effect', () => {
			const reviews = history();
			const before = deriveResearchSummary(SYMBOL, reviews);
			const result = edit(
				reviews,
				'current',
				echo(reviews[1], {
					monitoringFocus: 'new focus',
					comment: 'new comment',
					reassessmentTriggers: 'Dividend cut\nLoss of the largest customer'
				})
			);
			expect(result.summary).toEqual(before);
			expect(result.review.effectivePlannedPeriod).toEqual(reviews[1].effectivePlannedPeriod);
			expect(result.review.reassessmentTriggers).toBe('Dividend cut\nLoss of the largest customer');
		});

		it('clearing the reassessment triggers with null removes them and changes nothing else', () => {
			const reviews = history();
			const withTriggers = edit(
				reviews,
				'current',
				echo(reviews[1], { reassessmentTriggers: 'Guidance cut' })
			);
			const cleared = edit(
				withTriggers.reviews,
				'current',
				echo(withTriggers.review, { reassessmentTriggers: null })
			);
			expect(cleared.review).not.toHaveProperty('reassessmentTriggers');
			expect(cleared.review).toEqual(reviews[1]);
			expect(cleared.summary).toEqual(deriveResearchSummary(SYMBOL, reviews));
		});

		it('a correction that omits the reassessment triggers keeps the stored text', () => {
			const reviews = history();
			const withTriggers = edit(
				reviews,
				'current',
				echo(reviews[1], { reassessmentTriggers: 'Guidance cut' })
			);
			const legacyCorrection = {
				...echo(withTriggers.review, { thesisStatus: 'UNDER_OBSERVATION' })
			};
			delete legacyCorrection.reassessmentTriggers;
			const corrected = edit(withTriggers.reviews, 'current', legacyCorrection);
			expect(corrected.review.reassessmentTriggers).toBe('Guidance cut');
			expect(corrected.review.thesisStatus).toBe('UNDER_OBSERVATION');
		});

		it('re-derives from the complete resulting history', () => {
			const reviews = history();
			const result = edit(reviews, 'current', echo(reviews[1], { reviewedAt: '2026-03-01' }));
			expect(result.summary).toEqual(deriveResearchSummary(SYMBOL, result.reviews));
			expect(result.summary.currentReviewId).toBe(selectCurrentReview(result.reviews)?.id);
		});
	});
});

describe('reassessment triggers are informational only', () => {
	it('an append with triggers yields the same thesis, frequency, schedule and snapshot as one without', () => {
		const first = append([], 'r1', earningsDraft('2026-02-01', p(2025, 'Q4')));
		const draft = earningsDraft('2026-05-01', p(2026, 'Q1'), {
			thesisStatus: 'UNDER_OBSERVATION',
			reviewFrequency: 'QUARTERLY'
		});
		const createdAt = nextCreatedAt();
		const without = append(first.reviews, 'r2', draft, createdAt);
		const withTriggers = append(
			first.reviews,
			'r2',
			{ ...draft, reassessmentTriggers: 'Thesis at risk if margins fall below 20 %' },
			createdAt
		);
		expect(withTriggers.summary).toEqual(without.summary);
		expect({ ...withTriggers.review, reassessmentTriggers: undefined }).toEqual({
			...without.review,
			reassessmentTriggers: undefined
		});
		expect(withTriggers.review.reassessmentTriggers).toBe(
			'Thesis at risk if margins fall below 20 %'
		);
	});
});

describe('snapshots', () => {
	it('records the live plan after each write and never rewrites earlier ones', () => {
		const first = append(
			[],
			'r1',
			earningsDraft('2026-02-01', p(2026, 'Q1'), { reviewFrequency: 'QUARTERLY' })
		);
		const second = append(first.reviews, 'r2', earningsDraft('2026-05-01', p(2026, 'Q2')));
		const third = append(
			second.reviews,
			'r3',
			earningsDraft('2026-08-01', p(2026, 'Q3'), { reviewFrequency: 'ANNUALLY' })
		);

		expect(first.review.effectivePlannedPeriod).toEqual(p(2026, 'Q2'));
		expect(second.review.effectivePlannedPeriod).toEqual(p(2026, 'Q3'));
		expect(third.review.effectivePlannedPeriod).toEqual(p(2026, 'FY'));
		expect(third.reviews.map((review) => review.effectivePlannedPeriod)).toEqual([
			p(2026, 'Q2'),
			p(2026, 'Q3'),
			p(2026, 'FY')
		]);
	});

	it('are a record only: bogus stored snapshots never influence derivation or new snapshots', () => {
		const clean = append(
			[],
			'r1',
			earningsDraft('2026-02-01', p(2026, 'Q1'), { reviewFrequency: 'QUARTERLY' })
		);
		const poisoned: readonly ResearchReviewRecord[] = [
			{ ...clean.review, effectivePlannedPeriod: p(2099, 'Q3') }
		];
		const fromClean = append(clean.reviews, 'r2', eventDraft('2026-03-01'));
		const fromPoisoned = append(
			poisoned,
			'r2',
			eventDraft('2026-03-01'),
			fromClean.review.createdAt
		);
		expect(fromPoisoned.summary).toEqual(fromClean.summary);
		expect(fromPoisoned.review).toEqual(fromClean.review);
		// The poisoned older snapshot is carried through untouched, not "fixed".
		expect(fromPoisoned.reviews[0].effectivePlannedPeriod).toEqual(p(2099, 'Q3'));
	});

	it('a future rule change would alter the live plan but never rewrites history', () => {
		const first = append(
			[],
			'r1',
			earningsDraft('2026-02-01', p(2026, 'Q1'), { reviewFrequency: 'QUARTERLY' })
		);
		const stored: readonly ResearchReviewRecord[] = [
			{ ...first.review, effectivePlannedPeriod: p(2026, 'Q4') } // pretend an older rule produced this
		];
		expect(deriveResearchSummary(SYMBOL, stored)?.nextReviewPeriod).toEqual(p(2026, 'Q2'));
		expect(stored[0].effectivePlannedPeriod).toEqual(p(2026, 'Q4'));
	});
});

describe('purity and boundaries', () => {
	it('never mutates frozen inputs', () => {
		const first = append(
			[],
			'r1',
			earningsDraft('2026-02-01', p(2026, 'Q1'), { reviewFrequency: 'QUARTERLY' })
		);
		const reviews = deepFreeze([...first.reviews]);
		const draft = deepFreeze(eventDraft('2026-03-01'));
		const before = JSON.stringify(reviews);
		const appended = appendReview({
			symbol: SYMBOL,
			reviews,
			draft,
			id: 'r2',
			createdAt: nextCreatedAt()
		});
		expect(appended.ok).toBe(true);
		const editDraft = deepFreeze(echo(reviews[0], { comment: 'x' }));
		expect(
			editCurrentReview({ symbol: SYMBOL, reviews, reviewId: 'r1', draft: editDraft }).ok
		).toBe(true);
		expect(JSON.stringify(reviews)).toBe(before);
	});

	it('is deterministic for identical inputs', () => {
		const first = append(
			[],
			'r1',
			earningsDraft('2026-02-01', p(2026, 'Q1'), { reviewFrequency: 'QUARTERLY' })
		);
		const input = {
			symbol: SYMBOL,
			reviews: first.reviews,
			draft: eventDraft('2026-03-01'),
			id: 'r2',
			createdAt: '2026-12-01T00:00:59.000Z'
		};
		expect(appendReview(input)).toEqual(appendReview(input));
	});

	it('returns only domain data: no storage metadata, no revision', () => {
		const result = append(
			[],
			'r1',
			earningsDraft('2026-02-01', p(2026, 'Q1'), { reviewFrequency: 'QUARTERLY' })
		);
		expect(Object.keys(result).sort()).toEqual(['review', 'reviews', 'summary']);
		expect(Object.keys(result.review).sort()).toEqual([
			'createdAt',
			'effectivePlannedPeriod',
			'id',
			'reportingPeriod',
			'reviewFrequency',
			'reviewType',
			'reviewedAt',
			'thesisStatus'
		]);
		expect(result.summary).not.toHaveProperty('revision');
	});

	it('does not alias caller-supplied period objects into the stored review', () => {
		const reportingPeriod = p(2026, 'Q1');
		const override = p(2026, 'Q4');
		const result = append(
			[],
			'r1',
			earningsDraft('2026-02-01', reportingPeriod, { nextReviewPeriodOverride: override })
		);
		expect(result.review.reportingPeriod).not.toBe(reportingPeriod);
		expect(result.review.nextReviewPeriodOverride).not.toBe(override);
	});

	it('reads no clock: identical input at different "times" gives identical output', () => {
		const first = append(
			[],
			'r1',
			earningsDraft('2026-02-01', p(2026, 'Q1'), { reviewFrequency: 'QUARTERLY' })
		);
		const a = appendReview({
			symbol: SYMBOL,
			reviews: first.reviews,
			draft: eventDraft('2026-03-01'),
			id: 'r2',
			createdAt: '2026-12-01T00:00:59.000Z'
		});
		const b = appendReview({
			symbol: SYMBOL,
			reviews: first.reviews,
			draft: eventDraft('2026-03-01'),
			id: 'r2',
			createdAt: '2026-12-01T00:00:59.000Z'
		});
		expect(a).toEqual(b);
	});

	it('leaves unrelated properties on existing records alone (callers may carry storage metadata)', () => {
		const first = append(
			[],
			'r1',
			earningsDraft('2026-02-01', p(2026, 'Q1'), { reviewFrequency: 'QUARTERLY' })
		);
		const withMetadata = [{ ...first.review, revision: 7 } as ResearchReviewRecord];
		const result = append(withMetadata, 'r2', eventDraft('2026-03-01'));
		expect(result.reviews[0]).toBe(withMetadata[0]);
		expect(result.review).not.toHaveProperty('revision');
	});
});
