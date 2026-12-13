import { describe, expect, it, vi } from 'vitest';
import type { AppendReviewDraft, EditCurrentReviewDraft } from '../../shared/research';
import { PersistenceError } from '../persistence/PersistenceError';
import {
	ResearchMutationService,
	type AppendResearchReviewInput,
	type EditResearchReviewInput
} from './ResearchMutationService';
import {
	InvalidResearchClockError,
	ResearchRejectedError,
	ResearchStoreContractError,
	ResearchValidationError
} from './researchErrors';
import {
	GENERATION,
	fakeResearchRepository,
	fixedClock,
	mutationResult,
	ok,
	recordingLogger
} from './researchTestDoubles';
import type { StoreRejection } from './researchStoreContract';

const NOW = '2026-12-31T08:00:00.000Z';

const appendDraft = (reviewedAt = '2026-12-30'): AppendReviewDraft => ({
	reviewedAt,
	reviewType: 'EVENT_DRIVEN',
	thesisStatus: 'INTACT'
});
const editDraft = (reviewedAt = '2026-12-30'): EditCurrentReviewDraft => ({
	...appendDraft(reviewedAt),
	reviewFrequency: null,
	nextReviewPeriodOverride: null
});

const appendInput = (draft = appendDraft()): AppendResearchReviewInput => ({
	symbol: 'AAPL',
	retryKey: 'retry-1',
	expectedGeneration: GENERATION,
	draft
});
const editInput = (draft = editDraft()): EditResearchReviewInput => ({
	symbol: 'AAPL',
	reviewId: 'review-1',
	retryKey: 'retry-2',
	expectedGeneration: GENERATION,
	expectedSymbolRevision: 4,
	draft
});

function setup(clock: () => Date = fixedClock(NOW)) {
	const research = fakeResearchRepository();
	const logger = recordingLogger();
	const generateReviewId = vi.fn(() => 'server-generated-id');
	return {
		research,
		logger,
		clock,
		generateReviewId,
		service: new ResearchMutationService(research, clock, generateReviewId, logger)
	};
}

describe('append', () => {
	it('generates identity and creation instant on the server and forwards the client preconditions unchanged', async () => {
		const { service, research, clock, generateReviewId } = setup();
		research.appendReview.mockResolvedValue(ok(mutationResult()));

		const result = await service.appendReview('user-1', {
			...appendInput(),
			expectedSymbolRevision: 7
		});

		expect(result).toEqual(mutationResult());
		expect(research.appendReview).toHaveBeenCalledTimes(1);
		expect(research.appendReview).toHaveBeenCalledWith('user-1', {
			symbol: 'AAPL',
			expectedGeneration: GENERATION,
			expectedSymbolRevision: 7,
			retryKey: 'retry-1',
			reviewId: 'server-generated-id',
			createdAt: NOW,
			draft: appendDraft()
		});
		expect(clock).toHaveBeenCalledTimes(1);
		expect(generateReviewId).toHaveBeenCalledTimes(1);
	});

	it('omits the symbol precondition when the client sent none (independent appends can both succeed)', async () => {
		const { service, research } = setup();
		research.appendReview.mockResolvedValue(ok(mutationResult()));
		await service.appendReview('user-1', appendInput());
		const command = research.appendReview.mock.calls[0][1];
		expect('expectedSymbolRevision' in command).toBe(false);
	});

	it('never substitutes a freshly read revision for the client precondition: it performs no read at all', async () => {
		const { service, research } = setup();
		research.appendReview.mockResolvedValue(ok(mutationResult()));
		await service.appendReview('user-1', { ...appendInput(), expectedSymbolRevision: 1 });
		expect(research.getDetail).not.toHaveBeenCalled();
		expect(research.getSummaries).not.toHaveBeenCalled();
		expect(research.getHistory).not.toHaveBeenCalled();
	});

	it('returns the transaction result of a replay unchanged', async () => {
		const { service, research } = setup();
		research.appendReview.mockResolvedValue(ok(mutationResult({ replayed: true })));
		expect((await service.appendReview('user-1', appendInput())).replayed).toBe(true);
	});

	it('is scoped to the authenticated user it is given', async () => {
		const { service, research } = setup();
		research.appendReview.mockResolvedValue(ok(mutationResult()));
		await service.appendReview('user-42', appendInput());
		expect(research.appendReview.mock.calls[0][0]).toBe('user-42');
	});
});

describe('O10b future-date policy (UTC today + 1 day, inclusive)', () => {
	// NOW is 2026-12-31 08:00 UTC: tomorrow is 2027-01-01, the day after is 2027-01-02.
	it.each([
		['a historical date', '1900-01-01', true],
		['yesterday', '2026-12-30', true],
		['today', '2026-12-31', true],
		['tomorrow (the tolerance)', '2027-01-01', true],
		['the day after tomorrow', '2027-01-02', false],
		['a far future date', '2099-12-31', false]
	])('append accepts/rejects %s', async (_label, reviewedAt, accepted) => {
		const { service, research } = setup();
		research.appendReview.mockResolvedValue(ok(mutationResult()));
		const attempt = service.appendReview('user-1', appendInput(appendDraft(reviewedAt)));
		if (accepted) {
			await attempt;
			expect(research.appendReview).toHaveBeenCalledTimes(1);
		} else {
			await expect(attempt).rejects.toEqual(
				new ResearchValidationError([{ field: 'reviewedAt', reason: 'DATE_IN_FUTURE' }])
			);
			expect(research.appendReview).not.toHaveBeenCalled();
		}
	});

	it('applies to a correction exactly as to an append', async () => {
		const { service, research } = setup();
		research.editCurrentReview.mockResolvedValue(ok(mutationResult()));
		await service.editCurrentReview('user-1', editInput(editDraft('2027-01-01')));
		await expect(
			service.editCurrentReview('user-1', editInput(editDraft('2027-01-02')))
		).rejects.toBeInstanceOf(ResearchValidationError);
		expect(research.editCurrentReview).toHaveBeenCalledTimes(1);
	});

	it('follows the injected clock across UTC midnight and rollovers', async () => {
		for (const [instant, date, accepted] of [
			['2026-12-31T23:59:59.999Z', '2027-01-01', true],
			['2026-12-31T23:59:59.999Z', '2027-01-02', false],
			['2027-01-01T00:00:00.000Z', '2027-01-02', true],
			['2028-02-28T12:00:00.000Z', '2028-02-29', true],
			['2028-02-28T12:00:00.000Z', '2028-03-01', false],
			['2027-02-28T12:00:00.000Z', '2027-03-01', true],
			['2027-02-28T12:00:00.000Z', '2027-03-02', false]
		] as const) {
			const { service, research } = setup(fixedClock(instant));
			research.appendReview.mockResolvedValue(ok(mutationResult()));
			const attempt = service.appendReview('user-1', appendInput(appendDraft(date)));
			if (accepted) {
				await attempt;
			} else {
				await expect(attempt).rejects.toBeInstanceOf(ResearchValidationError);
			}
		}
	});

	it('uses one captured instant for both the policy and the creation instant', async () => {
		const instants = [new Date('2026-12-31T23:59:59.999Z'), new Date('2027-01-01T00:00:00.001Z')];
		const clock = vi.fn(() => instants.shift() ?? new Date('2030-01-01T00:00:00.000Z'));
		const { service, research } = setup(clock);
		research.appendReview.mockResolvedValue(ok(mutationResult()));
		await service.appendReview('user-1', appendInput(appendDraft('2027-01-01')));
		expect(clock).toHaveBeenCalledTimes(1);
		expect(research.appendReview.mock.calls[0][1].createdAt).toBe('2026-12-31T23:59:59.999Z');
	});

	it.each([
		['an Invalid Date', () => new Date('nonsense')],
		[
			'a thrown error',
			() => {
				throw new Error('clock exploded SECRET-CLOCK-TEXT');
			}
		],
		['a non-Date value', () => '2026-12-31' as unknown as Date],
		['undefined', () => undefined as unknown as Date],
		['a year below the supported range', () => new Date('1850-01-01T00:00:00.000Z')],
		['a year above the supported range', () => new Date('2150-01-01T00:00:00.000Z')]
	])(
		'fails the operation safely when the clock returns %s, without bypassing validation',
		async (_label, clock) => {
			const { service, research, logger } = setup(clock);
			research.appendReview.mockResolvedValue(ok(mutationResult()));
			research.editCurrentReview.mockResolvedValue(ok(mutationResult()));

			await expect(service.appendReview('user-1', appendInput())).rejects.toBeInstanceOf(
				InvalidResearchClockError
			);
			await expect(service.editCurrentReview('user-1', editInput())).rejects.toBeInstanceOf(
				InvalidResearchClockError
			);
			expect(research.appendReview).not.toHaveBeenCalled();
			expect(research.editCurrentReview).not.toHaveBeenCalled();
			expect(JSON.stringify(logger.events)).not.toContain('SECRET-CLOCK-TEXT');
			expect(logger.events.map((event) => event.context)).toEqual([
				{ operation: 'appendReview', reason: 'invalid_server_clock' },
				{ operation: 'editCurrentReview', reason: 'invalid_server_clock' }
			]);
		}
	);
});

describe('edit', () => {
	it('forwards the mandatory preconditions and the retry key exactly as given', async () => {
		const { service, research, generateReviewId } = setup();
		research.editCurrentReview.mockResolvedValue(ok(mutationResult()));

		await service.editCurrentReview('user-1', editInput());

		expect(research.editCurrentReview).toHaveBeenCalledWith('user-1', {
			symbol: 'AAPL',
			reviewId: 'review-1',
			expectedGeneration: GENERATION,
			expectedSymbolRevision: 4,
			retryKey: 'retry-2',
			draft: editDraft()
		});
		// An edit never creates identity or an instant.
		expect(generateReviewId).not.toHaveBeenCalled();
		expect(research.getDetail).not.toHaveBeenCalled();
	});

	it('an accepted no-op or a replay is reported exactly as the transaction answered', async () => {
		const { service, research } = setup();
		research.editCurrentReview.mockResolvedValue(ok(mutationResult({ replayed: true })));
		expect((await service.editCurrentReview('user-1', editInput())).replayed).toBe(true);
	});
});

describe('typed store outcomes map to application errors', () => {
	const current = { generation: GENERATION, revision: 8, symbolRevision: 6 };
	const cases: Array<[StoreRejection, unknown]> = [
		[
			{ code: 'GENERATION_MISMATCH', current: { generation: GENERATION, revision: 8 } },
			{ kind: 'CONFLICT', current: { generation: GENERATION, revision: 8 } }
		],
		[
			{ code: 'REVISION_CONFLICT', current },
			{ kind: 'CONFLICT', current }
		],
		[
			{ code: 'REVIEW_NOT_FOUND', current },
			{ kind: 'REVIEW_NOT_FOUND', current }
		],
		[
			{ code: 'REVIEW_NOT_CURRENT', current },
			{ kind: 'REVIEW_NOT_EDITABLE', current }
		],
		[{ code: 'RETRY_KEY_REUSED' }, { kind: 'RETRY_KEY_REUSED' }],
		[{ code: 'REVIEW_LIMIT_REACHED' }, { kind: 'HISTORY_LIMIT_REACHED' }],
		[{ code: 'SYMBOL_LIMIT_REACHED' }, { kind: 'SYMBOL_LIMIT_REACHED' }],
		[{ code: 'STORAGE_BUDGET_EXCEEDED' }, { kind: 'STORAGE_BUDGET_EXCEEDED' }],
		[{ code: 'INVALID_CURSOR' }, { kind: 'INVALID_CURSOR' }]
	];

	it.each(cases)('%j', async (rejection, expected) => {
		const { service, research } = setup();
		research.appendReview.mockResolvedValue({ status: 'rejected', rejection });
		research.editCurrentReview.mockResolvedValue({ status: 'rejected', rejection });
		for (const attempt of [
			service.appendReview('user-1', appendInput()),
			service.editCurrentReview('user-1', editInput())
		]) {
			const error = await attempt.catch((e: unknown) => e);
			expect(error).toBeInstanceOf(ResearchRejectedError);
			expect(error).toMatchObject(expected as object);
		}
	});

	it('REVISION_EXHAUSTED is not a client error: it becomes a persistence-class error and is diagnosed', async () => {
		const { service, research, logger } = setup();
		research.appendReview.mockResolvedValue({
			status: 'rejected',
			rejection: { code: 'REVISION_EXHAUSTED' }
		});
		const error = await service.appendReview('user-1', appendInput()).catch((e: unknown) => e);
		expect(error).toBeInstanceOf(ResearchStoreContractError);
		expect(error).toBeInstanceOf(PersistenceError);
		expect(logger.events).toEqual([
			{
				level: 'error',
				event: 'research_application_anomaly',
				context: { operation: 'appendReview', reason: 'revision_exhausted' }
			}
		]);
	});

	it('an input rejection by the store (already validated here) is a contract error, not a client error', async () => {
		const { service, research, logger } = setup();
		research.editCurrentReview.mockResolvedValue({
			status: 'invalid',
			errors: [{ field: 'draft.comment', code: 'TOO_LONG' }]
		});
		await expect(service.editCurrentReview('user-1', editInput())).rejects.toBeInstanceOf(
			ResearchStoreContractError
		);
		expect(logger.events[0].context).toEqual({
			operation: 'editCurrentReview',
			reason: 'store_rejected_input'
		});
	});

	it('an unknown rejection code fails closed instead of being guessed', async () => {
		const { service, research, logger } = setup();
		research.appendReview.mockResolvedValue({
			status: 'rejected',
			rejection: { code: 'SOMETHING_NEW' } as never
		});
		await expect(service.appendReview('user-1', appendInput())).rejects.toBeInstanceOf(
			ResearchStoreContractError
		);
		expect(logger.events[0].context.reason).toBe('unexpected_store_outcome');
	});

	it('a thrown infrastructure error propagates untouched and nothing sensitive is logged', async () => {
		const { service, research, logger } = setup();
		research.appendReview.mockRejectedValue(
			new PersistenceError('SELECT * FROM review -- SECRET-COMMENT user-secret-id')
		);
		await expect(
			service.appendReview('user-secret-id', {
				...appendInput(),
				draft: { ...appendDraft(), comment: 'SECRET-COMMENT' }
			})
		).rejects.toBeInstanceOf(PersistenceError);
		expect(JSON.stringify(logger.events)).not.toMatch(/SECRET|user-secret-id|retry-1/);
	});
});
