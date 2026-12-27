import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { createResearchRepository } from '../../src/lib/server/research/createResearchRepository';
import type {
	AppendReviewCommand,
	AssessedResearchDetail,
	EditCurrentReviewCommand
} from '../../src/lib/server/research/researchStoreContract';
import { appendCommand, earnings, editCommand, freshUser, ok } from '../integration/support';

/**
 * The caller Worker below has NO Durable Object class of its own: `RESEARCH_STORE`
 * is a `script_name` binding to the class hosted by the separately bundled storage
 * Worker, exactly as in the deployed topology. Everything goes through the real
 * application adapter and real cross-script RPC.
 */
const repository = createResearchRepository(env as unknown as Cloudflare.Env, {
	developmentBuild: true
});

async function assessed(userId: string): Promise<AssessedResearchDetail> {
	const detail = ok(await repository.getDetail(userId, 'AAPL'));
	if (!detail.assessed) throw new Error('unassessed');
	return detail;
}

describe('typed cross-Worker RPC (storage Worker bundled separately)', () => {
	it('round-trips typed outcomes: confirmed absence, append, detail, history, rejection', async () => {
		const user = freshUser('cross');
		const empty = ok(await repository.getDetail(user, 'AAPL'));
		expect(empty.assessed).toBe(false);
		const created = ok(await repository.appendReview(user, appendCommand(empty.generation)));
		expect(created.detail.summary.reviewCount).toBe(1);
		expect(ok(await repository.getHistory(user, { symbol: 'AAPL' })).reviews).toHaveLength(1);
		expect(
			await repository.appendReview(
				user,
				appendCommand(empty.generation, { expectedSymbolRevision: 99 })
			)
		).toMatchObject({ status: 'rejected', rejection: { code: 'REVISION_CONFLICT' } });
		expect(
			await repository.appendReview(user, appendCommand(empty.generation, { symbol: 'aapl' }))
		).toMatchObject({ status: 'invalid' });
	});

	it('keeps the concurrency guarantees across the script boundary', async () => {
		for (let run = 0; run < 10; run += 1) {
			const user = freshUser('cross-race');
			const { generation } = ok(await repository.getDetail(user, 'AAPL'));
			ok(await repository.appendReview(user, appendCommand(generation)));
			const based = await assessed(user);
			const edits = await Promise.all(
				Array.from({ length: 5 }, (_, index) =>
					repository.editCurrentReview(
						user,
						editCommand(generation, based, { draft: { comment: `writer ${index}` } })
					)
				)
			);
			expect(edits.filter((outcome) => outcome.status === 'ok')).toHaveLength(1);

			const appends = await Promise.all(
				Array.from({ length: 4 }, (_, index) =>
					repository.appendReview(
						user,
						appendCommand(generation, {
							draft: earnings(`2026-02-0${index + 1}`, 2025, 'Q4')
						})
					)
				)
			);
			appends.forEach((outcome) => ok(outcome));
			expect((await assessed(user)).summary.reviewCount).toBe(5);

			const same = appendCommand(generation, { retryKey: 'DUP' });
			const retries = await Promise.all(
				Array.from({ length: 4 }, (_, index) =>
					repository.appendReview(user, { ...same, reviewId: `dup-${index}` })
				)
			);
			expect(retries.map((outcome) => ok(outcome)).filter((value) => !value.replayed)).toHaveLength(
				1
			);
			expect((await assessed(user)).summary.reviewCount).toBe(6);
		}
	});

	it('serves an application that predates reassessment triggers during a storage-first rollout', async () => {
		// Commands as such an application sends them: a Source link, never the triggers key.
		const sourceUrl = 'https://example.test/investor-relations';
		const legacyAppend = (command: AppendReviewCommand): AppendReviewCommand =>
			({ ...command, draft: { ...command.draft, sourceUrl } }) as AppendReviewCommand;
		const legacyEdit = (command: EditCurrentReviewCommand): EditCurrentReviewCommand => {
			const draft: Record<string, unknown> = { ...command.draft, sourceUrl };
			delete draft.reassessmentTriggers;
			return { ...command, draft: draft as unknown as EditCurrentReviewCommand['draft'] };
		};

		const user = freshUser('cross-legacy');
		const { generation } = ok(await repository.getDetail(user, 'AAPL'));
		const append = legacyAppend(appendCommand(generation));
		const created = ok(await repository.appendReview(user, append));
		expect(created.review.review).not.toHaveProperty('sourceUrl');
		expect(ok(await repository.appendReview(user, append)).replayed).toBe(true);

		// A current application adds triggers; the older one then corrects the review.
		const withTriggers = ok(
			await repository.editCurrentReview(
				user,
				editCommand(generation, await assessed(user), {
					draft: { reassessmentTriggers: 'Guidance cut' }
				})
			)
		);
		const correction = legacyEdit(
			editCommand(generation, await assessed(user), {
				draft: { thesisStatus: 'UNDER_OBSERVATION', comment: 'Margins slipped' }
			})
		);
		const corrected = ok(await repository.editCurrentReview(user, correction));
		expect(corrected.review.review).toMatchObject({
			thesisStatus: 'UNDER_OBSERVATION',
			comment: 'Margins slipped',
			reassessmentTriggers: 'Guidance cut'
		});
		expect(corrected.detail.symbolRevision).toBe(withTriggers.detail.symbolRevision + 1);
		expect(ok(await repository.editCurrentReview(user, correction)).replayed).toBe(true);
		expect(
			await repository.editCurrentReview(user, { ...correction, retryKey: 'stale' })
		).toMatchObject({ status: 'rejected', rejection: { code: 'REVISION_CONFLICT' } });

		const detail = await assessed(user);
		const history = ok(await repository.getHistory(user, { symbol: 'AAPL' }));
		const summaries = ok(await repository.getSummaries(user, ['AAPL']));
		expect(detail.currentReview.review.reassessmentTriggers).toBe('Guidance cut');
		expect(history.reviews.map(({ review }) => review.reassessmentTriggers)).toEqual([
			'Guidance cut'
		]);
		expect(summaries.summaries).toHaveLength(1);
		expect(JSON.stringify([detail, history, summaries])).not.toContain('sourceUrl');
	});

	it('isolates users across the boundary', async () => {
		const a = freshUser('cross-a');
		const b = freshUser('cross-b');
		const generationA = ok(await repository.getDetail(a, 'AAPL')).generation;
		ok(await repository.appendReview(a, appendCommand(generationA)));
		expect(ok(await repository.getDetail(b, 'AAPL')).assessed).toBe(false);
		expect(ok(await repository.getSummaries(b, ['AAPL'])).summaries).toEqual([]);
	});
});
