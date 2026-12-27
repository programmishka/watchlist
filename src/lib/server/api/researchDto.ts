import { copyFiscalPeriod } from '../../shared/fiscalPeriod';
import type { ResearchSummary } from '../../shared/research';
import type {
	ResearchAssessedDetailDto,
	ResearchDetailResponse,
	ResearchHistoryResponse,
	ResearchMutationResponse,
	ResearchReviewDto,
	ResearchSchedulingReviewDto,
	ResearchSummariesResponse,
	ResearchSummaryEntryDto
} from '../../shared/researchApi';
import type {
	ResearchHistoryView,
	ResearchMembershipEntry,
	ResearchSummariesView
} from '../research/ResearchQueryService';
import type {
	AssessedResearchDetail,
	ResearchDetail,
	ResearchMutationResult,
	SchedulingReview,
	SymbolVersion,
	VersionedReview
} from '../research/researchStoreContract';

/**
 * Explicit store → transport mapping for Research (TASK-050). Every property is
 * copied by name: nothing is spread, so a field added to a storage type later
 * (a hash, a retry identity, a row ID) cannot reach a client by accident.
 * Optional properties are omitted when absent, never serialized as `null`.
 */

function toSummary(summary: ResearchSummary): ResearchSummary {
	return {
		symbol: summary.symbol,
		thesisStatus: summary.thesisStatus,
		...(summary.reviewFrequency !== undefined && { reviewFrequency: summary.reviewFrequency }),
		lastFundamentalReviewDate: summary.lastFundamentalReviewDate,
		...(summary.lastReviewedEarningsPeriod !== undefined && {
			lastReviewedEarningsPeriod: copyFiscalPeriod(summary.lastReviewedEarningsPeriod)
		}),
		...(summary.nextReviewPeriod !== undefined && {
			nextReviewPeriod: copyFiscalPeriod(summary.nextReviewPeriod)
		}),
		...(summary.nextReviewPeriodSource !== undefined && {
			nextReviewPeriodSource: summary.nextReviewPeriodSource
		}),
		currentReviewId: summary.currentReviewId,
		reviewCount: summary.reviewCount
	};
}

export function toReviewDto({ review, lastModifiedRevision }: VersionedReview): ResearchReviewDto {
	return {
		id: review.id,
		createdAt: review.createdAt,
		reviewedAt: review.reviewedAt,
		reviewType: review.reviewType,
		...(review.reportingPeriod !== undefined && {
			reportingPeriod: copyFiscalPeriod(review.reportingPeriod)
		}),
		thesisStatus: review.thesisStatus,
		...(review.reviewFrequency !== undefined && { reviewFrequency: review.reviewFrequency }),
		...(review.nextReviewPeriodOverride !== undefined && {
			nextReviewPeriodOverride: copyFiscalPeriod(review.nextReviewPeriodOverride)
		}),
		...(review.monitoringFocus !== undefined && { monitoringFocus: review.monitoringFocus }),
		...(review.comment !== undefined && { comment: review.comment }),
		...(review.reassessmentTriggers !== undefined && {
			reassessmentTriggers: review.reassessmentTriggers
		}),
		...(review.effectivePlannedPeriod !== undefined && {
			effectivePlannedPeriod: copyFiscalPeriod(review.effectivePlannedPeriod)
		}),
		lastModifiedRevision
	};
}

function toSchedulingReviewDto(review: SchedulingReview): ResearchSchedulingReviewDto {
	return {
		id: review.id,
		createdAt: review.createdAt,
		reviewedAt: review.reviewedAt,
		reviewType: review.reviewType,
		...(review.reportingPeriod !== undefined && {
			reportingPeriod: copyFiscalPeriod(review.reportingPeriod)
		}),
		thesisStatus: review.thesisStatus,
		...(review.reviewFrequency !== undefined && { reviewFrequency: review.reviewFrequency }),
		...(review.nextReviewPeriodOverride !== undefined && {
			nextReviewPeriodOverride: copyFiscalPeriod(review.nextReviewPeriodOverride)
		})
	};
}

function toVersion(version: SymbolVersion) {
	return {
		generation: version.generation,
		revision: version.revision,
		symbolRevision: version.symbolRevision
	};
}

export function toAssessedDetailDto(detail: AssessedResearchDetail): ResearchAssessedDetailDto {
	const { alternativeCurrent, alternativeAnchor } = detail.correctionContext;
	return {
		assessed: true,
		symbol: detail.symbol,
		version: toVersion(detail),
		summary: toSummary(detail.summary),
		currentReview: toReviewDto(detail.currentReview),
		previewContext: {
			...(alternativeCurrent !== undefined && {
				alternativeCurrent: toSchedulingReviewDto(alternativeCurrent)
			}),
			...(alternativeAnchor !== undefined && {
				alternativeAnchor: toSchedulingReviewDto(alternativeAnchor)
			})
		}
	};
}

export function toDetailResponse(detail: ResearchDetail): ResearchDetailResponse {
	return detail.assessed
		? toAssessedDetailDto(detail)
		: { assessed: false, symbol: detail.symbol, version: toVersion(detail) };
}

export function toMutationResponse(result: ResearchMutationResult): ResearchMutationResponse {
	return {
		replayed: result.replayed,
		review: toReviewDto(result.review),
		detail: toAssessedDetailDto(result.detail)
	};
}

export function toHistoryResponse(
	view: ResearchHistoryView,
	symbol: string
): ResearchHistoryResponse {
	if (view.historyChanged) {
		return {
			symbol,
			version: toVersion(view.current),
			historyChanged: true,
			reviews: []
		};
	}
	const { page } = view;
	return {
		symbol: page.symbol,
		version: toVersion(page),
		historyChanged: false,
		reviews: page.reviews.map(toReviewDto),
		...(page.nextCursor !== undefined && { nextCursor: page.nextCursor })
	};
}

function toSummaryEntryDto(entry: ResearchMembershipEntry): ResearchSummaryEntryDto {
	switch (entry.status) {
		case 'ASSESSED':
			return {
				status: 'ASSESSED',
				symbol: entry.symbol,
				researchSymbol: entry.researchSymbol,
				symbolRevision: entry.symbolRevision,
				summary: toSummary(entry.summary)
			};
		case 'NOT_ASSESSED':
			return {
				status: 'NOT_ASSESSED',
				symbol: entry.symbol,
				researchSymbol: entry.researchSymbol
			};
		case 'UNAVAILABLE':
			return { status: 'UNAVAILABLE', symbol: entry.symbol, reason: entry.reason };
	}
}

export function toSummariesResponse(view: ResearchSummariesView): ResearchSummariesResponse {
	return {
		watchlistId: view.watchlistId,
		version: { generation: view.version.generation, revision: view.version.revision },
		entries: view.entries.map(toSummaryEntryDto),
		membershipTruncated: view.membershipTruncated
	};
}
