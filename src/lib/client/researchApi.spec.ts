import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	appendResearchReview,
	editResearchReview,
	isAmbiguousMutationFailure,
	loadResearchDetail,
	loadResearchHistory,
	loadResearchSummaries,
	ResearchApiError
} from './researchApi';
import {
	assessedDetail,
	historyResponse,
	mutationResponse,
	review,
	summariesResponse,
	unassessedDetail
} from './researchTestFixtures';
import type { AppendResearchReviewRequest, EditResearchReviewRequest } from '../shared/researchApi';

function jsonResponse(status: number, body: unknown): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json' }
	});
}

beforeEach(() => {
	vi.stubGlobal('fetch', vi.fn());
});

afterEach(() => {
	vi.unstubAllGlobals();
});

const appendRequest: AppendResearchReviewRequest = {
	retryKey: 'key-1',
	expectedGeneration: 'gen-A-aaaaaaaaaaaaaaaa',
	expectedSymbolRevision: 0,
	reviewedAt: '2026-12-01',
	reviewType: 'EARNINGS',
	reportingPeriod: { fiscalYear: 2026, period: 'Q3' },
	thesisStatus: 'INTACT',
	reviewFrequency: null
};

describe('reads', () => {
	it('GETs the batch summaries of one Watchlist with an encoded ID', async () => {
		const body = summariesResponse('wl/1', []);
		vi.mocked(fetch).mockResolvedValue(jsonResponse(200, body));

		await expect(loadResearchSummaries('wl/1')).resolves.toEqual(body);
		expect(fetch).toHaveBeenCalledWith('/api/watchlists/wl%2F1/research-summaries', undefined);
	});

	it('GETs the detail of a symbol, both assessed and confirmed absence', async () => {
		vi.mocked(fetch)
			.mockResolvedValueOnce(jsonResponse(200, assessedDetail('BRK-B')))
			.mockResolvedValueOnce(jsonResponse(200, unassessedDetail('SAP.DE')));

		expect((await loadResearchDetail('BRK-B')).assessed).toBe(true);
		expect((await loadResearchDetail('SAP.DE')).assessed).toBe(false);
		expect(vi.mocked(fetch).mock.calls[0][0]).toBe('/api/research/BRK-B');
	});
});

describe('history reads (TASK-053)', () => {
	it('GETs the first page without a query: the server default page size applies', async () => {
		const body = historyResponse('BRK-B', [review({ id: 'a' })], { nextCursor: '1~abc' });
		vi.mocked(fetch).mockResolvedValue(jsonResponse(200, body));

		await expect(loadResearchHistory('BRK-B')).resolves.toEqual(body);

		expect(fetch).toHaveBeenCalledWith('/api/research/BRK-B/reviews', undefined);
	});

	it('forwards the opaque cursor unchanged: URL-encoded for transport, never reinterpreted', async () => {
		const cursor = '1~Q8rY+/=&x y?#%é';
		vi.mocked(fetch).mockResolvedValue(jsonResponse(200, historyResponse('AAPL', [])));

		await loadResearchHistory('AAPL', cursor);

		const url = String(vi.mocked(fetch).mock.calls[0][0]);
		expect(url).toBe(`/api/research/AAPL/reviews?cursor=${encodeURIComponent(cursor)}`);
		// What the server's query parser recovers is exactly what was sent.
		expect(new URL(url, 'http://localhost').searchParams.get('cursor')).toBe(cursor);
		expect(url).not.toContain('limit');
	});

	it('sends no cursor parameter at all for the first page, even for an empty-looking value', async () => {
		vi.mocked(fetch).mockResolvedValue(jsonResponse(200, historyResponse('AAPL', [])));
		await loadResearchHistory('AAPL', undefined);
		expect(String(vi.mocked(fetch).mock.calls[0][0])).not.toContain('?');
	});

	it('returns an empty page, a changed marker and the version exactly as supplied', async () => {
		const changed = historyResponse('AAPL', [], { historyChanged: true, symbolRevision: 9 });
		vi.mocked(fetch).mockResolvedValue(jsonResponse(200, changed));

		const result = await loadResearchHistory('AAPL', 'c');

		expect(result.historyChanged).toBe(true);
		expect(result.reviews).toEqual([]);
		expect(result.nextCursor).toBeUndefined();
		expect(result.version.symbolRevision).toBe(9);
	});

	it('preserves the status, code and details of the history errors', async () => {
		const details = { current: { generation: 'gen-B-bbbbbbbbbbbbbbbb', revision: 9 } };
		vi.mocked(fetch)
			.mockResolvedValueOnce(
				jsonResponse(409, { error: { code: 'RESEARCH_CONFLICT', message: 'x', details } })
			)
			.mockResolvedValueOnce(
				jsonResponse(400, { error: { code: 'INVALID_CURSOR', message: 'x' } })
			);

		const conflict = await loadResearchHistory('AAPL', 'c').catch((reason) => reason);
		const cursor = await loadResearchHistory('AAPL', 'c').catch((reason) => reason);

		expect(conflict).toMatchObject({ code: 'RESEARCH_CONFLICT', status: 409, details });
		expect(cursor).toMatchObject({ code: 'INVALID_CURSOR', status: 400 });
	});

	it.each([
		['a missing review list', { ...historyResponse('AAPL', []), reviews: undefined }],
		['a missing changed marker', { ...historyResponse('AAPL', []), historyChanged: undefined }],
		[
			'a version without a symbol revision',
			{ ...historyResponse('AAPL', []), version: { generation: 'g', revision: 1 } }
		],
		['a non-string cursor', { ...historyResponse('AAPL', []), nextCursor: 12 }],
		[
			'a review without an identity',
			historyResponse('AAPL', [{ ...review(), id: undefined } as never])
		],
		[
			'a review with an unknown thesis status',
			historyResponse('AAPL', [{ ...review(), thesisStatus: 'GREAT' } as never])
		],
		[
			'a review with an unknown type',
			historyResponse('AAPL', [{ ...review(), reviewType: 'OTHER' } as never])
		]
	])('refuses a successful response with %s', async (_name, body) => {
		vi.mocked(fetch).mockResolvedValue(jsonResponse(200, body));
		const error = await loadResearchHistory('AAPL').catch((reason) => reason);
		expect(error).toMatchObject({ code: 'INVALID_RESPONSE' });
	});

	it('maps a failed fetch to NETWORK_ERROR', async () => {
		vi.mocked(fetch).mockRejectedValue(new TypeError('Failed to fetch'));
		const error = await loadResearchHistory('AAPL').catch((reason) => reason);
		expect(error).toMatchObject({ code: 'NETWORK_ERROR', status: 0 });
	});
});

describe('mutations', () => {
	it('POSTs the append request body verbatim, keeping an explicit null', async () => {
		vi.mocked(fetch).mockResolvedValue(jsonResponse(201, mutationResponse(assessedDetail('AAPL'))));

		await appendResearchReview('AAPL', appendRequest);

		const [url, init] = vi.mocked(fetch).mock.calls[0];
		expect(url).toBe('/api/research/AAPL/reviews');
		expect(init?.method).toBe('POST');
		const sent = JSON.parse(String(init?.body)) as Record<string, unknown>;
		expect(sent).toEqual(appendRequest);
		expect(sent.reviewFrequency).toBeNull();
		expect('nextReviewPeriodOverride' in sent).toBe(false);
	});

	it('PUTs the correction to the review resource', async () => {
		vi.mocked(fetch).mockResolvedValue(jsonResponse(200, mutationResponse(assessedDetail('AAPL'))));
		const request = {
			...appendRequest,
			expectedSymbolRevision: 5,
			reviewFrequency: null,
			nextReviewPeriodOverride: null
		} as EditResearchReviewRequest;

		const result = await editResearchReview('AAPL', 'rev 1', request);

		expect(vi.mocked(fetch).mock.calls[0][0]).toBe('/api/research/AAPL/reviews/rev%201');
		expect(vi.mocked(fetch).mock.calls[0][1]?.method).toBe('PUT');
		expect(result.replayed).toBe(false);
	});

	it('reports a replay as a normal result', async () => {
		vi.mocked(fetch).mockResolvedValue(
			jsonResponse(200, mutationResponse(assessedDetail('AAPL'), { replayed: true }))
		);
		await expect(appendResearchReview('AAPL', appendRequest)).resolves.toMatchObject({
			replayed: true
		});
	});
});

describe('errors', () => {
	it('preserves code, status and typed details', async () => {
		const details = {
			current: { generation: 'gen-B-bbbbbbbbbbbbbbbb', revision: 9, symbolRevision: 2 }
		};
		vi.mocked(fetch).mockResolvedValue(
			jsonResponse(409, { error: { code: 'RESEARCH_CONFLICT', message: 'x', details } })
		);

		const error = await appendResearchReview('AAPL', appendRequest).catch((reason) => reason);

		expect(error).toBeInstanceOf(ResearchApiError);
		expect(error).toMatchObject({ code: 'RESEARCH_CONFLICT', status: 409, details });
	});

	it('preserves structured field reasons of a validation rejection', async () => {
		const details = { fields: [{ field: 'reviewedAt', reason: 'DATE_IN_FUTURE' }] };
		vi.mocked(fetch).mockResolvedValue(
			jsonResponse(400, { error: { code: 'INVALID_RESEARCH_REVIEW', message: 'x', details } })
		);

		const error = await appendResearchReview('AAPL', appendRequest).catch((reason) => reason);

		expect(error.details).toEqual(details);
	});

	it('maps a failed fetch to NETWORK_ERROR with status 0', async () => {
		vi.mocked(fetch).mockRejectedValue(new TypeError('Failed to fetch'));
		const error = await loadResearchDetail('AAPL').catch((reason) => reason);
		expect(error).toMatchObject({ code: 'NETWORK_ERROR', status: 0 });
	});

	it('maps an unparsable error body to UNKNOWN_ERROR', async () => {
		vi.mocked(fetch).mockResolvedValue(new Response('<html>', { status: 502 }));
		const error = await loadResearchDetail('AAPL').catch((reason) => reason);
		expect(error).toMatchObject({ code: 'UNKNOWN_ERROR', status: 502 });
	});

	it.each([
		['not JSON', new Response('nope', { status: 200 })],
		['null', jsonResponse(200, null)],
		['an array', jsonResponse(200, [])],
		['a detail without a version', jsonResponse(200, { assessed: false, symbol: 'AAPL' })],
		[
			'an assessed detail without a current review',
			jsonResponse(200, { ...assessedDetail('AAPL'), currentReview: undefined })
		]
	])('refuses a successful response that is %s', async (_name, response) => {
		vi.mocked(fetch).mockResolvedValue(response);
		const error = await loadResearchDetail('AAPL').catch((reason) => reason);
		expect(error).toMatchObject({ code: 'INVALID_RESPONSE' });
	});

	it('refuses a mutation response that lacks the authoritative detail', async () => {
		vi.mocked(fetch).mockResolvedValue(jsonResponse(201, { replayed: false, review: { id: 'r' } }));
		const error = await appendResearchReview('AAPL', appendRequest).catch((reason) => reason);
		expect(error.code).toBe('INVALID_RESPONSE');
	});
});

describe('isAmbiguousMutationFailure', () => {
	it.each([
		['NETWORK_ERROR', 0, true],
		['INVALID_RESPONSE', 201, true],
		['PERSISTENCE_ERROR', 500, true],
		['INTERNAL_ERROR', 500, true],
		['UNKNOWN_ERROR', 502, true],
		['UNKNOWN_ERROR', 503, true],
		['UNKNOWN_ERROR', 429, true],
		['INVALID_RESEARCH_REVIEW', 400, false],
		['UNAUTHENTICATED', 401, false],
		['RESEARCH_REVIEW_NOT_FOUND', 404, false],
		['RESEARCH_CONFLICT', 409, false],
		['RESEARCH_RETRY_KEY_REUSED', 409, false],
		['PAYLOAD_TOO_LARGE', 413, false]
	])('%s (%i) -> ambiguous %s', (code, status, expected) => {
		expect(isAmbiguousMutationFailure(new ResearchApiError(code, 'm', status))).toBe(expected);
	});
});
