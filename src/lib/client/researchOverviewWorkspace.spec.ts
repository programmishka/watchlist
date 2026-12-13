import { describe, expect, it, vi } from 'vitest';
import {
	assessedDetail,
	assessedEntry,
	deferred,
	fakeResearchApi,
	flush,
	mutationResponse,
	notAssessedEntry,
	summariesResponse,
	unassessedDetail
} from './researchTestFixtures';
import { ResearchWorkspace, type ResearchOverviewSource } from './researchWorkspace.svelte';

/**
 * The Research Overview as the Research workspace derives it (TASK-052): the
 * overview comes from the active membership and the summaries already held, adds
 * no request, scopes its filters and sort to the Watchlist they were set for and
 * stays isolated from late answers of another Watchlist. The pure rules
 * (classification, filtering, sorting) are covered in `researchOverview.spec.ts`.
 */

const NOW = new Date(2026, 11, 13, 10, 0, 0);

function create() {
	const api = fakeResearchApi();
	let keyCounter = 0;
	const workspace = new ResearchWorkspace({
		api,
		now: () => NOW,
		createRetryKey: () => `key-${++keyCounter}`
	});
	return { workspace, api };
}

function source(watchlistId: string, ...symbols: string[]): ResearchOverviewSource {
	return {
		watchlistId,
		stocks: symbols.map((symbol) => ({ symbol, name: `${symbol} Corp` }))
	};
}

function sync(workspace: ResearchWorkspace, watchlistId: string, symbols: string[]) {
	workspace.syncMembership({ watchlistId, symbols });
}

describe('overview derivation', () => {
	it('is all technical (loading) until the summaries arrive, then confirmed', async () => {
		const pending = deferred<ReturnType<typeof summariesResponse>>();
		const { workspace, api } = create();
		vi.mocked(api.loadResearchSummaries).mockReturnValue(pending.promise);
		const wl = source('wl-1', 'AAPL', 'MSFT', 'NVDA');
		sync(workspace, 'wl-1', ['AAPL', 'MSFT', 'NVDA']);

		let overview = workspace.overviewFor(wl);
		expect(overview.summaryStatus).toBe('loading');
		expect(overview.counts.byStatus.loading).toBe(3);
		expect(overview.counts.confirmed).toBe(0);

		pending.resolve(
			summariesResponse('wl-1', [
				assessedEntry('AAPL', 5, { thesisStatus: 'AT_RISK' }),
				assessedEntry('MSFT', 5, { thesisStatus: 'INTACT' }),
				notAssessedEntry('NVDA')
			])
		);
		await flush();

		overview = workspace.overviewFor(wl);
		expect(overview.summaryStatus).toBe('loaded');
		expect(overview.counts.byStatus).toMatchObject({
			'at-risk': 1,
			intact: 1,
			'not-assessed': 1,
			loading: 0
		});
		expect(overview.counts.confirmed + overview.counts.technical).toBe(overview.counts.total);
	});

	it('counts symbols beyond a truncated membership as not loaded, never as Not assessed', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchSummaries).mockResolvedValue(
			summariesResponse('wl-1', [notAssessedEntry('AAPL')], { truncated: true })
		);
		sync(workspace, 'wl-1', ['AAPL', 'LATE1', 'LATE2']);
		await flush();

		const overview = workspace.overviewFor(source('wl-1', 'AAPL', 'LATE1', 'LATE2'));
		expect(overview.membershipTruncated).toBe(true);
		expect(overview.counts.byStatus['not-assessed']).toBe(1);
		expect(overview.counts.byStatus['not-loaded']).toBe(2);
		expect(overview.counts.confirmed + overview.counts.technical).toBe(3);
	});

	it('counts a failed request as unavailable for the whole membership and recovers on retry', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchSummaries)
			.mockRejectedValueOnce(new Error('offline'))
			.mockResolvedValueOnce(summariesResponse('wl-1', [notAssessedEntry('AAPL')]));
		sync(workspace, 'wl-1', ['AAPL', 'MSFT']);
		await flush();

		let overview = workspace.overviewFor(source('wl-1', 'AAPL', 'MSFT'));
		expect(overview.summaryStatus).toBe('unavailable');
		expect(overview.counts.byStatus.unavailable).toBe(2);
		expect(overview.counts.byStatus['not-assessed']).toBe(0);

		workspace.retrySummaries();
		await flush();
		overview = workspace.overviewFor(source('wl-1', 'AAPL', 'MSFT'));
		expect(overview.summaryStatus).toBe('loaded');
		expect(overview.counts.byStatus['not-assessed']).toBe(1);
		expect(overview.counts.byStatus['not-loaded']).toBe(1);
		expect(api.loadResearchSummaries).toHaveBeenCalledTimes(2);
	});

	it('has zero counts and makes no request for an empty membership', () => {
		const { workspace, api } = create();
		sync(workspace, 'wl-1', []);
		const overview = workspace.overviewFor(source('wl-1'));
		expect(overview.counts.total).toBe(0);
		expect(overview.rows).toEqual([]);
		expect(overview.summaryStatus).toBe('loaded');
		expect(api.loadResearchSummaries).not.toHaveBeenCalled();
	});

	it('makes no request for filtering, sorting or re-deriving the overview', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchSummaries).mockResolvedValue(
			summariesResponse('wl-1', [assessedEntry('AAPL'), notAssessedEntry('MSFT')])
		);
		sync(workspace, 'wl-1', ['AAPL', 'MSFT']);
		await flush();
		const wl = source('wl-1', 'AAPL', 'MSFT');

		workspace.setOverviewNameFilter('apple');
		workspace.toggleOverviewStatus('intact');
		workspace.changeOverviewSort('thesisStatus');
		workspace.clearOverviewFilters();
		workspace.overviewFor(wl);
		workspace.syncMembership({ watchlistId: 'wl-1', symbols: ['AAPL', 'MSFT'] });
		await flush();

		expect(api.loadResearchSummaries).toHaveBeenCalledTimes(1);
		expect(api.loadResearchDetail).not.toHaveBeenCalled();
	});
});

describe('filters and sort of the overview', () => {
	async function loaded() {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchSummaries).mockResolvedValue(
			summariesResponse('wl-1', [
				assessedEntry('AAPL', 5, { thesisStatus: 'INTACT' }),
				assessedEntry('MSFT', 5, { thesisStatus: 'AT_RISK' }),
				notAssessedEntry('NVDA')
			])
		);
		sync(workspace, 'wl-1', ['AAPL', 'MSFT', 'NVDA']);
		await flush();
		return { workspace, api, wl: source('wl-1', 'AAPL', 'MSFT', 'NVDA') };
	}

	it('keeps the counts of the whole membership while rows are filtered', async () => {
		const { workspace, wl } = await loaded();
		workspace.toggleOverviewStatus('at-risk');
		const overview = workspace.overviewFor(wl);
		expect(overview.filtered).toBe(true);
		expect(overview.rows.map((row) => row.symbol)).toEqual(['MSFT']);
		expect(overview.counts.total).toBe(3);
		expect(overview.counts.byStatus.intact).toBe(1);
	});

	it('shares one status state between the tiles and the dropdown', async () => {
		const { workspace, wl } = await loaded();
		workspace.toggleOverviewStatus('intact');
		expect(workspace.overviewFor(wl).filters.statusFilter).toBe('intact');
		workspace.setOverviewStatusFilter('at-risk');
		expect(workspace.overviewFor(wl).filters.statusFilter).toBe('at-risk');
		workspace.toggleOverviewStatus('at-risk');
		expect(workspace.overviewFor(wl).filters.statusFilter).toBe('all');
	});

	it('sorts by the chosen column and toggles its direction', async () => {
		const { workspace, wl } = await loaded();
		workspace.changeOverviewSort('thesisStatus');
		expect(workspace.overviewFor(wl).rows.map((row) => row.symbol)).toEqual([
			'MSFT',
			'AAPL',
			'NVDA'
		]);
		workspace.changeOverviewSort('thesisStatus');
		expect(workspace.overviewFor(wl).rows.map((row) => row.symbol)).toEqual([
			'NVDA',
			'AAPL',
			'MSFT'
		]);
	});

	it('preserves filter and sort when only the view changes (nothing to do for the workspace)', async () => {
		const { workspace, wl } = await loaded();
		workspace.setOverviewNameFilter('aapl');
		workspace.changeOverviewSort('symbol');
		// A view switch is page state: the same membership is synced again with no change.
		sync(workspace, 'wl-1', ['AAPL', 'MSFT', 'NVDA']);
		const overview = workspace.overviewFor(wl);
		expect(overview.filters.nameFilter).toBe('aapl');
		expect(overview.sort).toEqual({ column: 'symbol', direction: 'asc' });
	});

	it('resets filters and sort when another Watchlist becomes active, and not before', async () => {
		const { workspace, api } = await loaded();
		workspace.setOverviewNameFilter('aapl');
		workspace.toggleOverviewStatus('intact');
		workspace.changeOverviewSort('symbol');

		// Before the membership sync the other Watchlist is already shown with the defaults.
		const other = source('wl-2', 'IBM');
		const before = workspace.overviewFor(other);
		expect(before.filtered).toBe(false);
		expect(before.sort).toEqual({ column: 'name', direction: 'asc' });

		vi.mocked(api.loadResearchSummaries).mockResolvedValue(
			summariesResponse('wl-2', [notAssessedEntry('IBM')])
		);
		sync(workspace, 'wl-2', ['IBM']);
		await flush();

		expect(workspace.overviewNameFilter).toBe('');
		expect(workspace.overviewStatusFilter).toBe('all');
		expect(workspace.overviewSort).toEqual({ column: 'name', direction: 'asc' });
		expect(workspace.overviewFor(other).filtered).toBe(false);
	});

	it('keeps filters and sort when a transition to another Watchlist never succeeds', async () => {
		const { workspace, wl } = await loaded();
		workspace.setOverviewNameFilter('aapl');
		workspace.changeOverviewSort('symbol');
		// A failed switch never reaches the membership sync (the page passes `undefined`).
		workspace.syncMembership(undefined);
		const overview = workspace.overviewFor(wl);
		expect(overview.filters.nameFilter).toBe('aapl');
		expect(overview.sort.column).toBe('symbol');
	});
});

describe('isolation and save consistency', () => {
	it('does not let a late answer of the previous Watchlist populate the current overview', async () => {
		const first = deferred<ReturnType<typeof summariesResponse>>();
		const { workspace, api } = create();
		vi.mocked(api.loadResearchSummaries)
			.mockReturnValueOnce(first.promise)
			.mockResolvedValueOnce(summariesResponse('wl-2', [assessedEntry('IBM', 5)]));

		sync(workspace, 'wl-1', ['AAPL']);
		sync(workspace, 'wl-2', ['IBM']);
		await flush();

		first.resolve(
			summariesResponse('wl-1', [assessedEntry('AAPL', 5, { thesisStatus: 'AT_RISK' })])
		);
		await flush();

		const overview = workspace.overviewFor(source('wl-2', 'IBM'));
		expect(overview.counts.byStatus.intact).toBe(1);
		expect(overview.counts.total).toBe(1);
		// Another Watchlist's statuses are loading, never the previous one's.
		expect(workspace.overviewFor(source('wl-1', 'AAPL')).counts.byStatus.loading).toBe(1);
	});

	it('updates the status and the counts after a successful save, with revision-safe merging', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchSummaries).mockResolvedValue(
			summariesResponse('wl-1', [notAssessedEntry('AAPL'), notAssessedEntry('MSFT')])
		);
		sync(workspace, 'wl-1', ['AAPL', 'MSFT']);
		await flush();
		const wl = source('wl-1', 'AAPL', 'MSFT');
		expect(workspace.overviewFor(wl).counts.byStatus['not-assessed']).toBe(2);

		vi.mocked(api.loadResearchDetail).mockResolvedValueOnce(unassessedDetail('AAPL'));
		workspace.openDrawer('AAPL');
		await flush();
		workspace.startAppend();
		workspace.updateDraft({
			reviewedAt: '2026-12-10',
			reviewType: 'EARNINGS',
			fiscalYear: '2026',
			period: 'Q3',
			thesisStatus: 'AT_RISK'
		});
		vi.mocked(api.appendResearchReview).mockResolvedValue(
			mutationResponse(
				assessedDetail('AAPL', {
					revision: 9,
					symbolRevision: 1,
					summary: { thesisStatus: 'AT_RISK' }
				})
			)
		);
		await workspace.saveDraft();

		const overview = workspace.overviewFor(wl);
		expect(overview.counts.byStatus['at-risk']).toBe(1);
		expect(overview.counts.byStatus['not-assessed']).toBe(1);
		expect(overview.counts.confirmed).toBe(2);
		expect(api.loadResearchSummaries).toHaveBeenCalledTimes(1);
	});

	it('completes a save for a stock that is filtered out without touching another drawer', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchSummaries).mockResolvedValue(
			summariesResponse('wl-1', [notAssessedEntry('AAPL'), notAssessedEntry('MSFT')])
		);
		sync(workspace, 'wl-1', ['AAPL', 'MSFT']);
		await flush();
		const wl = source('wl-1', 'AAPL', 'MSFT');

		vi.mocked(api.loadResearchDetail).mockResolvedValueOnce(unassessedDetail('AAPL'));
		workspace.openDrawer('AAPL');
		await flush();
		workspace.startAppend();
		workspace.updateDraft({
			reviewedAt: '2026-12-10',
			reviewType: 'EARNINGS',
			fiscalYear: '2026',
			period: 'Q3',
			thesisStatus: 'INTACT'
		});
		const save = deferred<ReturnType<typeof mutationResponse>>();
		vi.mocked(api.appendResearchReview).mockReturnValue(save.promise);
		const saving = workspace.saveDraft();

		// While the save is unresolved the user filters AAPL out of the overview.
		workspace.setOverviewNameFilter('msft');
		expect(workspace.overviewFor(wl).rows.map((row) => row.symbol)).toEqual(['MSFT']);

		save.resolve(mutationResponse(assessedDetail('AAPL', { revision: 9, symbolRevision: 1 })));
		await saving;

		const overview = workspace.overviewFor(wl);
		expect(overview.rows.map((row) => row.symbol)).toEqual(['MSFT']);
		expect(overview.counts.byStatus.intact).toBe(1);
		expect(workspace.drawer?.symbol).toBe('AAPL');
	});
});
