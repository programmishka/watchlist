import { describe, expect, it } from 'vitest';
import { appendOk, freshUser, generationOf, ok, storeFor } from './support';

describe('storage Worker smoke', () => {
	it('creates the schema, reports a confirmed empty state and accepts a first append', async () => {
		const store = storeFor(freshUser());
		const empty = ok(await store.getDetail('AAPL'));
		expect(empty).toMatchObject({
			assessed: false,
			symbol: 'AAPL',
			symbolRevision: 0,
			revision: 0
		});
		const generation = await generationOf(store);
		expect(generation).toMatch(/^[A-Za-z0-9_-]{22}$/);
		const result = await appendOk(store, generation);
		expect(result.replayed).toBe(false);
		expect(result.detail.summary.reviewCount).toBe(1);
		expect(result.detail.revision).toBe(1);
		expect(result.detail.symbolRevision).toBe(1);
	});
});
