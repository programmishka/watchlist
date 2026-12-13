import { describe, expect, it } from 'vitest';
import {
	applyDetail,
	applySummariesResponse,
	emptyMap,
	mapWith,
	mapWithout,
	sameSymbols,
	type SymbolRecord
} from './researchState';
import { membershipKey } from './researchWorkspace.svelte';
import { safeHttpUrl, valuationContextFor } from './researchPresentation';
import {
	assessedDetail,
	assessedEntry,
	notAssessedEntry,
	summariesResponse,
	summary,
	unassessedDetail
} from './researchTestFixtures';

const assessed = (revision: number): SymbolRecord => ({
	kind: 'assessed',
	symbolRevision: revision,
	summary: summary('AAPL')
});

describe('immutable map helpers', () => {
	it('never mutate their input', () => {
		const original = emptyMap<string, number>();
		const added = mapWith(original, 'a', 1);
		expect(original.size).toBe(0);
		expect(mapWithout(added, 'a').size).toBe(0);
		expect(added.size).toBe(1);
	});
	it('compares symbol lists in order', () => {
		expect(sameSymbols(['A', 'B'], ['A', 'B'])).toBe(true);
		expect(sameSymbols(['A', 'B'], ['B', 'A'])).toBe(false);
		expect(sameSymbols(['A'], ['A', 'B'])).toBe(false);
	});
});

describe('applySummariesResponse', () => {
	it('replaces a record only by an answer that is not older', () => {
		const records = new Map([['AAPL', assessed(9)]]);
		const older = applySummariesResponse(
			records,
			summariesResponse('wl', [assessedEntry('AAPL', 4, { thesisStatus: 'AT_RISK' })])
		);
		expect(older.records.get('AAPL')).toMatchObject({ symbolRevision: 9 });

		const newer = applySummariesResponse(
			records,
			summariesResponse('wl', [assessedEntry('AAPL', 10, { thesisStatus: 'AT_RISK' })])
		);
		expect(newer.records.get('AAPL')).toMatchObject({
			symbolRevision: 10,
			summary: { thesisStatus: 'AT_RISK' }
		});
	});

	it('never lets confirmed absence replace a confirmed assessment, and keeps coverage exact', () => {
		const records = new Map([['AAPL', assessed(3)]]);
		const result = applySummariesResponse(
			records,
			summariesResponse('wl', [
				notAssessedEntry('AAPL'),
				notAssessedEntry('MSFT'),
				{ status: 'UNAVAILABLE', symbol: 'bad', reason: 'INVALID_SYMBOL' }
			])
		);
		expect(result.records.get('AAPL')?.kind).toBe('assessed');
		expect(result.records.get('MSFT')?.kind).toBe('unassessed');
		expect([...result.coverage.keys()]).toEqual(['AAPL', 'MSFT', 'bad']);
		expect(result.coverage.get('bad')).toEqual({});
	});
});

describe('applyDetail', () => {
	it('discards an older detail and accepts an equal or newer one', () => {
		const records = new Map([['AAPL', assessed(5)]]);
		expect(
			applyDetail(records, 'AAPL', assessedDetail('AAPL', { symbolRevision: 4 }))
		).toBeUndefined();
		expect(applyDetail(records, 'AAPL', unassessedDetail('AAPL'))).toBeUndefined();
		expect(
			applyDetail(records, 'AAPL', assessedDetail('AAPL', { symbolRevision: 5 }))
		).toBeDefined();
		expect(
			applyDetail(records, 'AAPL', assessedDetail('AAPL', { symbolRevision: 6 }))
		).toBeDefined();
		expect(applyDetail(emptyMap(), 'MSFT', unassessedDetail('MSFT'))?.get('MSFT')).toEqual({
			kind: 'unassessed'
		});
	});
});

describe('page-facing helpers', () => {
	it('builds a stable membership key that ignores everything but the Watchlist and its stocks', () => {
		expect(membershipKey(undefined)).toBeUndefined();
		expect(membershipKey({ watchlistId: 'w', symbols: ['A', 'B'] })).toBe(
			membershipKey({ watchlistId: 'w', symbols: ['A', 'B'] })
		);
		expect(membershipKey({ watchlistId: 'w', symbols: ['A', 'B'] })).not.toBe(
			membershipKey({ watchlistId: 'w', symbols: ['A'] })
		);
		expect(membershipKey({ watchlistId: 'w', symbols: ['A'] })).not.toBe(
			membershipKey({ watchlistId: 'v', symbols: ['A'] })
		);
	});

	it('copies read-only Valuation context by canonical symbol, including the allocation amount', () => {
		const stocks = [
			{ symbol: 'aapl', name: 'Apple', price: 1, currency: 'USD', targetPrice: 2, dividendYield: 0 }
		];
		const allocations = new Map([['aapl', { symbol: 'aapl', factor: 1, savingsAmount: 40 }]]);
		expect(valuationContextFor(stocks, 'AAPL', allocations)).toEqual({
			name: 'Apple',
			price: 1,
			currency: 'USD',
			targetPrice: 2,
			distanceToTarget: undefined,
			savingsAmount: 40
		});
		expect(valuationContextFor(stocks, 'MSFT', allocations)).toBeUndefined();
		expect(valuationContextFor(undefined, 'AAPL', undefined)).toBeUndefined();
	});

	it('links only absolute http and https addresses', () => {
		expect(safeHttpUrl('https://example.com/a')).toBe('https://example.com/a');
		expect(safeHttpUrl('javascript:alert(1)')).toBeUndefined();
		expect(safeHttpUrl('data:text/html,x')).toBeUndefined();
		expect(safeHttpUrl('/relative')).toBeUndefined();
		expect(safeHttpUrl(undefined)).toBeUndefined();
	});
});
