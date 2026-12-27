import { withEnv } from 'cloudflare:workers';
import { runInDurableObject } from 'cloudflare:test';
import { describe, expect, it, vi } from 'vitest';
import type { ApiErrorResponse } from '../../src/lib/server/api/ApiError';
import { renewGeneration } from '../../src/research-store/generation';
import type {
	AppendResearchReviewRequest,
	EditResearchReviewRequest,
	ResearchAssessedDetailDto,
	ResearchDetailResponse,
	ResearchHistoryResponse,
	ResearchMutationResponse,
	ResearchSummariesResponse
} from '../../src/lib/shared/researchApi';
import type { AppendReviewDraft, EditCurrentReviewDraft } from '../../src/lib/shared/research';
import {
	previewAppendReview,
	previewCurrentReviewCorrection,
	previewFirstReview
} from '../../src/lib/shared/researchPreview';
import { GET as summariesGet } from '../../src/routes/api/watchlists/[watchlistId]/research-summaries/+server';
import { GET as detailGet } from '../../src/routes/api/research/[symbol]/+server';
import {
	GET as historyGet,
	POST as reviewPost
} from '../../src/routes/api/research/[symbol]/reviews/+server';
import { PUT as reviewPut } from '../../src/routes/api/research/[symbol]/reviews/[reviewId]/+server';
import { freshUser, namespaces, storeFor } from './support';

/**
 * HTTP-to-storage integration (TASK-050): the real `+server.ts` handlers, the
 * real application services, the real repository adapter and a real
 * SQLite-backed Durable Object under `workerd`. Authentication is the only
 * thing not exercised (the hook runs before the route; its production path is
 * unit-tested): the tests inject `locals.user` exactly as the hook would.
 * Identities are synthetic and local; no remote call is made.
 */

type Handler = (event: unknown) => Promise<Response>;

class FakeWatchlistKv {
	private readonly documents = new Map<string, string>();
	async get(key: string) {
		return this.documents.get(key) ?? null;
	}
	async put(key: string, value: string) {
		this.documents.set(key, value);
	}
	seed(userId: string, watchlistId: string, symbols: string[]) {
		this.documents.set(
			`user:${userId}:watchlists`,
			JSON.stringify({
				activeWatchlistId: watchlistId,
				watchlists: [{ id: watchlistId, name: 'Main', symbols }]
			})
		);
	}
}

const kv = new FakeWatchlistKv();

function client(userId: string) {
	const bindings = { WATCHLIST_KV: kv, RESEARCH_STORE: namespaces.RESEARCH_STORE };
	const base = { locals: { user: { id: userId } } };
	const url = (path: string) => new URL(`https://example.test${path}`);
	const body = (method: string, payload: unknown) =>
		new Request('https://example.test', {
			method,
			body: typeof payload === 'string' ? payload : JSON.stringify(payload)
		});
	const call = async <T>(handler: Handler, event: Record<string, unknown>) => {
		// Bindings come from `cloudflare:workers` (TASK-067); workerd's `withEnv` scopes them to this call.
		const response = (await withEnv(bindings, () =>
			handler({ ...base, request: new Request('https://example.test'), ...event })
		)) as Response;
		return { status: response.status, body: (await response.json()) as T, response };
	};
	return {
		summaries: (watchlistId: string) =>
			call<ResearchSummariesResponse & ApiErrorResponse>(summariesGet as never, {
				params: { watchlistId }
			}),
		detail: (symbol: string) =>
			call<ResearchDetailResponse & ApiErrorResponse>(detailGet as never, { params: { symbol } }),
		history: (symbol: string, query = '') =>
			call<ResearchHistoryResponse & ApiErrorResponse>(historyGet as never, {
				params: { symbol },
				url: url(`/?${query}`)
			}),
		append: (symbol: string, payload: unknown) =>
			call<ResearchMutationResponse & ApiErrorResponse>(reviewPost as never, {
				params: { symbol },
				request: body('POST', payload)
			}),
		edit: (symbol: string, reviewId: string, payload: unknown) =>
			call<ResearchMutationResponse & ApiErrorResponse>(reviewPut as never, {
				params: { symbol, reviewId },
				request: body('PUT', payload)
			})
	};
}

let keyCounter = 0;
const key = () => `it-key-${Date.now()}-${keyCounter++}`;
const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (days: number) =>
	new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

function appendRequest(
	generation: string,
	overrides: Partial<AppendReviewDraft> & {
		retryKey?: string;
		expectedSymbolRevision?: number;
	} = {}
): AppendResearchReviewRequest {
	return {
		retryKey: key(),
		expectedGeneration: generation,
		reviewedAt: daysAgo(30),
		reviewType: 'EARNINGS',
		reportingPeriod: { fiscalYear: 2025, period: 'Q4' },
		thesisStatus: 'INTACT',
		reviewFrequency: 'QUARTERLY',
		...overrides
	};
}

function editRequest(
	detail: ResearchAssessedDetailDto,
	overrides: Partial<EditCurrentReviewDraft> & {
		retryKey?: string;
		expectedSymbolRevision?: number;
	} = {}
): EditResearchReviewRequest {
	const review = detail.currentReview;
	return {
		retryKey: key(),
		expectedGeneration: detail.version.generation,
		expectedSymbolRevision: detail.version.symbolRevision,
		reviewedAt: review.reviewedAt,
		reviewType: review.reviewType,
		...(review.reportingPeriod && { reportingPeriod: review.reportingPeriod }),
		thesisStatus: review.thesisStatus,
		reviewFrequency: review.reviewFrequency ?? null,
		nextReviewPeriodOverride: review.nextReviewPeriodOverride ?? null,
		...(review.monitoringFocus && { monitoringFocus: review.monitoringFocus }),
		...(review.comment && { comment: review.comment }),
		...(review.reassessmentTriggers && { reassessmentTriggers: review.reassessmentTriggers }),
		...overrides
	};
}

const assessed = (detail: ResearchDetailResponse): ResearchAssessedDetailDto => {
	expect(detail.assessed).toBe(true);
	return detail as ResearchAssessedDetailDto;
};

describe('Research HTTP API over real storage: read, append, replay, conflict, edit', () => {
	it('walks the whole life cycle with consistent version propagation', async () => {
		const user = freshUser('api-flow');
		const api = client(user);
		kv.seed(user, 'wl-1', ['AAPL', 'MSFT']);

		// Confirmed absence: 200 with the version needed for a first append.
		const empty = await api.detail('aapl');
		expect(empty.status).toBe(200);
		expect(empty.body).toMatchObject({
			assessed: false,
			symbol: 'AAPL',
			version: { revision: 0, symbolRevision: 0 }
		});
		const generation = empty.body.version.generation;

		const summariesBefore = await api.summaries('wl-1');
		expect(summariesBefore.body.entries.map((entry) => entry.status)).toEqual([
			'NOT_ASSESSED',
			'NOT_ASSESSED'
		]);
		expect(summariesBefore.body.version).toEqual({ generation, revision: 0 });

		const emptyHistory = await api.history('AAPL');
		expect(emptyHistory.status).toBe(200);
		expect(emptyHistory.body).toMatchObject({ historyChanged: false, reviews: [] });
		expect('nextCursor' in emptyHistory.body).toBe(false);

		// Append: 201, server-generated identity and instant.
		const retryKey = key();
		const created = await api.append(
			'AAPL',
			appendRequest(generation, { retryKey, comment: 'first' })
		);
		expect(created.status).toBe(201);
		expect(created.body.replayed).toBe(false);
		expect(created.body.review.id).toMatch(/^[0-9a-f-]{36}$/);
		expect(created.body.detail.version).toEqual({ generation, revision: 1, symbolRevision: 1 });
		expect(created.body.detail.summary).toMatchObject({ reviewCount: 1, symbol: 'AAPL' });

		// The mutation result equals a subsequent authoritative read (no combination of unrelated reads).
		const afterCreate = assessed((await api.detail('AAPL')).body);
		expect(afterCreate).toEqual(created.body.detail);

		// Lost response: the identical request replays — 200, no new revision, current state.
		const replay = await api.append(
			'AAPL',
			appendRequest(generation, { retryKey, comment: 'first' })
		);
		expect(replay.status).toBe(200);
		expect(replay.body.replayed).toBe(true);
		expect(replay.body.review.id).toBe(created.body.review.id);
		expect(replay.body.detail.version.revision).toBe(1);

		// The same key with another intent is refused and writes nothing.
		const reused = await api.append(
			'AAPL',
			appendRequest(generation, { retryKey, comment: 'different' })
		);
		expect(reused.status).toBe(409);
		expect(reused.body.error.code).toBe('RESEARCH_RETRY_KEY_REUSED');
		expect((await api.detail('AAPL')).body.version).toMatchObject({ revision: 1 });

		// Summaries now see the assessment.
		const summaries = await api.summaries('wl-1');
		expect(summaries.body.entries[0]).toMatchObject({
			status: 'ASSESSED',
			symbol: 'AAPL',
			symbolRevision: 1
		});
		expect(summaries.body.entries[1]).toMatchObject({ status: 'NOT_ASSESSED', symbol: 'MSFT' });
		expect(summaries.body.version).toEqual({ generation, revision: 1 });

		// An append with a stale optional precondition conflicts and reports the current version.
		const stale = await api.append(
			'AAPL',
			appendRequest(generation, { expectedSymbolRevision: 0 })
		);
		expect(stale.status).toBe(409);
		expect(stale.body.error.code).toBe('RESEARCH_CONFLICT');
		expect(stale.body.error.details).toEqual({
			current: { generation, revision: 1, symbolRevision: 1 }
		});

		// Edit the current review.
		const edited = await api.edit(
			'AAPL',
			created.body.review.id,
			editRequest(afterCreate, { thesisStatus: 'AT_RISK', comment: 'corrected' })
		);
		expect(edited.status).toBe(200);
		expect(edited.body.replayed).toBe(false);
		expect(edited.body.review.comment).toBe('corrected');
		expect(edited.body.detail.summary.thesisStatus).toBe('AT_RISK');
		expect(edited.body.detail.version).toEqual({ generation, revision: 2, symbolRevision: 2 });

		// Retrying that edit after a lost response returns the current state, no new revision.
		const editBody = editRequest(afterCreate, {
			thesisStatus: 'AT_RISK',
			comment: 'corrected',
			retryKey: 'retry-same-edit'
		});
		const firstTry = await api.edit('AAPL', created.body.review.id, {
			...editBody,
			expectedSymbolRevision: 2
		});
		expect(firstTry.status).toBe(200);
		expect(firstTry.body.detail.version.revision).toBe(3); // an accepted no-op edit is a revisioned mutation
		const secondTry = await api.edit('AAPL', created.body.review.id, {
			...editBody,
			expectedSymbolRevision: 2
		});
		expect(secondTry.status).toBe(200);
		expect(secondTry.body.replayed).toBe(true);
		expect(secondTry.body.detail.version.revision).toBe(3);

		// A stale precondition is never replaced by a fresh read: it conflicts.
		const staleEdit = await api.edit('AAPL', created.body.review.id, editRequest(afterCreate));
		expect(staleEdit.status).toBe(409);
		expect(staleEdit.body.error.code).toBe('RESEARCH_CONFLICT');
		expect(staleEdit.body.error.details).toEqual({
			current: { generation, revision: 3, symbolRevision: 3 }
		});

		// A review that does not exist is 404.
		const missing = await api.edit(
			'AAPL',
			'does-not-exist',
			editRequest(assessed((await api.detail('AAPL')).body))
		);
		expect(missing.status).toBe(404);
		expect(missing.body.error.code).toBe('RESEARCH_REVIEW_NOT_FOUND');
	});

	it('only the current review is editable; historical reviews are immutable', async () => {
		const api = client(freshUser('api-immutable'));
		const generation = (await api.detail('AAPL')).body.version.generation;
		const older = await api.append('AAPL', appendRequest(generation, { reviewedAt: daysAgo(60) }));
		const newer = await api.append('AAPL', appendRequest(generation, { reviewedAt: daysAgo(10) }));
		const detail = assessed((await api.detail('AAPL')).body);
		expect(detail.currentReview.id).toBe(newer.body.review.id);

		const result = await api.edit('AAPL', older.body.review.id, editRequest(detail));
		expect(result.status).toBe(409);
		expect(result.body.error.code).toBe('RESEARCH_REVIEW_NOT_EDITABLE');
		expect(result.body.error.details).toMatchObject({
			current: { symbolRevision: detail.version.symbolRevision }
		});
	});

	it('paginates history by keyset, reports historyChanged after a change and conflicts across generations', async () => {
		const user = freshUser('api-history');
		const api = client(user);
		const generation = (await api.detail('AAPL')).body.version.generation;
		const dates = [daysAgo(50), daysAgo(40), daysAgo(30), daysAgo(20), daysAgo(10)];
		for (const reviewedAt of dates) {
			expect((await api.append('AAPL', appendRequest(generation, { reviewedAt }))).status).toBe(
				201
			);
		}

		const first = await api.history('AAPL', 'limit=2');
		expect(first.body.reviews.map((review) => review.reviewedAt)).toEqual([dates[4], dates[3]]);
		expect(first.body.nextCursor).toBeTruthy();
		expect(first.body.historyChanged).toBe(false);
		const second = await api.history(
			'AAPL',
			`limit=2&cursor=${encodeURIComponent(first.body.nextCursor!)}`
		);
		expect(second.body.reviews.map((review) => review.reviewedAt)).toEqual([dates[2], dates[1]]);
		const third = await api.history(
			'AAPL',
			`limit=2&cursor=${encodeURIComponent(second.body.nextCursor!)}`
		);
		expect(third.body.reviews.map((review) => review.reviewedAt)).toEqual([dates[0]]);
		expect('nextCursor' in third.body).toBe(false);

		// A change of the symbol makes the held cursor obsolete: a non-blocking reload signal.
		await api.append('AAPL', appendRequest(generation, { reviewedAt: daysAgo(5) }));
		const changed = await api.history(
			'AAPL',
			`limit=2&cursor=${encodeURIComponent(first.body.nextCursor!)}`
		);
		expect(changed.status).toBe(200);
		expect(changed.body).toMatchObject({
			historyChanged: true,
			reviews: [],
			version: { symbolRevision: 6 }
		});
		// ...and reloading from the first page works.
		expect((await api.history('AAPL', 'limit=2')).body.reviews).toHaveLength(2);

		// A malformed cursor is a 400; a cursor from another generation is a 409 conflict.
		const malformed = await api.history('AAPL', 'cursor=not-a-cursor');
		expect(malformed.status).toBe(400);
		expect(malformed.body.error.code).toBe('INVALID_CURSOR');

		const oldCursor = (await api.history('AAPL', 'limit=2')).body.nextCursor!;
		await runInDurableObject(storeFor(user), (_i, state) => renewGeneration(state.storage));
		const stale = await api.history('AAPL', `cursor=${encodeURIComponent(oldCursor)}`);
		expect(stale.status).toBe(409);
		expect(stale.body.error.code).toBe('RESEARCH_CONFLICT');
		const renewed = (await api.detail('AAPL')).body.version.generation;
		expect(renewed).not.toBe(generation);
		expect(stale.body.error.details).toMatchObject({ current: { generation: renewed } });
		// Old-generation writes fail as stale and write nothing.
		const staleWrite = await api.append('AAPL', appendRequest(generation));
		expect(staleWrite.status).toBe(409);
		expect(staleWrite.body.error.code).toBe('RESEARCH_CONFLICT');
	});

	it('keeps users isolated even for identical symbols and review IDs', async () => {
		const alice = client(freshUser('api-alice'));
		const bob = client(freshUser('api-bob'));
		const aliceGeneration = (await alice.detail('AAPL')).body.version.generation;
		const created = await alice.append('AAPL', appendRequest(aliceGeneration));

		const bobDetail = await bob.detail('AAPL');
		expect(bobDetail.body.assessed).toBe(false);
		expect(bobDetail.body.version.generation).not.toBe(aliceGeneration);
		expect((await bob.history('AAPL')).body.reviews).toEqual([]);

		// Bob cannot reach Alice's review by ID, nor use Alice's generation.
		const bobGeneration = bobDetail.body.version.generation;
		const foreign = await bob.edit('AAPL', created.body.review.id, {
			...appendRequest(bobGeneration),
			expectedSymbolRevision: 0,
			reviewFrequency: null,
			nextReviewPeriodOverride: null
		});
		expect([404, 409]).toContain(foreign.status);
		const withAliceGeneration = await bob.append('AAPL', appendRequest(aliceGeneration));
		expect(withAliceGeneration.status).toBe(409);
		expect(withAliceGeneration.body.error.code).toBe('RESEARCH_CONFLICT');
		expect((await alice.detail('AAPL')).body.version.revision).toBe(1);
	});

	it('enforces the future-date policy with the real server clock and writes nothing when it rejects', async () => {
		const api = client(freshUser('api-date'));
		const generation = (await api.detail('AAPL')).body.version.generation;
		const day = (offset: number) =>
			new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
		expect(
			(await api.append('AAPL', appendRequest(generation, { reviewedAt: day(1) }))).status
		).toBe(201);
		const rejected = await api.append('AAPL', appendRequest(generation, { reviewedAt: day(3) }));
		expect(rejected.status).toBe(400);
		expect(rejected.body.error.code).toBe('INVALID_RESEARCH_REVIEW');
		expect(rejected.body.error.details).toEqual({
			fields: [{ field: 'reviewedAt', reason: 'DATE_IN_FUTURE' }]
		});
		expect((await api.detail('AAPL')).body.version.revision).toBe(1);
	});

	it('stores and returns maximal legal create and edit payloads (multibyte text in every field, metadata)', async () => {
		const api = client(freshUser('api-max'));
		const generation = (await api.detail('AAPL')).body.version.generation;
		const comment = '€'.repeat(1000);
		const monitoringFocus = '€'.repeat(250);
		const reassessmentTriggers = '€'.repeat(1000);
		const request = appendRequest(generation, {
			retryKey: 'k'.repeat(64),
			comment,
			monitoringFocus,
			reassessmentTriggers,
			expectedSymbolRevision: 0,
			nextReviewPeriodOverride: { fiscalYear: 2100, period: 'Q4' }
		});
		expect(new TextEncoder().encode(JSON.stringify(request)).byteLength).toBeLessThan(8192);

		const created = await api.append('AAPL', request);
		expect(created.status).toBe(201);
		expect(created.body.review).toMatchObject({ comment, monitoringFocus, reassessmentTriggers });

		const detail = assessed((await api.detail('AAPL')).body);
		const edit = editRequest(detail, { retryKey: 'e'.repeat(64) });
		expect(new TextEncoder().encode(JSON.stringify(edit)).byteLength).toBeLessThan(8192);
		const edited = await api.edit('AAPL', created.body.review.id, edit);
		expect(edited.status).toBe(200);
		expect(edited.body.review).toMatchObject({ comment, monitoringFocus, reassessmentTriggers });
	});

	it('round-trips reassessment triggers, drops a legacy Source link, keeps the triggers when a correction omits them and clears them when it sends blank text or null', async () => {
		const api = client(freshUser('api-triggers'));
		const generation = (await api.detail('AAPL')).body.version.generation;
		const triggers = 'Guidance cut\nLoss of the largest customer\nDeparture of the CEO';
		const created = await api.append('AAPL', {
			...appendRequest(generation, {
				reassessmentTriggers: `  ${triggers.replaceAll('\n', '\r\n')} `
			}),
			sourceUrl: 'https://example.test/sent-by-an-older-page'
		});
		expect(created.status).toBe(201);
		expect(created.body.review.reassessmentTriggers).toBe(triggers);

		const reloaded = assessed((await api.detail('AAPL')).body);
		expect(reloaded.currentReview.reassessmentTriggers).toBe(triggers);
		const history = (await api.history('AAPL')).body;
		expect(history.reviews[0].reassessmentTriggers).toBe(triggers);
		expect(JSON.stringify([created.body, reloaded, history])).not.toContain('sourceUrl');
		expect(reloaded.summary).toStrictEqual(created.body.detail.summary);

		const blank = await api.edit(
			'AAPL',
			reloaded.currentReview.id,
			editRequest(reloaded, { reassessmentTriggers: ' \n ' })
		);
		expect(blank.status).toBe(200);
		expect(blank.body.review).not.toHaveProperty('reassessmentTriggers');

		const restored = await api.edit(
			'AAPL',
			reloaded.currentReview.id,
			editRequest(blank.body.detail, { reassessmentTriggers: triggers })
		);
		expect(restored.body.review.reassessmentTriggers).toBe(triggers);
		// A page loaded before the field existed: no triggers key, still a Source link.
		const olderPageCorrection = await api.edit('AAPL', reloaded.currentReview.id, {
			...editRequest(restored.body.detail, { comment: 'Corrected by an older page' }),
			reassessmentTriggers: undefined,
			sourceUrl: 'https://example.test/sent-by-an-older-page'
		});
		expect(olderPageCorrection.status).toBe(200);
		expect(olderPageCorrection.body.review.reassessmentTriggers).toBe(triggers);
		expect(olderPageCorrection.body.review.comment).toBe('Corrected by an older page');
		expect(olderPageCorrection.body.review).not.toHaveProperty('sourceUrl');

		const cleared = await api.edit(
			'AAPL',
			reloaded.currentReview.id,
			editRequest(olderPageCorrection.body.detail, { reassessmentTriggers: null })
		);
		expect(cleared.status).toBe(200);
		expect(cleared.body.review).not.toHaveProperty('reassessmentTriggers');
		expect(cleared.body.detail.summary).toStrictEqual(reloaded.summary);
	});

	it('reports the review cap as a stable conflict', async () => {
		const api = client(freshUser('api-cap'));
		const generation = (await api.detail('AAPL')).body.version.generation;
		for (let index = 0; index < 200; index++) {
			const result = await api.append(
				'AAPL',
				appendRequest(generation, { reviewedAt: daysAgo(400 - index) })
			);
			expect(result.status).toBe(201);
		}
		const over = await api.append('AAPL', appendRequest(generation));
		expect(over.status).toBe(409);
		expect(over.body.error.code).toBe('RESEARCH_HISTORY_LIMIT_REACHED');
		// Existing data stays readable.
		expect((await api.detail('AAPL')).body.assessed).toBe(true);
	}, 120_000);

	it('maps a thrown storage failure to a generic PERSISTENCE_ERROR and logs nothing sensitive', async () => {
		const user = freshUser('api-broken-SECRET-USER');
		const api = client(user);
		const generation = (await api.detail('AAPL')).body.version.generation;
		await api.append('AAPL', appendRequest(generation, { comment: 'SECRET-NOTE' }));
		await runInDurableObject(storeFor(user), (_i, state) => {
			state.storage.sql.exec('DROP TABLE review');
		});
		const logged: unknown[][] = [];
		const spy = vi.spyOn(console, 'error').mockImplementation((...args) => void logged.push(args));
		try {
			const result = await api.history('AAPL');
			expect(result.status).toBe(500);
			expect(result.body.error).toEqual({
				code: 'PERSISTENCE_ERROR',
				message: 'A persistence error occurred.'
			});
			expect(JSON.stringify(result.body)).not.toMatch(/SECRET|review|SELECT/);
			expect(JSON.stringify(logged)).toContain('research_persistence_failure');
			expect(JSON.stringify(logged)).not.toMatch(/SECRET|api-broken|SELECT|no such table/);
		} finally {
			spy.mockRestore();
		}
	});
});

describe('preview context is sufficient against the real store', () => {
	const request = (generation: string, overrides: Partial<AppendReviewDraft> = {}) =>
		appendRequest(generation, overrides);

	/** Strips the candidate placeholder so the preview can be compared with the stored outcome. */
	const comparable = <T extends { currentReviewId: string }>(summary: T, id: string): T => ({
		...summary,
		currentReviewId: summary.currentReviewId === 'preview-candidate' ? id : summary.currentReviewId
	});

	it('append previews equal the authoritative result for current, backdated, tied and inherited cases', async () => {
		const api = client(freshUser('api-preview-append'));
		const generation = (await api.detail('AAPL')).body.version.generation;

		const firstDraft = request(generation, { reviewedAt: daysAgo(100) });
		const firstPreview = previewFirstReview('AAPL', firstDraft);
		const first = await api.append('AAPL', firstDraft);
		expect(firstPreview.ok && comparable(firstPreview.value, first.body.review.id)).toEqual(
			first.body.detail.summary
		);

		const drafts: AppendReviewDraft[] = [
			{ reviewedAt: daysAgo(50), reviewType: 'EVENT_DRIVEN', thesisStatus: 'AT_RISK' }, // inherits frequency
			{
				reviewedAt: daysAgo(40),
				reviewType: 'EVENT_DRIVEN',
				thesisStatus: 'INTACT',
				reviewFrequency: null
			},
			{
				reviewedAt: daysAgo(300),
				reviewType: 'EARNINGS',
				reportingPeriod: { fiscalYear: 2026, period: 'Q3' },
				thesisStatus: 'INTACT'
			}, // backdated, higher anchor
			{
				reviewedAt: daysAgo(200),
				reviewType: 'EARNINGS',
				reportingPeriod: { fiscalYear: 2024, period: 'FY' },
				thesisStatus: 'INTACT'
			}, // backdated, lower anchor
			{
				reviewedAt: daysAgo(10),
				reviewType: 'EARNINGS',
				reportingPeriod: { fiscalYear: 2026, period: 'Q3' },
				thesisStatus: 'INTACT',
				reviewFrequency: 'ANNUALLY'
			}, // tied checkpoint
			{
				reviewedAt: today(),
				reviewType: 'EVENT_DRIVEN',
				thesisStatus: 'UNDER_OBSERVATION',
				nextReviewPeriodOverride: { fiscalYear: 2030, period: 'Q1' }
			}
		];
		for (const draft of drafts) {
			const detail = assessed((await api.detail('AAPL')).body);
			const preview = previewAppendReview(detail, draft);
			// Exactly the previewed draft plus metadata: no helper defaults.
			const result = await api.append('AAPL', {
				retryKey: key(),
				expectedGeneration: generation,
				...draft
			} as AppendResearchReviewRequest);
			expect(result.status).toBe(201);
			expect(preview.ok).toBe(true);
			expect(preview.ok && comparable(preview.value, result.body.review.id)).toEqual(
				result.body.detail.summary
			);
		}
	});

	it('correction previews equal the authoritative result for demotion, anchor changes and intent changes', async () => {
		const api = client(freshUser('api-preview-edit'));
		const generation = (await api.detail('AAPL')).body.version.generation;
		for (const draft of [
			request(generation, {
				reviewedAt: daysAgo(90),
				reviewType: 'EARNINGS',
				reportingPeriod: { fiscalYear: 2025, period: 'Q3' }
			}),
			request(generation, {
				reviewedAt: daysAgo(60),
				reviewType: 'EARNINGS',
				reportingPeriod: { fiscalYear: 2025, period: 'Q4' },
				thesisStatus: 'UNDER_OBSERVATION',
				reviewFrequency: 'SEMI_ANNUALLY'
			}),
			request(generation, {
				reviewedAt: daysAgo(30),
				reviewType: 'EVENT_DRIVEN',
				thesisStatus: 'AT_RISK',
				nextReviewPeriodOverride: { fiscalYear: 2027, period: 'Q2' }
			})
		]) {
			expect((await api.append('AAPL', draft)).status).toBe(201);
		}

		const variants: Array<(detail: ResearchAssessedDetailDto) => Partial<EditCurrentReviewDraft>> =
			[
				() => ({ reviewedAt: daysAgo(200) }), // demotion
				() => ({ reviewType: 'EARNINGS', reportingPeriod: { fiscalYear: 2030, period: 'Q1' } }), // new highest anchor
				() => ({ reviewFrequency: null }), // cleared frequency
				() => ({ nextReviewPeriodOverride: null }), // cleared override
				() => ({ reviewFrequency: 'ANNUALLY' }), // changed frequency
				() => ({}) // no-op
			];
		for (const variant of variants) {
			const detail = assessed((await api.detail('AAPL')).body);
			// The shared validator ignores the metadata fields, exactly as the server does.
			const preview = previewCurrentReviewCorrection(
				detail,
				editRequest(detail, variant(detail)) as EditCurrentReviewDraft
			);
			const result = await api.edit(
				'AAPL',
				detail.currentReview.id,
				editRequest(detail, variant(detail))
			);
			expect(result.status).toBe(200);
			expect(preview.ok && preview.value).toEqual(result.body.detail.summary);
		}
	});
});
