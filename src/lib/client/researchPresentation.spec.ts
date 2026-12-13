import { describe, expect, it } from 'vitest';
import {
	fieldReasonMessage,
	formatFiscalPeriod,
	GENERIC_RESEARCH_ERROR_MESSAGE,
	indicatorAccessibleName,
	nextReviewSourceLabel,
	presentIndicator,
	researchErrorMessage,
	REVIEW_FREQUENCY_LABELS,
	THESIS_STATUS_LABELS,
	type ResearchIndicatorState
} from './researchPresentation';
import { summary } from './researchTestFixtures';

const STATES: ResearchIndicatorState[] = [
	{ kind: 'loading' },
	{ kind: 'unavailable' },
	{ kind: 'unknown', truncated: false },
	{ kind: 'not-assessed' },
	{ kind: 'assessed', summary: summary('AAPL', { thesisStatus: 'INTACT' }) },
	{ kind: 'assessed', summary: summary('AAPL', { thesisStatus: 'UNDER_OBSERVATION' }) },
	{ kind: 'assessed', summary: summary('AAPL', { thesisStatus: 'AT_RISK' }) }
];

describe('labels', () => {
	it('uses the specified English wording', () => {
		expect(THESIS_STATUS_LABELS).toEqual({
			INTACT: 'Intact',
			UNDER_OBSERVATION: 'Under observation',
			AT_RISK: 'At risk'
		});
		expect(REVIEW_FREQUENCY_LABELS).toEqual({
			ANNUALLY: 'Annually',
			SEMI_ANNUALLY: 'Semi-annually',
			QUARTERLY: 'Quarterly'
		});
	});

	it('keeps original period labels and shows a missing period as a dash', () => {
		expect(formatFiscalPeriod({ fiscalYear: 2025, period: 'H2' })).toBe('H2 2025');
		expect(formatFiscalPeriod({ fiscalYear: 2026, period: 'FY' })).toBe('FY 2026');
		expect(formatFiscalPeriod(undefined)).toBe('—');
	});

	it('names the source of the next review period', () => {
		expect(nextReviewSourceLabel('automatic')).toBe('Automatic');
		expect(nextReviewSourceLabel('override')).toBe('Manual override');
		expect(nextReviewSourceLabel(undefined)).toBe('—');
	});
});

describe('indicator presentation', () => {
	it('gives every state a distinct label and glyph (colour is never the only cue)', () => {
		const presentations = STATES.map(presentIndicator);
		expect(new Set(presentations.map((p) => p.label)).size).toBe(STATES.length);
		expect(new Set(presentations.map((p) => p.glyph)).size).toBe(STATES.length);
	});

	it('never describes unavailable or unknown as Not assessed', () => {
		expect(presentIndicator({ kind: 'unavailable' }).label).toBe('Research unavailable');
		expect(presentIndicator({ kind: 'unknown', truncated: true }).label).not.toMatch(
			/not assessed/i
		);
		expect(presentIndicator({ kind: 'unknown', truncated: true }).description).toContain('1,000');
	});

	it('includes the symbol and the status in the accessible name', () => {
		expect(indicatorAccessibleName('SAP.DE', STATES[5])).toBe(
			'Research for SAP.DE: Under observation. Open details'
		);
	});

	it('mentions the next review period in the tooltip of an assessed stock', () => {
		expect(presentIndicator(STATES[4]).description).toContain('FY 2026');
	});
});

describe('error wording', () => {
	it('is keyed by stable code and never echoes server text', () => {
		expect(researchErrorMessage('RESEARCH_CONFLICT')).toContain('changed');
		expect(researchErrorMessage('STORAGE_BUDGET_EXCEEDED')).toContain('limit');
		expect(researchErrorMessage('SOMETHING_ELSE')).toBe(GENERIC_RESEARCH_ERROR_MESSAGE);
	});

	it('words every server field reason and falls back safely', () => {
		expect(fieldReasonMessage('DATE_IN_FUTURE')).toContain('UTC');
		expect(fieldReasonMessage('URL_SCHEME_NOT_ALLOWED')).toContain('http');
		expect(fieldReasonMessage('NEW_REASON')).toBe('This value was rejected.');
	});
});
