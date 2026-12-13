import { describe, expect, it } from 'vitest';
import { PersistenceError } from '../persistence/PersistenceError';
import type { WatchlistsDocument } from '../persistence/WatchlistRepository';
import { WatchlistNotFoundError } from '../watchlist/WatchlistServiceErrors';
import { ResearchQueryService } from './ResearchQueryService';
import { ResearchRejectedError, ResearchStoreContractError } from './researchErrors';
import {
	GENERATION,
	assessedDetail,
	fakeResearchRepository,
	fakeWatchlistRepository,
	ok,
	recordingLogger,
	reviewOf,
	summaryOf
} from './researchTestDoubles';

const document = (...symbolLists: string[][]): WatchlistsDocument => ({
	activeWatchlistId: 'wl-1',
	watchlists: symbolLists.map((symbols, index) => ({
		id: `wl-${index + 1}`,
		name: `List ${index + 1}`,
		symbols
	}))
});

function setup(documents: Record<string, WatchlistsDocument> = { 'user-1': document(['AAPL']) }) {
	const research = fakeResearchRepository();
	const watchlists = fakeWatchlistRepository(documents);
	const logger = recordingLogger();
	return {
		research,
		watchlists,
		logger,
		service: new ResearchQueryService(research, watchlists, logger)
	};
}

describe('ResearchQueryService.getWatchlistSummaries', () => {
	it('maps the stored membership: assessed, confirmed not assessed, in stored order, one batched call', async () => {
		const { service, research } = setup({ 'user-1': document(['MSFT', 'AAPL', 'SAP.DE']) });
		research.getSummaries.mockResolvedValue(
			ok({
				generation: GENERATION,
				revision: 7,
				summaries: [{ summary: summaryOf('AAPL'), symbolRevision: 5 }]
			})
		);

		const view = await service.getWatchlistSummaries('user-1', 'wl-1');

		expect(research.getSummaries).toHaveBeenCalledTimes(1);
		expect(research.getSummaries).toHaveBeenCalledWith('user-1', ['MSFT', 'AAPL', 'SAP.DE']);
		expect(view).toEqual({
			watchlistId: 'wl-1',
			version: { generation: GENERATION, revision: 7 },
			membershipTruncated: false,
			entries: [
				{ status: 'NOT_ASSESSED', symbol: 'MSFT', researchSymbol: 'MSFT' },
				{
					status: 'ASSESSED',
					symbol: 'AAPL',
					researchSymbol: 'AAPL',
					symbolRevision: 5,
					summary: summaryOf('AAPL')
				},
				{ status: 'NOT_ASSESSED', symbol: 'SAP.DE', researchSymbol: 'SAP.DE' }
			]
		});
	});

	it('canonicalizes valid legacy symbols and deduplicates the lookup, keeping one entry per stored symbol', async () => {
		const { service, research } = setup({ 'user-1': document([' aapl', 'AAPL', 'msft']) });
		research.getSummaries.mockResolvedValue(
			ok({
				generation: GENERATION,
				revision: 2,
				summaries: [{ summary: summaryOf('AAPL'), symbolRevision: 2 }]
			})
		);

		const view = await service.getWatchlistSummaries('user-1', 'wl-1');

		expect(research.getSummaries).toHaveBeenCalledWith('user-1', ['AAPL', 'MSFT']);
		expect(view.entries.map((entry) => [entry.symbol, entry.status])).toEqual([
			[' aapl', 'ASSESSED'],
			['AAPL', 'ASSESSED'],
			['msft', 'NOT_ASSESSED']
		]);
		expect(view.entries[0]).toMatchObject({ researchSymbol: 'AAPL' });
		expect(view.entries[1]).toMatchObject({ researchSymbol: 'AAPL' });
	});

	it('never reports an invalid legacy symbol as confirmed Not assessed and never looks it up', async () => {
		const { service, research, logger } = setup({
			'user-1': document(['AAPL', 'bad symbol', 'X'.repeat(21), 'SAP..DE', ''])
		});
		research.getSummaries.mockResolvedValue(
			ok({ generation: GENERATION, revision: 1, summaries: [] })
		);

		const view = await service.getWatchlistSummaries('user-1', 'wl-1');

		expect(research.getSummaries).toHaveBeenCalledWith('user-1', ['AAPL']);
		expect(view.entries.map((entry) => entry.status)).toEqual([
			'NOT_ASSESSED',
			'UNAVAILABLE',
			'UNAVAILABLE',
			'UNAVAILABLE',
			'UNAVAILABLE'
		]);
		expect(view.entries[1]).toEqual({
			status: 'UNAVAILABLE',
			symbol: 'bad symbol',
			reason: 'INVALID_SYMBOL'
		});
		// An anomaly is reported once, with no symbol in the context.
		expect(logger.events).toEqual([
			{
				level: 'warn',
				event: 'research_application_anomaly',
				context: { operation: 'getSummaries', reason: 'invalid_stored_symbol' }
			}
		]);
	});

	it('an empty Watchlist succeeds with the authoritative version (one call, no symbols)', async () => {
		const { service, research } = setup({ 'user-1': document([]) });
		research.getSummaries.mockResolvedValue(
			ok({ generation: GENERATION, revision: 0, summaries: [] })
		);

		const view = await service.getWatchlistSummaries('user-1', 'wl-1');

		expect(research.getSummaries).toHaveBeenCalledWith('user-1', []);
		expect(view).toEqual({
			watchlistId: 'wl-1',
			version: { generation: GENERATION, revision: 0 },
			entries: [],
			membershipTruncated: false
		});
	});

	it('a Watchlist with only invalid symbols still returns the version and only UNAVAILABLE entries', async () => {
		const { service, research } = setup({ 'user-1': document(['bad one']) });
		research.getSummaries.mockResolvedValue(
			ok({ generation: GENERATION, revision: 3, summaries: [] })
		);
		const view = await service.getWatchlistSummaries('user-1', 'wl-1');
		expect(view.version.revision).toBe(3);
		expect(view.entries).toEqual([
			{ status: 'UNAVAILABLE', symbol: 'bad one', reason: 'INVALID_SYMBOL' }
		]);
	});

	it('does not require the Watchlist to be the active one', async () => {
		const { service, research } = setup({ 'user-1': document(['AAPL'], ['MSFT']) });
		research.getSummaries.mockResolvedValue(
			ok({ generation: GENERATION, revision: 1, summaries: [] })
		);
		const view = await service.getWatchlistSummaries('user-1', 'wl-2');
		expect(view.watchlistId).toBe('wl-2');
		expect(research.getSummaries).toHaveBeenCalledWith('user-1', ['MSFT']);
	});

	it('answers an unknown or foreign Watchlist with WatchlistNotFoundError and no Research call', async () => {
		const { service, research, watchlists } = setup({
			'user-1': document(['AAPL']),
			'user-2': { watchlists: [{ id: 'foreign', name: 'Theirs', symbols: ['TSLA'] }] }
		});

		await expect(service.getWatchlistSummaries('user-1', 'missing')).rejects.toBeInstanceOf(
			WatchlistNotFoundError
		);
		await expect(service.getWatchlistSummaries('user-1', 'foreign')).rejects.toBeInstanceOf(
			WatchlistNotFoundError
		);
		expect(research.getSummaries).not.toHaveBeenCalled();
		// Membership is only ever read for the authenticated user.
		expect(watchlists.get.mock.calls.every(([userId]) => userId === 'user-1')).toBe(true);
	});

	it('handles an over-capacity legacy document explicitly: first 1,000 symbols only, flagged, no silent Not assessed', async () => {
		const symbols = Array.from({ length: 1005 }, (_, index) => `S${index}`);
		const { service, research, logger } = setup({ 'user-1': document(symbols) });
		research.getSummaries.mockResolvedValue(
			ok({ generation: GENERATION, revision: 1, summaries: [] })
		);

		const view = await service.getWatchlistSummaries('user-1', 'wl-1');

		const queried = research.getSummaries.mock.calls[0][1];
		expect(queried).toHaveLength(1000);
		expect(queried[999]).toBe('S999');
		expect(view.membershipTruncated).toBe(true);
		expect(view.entries).toHaveLength(1000);
		expect(view.entries.some((entry) => entry.symbol === 'S1000')).toBe(false);
		expect(logger.events).toContainEqual({
			level: 'warn',
			event: 'research_application_anomaly',
			context: { operation: 'getSummaries', reason: 'membership_truncated' }
		});
	});

	it('exactly 1,000 stored symbols is within policy and is not flagged', async () => {
		const symbols = Array.from({ length: 1000 }, (_, index) => `S${index}`);
		const { service, research } = setup({ 'user-1': document(symbols) });
		research.getSummaries.mockResolvedValue(
			ok({ generation: GENERATION, revision: 1, summaries: [] })
		);
		expect((await service.getWatchlistSummaries('user-1', 'wl-1')).membershipTruncated).toBe(false);
	});

	it('a storage failure is thrown, never an empty success', async () => {
		const { service, research } = setup();
		research.getSummaries.mockRejectedValue(
			new PersistenceError('Research storage operation failed.')
		);
		await expect(service.getWatchlistSummaries('user-1', 'wl-1')).rejects.toBeInstanceOf(
			PersistenceError
		);
	});

	it('a Watchlist repository failure is thrown before Research is consulted', async () => {
		const { service, research, watchlists } = setup();
		watchlists.get.mockRejectedValue(new PersistenceError('kv down'));
		await expect(service.getWatchlistSummaries('user-1', 'wl-1')).rejects.toBeInstanceOf(
			PersistenceError
		);
		expect(research.getSummaries).not.toHaveBeenCalled();
	});

	it('an input rejection by the store is a contract error and is diagnosed without detail', async () => {
		const { service, research, logger } = setup();
		research.getSummaries.mockResolvedValue({
			status: 'invalid',
			errors: [{ field: 'symbols[0]', code: 'INVALID_SYMBOL' }]
		});
		await expect(service.getWatchlistSummaries('user-1', 'wl-1')).rejects.toBeInstanceOf(
			ResearchStoreContractError
		);
		expect(logger.events).toEqual([
			{
				level: 'error',
				event: 'research_application_anomaly',
				context: { operation: 'getSummaries', reason: 'store_rejected_input' }
			}
		]);
	});
});

describe('ResearchQueryService.getDetail', () => {
	it('returns the authoritative detail, including confirmed absence', async () => {
		const { service, research } = setup();
		const unassessed = {
			assessed: false as const,
			symbol: 'AAPL',
			generation: GENERATION,
			revision: 4,
			symbolRevision: 0
		};
		research.getDetail.mockResolvedValueOnce(ok(unassessed));
		expect(await service.getDetail('user-1', 'AAPL')).toEqual(unassessed);
		expect(research.getDetail).toHaveBeenCalledWith('user-1', 'AAPL');

		const assessed = assessedDetail('MSFT');
		research.getDetail.mockResolvedValueOnce(ok(assessed));
		expect(await service.getDetail('user-1', 'MSFT')).toBe(assessed);
	});

	it('requires no Watchlist membership and never reads Watchlists', async () => {
		const { service, research, watchlists } = setup({});
		research.getDetail.mockResolvedValue(ok(assessedDetail()));
		await service.getDetail('user-1', 'AAPL');
		expect(watchlists.get).not.toHaveBeenCalled();
	});

	it('propagates a storage failure instead of reporting absence', async () => {
		const { service, research } = setup();
		research.getDetail.mockRejectedValue(new PersistenceError('x'));
		await expect(service.getDetail('user-1', 'AAPL')).rejects.toBeInstanceOf(PersistenceError);
	});
});

describe('ResearchQueryService.getHistory', () => {
	const page = {
		symbol: 'AAPL',
		generation: GENERATION,
		revision: 3,
		symbolRevision: 3,
		reviews: [reviewOf()],
		nextCursor: 'cursor-1'
	};

	it('returns a page and passes limit and cursor through unchanged', async () => {
		const { service, research } = setup();
		research.getHistory.mockResolvedValue(ok(page));
		const view = await service.getHistory('user-1', { symbol: 'AAPL', limit: 5, cursor: 'c' });
		expect(view).toEqual({ historyChanged: false, page });
		expect(research.getHistory).toHaveBeenCalledWith('user-1', {
			symbol: 'AAPL',
			limit: 5,
			cursor: 'c'
		});
	});

	it('an empty history is a successful empty page', async () => {
		const { service, research } = setup();
		const empty = { ...page, symbolRevision: 0, reviews: [], nextCursor: undefined };
		research.getHistory.mockResolvedValue(ok(empty));
		expect(await service.getHistory('user-1', { symbol: 'AAPL' })).toEqual({
			historyChanged: false,
			page: empty
		});
	});

	it('HISTORY_CHANGED becomes a non-blocking historyChanged result with the current version', async () => {
		const { service, research } = setup();
		const current = { generation: GENERATION, revision: 9, symbolRevision: 8 };
		research.getHistory.mockResolvedValue({
			status: 'rejected',
			rejection: { code: 'HISTORY_CHANGED', current }
		});
		expect(await service.getHistory('user-1', { symbol: 'AAPL', cursor: 'old' })).toEqual({
			historyChanged: true,
			current
		});
	});

	it('a cursor from another generation is a conflict carrying only the current store version', async () => {
		const { service, research } = setup();
		research.getHistory.mockResolvedValue({
			status: 'rejected',
			rejection: { code: 'GENERATION_MISMATCH', current: { generation: GENERATION, revision: 2 } }
		});
		const error = await service
			.getHistory('user-1', { symbol: 'AAPL', cursor: 'old' })
			.catch((e: unknown) => e);
		expect(error).toBeInstanceOf(ResearchRejectedError);
		expect(error).toMatchObject({
			kind: 'CONFLICT',
			current: { generation: GENERATION, revision: 2 }
		});
		expect((error as ResearchRejectedError).current).not.toHaveProperty('symbolRevision');
	});

	it('a malformed cursor is INVALID_CURSOR', async () => {
		const { service, research } = setup();
		research.getHistory.mockResolvedValue({
			status: 'rejected',
			rejection: { code: 'INVALID_CURSOR' }
		});
		await expect(
			service.getHistory('user-1', { symbol: 'AAPL', cursor: 'junk' })
		).rejects.toMatchObject({ kind: 'INVALID_CURSOR' });
	});
});
