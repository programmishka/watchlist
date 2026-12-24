import { listDurableObjectIds, runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import type {
	DiagnosticContext,
	DiagnosticLogger
} from '../../src/lib/server/diagnostics/DiagnosticLogger';
import { PersistenceError } from '../../src/lib/server/persistence/PersistenceError';
import { InvalidUserIdError } from '../../src/lib/server/persistence/UserId';
import { createResearchRepository } from '../../src/lib/server/research/createResearchRepository';
import {
	LOCAL_ONLY_DEFAULT_NAMESPACE,
	ResearchStorageConfigurationError
} from '../../src/lib/server/research/researchStorageConfig';
import { appendCommand, earnings, freshUser, instant, namespaces, ok, rejection } from './support';

const localRepository = (logger?: DiagnosticLogger) =>
	createResearchRepository(namespaces, { developmentBuild: true }, logger);

async function generationFor(repository: ReturnType<typeof localRepository>, userId: string) {
	return ok(await repository.getDetail(userId, 'AAPL')).generation;
}

describe('ResearchRepository adapter over typed RPC (local default namespace)', () => {
	it('serves one user per object and round-trips typed outcomes across the RPC boundary', async () => {
		const repository = localRepository();
		const alice = freshUser('adapter-alice');
		const bob = freshUser('adapter-bob');
		const generation = await generationFor(repository, alice);
		const appended = ok(
			await repository.appendReview(alice, appendCommand(generation, { reviewId: 'a1' }))
		);
		expect(appended.detail.summary.reviewCount).toBe(1);
		expect(ok(await repository.getDetail(bob, 'AAPL')).assessed).toBe(false);
		expect(ok(await repository.getSummaries(alice, ['AAPL'])).summaries).toHaveLength(1);
		expect(ok(await repository.getHistory(alice, { symbol: 'AAPL' })).reviews).toHaveLength(1);
		// Typed rejections survive the boundary as data.
		expect(
			rejection(
				await repository.appendReview(
					alice,
					appendCommand(generation, { expectedSymbolRevision: 99 })
				)
			).code
		).toBe('REVISION_CONFLICT');
		expect(
			await repository.appendReview(alice, appendCommand(generation, { symbol: 'aapl' }))
		).toMatchObject({ status: 'invalid' });
	});

	it('preserves identity exactly: case, whitespace and unicode forms address different objects', async () => {
		const repository = localRepository();
		const base = freshUser('exact');
		const variants = [base, base.toUpperCase(), ` ${base}`, `${base} `, `${base}å`, `${base}å`];
		const generation = await generationFor(repository, variants[0]);
		ok(await repository.appendReview(variants[0], appendCommand(generation)));
		for (const variant of variants.slice(1)) {
			expect(ok(await repository.getDetail(variant, 'AAPL')).assessed).toBe(false);
		}
	});

	it('rejects an unusable identity before any object is addressed', async () => {
		const repository = localRepository();
		const before = (await listDurableObjectIds(namespaces.RESEARCH_STORE)).length;
		for (const bad of ['', '   ', 'a'.repeat(494), 'bad\ud800id', undefined as unknown as string]) {
			await expect(repository.getDetail(bad, 'AAPL')).rejects.toBeInstanceOf(InvalidUserIdError);
		}
		expect((await listDurableObjectIds(namespaces.RESEARCH_STORE)).length).toBe(before);
	});

	it('maps a thrown storage failure to one generic PersistenceError and logs only allowlisted context', async () => {
		const events: Array<[string, DiagnosticContext]> = [];
		const logger: DiagnosticLogger = {
			warn: () => {},
			error: (event, context) => {
				events.push([event, context]);
			}
		};
		const repository = localRepository(logger);
		const userId = freshUser('adapter-broken');
		const generation = await generationFor(repository, userId);
		ok(
			await repository.appendReview(
				userId,
				appendCommand(generation, {
					draft: earnings('2026-01-01', 2025, 'Q4', { comment: 'SECRET-NOTE' })
				})
			)
		);
		const stub = namespaces.RESEARCH_STORE.get(namespaces.RESEARCH_STORE.idFromName(userId));
		await runInDurableObject(stub, (_i, state) => {
			state.storage.sql.exec('DROP TABLE review');
		});
		const error = await repository.getHistory(userId, { symbol: 'AAPL' }).catch((e: unknown) => e);
		expect(error).toBeInstanceOf(PersistenceError);
		expect((error as Error).message).toBe('Research storage operation failed.');
		expect((error as Error).cause).toBeUndefined();
		expect(events).toEqual([
			['research_persistence_failure', { operation: 'getHistory', reason: 'storage_call_failed' }]
		]);
		expect(JSON.stringify(events)).not.toContain(userId);
	});

	it('replays an identical create through the adapter (lost response)', async () => {
		const repository = localRepository();
		const userId = freshUser('adapter-retry');
		const generation = await generationFor(repository, userId);
		const command = appendCommand(generation, { createdAt: instant(1) });
		const first = ok(await repository.appendReview(userId, command));
		const again = ok(await repository.appendReview(userId, { ...command, reviewId: 'other' }));
		expect(again.replayed).toBe(true);
		expect(again.review.review.id).toBe(first.review.review.id);
	});
});

describe('production factory under real workerd', () => {
	it('documents the platform limit: local workerd cannot emulate jurisdictions', () => {
		expect(() => namespaces.RESEARCH_STORE.jurisdiction('eu').idFromName('x')).toThrow(
			/Jurisdiction restrictions are not implemented/
		);
	});

	it('fails closed on a missing or wrong jurisdiction before addressing any object', () => {
		const wrongValues = [
			undefined,
			'',
			'EU',
			'us',
			'none',
			'fedramp',
			'eu ',
			LOCAL_ONLY_DEFAULT_NAMESPACE.toLowerCase()
		];
		for (const value of wrongValues) {
			expect(() =>
				createResearchRepository(
					{ RESEARCH_STORE: namespaces.RESEARCH_STORE, RESEARCH_STORE_JURISDICTION: value as 'eu' },
					{ developmentBuild: false }
				)
			).toThrow(ResearchStorageConfigurationError);
		}
		expect(() =>
			createResearchRepository(
				{ RESEARCH_STORE: undefined as never, RESEARCH_STORE_JURISDICTION: 'eu' },
				{ developmentBuild: false }
			)
		).toThrow(ResearchStorageConfigurationError);
	});

	it('uses the EU namespace only: locally workerd cannot emulate it, so the call fails instead of falling back', async () => {
		const before = (await listDurableObjectIds(namespaces.RESEARCH_STORE)).length;
		const repository = createResearchRepository(
			{ RESEARCH_STORE: namespaces.RESEARCH_STORE, RESEARCH_STORE_JURISDICTION: 'eu' },
			{ developmentBuild: false }
		);
		const userId = freshUser('eu-local');
		await expect(repository.getDetail(userId, 'AAPL')).rejects.toBeInstanceOf(PersistenceError);
		// No object was silently created in the default namespace.
		expect((await listDurableObjectIds(namespaces.RESEARCH_STORE)).length).toBe(before);
	});
});
