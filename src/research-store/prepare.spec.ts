import { describe, expect, it } from 'vitest';
import type {
	AppendReviewCommand,
	EditCurrentReviewCommand
} from '../lib/server/research/researchStoreContract';
import {
	prepareAppend,
	prepareEdit,
	prepareHistoryRequest,
	prepareSymbols,
	validateCanonicalSymbol
} from './prepare';

const generation = 'AbCdEfGhIjKlMnOpQrStUv';

const append = (overrides: Partial<AppendReviewCommand> = {}): AppendReviewCommand => ({
	symbol: 'AAPL',
	expectedGeneration: generation,
	retryKey: 'key-1',
	reviewId: 'rev-1',
	createdAt: '2026-01-01T00:00:00.000Z',
	draft: {
		reviewedAt: '2026-01-15',
		reviewType: 'EARNINGS',
		reportingPeriod: { fiscalYear: 2025, period: 'Q4' },
		thesisStatus: 'INTACT'
	},
	...overrides
});

const edit = (overrides: Partial<EditCurrentReviewCommand> = {}): EditCurrentReviewCommand => ({
	symbol: 'AAPL',
	reviewId: 'rev-1',
	expectedGeneration: generation,
	expectedSymbolRevision: 3,
	retryKey: 'edit-1',
	draft: {
		reviewedAt: '2026-01-15',
		reviewType: 'EVENT_DRIVEN',
		thesisStatus: 'AT_RISK',
		reviewFrequency: null,
		nextReviewPeriodOverride: null
	},
	...overrides
});

describe('canonical symbols (never normalized by the store)', () => {
	it.each(['aapl', ' AAPL', 'AAPL ', '', 'A'.repeat(21), 'AA..PL', 'AAPL;DROP', 5, undefined])(
		'rejects %j',
		(symbol) => {
			expect(validateCanonicalSymbol(symbol)).toEqual({ field: 'symbol', code: 'INVALID_SYMBOL' });
		}
	);
	it.each(['AAPL', 'BRK-B', '0700.HK', 'SAP.DE'])('accepts %s', (symbol) => {
		expect(validateCanonicalSymbol(symbol)).toBeUndefined();
	});
});

describe('prepareSymbols', () => {
	it('dedupes in first-seen order and accepts exactly 1,000 symbols', () => {
		expect(prepareSymbols(['MSFT', 'AAPL', 'MSFT'])).toEqual({ ok: true, value: ['MSFT', 'AAPL'] });
		const thousand = Array.from({ length: 1000 }, (_, index) => `S${index}`);
		expect(prepareSymbols(thousand).ok).toBe(true);
		expect(prepareSymbols([...thousand, 'EXTRA'])).toEqual({
			ok: false,
			errors: [{ field: 'symbols', code: 'TOO_MANY_SYMBOLS' }]
		});
	});
	it('rejects non-arrays and invalid members with their index', () => {
		expect(prepareSymbols('AAPL')).toMatchObject({ ok: false });
		expect(prepareSymbols(['AAPL', 'bad'])).toEqual({
			ok: false,
			errors: [{ field: 'symbols[1]', code: 'INVALID_SYMBOL' }]
		});
	});
});

describe('prepareHistoryRequest', () => {
	it('defaults the limit to 20 and keeps a cursor untouched', () => {
		expect(prepareHistoryRequest({ symbol: 'AAPL' })).toEqual({
			ok: true,
			value: { symbol: 'AAPL', limit: 20 }
		});
		expect(prepareHistoryRequest({ symbol: 'AAPL', limit: 25, cursor: 'opaque' })).toEqual({
			ok: true,
			value: { symbol: 'AAPL', limit: 25, cursor: 'opaque' }
		});
	});
	it.each([0, 26, -1, 1.5, '5', null, Number.NaN])('rejects limit %j', (limit) => {
		expect(prepareHistoryRequest({ symbol: 'AAPL', limit })).toMatchObject({
			ok: false,
			errors: [{ field: 'limit', code: 'INVALID_LIMIT' }]
		});
	});
	it('rejects a non-object request and a non-string cursor', () => {
		expect(prepareHistoryRequest(null).ok).toBe(false);
		expect(prepareHistoryRequest({ symbol: 'AAPL', cursor: 3 }).ok).toBe(false);
	});
});

describe('prepareAppend', () => {
	it('hashes the validated intent without server-generated values', async () => {
		const one = await prepareAppend(append());
		const other = await prepareAppend(
			append({ reviewId: 'another', createdAt: '2027-01-01T00:00:00.000Z' })
		);
		if (!one.ok || !other.ok) throw new Error('expected valid commands');
		expect(one.value.requestHash).toMatch(/^[0-9a-f]{64}$/);
		expect(other.value.requestHash).toBe(one.value.requestHash);
		expect(one.value.reviewId).toBe('rev-1');
	});

	it('changes the hash when the intent or a precondition changes', async () => {
		const hashes = new Set<string>();
		for (const command of [
			append(),
			append({ expectedSymbolRevision: 0 }),
			append({ expectedSymbolRevision: 2 }),
			append({ symbol: 'MSFT' }),
			append({ draft: { ...append().draft, comment: 'different' } }),
			append({ draft: { ...append().draft, reviewFrequency: null } })
		]) {
			const prepared = await prepareAppend(command);
			if (!prepared.ok) throw new Error('expected valid');
			hashes.add(prepared.value.requestHash);
		}
		expect(hashes.size).toBe(6);
	});

	it('normalizes through the shared validators (CRLF, trimming) before hashing', async () => {
		const crlf = await prepareAppend(
			append({
				draft: { ...append().draft, comment: 'a\r\nb', reassessmentTriggers: ' c\r\nd ' }
			})
		);
		const lf = await prepareAppend(
			append({ draft: { ...append().draft, comment: 'a\nb', reassessmentTriggers: 'c\nd' } })
		);
		if (!crlf.ok || !lf.ok) throw new Error('expected valid');
		expect(crlf.value.draft.comment).toBe('a\nb');
		expect(crlf.value.draft.reassessmentTriggers).toBe('c\nd');
		expect(crlf.value.requestHash).toBe(lf.value.requestHash);
	});

	it('ignores a legacy Source link from an older caller: same draft, same hash', async () => {
		const command = append();
		const legacy = await prepareAppend({
			...command,
			draft: { ...command.draft, sourceUrl: 'https://example.com/report' }
		});
		const current = await prepareAppend(command);
		if (!legacy.ok || !current.ok) throw new Error('expected valid');
		expect(legacy.value.draft).not.toHaveProperty('sourceUrl');
		expect(legacy.value.requestHash).toBe(current.value.requestHash);
	});

	it('collects every structural and domain error and rejects malformed commands', async () => {
		for (const command of [null, undefined, 'x', [], 7]) {
			expect(await prepareAppend(command)).toEqual({
				ok: false,
				errors: [{ field: 'command', code: 'INVALID_COMMAND' }]
			});
		}
		const bad = await prepareAppend(
			append({
				symbol: 'aapl',
				expectedGeneration: 'short',
				retryKey: 'bad key',
				reviewId: '',
				createdAt: 'yesterday',
				expectedSymbolRevision: -1,
				draft: { reviewedAt: 'nope' } as never
			})
		);
		expect(bad.ok).toBe(false);
		if (bad.ok) return;
		const codes = new Set(bad.errors.map((error) => `${error.field}:${error.code}`));
		for (const expected of [
			'symbol:INVALID_SYMBOL',
			'expectedGeneration:INVALID_GENERATION',
			'retryKey:INVALID_RETRY_KEY',
			'expectedSymbolRevision:INVALID_REVISION',
			'createdAt:INVALID_CREATED_AT',
			'reviewedAt:INVALID_DATE'
		]) {
			expect(codes).toContain(expected);
		}
	});
});

describe('prepareEdit', () => {
	it('requires the symbol revision and explicit frequency and override intent', async () => {
		const prepared = await prepareEdit(edit());
		expect(prepared.ok).toBe(true);
		const missingRevision = await prepareEdit({ ...edit(), expectedSymbolRevision: undefined });
		expect(missingRevision).toMatchObject({
			ok: false,
			errors: expect.arrayContaining([
				{ field: 'expectedSymbolRevision', code: 'INVALID_REVISION' }
			])
		});
		const draft: Record<string, unknown> = { ...edit().draft };
		delete draft.reviewFrequency;
		delete draft.nextReviewPeriodOverride;
		const omitted = await prepareEdit({ ...edit(), draft });
		expect(omitted).toMatchObject({
			ok: false,
			errors: expect.arrayContaining([
				{ field: 'reviewFrequency', code: 'REQUIRED' },
				{ field: 'nextReviewPeriodOverride', code: 'REQUIRED' }
			])
		});
	});

	it('includes the target review in the intent', async () => {
		const a = await prepareEdit(edit({ reviewId: 'rev-1' }));
		const b = await prepareEdit(edit({ reviewId: 'rev-2' }));
		const c = await prepareEdit(edit({ expectedSymbolRevision: 4 }));
		if (!a.ok || !b.ok || !c.ok) throw new Error('expected valid');
		expect(new Set([a.value.requestHash, b.value.requestHash, c.value.requestHash]).size).toBe(3);
	});
});
