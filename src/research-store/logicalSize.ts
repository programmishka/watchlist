import type { ResearchReviewRecord } from '../lib/shared/research';
import { utf8ByteLength } from '../lib/shared/utf8';

/**
 * Logical size of a review (ADR-016): the UTF-8 byte length of the JSON array
 *
 *   [id, createdAt, reviewedAt, reviewType, reportingPeriod, thesisStatus,
 *    reviewFrequency, nextReviewPeriodOverride, monitoringFocus, comment,
 *    sourceUrl, effectivePlannedPeriod]
 *
 * with absent values as `null` and periods as `[fiscalYear, label]`. It covers
 * exactly the normalized persisted review content and nothing incidental:
 * no revision numbers, retry keys or hashes, so a mutation that changes only
 * storage metadata is classified as neutral. `id` and `createdAt` never change
 * on an edit, so they cancel out of an edit's delta.
 *
 * It is deterministic and independent of SQLite's page layout. It decides
 * whether an edit may grow storage (and therefore needs the actual physical
 * size check); it is never used as the budget measurement itself.
 */
export function reviewLogicalSize(review: ResearchReviewRecord): number {
	const period = (value: { fiscalYear: number; period: string } | undefined) =>
		value === undefined ? null : [value.fiscalYear, value.period];
	return utf8ByteLength(
		JSON.stringify([
			review.id,
			review.createdAt,
			review.reviewedAt,
			review.reviewType,
			period(review.reportingPeriod),
			review.thesisStatus,
			review.reviewFrequency ?? null,
			period(review.nextReviewPeriodOverride),
			review.monitoringFocus ?? null,
			review.comment ?? null,
			review.sourceUrl ?? null,
			period(review.effectivePlannedPeriod)
		])
	);
}
