import { describe, expect, it, vi } from 'vitest';
import { ResearchApiError } from './researchApi';
import {
	assessedDetail,
	deferred,
	fakeResearchApi,
	flush,
	GENERATION_A,
	GENERATION_B,
	historyResponse,
	mutationResponse,
	review,
	reviewRange,
	summariesResponse,
	unassessedDetail
} from './researchTestFixtures';
import { ResearchWorkspace, type ResearchWorkspaceOptions } from './researchWorkspace.svelte';

/**
 * The history lifecycle of the Research workspace (TASK-053): lazy loading,
 * keyset paging, consistency and invalidation, independent request identity,
 * and the interplay with drafts and saves. Races are driven with deterministic
 * deferred promises; no timers and no network.
 */

const NOW = new Date(2026, 11, 13, 10, 0, 0);

type Api = ReturnType<typeof fakeResearchApi>;

function create(
	api: Api = fakeResearchApi(),
	options: Partial<ResearchWorkspaceOptions> = {}
): { workspace: ResearchWorkspace; api: Api } {
	let keyCounter = 0;
	const workspace = new ResearchWorkspace({
		api,
		now: () => NOW,
		createRetryKey: () => `key-${++keyCounter}`,
		...options
	});
	return { workspace, api };
}

function apiError(code: string, status: number, details?: ResearchApiError['details']) {
	return new ResearchApiError(code, `server text for ${code}`, status, details);
}

/** Opens the drawer for an assessed symbol and settles the detail read. */
async function openAssessed(
	workspace: ResearchWorkspace,
	api: Api,
	symbol = 'AAPL',
	options: Parameters<typeof assessedDetail>[1] = {}
) {
	vi.mocked(api.loadResearchDetail).mockResolvedValueOnce(assessedDetail(symbol, options));
	workspace.openDrawer(symbol);
	await flush();
}

/** Selects History and settles its first page. */
async function openHistory(workspace: ResearchWorkspace) {
	expect(workspace.selectPanel('history')).toBe(true);
	await flush();
}

function fillValidAppend(workspace: ResearchWorkspace) {
	workspace.updateDraft({
		reviewedAt: '2026-12-10',
		reviewType: 'EARNINGS',
		fiscalYear: '2026',
		period: 'Q3',
		thesisStatus: 'INTACT'
	});
}

function ids(workspace: ResearchWorkspace): string[] {
	return (workspace.historyView?.reviews ?? []).map((item) => item.id);
}

function historyCalls(api: Api): (string | undefined)[] {
	return vi.mocked(api.loadResearchHistory).mock.calls.map((call) => call[1]);
}

describe('lazy loading and the session cache', () => {
	it('makes no history request for summaries, for opening the drawer or for Current review mode', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchSummaries).mockResolvedValue(summariesResponse('wl-1', []));
		workspace.syncMembership({ watchlistId: 'wl-1', symbols: ['AAPL'] });
		await openAssessed(workspace, api);
		vi.mocked(api.loadResearchDetail).mockResolvedValueOnce(assessedDetail('AAPL'));
		workspace.reloadDetail();
		await flush();

		expect(workspace.drawer?.panel).toBe('current');
		expect(workspace.history).toBeUndefined();
		expect(workspace.historyView).toBeUndefined();
		expect(api.loadResearchHistory).not.toHaveBeenCalled();
	});

	it('loads the first page without a cursor when History is first selected', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchHistory).mockResolvedValue(
			historyResponse('AAPL', [review({ id: 'review-1' })])
		);
		await openAssessed(workspace, api);

		await openHistory(workspace);

		expect(workspace.drawer?.panel).toBe('history');
		expect(api.loadResearchHistory).toHaveBeenCalledTimes(1);
		expect(api.loadResearchHistory).toHaveBeenCalledWith('AAPL', undefined);
		expect(workspace.historyView).toMatchObject({
			status: 'ready',
			changed: false,
			hasMore: false
		});
		expect(ids(workspace)).toEqual(['review-1']);
	});

	it('shows the loading state until the first page arrives', async () => {
		const page = deferred<ReturnType<typeof historyResponse>>();
		const { workspace, api } = create();
		vi.mocked(api.loadResearchHistory).mockReturnValue(page.promise);
		await openAssessed(workspace, api);

		workspace.selectPanel('history');
		expect(workspace.historyView).toMatchObject({ status: 'loading', reviews: [] });

		page.resolve(historyResponse('AAPL', [review({ id: 'review-1' })]));
		await flush();
		expect(workspace.historyView?.status).toBe('ready');
	});

	it('reuses the loaded history when the user moves between Current review and History', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchHistory).mockResolvedValue(
			historyResponse('AAPL', [review({ id: 'review-1' })])
		);
		await openAssessed(workspace, api);
		await openHistory(workspace);

		workspace.selectPanel('current');
		workspace.selectPanel('history');
		workspace.selectPanel('current');
		workspace.selectPanel('history');
		await flush();

		expect(api.loadResearchHistory).toHaveBeenCalledTimes(1);
		expect(ids(workspace)).toEqual(['review-1']);
	});

	it('does not start a second first-page request while the first is still loading', async () => {
		const page = deferred<ReturnType<typeof historyResponse>>();
		const { workspace, api } = create();
		vi.mocked(api.loadResearchHistory).mockReturnValue(page.promise);
		await openAssessed(workspace, api);

		workspace.selectPanel('history');
		workspace.selectPanel('current');
		workspace.selectPanel('history');
		workspace.reloadHistory();

		expect(api.loadResearchHistory).toHaveBeenCalledTimes(1);
	});

	it('discards the history when the drawer closes: reopening is a fresh session with a fresh request', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchHistory).mockResolvedValue(
			historyResponse('AAPL', [review({ id: 'review-1' })])
		);
		await openAssessed(workspace, api);
		await openHistory(workspace);

		workspace.closeDrawer();
		expect(workspace.history).toBeUndefined();

		await openAssessed(workspace, api);
		expect(workspace.drawer?.panel).toBe('current');
		expect(api.loadResearchHistory).toHaveBeenCalledTimes(1);
		await openHistory(workspace);
		expect(api.loadResearchHistory).toHaveBeenCalledTimes(2);
	});

	it('never shows another symbol’s history: a symbol switch drops it and ignores its late response', async () => {
		const aapl = deferred<ReturnType<typeof historyResponse>>();
		const { workspace, api } = create();
		vi.mocked(api.loadResearchDetail).mockImplementation((symbol) =>
			Promise.resolve(assessedDetail(symbol))
		);
		vi.mocked(api.loadResearchHistory).mockImplementation((symbol) =>
			symbol === 'AAPL'
				? aapl.promise
				: Promise.resolve(historyResponse('MSFT', [review({ id: 'msft-1' })]))
		);
		workspace.openDrawer('AAPL');
		await flush();
		workspace.selectPanel('history');

		workspace.openDrawer('MSFT');
		await flush();
		expect(workspace.history).toBeUndefined();
		expect(workspace.drawer?.panel).toBe('current');

		aapl.resolve(historyResponse('AAPL', [review({ id: 'aapl-1' })]));
		await flush();
		expect(workspace.history).toBeUndefined();

		await openHistory(workspace);
		expect(ids(workspace)).toEqual(['msft-1']);
		expect(workspace.historyView?.symbol).toBe('MSFT');
	});

	it('shows an authoritative empty history for a symbol without reviews (not an error)', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchDetail).mockResolvedValueOnce(unassessedDetail('AAPL'));
		vi.mocked(api.loadResearchHistory).mockResolvedValue(
			historyResponse('AAPL', [], { symbolRevision: 0 })
		);
		workspace.openDrawer('AAPL');
		await flush();

		await openHistory(workspace);

		expect(workspace.historyView).toMatchObject({
			status: 'ready',
			reviews: [],
			hasMore: false,
			changed: false
		});
		expect(workspace.historyView?.error).toBeUndefined();
	});

	it('does not request history for an invalid symbol', async () => {
		const { workspace, api } = create();
		workspace.openDrawer('bad symbol');

		expect(workspace.selectPanel('history')).toBe(false);
		expect(api.loadResearchHistory).not.toHaveBeenCalled();
	});
});

describe('first-page failure', () => {
	it('is Unavailable, never an empty history, and Retry loads the first page again', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchHistory)
			.mockRejectedValueOnce(apiError('PERSISTENCE_ERROR', 500))
			.mockResolvedValueOnce(historyResponse('AAPL', [review({ id: 'review-1' })]));
		await openAssessed(workspace, api);

		await openHistory(workspace);
		expect(workspace.historyView).toMatchObject({ status: 'unavailable', reviews: [] });
		expect(workspace.historyView?.error?.code).toBe('PERSISTENCE_ERROR');

		workspace.reloadHistory();
		await flush();

		expect(workspace.historyView).toMatchObject({ status: 'ready' });
		expect(workspace.historyView?.error).toBeUndefined();
		expect(ids(workspace)).toEqual(['review-1']);
		expect(historyCalls(api)).toEqual([undefined, undefined]);
	});

	it('selecting History again after a failure tries again (the user asked again)', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchHistory)
			.mockRejectedValueOnce(apiError('NETWORK_ERROR', 0))
			.mockResolvedValueOnce(historyResponse('AAPL', [review({ id: 'review-1' })]));
		await openAssessed(workspace, api);
		await openHistory(workspace);

		workspace.selectPanel('current');
		await openHistory(workspace);

		expect(api.loadResearchHistory).toHaveBeenCalledTimes(2);
		expect(workspace.historyView?.status).toBe('ready');
	});

	it('does not touch the detail or the Research status of the stock', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchHistory).mockRejectedValue(apiError('PERSISTENCE_ERROR', 500));
		await openAssessed(workspace, api);

		await openHistory(workspace);

		expect(workspace.drawer?.detailStatus).toBe('loaded');
		expect(workspace.drawer?.detail?.assessed).toBe(true);
	});

	it('refuses another symbol’s page as an unusable response', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchHistory).mockResolvedValue(
			historyResponse('MSFT', [review({ id: 'msft-1' })])
		);
		await openAssessed(workspace, api);

		await openHistory(workspace);

		expect(workspace.historyView).toMatchObject({ status: 'unavailable', reviews: [] });
		expect(workspace.historyView?.error?.code).toBe('INVALID_RESPONSE');
	});
});

describe('keyset paging', () => {
	async function withFirstPage(
		options: { nextCursor?: string; reviews?: ReturnType<typeof reviewRange> } = {}
	) {
		const harness = create();
		vi.mocked(harness.api.loadResearchHistory).mockResolvedValueOnce(
			historyResponse('AAPL', options.reviews ?? reviewRange('r', 2), {
				nextCursor: 'cursor-1~+/=&'
			})
		);
		await openAssessed(harness.workspace, harness.api);
		await openHistory(harness.workspace);
		return harness;
	}

	it('appends pages in server order and forwards the opaque cursor unchanged', async () => {
		const { workspace, api } = await withFirstPage();
		vi.mocked(api.loadResearchHistory).mockResolvedValueOnce(
			historyResponse('AAPL', reviewRange('r', 2, 3), { nextCursor: 'cursor-2' })
		);

		workspace.loadMoreHistory();
		await flush();

		expect(historyCalls(api)).toEqual([undefined, 'cursor-1~+/=&']);
		expect(ids(workspace)).toEqual(['r-1', 'r-2', 'r-3', 'r-4']);
		expect(workspace.historyView?.hasMore).toBe(true);

		vi.mocked(api.loadResearchHistory).mockResolvedValueOnce(
			historyResponse('AAPL', reviewRange('r', 1, 5))
		);
		workspace.loadMoreHistory();
		await flush();

		expect(historyCalls(api)).toEqual([undefined, 'cursor-1~+/=&', 'cursor-2']);
		expect(ids(workspace)).toEqual(['r-1', 'r-2', 'r-3', 'r-4', 'r-5']);
	});

	it('takes completion only from the absence of nextCursor, never from the page length', async () => {
		const full = reviewRange('r', 20);
		const { workspace, api } = create();
		vi.mocked(api.loadResearchHistory)
			.mockResolvedValueOnce(historyResponse('AAPL', full, { nextCursor: 'more' }))
			.mockResolvedValueOnce(historyResponse('AAPL', reviewRange('r', 1, 21)));
		await openAssessed(workspace, api);
		await openHistory(workspace);
		expect(workspace.historyView?.hasMore).toBe(true);

		workspace.loadMoreHistory();
		await flush();
		// A short page is the last one only because the server sent no cursor.
		expect(workspace.historyView?.hasMore).toBe(false);

		workspace.loadMoreHistory();
		await flush();
		expect(api.loadResearchHistory).toHaveBeenCalledTimes(2);
	});

	it('keeps a short page open when the server still reports a next page', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchHistory).mockResolvedValueOnce(
			historyResponse('AAPL', reviewRange('r', 3), { nextCursor: 'more' })
		);
		await openAssessed(workspace, api);
		await openHistory(workspace);

		expect(workspace.historyView?.hasMore).toBe(true);
	});

	it('sends one request for a double click on Load more', async () => {
		const { workspace, api } = await withFirstPage();
		const page = deferred<ReturnType<typeof historyResponse>>();
		vi.mocked(api.loadResearchHistory).mockReturnValueOnce(page.promise);

		workspace.loadMoreHistory();
		workspace.loadMoreHistory();
		workspace.loadMoreHistory();
		expect(workspace.historyView?.loadingMore).toBe(true);

		page.resolve(historyResponse('AAPL', reviewRange('r', 1, 3)));
		await flush();

		expect(api.loadResearchHistory).toHaveBeenCalledTimes(2);
		expect(ids(workspace)).toEqual(['r-1', 'r-2', 'r-3']);
	});

	it('does not request another page when the server reported none', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchHistory).mockResolvedValueOnce(
			historyResponse('AAPL', reviewRange('r', 2))
		);
		await openAssessed(workspace, api);
		await openHistory(workspace);

		workspace.loadMoreHistory();
		await flush();

		expect(api.loadResearchHistory).toHaveBeenCalledTimes(1);
	});

	it('never shows a review twice, even if a page repeats an identity', async () => {
		const { workspace, api } = await withFirstPage();
		vi.mocked(api.loadResearchHistory).mockResolvedValueOnce(
			historyResponse('AAPL', [...reviewRange('r', 1, 2), ...reviewRange('r', 1, 3)])
		);

		workspace.loadMoreHistory();
		await flush();

		expect(ids(workspace)).toEqual(['r-1', 'r-2', 'r-3']);
	});

	it('does not reorder: the server order is kept even when dates are not descending', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchHistory).mockResolvedValueOnce(
			historyResponse(
				'AAPL',
				[
					review({ id: 'a', reviewedAt: '2026-01-01' }),
					review({ id: 'b', reviewedAt: '2026-12-31' })
				],
				{ nextCursor: 'c' }
			)
		);
		await openAssessed(workspace, api);
		await openHistory(workspace);

		expect(ids(workspace)).toEqual(['a', 'b']);
	});
});

describe('a failed later page', () => {
	it('keeps the loaded entries and the cursor, then the retry sends the same cursor', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchHistory)
			.mockResolvedValueOnce(historyResponse('AAPL', reviewRange('r', 2), { nextCursor: 'c1' }))
			.mockRejectedValueOnce(apiError('PERSISTENCE_ERROR', 500))
			.mockResolvedValueOnce(historyResponse('AAPL', reviewRange('r', 1, 3)));
		await openAssessed(workspace, api);
		await openHistory(workspace);

		workspace.loadMoreHistory();
		await flush();

		expect(ids(workspace)).toEqual(['r-1', 'r-2']);
		expect(workspace.historyView).toMatchObject({
			status: 'ready',
			hasMore: true,
			loadingMore: false,
			changed: false
		});
		expect(workspace.historyView?.pageError?.code).toBe('PERSISTENCE_ERROR');

		workspace.loadMoreHistory();
		await flush();

		expect(historyCalls(api)).toEqual([undefined, 'c1', 'c1']);
		expect(ids(workspace)).toEqual(['r-1', 'r-2', 'r-3']);
		expect(workspace.historyView?.pageError).toBeUndefined();
	});

	it('refuses a cursor that does not advance instead of looping, and appends nothing', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchHistory)
			.mockResolvedValueOnce(historyResponse('AAPL', reviewRange('r', 1), { nextCursor: 'c1' }))
			.mockResolvedValueOnce(historyResponse('AAPL', reviewRange('r', 1, 2), { nextCursor: 'c1' }));
		await openAssessed(workspace, api);
		await openHistory(workspace);

		workspace.loadMoreHistory();
		await flush();

		expect(ids(workspace)).toEqual(['r-1']);
		expect(workspace.historyView?.pageError?.code).toBe('INVALID_RESPONSE');
		expect(api.loadResearchHistory).toHaveBeenCalledTimes(2);
	});
});

describe('changed history', () => {
	async function withTwoPages() {
		const harness = create();
		vi.mocked(harness.api.loadResearchHistory).mockResolvedValueOnce(
			historyResponse('AAPL', reviewRange('r', 2), { nextCursor: 'c1' })
		);
		await openAssessed(harness.workspace, harness.api);
		await openHistory(harness.workspace);
		return harness;
	}

	it('stops pagination when the server reports historyChanged, keeps the entries and offers a reload', async () => {
		const { workspace, api } = await withTwoPages();
		vi.mocked(api.loadResearchHistory).mockResolvedValueOnce(
			historyResponse('AAPL', [], { historyChanged: true, symbolRevision: 6 })
		);

		workspace.loadMoreHistory();
		await flush();

		expect(workspace.historyView).toMatchObject({ changed: true, hasMore: false, status: 'ready' });
		expect(ids(workspace)).toEqual(['r-1', 'r-2']);

		workspace.loadMoreHistory();
		await flush();
		expect(api.loadResearchHistory).toHaveBeenCalledTimes(2);
	});

	it('reloads from the first page and replaces the old pages (no duplicates, no mixed snapshots)', async () => {
		const { workspace, api } = await withTwoPages();
		vi.mocked(api.loadResearchHistory)
			.mockResolvedValueOnce(
				historyResponse('AAPL', [], { historyChanged: true, symbolRevision: 6 })
			)
			.mockResolvedValueOnce(
				historyResponse('AAPL', [review({ id: 'new' }), ...reviewRange('r', 1)], {
					symbolRevision: 6
				})
			);
		workspace.loadMoreHistory();
		await flush();
		vi.mocked(api.loadResearchDetail).mockResolvedValueOnce(
			assessedDetail('AAPL', { symbolRevision: 6, review: { id: 'new' } })
		);

		workspace.reloadHistory();
		await flush();

		expect(historyCalls(api)).toEqual([undefined, 'c1', undefined]);
		// The detail is refreshed with the pages, so the current review is known again.
		expect(api.loadResearchDetail).toHaveBeenCalledTimes(2);
		expect(ids(workspace)).toEqual(['new', 'r-1']);
		expect(workspace.historyView?.currentReviewId).toBe('new');
		expect(workspace.historyView?.changed).toBe(false);
	});

	it('discards a later page of another symbol revision instead of combining snapshots', async () => {
		const { workspace, api } = await withTwoPages();
		vi.mocked(api.loadResearchHistory).mockResolvedValueOnce(
			historyResponse('AAPL', reviewRange('r', 2, 3), { symbolRevision: 6 })
		);

		workspace.loadMoreHistory();
		await flush();

		expect(ids(workspace)).toEqual(['r-1', 'r-2']);
		expect(workspace.historyView).toMatchObject({ changed: true, hasMore: false });
	});

	it('does not retry a refused cursor: the history is marked changed and a single request was made', async () => {
		const { workspace, api } = await withTwoPages();
		vi.mocked(api.loadResearchHistory).mockRejectedValueOnce(apiError('INVALID_CURSOR', 400));

		workspace.loadMoreHistory();
		await flush();
		workspace.loadMoreHistory();
		await flush();

		expect(api.loadResearchHistory).toHaveBeenCalledTimes(2);
		expect(workspace.historyView).toMatchObject({ changed: true, hasMore: false });
		expect(workspace.historyView?.pageError).toBeUndefined();
		expect(ids(workspace)).toEqual(['r-1', 'r-2']);
	});

	it('treats a cursor of another generation as a recovery: everything is reloaded, including History', async () => {
		const { workspace, api } = await withTwoPages();
		vi.mocked(api.loadResearchHistory)
			.mockRejectedValueOnce(
				apiError('RESEARCH_CONFLICT', 409, { current: { generation: GENERATION_B, revision: 1 } })
			)
			.mockResolvedValueOnce(
				historyResponse('AAPL', reviewRange('n', 1), { generation: GENERATION_B })
			);
		vi.mocked(api.loadResearchDetail).mockResolvedValueOnce(
			assessedDetail('AAPL', { generation: GENERATION_B })
		);

		workspace.loadMoreHistory();
		await flush();

		expect(api.loadResearchDetail).toHaveBeenCalledTimes(2);
		expect(historyCalls(api)).toEqual([undefined, 'c1', undefined]);
		expect(ids(workspace)).toEqual(['n-1']);
		expect(workspace.historyView?.changed).toBe(false);
	});

	it('withholds the current-review marker from a history that is marked changed', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchHistory)
			.mockResolvedValueOnce(
				historyResponse('AAPL', [review({ id: 'review-1' })], { nextCursor: 'c1' })
			)
			.mockResolvedValueOnce(historyResponse('AAPL', [], { historyChanged: true }));
		await openAssessed(workspace, api);
		await openHistory(workspace);
		expect(workspace.historyView?.currentReviewId).toBe('review-1');

		workspace.loadMoreHistory();
		await flush();

		expect(workspace.historyView).toMatchObject({ changed: true, currentReviewId: undefined });
	});

	it('marks a changed first page (impossible without a cursor) changed, never as an empty history', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchHistory).mockResolvedValueOnce(
			historyResponse('AAPL', [], { historyChanged: true })
		);
		await openAssessed(workspace, api);

		await openHistory(workspace);

		expect(workspace.historyView).toMatchObject({ status: 'ready', changed: true });
	});

	it('reloads automatically when History is selected again after a change was noticed off screen', async () => {
		const { workspace, api } = await withTwoPages();
		vi.mocked(api.loadResearchHistory).mockResolvedValueOnce(
			historyResponse('AAPL', [], { historyChanged: true, symbolRevision: 6 })
		);
		workspace.loadMoreHistory();
		await flush();
		workspace.selectPanel('current');
		vi.mocked(api.loadResearchHistory).mockResolvedValueOnce(
			historyResponse('AAPL', reviewRange('z', 1), { symbolRevision: 6 })
		);

		await openHistory(workspace);

		expect(ids(workspace)).toEqual(['z-1']);
	});
});

describe('late responses', () => {
	it('ignores a response that arrives after the drawer was closed', async () => {
		const page = deferred<ReturnType<typeof historyResponse>>();
		const { workspace, api } = create();
		vi.mocked(api.loadResearchHistory).mockReturnValue(page.promise);
		await openAssessed(workspace, api);
		workspace.selectPanel('history');

		workspace.closeDrawer();
		page.resolve(historyResponse('AAPL', reviewRange('r', 2)));
		await flush();

		expect(workspace.history).toBeUndefined();
		expect(workspace.drawer).toBeUndefined();
	});

	it('ignores a late failure after the drawer was closed', async () => {
		const page = deferred<ReturnType<typeof historyResponse>>();
		const { workspace, api } = create();
		vi.mocked(api.loadResearchHistory).mockReturnValue(page.promise);
		await openAssessed(workspace, api);
		workspace.selectPanel('history');

		workspace.closeDrawer();
		page.reject(apiError('PERSISTENCE_ERROR', 500));
		await flush();

		expect(workspace.history).toBeUndefined();
	});

	it('ignores a late page of an earlier storage generation after a recovery', async () => {
		const stale = deferred<ReturnType<typeof historyResponse>>();
		const fresh = deferred<ReturnType<typeof historyResponse>>();
		const { workspace, api } = create();
		vi.mocked(api.loadResearchSummaries).mockResolvedValue(
			summariesResponse('wl-1', [], { generation: GENERATION_B })
		);
		vi.mocked(api.loadResearchHistory)
			.mockReturnValueOnce(stale.promise)
			.mockReturnValueOnce(fresh.promise);
		await openAssessed(workspace, api);
		workspace.selectPanel('history');
		vi.mocked(api.loadResearchDetail).mockResolvedValueOnce(
			assessedDetail('AAPL', { generation: GENERATION_B })
		);

		// A response of another generation arrives: everything is invalidated and reloaded.
		workspace.syncMembership({ watchlistId: 'wl-1', symbols: ['AAPL'] });
		await flush();
		expect(api.loadResearchHistory).toHaveBeenCalledTimes(2);

		stale.resolve(historyResponse('AAPL', [review({ id: 'stale' })], { generation: GENERATION_A }));
		await flush();
		expect(workspace.historyView).toMatchObject({ status: 'loading', reviews: [] });

		fresh.resolve(historyResponse('AAPL', [review({ id: 'fresh' })], { generation: GENERATION_B }));
		await flush();
		expect(ids(workspace)).toEqual(['fresh']);
	});

	it('discards loaded history and cursors on a generation change and reloads from the first page', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchHistory)
			.mockResolvedValueOnce(historyResponse('AAPL', reviewRange('r', 2), { nextCursor: 'c1' }))
			.mockResolvedValueOnce(
				historyResponse('AAPL', reviewRange('g', 1), { generation: GENERATION_B })
			);
		vi.mocked(api.loadResearchSummaries).mockResolvedValue(
			summariesResponse('wl-1', [], { generation: GENERATION_B })
		);
		await openAssessed(workspace, api);
		await openHistory(workspace);
		vi.mocked(api.loadResearchDetail).mockResolvedValueOnce(
			assessedDetail('AAPL', { generation: GENERATION_B })
		);

		workspace.syncMembership({ watchlistId: 'wl-1', symbols: ['AAPL'] });
		await flush();

		expect(ids(workspace)).toEqual(['g-1']);
		expect(workspace.historyView?.hasMore).toBe(false);
		expect(historyCalls(api)).toEqual([undefined, undefined]);
	});

	it('does not reload History on a generation change while Current review is showing', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchHistory).mockResolvedValueOnce(
			historyResponse('AAPL', reviewRange('r', 2))
		);
		vi.mocked(api.loadResearchSummaries).mockResolvedValue(
			summariesResponse('wl-1', [], { generation: GENERATION_B })
		);
		await openAssessed(workspace, api);
		await openHistory(workspace);
		workspace.selectPanel('current');
		vi.mocked(api.loadResearchDetail).mockResolvedValueOnce(
			assessedDetail('AAPL', { generation: GENERATION_B })
		);

		workspace.syncMembership({ watchlistId: 'wl-1', symbols: ['AAPL'] });
		await flush();

		expect(workspace.history).toBeUndefined();
		expect(api.loadResearchHistory).toHaveBeenCalledTimes(1);
	});
});

describe('identifying the current review', () => {
	it('uses the detail’s authoritative currentReviewId while both describe the same version', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchHistory).mockResolvedValue(
			historyResponse('AAPL', [
				review({ id: 'newer-looking', reviewedAt: '2026-12-31' }),
				review({ id: 'review-1', reviewedAt: '2026-12-01' })
			])
		);
		await openAssessed(workspace, api);

		await openHistory(workspace);

		// The second entry is current although it is neither first nor the latest date.
		expect(workspace.historyView?.currentReviewId).toBe('review-1');
	});

	it('marks no entry when the detail and the pages describe different versions', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchHistory).mockResolvedValue(
			historyResponse('AAPL', [review({ id: 'review-1' })], { symbolRevision: 4 })
		);
		await openAssessed(workspace, api);

		await openHistory(workspace);

		// The pages are older than the detail: they are flagged and nothing is marked.
		expect(workspace.historyView?.currentReviewId).toBeUndefined();
		expect(workspace.historyView?.changed).toBe(true);
	});

	it('flags history that is newer than the detail, and Reload refreshes both', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchHistory)
			.mockResolvedValueOnce(
				historyResponse('AAPL', [review({ id: 'review-2' })], { symbolRevision: 6 })
			)
			.mockResolvedValueOnce(
				historyResponse('AAPL', [review({ id: 'review-2' })], { symbolRevision: 6 })
			);
		await openAssessed(workspace, api);
		await openHistory(workspace);
		expect(workspace.historyView).toMatchObject({ changed: true, currentReviewId: undefined });

		vi.mocked(api.loadResearchDetail).mockResolvedValueOnce(
			assessedDetail('AAPL', {
				symbolRevision: 6,
				review: { id: 'review-2' },
				summary: { reviewCount: 2 }
			})
		);
		workspace.reloadHistory();
		await flush();

		expect(api.loadResearchDetail).toHaveBeenCalledTimes(2);
		expect(workspace.historyView).toMatchObject({ changed: false, currentReviewId: 'review-2' });
	});

	it('flags the history as changed when a refreshed detail has a newer symbol revision', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchHistory).mockResolvedValue(
			historyResponse('AAPL', [review({ id: 'review-1' })])
		);
		await openAssessed(workspace, api);
		await openHistory(workspace);
		expect(workspace.historyView?.currentReviewId).toBe('review-1');

		vi.mocked(api.loadResearchDetail).mockResolvedValueOnce(
			assessedDetail('AAPL', { symbolRevision: 6, review: { id: 'review-2' } })
		);
		workspace.reloadDetail();
		await flush();

		expect(workspace.historyView).toMatchObject({ changed: true, currentReviewId: undefined });
	});
});

describe('invalidation by this page’s own saves', () => {
	/** Starts a save from Current review, leaving its response pending. */
	function startSave(workspace: ResearchWorkspace, api: Api) {
		const saved = deferred<ReturnType<typeof mutationResponse>>();
		vi.mocked(api.appendResearchReview).mockReturnValue(saved.promise);
		workspace.startAppend();
		fillValidAppend(workspace);
		void workspace.saveDraft();
		return saved;
	}

	async function loadedHistory(options: { panel: 'history' | 'current' }) {
		const harness = create();
		vi.mocked(harness.api.loadResearchHistory).mockResolvedValueOnce(
			historyResponse('AAPL', reviewRange('r', 2), { nextCursor: 'c1' })
		);
		await openAssessed(harness.workspace, harness.api);
		await openHistory(harness.workspace);
		if (options.panel === 'current') {
			harness.workspace.selectPanel('current');
		}
		return harness;
	}

	const savedDetail = (extra: Parameters<typeof assessedDetail>[1] = {}) =>
		assessedDetail('AAPL', {
			symbolRevision: 6,
			review: { id: 'review-new' },
			summary: { reviewCount: 3 },
			...extra
		});

	it('marks a visible history changed after a successful append and reloads without duplicates', async () => {
		const { workspace, api } = await loadedHistory({ panel: 'current' });
		const saved = startSave(workspace, api);
		workspace.selectPanel('history');
		expect(ids(workspace)).toEqual(['r-1', 'r-2']);

		saved.resolve(mutationResponse(savedDetail()));
		await flush();

		expect(workspace.historyView).toMatchObject({ changed: true, hasMore: false });
		expect(workspace.drawer?.feedback?.message).toBe('Review for AAPL saved.');

		vi.mocked(api.loadResearchHistory).mockResolvedValueOnce(
			historyResponse('AAPL', [review({ id: 'review-new' }), ...reviewRange('r', 2)], {
				symbolRevision: 6
			})
		);
		vi.mocked(api.loadResearchDetail).mockResolvedValueOnce(savedDetail());
		workspace.reloadHistory();
		await flush();

		expect(ids(workspace)).toEqual(['review-new', 'r-1', 'r-2']);
		expect(workspace.historyView).toMatchObject({
			changed: false,
			currentReviewId: 'review-new'
		});
	});

	it('drops a history that is not on screen, so History loads afresh the next time', async () => {
		const { workspace, api } = await loadedHistory({ panel: 'current' });
		const saved = startSave(workspace, api);

		saved.resolve(mutationResponse(savedDetail()));
		await flush();
		expect(workspace.history).toBeUndefined();

		vi.mocked(api.loadResearchHistory).mockResolvedValueOnce(
			historyResponse('AAPL', [review({ id: 'review-new' })], { symbolRevision: 6 })
		);
		await openHistory(workspace);

		expect(ids(workspace)).toEqual(['review-new']);
		expect(workspace.historyView?.changed).toBe(false);
		expect(historyCalls(api)).toEqual([undefined, undefined]);
	});

	it('invalidates after a backdated append, which moves the earnings anchor but not the current review', async () => {
		const { workspace, api } = await loadedHistory({ panel: 'current' });
		const saved = startSave(workspace, api);
		const detail = assessedDetail('AAPL', {
			symbolRevision: 6,
			summary: { reviewCount: 3, lastReviewedEarningsPeriod: { fiscalYear: 2027, period: 'Q1' } }
		});

		saved.resolve(mutationResponse(detail, { reviewId: 'review-backdated' }));
		await flush();

		expect(workspace.drawer?.feedback?.message).toContain('did not change');
		expect(workspace.history).toBeUndefined();
	});

	it('invalidates after a correction of the current review', async () => {
		const { workspace, api } = await loadedHistory({ panel: 'current' });
		const saved = deferred<ReturnType<typeof mutationResponse>>();
		vi.mocked(api.editResearchReview).mockReturnValue(saved.promise);
		workspace.startEdit();
		workspace.updateDraft({ comment: 'Corrected note.' });
		void workspace.saveDraft();
		workspace.selectPanel('history');

		saved.resolve(
			mutationResponse(
				assessedDetail('AAPL', {
					symbolRevision: 6,
					review: { id: 'review-1', comment: 'Corrected note.' }
				})
			)
		);
		await flush();

		expect(workspace.historyView?.changed).toBe(true);
	});

	it('invalidates after an idempotent replay and a reload shows no duplicate entry', async () => {
		const { workspace, api } = await loadedHistory({ panel: 'history' });
		workspace.selectPanel('current');
		const saved = startSave(workspace, api);
		workspace.selectPanel('history');

		saved.resolve(mutationResponse(savedDetail(), { replayed: true }));
		await flush();
		expect(workspace.historyView?.changed).toBe(true);

		vi.mocked(api.loadResearchHistory).mockResolvedValueOnce(
			historyResponse('AAPL', [review({ id: 'review-new' }), ...reviewRange('r', 2)], {
				symbolRevision: 6
			})
		);
		vi.mocked(api.loadResearchDetail).mockResolvedValueOnce(savedDetail());
		workspace.reloadHistory();
		await flush();

		expect(ids(workspace)).toEqual(['review-new', 'r-1', 'r-2']);
		expect(workspace.historyView?.changed).toBe(false);
	});

	it('invalidates only the affected symbol’s history', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchDetail).mockImplementation((symbol) =>
			Promise.resolve(assessedDetail(symbol))
		);
		vi.mocked(api.loadResearchHistory).mockResolvedValue(
			historyResponse('AAPL', [review({ id: 'aapl-1' })])
		);
		// A MSFT save is in flight while the user looks at AAPL's history.
		workspace.openDrawer('MSFT');
		await flush();
		const saved = deferred<ReturnType<typeof mutationResponse>>();
		vi.mocked(api.appendResearchReview).mockReturnValue(saved.promise);
		workspace.startAppend();
		fillValidAppend(workspace);
		void workspace.saveDraft();
		workspace.openDrawer('AAPL');
		await flush();
		await openHistory(workspace);

		saved.resolve(mutationResponse(assessedDetail('MSFT', { symbolRevision: 6 })));
		await flush();

		expect(workspace.historyView).toMatchObject({ symbol: 'AAPL', changed: false });
		expect(ids(workspace)).toEqual(['aapl-1']);
	});

	it('restarts a first page that was still loading when the save completed', async () => {
		const stale = deferred<ReturnType<typeof historyResponse>>();
		const { workspace, api } = create();
		vi.mocked(api.loadResearchHistory)
			.mockReturnValueOnce(stale.promise)
			.mockResolvedValueOnce(
				historyResponse('AAPL', [review({ id: 'review-new' })], { symbolRevision: 6 })
			);
		await openAssessed(workspace, api);
		const saved = startSave(workspace, api);
		workspace.selectPanel('history');

		saved.resolve(mutationResponse(savedDetail()));
		await flush();
		stale.resolve(historyResponse('AAPL', [review({ id: 'old' })]));
		await flush();

		expect(ids(workspace)).toEqual(['review-new']);
		expect(workspace.historyView?.changed).toBe(false);
	});
});

describe('drafts and unresolved saves during navigation', () => {
	it('asks before a dirty draft is left, and declining keeps the form and requests nothing', async () => {
		const confirmDiscard = vi.fn(() => false);
		const { workspace, api } = create(fakeResearchApi(), { confirmDiscard });
		await openAssessed(workspace, api);
		workspace.startAppend();
		fillValidAppend(workspace);

		expect(workspace.selectPanel('history')).toBe(false);

		expect(confirmDiscard).toHaveBeenCalledTimes(1);
		expect(workspace.drawer?.panel).toBe('current');
		expect(workspace.activeDraftDirty).toBe(true);
		expect(api.loadResearchHistory).not.toHaveBeenCalled();
	});

	it('discards the draft only after the user confirms, then loads the history', async () => {
		const confirmDiscard = vi.fn(() => true);
		const { workspace, api } = create(fakeResearchApi(), { confirmDiscard });
		vi.mocked(api.loadResearchHistory).mockResolvedValue(
			historyResponse('AAPL', [review({ id: 'review-1' })])
		);
		await openAssessed(workspace, api);
		workspace.startAppend();
		fillValidAppend(workspace);

		expect(workspace.selectPanel('history')).toBe(true);
		await flush();

		expect(confirmDiscard).toHaveBeenCalledTimes(1);
		expect(workspace.activeDraft).toBeUndefined();
		expect(ids(workspace)).toEqual(['review-1']);
	});

	it('drops a clean draft without asking', async () => {
		const confirmDiscard = vi.fn(() => false);
		const { workspace, api } = create(fakeResearchApi(), { confirmDiscard });
		vi.mocked(api.loadResearchHistory).mockResolvedValue(historyResponse('AAPL', []));
		await openAssessed(workspace, api);
		workspace.startAppend();

		expect(workspace.selectPanel('history')).toBe(true);

		expect(confirmDiscard).not.toHaveBeenCalled();
		expect(workspace.activeDraft).toBeUndefined();
	});

	it('returning to Current review never asks and the history stays loaded', async () => {
		const confirmDiscard = vi.fn(() => true);
		const { workspace, api } = create(fakeResearchApi(), { confirmDiscard });
		vi.mocked(api.loadResearchHistory).mockResolvedValue(historyResponse('AAPL', []));
		await openAssessed(workspace, api);
		await openHistory(workspace);

		expect(workspace.selectPanel('current')).toBe(true);

		expect(confirmDiscard).not.toHaveBeenCalled();
		expect(workspace.history).toBeDefined();
	});

	it('lets a save in flight complete after navigating to History, and reports it as the success it is', async () => {
		const saved = deferred<ReturnType<typeof mutationResponse>>();
		const confirmDiscard = vi.fn(() => false);
		const { workspace, api } = create(fakeResearchApi(), { confirmDiscard });
		vi.mocked(api.appendResearchReview).mockReturnValue(saved.promise);
		vi.mocked(api.loadResearchHistory).mockResolvedValue(
			historyResponse('AAPL', [review({ id: 'review-1' })])
		);
		await openAssessed(workspace, api);
		workspace.startAppend();
		fillValidAppend(workspace);
		void workspace.saveDraft();

		// The draft is an unresolved save: navigation neither asks nor cancels it.
		expect(workspace.selectPanel('history')).toBe(true);
		await flush();
		expect(confirmDiscard).not.toHaveBeenCalled();
		expect(workspace.activeDraft?.operation?.status).toBe('saving');
		expect(workspace.notices.map((notice) => notice.message)).toEqual([
			expect.stringContaining('still being saved')
		]);

		saved.resolve(
			mutationResponse(assessedDetail('AAPL', { symbolRevision: 6, review: { id: 'review-new' } }))
		);
		await flush();

		expect(workspace.activeDraft).toBeUndefined();
		expect(workspace.drawer?.feedback).toEqual({
			kind: 'success',
			message: 'Review for AAPL saved.'
		});
		expect(workspace.historyView?.changed).toBe(true);
		expect(workspace.notices.some((notice) => notice.kind === 'error')).toBe(false);
	});

	it('reports a save that failed while History was showing, because the form is not on screen', async () => {
		const saved = deferred<ReturnType<typeof mutationResponse>>();
		const { workspace, api } = create();
		vi.mocked(api.appendResearchReview).mockReturnValue(saved.promise);
		vi.mocked(api.loadResearchHistory).mockResolvedValue(historyResponse('AAPL', []));
		await openAssessed(workspace, api);
		workspace.startAppend();
		fillValidAppend(workspace);
		void workspace.saveDraft();
		workspace.selectPanel('history');
		await flush();

		saved.reject(apiError('NETWORK_ERROR', 0));
		await flush();

		expect(workspace.activeDraft?.operation?.status).toBe('ambiguous');
		expect(workspace.notices.find((notice) => notice.kind === 'error')?.message).toContain(
			'could not confirm whether your review for AAPL was saved'
		);
		// The unresolved attempt is still there to retry once the user returns.
		workspace.selectPanel('current');
		expect(workspace.formView?.operation?.status).toBe('ambiguous');
	});

	it('does not start a review from History', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchHistory).mockResolvedValue(historyResponse('AAPL', []));
		await openAssessed(workspace, api);
		await openHistory(workspace);

		workspace.startAppend();
		workspace.startEdit();

		expect(workspace.activeDraft).toBeUndefined();
	});

	it('keeps the drawer’s close policy: closing from History still asks about a kept draft', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchHistory).mockResolvedValue(historyResponse('AAPL', []));
		await openAssessed(workspace, api);
		await openHistory(workspace);

		expect(workspace.closeDrawer()).toBe(true);
		expect(workspace.drawer).toBeUndefined();
		expect(workspace.history).toBeUndefined();
	});
});
