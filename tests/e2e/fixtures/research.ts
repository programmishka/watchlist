import type {
	ResearchAssessedDetailDto,
	ResearchHistoryResponse,
	ResearchMutationResponse,
	ResearchReviewDto,
	ResearchSummariesResponse,
	ResearchSummaryEntryDto,
	ResearchUnassessedDetailDto
} from '../../../src/lib/shared/researchApi';
import type { ResearchSummary } from '../../../src/lib/shared/research';

/** Synthetic Research data for the mocked E2E suite. No real review content. */

export const RESEARCH_GENERATION = 'e2e-generation-aaaaaaaa';

export function reviewDto(overrides: Partial<ResearchReviewDto> = {}): ResearchReviewDto {
	return {
		id: 'review-1',
		createdAt: '2026-12-02T09:15:00.000Z',
		reviewedAt: '2026-12-01',
		reviewType: 'EARNINGS',
		reportingPeriod: { fiscalYear: 2026, period: 'Q3' },
		thesisStatus: 'INTACT',
		reviewFrequency: 'QUARTERLY',
		monitoringFocus: 'Services margin',
		comment: 'First line of the note.\nSecond line of the note.',
		reassessmentTriggers: 'Guidance cut below consensus\nDeparture of the CEO',
		effectivePlannedPeriod: { fiscalYear: 2026, period: 'FY' },
		lastModifiedRevision: 5,
		...overrides
	};
}

export function summaryDto(
	symbol: string,
	overrides: Partial<ResearchSummary> = {}
): ResearchSummary {
	return {
		symbol,
		thesisStatus: 'INTACT',
		reviewFrequency: 'QUARTERLY',
		lastFundamentalReviewDate: '2026-12-01',
		lastReviewedEarningsPeriod: { fiscalYear: 2026, period: 'Q3' },
		nextReviewPeriod: { fiscalYear: 2026, period: 'FY' },
		nextReviewPeriodSource: 'automatic',
		currentReviewId: 'review-1',
		reviewCount: 1,
		...overrides
	};
}

export function assessedDetailDto(
	symbol: string,
	options: {
		revision?: number;
		symbolRevision?: number;
		review?: Partial<ResearchReviewDto>;
		summary?: Partial<ResearchSummary>;
		generation?: string;
	} = {}
): ResearchAssessedDetailDto {
	const current = reviewDto(options.review);
	return {
		assessed: true,
		symbol,
		version: {
			generation: options.generation ?? RESEARCH_GENERATION,
			revision: options.revision ?? 7,
			symbolRevision: options.symbolRevision ?? 5
		},
		summary: summaryDto(symbol, { currentReviewId: current.id, ...options.summary }),
		currentReview: current,
		previewContext: {}
	};
}

export function unassessedDetailDto(
	symbol: string,
	options: { revision?: number; generation?: string } = {}
): ResearchUnassessedDetailDto {
	return {
		assessed: false,
		symbol,
		version: {
			generation: options.generation ?? RESEARCH_GENERATION,
			revision: options.revision ?? 1,
			symbolRevision: 0
		}
	};
}

export function assessedEntryDto(
	symbol: string,
	summary: Partial<ResearchSummary> = {},
	symbolRevision = 5
): ResearchSummaryEntryDto {
	return {
		status: 'ASSESSED',
		symbol,
		researchSymbol: symbol.toUpperCase(),
		symbolRevision,
		summary: summaryDto(symbol.toUpperCase(), summary)
	};
}

export function notAssessedEntryDto(symbol: string): ResearchSummaryEntryDto {
	return { status: 'NOT_ASSESSED', symbol, researchSymbol: symbol.toUpperCase() };
}

export function summariesDto(
	watchlistId: string,
	entries: ResearchSummaryEntryDto[],
	options: { truncated?: boolean; generation?: string } = {}
): ResearchSummariesResponse {
	return {
		watchlistId,
		version: { generation: options.generation ?? RESEARCH_GENERATION, revision: 7 },
		membershipTruncated: options.truncated ?? false,
		entries
	};
}

export function mutationDto(
	detail: ResearchAssessedDetailDto,
	options: { replayed?: boolean } = {}
): ResearchMutationResponse {
	return { replayed: options.replayed ?? false, review: detail.currentReview, detail };
}

/** One history page. Without `nextCursor` it is the last page. */
export function historyDto(
	symbol: string,
	reviews: ResearchReviewDto[],
	options: {
		nextCursor?: string;
		historyChanged?: boolean;
		symbolRevision?: number;
		generation?: string;
	} = {}
): ResearchHistoryResponse {
	return {
		symbol,
		version: {
			generation: options.generation ?? RESEARCH_GENERATION,
			revision: 7,
			symbolRevision: options.symbolRevision ?? 5
		},
		historyChanged: options.historyChanged ?? false,
		reviews,
		...(options.nextCursor !== undefined && { nextCursor: options.nextCursor })
	};
}

/**
 * `count` distinct reviews, newest first, `<prefix>-<n>` (n from `firstIndex`). The date of
 * entry n is 2026-12-(31 - n), so ten per page stay real dates; comments name the entry.
 */
export function reviewListDto(prefix: string, count: number, firstIndex = 1): ResearchReviewDto[] {
	return Array.from({ length: count }, (_, offset) => {
		const index = firstIndex + offset;
		return reviewDto({
			id: `${prefix}-${index}`,
			reviewedAt: `2026-12-${String(31 - index).padStart(2, '0')}`,
			comment: `Note of ${prefix}-${index}.`,
			monitoringFocus: `Focus ${index}`
		});
	});
}
