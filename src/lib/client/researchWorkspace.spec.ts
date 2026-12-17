import { describe, expect, it, vi } from 'vitest';
import type { AppendResearchReviewRequest, EditResearchReviewRequest } from '../shared/researchApi';
import { ResearchApiError } from './researchApi';
import {
	assessedDetail,
	assessedEntry,
	deferred,
	fakeResearchApi,
	flush,
	GENERATION_A,
	GENERATION_B,
	mutationResponse,
	notAssessedEntry,
	review,
	summariesResponse,
	unassessedDetail
} from './researchTestFixtures';
import { ResearchWorkspace, type ResearchWorkspaceOptions } from './researchWorkspace.svelte';
import type { InvestmentAllocationResponse, WatchlistView } from './watchlistApi';
import { WatchlistWorkspace } from './watchlistWorkspace.svelte';
import type { WatchlistShellApi } from './watchlistShell';

const NOW = new Date(2026, 11, 13, 10, 0, 0); // local 2026-12-13

function create(
	api = fakeResearchApi(),
	options: Partial<ResearchWorkspaceOptions> = {}
): { workspace: ResearchWorkspace; api: ReturnType<typeof fakeResearchApi> } {
	let keyCounter = 0;
	const workspace = new ResearchWorkspace({
		api,
		now: () => NOW,
		createRetryKey: () => `key-${++keyCounter}`,
		...options
	});
	return { workspace, api };
}

function membership(watchlistId: string, ...symbols: string[]) {
	return { watchlistId, symbols };
}

function apiError(code: string, status: number, details?: ResearchApiError['details']) {
	return new ResearchApiError(code, `server text for ${code}`, status, details);
}

/** Opens the drawer for an assessed symbol and settles the detail read. */
async function openAssessed(
	workspace: ResearchWorkspace,
	api: ReturnType<typeof fakeResearchApi>,
	symbol = 'AAPL',
	detailOptions: Parameters<typeof assessedDetail>[1] = {}
) {
	vi.mocked(api.loadResearchDetail).mockResolvedValueOnce(assessedDetail(symbol, detailOptions));
	workspace.openDrawer(symbol);
	await flush();
}

async function openUnassessed(
	workspace: ResearchWorkspace,
	api: ReturnType<typeof fakeResearchApi>,
	symbol = 'AAPL'
) {
	vi.mocked(api.loadResearchDetail).mockResolvedValueOnce(unassessedDetail(symbol));
	workspace.openDrawer(symbol);
	await flush();
}

function fillValidAppend(workspace: ResearchWorkspace, extra = {}) {
	workspace.updateDraft({
		reviewedAt: '2026-12-10',
		reviewType: 'EARNINGS',
		fiscalYear: '2026',
		period: 'Q3',
		thesisStatus: 'INTACT',
		...extra
	});
}

// ---------------------------------------------------------------------------
// Summaries
// ---------------------------------------------------------------------------

describe('summary loading and coverage', () => {
	it('is loading until the authoritative response arrives, then distinguishes every state', async () => {
		const pending = deferred<ReturnType<typeof summariesResponse>>();
		const { workspace, api } = create();
		vi.mocked(api.loadResearchSummaries).mockReturnValue(pending.promise);

		workspace.syncMembership(membership('wl-1', 'AAPL', 'MSFT', 'bad symbol'));
		expect(workspace.indicatorFor('wl-1', 'AAPL')).toEqual({ kind: 'loading' });

		pending.resolve(
			summariesResponse('wl-1', [
				assessedEntry('AAPL', 5, { thesisStatus: 'AT_RISK' }),
				notAssessedEntry('MSFT'),
				{ status: 'UNAVAILABLE', symbol: 'bad symbol', reason: 'INVALID_SYMBOL' }
			])
		);
		await flush();

		expect(workspace.summaryStatus).toBe('loaded');
		expect(workspace.indicatorFor('wl-1', 'AAPL')).toMatchObject({
			kind: 'assessed',
			summary: { thesisStatus: 'AT_RISK' }
		});
		expect(workspace.indicatorFor('wl-1', 'MSFT')).toEqual({ kind: 'not-assessed' });
		expect(workspace.indicatorFor('wl-1', 'bad symbol')).toEqual({ kind: 'unavailable' });
	});

	it('never counts an uncovered symbol as Not assessed (membership truncation)', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchSummaries).mockResolvedValue(
			summariesResponse('wl-1', [notAssessedEntry('AAPL')], { truncated: true })
		);

		workspace.syncMembership(membership('wl-1', 'AAPL', 'LATE'));
		await flush();

		expect(workspace.membershipTruncated).toBe(true);
		expect(workspace.indicatorFor('wl-1', 'AAPL')).toEqual({ kind: 'not-assessed' });
		expect(workspace.indicatorFor('wl-1', 'LATE')).toEqual({ kind: 'unknown', truncated: true });
	});

	it('reports Research unavailable on failure, never Not assessed, and retries explicitly', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchSummaries)
			.mockRejectedValueOnce(apiError('PERSISTENCE_ERROR', 500))
			.mockResolvedValueOnce(summariesResponse('wl-1', [notAssessedEntry('AAPL')]));

		workspace.syncMembership(membership('wl-1', 'AAPL'));
		await flush();
		expect(workspace.summaryStatus).toBe('unavailable');
		expect(workspace.indicatorFor('wl-1', 'AAPL')).toEqual({ kind: 'unavailable' });

		// The same membership is not retried implicitly.
		workspace.syncMembership(membership('wl-1', 'AAPL'));
		await flush();
		expect(api.loadResearchSummaries).toHaveBeenCalledTimes(1);

		workspace.retrySummaries();
		await flush();
		expect(api.loadResearchSummaries).toHaveBeenCalledTimes(2);
		expect(workspace.indicatorFor('wl-1', 'AAPL')).toEqual({ kind: 'not-assessed' });
	});

	it('makes no request for an unchanged membership, a removal or a repeated snapshot', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchSummaries).mockResolvedValue(
			summariesResponse('wl-1', [notAssessedEntry('AAPL'), notAssessedEntry('MSFT')])
		);
		workspace.syncMembership(membership('wl-1', 'AAPL', 'MSFT'));
		await flush();

		workspace.syncMembership(membership('wl-1', 'AAPL', 'MSFT'));
		workspace.syncMembership(membership('wl-1', 'AAPL'));
		workspace.syncMembership(undefined);
		await flush();

		expect(api.loadResearchSummaries).toHaveBeenCalledTimes(1);
	});

	it('makes no request for an empty Watchlist and requests once a stock appears', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchSummaries).mockResolvedValue(
			summariesResponse('wl-1', [notAssessedEntry('AAPL')])
		);

		workspace.syncMembership(membership('wl-1'));
		await flush();
		expect(api.loadResearchSummaries).not.toHaveBeenCalled();
		expect(workspace.summaryStatus).toBe('loaded');

		workspace.syncMembership(membership('wl-1', 'AAPL'));
		await flush();
		expect(api.loadResearchSummaries).toHaveBeenCalledTimes(1);
		expect(workspace.indicatorFor('wl-1', 'AAPL')).toEqual({ kind: 'not-assessed' });
	});

	it('requests again only when a stock is not yet covered', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchSummaries)
			.mockResolvedValueOnce(summariesResponse('wl-1', [notAssessedEntry('AAPL')]))
			.mockResolvedValueOnce(
				summariesResponse('wl-1', [notAssessedEntry('AAPL'), assessedEntry('MSFT')])
			);
		workspace.syncMembership(membership('wl-1', 'AAPL'));
		await flush();

		workspace.syncMembership(membership('wl-1', 'AAPL', 'MSFT'));
		await flush();

		expect(api.loadResearchSummaries).toHaveBeenCalledTimes(2);
		expect(workspace.indicatorFor('wl-1', 'MSFT').kind).toBe('assessed');
	});

	it('never shows another Watchlist’s status and ignores its late response', async () => {
		const first = deferred<ReturnType<typeof summariesResponse>>();
		const second = deferred<ReturnType<typeof summariesResponse>>();
		const { workspace, api } = create();
		vi.mocked(api.loadResearchSummaries)
			.mockReturnValueOnce(first.promise)
			.mockReturnValueOnce(second.promise);

		workspace.syncMembership(membership('wl-1', 'AAPL'));
		workspace.syncMembership(membership('wl-2', 'AAPL'));

		first.resolve(
			summariesResponse('wl-1', [assessedEntry('AAPL', 5, { thesisStatus: 'AT_RISK' })])
		);
		await flush();
		// wl-1's answer arrives after wl-2 was requested: not applied.
		expect(workspace.indicatorFor('wl-2', 'AAPL')).toEqual({ kind: 'loading' });
		expect(workspace.indicatorFor('wl-1', 'AAPL')).toEqual({ kind: 'loading' });

		second.resolve(summariesResponse('wl-2', [notAssessedEntry('AAPL')]));
		await flush();
		expect(workspace.indicatorFor('wl-2', 'AAPL')).toEqual({ kind: 'not-assessed' });
	});

	it('applies only the latest of overlapping summary requests', async () => {
		const older = deferred<ReturnType<typeof summariesResponse>>();
		const newer = deferred<ReturnType<typeof summariesResponse>>();
		const { workspace, api } = create();
		vi.mocked(api.loadResearchSummaries)
			.mockReturnValueOnce(older.promise)
			.mockReturnValueOnce(newer.promise);
		workspace.syncMembership(membership('wl-1', 'AAPL'));
		workspace.syncMembership(membership('wl-1', 'AAPL', 'MSFT'));

		newer.resolve(summariesResponse('wl-1', [assessedEntry('AAPL', 6), notAssessedEntry('MSFT')]));
		await flush();
		older.resolve(summariesResponse('wl-1', [notAssessedEntry('AAPL')]));
		await flush();

		expect(workspace.indicatorFor('wl-1', 'AAPL').kind).toBe('assessed');
		expect(workspace.indicatorFor('wl-1', 'MSFT').kind).toBe('not-assessed');
	});

	it('shares one Research identity between stored forms of a symbol', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchSummaries).mockResolvedValue(
			summariesResponse('wl-1', [assessedEntry('aapl', 5, {}, 'AAPL'), assessedEntry('AAPL', 5)])
		);
		workspace.syncMembership(membership('wl-1', 'aapl', 'AAPL'));
		await flush();

		expect(workspace.indicatorFor('wl-1', 'aapl')).toEqual(workspace.indicatorFor('wl-1', 'AAPL'));
	});

	it('keeps independent state per workspace instance', async () => {
		const one = create();
		const two = create();
		vi.mocked(one.api.loadResearchSummaries).mockResolvedValue(
			summariesResponse('wl-1', [assessedEntry('AAPL')])
		);
		one.workspace.syncMembership(membership('wl-1', 'AAPL'));
		await flush();

		expect(one.workspace.indicatorFor('wl-1', 'AAPL').kind).toBe('assessed');
		expect(two.workspace.indicatorFor('wl-1', 'AAPL')).toEqual({ kind: 'loading' });
		expect(two.api.loadResearchSummaries).not.toHaveBeenCalled();
	});

	it('does not let a late older summary overwrite a newer confirmed save', async () => {
		const staleSummaries = deferred<ReturnType<typeof summariesResponse>>();
		const { workspace, api } = create();
		vi.mocked(api.loadResearchSummaries).mockReturnValue(staleSummaries.promise);
		workspace.syncMembership(membership('wl-1', 'AAPL', 'MSFT'));

		// A save for AAPL commits at symbol revision 9 while the summary read is in flight.
		await openUnassessed(workspace, api, 'AAPL');
		workspace.startAppend();
		fillValidAppend(workspace);
		const saved = assessedDetail('AAPL', {
			revision: 9,
			symbolRevision: 9,
			summary: { thesisStatus: 'AT_RISK' }
		});
		vi.mocked(api.appendResearchReview).mockResolvedValue(mutationResponse(saved));
		await workspace.saveDraft();
		expect(workspace.indicatorFor('wl-1', 'AAPL')).toMatchObject({ kind: 'loading' });

		// The summary read was issued before the save and still says AAPL is not assessed.
		staleSummaries.resolve(
			summariesResponse('wl-1', [notAssessedEntry('AAPL'), notAssessedEntry('MSFT')], {
				revision: 8
			})
		);
		await flush();

		expect(workspace.indicatorFor('wl-1', 'AAPL')).toMatchObject({
			kind: 'assessed',
			summary: { thesisStatus: 'AT_RISK' }
		});
		expect(workspace.indicatorFor('wl-1', 'MSFT')).toEqual({ kind: 'not-assessed' });
	});
});

// ---------------------------------------------------------------------------
// Generation changes
// ---------------------------------------------------------------------------

describe('generation changes', () => {
	it('discards a response of another generation, invalidates the cache and reloads', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchSummaries)
			.mockResolvedValueOnce(summariesResponse('wl-1', [assessedEntry('AAPL')]))
			.mockResolvedValueOnce(
				summariesResponse('wl-1', [notAssessedEntry('AAPL')], { generation: GENERATION_B })
			)
			.mockResolvedValueOnce(
				summariesResponse('wl-1', [notAssessedEntry('AAPL')], { generation: GENERATION_B })
			);
		workspace.syncMembership(membership('wl-1', 'AAPL'));
		await flush();
		expect(workspace.indicatorFor('wl-1', 'AAPL').kind).toBe('assessed');

		workspace.syncMembership(membership('wl-1', 'AAPL', 'MSFT'));
		await flush();

		// The mismatching response was discarded and an authoritative reload followed.
		expect(api.loadResearchSummaries).toHaveBeenCalledTimes(3);
		expect(workspace.indicatorFor('wl-1', 'AAPL')).toEqual({ kind: 'not-assessed' });
		expect(workspace.notices.map((notice) => notice.id)).toContain('research-reloaded');
	});

	it('cannot be switched back by a delayed pre-recovery response', async () => {
		const delayedOld = deferred<ReturnType<typeof summariesResponse>>();
		const { workspace, api } = create();
		vi.mocked(api.loadResearchSummaries)
			.mockResolvedValueOnce(
				summariesResponse('wl-1', [notAssessedEntry('AAPL')], { generation: GENERATION_B })
			)
			.mockReturnValueOnce(delayedOld.promise)
			.mockResolvedValue(
				summariesResponse('wl-1', [notAssessedEntry('AAPL'), notAssessedEntry('MSFT')], {
					generation: GENERATION_B
				})
			);
		workspace.syncMembership(membership('wl-1', 'AAPL'));
		await flush();

		// A newer request is outstanding; a detail read of the OLD generation then arrives first.
		workspace.syncMembership(membership('wl-1', 'AAPL', 'MSFT'));
		vi.mocked(api.loadResearchDetail)
			.mockResolvedValueOnce(
				assessedDetail('MSFT', { generation: GENERATION_A, symbolRevision: 3 })
			)
			.mockResolvedValue(unassessedDetail('MSFT', { generation: GENERATION_B }));
		workspace.openDrawer('MSFT');
		await flush();

		// The old-generation detail was discarded; everything was reloaded from the new generation.
		expect(workspace.drawer?.detail?.version.generation).toBe(GENERATION_B);
		expect(workspace.drawer?.detail?.assessed).toBe(false);

		// A very late pre-recovery summary response (old generation) arrives afterwards.
		delayedOld.resolve(
			summariesResponse('wl-1', [assessedEntry('AAPL'), assessedEntry('MSFT')], {
				generation: GENERATION_A
			})
		);
		await flush();
		expect(workspace.indicatorFor('wl-1', 'AAPL')).toEqual({ kind: 'not-assessed' });
		expect(workspace.indicatorFor('wl-1', 'MSFT')).toEqual({ kind: 'not-assessed' });
	});

	it('does not reload forever when two reads keep disagreeing about the generation', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchSummaries).mockImplementation(() =>
			Promise.resolve(
				summariesResponse('wl-1', [notAssessedEntry('AAPL')], { generation: GENERATION_A })
			)
		);
		vi.mocked(api.loadResearchDetail).mockImplementation(() =>
			Promise.resolve(unassessedDetail('AAPL', { generation: GENERATION_B }))
		);
		workspace.syncMembership(membership('wl-1', 'AAPL'));
		workspace.openDrawer('AAPL');
		await flush();

		expect(vi.mocked(api.loadResearchSummaries).mock.calls.length).toBeLessThanOrEqual(6);
		expect(vi.mocked(api.loadResearchDetail).mock.calls.length).toBeLessThanOrEqual(6);
		expect(workspace.drawer?.detailStatus).toBe('unavailable');
	});
});

// ---------------------------------------------------------------------------
// Drawer and detail
// ---------------------------------------------------------------------------

describe('detail drawer', () => {
	it('loads an assessed detail and a confirmed absence as separate states', async () => {
		const { workspace, api } = create();
		await openAssessed(workspace, api, 'AAPL');
		expect(workspace.drawer?.detailStatus).toBe('loaded');
		expect(workspace.drawer?.detail?.assessed).toBe(true);
		expect(workspace.drawerMode).toBe('view');

		expect(workspace.closeDrawer()).toBe(true);
		await openUnassessed(workspace, api, 'MSFT');
		expect(workspace.drawer?.detail?.assessed).toBe(false);
		expect(workspace.indicatorFor(undefined, 'MSFT').kind).toBe('loading');
	});

	it('is unavailable (not a blank form) when the read fails, and reloads on demand', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchDetail)
			.mockRejectedValueOnce(apiError('PERSISTENCE_ERROR', 500))
			.mockResolvedValueOnce(unassessedDetail('AAPL'));
		workspace.openDrawer('AAPL');
		await flush();

		expect(workspace.drawer?.detailStatus).toBe('unavailable');
		expect(workspace.drawer?.detail).toBeUndefined();
		workspace.startAppend();
		expect(workspace.drawerMode).toBe('view');

		workspace.reloadDetail();
		await flush();
		expect(workspace.drawer?.detailStatus).toBe('loaded');
	});

	it('opens an invalid stored symbol as unavailable without a request', () => {
		const { workspace, api } = create();
		workspace.openDrawer('bad symbol');

		expect(workspace.drawer?.detailStatus).toBe('unavailable');
		expect(workspace.drawer?.symbolValid).toBe(false);
		expect(api.loadResearchDetail).not.toHaveBeenCalled();
	});

	it('canonicalizes the symbol so aapl and AAPL are one Research identity', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchDetail).mockResolvedValueOnce(assessedDetail('AAPL'));
		workspace.openDrawer('aapl');
		await flush();

		expect(api.loadResearchDetail).toHaveBeenCalledWith('AAPL');
		expect(workspace.drawer?.symbol).toBe('AAPL');
	});

	it('ignores a late AAPL detail after switching to MSFT, but keeps it as confirmed state', async () => {
		const lateAapl = deferred<ReturnType<typeof assessedDetail>>();
		const { workspace, api } = create();
		vi.mocked(api.loadResearchDetail)
			.mockReturnValueOnce(lateAapl.promise)
			.mockResolvedValueOnce(assessedDetail('MSFT', { summary: { thesisStatus: 'AT_RISK' } }));
		workspace.openDrawer('AAPL');
		workspace.openDrawer('MSFT');
		await flush();

		lateAapl.resolve(assessedDetail('AAPL'));
		await flush();

		expect(workspace.drawer?.symbol).toBe('MSFT');
		expect(workspace.drawer?.detail?.symbol).toBe('MSFT');
	});

	it('discards an older detail than a confirmed save and reads again', async () => {
		const { workspace, api } = create();
		await openAssessed(workspace, api, 'AAPL', { symbolRevision: 9 });
		vi.mocked(api.loadResearchDetail)
			.mockResolvedValueOnce(assessedDetail('AAPL', { symbolRevision: 4 })) // stale
			.mockResolvedValueOnce(assessedDetail('AAPL', { symbolRevision: 9 }));

		workspace.reloadDetail();
		await flush();

		expect(workspace.drawer?.detail?.version.symbolRevision).toBe(9);
		expect(api.loadResearchDetail).toHaveBeenCalledTimes(3);
	});

	it('requires confirmation before switching symbol with a dirty draft', async () => {
		const confirmDiscard = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
		const { workspace, api } = create(undefined, { confirmDiscard });
		await openAssessed(workspace, api, 'AAPL');
		workspace.startAppend();
		workspace.updateDraft({ comment: 'unsaved' });

		expect(workspace.openDrawer('MSFT')).toBe(false);
		expect(workspace.drawer?.symbol).toBe('AAPL');
		expect(workspace.activeDraft?.values.comment).toBe('unsaved');

		vi.mocked(api.loadResearchDetail).mockResolvedValueOnce(assessedDetail('MSFT'));
		expect(workspace.openDrawer('MSFT')).toBe(true);
		await flush();
		expect(workspace.drawer?.symbol).toBe('MSFT');
		expect(workspace.activeDraft).toBeUndefined();
		expect(confirmDiscard).toHaveBeenCalledTimes(2);
	});

	it('closes a clean drawer without asking and a dirty one only after confirmation', async () => {
		const confirmDiscard = vi.fn().mockReturnValue(false);
		const { workspace, api } = create(undefined, { confirmDiscard });
		await openAssessed(workspace, api);
		workspace.startAppend(); // untouched defaults are not a dirty draft

		expect(workspace.closeDrawer()).toBe(true);
		expect(confirmDiscard).not.toHaveBeenCalled();

		await openAssessed(workspace, api);
		workspace.startEdit();
		workspace.updateDraft({ comment: 'changed' });
		expect(workspace.closeDrawer()).toBe(false);
		expect(workspace.drawer).toBeDefined();
		confirmDiscard.mockReturnValue(true);
		expect(workspace.closeDrawer()).toBe(true);
		expect(workspace.drawer).toBeUndefined();
	});

	it('asks before replacing a dirty draft by another mode', async () => {
		const confirmDiscard = vi.fn().mockReturnValue(false);
		const { workspace, api } = create(undefined, { confirmDiscard });
		await openAssessed(workspace, api);
		workspace.startEdit();
		workspace.updateDraft({ comment: 'changed' });

		workspace.startAppend();

		expect(confirmDiscard).toHaveBeenCalledTimes(1);
		expect(workspace.drawerMode).toBe('edit');
	});
});

// ---------------------------------------------------------------------------
// Appending and correcting
// ---------------------------------------------------------------------------

describe('append', () => {
	it('starts with the local-today default and sends the first review with explicit preconditions', async () => {
		const { workspace, api } = create();
		await openUnassessed(workspace, api);
		workspace.startAppend();
		expect(workspace.activeDraft?.values.reviewedAt).toBe('2026-12-13');

		fillValidAppend(workspace, { monitoringFocus: 'Margins' });
		const saved = assessedDetail('AAPL', { revision: 8, symbolRevision: 8 });
		vi.mocked(api.appendResearchReview).mockResolvedValue(mutationResponse(saved));
		await workspace.saveDraft();

		const [symbol, request] = vi.mocked(api.appendResearchReview).mock.calls[0];
		expect(symbol).toBe('AAPL');
		expect(request).toMatchObject({
			retryKey: 'key-1',
			expectedGeneration: GENERATION_A,
			expectedSymbolRevision: 0,
			reviewedAt: '2026-12-10',
			reviewType: 'EARNINGS',
			reportingPeriod: { fiscalYear: 2026, period: 'Q3' },
			thesisStatus: 'INTACT',
			monitoringFocus: 'Margins'
		});
	});

	it('distinguishes omitted, null and explicit values for frequency and override', async () => {
		const { workspace, api } = create();
		await openAssessed(workspace, api);
		workspace.startAppend();
		fillValidAppend(workspace); // INHERIT / DEFAULT
		vi.mocked(api.appendResearchReview).mockResolvedValue(
			mutationResponse(assessedDetail('AAPL', { symbolRevision: 6 }))
		);
		await workspace.saveDraft();
		const inherited = vi.mocked(api.appendResearchReview).mock.calls[0][1];
		expect('reviewFrequency' in inherited).toBe(false);
		expect('nextReviewPeriodOverride' in inherited).toBe(false);

		await openAssessed(workspace, api, 'MSFT');
		workspace.startAppend();
		fillValidAppend(workspace, { frequency: 'NONE', overrideChoice: 'NONE' });
		await workspace.saveDraft();
		const cleared = vi.mocked(api.appendResearchReview).mock
			.calls[1][1] as AppendResearchReviewRequest;
		expect(cleared.reviewFrequency).toBeNull();
		expect(cleared.nextReviewPeriodOverride).toBeNull();

		await openAssessed(workspace, api, 'NVDA');
		workspace.startAppend();
		fillValidAppend(workspace, {
			frequency: 'SEMI_ANNUALLY',
			overrideChoice: 'SET',
			overrideFiscalYear: '2027',
			overridePeriod: 'H1'
		});
		await workspace.saveDraft();
		const explicit = vi.mocked(api.appendResearchReview).mock
			.calls[2][1] as AppendResearchReviewRequest;
		expect(explicit.reviewFrequency).toBe('SEMI_ANNUALLY');
		expect(explicit.nextReviewPeriodOverride).toEqual({ fiscalYear: 2027, period: 'H1' });
	});

	it('does not send an invalid draft and shows field errors after the attempt', async () => {
		const { workspace, api } = create();
		await openUnassessed(workspace, api);
		workspace.startAppend();
		expect(workspace.fieldErrors).toEqual({});

		await workspace.saveDraft();

		expect(api.appendResearchReview).not.toHaveBeenCalled();
		expect(workspace.fieldErrors.thesisStatus).toBeDefined();
		// The fiscal year is preselected, so only the missing period is reported.
		expect(workspace.fieldErrors.period).toBeDefined();
		expect(workspace.fieldErrors.fiscalYear).toBeUndefined();
		expect(workspace.preview.kind).toBe('none');
	});

	it('preselects the calendar year for a first review and keeps the untouched form clean', async () => {
		const { workspace, api } = create();
		await openUnassessed(workspace, api);
		workspace.startAppend();
		expect(workspace.activeDraft?.values.fiscalYear).toBe('2026');
		expect(workspace.activeDraftDirty).toBe(false);
	});

	it('preselects the last reviewed fiscal year for a later review', async () => {
		const { workspace, api } = create();
		await openAssessed(workspace, api, 'AAPL', {
			summary: { lastReviewedEarningsPeriod: { fiscalYear: 2025, period: 'Q3' } }
		});
		workspace.startAppend();
		expect(workspace.activeDraft?.values.fiscalYear).toBe('2025');
		expect(workspace.activeDraftDirty).toBe(false);
	});

	it('preserves the stored fiscal year of a correction', async () => {
		const { workspace, api } = create();
		await openAssessed(workspace, api, 'AAPL', {
			review: { reportingPeriod: { fiscalYear: 2019, period: 'Q2' } },
			summary: { lastReviewedEarningsPeriod: { fiscalYear: 2025, period: 'Q3' } }
		});
		workspace.startEdit();
		expect(workspace.activeDraft?.values.fiscalYear).toBe('2019');
	});

	it('does not overwrite an explicitly chosen year when other fields change', async () => {
		const { workspace, api } = create();
		await openUnassessed(workspace, api);
		workspace.startAppend();
		workspace.updateDraft({ fiscalYear: '2031' });
		workspace.updateDraft({ reviewType: 'EVENT_DRIVEN' });
		workspace.updateDraft({ thesisStatus: 'AT_RISK', period: 'Q2' });
		expect(workspace.activeDraft?.values.fiscalYear).toBe('2031');
		workspace.updateDraft({ fiscalYear: '' });
		expect(workspace.activeDraft?.values.fiscalYear).toBe('');
	});

	it('guards against duplicate submission while a save is in flight', async () => {
		const pending = deferred<ReturnType<typeof mutationResponse>>();
		const { workspace, api } = create();
		await openUnassessed(workspace, api);
		workspace.startAppend();
		fillValidAppend(workspace);
		vi.mocked(api.appendResearchReview).mockReturnValue(pending.promise);

		void workspace.saveDraft();
		void workspace.saveDraft();
		await flush();

		expect(api.appendResearchReview).toHaveBeenCalledTimes(1);
		expect(workspace.canSave).toBe(false);
		workspace.updateDraft({ comment: 'ignored while saving' });
		expect(workspace.activeDraft?.values.comment).toBe('');
	});

	it('merges the authoritative result, leaves the form and updates the indicator', async () => {
		const { workspace, api } = create();
		vi.mocked(api.loadResearchSummaries).mockResolvedValue(
			summariesResponse('wl-1', [notAssessedEntry('AAPL')])
		);
		workspace.syncMembership(membership('wl-1', 'AAPL'));
		await openUnassessed(workspace, api);
		workspace.startAppend();
		fillValidAppend(workspace, { thesisStatus: 'AT_RISK' });
		vi.mocked(api.appendResearchReview).mockResolvedValue(
			mutationResponse(
				assessedDetail('AAPL', { symbolRevision: 8, summary: { thesisStatus: 'AT_RISK' } })
			)
		);

		await workspace.saveDraft();

		expect(workspace.drawerMode).toBe('view');
		expect(workspace.activeDraft).toBeUndefined();
		expect(workspace.drawer?.detail?.assessed).toBe(true);
		expect(workspace.drawer?.feedback?.message).toBe('Review for AAPL saved.');
		expect(workspace.indicatorFor('wl-1', 'AAPL')).toMatchObject({
			kind: 'assessed',
			summary: { thesisStatus: 'AT_RISK' }
		});
	});

	it('reports a backdated append honestly: the saved review did not become current', async () => {
		const { workspace, api } = create();
		await openAssessed(workspace, api);
		workspace.startAppend();
		fillValidAppend(workspace, { reviewedAt: '2025-01-01' });
		const resulting = assessedDetail('AAPL', { symbolRevision: 6 }); // current stays review-1
		vi.mocked(api.appendResearchReview).mockResolvedValue(
			mutationResponse(resulting, { reviewId: 'backdated-9' })
		);

		await workspace.saveDraft();

		expect(workspace.drawer?.feedback?.message).toContain('did not change');
		expect(workspace.drawer?.detail?.assessed && workspace.drawer.detail.currentReview.id).toBe(
			'review-1'
		);
	});
});

describe('correction', () => {
	it('echoes stored values and always sends both three-state fields explicitly', async () => {
		const { workspace, api } = create();
		await openAssessed(workspace, api, 'AAPL', {
			review: {
				reviewFrequency: undefined,
				nextReviewPeriodOverride: { fiscalYear: 2027, period: 'Q1' }
			}
		});
		workspace.startEdit();
		expect(workspace.activeDraft?.values).toMatchObject({
			frequency: 'NONE',
			overrideChoice: 'SET',
			overrideFiscalYear: '2027',
			overridePeriod: 'Q1'
		});

		workspace.updateDraft({ comment: 'Corrected.' });
		vi.mocked(api.editResearchReview).mockResolvedValue(
			mutationResponse(
				assessedDetail('AAPL', { symbolRevision: 6, review: { comment: 'Corrected.' } })
			)
		);
		await workspace.saveDraft();

		const [symbol, reviewId, request] = vi.mocked(api.editResearchReview).mock.calls[0];
		expect(symbol).toBe('AAPL');
		expect(reviewId).toBe('review-1');
		const edit = request as EditResearchReviewRequest;
		expect(edit.reviewFrequency).toBeNull();
		expect(edit.nextReviewPeriodOverride).toEqual({ fiscalYear: 2027, period: 'Q1' });
		expect(edit.expectedSymbolRevision).toBe(5);
		expect(edit.comment).toBe('Corrected.');
	});

	it('supports explicit clearing of frequency and override on a correction', async () => {
		const { workspace, api } = create();
		await openAssessed(workspace, api, 'AAPL', {
			review: { nextReviewPeriodOverride: { fiscalYear: 2027, period: 'Q1' } }
		});
		workspace.startEdit();
		workspace.updateDraft({ frequency: 'NONE', overrideChoice: 'NONE' });
		vi.mocked(api.editResearchReview).mockResolvedValue(
			mutationResponse(assessedDetail('AAPL', { symbolRevision: 6 }))
		);

		await workspace.saveDraft();

		const edit = vi.mocked(api.editResearchReview).mock.calls[0][2] as EditResearchReviewRequest;
		expect(edit.reviewFrequency).toBeNull();
		expect(edit.nextReviewPeriodOverride).toBeNull();
	});

	it('does not send an unchanged correction (semantic comparison, not text)', async () => {
		const { workspace, api } = create();
		await openAssessed(workspace, api, 'AAPL', {
			review: { comment: 'Line one\nLine two', monitoringFocus: 'Margins' }
		});
		workspace.startEdit();
		// Same content typed differently: surrounding whitespace and CRLF normalize away.
		workspace.updateDraft({ comment: '  Line one\r\nLine two  ', monitoringFocus: ' Margins ' });

		expect(workspace.unchangedCorrection).toBe(true);
		expect(workspace.canSave).toBe(false);
		await workspace.saveDraft();
		expect(api.editResearchReview).not.toHaveBeenCalled();

		workspace.updateDraft({ comment: 'Line one\nLine three' });
		expect(workspace.unchangedCorrection).toBe(false);
		expect(workspace.canSave).toBe(true);
	});
});

// ---------------------------------------------------------------------------
// Retry safety
// ---------------------------------------------------------------------------

describe('ambiguous outcomes and retries', () => {
	async function ambiguousAppend() {
		const { workspace, api } = create();
		await openUnassessed(workspace, api);
		workspace.startAppend();
		fillValidAppend(workspace, { comment: 'Hello' });
		vi.mocked(api.appendResearchReview).mockRejectedValueOnce(apiError('NETWORK_ERROR', 0));
		await workspace.saveDraft();
		return { workspace, api };
	}

	it('keeps the draft and retries with the same key, payload and precondition', async () => {
		const { workspace, api } = await ambiguousAppend();
		expect(workspace.activeDraft?.operation?.status).toBe('ambiguous');
		workspace.updateDraft({ comment: 'edited while unresolved' }); // ignored
		expect(workspace.activeDraft?.values.comment).toBe('Hello');

		vi.mocked(api.appendResearchReview).mockResolvedValueOnce(
			mutationResponse(assessedDetail('AAPL', { symbolRevision: 8 }), { replayed: true })
		);
		await workspace.retrySave();

		const [first, second] = vi.mocked(api.appendResearchReview).mock.calls;
		expect(second[1]).toBe(first[1]); // the identical immutable request object
		expect((second[1] as AppendResearchReviewRequest).retryKey).toBe('key-1');
		expect(Object.isFrozen(second[1])).toBe(true);
		expect(workspace.drawer?.feedback?.message).toContain('already been saved');
		expect(workspace.activeDraft).toBeUndefined();
	});

	it('treats a server failure as unknown, not as rejection', async () => {
		const { workspace, api } = create();
		await openUnassessed(workspace, api);
		workspace.startAppend();
		fillValidAppend(workspace);
		vi.mocked(api.appendResearchReview).mockRejectedValueOnce(apiError('PERSISTENCE_ERROR', 500));

		await workspace.saveDraft();

		expect(workspace.activeDraft?.operation?.status).toBe('ambiguous');
		expect(workspace.activeDraft?.operation?.message).toContain('could not confirm');
	});

	it('requires explicit abandonment, then a reload, before a new intent with a new key', async () => {
		const { workspace, api } = await ambiguousAppend();
		vi.mocked(api.loadResearchDetail).mockResolvedValueOnce(
			unassessedDetail('AAPL', { symbolRevision: 0 })
		);

		workspace.abandonSave();
		expect(workspace.activeDraft?.abandonedPreviousAttempt).toBe(true);
		expect(workspace.canSave).toBe(false);
		await flush();

		expect(workspace.canSave).toBe(true);
		vi.mocked(api.appendResearchReview).mockResolvedValueOnce(
			mutationResponse(assessedDetail('AAPL', { symbolRevision: 9 }))
		);
		await workspace.saveDraft();
		const keys = vi
			.mocked(api.appendResearchReview)
			.mock.calls.map(([, request]) => (request as AppendResearchReviewRequest).retryKey);
		expect(keys).toEqual(['key-1', 'key-2']);
	});

	it('after an abandoned attempt that actually committed, the changed data forces an explicit rebase', async () => {
		const { workspace, api } = await ambiguousAppend();
		vi.mocked(api.loadResearchDetail).mockResolvedValueOnce(
			assessedDetail('AAPL', { revision: 8, symbolRevision: 8 })
		);

		workspace.abandonSave();
		await flush();

		expect(workspace.rebaseRequired).toBe(true);
		expect(workspace.canSave).toBe(false);
		expect(workspace.preview.kind).toBe('none');
		workspace.rebaseDraft();
		expect(workspace.rebaseRequired).toBe(false);
		expect(workspace.canSave).toBe(true);
	});

	it('refuses to retry an intent captured under another storage generation', async () => {
		const { workspace, api } = await ambiguousAppend();
		// The store is renewed: a summary read answers with another generation.
		vi.mocked(api.loadResearchSummaries).mockResolvedValue(
			summariesResponse('wl-1', [notAssessedEntry('AAPL')], { generation: GENERATION_A })
		);
		workspace.syncMembership(membership('wl-1', 'AAPL'));
		await flush();
		vi.mocked(api.loadResearchDetail).mockResolvedValue(
			unassessedDetail('AAPL', { generation: GENERATION_B })
		);
		vi.mocked(api.loadResearchSummaries).mockResolvedValue(
			summariesResponse('wl-1', [notAssessedEntry('AAPL')], { generation: GENERATION_B })
		);
		workspace.retrySummaries();
		await flush();
		vi.mocked(api.appendResearchReview).mockClear();

		await workspace.retrySave();

		expect(api.appendResearchReview).not.toHaveBeenCalled();
		expect(workspace.activeDraft?.operation?.status).toBe('conflict');
		expect(workspace.activeDraft?.requiresReload).toBe(true);
	});
});

describe('definitive rejections and conflicts', () => {
	it('keeps the draft, maps server field reasons and uses a new key for the next attempt', async () => {
		const { workspace, api } = create();
		await openUnassessed(workspace, api);
		workspace.startAppend();
		fillValidAppend(workspace);
		vi.mocked(api.appendResearchReview).mockRejectedValueOnce(
			apiError('INVALID_RESEARCH_REVIEW', 400, {
				fields: [{ field: 'reviewedAt', reason: 'DATE_IN_FUTURE' }]
			})
		);

		await workspace.saveDraft();

		expect(workspace.activeDraft?.operation?.status).toBe('rejected');
		expect(workspace.fieldErrors.reviewedAt).toContain('later than the server allows');
		expect(workspace.activeDraft?.values.reviewedAt).toBe('2026-12-10');
		expect(workspace.canSave).toBe(true);

		workspace.updateDraft({ reviewedAt: '2026-12-09' });
		expect(workspace.fieldErrors.reviewedAt).toBeUndefined();
		vi.mocked(api.appendResearchReview).mockResolvedValueOnce(
			mutationResponse(assessedDetail('AAPL', { symbolRevision: 8 }))
		);
		await workspace.saveDraft();
		const keys = vi
			.mocked(api.appendResearchReview)
			.mock.calls.map(([, request]) => (request as AppendResearchReviewRequest).retryKey);
		expect(keys).toEqual(['key-1', 'key-2']);
	});

	it.each([
		['STORAGE_BUDGET_EXCEEDED', 409],
		['RESEARCH_HISTORY_LIMIT_REACHED', 409],
		['RESEARCH_SYMBOL_LIMIT_REACHED', 409],
		['RESEARCH_RETRY_KEY_REUSED', 409],
		['PAYLOAD_TOO_LARGE', 413],
		['UNAUTHENTICATED', 401]
	])('shows %s as a definitive rejection with understandable wording', async (code, status) => {
		const { workspace, api } = create();
		await openUnassessed(workspace, api);
		workspace.startAppend();
		fillValidAppend(workspace);
		vi.mocked(api.appendResearchReview).mockRejectedValueOnce(apiError(code, status));

		await workspace.saveDraft();

		const operation = workspace.activeDraft?.operation;
		expect(operation?.status).toBe('rejected');
		expect(operation?.message).toBeTruthy();
		expect(operation?.message).not.toContain('server text');
	});

	it('retains the draft on a conflict and blocks saving until the data is reloaded and continued', async () => {
		const { workspace, api } = create();
		await openAssessed(workspace, api);
		workspace.startEdit();
		workspace.updateDraft({ comment: 'My correction' });
		vi.mocked(api.editResearchReview).mockRejectedValueOnce(
			apiError('RESEARCH_CONFLICT', 409, {
				current: { generation: GENERATION_A, revision: 9, symbolRevision: 8 }
			})
		);

		await workspace.saveDraft();

		expect(workspace.activeDraft?.operation?.status).toBe('conflict');
		expect(workspace.activeDraft?.values.comment).toBe('My correction');
		expect(workspace.canSave).toBe(false);
		await workspace.saveDraft();
		expect(api.editResearchReview).toHaveBeenCalledTimes(1); // no silent overwrite

		vi.mocked(api.loadResearchDetail).mockResolvedValueOnce(
			assessedDetail('AAPL', {
				revision: 9,
				symbolRevision: 8,
				review: { id: 'review-1', comment: 'Changed elsewhere' }
			})
		);
		workspace.reloadDetail();
		await flush();
		expect(workspace.rebaseRequired).toBe(true);
		expect(workspace.canSave).toBe(false);

		workspace.rebaseDraft();
		expect(workspace.activeDraft?.mode).toBe('edit');
		expect(workspace.activeDraft?.operation).toBeUndefined();
		expect(workspace.canSave).toBe(true);
		expect(workspace.activeDraft?.base.symbolRevision).toBe(8);
	});

	it('turns a correction whose review is no longer current into a visible new review on rebase', async () => {
		const { workspace, api } = create();
		await openAssessed(workspace, api);
		workspace.startEdit();
		workspace.updateDraft({ comment: 'My correction' });
		vi.mocked(api.editResearchReview).mockRejectedValueOnce(
			apiError('RESEARCH_REVIEW_NOT_EDITABLE', 409)
		);
		await workspace.saveDraft();
		vi.mocked(api.loadResearchDetail).mockResolvedValueOnce(
			assessedDetail('AAPL', { symbolRevision: 8, review: { id: 'review-2' } })
		);
		workspace.reloadDetail();
		await flush();

		workspace.rebaseDraft();

		expect(workspace.activeDraft?.mode).toBe('append');
		expect(workspace.activeDraft?.convertedToAppend).toBe(true);
		expect(workspace.activeDraft?.values.comment).toBe('My correction');
	});

	it('when the conflicting data turns out unchanged, a plain reload clears the conflict', async () => {
		const { workspace, api } = create();
		await openAssessed(workspace, api);
		workspace.startEdit();
		workspace.updateDraft({ comment: 'My correction' });
		vi.mocked(api.editResearchReview).mockRejectedValueOnce(apiError('RESEARCH_CONFLICT', 409));
		await workspace.saveDraft();
		vi.mocked(api.loadResearchDetail).mockResolvedValueOnce(assessedDetail('AAPL'));

		workspace.reloadDetail();
		await flush();

		expect(workspace.rebaseRequired).toBe(false);
		expect(workspace.activeDraft?.operation).toBeUndefined();
		expect(workspace.canSave).toBe(true);
	});
});

// ---------------------------------------------------------------------------
// Saves outliving the drawer
// ---------------------------------------------------------------------------

describe('save lifecycle independent of the drawer', () => {
	async function savingAppend() {
		const pending = deferred<ReturnType<typeof mutationResponse>>();
		const { workspace, api } = create();
		vi.mocked(api.loadResearchSummaries).mockResolvedValue(
			summariesResponse('wl-1', [notAssessedEntry('AAPL'), notAssessedEntry('MSFT')])
		);
		workspace.syncMembership(membership('wl-1', 'AAPL', 'MSFT'));
		await openUnassessed(workspace, api);
		workspace.startAppend();
		fillValidAppend(workspace);
		vi.mocked(api.appendResearchReview).mockReturnValue(pending.promise);
		void workspace.saveDraft();
		await flush();
		return { workspace, api, pending };
	}

	it('does not cancel a save when the drawer closes, and merges a late success with a notice', async () => {
		const { workspace, pending } = await savingAppend();

		expect(workspace.closeDrawer()).toBe(true);
		expect(workspace.drawer).toBeUndefined();
		expect(workspace.notices.at(-1)?.message).toContain('still being saved');

		pending.resolve(
			mutationResponse(
				assessedDetail('AAPL', { symbolRevision: 8, summary: { thesisStatus: 'AT_RISK' } })
			)
		);
		await flush();

		expect(workspace.indicatorFor('wl-1', 'AAPL')).toMatchObject({
			kind: 'assessed',
			summary: { thesisStatus: 'AT_RISK' }
		});
		expect(workspace.notices.at(-1)).toMatchObject({
			kind: 'success',
			message: 'Review for AAPL saved.'
		});
	});

	it('keeps the draft of a save that fails after the drawer closed and restores it on reopening', async () => {
		const { workspace, api, pending } = await savingAppend();
		workspace.closeDrawer();

		pending.reject(apiError('INVALID_RESEARCH_REVIEW', 400, { fields: [] }));
		await flush();

		expect(workspace.notices.at(-1)?.kind).toBe('error');
		vi.mocked(api.loadResearchDetail).mockResolvedValueOnce(unassessedDetail('AAPL'));
		workspace.openDrawer('AAPL');
		await flush();
		expect(workspace.drawerMode).toBe('append');
		expect(workspace.activeDraft?.values.thesisStatus).toBe('INTACT');
		expect(workspace.activeDraft?.operation?.status).toBe('rejected');
	});

	it('does not touch another drawer’s draft or feedback when a save for a different symbol completes', async () => {
		const { workspace, api, pending } = await savingAppend();
		vi.mocked(api.loadResearchDetail).mockResolvedValueOnce(assessedDetail('MSFT'));
		expect(workspace.openDrawer('MSFT')).toBe(true); // a save in flight needs no confirmation
		await flush();
		workspace.startEdit();
		workspace.updateDraft({ comment: 'MSFT draft' });

		pending.resolve(mutationResponse(assessedDetail('AAPL', { symbolRevision: 8 })));
		await flush();

		expect(workspace.drawer?.symbol).toBe('MSFT');
		expect(workspace.activeDraft?.values.comment).toBe('MSFT draft');
		expect(workspace.drawer?.feedback).toBeUndefined();
		expect(workspace.notices.at(-1)?.message).toBe('Review for AAPL saved.');
	});

	it('shows a late failure only on the originating operation, not on a later drawer instance', async () => {
		const { workspace, api, pending } = await savingAppend();
		workspace.closeDrawer();
		vi.mocked(api.loadResearchDetail).mockResolvedValueOnce(assessedDetail('MSFT'));
		workspace.openDrawer('MSFT');
		await flush();

		pending.reject(apiError('NETWORK_ERROR', 0));
		await flush();

		expect(workspace.activeDraft).toBeUndefined();
		expect(workspace.notices.at(-1)?.message).toContain('Open AAPL');
	});

	it('does not merge a success that was issued before a generation change, but still completes the draft', async () => {
		const { workspace, api, pending } = await savingAppend();
		// The generation changes while the save is in flight.
		vi.mocked(api.loadResearchDetail).mockResolvedValue(
			unassessedDetail('AAPL', { generation: GENERATION_B })
		);
		vi.mocked(api.loadResearchSummaries).mockResolvedValue(
			summariesResponse('wl-1', [notAssessedEntry('AAPL')], { generation: GENERATION_B })
		);
		workspace.retrySummaries();
		await flush();

		pending.resolve(mutationResponse(assessedDetail('AAPL', { symbolRevision: 8 })));
		await flush();

		// The old-epoch result is not cached; the indicator comes from the authoritative reload.
		expect(workspace.activeDraft).toBeUndefined();
		expect(workspace.indicatorFor('wl-1', 'AAPL').kind).not.toBe('assessed');
	});

	it('replaces a stale post-save detail read rather than letting it overwrite the saved state', async () => {
		const staleRead = deferred<ReturnType<typeof unassessedDetail>>();
		const { workspace, api } = create();
		vi.mocked(api.loadResearchDetail).mockReturnValueOnce(staleRead.promise);
		workspace.openDrawer('AAPL');
		// While the (stale) read is pending, a save elsewhere is confirmed.
		await flush();
		vi.mocked(api.loadResearchDetail).mockResolvedValueOnce(unassessedDetail('AAPL'));
		workspace.reloadDetail();
		await flush();
		workspace.startAppend();
		fillValidAppend(workspace);
		vi.mocked(api.appendResearchReview).mockResolvedValue(
			mutationResponse(assessedDetail('AAPL', { revision: 9, symbolRevision: 9 }))
		);
		await workspace.saveDraft();

		staleRead.resolve(unassessedDetail('AAPL', { revision: 4 }));
		await flush();

		expect(workspace.drawer?.detail?.assessed).toBe(true);
		expect(workspace.drawer?.detail?.version.symbolRevision).toBe(9);
	});
});

// ---------------------------------------------------------------------------
// Preview
// ---------------------------------------------------------------------------

describe('pre-save preview', () => {
	it('previews only a valid draft that is based on the displayed detail', async () => {
		const { workspace, api } = create();
		await openUnassessed(workspace, api);
		workspace.startAppend();
		expect(workspace.preview.kind).toBe('none');

		fillValidAppend(workspace, { thesisStatus: 'AT_RISK', frequency: 'QUARTERLY' });

		expect(workspace.preview).toMatchObject({
			kind: 'ready',
			after: {
				thesisStatus: 'AT_RISK',
				nextReviewPeriod: { fiscalYear: 2026, period: 'FY' },
				nextReviewPeriodSource: 'automatic'
			}
		});
	});

	it('is exact for a correction that demotes the corrected review', async () => {
		const { workspace, api } = create();
		await openAssessed(workspace, api, 'AAPL', {
			alternativeCurrent: {
				id: 'older',
				createdAt: '2026-09-02T09:00:00.000Z',
				reviewedAt: '2026-09-01',
				reviewType: 'EARNINGS',
				reportingPeriod: { fiscalYear: 2026, period: 'Q2' },
				thesisStatus: 'UNDER_OBSERVATION',
				reviewFrequency: 'SEMI_ANNUALLY'
			},
			summary: { reviewCount: 2 }
		});
		workspace.startEdit();
		workspace.updateDraft({ reviewedAt: '2026-08-01' });

		expect(workspace.preview).toMatchObject({
			kind: 'ready',
			demotesCorrectedReview: true,
			after: { currentReviewId: 'older', thesisStatus: 'UNDER_OBSERVATION', reviewCount: 2 }
		});
	});
});

// ---------------------------------------------------------------------------
// Valuation independence
// ---------------------------------------------------------------------------

describe('independence from Valuation', () => {
	function watchlistApi(): WatchlistShellApi {
		const view: WatchlistView = {
			id: 'wl-1',
			name: 'Main',
			stocks: [{ symbol: 'AAPL', price: 100, currency: 'USD', dividendYield: 0, targetPrice: 120 }],
			warnings: []
		};
		const allocation: InvestmentAllocationResponse = {
			totalSavings: 1000,
			invested: 900,
			allocations: [{ symbol: 'AAPL', factor: 1, savingsAmount: 900 }]
		};
		return {
			loadWatchlists: vi.fn().mockResolvedValue({
				activeWatchlistId: 'wl-1',
				watchlists: [{ id: 'wl-1', name: 'Main' }]
			}),
			selectActiveWatchlist: vi.fn(),
			loadWatchlist: vi.fn().mockResolvedValue(view),
			createWatchlist: vi.fn(),
			deleteActiveWatchlist: vi.fn(),
			addStock: vi.fn(),
			removeStock: vi.fn(),
			setTargetPrice: vi.fn(),
			clearTargetPrice: vi.fn(),
			calculateInvestmentAllocation: vi.fn().mockResolvedValue(allocation)
		};
	}

	it('keeps Valuation usable, busy-free and its allocation intact through Research failures and saves', async () => {
		const valuation = new WatchlistWorkspace(watchlistApi());
		await valuation.load();
		await valuation.calculateAllocation('1000');
		expect(valuation.investmentAllocation).toBeDefined();

		const { workspace, api } = create();
		vi.mocked(api.loadResearchSummaries).mockRejectedValue(apiError('PERSISTENCE_ERROR', 500));
		workspace.syncMembership(membership('wl-1', 'AAPL'));
		await flush();
		expect(workspace.summaryStatus).toBe('unavailable');

		await openUnassessed(workspace, api);
		workspace.startAppend();
		fillValidAppend(workspace);
		const pending = deferred<ReturnType<typeof mutationResponse>>();
		vi.mocked(api.appendResearchReview).mockReturnValue(pending.promise);
		void workspace.saveDraft();
		await flush();

		// A Research save in flight changes nothing about Valuation.
		expect(valuation.managementBusy).toBe(false);
		expect(valuation.investmentAllocation?.invested).toBe(900);
		expect(valuation.visibleStocks.map((stock) => stock.symbol)).toEqual(['AAPL']);

		pending.resolve(mutationResponse(assessedDetail('AAPL', { symbolRevision: 8 })));
		await flush();
		expect(valuation.investmentAllocation?.invested).toBe(900);
		expect(valuation.activeViewStatus).toBe('loaded');
	});

	it('has no Research knowledge in WatchlistWorkspace', () => {
		const valuation = new WatchlistWorkspace(watchlistApi());
		expect(Object.keys(valuation).some((key) => /research/i.test(key))).toBe(false);
		void review;
	});
});
