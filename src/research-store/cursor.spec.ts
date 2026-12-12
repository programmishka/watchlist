import { describe, expect, it } from 'vitest';
import { MAX_HISTORY_CURSOR_LENGTH } from '../lib/server/research/researchStoreContract';
import { decodeHistoryCursor, encodeHistoryCursor, type HistoryCursor } from './cursor';

const sample: HistoryCursor = {
	generation: 'AbCdEfGhIjKlMnOpQrStUv',
	symbol: 'BRK-B',
	symbolRevision: 42,
	reviewedAt: '2026-05-04',
	createdAt: '2026-05-04T10:20:30.123Z',
	id: 'review_01-A'
};

describe('history cursor codec', () => {
	it('round-trips and has a readable, stable wire form', () => {
		const encoded = encodeHistoryCursor(sample);
		expect(encoded).toBe(
			'1~AbCdEfGhIjKlMnOpQrStUv~BRK-B~42~2026-05-04~2026-05-04T10:20:30.123Z~review_01-A'
		);
		expect(decodeHistoryCursor(encoded)).toEqual(sample);
	});

	it('stays within the 256-character bound for the worst legal values', () => {
		const worst: HistoryCursor = {
			generation: 'g'.repeat(64),
			symbol: 'ABCDEFGHIJ.KLMNOPQRS', // 20 characters
			symbolRevision: Number.MAX_SAFE_INTEGER,
			reviewedAt: '2100-12-31',
			createdAt: '2100-12-31T23:59:59.999Z',
			id: 'i'.repeat(64)
		};
		const encoded = encodeHistoryCursor(worst);
		expect(encoded.length).toBe(205);
		expect(encoded.length).toBeLessThanOrEqual(MAX_HISTORY_CURSOR_LENGTH);
		expect(decodeHistoryCursor(encoded)).toEqual(worst);
	});

	it.each([
		['non-string', 5],
		['undefined', undefined],
		['empty', ''],
		['too long', '1~' + 'a'.repeat(MAX_HISTORY_CURSOR_LENGTH)],
		['another version', encodeHistoryCursor(sample).replace(/^1/, '2')],
		['too few parts', '1~AbCdEfGhIjKlMnOpQrStUv~AAPL~1~2026-01-01'],
		['extra part', encodeHistoryCursor(sample) + '~x'],
		['short generation', encodeHistoryCursor({ ...sample, generation: 'short' })],
		[
			'bad generation characters',
			encodeHistoryCursor({ ...sample, generation: 'a'.repeat(21) + '!' })
		],
		['lowercase symbol', encodeHistoryCursor({ ...sample, symbol: 'aapl' })],
		['over-long symbol', encodeHistoryCursor({ ...sample, symbol: 'A'.repeat(21) })],
		['negative revision', encodeHistoryCursor(sample).replace('~42~', '~-1~')],
		['leading zero revision', encodeHistoryCursor(sample).replace('~42~', '~042~')],
		['non-numeric revision', encodeHistoryCursor(sample).replace('~42~', '~4x~')],
		['unsafe revision', encodeHistoryCursor(sample).replace('~42~', '~9999999999999999~')],
		['impossible date', encodeHistoryCursor({ ...sample, reviewedAt: '2026-02-30' })],
		[
			'non-canonical createdAt',
			encodeHistoryCursor({ ...sample, createdAt: '2026-05-04 10:20:30' })
		],
		['id with a delimiter', encodeHistoryCursor({ ...sample, id: 'bad~id' })],
		['id with a quote', encodeHistoryCursor({ ...sample, id: "x'; DROP TABLE review; --" })],
		['control character', encodeHistoryCursor(sample) + '\n']
	])('rejects %s', (_label, value) => {
		expect(decodeHistoryCursor(value)).toBeUndefined();
	});
});
