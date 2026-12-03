import { describe, expect, it } from 'vitest';
import {
	FISCAL_PERIOD_LABELS,
	MAX_FISCAL_YEAR,
	MIN_FISCAL_YEAR,
	copyFiscalPeriod,
	isFiscalPeriod,
	isFiscalPeriodLabel,
	isFiscalYear
} from './fiscalPeriod';

describe('fiscal period vocabulary', () => {
	it('defines exactly the seven labels and the 1900–2100 bounds', () => {
		expect([...FISCAL_PERIOD_LABELS]).toEqual(['Q1', 'Q2', 'Q3', 'Q4', 'H1', 'H2', 'FY']);
		expect(MIN_FISCAL_YEAR).toBe(1900);
		expect(MAX_FISCAL_YEAR).toBe(2100);
	});

	it.each(FISCAL_PERIOD_LABELS)('accepts label %s', (label) => {
		expect(isFiscalPeriodLabel(label)).toBe(true);
	});

	it.each(['q1', 'Q5', 'H3', 'FY ', '', 'constructor', 1, null, undefined])(
		'rejects label %j',
		(label) => {
			expect(isFiscalPeriodLabel(label)).toBe(false);
		}
	);

	it.each([1900, 2026, 2100])('accepts fiscal year %i', (year) => {
		expect(isFiscalYear(year)).toBe(true);
	});

	it.each([1899, 2101, 2026.1, Number.NaN, Infinity, -2026, '2026', null])(
		'rejects fiscal year %j',
		(year) => {
			expect(isFiscalYear(year)).toBe(false);
		}
	);

	it('isFiscalPeriod checks the runtime shape and ignores extra properties', () => {
		expect(isFiscalPeriod({ fiscalYear: 2026, period: 'Q1', extra: true })).toBe(true);
		expect(isFiscalPeriod({ fiscalYear: 2026 })).toBe(false);
		expect(isFiscalPeriod({ period: 'Q1' })).toBe(false);
		expect(isFiscalPeriod(null)).toBe(false);
		expect(isFiscalPeriod([])).toBe(false);
		expect(isFiscalPeriod('Q1 FY2026')).toBe(false);
	});

	it('copyFiscalPeriod returns a fresh, equal object without extra properties', () => {
		const original = Object.freeze({ fiscalYear: 2026, period: 'H1' as const });
		const copy = copyFiscalPeriod(original);
		expect(copy).toEqual(original);
		expect(copy).not.toBe(original);
	});
});
