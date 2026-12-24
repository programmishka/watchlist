import { describe, expect, it } from 'vitest';
import { isWellFormedUnicode, utf8ByteLength } from './utf8';

describe('utf8ByteLength', () => {
	it.each([
		['', 0],
		['abc', 3],
		['é', 2],
		['€', 3],
		['😀', 4]
	])('counts UTF-8 bytes of %j as %i', (value, bytes) => {
		expect(utf8ByteLength(value)).toBe(bytes);
	});

	it('differs from String.length for multibyte and supplementary characters', () => {
		expect('😀'.length).toBe(2);
		expect(utf8ByteLength('😀')).toBe(4);
	});
});

describe('isWellFormedUnicode', () => {
	it.each(['', 'abc', 'é€', '😀', 'a😀b'])('accepts %j', (value) => {
		expect(isWellFormedUnicode(value)).toBe(true);
	});

	it.each([
		['lone high surrogate', '\ud800'],
		['lone low surrogate', '\udc00'],
		['high surrogate before a non-surrogate', 'a\ud800b'],
		['reversed pair', '\udc00\ud800'],
		['trailing high surrogate', 'ab\ud83d']
	])('rejects %s', (_label, value) => {
		expect(isWellFormedUnicode(value)).toBe(false);
	});
});
