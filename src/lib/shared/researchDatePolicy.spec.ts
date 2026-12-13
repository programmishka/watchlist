import { describe, expect, it } from 'vitest';
import { isReviewDateInFuture, latestAcceptableReviewDate } from './researchDatePolicy';
import { isValidReviewDate } from './researchValidation';

const at = (iso: string) => new Date(iso);

describe('latestAcceptableReviewDate (O10b: UTC today + 1 day, inclusive)', () => {
	it.each([
		['today mid-day', '2026-12-12T10:00:00.000Z', '2026-12-13'],
		['first instant of a UTC day', '2026-12-12T00:00:00.000Z', '2026-12-13'],
		['last instant of a UTC day', '2026-12-12T23:59:59.999Z', '2026-12-13'],
		['year rollover (the specified example)', '2026-12-31T08:00:00.000Z', '2027-01-01'],
		['year rollover, last millisecond', '2026-12-31T23:59:59.999Z', '2027-01-01'],
		['UTC midnight starts the next day', '2027-01-01T00:00:00.000Z', '2027-01-02'],
		['month rollover (31 days)', '2026-01-31T12:00:00.000Z', '2026-02-01'],
		['month rollover (30 days)', '2026-04-30T12:00:00.000Z', '2026-05-01'],
		['leap day is reachable', '2028-02-28T12:00:00.000Z', '2028-02-29'],
		['leap day itself', '2028-02-29T12:00:00.000Z', '2028-03-01'],
		['non-leap February', '2027-02-28T12:00:00.000Z', '2027-03-01'],
		['2100 is not a leap year', '2100-02-28T12:00:00.000Z', '2100-03-01'],
		['lower supported year', '1900-01-01T00:00:00.000Z', '1900-01-02']
	])('%s', (_label, instant, expected) => {
		expect(latestAcceptableReviewDate(at(instant))).toBe(expected);
	});

	it('uses the UTC calendar date, not any local or offset-expressed date', () => {
		// 23:30 at UTC-05:00 on 31 Dec is already 04:30 UTC on 1 Jan.
		expect(latestAcceptableReviewDate(at('2026-12-31T23:30:00-05:00'))).toBe('2027-01-02');
		// 01:00 at UTC+14:00 on 1 Jan is still 11:00 UTC on 31 Dec.
		expect(latestAcceptableReviewDate(at('2027-01-01T01:00:00+14:00'))).toBe('2027-01-01');
	});

	it('fails safe for a clock stuck in the past: it rejects nearly every real date instead of admitting any', () => {
		expect(latestAcceptableReviewDate(new Date(0))).toBe('1970-01-02');
		expect(isReviewDateInFuture('2026-01-01', new Date(0))).toBe(true);
	});

	it('accepts epoch milliseconds as well as a Date', () => {
		expect(latestAcceptableReviewDate(Date.UTC(2026, 11, 12, 10))).toBe('2026-12-13');
	});

	it('always returns a structurally valid review date', () => {
		for (const instant of ['2026-12-31T23:59:59.999Z', '2028-02-29T00:00:00.000Z']) {
			expect(isValidReviewDate(latestAcceptableReviewDate(at(instant)))).toBe(true);
		}
	});

	it.each([
		['Invalid Date', new Date('nonsense')],
		['NaN', Number.NaN],
		['Infinity', Number.POSITIVE_INFINITY],
		['a year before 1900', new Date('1899-12-31T23:59:59.999Z')],
		['a year after 2100', new Date('2101-01-01T00:00:00.000Z')],
		['a non-date value', { getTime: () => 0 } as unknown as Date],
		['null', null as unknown as Date]
	])('treats %s as an unusable clock instead of "no limit"', (_label, value) => {
		expect(latestAcceptableReviewDate(value)).toBeUndefined();
		expect(isReviewDateInFuture('2026-01-01', value)).toBeUndefined();
	});
});

describe('isReviewDateInFuture', () => {
	const now = at('2026-12-31T12:00:00.000Z');

	it('accepts historical dates, today, and tomorrow (the tolerance)', () => {
		for (const date of ['1900-01-01', '2020-02-29', '2026-12-30', '2026-12-31', '2027-01-01']) {
			expect(isReviewDateInFuture(date, now)).toBe(false);
		}
	});

	it('rejects the day after tomorrow and anything later', () => {
		for (const date of ['2027-01-02', '2027-02-01', '2030-06-15', '2100-12-31']) {
			expect(isReviewDateInFuture(date, now)).toBe(true);
		}
	});

	it("moves with the clock: yesterday's rejection is today's acceptance", () => {
		expect(isReviewDateInFuture('2027-01-02', at('2026-12-31T23:59:59.999Z'))).toBe(true);
		expect(isReviewDateInFuture('2027-01-02', at('2027-01-01T00:00:00.000Z'))).toBe(false);
	});
});
