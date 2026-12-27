import { describe, expect, it } from 'vitest';
import {
	buildFormContext,
	frequencyChoices,
	futureDateAdvisory,
	isUnchangedCorrection,
	localDateString,
	mapServerFieldErrors,
	manualPeriodMatches,
	newReviewValues,
	overrideChoices,
	overridePatchFor,
	parseReviewForm,
	reviewValuesEqual,
	reviewValuesFromReview,
	suggestedFrequencyFor,
	type ReviewFormValues
} from './researchDraft';
import { assessedDetail, review, unassessedDetail } from './researchTestFixtures';

const NOW = new Date(2026, 11, 13, 10, 0, 0);

function values(overrides: Partial<ReviewFormValues> = {}): ReviewFormValues {
	return {
		...newReviewValues(NOW),
		reviewedAt: '2026-12-01',
		fiscalYear: '2026',
		period: 'Q3',
		thesisStatus: 'INTACT',
		...overrides
	};
}

describe('defaults', () => {
	it('uses the local calendar date, not the UTC date', () => {
		// 00:30 local on 1 January is still 31 December in UTC in western time zones; the
		// local date parts are what a person would call "today".
		expect(localDateString(new Date(2027, 0, 1, 0, 30))).toBe('2027-01-01');
		expect(localDateString(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31');
		expect(newReviewValues(NOW)).toMatchObject({
			reviewedAt: '2026-12-13',
			reviewType: 'EARNINGS',
			frequency: 'INHERIT',
			overrideChoice: 'DEFAULT',
			thesisStatus: ''
		});
	});

	it('echoes every stored value of a correction explicitly', () => {
		const echoed = reviewValuesFromReview(
			review({
				reviewFrequency: undefined,
				nextReviewPeriodOverride: { fiscalYear: 2027, period: 'H1' }
			})
		);
		expect(echoed).toMatchObject({
			frequency: 'NONE',
			overrideChoice: 'SET',
			overrideFiscalYear: '2027',
			overridePeriod: 'H1',
			fiscalYear: '2026',
			period: 'Q3',
			reassessmentTriggers: 'Guidance cut\nCEO departure'
		});
		expect(reviewValuesEqual(echoed, echoed)).toBe(true);
	});

	it('suggests a frequency from the thesis but never applies it', () => {
		expect(suggestedFrequencyFor('INTACT')).toBe('ANNUALLY');
		expect(suggestedFrequencyFor('UNDER_OBSERVATION')).toBe('SEMI_ANNUALLY');
		expect(suggestedFrequencyFor('AT_RISK')).toBe('QUARTERLY');
		expect(suggestedFrequencyFor('')).toBeUndefined();
		const chosen = values({ thesisStatus: 'AT_RISK', frequency: 'NONE' });
		const parsed = parseReviewForm(chosen, 'append');
		expect(parsed.ok && parsed.draft.reviewFrequency).toBeNull();
	});
});

describe('parseReviewForm (append)', () => {
	it('keeps omitted, null and explicit three-state intent apart', () => {
		const omitted = parseReviewForm(values(), 'append');
		expect(omitted.ok && 'reviewFrequency' in omitted.draft).toBe(false);
		expect(omitted.ok && 'nextReviewPeriodOverride' in omitted.draft).toBe(false);

		const cleared = parseReviewForm(
			values({ frequency: 'NONE', overrideChoice: 'NONE' }),
			'append'
		);
		expect(cleared.ok && cleared.draft.reviewFrequency).toBeNull();
		expect(cleared.ok && cleared.draft.nextReviewPeriodOverride).toBeNull();

		const set = parseReviewForm(
			values({
				frequency: 'QUARTERLY',
				overrideChoice: 'SET',
				overrideFiscalYear: '2027',
				overridePeriod: 'Q1'
			}),
			'append'
		);
		expect(set.ok && set.draft.reviewFrequency).toBe('QUARTERLY');
		expect(set.ok && set.draft.nextReviewPeriodOverride).toEqual({
			fiscalYear: 2027,
			period: 'Q1'
		});
	});

	it('requires a reporting period for earnings but not for event-driven reviews', () => {
		const earnings = parseReviewForm(values({ fiscalYear: '', period: '' }), 'append');
		expect(earnings.ok).toBe(false);
		expect(!earnings.ok && earnings.errors.reportingPeriod).toContain('reporting period');
		// A preselected year without a period is still an incomplete earnings period.
		const yearOnly = parseReviewForm(values({ fiscalYear: '2026', period: '' }), 'append');
		expect(!yearOnly.ok && Object.keys(yearOnly.errors)).toEqual(['period']);

		const event = parseReviewForm(
			values({ reviewType: 'EVENT_DRIVEN', fiscalYear: '', period: '' }),
			'append'
		);
		expect(event.ok && event.draft.reportingPeriod).toBeUndefined();

		// The year is preselected, so a year without a period is not a reporting period: it stays unset.
		const yearOnlyEvent = parseReviewForm(
			values({ reviewType: 'EVENT_DRIVEN', fiscalYear: '2026', period: '' }),
			'append'
		);
		expect(yearOnlyEvent.ok && yearOnlyEvent.draft.reportingPeriod).toBeUndefined();
		const periodOnlyEvent = parseReviewForm(
			values({ reviewType: 'EVENT_DRIVEN', fiscalYear: '', period: 'Q2' }),
			'append'
		);
		expect(periodOnlyEvent.ok).toBe(false);
	});

	it('never infers or rounds a fiscal year', () => {
		for (const fiscalYear of ['26', '2026.5', 'abc', '1899', '2101', '']) {
			const parsed = parseReviewForm(values({ fiscalYear }), 'append');
			expect(parsed.ok).toBe(false);
		}
		const kept = parseReviewForm(values({ fiscalYear: '2025', period: 'H2' }), 'append');
		expect(kept.ok && kept.draft.reportingPeriod).toEqual({ fiscalYear: 2025, period: 'H2' });
	});

	it('flags missing required choices and an incomplete override', () => {
		const parsed = parseReviewForm(
			values({ thesisStatus: '', reviewedAt: '', overrideChoice: 'SET' }),
			'append'
		);
		expect(parsed.ok).toBe(false);
		if (!parsed.ok) {
			expect(parsed.errors.thesisStatus).toBe('Choose a thesis status.');
			expect(parsed.errors.reviewedAt).toBe('Enter the review date.');
			// Each field-specific error belongs to its own control only.
			expect(parsed.errors.overrideFiscalYear).toBeDefined();
			expect(parsed.errors.overridePeriod).toBeDefined();
			expect(parsed.errors.reportingPeriod).toBeUndefined();
			expect(parsed.errors.fiscalYear).toBeUndefined();
		}
	});

	it('blames only the control that is wrong, never a valid sibling', () => {
		const badYear = parseReviewForm(values({ fiscalYear: '' }), 'append');
		expect(!badYear.ok && Object.keys(badYear.errors)).toEqual(['fiscalYear']);
		const badPeriod = parseReviewForm(values({ period: '' }), 'append');
		expect(!badPeriod.ok && Object.keys(badPeriod.errors)).toEqual(['period']);
		// Nothing chosen at all is a whole-period error, and an optional period may stay unset.
		const none = parseReviewForm(values({ fiscalYear: '', period: '' }), 'append');
		expect(!none.ok && Object.keys(none.errors)).toEqual(['reportingPeriod']);
		const optional = parseReviewForm(
			values({ reviewType: 'EVENT_DRIVEN', fiscalYear: '', period: '' }),
			'append'
		);
		expect(optional.ok && optional.draft.reportingPeriod).toBeUndefined();
	});

	it('rejects impossible dates with the shared date rule (no local conversion)', () => {
		expect(parseReviewForm(values({ reviewedAt: '2026-02-30' }), 'append').ok).toBe(false);
		expect(parseReviewForm(values({ reviewedAt: '2024-02-29' }), 'append').ok).toBe(true);
	});

	it('normalizes the comment and trims, without truncating', () => {
		const parsed = parseReviewForm(
			values({ comment: '  a\r\nb  ', monitoringFocus: '  Margins ' }),
			'append'
		);
		expect(parsed.ok && parsed.draft.comment).toBe('a\nb');
		expect(parsed.ok && parsed.draft.monitoringFocus).toBe('Margins');

		const tooLong = parseReviewForm(values({ comment: 'x'.repeat(1001) }), 'append');
		expect(!tooLong.ok && tooLong.errors.comment).toContain('1,000');
		const maxed = parseReviewForm(values({ comment: 'x'.repeat(1000) }), 'append');
		expect(maxed.ok).toBe(true);
	});

	it('rejects control characters in single-line fields and allows line breaks in multiline fields', () => {
		const focus = parseReviewForm(values({ monitoringFocus: 'a\tb' }), 'append');
		expect(!focus.ok && focus.errors.monitoringFocus).toContain('single line');
		for (const field of ['comment', 'reassessmentTriggers'] as const) {
			const tab = parseReviewForm(values({ [field]: 'a\tb' }), 'append');
			expect(!tab.ok && tab.errors[field]).toContain('Line breaks are allowed');
			expect(parseReviewForm(values({ [field]: 'a\nb' }), 'append').ok).toBe(true);
		}
	});

	it('normalizes the reassessment triggers and omits them when blank', () => {
		const normalized = parseReviewForm(
			values({ reassessmentTriggers: '  Dividend cut\r\nCEO departure \n' }),
			'append'
		);
		expect(normalized.ok && normalized.draft.reassessmentTriggers).toBe(
			'Dividend cut\nCEO departure'
		);
		const blank = parseReviewForm(values({ reassessmentTriggers: ' \n ' }), 'append');
		expect(blank.ok && blank.draft).not.toHaveProperty('reassessmentTriggers');
	});

	it('names the limit when the reassessment triggers are too long', () => {
		const parsed = parseReviewForm(values({ reassessmentTriggers: 'a'.repeat(1001) }), 'append');
		expect(!parsed.ok && parsed.errors.reassessmentTriggers).toBe('Use at most 1,000 characters.');
	});
});

describe('parseReviewForm (correction)', () => {
	it('requires both three-state fields to be explicit', () => {
		const inherit = parseReviewForm(values({ frequency: 'INHERIT' }), 'edit');
		expect(!inherit.ok && inherit.errors.frequency).toBeDefined();

		const implicitOverride = parseReviewForm(values({ frequency: 'NONE' }), 'edit');
		expect(!implicitOverride.ok && implicitOverride.errors.override).toBeDefined();

		const explicit = parseReviewForm(values({ frequency: 'NONE', overrideChoice: 'NONE' }), 'edit');
		expect(explicit.ok && explicit.draft.reviewFrequency).toBeNull();
		expect(explicit.ok && explicit.draft.nextReviewPeriodOverride).toBeNull();
	});

	it('clears blank reassessment triggers explicitly, so the server does not keep the stored text', () => {
		const blank = parseReviewForm(
			values({ frequency: 'NONE', overrideChoice: 'NONE', reassessmentTriggers: ' \n ' }),
			'edit'
		);
		expect(blank.ok && blank.draft.reassessmentTriggers).toBeNull();
	});
});

describe('advisories and server errors', () => {
	it('warns about a date beyond UTC tomorrow without rejecting it', () => {
		expect(futureDateAdvisory(values({ reviewedAt: '2026-12-14' }), NOW)).toBeUndefined();
		expect(futureDateAdvisory(values({ reviewedAt: '2026-12-20' }), NOW)).toContain('UTC');
		expect(futureDateAdvisory(values({ reviewedAt: '' }), NOW)).toBeUndefined();
		expect(parseReviewForm(values({ reviewedAt: '2026-12-20' }), 'append').ok).toBe(true);
	});

	it('maps the closed vocabulary of server field reasons onto form fields', () => {
		expect(
			mapServerFieldErrors([
				{ field: 'reviewedAt', reason: 'DATE_IN_FUTURE' },
				{ field: 'reportingPeriod.fiscalYear', reason: 'INVALID_FISCAL_YEAR' },
				{ field: 'nextReviewPeriodOverride.period', reason: 'INVALID_FISCAL_PERIOD' },
				{ field: 'retryKey', reason: 'INVALID_RETRY_KEY' }
			])
		).toEqual({
			reviewedAt: expect.stringContaining('server allows'),
			fiscalYear: expect.stringContaining('fiscal year'),
			overridePeriod: expect.stringContaining('fiscal period'),
			form: expect.stringContaining('Try saving again')
		});
	});
});

describe('isUnchangedCorrection', () => {
	function correction(overrides: Partial<ReviewFormValues> = {}) {
		const parsed = parseReviewForm({ ...reviewValuesFromReview(review()), ...overrides }, 'edit');
		if (!parsed.ok || parsed.mode !== 'edit') {
			throw new Error('expected a valid correction');
		}
		return parsed.draft;
	}

	it('is true for the echoed review and for the same content typed differently', () => {
		expect(isUnchangedCorrection(review(), correction())).toBe(true);
		expect(isUnchangedCorrection(review(), correction({ monitoringFocus: ' Margins ' }))).toBe(
			true
		);
		expect(
			isUnchangedCorrection(
				review(),
				correction({ reassessmentTriggers: ' Guidance cut\r\nCEO departure\n' })
			)
		).toBe(true);
	});

	it('is false when any stored field or explicit intent changes', () => {
		const changes: Partial<ReviewFormValues>[] = [
			{ reviewedAt: '2026-12-02' },
			{ reviewType: 'EVENT_DRIVEN' },
			{ period: 'Q4' },
			{ fiscalYear: '2025' },
			{ thesisStatus: 'AT_RISK' },
			{ frequency: 'NONE' },
			{ frequency: 'ANNUALLY' },
			{ overrideChoice: 'SET', overrideFiscalYear: '2027', overridePeriod: 'Q1' },
			{ monitoringFocus: '' },
			{ comment: '' },
			{ reassessmentTriggers: '' },
			{ reassessmentTriggers: 'Guidance cut' }
		];
		for (const change of changes) {
			expect(isUnchangedCorrection(review(), correction(change)), JSON.stringify(change)).toBe(
				false
			);
		}
	});

	it('treats absent stored reassessment triggers and an explicit clear as the same content', () => {
		const stored = review({ reassessmentTriggers: undefined });
		expect(isUnchangedCorrection(stored, correction({ reassessmentTriggers: '' }))).toBe(true);
	});

	it('treats an absent stored frequency and an explicit null as the same intent', () => {
		const stored = review({ reviewFrequency: undefined });
		expect(isUnchangedCorrection(stored, correction({ frequency: 'NONE' }))).toBe(true);
	});
});

// ---------------------------------------------------------------------------
// Form intent: what each control means for the payload
// ---------------------------------------------------------------------------

describe('form context', () => {
	it('suggests the current calendar year for a first review and selects nothing', () => {
		const context = buildFormContext(unassessedDetail('AAPL'), 'append', NOW);
		expect(context).toMatchObject({
			isFirstReview: true,
			reportingYearAnchor: 2026,
			overrideYearAnchor: 2026
		});
		expect(newReviewValues(NOW).fiscalYear).toBe('');
	});

	it('preselects the current calendar year for a first review', () => {
		const context = buildFormContext(unassessedDetail('AAPL'), 'append', NOW);
		expect(newReviewValues(NOW, context.reportingYearAnchor).fiscalYear).toBe('2026');
		// The blank draft (no suggestion) still selects nothing.
		expect(newReviewValues(NOW).fiscalYear).toBe('');
	});

	it('preselects the last reviewed fiscal year for a later review, whatever the calendar year', () => {
		const recent = assessedDetail('AAPL', {
			summary: { lastReviewedEarningsPeriod: { fiscalYear: 2027, period: 'Q1' } }
		});
		expect(buildFormContext(recent, 'append', NOW).reportingYearAnchor).toBe(2027);
		const stale = assessedDetail('AAPL', {
			summary: { lastReviewedEarningsPeriod: { fiscalYear: 2019, period: 'Q1' } }
		});
		expect(buildFormContext(stale, 'append', NOW).reportingYearAnchor).toBe(2019);
	});

	it('falls back to the current review’s period, then to the calendar year', () => {
		const eventOnly = assessedDetail('AAPL', {
			review: { reviewType: 'EVENT_DRIVEN', reportingPeriod: { fiscalYear: 2024, period: 'H2' } },
			summary: { lastReviewedEarningsPeriod: undefined }
		});
		expect(buildFormContext(eventOnly, 'append', NOW).reportingYearAnchor).toBe(2024);
		const nothing = assessedDetail('AAPL', {
			review: { reviewType: 'EVENT_DRIVEN', reportingPeriod: undefined },
			summary: { lastReviewedEarningsPeriod: undefined }
		});
		expect(buildFormContext(nothing, 'append', NOW).reportingYearAnchor).toBe(2026);
	});

	it('centres a correction on the stored period so the stored value stays in the window', () => {
		const detail = assessedDetail('AAPL', {
			review: { reportingPeriod: { fiscalYear: 2019, period: 'Q2' } }
		});
		expect(buildFormContext(detail, 'edit', NOW).reportingYearAnchor).toBe(2019);
	});

	it('carries the stored frequency and manual period the choices are worded around', () => {
		const detail = assessedDetail('AAPL', {
			review: { nextReviewPeriodOverride: { fiscalYear: 2028, period: 'H1' } }
		});
		const context = buildFormContext(detail, 'append', NOW);
		expect(context.existingFrequency).toBe('QUARTERLY');
		expect(context.existingOverride).toEqual({ fiscalYear: 2028, period: 'H1' });
		expect(context.overrideYearAnchor).toBe(2028);
	});
});

describe('frequency choices', () => {
	const first = buildFormContext(unassessedDetail('AAPL'), 'append', NOW);
	const later = buildFormContext(assessedDetail('AAPL'), 'append', NOW);
	const edit = buildFormContext(assessedDetail('AAPL'), 'edit', NOW);

	it('offers "Not set" (omit) for a first review and "Keep existing" afterwards', () => {
		expect(frequencyChoices(first)[0]).toEqual({ value: 'INHERIT', label: 'Not set' });
		expect(frequencyChoices(later)[0]).toEqual({
			value: 'INHERIT',
			label: 'Keep existing (Quarterly)'
		});
	});

	it('keeps omission and an explicit "No scheduled review" as separate choices', () => {
		const labels = frequencyChoices(later).map((choice) => choice.value);
		expect(labels).toEqual(['INHERIT', 'ANNUALLY', 'SEMI_ANNUALLY', 'QUARTERLY', 'NONE']);
	});

	it('never offers omission on a correction, which always states the value', () => {
		expect(frequencyChoices(edit).map((choice) => choice.value)).toEqual([
			'ANNUALLY',
			'SEMI_ANNUALLY',
			'QUARTERLY',
			'NONE'
		]);
	});

	it.each([
		['INHERIT', undefined],
		['NONE', null],
		['SEMI_ANNUALLY', 'SEMI_ANNUALLY']
	] as const)('maps the %s choice to the payload value %s', (frequency, expected) => {
		const parsed = parseReviewForm(values({ frequency }), 'append');
		expect(parsed.ok).toBe(true);
		if (parsed.ok && parsed.mode === 'append') {
			expect('reviewFrequency' in parsed.draft).toBe(expected !== undefined);
			expect(parsed.draft.reviewFrequency).toBe(expected);
		}
	});
});

describe('next review period choices and payload', () => {
	const MANUAL = { fiscalYear: 2028, period: 'H1' } as const;
	const withManual = (mode: 'append' | 'edit') =>
		buildFormContext(
			assessedDetail('AAPL', { review: { nextReviewPeriodOverride: MANUAL } }),
			mode,
			NOW
		);
	const withoutManual = (mode: 'append' | 'edit') =>
		buildFormContext(assessedDetail('AAPL'), mode, NOW);

	it('words the choices for an append without a manual period', () => {
		expect(overrideChoices(withoutManual('append'), values())).toEqual([
			{ value: 'DEFAULT', label: 'Use automatic schedule' },
			{ value: 'SET', label: 'Set period manually' }
		]);
	});

	it('offers keeping and resetting only when a manual period exists', () => {
		const choices = overrideChoices(withManual('append'), values());
		expect(choices).toEqual([
			{ value: 'DEFAULT', label: 'Apply standard handling' },
			{ value: 'SET', label: 'Keep existing manual period' },
			{ value: 'NONE', label: 'Reset to automatic schedule' }
		]);
		const changed = values({
			overrideChoice: 'SET',
			overrideFiscalYear: '2030',
			overridePeriod: 'Q1'
		});
		expect(overrideChoices(withManual('append'), changed)[1].label).toBe('Change manual period');
		const kept = values({
			overrideChoice: 'SET',
			overrideFiscalYear: '2028',
			overridePeriod: 'H1'
		});
		expect(overrideChoices(withManual('append'), kept)[1].label).toBe(
			'Keep existing manual period'
		);
	});

	it('words a correction around the stored state', () => {
		expect(overrideChoices(withoutManual('edit'), values({ overrideChoice: 'NONE' }))).toEqual([
			{ value: 'NONE', label: 'Use automatic schedule' },
			{ value: 'SET', label: 'Set period manually' }
		]);
		expect(
			overrideChoices(withManual('edit'), values({ overrideChoice: 'SET' })).map((c) => c.value)
		).toEqual(['SET', 'NONE']);
	});

	it('keeps an explicit clear representable even where nothing is stored', () => {
		const choices = overrideChoices(withoutManual('append'), values({ overrideChoice: 'NONE' }));
		expect(choices.map((choice) => choice.value)).toEqual(['DEFAULT', 'SET', 'NONE']);
	});

	it('offers the existing manual period when it is chosen, so keeping it is one step', () => {
		const patch = overridePatchFor('SET', values(), withManual('append'));
		expect(patch).toEqual({
			overrideChoice: 'SET',
			overrideFiscalYear: '2028',
			overridePeriod: 'H1'
		});
		const merged = values({ ...patch });
		expect(manualPeriodMatches(merged, MANUAL)).toBe(true);
		const parsed = parseReviewForm(merged, 'append');
		// An explicit period (not an omission): it holds even when the lifecycle would reset it.
		expect(parsed.ok && parsed.mode === 'append' && parsed.draft.nextReviewPeriodOverride).toEqual(
			MANUAL
		);
	});

	it('starts empty when nothing is stored and no automatic period is available', () => {
		expect(overridePatchFor('SET', values(), withoutManual('append'))).toEqual({
			overrideChoice: 'SET'
		});
	});

	it('preselects only the automatically calculated fiscal year, never the period', () => {
		const automatic = { fiscalYear: 2027, period: 'Q1' } as const;
		expect(overridePatchFor('SET', values(), withoutManual('append'), automatic)).toEqual({
			overrideChoice: 'SET',
			overrideFiscalYear: '2027'
		});
		expect(overridePatchFor('SET', values(), withoutManual('edit'), automatic)).toEqual({
			overrideChoice: 'SET',
			overrideFiscalYear: '2027'
		});
	});

	it('never overwrites a year the user already chose or a stored manual period', () => {
		const automatic = { fiscalYear: 2027, period: 'Q1' } as const;
		const typed = values({ overrideFiscalYear: '2031' });
		expect(
			overridePatchFor('SET', typed, withoutManual('append'), automatic).overrideFiscalYear
		).toBeUndefined();
		expect(overridePatchFor('SET', values(), withManual('append'), automatic)).toMatchObject({
			overrideFiscalYear: '2028',
			overridePeriod: 'H1'
		});
		const chosen = values({ overrideChoice: 'SET', overrideFiscalYear: '2031' });
		expect(overridePatchFor('SET', chosen, withoutManual('append'), automatic)).toEqual({});
	});

	it('leaves a chosen period alone', () => {
		const chosen = values({
			overrideChoice: 'SET',
			overrideFiscalYear: '2030',
			overridePeriod: 'Q1'
		});
		expect(overridePatchFor('SET', chosen, withManual('append'))).toEqual({});
	});

	it('restores the manual fields when leaving "set", so nothing stray remains', () => {
		const chosen = values({
			overrideChoice: 'SET',
			overrideFiscalYear: '2030',
			overridePeriod: 'Q1'
		});
		expect(overridePatchFor('DEFAULT', chosen, withoutManual('append'))).toEqual({
			overrideChoice: 'DEFAULT',
			overrideFiscalYear: '',
			overridePeriod: ''
		});
		// A correction restores the stored period, so toggling back and forth is clean.
		expect(overridePatchFor('NONE', chosen, withManual('edit'))).toEqual({
			overrideChoice: 'NONE',
			overrideFiscalYear: '2028',
			overridePeriod: 'H1'
		});
	});

	it.each([
		['DEFAULT', undefined],
		['NONE', null]
	] as const)(
		'maps %s on an append to %s and keeps omission distinct from null',
		(choice, expected) => {
			const parsed = parseReviewForm(values({ overrideChoice: choice }), 'append');
			expect(parsed.ok).toBe(true);
			if (parsed.ok && parsed.mode === 'append') {
				expect('nextReviewPeriodOverride' in parsed.draft).toBe(expected !== undefined);
				expect(parsed.draft.nextReviewPeriodOverride).toBe(expected);
			}
		}
	);

	it('always states the override explicitly on a correction', () => {
		const kept = parseReviewForm(
			{ ...reviewValuesFromReview(review({ nextReviewPeriodOverride: MANUAL })) },
			'edit'
		);
		expect(kept.ok && kept.mode === 'edit' && kept.draft.nextReviewPeriodOverride).toEqual(MANUAL);
		const reset = parseReviewForm(
			{
				...reviewValuesFromReview(review({ nextReviewPeriodOverride: MANUAL })),
				overrideChoice: 'NONE'
			},
			'edit'
		);
		expect(reset.ok && reset.mode === 'edit' && reset.draft.nextReviewPeriodOverride).toBeNull();
	});
});
