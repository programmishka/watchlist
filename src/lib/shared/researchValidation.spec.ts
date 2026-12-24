import { afterEach, describe, expect, it } from 'vitest';
import {
	MAX_MONITORING_FOCUS_LENGTH,
	MAX_REVIEW_COMMENT_LENGTH,
	MAX_SOURCE_URL_INPUT_LENGTH,
	MAX_SOURCE_URL_LENGTH
} from './research';
import {
	isValidReviewDate,
	validateAppendReviewDraft,
	validateCreatedAt,
	validateEditCurrentReviewDraft,
	validateFiscalPeriod,
	validateMonitoringFocus,
	validateResearchSymbol,
	validateReviewComment,
	validateReviewDate,
	validateReviewId,
	validateSourceUrl
} from './researchValidation';

function errorsOf(result: { ok: boolean; errors?: readonly unknown[] }) {
	return result.ok ? [] : (result.errors ?? []);
}

describe('review date (date-only, no timezone)', () => {
	it.each([
		'2026-12-02',
		'2028-02-29', // leap year
		'2000-02-29', // divisible by 400
		'1900-01-01', // lower bound
		'2100-12-31', // upper bound
		'2026-04-30',
		'2026-01-31'
	])('accepts %s', (value) => {
		expect(isValidReviewDate(value)).toBe(true);
	});

	it.each([
		['2027-02-29', 'not a leap year'],
		['1900-02-29', '1900 is not a leap year'],
		['2100-02-29', '2100 is not a leap year'],
		['2027-04-31', 'April has 30 days'],
		['2027-13-01', 'month 13'],
		['2027-00-10', 'month 0'],
		['2027-01-00', 'day 0'],
		['2027-01-32', 'day 32'],
		['1899-12-31', 'below lower bound'],
		['2101-01-01', 'above upper bound'],
		['2026-1-5', 'unpadded'],
		['26-01-05', 'two-digit year'],
		['2026-01-05T00:00:00Z', 'datetime'],
		[' 2026-01-05', 'leading space'],
		['2026-01-05 ', 'trailing space'],
		['2026-01-05\n', 'trailing newline'],
		['2026/01/05', 'slashes'],
		['２０２６-01-05', 'full-width digits'],
		['', 'empty']
	])('rejects %j (%s)', (value) => {
		expect(isValidReviewDate(value)).toBe(false);
	});

	it.each([null, undefined, 20260105, new Date(0), {}, []])('rejects non-string %j', (value) => {
		expect(isValidReviewDate(value)).toBe(false);
	});

	it('reports REQUIRED, INVALID_TYPE and INVALID_DATE distinctly', () => {
		expect(validateReviewDate(undefined)).toEqual({
			ok: false,
			errors: [{ field: 'reviewedAt', code: 'REQUIRED' }]
		});
		expect(validateReviewDate(5)).toEqual({
			ok: false,
			errors: [{ field: 'reviewedAt', code: 'INVALID_TYPE' }]
		});
		expect(validateReviewDate('2027-02-29')).toEqual({
			ok: false,
			errors: [{ field: 'reviewedAt', code: 'INVALID_DATE' }]
		});
	});

	describe('timezone independence', () => {
		const originalTimezone = process.env.TZ;
		afterEach(() => {
			if (originalTimezone === undefined) {
				delete process.env.TZ;
			} else {
				process.env.TZ = originalTimezone;
			}
		});

		it.each(['Pacific/Kiritimati', 'Pacific/Niue', 'America/Los_Angeles', 'UTC'])(
			'round-trips the identical string under TZ=%s',
			(timezone) => {
				process.env.TZ = timezone;
				for (const value of ['2026-03-01', '2026-12-31', '2028-02-29', '1900-01-01']) {
					const result = validateReviewDate(value);
					expect(result).toEqual({ ok: true, value });
				}
			}
		);
	});
});

describe('fiscal period validation', () => {
	it('accepts a valid period and returns a fresh object', () => {
		const input = { fiscalYear: 2026, period: 'Q3', extra: 'ignored' };
		const result = validateFiscalPeriod(input, 'reportingPeriod');
		expect(result).toEqual({ ok: true, value: { fiscalYear: 2026, period: 'Q3' } });
		expect(result.ok && result.value).not.toBe(input);
	});

	it.each([1900, 2100])('accepts boundary fiscal year %i', (fiscalYear) => {
		expect(validateFiscalPeriod({ fiscalYear, period: 'FY' }, 'p').ok).toBe(true);
	});

	it.each([1899, 2101, 2026.5, Number.NaN, Infinity, '2026', null, undefined])(
		'rejects fiscal year %j',
		(fiscalYear) => {
			expect(errorsOf(validateFiscalPeriod({ fiscalYear, period: 'FY' }, 'p'))).toEqual([
				{ field: 'p.fiscalYear', code: 'INVALID_FISCAL_YEAR' }
			]);
		}
	);

	it.each(['Q5', 'q1', 'H3', 'Q1 ', '', 'toString', 1, null, undefined])(
		'rejects period label %j',
		(period) => {
			expect(errorsOf(validateFiscalPeriod({ fiscalYear: 2026, period }, 'p'))).toEqual([
				{ field: 'p.period', code: 'INVALID_FISCAL_PERIOD' }
			]);
		}
	);

	it('reports both year and label errors together', () => {
		expect(errorsOf(validateFiscalPeriod({ fiscalYear: 1, period: 'X' }, 'p'))).toHaveLength(2);
	});

	it.each([
		[undefined, 'REQUIRED'],
		[null, 'REQUIRED'],
		['Q1 FY2026', 'INVALID_TYPE'],
		[[], 'INVALID_TYPE']
	])('rejects non-object %j with %s', (value, code) => {
		expect(errorsOf(validateFiscalPeriod(value, 'p'))).toEqual([{ field: 'p', code }]);
	});
});

describe('Monitoring Focus', () => {
	it('is absent for undefined, null, empty and whitespace-only input', () => {
		for (const value of [undefined, null, '', '   ', '  ']) {
			expect(validateMonitoringFocus(value)).toEqual({ ok: true, value: undefined });
		}
	});

	it('trims surrounding whitespace', () => {
		expect(validateMonitoringFocus('  margin trend  ')).toEqual({
			ok: true,
			value: 'margin trend'
		});
	});

	it('accepts exactly 250 UTF-16 code units and rejects 251', () => {
		expect(validateMonitoringFocus('a'.repeat(MAX_MONITORING_FOCUS_LENGTH)).ok).toBe(true);
		expect(errorsOf(validateMonitoringFocus('a'.repeat(MAX_MONITORING_FOCUS_LENGTH + 1)))).toEqual([
			{ field: 'monitoringFocus', code: 'TOO_LONG' }
		]);
	});

	it('measures the limit after trimming', () => {
		expect(validateMonitoringFocus(` ${'a'.repeat(250)} `).ok).toBe(true);
	});

	it('counts an astral character (valid surrogate pair) as two code units', () => {
		expect(validateMonitoringFocus('😀'.repeat(125)).ok).toBe(true); // 250 units
		expect(errorsOf(validateMonitoringFocus('😀'.repeat(126)))).toEqual([
			{ field: 'monitoringFocus', code: 'TOO_LONG' }
		]);
		expect(validateMonitoringFocus('😀')).toEqual({ ok: true, value: '😀' });
	});

	it.each([
		['lone high surrogate', 'a\ud800b'],
		['lone low surrogate', 'a\udc00b'],
		['trailing high surrogate', 'abc\ud83d'],
		['reversed pair', '\ude00\ud83d']
	])('rejects a %s as malformed Unicode', (_name, value) => {
		expect(errorsOf(validateMonitoringFocus(value))).toEqual([
			{ field: 'monitoringFocus', code: 'MALFORMED_UNICODE' }
		]);
	});

	it.each([
		['NUL', 'a\u0000b'],
		['SOH', 'a\u0001b'],
		['TAB', 'a\tb'],
		['LF', 'a\nb'],
		['CR', 'a\rb'],
		['US', 'a\u001fb'],
		['DEL', 'a\u007fb'],
		['C1 start', 'a\u0080b'],
		['NEL', 'a\u0085b'],
		['C1 end', 'a\u009fb']
	])('rejects %s', (_name, value) => {
		expect(errorsOf(validateMonitoringFocus(value))).toEqual([
			{ field: 'monitoringFocus', code: 'CONTROL_CHARACTER' }
		]);
	});

	it('validates before trimming so edge controls cannot be hidden by trim', () => {
		for (const value of ['abc\n', '\tabc', 'abc\r\n', '\u000babc', 'abc\u000c']) {
			expect(errorsOf(validateMonitoringFocus(value))).toEqual([
				{ field: 'monitoringFocus', code: 'CONTROL_CHARACTER' }
			]);
		}
	});

	it('does not treat characters just outside the control ranges as controls', () => {
		expect(validateMonitoringFocus('a b¡c').ok).toBe(true);
		expect(validateMonitoringFocus('a b').ok).toBe(true);
	});

	it('rejects non-string input', () => {
		for (const value of [5, true, {}, []]) {
			expect(errorsOf(validateMonitoringFocus(value))).toEqual([
				{ field: 'monitoringFocus', code: 'INVALID_TYPE' }
			]);
		}
	});
});

describe('Comment', () => {
	it('keeps interior LF and trims surrounding line breaks', () => {
		expect(validateReviewComment('\n\nline 1\nline 2\n\n')).toEqual({
			ok: true,
			value: 'line 1\nline 2'
		});
	});

	it('normalizes CRLF and lone CR to LF', () => {
		expect(validateReviewComment('a\r\nb\rc\nd')).toEqual({ ok: true, value: 'a\nb\nc\nd' });
	});

	it('measures the limit after line-ending normalization', () => {
		// 600 CRLF pairs are 1,200 raw units but only 600 after normalization.
		expect(validateReviewComment('x\r\n'.repeat(300).trimEnd()).ok).toBe(true);
		expect(validateReviewComment('a'.repeat(MAX_REVIEW_COMMENT_LENGTH)).ok).toBe(true);
		expect(errorsOf(validateReviewComment('a'.repeat(MAX_REVIEW_COMMENT_LENGTH + 1)))).toEqual([
			{ field: 'comment', code: 'TOO_LONG' }
		]);
	});

	it('counts each LF as one code unit at the boundary', () => {
		expect(validateReviewComment(`a${'\n'.repeat(998)}a`).ok).toBe(true); // 1000
		expect(errorsOf(validateReviewComment(`a${'\n'.repeat(999)}a`))).toEqual([
			{ field: 'comment', code: 'TOO_LONG' }
		]);
	});

	it.each([
		['NUL', 'a\u0000b'],
		['TAB', 'a\tb'],
		['VT', 'a\u000bb'],
		['FF', 'a\u000cb'],
		['ESC', 'a\u001bb'],
		['DEL', 'a\u007fb'],
		['NEL (C1)', 'a\u0085b'],
		['C1', 'a\u009fb']
	])('rejects %s even though LF is allowed', (_name, value) => {
		expect(errorsOf(validateReviewComment(value))).toEqual([
			{ field: 'comment', code: 'CONTROL_CHARACTER' }
		]);
	});

	it('rejects lone surrogates and accepts valid pairs', () => {
		expect(errorsOf(validateReviewComment('a\ud800'))).toEqual([
			{ field: 'comment', code: 'MALFORMED_UNICODE' }
		]);
		expect(validateReviewComment('ok 😀 ok')).toEqual({ ok: true, value: 'ok 😀 ok' });
	});

	it('is absent for empty or whitespace-only input and does not interpret HTML', () => {
		expect(validateReviewComment('  \n \r\n ')).toEqual({ ok: true, value: undefined });
		expect(validateReviewComment('<b>bold</b> & <script>')).toEqual({
			ok: true,
			value: '<b>bold</b> & <script>'
		});
	});
});

describe('Source URL', () => {
	it('is absent for undefined, null, empty and whitespace-only input', () => {
		for (const value of [undefined, null, '', '   ']) {
			expect(validateSourceUrl(value)).toEqual({ ok: true, value: undefined });
		}
	});

	it('returns the normalized href, never the raw input', () => {
		expect(validateSourceUrl('  HTTPS://Example.COM:443/a/../b?q=1#frag ')).toEqual({
			ok: true,
			value: 'https://example.com/b?q=1#frag'
		});
		expect(validateSourceUrl('http://example.com')).toEqual({
			ok: true,
			value: 'http://example.com/'
		});
	});

	it('converts an internationalized host to punycode and percent-encodes non-ASCII', () => {
		expect(validateSourceUrl('https://exämple.com/ä')).toEqual({
			ok: true,
			value: 'https://xn--exmple-cua.com/%C3%A4'
		});
	});

	it.each([
		['ftp', 'ftp://example.com/file'],
		['javascript', 'javascript:alert(1)'],
		['data', 'data:text/html,<b>x</b>'],
		['file', 'file:///etc/passwd'],
		['mailto', 'mailto:a@example.com']
	])('rejects the %s scheme', (_name, value) => {
		expect(errorsOf(validateSourceUrl(value))).toEqual([
			{ field: 'sourceUrl', code: 'URL_SCHEME_NOT_ALLOWED' }
		]);
	});

	it.each([
		['user and password', 'https://user:pass@example.com/a'],
		['user only', 'https://user@example.com/a'],
		['password only', 'https://:pass@example.com/a']
	])('rejects credentials (%s)', (_name, value) => {
		expect(errorsOf(validateSourceUrl(value))).toEqual([
			{ field: 'sourceUrl', code: 'URL_CREDENTIALS_NOT_ALLOWED' }
		]);
	});

	it.each([
		'not a url',
		'/relative/path',
		'example.com',
		'//example.com',
		'https://',
		'http://exa mple.com'
	])('rejects %j as not an absolute URL', (value) => {
		expect(errorsOf(validateSourceUrl(value))).toEqual([
			{ field: 'sourceUrl', code: 'INVALID_URL' }
		]);
	});

	it('rejects control characters before parsing (the URL parser would otherwise strip them)', () => {
		for (const value of [
			'https://exa\tmple.com/',
			'https://example.com/\n',
			'https://example.com/a\u0000b',
			'https://example.com/\u007f'
		]) {
			expect(errorsOf(validateSourceUrl(value))).toEqual([
				{ field: 'sourceUrl', code: 'CONTROL_CHARACTER' }
			]);
		}
	});

	it('rejects malformed Unicode before parsing', () => {
		expect(errorsOf(validateSourceUrl('https://example.com/\ud800'))).toEqual([
			{ field: 'sourceUrl', code: 'MALFORMED_UNICODE' }
		]);
	});

	describe('length is measured on the normalized URL', () => {
		const prefix = 'https://example.com/';

		it('accepts a normalized URL of exactly 2,048 characters and rejects 2,049', () => {
			const exact = prefix + 'a'.repeat(MAX_SOURCE_URL_LENGTH - prefix.length);
			const result = validateSourceUrl(exact);
			expect(result).toEqual({ ok: true, value: exact });
			expect(exact).toHaveLength(2048);
			expect(errorsOf(validateSourceUrl(exact + 'a'))).toEqual([
				{ field: 'sourceUrl', code: 'TOO_LONG' }
			]);
		});

		it('rejects a CJK URL whose raw length fits but whose normalized form does not', () => {
			const raw = prefix + '一'.repeat(MAX_SOURCE_URL_LENGTH - prefix.length);
			expect(raw).toHaveLength(2048);
			expect(errorsOf(validateSourceUrl(raw))).toEqual([{ field: 'sourceUrl', code: 'TOO_LONG' }]);
		});

		it('accepts a raw URL longer than 2,048 that normalizes to a shorter one', () => {
			const raw = prefix + 'a/../'.repeat(600) + 'b'; // dot segments collapse
			expect(raw.length).toBeGreaterThan(MAX_SOURCE_URL_LENGTH);
			expect(validateSourceUrl(raw)).toEqual({ ok: true, value: 'https://example.com/b' });
		});

		it('bounds the raw input handed to the URL parser', () => {
			const raw = prefix + 'a'.repeat(MAX_SOURCE_URL_INPUT_LENGTH);
			expect(errorsOf(validateSourceUrl(raw))).toEqual([{ field: 'sourceUrl', code: 'TOO_LONG' }]);
		});
	});

	describe('canonical JSON byte cost of the normalized URL', () => {
		const bytes = (value: string) => new TextEncoder().encode(JSON.stringify(value)).length;

		it('rejects a literal backslash that survives normalization in a query or fragment', () => {
			for (const value of [
				'https://example.com/#\\',
				'https://example.com/?q=\\x',
				'https://example.com/#a\\b'
			]) {
				expect(new URL(value).href).toContain('\\'); // the parser really keeps it
				expect(errorsOf(validateSourceUrl(value))).toEqual([
					{ field: 'sourceUrl', code: 'URL_UNSAFE_CHARACTER' }
				]);
			}
		});

		it('accepts the percent-encoded form and a path backslash (normalized to a slash)', () => {
			expect(validateSourceUrl('https://example.com/#%5C')).toEqual({
				ok: true,
				value: 'https://example.com/#%5C'
			});
			expect(validateSourceUrl('https://example.com/a\\b')).toEqual({
				ok: true,
				value: 'https://example.com/a/b'
			});
		});

		it('every accepted URL costs exactly one JSON byte per character (plus quotes)', () => {
			const inputs = [
				'https://example.com/',
				'HTTP://EXAMPLE.COM:80/%7Efoo',
				'https://exämple.com/日本語?q="x"&r=\'y\'#"frag"',
				'https://example.com/a b?c d#e f',
				'https://example.com/`<>{}|^[]',
				'https://example.com/?x=%7F',
				'https://[::1]:8080/path',
				'https://example.com/😀?😀#😀',
				'https://example.com/  ? # ',
				'https://example.com/%00%1f%22%5c'
			];
			for (const input of inputs) {
				const result = validateSourceUrl(input);
				expect(result.ok, input).toBe(true);
				const href = result.ok ? (result.value as string) : '';
				expect(bytes(href), input).toBe(href.length + 2);
			}
		});
	});
});

describe('validateResearchSymbol', () => {
	it.each([
		['aapl', 'AAPL'],
		[' sap.de ', 'SAP.DE'],
		['BRK-B', 'BRK-B']
	])('normalizes %j to %j using the existing symbol rule', (input, expected) => {
		expect(validateResearchSymbol(input)).toEqual({ ok: true, value: expected });
	});

	it.each(['', 'AAPL!', 'SAP..DE', 'A'.repeat(21), 'A B'])('rejects %j', (input) => {
		expect(errorsOf(validateResearchSymbol(input))).toEqual([
			{ field: 'symbol', code: 'INVALID_SYMBOL' }
		]);
	});

	it('rejects non-strings', () => {
		expect(errorsOf(validateResearchSymbol(undefined))).toEqual([
			{ field: 'symbol', code: 'REQUIRED' }
		]);
		expect(errorsOf(validateResearchSymbol(5))).toEqual([
			{ field: 'symbol', code: 'INVALID_TYPE' }
		]);
	});
});

describe('validateReviewId and validateCreatedAt', () => {
	it.each(['a', 'review-1', '123e4567-e89b-12d3-a456-426614174000', 'A_b-9', 'x'.repeat(64)])(
		'accepts review id %j',
		(id) => {
			expect(validateReviewId(id)).toEqual({ ok: true, value: id });
		}
	);

	it.each(['', 'x'.repeat(65), 'a b', 'a/b', 'a.b', 'é', 'a\n'])('rejects review id %j', (id) => {
		expect(errorsOf(validateReviewId(id))).toEqual([{ field: 'id', code: 'INVALID_REVIEW_ID' }]);
	});

	it.each(['2026-12-02T10:00:00.000Z', '1900-01-01T00:00:00.000Z', '2028-02-29T23:59:59.999Z'])(
		'accepts createdAt %s',
		(value) => {
			expect(validateCreatedAt(value)).toEqual({ ok: true, value });
		}
	);

	it.each([
		'2026-12-02',
		'2026-12-02T10:00:00Z',
		'2026-12-02T10:00:00.000+01:00',
		'2026-12-02t10:00:00.000z',
		'2027-02-29T10:00:00.000Z',
		'2026-12-02T24:00:00.000Z',
		'2026-12-02T10:60:00.000Z',
		''
	])('rejects createdAt %j', (value) => {
		expect(errorsOf(validateCreatedAt(value))).toEqual([
			{ field: 'createdAt', code: 'INVALID_CREATED_AT' }
		]);
	});
});

describe('draft validation', () => {
	const validEarnings = {
		reviewedAt: '2026-12-02',
		reviewType: 'EARNINGS',
		reportingPeriod: { fiscalYear: 2026, period: 'Q3' },
		thesisStatus: 'INTACT'
	};

	it('normalizes a complete append draft and keeps the three states', () => {
		const result = validateAppendReviewDraft({
			...validEarnings,
			reviewFrequency: 'QUARTERLY',
			nextReviewPeriodOverride: { fiscalYear: 2027, period: 'H1' },
			monitoringFocus: '  margins  ',
			comment: 'a\r\nb',
			sourceUrl: 'HTTPS://Example.com',
			ignoredField: 'dropped',
			id: 'client-supplied-id'
		});
		expect(result).toEqual({
			ok: true,
			value: {
				reviewedAt: '2026-12-02',
				reviewType: 'EARNINGS',
				reportingPeriod: { fiscalYear: 2026, period: 'Q3' },
				thesisStatus: 'INTACT',
				reviewFrequency: 'QUARTERLY',
				nextReviewPeriodOverride: { fiscalYear: 2027, period: 'H1' },
				monitoringFocus: 'margins',
				comment: 'a\nb',
				sourceUrl: 'https://example.com/'
			}
		});
	});

	it('distinguishes omitted from explicit null for frequency and override on append', () => {
		const omitted = validateAppendReviewDraft(validEarnings);
		const explicitNull = validateAppendReviewDraft({
			...validEarnings,
			reviewFrequency: null,
			nextReviewPeriodOverride: null
		});
		expect(omitted.ok && omitted.value).not.toHaveProperty('reviewFrequency');
		expect(omitted.ok && omitted.value).not.toHaveProperty('nextReviewPeriodOverride');
		expect(explicitNull.ok && explicitNull.value.reviewFrequency).toBeNull();
		expect(explicitNull.ok && explicitNull.value.nextReviewPeriodOverride).toBeNull();
	});

	it('requires a reporting period for EARNINGS but not for EVENT_DRIVEN', () => {
		expect(
			errorsOf(validateAppendReviewDraft({ ...validEarnings, reportingPeriod: undefined }))
		).toEqual([{ field: 'reportingPeriod', code: 'REPORTING_PERIOD_REQUIRED' }]);
		expect(
			errorsOf(validateAppendReviewDraft({ ...validEarnings, reportingPeriod: null }))
		).toEqual([{ field: 'reportingPeriod', code: 'REPORTING_PERIOD_REQUIRED' }]);

		const eventDriven = validateAppendReviewDraft({
			...validEarnings,
			reviewType: 'EVENT_DRIVEN',
			reportingPeriod: undefined
		});
		expect(eventDriven.ok).toBe(true);

		const contextual = validateAppendReviewDraft({ ...validEarnings, reviewType: 'EVENT_DRIVEN' });
		expect(contextual.ok && contextual.value.reportingPeriod).toEqual({
			fiscalYear: 2026,
			period: 'Q3'
		});
	});

	it('validates a contextual reporting period on EVENT_DRIVEN too', () => {
		expect(
			errorsOf(
				validateAppendReviewDraft({
					...validEarnings,
					reviewType: 'EVENT_DRIVEN',
					reportingPeriod: { fiscalYear: 2101, period: 'Q3' }
				})
			)
		).toEqual([{ field: 'reportingPeriod.fiscalYear', code: 'INVALID_FISCAL_YEAR' }]);
	});

	it('collects every field error at once', () => {
		const result = validateAppendReviewDraft({
			reviewedAt: '2026-02-30',
			reviewType: 'OTHER',
			thesisStatus: 'GREAT',
			reviewFrequency: 'WEEKLY',
			nextReviewPeriodOverride: { fiscalYear: 1800, period: 'Q1' },
			monitoringFocus: 'a'.repeat(251),
			comment: 'x\u0000',
			sourceUrl: 'ftp://example.com'
		});
		expect(errorsOf(result).map((error) => (error as { field: string }).field)).toEqual([
			'reviewedAt',
			'reviewType',
			'thesisStatus',
			'monitoringFocus',
			'comment',
			'sourceUrl',
			'reviewFrequency',
			'nextReviewPeriodOverride.fiscalYear'
		]);
	});

	it('rejects an override outside the fiscal-year range (T11)', () => {
		for (const fiscalYear of [1899, 2101]) {
			expect(
				errorsOf(
					validateAppendReviewDraft({
						...validEarnings,
						nextReviewPeriodOverride: { fiscalYear, period: 'FY' }
					})
				)
			).toEqual([{ field: 'nextReviewPeriodOverride.fiscalYear', code: 'INVALID_FISCAL_YEAR' }]);
		}
	});

	it.each([undefined, null, 'draft', 5, []])('rejects a non-object draft %j', (input) => {
		const result = validateAppendReviewDraft(input);
		expect(result.ok).toBe(false);
		expect(validateEditCurrentReviewDraft(input).ok).toBe(false);
	});

	describe('edit draft requires explicit intent', () => {
		it('rejects omitted frequency and override as REQUIRED', () => {
			expect(errorsOf(validateEditCurrentReviewDraft(validEarnings))).toEqual([
				{ field: 'reviewFrequency', code: 'REQUIRED' },
				{ field: 'nextReviewPeriodOverride', code: 'REQUIRED' }
			]);
		});

		it('accepts explicit null for both', () => {
			expect(
				validateEditCurrentReviewDraft({
					...validEarnings,
					reviewFrequency: null,
					nextReviewPeriodOverride: null
				})
			).toEqual({
				ok: true,
				value: {
					reviewedAt: '2026-12-02',
					reviewType: 'EARNINGS',
					reportingPeriod: { fiscalYear: 2026, period: 'Q3' },
					thesisStatus: 'INTACT',
					reviewFrequency: null,
					nextReviewPeriodOverride: null
				}
			});
		});

		it('accepts explicit values and still validates them', () => {
			const ok = validateEditCurrentReviewDraft({
				...validEarnings,
				reviewFrequency: 'ANNUALLY',
				nextReviewPeriodOverride: { fiscalYear: 2027, period: 'FY' }
			});
			expect(ok.ok && ok.value.reviewFrequency).toBe('ANNUALLY');

			expect(
				errorsOf(
					validateEditCurrentReviewDraft({
						...validEarnings,
						reviewFrequency: 'WEEKLY',
						nextReviewPeriodOverride: null
					})
				)
			).toEqual([{ field: 'reviewFrequency', code: 'INVALID_ENUM' }]);
		});
	});
});
