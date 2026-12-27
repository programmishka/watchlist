import type { ResearchReviewRecord } from '../lib/shared/research';
import { utf8ByteLength } from '../lib/shared/utf8';

/**
 * Logical size of a stored review (ADR-016): the UTF-8 byte length of the JSON
 * array
 *
 *   [id, createdAt, reviewedAt, reviewType, reportingPeriod, thesisStatus,
 *    reviewFrequency, nextReviewPeriodOverride, monitoringFocus, comment,
 *    sourceUrl, effectivePlannedPeriod]
 *
 * followed by `reassessmentTriggers` only when the review has them, with
 * absent values as `null` and periods as `[fiscalYear, label]`. It covers
 * exactly the normalized persisted review content and nothing incidental:
 * no revision numbers, retry keys or hashes, so a mutation that changes only
 * storage metadata is classified as neutral. `id` and `createdAt` never change
 * on an edit, so they cancel out of an edit's delta.
 *
 * `sourceUrl` is the retired Source link: no longer part of the domain, but a
 * legacy value is still persisted in its row and therefore still counted. The
 * slot and the conditional trailing element keep every size stored before the
 * triggers existed equal to its recomputation, which the integrity check (and
 * with it the recovery gate) relies on.
 *
 * It is deterministic and independent of SQLite's page layout. It decides
 * whether an edit may grow storage (and therefore needs the actual physical
 * size check); it is never used as the budget measurement itself.
 */
export function reviewLogicalSize(
	review: ResearchReviewRecord,
	retiredSourceLink: string | null
): number {
	const period = (value: { fiscalYear: number; period: string } | undefined) =>
		value === undefined ? null : [value.fiscalYear, value.period];
	const content: unknown[] = [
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
		retiredSourceLink,
		period(review.effectivePlannedPeriod)
	];
	if (review.reassessmentTriggers !== undefined) {
		content.push(review.reassessmentTriggers);
	}
	return utf8ByteLength(JSON.stringify(content));
}
