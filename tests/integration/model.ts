import { expect } from 'vitest';
import type {
	AppendReviewCommand,
	AssessedResearchDetail,
	EditCurrentReviewCommand,
	VersionedReview
} from '../../src/lib/server/research/researchStoreContract';
import type { ResearchReviewRecord } from '../../src/lib/shared/research';
import { appendReview, editCurrentReview } from '../../src/lib/shared/researchLifecycle';
import {
	compareReviewOrder,
	deriveResearchSummary,
	selectCurrentReview,
	selectEarningsAnchor
} from '../../src/lib/shared/researchSummary';

/**
 * Reference model: the shared pure lifecycle applied in memory. The store must
 * produce exactly the results this model produces, for every operation, when
 * the history goes through real SQLite.
 */
export class ReviewModel {
	reviews: ResearchReviewRecord[] = [];

	constructor(readonly symbol: string) {}

	append(command: AppendReviewCommand): boolean {
		const result = appendReview({
			symbol: this.symbol,
			reviews: this.reviews,
			draft: command.draft,
			id: command.reviewId,
			createdAt: command.createdAt
		});
		if (!result.ok) {
			return false;
		}
		this.reviews = [...result.value.reviews];
		return true;
	}

	edit(command: EditCurrentReviewCommand): boolean {
		const result = editCurrentReview({
			symbol: this.symbol,
			reviews: this.reviews,
			reviewId: command.reviewId,
			draft: command.draft
		});
		if (!result.ok) {
			return false;
		}
		this.reviews = [...result.value.reviews];
		return true;
	}

	/** The history in the domain's display order (newest first). */
	get historyDescending(): ResearchReviewRecord[] {
		return [...this.reviews].sort((a, b) => compareReviewOrder(b, a));
	}
}

/** Asserts that an authoritative store detail equals the model, field for field. */
export function expectDetailMatchesModel(detail: AssessedResearchDetail, model: ReviewModel): void {
	expect(detail.summary).toStrictEqual(deriveResearchSummary(model.symbol, model.reviews));
	const current = selectCurrentReview(model.reviews);
	expect(detail.currentReview.review).toStrictEqual(current);

	const rest = model.reviews.filter((review) => review.id !== current?.id);
	const alternativeCurrent = selectCurrentReview(rest);
	const alternativeAnchor = selectEarningsAnchor(rest);
	const pick = (review: ResearchReviewRecord | undefined) =>
		review === undefined
			? undefined
			: {
					id: review.id,
					createdAt: review.createdAt,
					reviewedAt: review.reviewedAt,
					reviewType: review.reviewType,
					thesisStatus: review.thesisStatus,
					...(review.reportingPeriod && { reportingPeriod: review.reportingPeriod }),
					...(review.reviewFrequency && { reviewFrequency: review.reviewFrequency }),
					...(review.nextReviewPeriodOverride && {
						nextReviewPeriodOverride: review.nextReviewPeriodOverride
					})
				};
	expect(detail.correctionContext.alternativeCurrent).toStrictEqual(pick(alternativeCurrent));
	expect(detail.correctionContext.alternativeAnchor).toStrictEqual(pick(alternativeAnchor));
}

export function expectHistoryMatchesModel(
	history: readonly VersionedReview[],
	model: ReviewModel
): void {
	expect(history.map((entry) => entry.review)).toStrictEqual(model.historyDescending);
}

/** Small deterministic PRNG (mulberry32) so a failing sequence can be reproduced from its seed. */
export function seededRandom(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}
