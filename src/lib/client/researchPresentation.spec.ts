import { describe, expect, it } from 'vitest';
import {
	fieldReasonMessage,
	formatFiscalPeriod,
	GENERIC_RESEARCH_ERROR_MESSAGE,
	indicatorAccessibleName,
	formatReviewDate,
	formatReviewFrequency,
	nextReviewScheduleLabel,
	notScheduledReason,
	scheduleKindOf,
	thesisGlyph,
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

	it('names the source of the next review period without implying a due date', () => {
		expect(nextReviewScheduleLabel('automatic')).toBe('Automatic schedule');
		expect(nextReviewScheduleLabel('override')).toBe('Manual schedule');
		expect(nextReviewScheduleLabel(undefined)).toBe('Not scheduled');
		expect(scheduleKindOf('override')).toBe('manual');
		expect(formatReviewFrequency(undefined)).toBe('Not set');
		expect(formatReviewFrequency('SEMI_ANNUALLY')).toBe('Semi-annually');
	});

	it('maps every thesis to its own glyph', () => {
		expect(thesisGlyph('INTACT')).toBe('intact');
		expect(thesisGlyph('UNDER_OBSERVATION')).toBe('observation');
		expect(thesisGlyph('AT_RISK')).toBe('risk');
	});
});

describe('fiscal period formatting', () => {
	it('writes a full year as FY2027 and keeps the reported label otherwise', () => {
		expect(formatFiscalPeriod({ fiscalYear: 2027, period: 'FY' })).toBe('FY2027');
		expect(formatFiscalPeriod({ fiscalYear: 2026, period: 'Q3' })).toBe('Q3 FY2026');
		expect(formatFiscalPeriod({ fiscalYear: 2026, period: 'H1' })).toBe('H1 FY2026');
	});

	it('does not turn Q4 or H2 into FY for display', () => {
		expect(formatFiscalPeriod({ fiscalYear: 2025, period: 'Q4' })).toBe('Q4 FY2025');
		expect(formatFiscalPeriod({ fiscalYear: 2025, period: 'H2' })).toBe('H2 FY2025');
	});

	it('shows a missing period as the missing-value dash, never a made-up period', () => {
		expect(formatFiscalPeriod(undefined)).toBe('—');
	});
});

describe('date-only formatting', () => {
	it('uses the locale of the browser', () => {
		expect(formatReviewDate('2026-12-13', 'de-DE')).toBe('13.12.2026');
		expect(formatReviewDate('2026-12-13', 'en-US')).toBe('12/13/2026');
		expect(formatReviewDate('2026-12-13', 'en-GB')).toBe('13/12/2026');
	});

	it('never moves the calendar day, whatever the process timezone is', () => {
		const original = process.env.TZ;
		try {
			for (const zone of [
				'Pacific/Kiritimati',
				'Pacific/Pago_Pago',
				'America/Los_Angeles',
				'UTC'
			]) {
				process.env.TZ = zone;
				expect(formatReviewDate('2026-01-01', 'en-US')).toBe('01/01/2026');
				expect(formatReviewDate('2026-12-31', 'en-US')).toBe('12/31/2026');
				expect(formatReviewDate('2024-02-29', 'de-DE')).toBe('29.02.2024');
			}
		} finally {
			if (original === undefined) {
				delete process.env.TZ;
			} else {
				process.env.TZ = original;
			}
		}
	});

	it('shows a missing date as a dash and leaves a malformed one untouched', () => {
		expect(formatReviewDate(undefined, 'de-DE')).toBe('—');
		expect(formatReviewDate('2026-02-30', 'de-DE')).toBe('2026-02-30');
		expect(formatReviewDate('not a date', 'de-DE')).toBe('not a date');
	});
});

describe('not-scheduled explanation', () => {
	it('names the missing input and never a due date', () => {
		expect(notScheduledReason(summary('AAPL', { reviewFrequency: undefined }))).toMatch(
			/frequency/i
		);
		expect(
			notScheduledReason(
				summary('AAPL', { reviewFrequency: 'ANNUALLY', lastReviewedEarningsPeriod: undefined })
			)
		).toMatch(/earnings review/i);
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

	it('gives non-assessed states a tooltip that starts with the status', () => {
		expect(presentIndicator({ kind: 'unavailable' }).tooltip).toMatch(/^Research unavailable\. /);
	});

	it('includes the symbol and the status in the accessible name', () => {
		expect(indicatorAccessibleName('SAP.DE', STATES[5])).toBe(
			'Research for SAP.DE: Under observation. Open details'
		);
	});

	it('mentions the next review period in the tooltip of an assessed stock', () => {
		const { description, tooltip } = presentIndicator(STATES[4]);
		expect(description).toContain('Next review period: FY2026 (Automatic schedule)');
		expect(description).toContain('Last review');
		// An assessed tooltip is the full status, not the label repeated before it.
		expect(tooltip).toBe(description);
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
		expect(fieldReasonMessage('CONTROL_CHARACTER')).toContain('control characters');
		expect(fieldReasonMessage('NEW_REASON')).toBe('This value was rejected.');
	});
});
