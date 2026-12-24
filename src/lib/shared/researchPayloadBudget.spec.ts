import { describe, expect, it } from 'vitest';
import {
	MAX_MONITORING_FOCUS_LENGTH,
	MAX_REVIEW_COMMENT_LENGTH,
	MAX_SOURCE_URL_LENGTH
} from './research';
import {
	validateMonitoringFocus,
	validateReviewComment,
	validateSourceUrl
} from './researchValidation';

/**
 * Canonical payload byte budgets (TASK-048 §8, Revision 2 §R10).
 *
 * The 8 KiB research transport cap and the 4 KiB default are *future API
 * requirements* (TASK-050); no request-body limit is changed here, and no DTO
 * exists yet. These tests therefore measure a **representative** create body
 * — every field a create request can plausibly carry, with a UUID retry key
 * and a large revision — using exactly the serializer the browser uses
 * (`JSON.stringify` + UTF-8). They prove the *validators* only admit text
 * whose canonical size fits; they do not prove a transport cap.
 *
 * Tests that must await the DTO contract (TASK-050):
 * - a request body of exactly 8,192 bytes is accepted and 8,193 is rejected
 *   with `413` (needs the real route and `readBoundedRequestBytes`);
 * - the same 4,096/4,097 pair on an existing endpoint stays unchanged;
 * - non-canonical (escaped) wire encodings of small values are subject to the
 *   raw byte cap and may be rejected even though they parse to a small value.
 */

const RESEARCH_TRANSPORT_CAP_BYTES = 8 * 1024;
const DEFAULT_TRANSPORT_CAP_BYTES = 4 * 1024;

const encoder = new TextEncoder();
const byteLength = (text: string) => encoder.encode(text).length;

function createBody(texts: {
	monitoringFocus: string;
	comment: string;
	sourceUrl: string;
}): string {
	return JSON.stringify({
		reviewedAt: '2026-12-02',
		reviewType: 'EARNINGS',
		reportingPeriod: { fiscalYear: 2026, period: 'Q3' },
		thesisStatus: 'UNDER_OBSERVATION',
		reviewFrequency: 'SEMI_ANNUALLY',
		nextReviewPeriodOverride: { fiscalYear: 2026, period: 'FY' },
		monitoringFocus: texts.monitoringFocus,
		comment: texts.comment,
		sourceUrl: texts.sourceUrl,
		clientRequestId: '123e4567-e89b-12d3-a456-426614174000',
		expectedRevision: 1234567
	});
}

const URL_PREFIX = 'https://a.com/';
const maxAsciiUrl = URL_PREFIX + 'a'.repeat(MAX_SOURCE_URL_LENGTH - URL_PREFIX.length);

/** Runs text through the real validators and returns the normalized, accepted values. */
function accepted(texts: { monitoringFocus: string; comment: string; sourceUrl: string }) {
	const monitoringFocus = validateMonitoringFocus(texts.monitoringFocus);
	const comment = validateReviewComment(texts.comment);
	const sourceUrl = validateSourceUrl(texts.sourceUrl);
	if (!monitoringFocus.ok || !comment.ok || !sourceUrl.ok) {
		throw new Error('expected every field to be accepted');
	}
	return {
		monitoringFocus: monitoringFocus.value ?? '',
		comment: comment.value ?? '',
		sourceUrl: sourceUrl.value ?? ''
	};
}

describe('maximal canonical create-payload measurements', () => {
	it('fixed overhead with empty free text', () => {
		expect(byteLength(createBody({ monitoringFocus: '', comment: '', sourceUrl: '' }))).toBe(366);
	});

	it('all-ASCII maximal text fits even the 4 KiB default', () => {
		const body = createBody(
			accepted({
				monitoringFocus: 'a'.repeat(MAX_MONITORING_FOCUS_LENGTH),
				comment: 'a'.repeat(MAX_REVIEW_COMMENT_LENGTH),
				sourceUrl: maxAsciiUrl
			})
		);
		expect(byteLength(body)).toBe(3664);
		expect(byteLength(body)).toBeLessThanOrEqual(DEFAULT_TRANSPORT_CAP_BYTES);
	});

	it.each([
		['quotes', '"'],
		['backslashes', '\\'],
		['two-byte BMP', 'ÿ'],
		['astral pairs (2 units, 4 bytes)', '😀']
	])('worst-case %s text costs two bytes per code unit and fits the 8 KiB cap', (_name, unit) => {
		const units = unit.length;
		const body = createBody(
			accepted({
				monitoringFocus: unit.repeat(MAX_MONITORING_FOCUS_LENGTH / units),
				comment: unit.repeat(MAX_REVIEW_COMMENT_LENGTH / units),
				sourceUrl: maxAsciiUrl
			})
		);
		expect(byteLength(body)).toBeGreaterThan(DEFAULT_TRANSPORT_CAP_BYTES);
		expect(byteLength(body)).toBeLessThanOrEqual(RESEARCH_TRANSPORT_CAP_BYTES);
	});

	it('LF-heavy comments cost two bytes per LF', () => {
		const comment = validateReviewComment(`a${'\n'.repeat(998)}a`);
		expect(comment.ok && comment.value).toHaveLength(1000);
		const body = createBody({
			monitoringFocus: '',
			comment: comment.ok ? (comment.value ?? '') : '',
			sourceUrl: ''
		});
		expect(byteLength(body)).toBe(366 + 2 + 2 * 998);
	});

	it('worst legal BMP text (3 bytes per code unit) with a maximal URL still fits 8 KiB', () => {
		const body = createBody(
			accepted({
				monitoringFocus: '一'.repeat(MAX_MONITORING_FOCUS_LENGTH),
				comment: '一'.repeat(MAX_REVIEW_COMMENT_LENGTH),
				sourceUrl: maxAsciiUrl
			})
		);
		expect(byteLength(body)).toBe(6164);
		expect(RESEARCH_TRANSPORT_CAP_BYTES - byteLength(body)).toBe(2028);
	});

	it('the highest BMP code point also costs three bytes', () => {
		const text = '￿'.repeat(MAX_MONITORING_FOCUS_LENGTH);
		expect(validateMonitoringFocus(text).ok).toBe(true);
		expect(byteLength(JSON.stringify(text))).toBe(MAX_MONITORING_FOCUS_LENGTH * 3 + 2);
	});
});

describe('why malformed Unicode and control characters must be rejected', () => {
	const sixByteFocus = 'a\ud800'.repeat(MAX_MONITORING_FOCUS_LENGTH / 2);
	const sixByteComment = '\u0001'.repeat(MAX_REVIEW_COMMENT_LENGTH);

	it('both classes cost six bytes per code unit and would break the 8 KiB cap', () => {
		const lone = '\ud800'.repeat(MAX_REVIEW_COMMENT_LENGTH);
		expect(byteLength(JSON.stringify(lone))).toBe(MAX_REVIEW_COMMENT_LENGTH * 6 + 2);
		expect(byteLength(JSON.stringify(sixByteComment))).toBe(MAX_REVIEW_COMMENT_LENGTH * 6 + 2);

		const body = createBody({
			monitoringFocus: '\ud800'.repeat(MAX_MONITORING_FOCUS_LENGTH),
			comment: lone,
			sourceUrl: maxAsciiUrl
		});
		expect(byteLength(body)).toBe(9914); // measured against the representative body
		expect(byteLength(body)).toBeGreaterThan(RESEARCH_TRANSPORT_CAP_BYTES);
	});

	it('the validators reject every such value', () => {
		expect(validateMonitoringFocus(sixByteFocus).ok).toBe(false);
		expect(validateReviewComment(sixByteComment).ok).toBe(false);
		expect(validateReviewComment('\ud800'.repeat(1000)).ok).toBe(false);
	});
});

describe('Source URL canonical cost (ASCII does not imply one JSON byte per character)', () => {
	it('a maximal backslash fragment would exceed 8 KiB with worst legal text', () => {
		const backslashUrl = 'https://a.com/#' + '\\'.repeat(MAX_SOURCE_URL_LENGTH - 15);
		// The URL parser really normalizes this to a 2,048-character href containing backslashes...
		expect(new URL(backslashUrl).href).toHaveLength(MAX_SOURCE_URL_LENGTH);
		expect(new URL(backslashUrl).href).toContain('\\');

		const body = createBody({
			monitoringFocus: '一'.repeat(MAX_MONITORING_FOCUS_LENGTH),
			comment: '一'.repeat(MAX_REVIEW_COMMENT_LENGTH),
			sourceUrl: new URL(backslashUrl).href
		});
		// ...which would make the canonical body 8,197 bytes: five over the cap.
		expect(byteLength(body)).toBe(8197);
		expect(byteLength(body)).toBeGreaterThan(RESEARCH_TRANSPORT_CAP_BYTES);

		// So the validator refuses it, restoring the invariant.
		const result = validateSourceUrl(backslashUrl);
		expect(result).toEqual({
			ok: false,
			errors: [{ field: 'sourceUrl', code: 'URL_UNSAFE_CHARACTER' }]
		});
	});

	it('normalization expansion is bounded by the post-normalization limit', () => {
		const raw = URL_PREFIX + '一'.repeat(120);
		const result = validateSourceUrl(raw);
		expect(result.ok && result.value).toHaveLength(URL_PREFIX.length + 120 * 9);
		expect(raw.length).toBe(URL_PREFIX.length + 120);
	});
});
