import { vi } from 'vitest';
import type { DiagnosticContext, DiagnosticLogger } from '../diagnostics/DiagnosticLogger';
import type { WatchlistRepository, WatchlistsDocument } from '../persistence/WatchlistRepository';
import type { ResearchReviewRecord, ResearchSummary } from '../../shared/research';
import type { ResearchRepository } from './ResearchRepository';
import type {
	AssessedResearchDetail,
	ResearchMutationResult,
	StoreOutcome,
	VersionedReview
} from './researchStoreContract';

/** Test doubles shared by the Research application tests (TASK-050). Never imported by production code. */

export const GENERATION = 'AbCdEfGhIjKlMnOpQrStUv';

export const ok = <T>(value: T): StoreOutcome<T> => ({ status: 'ok', value });

export function summaryOf(
	symbol: string,
	overrides: Partial<ResearchSummary> = {}
): ResearchSummary {
	return {
		symbol,
		thesisStatus: 'INTACT',
		reviewFrequency: 'QUARTERLY',
		lastFundamentalReviewDate: '2026-01-15',
		lastReviewedEarningsPeriod: { fiscalYear: 2025, period: 'Q4' },
		nextReviewPeriod: { fiscalYear: 2026, period: 'Q1' },
		nextReviewPeriodSource: 'automatic',
		currentReviewId: 'review-1',
		reviewCount: 1,
		...overrides
	};
}

export function reviewOf(overrides: Partial<ResearchReviewRecord> = {}): VersionedReview {
	return {
		review: {
			id: 'review-1',
			createdAt: '2026-01-15T10:00:00.000Z',
			reviewedAt: '2026-01-15',
			reviewType: 'EARNINGS',
			reportingPeriod: { fiscalYear: 2025, period: 'Q4' },
			thesisStatus: 'INTACT',
			reviewFrequency: 'QUARTERLY',
			effectivePlannedPeriod: { fiscalYear: 2026, period: 'Q1' },
			...overrides
		},
		lastModifiedRevision: 1
	};
}

export function assessedDetail(
	symbol = 'AAPL',
	overrides: Partial<AssessedResearchDetail> = {}
): AssessedResearchDetail {
	return {
		assessed: true,
		symbol,
		generation: GENERATION,
		revision: 1,
		symbolRevision: 1,
		summary: summaryOf(symbol),
		currentReview: reviewOf(),
		correctionContext: {},
		...overrides
	};
}

export function mutationResult(
	overrides: Partial<ResearchMutationResult> = {}
): ResearchMutationResult {
	const detail = assessedDetail();
	return { replayed: false, review: detail.currentReview, detail, ...overrides };
}

/** A repository whose every operation is a spy that fails loudly until the test scripts it. */
export function fakeResearchRepository(): {
	[K in keyof ResearchRepository]: ReturnType<typeof vi.fn<ResearchRepository[K]>>;
} {
	const unscripted = (name: string) =>
		vi.fn(async () => {
			throw new Error(`unscripted repository call: ${name}`);
		});
	return {
		getSummaries: unscripted('getSummaries'),
		getDetail: unscripted('getDetail'),
		getHistory: unscripted('getHistory'),
		appendReview: unscripted('appendReview'),
		editCurrentReview: unscripted('editCurrentReview')
	} as never;
}

export function fakeWatchlistRepository(
	documents: Record<string, WatchlistsDocument> = {}
): WatchlistRepository & { get: ReturnType<typeof vi.fn>; save: ReturnType<typeof vi.fn> } {
	return {
		get: vi.fn(async (userId: string) => documents[userId] ?? { watchlists: [] }),
		save: vi.fn(async () => {
			throw new Error('Research must never write Watchlists');
		})
	};
}

export interface RecordingLogger extends DiagnosticLogger {
	readonly events: Array<{ level: 'warn' | 'error'; event: string; context: DiagnosticContext }>;
}

export function recordingLogger(): RecordingLogger {
	const events: RecordingLogger['events'] = [];
	return {
		events,
		warn: (event, context) => void events.push({ level: 'warn', event, context }),
		error: (event, context) => void events.push({ level: 'error', event, context })
	};
}

/** A clock that returns the same instant and counts reads. */
export function fixedClock(iso: string) {
	const clock = vi.fn(() => new Date(iso));
	return clock;
}
