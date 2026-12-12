import { describe, expect, it } from 'vitest';
import { utf8ByteLength } from '../../shared/utf8';
import {
	KV_MAX_KEY_BYTES,
	MAX_USER_ID_UTF8_BYTES,
	MAX_USER_KEY_OVERHEAD_BYTES
} from './kvKeyLayout';
import { targetPricesKey, watchlistsKey } from './kvKeys';
import { assertValidUserId, getUserIdViolation, InvalidUserIdError, isValidUserId } from './UserId';

describe('user identity limit derivation', () => {
	it('derives 493 bytes from the 512-byte KV key limit and the 19-byte longest key overhead', () => {
		expect(KV_MAX_KEY_BYTES).toBe(512);
		expect(utf8ByteLength('user:') + utf8ByteLength(':target-prices')).toBe(19);
		expect(MAX_USER_KEY_OVERHEAD_BYTES).toBe(19);
		expect(MAX_USER_ID_UTF8_BYTES).toBe(493);
	});
});

describe('user identity policy', () => {
	it.each([
		['simple ASCII', 'user-1'],
		['Access UUID', 'ce40d564-c72f-475f-a9b8-f395f19ad986'],
		['synthetic development user', 'local-development-user'],
		['Unicode', 'Zoë-用户-😀'],
		['contains colons', 'a:b:target-prices'],
		['surrounding whitespace is part of the identity', ' user-1 '],
		['single character', 'x']
	])('accepts %s', (_label, id) => {
		expect(getUserIdViolation(id)).toBeUndefined();
		expect(isValidUserId(id)).toBe(true);
		expect(() => assertValidUserId(id)).not.toThrow();
	});

	it.each([
		['empty', '', 'blank'],
		['whitespace-only', '   ', 'blank'],
		['tab and newline only', '\t\n', 'blank'],
		['Unicode whitespace only', '\u00a0\u2003\u3000', 'blank'],
		['lone high surrogate', 'user-\ud800', 'malformed-unicode'],
		['lone low surrogate', '\udc00user', 'malformed-unicode'],
		['undefined', undefined, 'not-a-string'],
		['null', null, 'not-a-string'],
		['number', 42, 'not-a-string']
	])('rejects %s', (_label, id, reason) => {
		expect(getUserIdViolation(id)).toBe(reason);
		expect(isValidUserId(id)).toBe(false);
		expect(() => assertValidUserId(id)).toThrow(InvalidUserIdError);
	});

	it('accepts exactly 493 ASCII bytes and rejects 494', () => {
		expect(isValidUserId('a'.repeat(493))).toBe(true);
		expect(getUserIdViolation('a'.repeat(494))).toBe('too-long');
	});

	it('measures bytes, not UTF-16 length, for multibyte characters', () => {
		// 2-byte characters: 246 × 2 = 492 bytes (+1 ASCII = 493), 247 × 2 = 494 bytes.
		const atLimit = 'é'.repeat(246) + 'a';
		expect(utf8ByteLength(atLimit)).toBe(493);
		expect(atLimit.length).toBe(247);
		expect(isValidUserId(atLimit)).toBe(true);
		expect(getUserIdViolation('é'.repeat(247))).toBe('too-long');

		// 3-byte characters: 164 × 3 = 492 bytes; one more is 495.
		expect(isValidUserId('€'.repeat(164))).toBe(true);
		expect(getUserIdViolation('€'.repeat(165))).toBe('too-long');
	});

	it('measures supplementary characters as 4 bytes although their JS length is 2', () => {
		// 123 × 4 = 492 bytes (length 246); +1 ASCII = 493; 124 × 4 = 496.
		const atLimit = '😀'.repeat(123) + 'a';
		expect(atLimit.length).toBe(247);
		expect(utf8ByteLength(atLimit)).toBe(493);
		expect(isValidUserId(atLimit)).toBe(true);
		expect(getUserIdViolation('😀'.repeat(124))).toBe('too-long');
		// A string whose JS length is below 493 can still exceed the byte limit.
		expect('😀'.repeat(124).length).toBeLessThan(493);
	});

	it('never includes the identity in the error message', () => {
		const secret = 'secret-subject-' + 'x'.repeat(600);
		try {
			assertValidUserId(secret);
			expect.unreachable();
		} catch (error) {
			expect(error).toBeInstanceOf(InvalidUserIdError);
			expect((error as Error).message).not.toContain('secret-subject');
			expect((error as InvalidUserIdError).reason).toBe('too-long');
		}
	});
});

describe('KV key construction', () => {
	it('keeps the existing key bytes for accepted identities', () => {
		expect(watchlistsKey('user-1')).toBe('user:user-1:watchlists');
		expect(targetPricesKey('user-1')).toBe('user:user-1:target-prices');
		expect(watchlistsKey(' Zoë:😀 ')).toBe('user: Zoë:😀 :watchlists');
	});

	it('generates keys of exactly 512 bytes (target prices) and 509 bytes (watchlists) for a maximum-length identity', () => {
		const id = 'a'.repeat(MAX_USER_ID_UTF8_BYTES);
		expect(utf8ByteLength(targetPricesKey(id))).toBe(512);
		expect(utf8ByteLength(watchlistsKey(id))).toBe(509);
	});

	it('keeps every key within 512 bytes for maximum-length multibyte identities', () => {
		for (const id of ['é'.repeat(246) + 'a', '€'.repeat(164) + 'a', '😀'.repeat(123) + 'a']) {
			expect(isValidUserId(id)).toBe(true);
			expect(utf8ByteLength(watchlistsKey(id))).toBeLessThanOrEqual(KV_MAX_KEY_BYTES);
			expect(utf8ByteLength(targetPricesKey(id))).toBeLessThanOrEqual(KV_MAX_KEY_BYTES);
		}
	});

	it.each(['', '   ', 'a'.repeat(494), '\ud800'])(
		'refuses to build a key for an invalid identity (%#)',
		(id) => {
			expect(() => watchlistsKey(id)).toThrow(InvalidUserIdError);
			expect(() => targetPricesKey(id)).toThrow(InvalidUserIdError);
		}
	);

	it('keeps case-sensitive and Unicode-distinct identities on distinct keys', () => {
		const ids = ['User', 'user', '\u00e9', 'e\u0301']; // composed vs decomposed stay distinct
		const keys = new Set(ids.map(watchlistsKey));
		expect(keys.size).toBe(ids.length);
	});

	it('cannot make one identity’s key equal another identity’s key across layouts', () => {
		// "x:target-prices" as a watchlists identity cannot reach x's target-prices key.
		expect(watchlistsKey('x:target-prices')).not.toBe(targetPricesKey('x'));
		expect(targetPricesKey('x:watchlists')).not.toBe(watchlistsKey('x'));
	});
});
