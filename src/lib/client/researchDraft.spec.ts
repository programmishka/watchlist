import { describe, expect, it } from 'vitest';
import {
	futureDateAdvisory,
	isUnchangedCorrection,
	localDateString,
	mapServerFieldErrors,
	newReviewValues,
	parseReviewForm,
	reviewValuesEqual,
	reviewValuesFromReview,
	suggestedFrequencyFor,
	type ReviewFormValues
} from './researchDraft';
import { review } from './researchTestFixtures';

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
			sourceUrl: 'https://example.com/q3'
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

		const event = parseReviewForm(
			values({ reviewType: 'EVENT_DRIVEN', fiscalYear: '', period: '' }),
			'append'
		);
		expect(event.ok && event.draft.reportingPeriod).toBeUndefined();

		const half = parseReviewForm(
			values({ reviewType: 'EVENT_DRIVEN', fiscalYear: '2026', period: '' }),
			'append'
		);
		expect(half.ok).toBe(false);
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
			expect(parsed.errors.override).toBeDefined();
		}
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

	it('rejects control characters in single-line fields and allows line breaks in the comment', () => {
		const focus = parseReviewForm(values({ monitoringFocus: 'a\tb' }), 'append');
		expect(!focus.ok && focus.errors.monitoringFocus).toContain('single line');
		const tabComment = parseReviewForm(values({ comment: 'a\tb' }), 'append');
		expect(!tabComment.ok && tabComment.errors.comment).toContain('Line breaks are allowed');
		expect(parseReviewForm(values({ comment: 'a\nb' }), 'append').ok).toBe(true);
	});

	it('normalizes the source URL and explains rejected content', () => {
		const normalized = parseReviewForm(
			values({ sourceUrl: ' HTTPS://Example.COM/a b ' }),
			'append'
		);
		expect(normalized.ok && normalized.draft.sourceUrl).toBe('https://example.com/a%20b');

		const cases: [string, string][] = [
			['ftp://example.com/', 'http and https'],
			['https://user:pw@example.com/', 'user name'],
			['https://example.com/?q=a\\b', 'backslash'],
			['not a url', 'web address']
		];
		for (const [sourceUrl, expected] of cases) {
			const parsed = parseReviewForm(values({ sourceUrl }), 'append');
			expect(!parsed.ok && parsed.errors.sourceUrl).toContain(expected);
		}
	});

	it('reports the normalized length when a link is too long', () => {
		const sourceUrl = `https://example.com/${'a'.repeat(2100)}`;
		const parsed = parseReviewForm(values({ sourceUrl }), 'append');
		expect(!parsed.ok && parsed.errors.sourceUrl).toMatch(/normalized link is 2,12\d characters/);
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
			reportingPeriod: expect.stringContaining('fiscal year'),
			override: expect.stringContaining('fiscal period'),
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
			isUnchangedCorrection(review(), correction({ sourceUrl: 'HTTPS://EXAMPLE.com/q3' }))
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
			{ sourceUrl: '' }
		];
		for (const change of changes) {
			expect(isUnchangedCorrection(review(), correction(change)), JSON.stringify(change)).toBe(
				false
			);
		}
	});

	it('treats an absent stored frequency and an explicit null as the same intent', () => {
		const stored = review({ reviewFrequency: undefined });
		expect(isUnchangedCorrection(stored, correction({ frequency: 'NONE' }))).toBe(true);
	});
});
