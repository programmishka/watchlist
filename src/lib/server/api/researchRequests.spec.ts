import { describe, expect, it } from 'vitest';
import { ResearchValidationError } from '../research/researchErrors';
import { InvalidRequestError, PayloadTooLargeError } from './errors';
import { MAX_RESEARCH_REQUEST_BODY_BYTES, parseJsonBody } from './requestBody';
import {
	parseAppendReviewRequest,
	parseEditReviewRequest,
	parseHistoryQuery
} from './researchRequests';

const GENERATION = 'AbCdEfGhIjKlMnOpQrStUv'; // 22 characters, as produced today
const bytes = (text: string) => new TextEncoder().encode(text).byteLength;

const validAppend = (overrides: Record<string, unknown> = {}) => ({
	retryKey: 'retry-1',
	expectedGeneration: GENERATION,
	reviewedAt: '2026-01-15',
	reviewType: 'EARNINGS',
	reportingPeriod: { fiscalYear: 2025, period: 'Q4' },
	thesisStatus: 'INTACT',
	...overrides
});

const validEdit = (overrides: Record<string, unknown> = {}) => ({
	...validAppend(),
	expectedSymbolRevision: 3,
	reviewFrequency: null,
	nextReviewPeriodOverride: null,
	...overrides
});

function fieldsOf(action: () => unknown): Array<{ field: string; reason: string }> {
	try {
		action();
	} catch (error) {
		expect(error).toBeInstanceOf(ResearchValidationError);
		return [...(error as ResearchValidationError).fields];
	}
	throw new Error('expected a ResearchValidationError');
}

describe('parseAppendReviewRequest', () => {
	it('maps the allowed fields explicitly and keeps the three states of the optional intents', () => {
		const omitted = parseAppendReviewRequest('AAPL', validAppend());
		expect(omitted).toEqual({
			symbol: 'AAPL',
			retryKey: 'retry-1',
			expectedGeneration: GENERATION,
			draft: {
				reviewedAt: '2026-01-15',
				reviewType: 'EARNINGS',
				reportingPeriod: { fiscalYear: 2025, period: 'Q4' },
				thesisStatus: 'INTACT'
			}
		});
		expect('reviewFrequency' in omitted.draft).toBe(false);
		expect('expectedSymbolRevision' in omitted).toBe(false);

		const explicit = parseAppendReviewRequest(
			'AAPL',
			validAppend({
				reviewFrequency: null,
				nextReviewPeriodOverride: null,
				expectedSymbolRevision: 0
			})
		);
		expect(explicit.draft.reviewFrequency).toBeNull();
		expect(explicit.draft.nextReviewPeriodOverride).toBeNull();
		expect(explicit.expectedSymbolRevision).toBe(0);
	});

	it('ignores unknown fields and never lets a client set identity, instants, snapshots or counters', () => {
		const parsed = parseAppendReviewRequest(
			'AAPL',
			validAppend({
				userId: 'someone-else',
				id: 'client-id',
				reviewId: 'client-id',
				createdAt: '2020-01-01T00:00:00.000Z',
				effectivePlannedPeriod: { fiscalYear: 1999, period: 'Q1' },
				lastModifiedRevision: 99,
				revision: 99,
				symbol: 'MSFT',
				__proto__: { polluted: true },
				extra: { nested: true }
			})
		);
		expect(parsed.symbol).toBe('AAPL');
		expect(JSON.stringify(parsed)).not.toMatch(
			/someone-else|client-id|2020-01-01|1999|polluted|nested|MSFT/
		);
		expect(Object.keys(parsed.draft).sort()).toEqual(
			['reportingPeriod', 'reviewType', 'reviewedAt', 'thesisStatus'].sort()
		);
	});

	it('accepts and drops a Source link sent by a page loaded before its retirement', () => {
		for (const sourceUrl of ['https://example.test/report', 'ftp://example.test/x', 42]) {
			const append = parseAppendReviewRequest('AAPL', validAppend({ sourceUrl }));
			const edit = parseEditReviewRequest('AAPL', 'r1', validEdit({ sourceUrl }));
			expect(append.draft).not.toHaveProperty('sourceUrl');
			expect(edit.draft).not.toHaveProperty('sourceUrl');
		}
	});

	it('maps the reassessment triggers, normalized like the comment', () => {
		const parsed = parseAppendReviewRequest(
			'AAPL',
			validAppend({ reassessmentTriggers: '  Dividend cut\r\nCEO departure  ' })
		);
		expect(parsed.draft.reassessmentTriggers).toBe('Dividend cut\nCEO departure');
	});

	it('distinguishes an omitted reassessment-triggers field from an explicit clear on an edit', () => {
		const omitted = parseEditReviewRequest('AAPL', 'r1', validEdit()).draft;
		expect(omitted).not.toHaveProperty('reassessmentTriggers');
		for (const clear of [null, '', ' \n ']) {
			expect(
				parseEditReviewRequest('AAPL', 'r1', validEdit({ reassessmentTriggers: clear })).draft
					.reassessmentTriggers
			).toBeNull();
		}
		expect(
			parseAppendReviewRequest('AAPL', validAppend({ reassessmentTriggers: null })).draft
		).not.toHaveProperty('reassessmentTriggers');
	});

	it.each([
		['null', null],
		['an array', []],
		['a string', '{}'],
		['a number', 1]
	])('rejects %s as a body with INVALID_REQUEST semantics', (_label, body) => {
		expect(() => parseAppendReviewRequest('AAPL', body)).toThrow(InvalidRequestError);
		expect(() => parseEditReviewRequest('AAPL', 'r1', body)).toThrow(InvalidRequestError);
	});

	it('collects every field error with a closed reason and no echoed value', () => {
		const fields = fieldsOf(() =>
			parseAppendReviewRequest('AAPL', {
				retryKey: 'bad key!',
				expectedGeneration: 'short',
				expectedSymbolRevision: '3',
				reviewedAt: '2026-02-30',
				reviewType: 'NOPE',
				thesisStatus: 5,
				comment: 'x'.repeat(1001),
				reassessmentTriggers: 'secret\u0000'
			})
		);
		expect(fields).toEqual(
			expect.arrayContaining([
				{ field: 'retryKey', reason: 'INVALID_RETRY_KEY' },
				{ field: 'expectedGeneration', reason: 'INVALID_GENERATION' },
				{ field: 'expectedSymbolRevision', reason: 'INVALID_REVISION' },
				{ field: 'reviewedAt', reason: 'INVALID_DATE' },
				{ field: 'reviewType', reason: 'INVALID_ENUM' },
				{ field: 'thesisStatus', reason: 'INVALID_ENUM' },
				{ field: 'comment', reason: 'TOO_LONG' },
				{ field: 'reassessmentTriggers', reason: 'CONTROL_CHARACTER' }
			])
		);
		expect(JSON.stringify(fields)).not.toMatch(/secret|bad key/);
	});

	it.each([
		['missing retry key', { retryKey: undefined }, 'retryKey', 'REQUIRED'],
		['null retry key', { retryKey: null }, 'retryKey', 'REQUIRED'],
		['numeric retry key', { retryKey: 5 }, 'retryKey', 'INVALID_RETRY_KEY'],
		['object retry key', { retryKey: {} }, 'retryKey', 'INVALID_TYPE'],
		['65-character retry key', { retryKey: 'a'.repeat(65) }, 'retryKey', 'INVALID_RETRY_KEY'],
		['empty retry key', { retryKey: '' }, 'retryKey', 'INVALID_RETRY_KEY'],
		['missing generation', { expectedGeneration: undefined }, 'expectedGeneration', 'REQUIRED'],
		[
			'15-character generation',
			{ expectedGeneration: 'a'.repeat(15) },
			'expectedGeneration',
			'INVALID_GENERATION'
		],
		[
			'65-character generation',
			{ expectedGeneration: 'a'.repeat(65) },
			'expectedGeneration',
			'INVALID_GENERATION'
		],
		[
			'numeric generation',
			{ expectedGeneration: 1234567890123456 },
			'expectedGeneration',
			'INVALID_GENERATION'
		],
		[
			'negative revision',
			{ expectedSymbolRevision: -1 },
			'expectedSymbolRevision',
			'INVALID_REVISION'
		],
		[
			'fractional revision',
			{ expectedSymbolRevision: 1.5 },
			'expectedSymbolRevision',
			'INVALID_REVISION'
		],
		[
			'unsafe revision',
			{ expectedSymbolRevision: Number.MAX_SAFE_INTEGER + 2 },
			'expectedSymbolRevision',
			'INVALID_REVISION'
		],
		[
			'string revision (no coercion)',
			{ expectedSymbolRevision: '5' },
			'expectedSymbolRevision',
			'INVALID_REVISION'
		],
		[
			'null revision (null is not omission)',
			{ expectedSymbolRevision: null },
			'expectedSymbolRevision',
			'REQUIRED'
		]
	])('append: %s', (_label, overrides, field, reason) => {
		expect(fieldsOf(() => parseAppendReviewRequest('AAPL', validAppend(overrides)))).toContainEqual(
			{
				field,
				reason
			}
		);
	});

	it('accepts the boundary values of the retry key, generation and revision', () => {
		const parsed = parseAppendReviewRequest(
			'AAPL',
			validAppend({
				retryKey: 'a'.repeat(64),
				expectedGeneration: 'b'.repeat(64),
				expectedSymbolRevision: Number.MAX_SAFE_INTEGER
			})
		);
		expect(parsed.retryKey).toHaveLength(64);
		expect(parsed.expectedGeneration).toHaveLength(64);
		expect(parsed.expectedSymbolRevision).toBe(Number.MAX_SAFE_INTEGER);
	});

	it('rejects invalid fiscal years, malformed Unicode and control characters through the shared validators', () => {
		const fields = fieldsOf(() =>
			parseAppendReviewRequest(
				'AAPL',
				validAppend({
					reportingPeriod: { fiscalYear: 1899.5, period: 'Q9' },
					monitoringFocus: 'bad\ud800',
					comment: 'tab\there',
					reassessmentTriggers: 'x'.repeat(1001)
				})
			)
		);
		expect(fields).toEqual(
			expect.arrayContaining([
				{ field: 'reportingPeriod.fiscalYear', reason: 'INVALID_FISCAL_YEAR' },
				{ field: 'reportingPeriod.period', reason: 'INVALID_FISCAL_PERIOD' },
				{ field: 'monitoringFocus', reason: 'MALFORMED_UNICODE' },
				{ field: 'comment', reason: 'CONTROL_CHARACTER' },
				{ field: 'reassessmentTriggers', reason: 'TOO_LONG' }
			])
		);
	});

	it('requires a reporting period for an EARNINGS review but not for an EVENT_DRIVEN one', () => {
		expect(
			fieldsOf(() => parseAppendReviewRequest('AAPL', validAppend({ reportingPeriod: undefined })))
		).toContainEqual({ field: 'reportingPeriod', reason: 'REPORTING_PERIOD_REQUIRED' });
		expect(() =>
			parseAppendReviewRequest(
				'AAPL',
				validAppend({ reviewType: 'EVENT_DRIVEN', reportingPeriod: undefined })
			)
		).not.toThrow();
	});
});

describe('parseEditReviewRequest', () => {
	it('maps explicit values and explicit nulls', () => {
		const parsed = parseEditReviewRequest(
			'AAPL',
			'rev-1',
			validEdit({
				reviewFrequency: 'QUARTERLY',
				nextReviewPeriodOverride: { fiscalYear: 2026, period: 'Q2' }
			})
		);
		expect(parsed).toMatchObject({
			symbol: 'AAPL',
			reviewId: 'rev-1',
			expectedSymbolRevision: 3,
			draft: {
				reviewFrequency: 'QUARTERLY',
				nextReviewPeriodOverride: { fiscalYear: 2026, period: 'Q2' }
			}
		});
		expect(parseEditReviewRequest('AAPL', 'rev-1', validEdit()).draft.reviewFrequency).toBeNull();
	});

	it('requires explicit intent for both optional fields and the symbol revision', () => {
		const fields = fieldsOf(() =>
			parseEditReviewRequest('AAPL', 'rev-1', {
				...validAppend(),
				reviewFrequency: undefined
			})
		);
		expect(fields).toEqual(
			expect.arrayContaining([
				{ field: 'reviewFrequency', reason: 'REQUIRED' },
				{ field: 'nextReviewPeriodOverride', reason: 'REQUIRED' },
				{ field: 'expectedSymbolRevision', reason: 'REQUIRED' }
			])
		);
	});

	it('does not coerce a string revision or accept an unsafe one', () => {
		for (const value of ['3', 3.5, -1, Number.MAX_SAFE_INTEGER + 2, null]) {
			expect(
				fieldsOf(() =>
					parseEditReviewRequest('AAPL', 'rev-1', validEdit({ expectedSymbolRevision: value }))
				).some((field) => field.field === 'expectedSymbolRevision')
			).toBe(true);
		}
	});
});

describe('parseHistoryQuery', () => {
	const query = (text: string) => new URLSearchParams(text);

	it('applies nothing when no parameter is given (the store defaults to 20)', () => {
		expect(parseHistoryQuery(query(''))).toEqual({});
	});

	it('accepts limit 1..25 and a cursor of up to 256 characters', () => {
		expect(parseHistoryQuery(query('limit=1'))).toEqual({ limit: 1 });
		expect(parseHistoryQuery(query('limit=25'))).toEqual({ limit: 25 });
		const cursor = 'c'.repeat(256);
		expect(parseHistoryQuery(query(`limit=20&cursor=${cursor}`))).toEqual({ limit: 20, cursor });
	});

	it.each([
		'limit=0',
		'limit=26',
		'limit=-1',
		'limit=1.5',
		'limit=abc',
		'limit=',
		'limit=05',
		'limit=+5',
		'limit=1e1',
		'limit=%2020',
		'limit=0x10',
		'limit=999999999999999999999',
		'limit=5&limit=6',
		'cursor=a&cursor=b',
		'cursor=',
		`cursor=${'c'.repeat(257)}`,
		'offset=5',
		'page=2',
		'limit=5&offset=0',
		'Limit=5',
		'unknown=1'
	])('rejects %s without coercion', (text) => {
		expect(() => parseHistoryQuery(query(text))).toThrow(InvalidRequestError);
	});

	it('keeps the cursor opaque: odd content is passed through for the store to validate', () => {
		expect(
			parseHistoryQuery(query(`cursor=${encodeURIComponent("1~x~'; DROP TABLE review;--")}`))
		).toEqual({
			cursor: "1~x~'; DROP TABLE review;--"
		});
	});
});

// ---------------------------------------------------------------------------
// Transport measurements: real serialized, maximal legal payloads (TASK-050 §7)
// ---------------------------------------------------------------------------

/** The longest normalized URL: ASCII, no `\` or `"`, exactly 2,048 characters after `URL.href`. */
const THREE_BYTE = '€'; // 1 UTF-16 code unit, 3 UTF-8 bytes, no JSON escape

const maximalAppendBody = () => ({
	retryKey: 'k'.repeat(64),
	expectedGeneration: 'g'.repeat(64),
	expectedSymbolRevision: Number.MAX_SAFE_INTEGER,
	reviewedAt: '2100-12-31',
	reviewType: 'EARNINGS',
	reportingPeriod: { fiscalYear: 2100, period: 'Q4' },
	thesisStatus: 'UNDER_OBSERVATION',
	reviewFrequency: 'SEMI_ANNUALLY',
	nextReviewPeriodOverride: { fiscalYear: 2100, period: 'Q4' },
	monitoringFocus: THREE_BYTE.repeat(250),
	comment: THREE_BYTE.repeat(1000),
	reassessmentTriggers: THREE_BYTE.repeat(1000)
});

const maximalEditBody = () => ({
	...maximalAppendBody(),
	reviewFrequency: 'SEMI_ANNUALLY',
	nextReviewPeriodOverride: { fiscalYear: 2100, period: 'Q4' }
});

describe('serialized maximal legal payloads (real JSON.stringify)', () => {
	it('the maximal append body, with metadata and 3-byte text, parses and fits well within 8 KiB', () => {
		const serialized = JSON.stringify(maximalAppendBody());
		const size = bytes(serialized);
		expect(size).toBeLessThan(MAX_RESEARCH_REQUEST_BODY_BYTES);
		expect(size).toBeGreaterThan(MAX_JSON_BYTES_NOT_ENOUGH);
		const parsed = parseAppendReviewRequest('AAPL', JSON.parse(serialized));
		expect(parsed.draft.comment).toHaveLength(1000);
		expect(parsed.draft.monitoringFocus).toHaveLength(250);
		expect(parsed.draft.reassessmentTriggers).toHaveLength(1000);
		expect(size).toBe(MEASURED_APPEND_BYTES);
	});

	it('the maximal edit body, with the review ID and metadata, parses and fits within 8 KiB', () => {
		const serialized = JSON.stringify(maximalEditBody());
		const size = bytes(serialized);
		expect(size).toBeLessThan(MAX_RESEARCH_REQUEST_BODY_BYTES);
		const parsed = parseEditReviewRequest('AAPL', 'r'.repeat(64), JSON.parse(serialized));
		expect(parsed.reviewId).toHaveLength(64);
		expect(parsed.draft.comment).toHaveLength(1000);
		expect(size).toBe(MEASURED_EDIT_BYTES);
	});

	it('worst-case escaping (a comment of quotes, LFs and astral characters) never beats 3-byte text', () => {
		const candidates = [
			'"'.repeat(1000), // 2 bytes per code unit after escaping
			`a${'\n'.repeat(998)}a`, // LF escapes to two bytes
			'😀'.repeat(500), // 4 bytes per two code units
			THREE_BYTE.repeat(1000)
		];
		const sizes = candidates.map((comment) =>
			bytes(JSON.stringify({ ...maximalAppendBody(), comment }))
		);
		expect(Math.max(...sizes)).toBe(sizes[3]);
		for (const comment of candidates) {
			expect(() =>
				parseAppendReviewRequest('AAPL', { ...maximalAppendBody(), comment })
			).not.toThrow();
		}
	});

	it('the specified byte boundary holds end to end: padded to exactly 8,192 bytes passes, 8,193 fails before parsing', async () => {
		for (const make of [maximalAppendBody, maximalEditBody]) {
			const base = JSON.stringify({ ...make(), padding: '' });
			const padFor = (target: number) => 'p'.repeat(target - bytes(base));

			const exact = JSON.stringify({ ...make(), padding: padFor(MAX_RESEARCH_REQUEST_BODY_BYTES) });
			expect(bytes(exact)).toBe(8192);
			const body = await parseJsonBody(
				new Request('https://example.test', { method: 'POST', body: exact }),
				MAX_RESEARCH_REQUEST_BODY_BYTES
			);
			// The unknown padding field is ignored; the draft itself is untouched.
			expect(() => parseAppendReviewRequest('AAPL', body)).not.toThrow();

			const over = JSON.stringify({
				...make(),
				padding: padFor(MAX_RESEARCH_REQUEST_BODY_BYTES + 1)
			});
			expect(bytes(over)).toBe(8193);
			await expect(
				parseJsonBody(
					new Request('https://example.test', { method: 'POST', body: over }),
					MAX_RESEARCH_REQUEST_BODY_BYTES
				)
			).rejects.toThrow(PayloadTooLargeError);
		}
	});

	it('a maximal body would not fit the 4 KiB limit that other endpoints keep', () => {
		expect(bytes(JSON.stringify(maximalAppendBody()))).toBeGreaterThan(4096);
	});
});

// Measured with real serialization (see the test above). Pinning them makes any
// change to a limit or to the metadata shape visible in review.
const MAX_JSON_BYTES_NOT_ENOUGH = 4096;
const MEASURED_APPEND_BYTES = 7_251;
const MEASURED_EDIT_BYTES = 7_251;
