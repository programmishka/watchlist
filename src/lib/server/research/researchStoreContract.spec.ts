import { describe, expect, it } from 'vitest';
import {
	isValidGeneration,
	isValidRetryKey,
	isValidRevision,
	MAX_HISTORY_CURSOR_LENGTH,
	MAX_SUMMARY_BATCH_SYMBOLS
} from './researchStoreContract';

describe('store contract validators', () => {
	it('accepts retry keys of 1 to 64 ASCII letters, digits, underscore and hyphen', () => {
		for (const key of ['a', 'A-1_b', 'x'.repeat(64), crypto.randomUUID()]) {
			expect(isValidRetryKey(key)).toBe(true);
		}
		for (const key of [
			'',
			'x'.repeat(65),
			'has space',
			'ümlaut',
			'a.b',
			'a/b',
			'a\n',
			5,
			null,
			undefined
		]) {
			expect(isValidRetryKey(key)).toBe(false);
		}
	});

	it('accepts opaque generations of 16 to 64 URL-safe characters', () => {
		expect(isValidGeneration('a'.repeat(16))).toBe(true);
		expect(isValidGeneration('A_-9'.repeat(16))).toBe(true);
		for (const value of ['a'.repeat(15), 'a'.repeat(65), 'a'.repeat(15) + '=', '', 1, undefined]) {
			expect(isValidGeneration(value)).toBe(false);
		}
	});

	it('accepts only non-negative safe integers as revisions', () => {
		for (const value of [0, 1, Number.MAX_SAFE_INTEGER]) {
			expect(isValidRevision(value)).toBe(true);
		}
		for (const value of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1, Number.NaN, Infinity, '1', null]) {
			expect(isValidRevision(value)).toBe(false);
		}
	});

	it('states the bounds from the task', () => {
		expect(MAX_SUMMARY_BATCH_SYMBOLS).toBe(1000);
		expect(MAX_HISTORY_CURSOR_LENGTH).toBe(256);
	});
});
