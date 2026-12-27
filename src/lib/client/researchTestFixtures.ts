import { vi } from 'vitest';
import type { ResearchSummary } from '../shared/research';
import type {
	ResearchAssessedDetailDto,
	ResearchHistoryResponse,
	ResearchMutationResponse,
	ResearchReviewDto,
	ResearchSummariesResponse,
	ResearchSummaryEntryDto,
	ResearchUnassessedDetailDto
} from '../shared/researchApi';
import type { ResearchApi } from './researchApi';

/** Shared builders for the Research client unit tests (no network, no DOM). */

export const GENERATION_A = 'gen-A-aaaaaaaaaaaaaaaa';
export const GENERATION_B = 'gen-B-bbbbbbbbbbbbbbbb';

export function review(overrides: Partial<ResearchReviewDto> = {}): ResearchReviewDto {
	return {
		id: 'review-1',
		createdAt: '2026-12-02T09:15:00.000Z',
		reviewedAt: '2026-12-01',
		reviewType: 'EARNINGS',
		reportingPeriod: { fiscalYear: 2026, period: 'Q3' },
		thesisStatus: 'INTACT',
		reviewFrequency: 'QUARTERLY',
		monitoringFocus: 'Margins',
		comment: 'Solid quarter.',
		reassessmentTriggers: 'Guidance cut\nCEO departure',
		effectivePlannedPeriod: { fiscalYear: 2026, period: 'FY' },
		lastModifiedRevision: 5,
		...overrides
	};
}

export function summary(symbol: string, overrides: Partial<ResearchSummary> = {}): ResearchSummary {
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

interface VersionOptions {
	generation?: string;
	revision?: number;
	symbolRevision?: number;
}

export function assessedDetail(
	symbol: string,
	options: VersionOptions & {
		review?: Partial<ResearchReviewDto>;
		summary?: Partial<ResearchSummary>;
		alternativeCurrent?: ResearchAssessedDetailDto['previewContext']['alternativeCurrent'];
		alternativeAnchor?: ResearchAssessedDetailDto['previewContext']['alternativeAnchor'];
	} = {}
): ResearchAssessedDetailDto {
	const current = review(options.review);
	return {
		assessed: true,
		symbol,
		version: {
			generation: options.generation ?? GENERATION_A,
			revision: options.revision ?? 7,
			symbolRevision: options.symbolRevision ?? 5
		},
		summary: summary(symbol, { currentReviewId: current.id, ...options.summary }),
		currentReview: current,
		previewContext: {
			...(options.alternativeCurrent && { alternativeCurrent: options.alternativeCurrent }),
			...(options.alternativeAnchor && { alternativeAnchor: options.alternativeAnchor })
		}
	};
}

export function unassessedDetail(
	symbol: string,
	options: VersionOptions = {}
): ResearchUnassessedDetailDto {
	return {
		assessed: false,
		symbol,
		version: {
			generation: options.generation ?? GENERATION_A,
			revision: options.revision ?? 7,
			symbolRevision: options.symbolRevision ?? 0
		}
	};
}

export function assessedEntry(
	symbol: string,
	symbolRevision = 5,
	summaryOverrides: Partial<ResearchSummary> = {},
	researchSymbol = symbol.toUpperCase()
): ResearchSummaryEntryDto {
	return {
		status: 'ASSESSED',
		symbol,
		researchSymbol,
		symbolRevision,
		summary: summary(researchSymbol, summaryOverrides)
	};
}

export function notAssessedEntry(
	symbol: string,
	researchSymbol = symbol.toUpperCase()
): ResearchSummaryEntryDto {
	return { status: 'NOT_ASSESSED', symbol, researchSymbol };
}

export function summariesResponse(
	watchlistId: string,
	entries: ResearchSummaryEntryDto[],
	options: { generation?: string; revision?: number; truncated?: boolean } = {}
): ResearchSummariesResponse {
	return {
		watchlistId,
		version: { generation: options.generation ?? GENERATION_A, revision: options.revision ?? 7 },
		membershipTruncated: options.truncated ?? false,
		entries
	};
}

export function mutationResponse(
	detail: ResearchAssessedDetailDto,
	options: { replayed?: boolean; reviewId?: string } = {}
): ResearchMutationResponse {
	return {
		replayed: options.replayed ?? false,
		review: { ...detail.currentReview, id: options.reviewId ?? detail.currentReview.id },
		detail
	};
}

/** One history page. Without `nextCursor` it is the last page. */
export function historyResponse(
	symbol: string,
	reviews: ResearchReviewDto[],
	options: VersionOptions & { nextCursor?: string; historyChanged?: boolean } = {}
): ResearchHistoryResponse {
	return {
		symbol,
		version: {
			generation: options.generation ?? GENERATION_A,
			revision: options.revision ?? 7,
			symbolRevision: options.symbolRevision ?? 5
		},
		historyChanged: options.historyChanged ?? false,
		reviews,
		...(options.nextCursor !== undefined && { nextCursor: options.nextCursor })
	};
}

/** `count` distinct reviews, newest first, named `<prefix>-<n>`. */
export function reviewRange(prefix: string, count: number, firstIndex = 1): ResearchReviewDto[] {
	return Array.from({ length: count }, (_, offset) => {
		const index = firstIndex + offset;
		return review({
			id: `${prefix}-${index}`,
			reviewedAt: `2026-11-${String(30 - index).padStart(2, '0')}`,
			comment: `Note ${prefix}-${index}`
		});
	});
}

export interface Deferred<T> {
	readonly promise: Promise<T>;
	resolve(value: T): void;
	reject(reason: unknown): void;
}

export function deferred<T>(): Deferred<T> {
	let resolve!: (value: T) => void;
	let reject!: (reason: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

/** Lets already-resolved promise continuations run, without timers. */
export async function flush(): Promise<void> {
	for (let index = 0; index < 20; index++) {
		await Promise.resolve();
	}
}

export function fakeResearchApi(overrides: Partial<ResearchApi> = {}): ResearchApi {
	return {
		loadResearchSummaries: vi.fn(),
		loadResearchDetail: vi.fn(),
		loadResearchHistory: vi.fn(),
		appendResearchReview: vi.fn(),
		editResearchReview: vi.fn(),
		...overrides
	};
}
