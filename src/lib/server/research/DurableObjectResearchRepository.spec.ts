import { describe, expect, it, vi } from 'vitest';
import type { DiagnosticContext, DiagnosticLogger } from '../diagnostics/DiagnosticLogger';
import { PersistenceError } from '../persistence/PersistenceError';
import { InvalidUserIdError } from '../persistence/UserId';
import { DurableObjectResearchRepository } from './DurableObjectResearchRepository';
import {
	ResearchStorageConfigurationError,
	type ResearchObjectResolver
} from './researchStorageConfig';
import type {
	AppendReviewCommand,
	EditCurrentReviewCommand,
	ResearchStoreOperations,
	StoreOutcome
} from './researchStoreContract';

const generation = 'AbCdEfGhIjKlMnOpQrStUv';
const noWarnings: DiagnosticLogger = { warn: () => {}, error: () => {} };

function store(overrides: Partial<ResearchStoreOperations> = {}): ResearchStoreOperations {
	const unexpected = () => {
		throw new Error('unexpected call');
	};
	return {
		getSummaries: unexpected,
		getDetail: unexpected,
		getHistory: unexpected,
		appendReview: unexpected,
		editCurrentReview: unexpected,
		...overrides
	};
}

const resolverFor = (
	instance: ResearchStoreOperations
): ResearchObjectResolver<ResearchStoreOperations> => ({
	objectFor: () => instance
});

const appendCommand = { symbol: 'AAPL', expectedGeneration: generation } as AppendReviewCommand;
const editCommand = { symbol: 'AAPL', expectedGeneration: generation } as EditCurrentReviewCommand;

describe('DurableObjectResearchRepository', () => {
	it('passes every typed outcome through unchanged, including rejections and invalid input', async () => {
		const outcomes: StoreOutcome<never>[] = [
			{ status: 'invalid', errors: [{ field: 'symbol', code: 'INVALID_SYMBOL' }] },
			{
				status: 'rejected',
				rejection: { code: 'GENERATION_MISMATCH', current: { generation, revision: 4 } }
			},
			{ status: 'rejected', rejection: { code: 'RETRY_KEY_REUSED' } }
		];
		for (const outcome of outcomes) {
			const repository = new DurableObjectResearchRepository(
				resolverFor(store({ appendReview: async () => outcome, getDetail: async () => outcome }))
			);
			expect(await repository.appendReview('user', appendCommand)).toBe(outcome);
			expect(await repository.getDetail('user', 'AAPL')).toBe(outcome);
		}
	});

	it('routes each operation to the user object with the unchanged arguments', async () => {
		const objectFor = vi.fn();
		const calls: string[] = [];
		objectFor.mockReturnValue(
			store({
				getSummaries: async (symbols) => {
					calls.push(`getSummaries:${symbols.join(',')}`);
					return { status: 'ok', value: { generation, revision: 0, summaries: [] } };
				},
				getHistory: async (request) => {
					calls.push(`getHistory:${request.symbol}:${request.limit}:${request.cursor}`);
					return { status: 'invalid', errors: [] };
				},
				editCurrentReview: async (command) => {
					calls.push(`edit:${command.symbol}`);
					return { status: 'invalid', errors: [] };
				}
			})
		);
		const repository = new DurableObjectResearchRepository({ objectFor });
		await repository.getSummaries('u1', ['AAPL', 'MSFT']);
		await repository.getHistory('u2', { symbol: 'AAPL', limit: 5, cursor: 'c' });
		await repository.editCurrentReview('u3', editCommand);
		expect(objectFor.mock.calls.map(([id]) => id)).toEqual(['u1', 'u2', 'u3']);
		expect(calls).toEqual(['getSummaries:AAPL,MSFT', 'getHistory:AAPL:5:c', 'edit:AAPL']);
	});

	it('replaces EVERY other thrown error with one generic PersistenceError and no cause', async () => {
		const events: Array<[string, DiagnosticContext]> = [];
		const logger: DiagnosticLogger = {
			warn: () => {},
			error: (event, context) => events.push([event, context])
		};
		const secret = 'SELECT * FROM review WHERE note = "SECRET-NOTE" user alice@example.com';
		const failures: unknown[] = [
			new Error(secret),
			new TypeError(secret),
			new PersistenceError(secret),
			{ message: secret },
			secret,
			undefined
		];
		for (const failure of failures) {
			const repository = new DurableObjectResearchRepository(
				resolverFor(store({ getDetail: async () => Promise.reject(failure) })),
				logger
			);
			const error = await repository
				.getDetail('alice@example.com', 'AAPL')
				.catch((e: unknown) => e);
			expect(error).toBeInstanceOf(PersistenceError);
			expect((error as Error).message).toBe('Research storage operation failed.');
			expect((error as Error).cause).toBeUndefined();
			expect(JSON.stringify(error)).not.toContain('SECRET');
		}
		expect(events).toHaveLength(failures.length);
		for (const [event, context] of events) {
			expect(event).toBe('research_persistence_failure');
			expect(context).toEqual({ operation: 'getDetail', reason: 'storage_call_failed' });
			expect(JSON.stringify(context)).not.toContain('alice');
		}
	});

	it('does not classify errors by name or message: a lookalike is still generic', async () => {
		class Impostor extends Error {
			constructor() {
				super('Invalid user identity (blank).');
				this.name = 'InvalidUserIdError';
			}
		}
		const repository = new DurableObjectResearchRepository(
			resolverFor(store({ getDetail: async () => Promise.reject(new Impostor()) })),
			noWarnings
		);
		const error = await repository.getDetail('user', 'AAPL').catch((e: unknown) => e);
		expect(error).toBeInstanceOf(PersistenceError);
		expect(error).not.toBeInstanceOf(InvalidUserIdError);
	});

	it('lets an invalid identity and a configuration error propagate unchanged, without a diagnostic', async () => {
		const logger = { warn: vi.fn(), error: vi.fn() };
		const invalidIdentity = new DurableObjectResearchRepository(
			{
				objectFor: () => {
					throw new InvalidUserIdError('blank');
				}
			},
			logger
		);
		await expect(invalidIdentity.getDetail('', 'AAPL')).rejects.toBeInstanceOf(InvalidUserIdError);
		const misconfigured = new DurableObjectResearchRepository(
			{
				objectFor: () => {
					throw new ResearchStorageConfigurationError('missing-binding');
				}
			},
			logger
		);
		await expect(misconfigured.getDetail('user', 'AAPL')).rejects.toBeInstanceOf(
			ResearchStorageConfigurationError
		);
		expect(logger.error).not.toHaveBeenCalled();
	});

	it('maps a synchronous failure while addressing the object to PersistenceError too', async () => {
		const repository = new DurableObjectResearchRepository(
			{
				objectFor: () => {
					throw new Error('namespace exploded');
				}
			},
			noWarnings
		);
		await expect(repository.getSummaries('user', [])).rejects.toBeInstanceOf(PersistenceError);
	});
});
