import { describe, expect, it } from 'vitest';
import { utf8ByteLength } from '../../shared/utf8';
import {
	MAX_REMOVAL_SYMBOL_BYTES,
	MAX_REMOVAL_SYMBOL_RAW_BYTES,
	requireValidRemovalSymbol
} from './removalSymbolBoundary';
import { InvalidSymbolError } from './WatchlistServiceErrors';

describe('requireValidRemovalSymbol', () => {
	it('uses the documented limits', () => {
		expect(MAX_REMOVAL_SYMBOL_BYTES).toBe(256);
		expect(MAX_REMOVAL_SYMBOL_RAW_BYTES).toBe(1024);
	});

	it.each([
		['canonical', 'AAPL'],
		['punctuated', 'HEXA-B.ST'],
		['legacy lowercase', 'aapl'],
		['legacy mixed case', 'Gaw.L'],
		['legacy non-grammar characters', '^GSPC EUR=X'],
		['longer than the 20-character admission limit', 'A'.repeat(100)]
	])('accepts a %s symbol unchanged', (_label, symbol) => {
		expect(requireValidRemovalSymbol(symbol)).toBe(symbol);
	});

	it('only trims; never uppercases or rewrites', () => {
		expect(requireValidRemovalSymbol('  aapl \t')).toBe('aapl');
	});

	it.each([
		['empty', ''],
		['whitespace-only', '   \t\n'],
		['lone high surrogate', 'AA\ud800'],
		['lone low surrogate', '\udc00AA']
	])('rejects %s input', (_label, raw) => {
		expect(() => requireValidRemovalSymbol(raw)).toThrow(InvalidSymbolError);
	});

	it('accepts exactly 256 trimmed bytes and rejects 257', () => {
		expect(requireValidRemovalSymbol('a'.repeat(256))).toBe('a'.repeat(256));
		expect(() => requireValidRemovalSymbol('a'.repeat(257))).toThrow(InvalidSymbolError);
	});

	it('counts bytes, not UTF-16 length', () => {
		const atLimit = '€'.repeat(85) + 'a'; // 255 + 1 = 256 bytes, length 86
		expect(utf8ByteLength(atLimit)).toBe(256);
		expect(requireValidRemovalSymbol(atLimit)).toBe(atLimit);
		const over = '😀'.repeat(65); // 260 bytes, length 130
		expect(over.length).toBeLessThan(256);
		expect(() => requireValidRemovalSymbol(over)).toThrow(InvalidSymbolError);
	});

	it('accepts a 1024-byte raw value that trims to a valid symbol and rejects 1025 raw bytes', () => {
		const padded = ' '.repeat(1024 - 4) + 'AAPL';
		expect(utf8ByteLength(padded)).toBe(1024);
		expect(requireValidRemovalSymbol(padded)).toBe('AAPL');
		expect(() => requireValidRemovalSymbol(' ' + padded)).toThrow(InvalidSymbolError);
	});

	it('does not let excessive whitespace bypass the bound', () => {
		expect(() => requireValidRemovalSymbol('a'.repeat(300) + ' '.repeat(2000))).toThrow(
			InvalidSymbolError
		);
		expect(() => requireValidRemovalSymbol(' '.repeat(5000))).toThrow(InvalidSymbolError);
	});

	it('does not echo the rejected value in the error', () => {
		try {
			requireValidRemovalSymbol('SECRET'.repeat(100));
			expect.unreachable();
		} catch (error) {
			expect((error as Error).message).not.toContain('SECRET');
		}
	});
});
