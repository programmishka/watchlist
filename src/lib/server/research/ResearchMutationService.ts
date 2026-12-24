import { NoopDiagnosticLogger, type DiagnosticLogger } from '../diagnostics/DiagnosticLogger';
import type { AppendReviewDraft, EditCurrentReviewDraft } from '../../shared/research';
import { isReviewDateInFuture } from '../../shared/researchDatePolicy';
import type { Clock } from './researchClock';
import { reportResearchAnomaly, type ResearchOperation } from './researchDiagnostics';
import { InvalidResearchClockError, ResearchValidationError } from './researchErrors';
import { unwrapStoreOutcome } from './researchOutcomes';
import type { ResearchRepository } from './ResearchRepository';
import type { ResearchMutationResult } from './researchStoreContract';

/** A validated append request. The route produced it with the shared validators; the store validates again. */
export interface AppendResearchReviewInput {
	/** Canonical symbol. */
	readonly symbol: string;
	readonly retryKey: string;
	readonly expectedGeneration: string;
	readonly expectedSymbolRevision?: number;
	readonly draft: AppendReviewDraft;
}

export interface EditResearchReviewInput {
	readonly symbol: string;
	readonly reviewId: string;
	readonly retryKey: string;
	readonly expectedGeneration: string;
	readonly expectedSymbolRevision: number;
	readonly draft: EditCurrentReviewDraft;
}

/**
 * Write side of Research (TASK-050): append a review and correct the current
 * review. It adds exactly what the storage layer cannot know:
 *
 * - the **server clock**: the instant is read once per operation, drives the
 *   O10b future-date policy and, for an append, the creation instant;
 * - the **server-generated review ID**.
 *
 * Clients never supply a persisted identity, creation instant, snapshot,
 * counter or revision. Scheduling, lifecycle, retry and capacity rules stay in
 * the shared pure functions and the storage transaction; this class repeats
 * none of them. The transaction's returned result is the response: no
 * follow-up read can turn a committed write into a reported failure.
 */
export class ResearchMutationService {
	constructor(
		private readonly researchRepository: ResearchRepository,
		private readonly clock: Clock,
		private readonly generateReviewId: () => string,
		private readonly logger: DiagnosticLogger = new NoopDiagnosticLogger()
	) {}

	async appendReview(
		userId: string,
		input: AppendResearchReviewInput
	): Promise<ResearchMutationResult> {
		const now = this.readClock('appendReview');
		this.enforceFutureDatePolicy('appendReview', input.draft.reviewedAt, now);

		const outcome = await this.researchRepository.appendReview(userId, {
			symbol: input.symbol,
			expectedGeneration: input.expectedGeneration,
			...(input.expectedSymbolRevision !== undefined && {
				expectedSymbolRevision: input.expectedSymbolRevision
			}),
			retryKey: input.retryKey,
			reviewId: this.generateReviewId(),
			createdAt: now.toISOString(),
			draft: input.draft
		});
		return unwrapStoreOutcome(outcome, 'appendReview', this.logger);
	}

	async editCurrentReview(
		userId: string,
		input: EditResearchReviewInput
	): Promise<ResearchMutationResult> {
		const now = this.readClock('editCurrentReview');
		this.enforceFutureDatePolicy('editCurrentReview', input.draft.reviewedAt, now);

		const outcome = await this.researchRepository.editCurrentReview(userId, {
			symbol: input.symbol,
			reviewId: input.reviewId,
			expectedGeneration: input.expectedGeneration,
			expectedSymbolRevision: input.expectedSymbolRevision,
			retryKey: input.retryKey,
			draft: input.draft
		});
		return unwrapStoreOutcome(outcome, 'editCurrentReview', this.logger);
	}

	/** Captures the instant once. An unusable clock fails the operation: it never skips validation. */
	private readClock(operation: ResearchOperation): Date {
		let now: unknown;
		try {
			now = this.clock();
		} catch {
			now = undefined;
		}
		if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
			reportResearchAnomaly(this.logger, operation, 'invalid_server_clock');
			throw new InvalidResearchClockError();
		}
		return now;
	}

	private enforceFutureDatePolicy(operation: ResearchOperation, reviewedAt: string, now: Date) {
		const inFuture = isReviewDateInFuture(reviewedAt, now);
		if (inFuture === undefined) {
			reportResearchAnomaly(this.logger, operation, 'invalid_server_clock');
			throw new InvalidResearchClockError();
		}
		if (inFuture) {
			throw new ResearchValidationError([{ field: 'reviewedAt', reason: 'DATE_IN_FUTURE' }]);
		}
	}
}
