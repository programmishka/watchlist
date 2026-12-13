import { describe, expect, it } from 'vitest';
import { MAX_FISCAL_YEAR, MIN_FISCAL_YEAR } from '../shared/fiscalPeriod';
import { fiscalYearChoices, parseFiscalYearText } from './researchFiscalYears';

function all(anchor: number): number[] {
	const { nearby, earlier, later } = fiscalYearChoices(anchor);
	return [...nearby, ...earlier, ...later];
}

describe('fiscalYearChoices', () => {
	it('puts the newest nearby years first, around the anchor', () => {
		expect(fiscalYearChoices(2026).nearby).toEqual([2028, 2027, 2026, 2025, 2024, 2023, 2022]);
	});

	it('keeps every year of the shared domain range reachable exactly once', () => {
		for (const anchor of [1900, 1903, 2026, 2099, 2100]) {
			const years = all(anchor);
			expect(years).toHaveLength(MAX_FISCAL_YEAR - MIN_FISCAL_YEAR + 1);
			expect(new Set(years).size).toBe(years.length);
			expect(Math.min(...years)).toBe(MIN_FISCAL_YEAR);
			expect(Math.max(...years)).toBe(MAX_FISCAL_YEAR);
		}
	});

	it('orders the other groups away from the window', () => {
		const { earlier, later } = fiscalYearChoices(2026);
		expect(earlier[0]).toBe(2021);
		expect(earlier.at(-1)).toBe(MIN_FISCAL_YEAR);
		expect(later[0]).toBe(2029);
		expect(later.at(-1)).toBe(MAX_FISCAL_YEAR);
	});

	it('clamps the window at both bounds without losing years', () => {
		expect(fiscalYearChoices(1900).nearby).toEqual([1902, 1901, 1900]);
		expect(fiscalYearChoices(1900).earlier).toEqual([]);
		expect(fiscalYearChoices(2100).nearby).toEqual([2100, 2099, 2098, 2097, 2096]);
		expect(fiscalYearChoices(2100).later).toEqual([]);
	});

	it('treats an out-of-range or non-finite anchor as its nearest bound', () => {
		expect(fiscalYearChoices(3000).nearby[0]).toBe(MAX_FISCAL_YEAR);
		expect(fiscalYearChoices(-5).nearby.at(-1)).toBe(MIN_FISCAL_YEAR);
		expect(all(Number.NaN)).toHaveLength(MAX_FISCAL_YEAR - MIN_FISCAL_YEAR + 1);
	});
});

describe('parseFiscalYearText', () => {
	it('accepts exactly the shared domain range', () => {
		expect(parseFiscalYearText('1900')).toBe(1900);
		expect(parseFiscalYearText('2100')).toBe(2100);
		expect(parseFiscalYearText('1899')).toBeUndefined();
		expect(parseFiscalYearText('2101')).toBeUndefined();
		expect(parseFiscalYearText('')).toBeUndefined();
		expect(parseFiscalYearText('20x6')).toBeUndefined();
	});
});
