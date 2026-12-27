import { describe, expect, it } from 'vitest';
import {
	MAX_MONITORING_FOCUS_LENGTH,
	MAX_REASSESSMENT_TRIGGERS_LENGTH,
	MAX_REVIEW_COMMENT_LENGTH
} from './research';
import {
	validateMonitoringFocus,
	validateReassessmentTriggers,
	validateReviewComment
} from './researchValidation';

/**
 * Canonical payload byte budgets. These tests measure a **representative**
 * create body (every field a create request can plausibly carry, with a UUID
 * retry key and a large revision) using exactly the serializer the browser
 * uses (`JSON.stringify` + UTF-8). They prove the *validators* only admit text
 * whose canonical size fits the 8 KiB Research transport cap; the cap itself
 * is enforced by the API's bounded body reader. Non-canonical (escaped) wire
 * encodings of small values are subject to the raw byte cap and may be
 * rejected even though they parse to a small value.
 */

const RESEARCH_TRANSPORT_CAP_BYTES = 8 * 1024;
const DEFAULT_TRANSPORT_CAP_BYTES = 4 * 1024;

const encoder = new TextEncoder();
const byteLength = (text: string) => encoder.encode(text).length;

interface FreeText {
	monitoringFocus: string;
	comment: string;
	reassessmentTriggers: string;
}

function createBody(texts: FreeText): string {
	return JSON.stringify({
		reviewedAt: '2026-12-02',
		reviewType: 'EARNINGS',
		reportingPeriod: { fiscalYear: 2026, period: 'Q3' },
		thesisStatus: 'UNDER_OBSERVATION',
		reviewFrequency: 'SEMI_ANNUALLY',
		nextReviewPeriodOverride: { fiscalYear: 2026, period: 'FY' },
		monitoringFocus: texts.monitoringFocus,
		comment: texts.comment,
		reassessmentTriggers: texts.reassessmentTriggers,
		clientRequestId: '123e4567-e89b-12d3-a456-426614174000',
		expectedRevision: 1234567
	});
}

/** Runs text through the real validators and returns the normalized, accepted values. */
function accepted(texts: FreeText): FreeText {
	const monitoringFocus = validateMonitoringFocus(texts.monitoringFocus);
	const comment = validateReviewComment(texts.comment);
	const reassessmentTriggers = validateReassessmentTriggers(texts.reassessmentTriggers);
	if (!monitoringFocus.ok || !comment.ok || !reassessmentTriggers.ok) {
		throw new Error('expected every field to be accepted');
	}
	return {
		monitoringFocus: monitoringFocus.value ?? '',
		comment: comment.value ?? '',
		reassessmentTriggers: reassessmentTriggers.value ?? ''
	};
}

const filledWith = (unit: string): FreeText => ({
	monitoringFocus: unit.repeat(MAX_MONITORING_FOCUS_LENGTH / unit.length),
	comment: unit.repeat(MAX_REVIEW_COMMENT_LENGTH / unit.length),
	reassessmentTriggers: unit.repeat(MAX_REASSESSMENT_TRIGGERS_LENGTH / unit.length)
});

describe('maximal canonical create-payload measurements', () => {
	it('fixed overhead with empty free text', () => {
		expect(
			byteLength(createBody({ monitoringFocus: '', comment: '', reassessmentTriggers: '' }))
		).toBe(377);
	});

	it('all-ASCII maximal text fits even the 4 KiB default', () => {
		const body = createBody(accepted(filledWith('a')));
		expect(byteLength(body)).toBe(2627);
		expect(byteLength(body)).toBeLessThanOrEqual(DEFAULT_TRANSPORT_CAP_BYTES);
	});

	it.each([
		['quotes', '"'],
		['backslashes', '\\'],
		['two-byte BMP', 'ÿ'],
		['astral pairs (2 units, 4 bytes)', '😀']
	])('worst-case %s text costs two bytes per code unit and fits the 8 KiB cap', (_name, unit) => {
		const body = createBody(accepted(filledWith(unit)));
		expect(byteLength(body)).toBeGreaterThan(DEFAULT_TRANSPORT_CAP_BYTES);
		expect(byteLength(body)).toBeLessThanOrEqual(RESEARCH_TRANSPORT_CAP_BYTES);
	});

	it('LF-heavy multiline text costs two bytes per LF', () => {
		const comment = validateReviewComment(`a${'\n'.repeat(998)}a`);
		const triggers = validateReassessmentTriggers(`a${'\n'.repeat(998)}a`);
		expect(comment.ok && comment.value).toHaveLength(1000);
		expect(triggers.ok && triggers.value).toHaveLength(1000);
		const body = createBody({
			monitoringFocus: '',
			comment: comment.ok ? (comment.value ?? '') : '',
			reassessmentTriggers: triggers.ok ? (triggers.value ?? '') : ''
		});
		expect(byteLength(body)).toBe(377 + 2 * (2 + 2 * 998));
	});

	it('worst legal BMP text (3 bytes per code unit) in every field still fits 8 KiB', () => {
		const body = createBody(accepted(filledWith('一')));
		expect(byteLength(body)).toBe(7127);
		expect(RESEARCH_TRANSPORT_CAP_BYTES - byteLength(body)).toBe(1065);
	});

	it('the highest BMP code point also costs three bytes', () => {
		const text = '￿'.repeat(MAX_MONITORING_FOCUS_LENGTH);
		expect(validateMonitoringFocus(text).ok).toBe(true);
		expect(byteLength(JSON.stringify(text))).toBe(MAX_MONITORING_FOCUS_LENGTH * 3 + 2);
	});
});

describe('why malformed Unicode and control characters must be rejected', () => {
	const sixByteFocus = 'a\ud800'.repeat(MAX_MONITORING_FOCUS_LENGTH / 2);
	const sixByteText = '\u0001'.repeat(MAX_REVIEW_COMMENT_LENGTH);

	it('both classes cost six bytes per code unit and would break the 8 KiB cap', () => {
		const lone = '\ud800'.repeat(MAX_REVIEW_COMMENT_LENGTH);
		expect(byteLength(JSON.stringify(lone))).toBe(MAX_REVIEW_COMMENT_LENGTH * 6 + 2);
		expect(byteLength(JSON.stringify(sixByteText))).toBe(MAX_REVIEW_COMMENT_LENGTH * 6 + 2);

		const body = createBody({
			monitoringFocus: '\ud800'.repeat(MAX_MONITORING_FOCUS_LENGTH),
			comment: lone,
			reassessmentTriggers: sixByteText
		});
		expect(byteLength(body)).toBe(13877); // measured against the representative body
		expect(byteLength(body)).toBeGreaterThan(RESEARCH_TRANSPORT_CAP_BYTES);
	});

	it('the validators reject every such value', () => {
		expect(validateMonitoringFocus(sixByteFocus).ok).toBe(false);
		expect(validateReviewComment(sixByteText).ok).toBe(false);
		expect(validateReviewComment('\ud800'.repeat(1000)).ok).toBe(false);
		expect(validateReassessmentTriggers(sixByteText).ok).toBe(false);
		expect(validateReassessmentTriggers('\ud800'.repeat(1000)).ok).toBe(false);
	});
});
