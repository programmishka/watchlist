import { describe, expect, it } from 'vitest';
import type { FiscalPeriod } from './fiscalPeriod';
import type {
	AppendReviewDraft,
	EditCurrentReviewDraft,
	ResearchResult,
	ResearchReviewRecord,
	ResearchSummary
} from './research';
import { appendReview, editCurrentReview } from './researchLifecycle';
import {
	PREVIEW_CANDIDATE_CREATED_AT,
	previewAppendReview,
	previewCurrentReviewCorrection,
	previewFirstReview,
	type ResearchPreviewInput
} from './researchPreview';
import {
	deriveResearchSummary,
	selectCurrentReview,
	selectEarningsAnchor
} from './researchSummary';

/**
 * Sufficiency proof for the TASK-050 preview context: the shared lifecycle run
 * over `{current, alternativeCurrent, alternativeAnchor}` must equal the same
 * lifecycle run over the COMPLETE history, for every supported draft. The
 * context is derived here exactly as the store derives it (the shared selectors
 * over the history without the current review).
 */

const SYMBOL = 'AAPL';
const instant = (n: number) => new Date(Date.UTC(2026, 0, 1) + n * 1000).toISOString();

function contextFor(reviews: readonly ResearchReviewRecord[]): ResearchPreviewInput {
	const current = selectCurrentReview(reviews)!;
	const rest = reviews.filter((review) => review.id !== current.id);
	return {
		summary: deriveResearchSummary(SYMBOL, reviews)!,
		currentReview: current,
		previewContext: {
			alternativeCurrent: selectCurrentReview(rest),
			alternativeAnchor: selectEarningsAnchor(rest)
		}
	};
}

function build(drafts: AppendReviewDraft[]): ResearchReviewRecord[] {
	let reviews: readonly ResearchReviewRecord[] = [];
	drafts.forEach((draft, index) => {
		const result = appendReview({
			symbol: SYMBOL,
			reviews,
			draft,
			id: `r${index}`,
			createdAt: instant(index)
		});
		if (!result.ok) {
			throw new Error(`fixture invalid: ${JSON.stringify(result.errors)}`);
		}
		reviews = result.value.reviews;
	});
	return [...reviews];
}

const earnings = (
	reviewedAt: string,
	fiscalYear: number,
	period: FiscalPeriod['period'],
	extra: Partial<AppendReviewDraft> = {}
): AppendReviewDraft => ({
	reviewedAt,
	reviewType: 'EARNINGS',
	reportingPeriod: { fiscalYear, period },
	thesisStatus: 'INTACT',
	...extra
});
const event = (reviewedAt: string, extra: Partial<AppendReviewDraft> = {}): AppendReviewDraft => ({
	reviewedAt,
	reviewType: 'EVENT_DRIVEN',
	thesisStatus: 'INTACT',
	...extra
});

function fullAppend(reviews: ResearchReviewRecord[], draft: AppendReviewDraft, n: number) {
	const result = appendReview({
		symbol: SYMBOL,
		reviews,
		draft,
		id: 'preview-candidate',
		createdAt: instant(n)
	});
	return result.ok ? { ok: true as const, value: result.value.summary } : result;
}

function fullEdit(reviews: ResearchReviewRecord[], draft: EditCurrentReviewDraft) {
	const result = editCurrentReview({
		symbol: SYMBOL,
		reviews,
		reviewId: selectCurrentReview(reviews)!.id,
		draft
	});
	return result.ok ? { ok: true as const, value: result.value.summary } : result;
}

function expectAppendEquivalent(
	reviews: ResearchReviewRecord[],
	draft: AppendReviewDraft
): ResearchResult<ResearchSummary> {
	const createdAt = instant(reviews.length + 1000);
	const preview = previewAppendReview(contextFor(reviews), draft, { createdAt });
	const authoritative = fullAppend(reviews, draft, reviews.length + 1000);
	expect(preview).toEqual(authoritative);
	return preview;
}

function expectEditEquivalent(
	reviews: ResearchReviewRecord[],
	draft: EditCurrentReviewDraft
): ResearchResult<ResearchSummary> {
	const preview = previewCurrentReviewCorrection(contextFor(reviews), draft);
	expect(preview).toEqual(fullEdit(reviews, draft));
	return preview;
}

const editOf = (
	current: ResearchReviewRecord,
	overrides: Partial<EditCurrentReviewDraft> = {}
): EditCurrentReviewDraft => ({
	reviewedAt: current.reviewedAt,
	reviewType: current.reviewType,
	...(current.reportingPeriod && { reportingPeriod: current.reportingPeriod }),
	thesisStatus: current.thesisStatus,
	reviewFrequency: current.reviewFrequency ?? null,
	nextReviewPeriodOverride: current.nextReviewPeriodOverride ?? null,
	...overrides
});

describe('preview equivalence: named scenarios', () => {
	const history = () =>
		build([
			earnings('2026-01-10', 2025, 'Q3', { reviewFrequency: 'QUARTERLY' }),
			earnings('2026-02-20', 2025, 'Q4'),
			event('2026-03-05', { thesisStatus: 'UNDER_OBSERVATION' }),
			earnings('2026-05-02', 2026, 'Q1', { thesisStatus: 'AT_RISK' })
		]);

	it('empty history: the first review needs no context', () => {
		const draft = earnings('2026-01-15', 2025, 'Q4', { reviewFrequency: 'SEMI_ANNUALLY' });
		const first = previewFirstReview(SYMBOL, draft, { createdAt: instant(1) });
		const authoritative = appendReview({
			symbol: SYMBOL,
			reviews: [],
			draft,
			id: 'preview-candidate',
			createdAt: instant(1)
		});
		expect(first).toEqual({
			ok: true,
			value: (authoritative as { ok: true; value: { summary: ResearchSummary } }).value.summary
		});
	});

	it('single review: no alternatives exist', () => {
		const reviews = build([earnings('2026-01-10', 2025, 'Q4', { reviewFrequency: 'QUARTERLY' })]);
		expect(contextFor(reviews).previewContext).toEqual({
			alternativeCurrent: undefined,
			alternativeAnchor: undefined
		});
		expectAppendEquivalent(reviews, event('2026-02-01'));
		expectEditEquivalent(reviews, editOf(reviews[0], { thesisStatus: 'AT_RISK' }));
	});

	it('append that becomes current inherits an omitted frequency, or clears it with null', () => {
		const reviews = history();
		const inherited = expectAppendEquivalent(reviews, event('2026-06-01'));
		expect(inherited.ok && inherited.value.reviewFrequency).toBe('QUARTERLY');
		const cleared = expectAppendEquivalent(reviews, event('2026-06-01', { reviewFrequency: null }));
		expect(cleared.ok && cleared.value.reviewFrequency).toBeUndefined();
		const set = expectAppendEquivalent(
			reviews,
			event('2026-06-01', { reviewFrequency: 'ANNUALLY' })
		);
		expect(set.ok && set.value.reviewFrequency).toBe('ANNUALLY');
	});

	it('override reset versus preservation on a new current review (T1–T5)', () => {
		const reviews = build([
			earnings('2026-01-10', 2025, 'Q4', {
				reviewFrequency: 'QUARTERLY',
				nextReviewPeriodOverride: { fiscalYear: 2026, period: 'Q3' }
			})
		]);
		// T2: an event review with unchanged frequency preserves the override.
		const kept = expectAppendEquivalent(reviews, event('2026-02-01'));
		expect(kept.ok && kept.value.nextReviewPeriodSource).toBe('override');
		// T3: a changed frequency drops it.
		const dropped = expectAppendEquivalent(
			reviews,
			event('2026-02-01', { reviewFrequency: 'ANNUALLY' })
		);
		expect(dropped.ok && dropped.value.nextReviewPeriodSource).toBe('automatic');
		// T1: an earnings review clears it.
		const reset = expectAppendEquivalent(reviews, earnings('2026-02-01', 2026, 'Q1'));
		expect(reset.ok && reset.value.nextReviewPeriodSource).toBe('automatic');
		// T4/T5: explicit period sets, explicit null clears.
		expectAppendEquivalent(
			reviews,
			event('2026-02-01', { nextReviewPeriodOverride: { fiscalYear: 2027, period: 'Q1' } })
		);
		expectAppendEquivalent(reviews, event('2026-02-01', { nextReviewPeriodOverride: null }));
	});

	it('backdated append: the live thesis, frequency and date stay; the anchor and count may move', () => {
		const reviews = history();
		const backdatedAnchor = expectAppendEquivalent(reviews, earnings('2026-01-02', 2026, 'Q2'));
		expect(backdatedAnchor.ok && backdatedAnchor.value.lastFundamentalReviewDate).toBe(
			'2026-05-02'
		);
		expect(backdatedAnchor.ok && backdatedAnchor.value.lastReviewedEarningsPeriod).toEqual({
			fiscalYear: 2026,
			period: 'Q2'
		});
		expect(backdatedAnchor.ok && backdatedAnchor.value.reviewCount).toBe(5);
		const backdatedLower = expectAppendEquivalent(reviews, earnings('2026-01-02', 2024, 'Q1'));
		expect(backdatedLower.ok && backdatedLower.value.lastReviewedEarningsPeriod).toEqual({
			fiscalYear: 2026,
			period: 'Q1'
		});
		expectAppendEquivalent(reviews, event('2025-01-01', { thesisStatus: 'AT_RISK' }));
	});

	it('tied reviewedAt: the new review sorts after existing reviews and becomes current', () => {
		const reviews = history();
		const tied = expectAppendEquivalent(reviews, event('2026-05-02', { thesisStatus: 'INTACT' }));
		expect(tied.ok && tied.value.thesisStatus).toBe('INTACT');
	});

	it('tied checkpoints keep the original stored label chosen by review order', () => {
		// Q4 and FY of one fiscal year share the checkpoint; the later review's label wins.
		const reviews = build([
			earnings('2026-01-10', 2025, 'Q4', { reviewFrequency: 'ANNUALLY' }),
			earnings('2026-02-10', 2025, 'FY')
		]);
		const same = expectAppendEquivalent(reviews, earnings('2026-03-10', 2025, 'Q4'));
		expect(same.ok && same.value.lastReviewedEarningsPeriod).toEqual({
			fiscalYear: 2025,
			period: 'Q4'
		});
		// A backdated tie loses to the existing anchor's label.
		const backdatedTie = expectAppendEquivalent(reviews, earnings('2026-01-02', 2025, 'Q4'));
		expect(backdatedTie.ok && backdatedTie.value.lastReviewedEarningsPeriod).toEqual({
			fiscalYear: 2025,
			period: 'FY'
		});
		expectEditEquivalent(
			reviews,
			editOf(reviews[1], { reportingPeriod: { fiscalYear: 2025, period: 'Q4' } })
		);
	});

	it('correction that demotes the current review: the alternative current supplies the live plan', () => {
		const reviews = history();
		const current = reviews[3];
		const demoted = expectEditEquivalent(reviews, editOf(current, { reviewedAt: '2026-01-01' }));
		expect(demoted.ok && demoted.value.currentReviewId).toBe('r2');
		expect(demoted.ok && demoted.value.thesisStatus).toBe('UNDER_OBSERVATION');
		expect(demoted.ok && demoted.value.lastFundamentalReviewDate).toBe('2026-03-05');
	});

	it('correction that changes the reporting period or the review type moves the anchor', () => {
		const reviews = history();
		const current = reviews[3];
		const lowered = expectEditEquivalent(
			reviews,
			editOf(current, { reportingPeriod: { fiscalYear: 2024, period: 'FY' } })
		);
		expect(lowered.ok && lowered.value.lastReviewedEarningsPeriod).toEqual({
			fiscalYear: 2025,
			period: 'Q4'
		});
		const asEvent = expectEditEquivalent(reviews, {
			...editOf(current, { reviewType: 'EVENT_DRIVEN' }),
			reportingPeriod: { fiscalYear: 2030, period: 'Q1' }
		});
		// The contextual period of an event review never becomes the anchor.
		expect(asEvent.ok && asEvent.value.lastReviewedEarningsPeriod).toEqual({
			fiscalYear: 2025,
			period: 'Q4'
		});
		expectEditEquivalent(
			reviews,
			editOf(current, { reportingPeriod: { fiscalYear: 2027, period: 'Q2' } })
		);
	});

	it('correction that removes the highest anchor (current is the anchor, then stops being one)', () => {
		const reviews = build([
			earnings('2026-01-10', 2025, 'Q3', { reviewFrequency: 'QUARTERLY' }),
			earnings('2026-02-20', 2025, 'Q4')
		]);
		const removed = expectEditEquivalent(reviews, {
			...editOf(reviews[1], { reviewType: 'EVENT_DRIVEN' })
		});
		expect(removed.ok && removed.value.lastReviewedEarningsPeriod).toEqual({
			fiscalYear: 2025,
			period: 'Q3'
		});
	});

	it('inherited and cleared frequency, override reset and preservation in corrections', () => {
		const reviews = build([
			earnings('2026-01-10', 2025, 'Q3', { reviewFrequency: 'SEMI_ANNUALLY' }),
			event('2026-02-20', {
				reviewFrequency: 'QUARTERLY',
				nextReviewPeriodOverride: { fiscalYear: 2027, period: 'Q2' }
			})
		]);
		const current = reviews[1];
		expectEditEquivalent(reviews, editOf(current, { reviewFrequency: null }));
		expectEditEquivalent(reviews, editOf(current, { nextReviewPeriodOverride: null }));
		expectEditEquivalent(reviews, editOf(current, { reviewFrequency: 'ANNUALLY' }));
		expectEditEquivalent(reviews, editOf(current));
		// Demotion hands the live frequency and override to the other review.
		expectEditEquivalent(reviews, editOf(current, { reviewedAt: '2025-06-01' }));
	});

	it('invalid drafts fail identically (same typed errors)', () => {
		const reviews = history();
		const bad = { ...event('2026-06-01'), reviewedAt: '2026-02-30' } as AppendReviewDraft;
		const preview = previewAppendReview(contextFor(reviews), bad);
		expect(preview.ok).toBe(false);
		expect(preview).toEqual(fullAppend(reviews, bad, 99));
	});

	it('never mutates its input and keeps the default candidate instant after every real instant', () => {
		const reviews = history();
		const input = contextFor(reviews);
		const snapshot = JSON.stringify(input);
		previewAppendReview(input, event('2026-06-01'));
		previewCurrentReviewCorrection(input, editOf(input.currentReview as ResearchReviewRecord));
		expect(JSON.stringify(input)).toBe(snapshot);
		expect(PREVIEW_CANDIDATE_CREATED_AT > instant(10_000_000)).toBe(true);
	});

	it('avoids a candidate id that collides with an existing review', () => {
		const reviews = build([event('2026-01-01'), event('2026-02-01')]).map((review, index) =>
			index === 0 ? { ...review, id: 'preview-candidate' } : review
		);
		expect(previewAppendReview(contextFor(reviews), event('2026-03-01')).ok).toBe(true);
	});
});

// ---------------------------------------------------------------------------
// Randomized equivalence over complete histories (seeded, deterministic)
// ---------------------------------------------------------------------------

function mulberry32(seed: number) {
	let state = seed;
	return () => {
		state |= 0;
		state = (state + 0x6d2b79f5) | 0;
		let t = Math.imul(state ^ (state >>> 15), 1 | state);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

describe('preview equivalence: seeded randomized histories', () => {
	const PERIODS: FiscalPeriod['period'][] = ['Q1', 'Q2', 'Q3', 'Q4', 'H1', 'H2', 'FY'];
	const DATES = [
		'2026-01-05',
		'2026-01-05',
		'2026-02-10',
		'2026-02-10',
		'2026-03-15',
		'2026-06-01',
		'2025-11-20'
	];
	const FREQUENCIES = ['ANNUALLY', 'SEMI_ANNUALLY', 'QUARTERLY'] as const;
	const THESES = ['INTACT', 'UNDER_OBSERVATION', 'AT_RISK'] as const;

	function randomPeriod(rand: () => number): FiscalPeriod {
		return {
			fiscalYear: 2024 + Math.floor(rand() * 3),
			period: PERIODS[Math.floor(rand() * PERIODS.length)]
		};
	}

	function randomAppendDraft(rand: () => number): AppendReviewDraft {
		const earningsReview = rand() < 0.6;
		const frequencyRoll = rand();
		const overrideRoll = rand();
		return {
			reviewedAt: DATES[Math.floor(rand() * DATES.length)],
			reviewType: earningsReview ? 'EARNINGS' : 'EVENT_DRIVEN',
			...((earningsReview || rand() < 0.3) && { reportingPeriod: randomPeriod(rand) }),
			thesisStatus: THESES[Math.floor(rand() * THESES.length)],
			// omitted / null / value
			...(frequencyRoll < 0.34
				? {}
				: frequencyRoll < 0.5
					? { reviewFrequency: null }
					: { reviewFrequency: FREQUENCIES[Math.floor(rand() * FREQUENCIES.length)] }),
			...(overrideRoll < 0.6
				? {}
				: overrideRoll < 0.7
					? { nextReviewPeriodOverride: null }
					: { nextReviewPeriodOverride: randomPeriod(rand) })
		};
	}

	function randomEditDraft(rand: () => number): EditCurrentReviewDraft {
		const base = randomAppendDraft(rand);
		return {
			...base,
			reviewFrequency:
				base.reviewFrequency ?? (rand() < 0.5 ? null : FREQUENCIES[Math.floor(rand() * 3)]),
			nextReviewPeriodOverride:
				base.nextReviewPeriodOverride ?? (rand() < 0.7 ? null : randomPeriod(rand))
		};
	}

	it.each([1, 2, 3, 4, 5, 6, 7, 8])(
		'seed %i: 40 random histories, each with 6 appends and 6 corrections, equal the full-history lifecycle',
		(seed) => {
			const rand = mulberry32(seed * 7919);
			let comparisons = 0;
			for (let historyIndex = 0; historyIndex < 40; historyIndex++) {
				const length = 1 + Math.floor(rand() * 9);
				const drafts = Array.from({ length }, () => randomAppendDraft(rand));
				// Random drafts can be rejected only for structural reasons we avoid; skip defensively.
				let reviews: ResearchReviewRecord[];
				try {
					reviews = build(drafts);
				} catch {
					continue;
				}
				for (let i = 0; i < 6; i++) {
					expectAppendEquivalent(reviews, randomAppendDraft(rand));
					expectEditEquivalent(reviews, randomEditDraft(rand));
					comparisons += 2;
				}
			}
			expect(comparisons).toBeGreaterThan(300);
		}
	);

	it('negative control: each context field is necessary (omitting it changes at least one preview)', () => {
		const rand = mulberry32(424242);
		let withoutAnchor = 0;
		let withoutCurrent = 0;
		for (let historyIndex = 0; historyIndex < 60; historyIndex++) {
			let reviews: ResearchReviewRecord[];
			try {
				reviews = build(
					Array.from({ length: 2 + Math.floor(rand() * 8) }, () => randomAppendDraft(rand))
				);
			} catch {
				continue;
			}
			const full = contextFor(reviews);
			for (let i = 0; i < 6; i++) {
				const edit = randomEditDraft(rand);
				const authoritative = fullEdit(reviews, edit);
				const noAnchor = previewCurrentReviewCorrection(
					{
						...full,
						previewContext: { alternativeCurrent: full.previewContext.alternativeCurrent }
					},
					edit
				);
				const noCurrent = previewCurrentReviewCorrection(
					{
						...full,
						previewContext: { alternativeAnchor: full.previewContext.alternativeAnchor }
					},
					edit
				);
				if (JSON.stringify(noAnchor) !== JSON.stringify(authoritative)) withoutAnchor++;
				if (JSON.stringify(noCurrent) !== JSON.stringify(authoritative)) withoutCurrent++;
			}
		}
		expect(withoutAnchor).toBeGreaterThan(0);
		expect(withoutCurrent).toBeGreaterThan(0);
	});
});
