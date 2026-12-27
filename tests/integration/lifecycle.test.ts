import { describe, expect, it } from 'vitest';
import type {
	AssessedResearchDetail,
	VersionedReview
} from '../../src/lib/server/research/researchStoreContract';
import type { AppendReviewDraft, EditCurrentReviewDraft } from '../../src/lib/shared/research';
import type { FiscalPeriodLabel } from '../../src/lib/shared/fiscalPeriod';
import {
	expectDetailMatchesModel,
	expectHistoryMatchesModel,
	ReviewModel,
	seededRandom
} from './model';
import {
	appendCommand,
	earnings,
	editCommand,
	eventDriven,
	freshUser,
	generationOf,
	integrityProblems,
	instant,
	ok,
	storeFor
} from './support';

async function fullHistory(
	store: ReturnType<typeof storeFor>,
	symbol = 'AAPL'
): Promise<VersionedReview[]> {
	const reviews: VersionedReview[] = [];
	let cursor: string | undefined;
	do {
		const page = ok(await store.getHistory({ symbol, limit: 25, ...(cursor && { cursor }) }));
		reviews.push(...page.reviews);
		cursor = page.nextCursor;
	} while (cursor !== undefined);
	return reviews;
}

async function assessed(store: ReturnType<typeof storeFor>, symbol = 'AAPL') {
	const detail = ok(await store.getDetail(symbol));
	if (!detail.assessed) {
		throw new Error('expected an assessed symbol');
	}
	return detail satisfies AssessedResearchDetail;
}

describe('domain lifecycle through real persistence', () => {
	it('preserves ids, creation instants, original period labels, resolved frequency and plan snapshots', async () => {
		const store = storeFor(freshUser());
		const generation = await generationOf(store);
		const result = ok(
			await store.appendReview(
				appendCommand(generation, {
					reviewId: 'first',
					createdAt: instant(5),
					draft: earnings('2026-02-01', 2025, 'Q4', {
						reviewFrequency: 'SEMI_ANNUALLY',
						monitoringFocus: 'Margins',
						comment: 'Line one\nLine two',
						reassessmentTriggers: 'Guidance cut\nCEO departure'
					})
				})
			)
		);
		expect(result.review.review).toStrictEqual({
			id: 'first',
			createdAt: instant(5),
			reviewedAt: '2026-02-01',
			reviewType: 'EARNINGS',
			reportingPeriod: { fiscalYear: 2025, period: 'Q4' },
			thesisStatus: 'INTACT',
			reviewFrequency: 'SEMI_ANNUALLY',
			monitoringFocus: 'Margins',
			comment: 'Line one\nLine two',
			reassessmentTriggers: 'Guidance cut\nCEO departure',
			// Plan snapshot: Q4 FY2025 anchor, semi-annual => H1 FY2026, in the original label form.
			effectivePlannedPeriod: { fiscalYear: 2026, period: 'H1' }
		});
		expect(result.detail.summary.lastReviewedEarningsPeriod).toStrictEqual({
			fiscalYear: 2025,
			period: 'Q4'
		});
	});

	it('inherits the predecessor frequency, honours explicit null, and keeps historical snapshots immutable', async () => {
		const store = storeFor(freshUser());
		const generation = await generationOf(store);
		const first = ok(
			await store.appendReview(
				appendCommand(generation, {
					reviewId: 'r1',
					createdAt: instant(1),
					draft: earnings('2026-01-10', 2025, 'Q3', { reviewFrequency: 'QUARTERLY' })
				})
			)
		);
		const second = ok(
			await store.appendReview(
				appendCommand(generation, {
					reviewId: 'r2',
					createdAt: instant(2),
					draft: eventDriven('2026-02-10') // frequency omitted: inherited
				})
			)
		);
		expect(second.review.review.reviewFrequency).toBe('QUARTERLY');
		const cleared = ok(
			await store.appendReview(
				appendCommand(generation, {
					reviewId: 'r3',
					createdAt: instant(3),
					draft: eventDriven('2026-03-10', { reviewFrequency: null })
				})
			)
		);
		expect(cleared.review.review.reviewFrequency).toBeUndefined();
		expect(cleared.detail.summary.nextReviewPeriod).toBeUndefined();

		// r1's snapshot is a record of its own time and never rewritten by later entries.
		const history = await fullHistory(store);
		const r1 = history.find((entry) => entry.review.id === 'r1')!;
		expect(r1.review).toStrictEqual(first.review.review);
		expect(r1.review.effectivePlannedPeriod).toStrictEqual({ fiscalYear: 2025, period: 'FY' });
	});

	it('a backdated append changes the anchor and summary but not the current review, and bumps the symbol revision', async () => {
		const store = storeFor(freshUser());
		const generation = await generationOf(store);
		ok(
			await store.appendReview(
				appendCommand(generation, {
					reviewId: 'current',
					createdAt: instant(1),
					draft: earnings('2026-06-01', 2026, 'Q1', { reviewFrequency: 'QUARTERLY' })
				})
			)
		);
		const before = await assessed(store);
		const backdated = ok(
			await store.appendReview(
				appendCommand(generation, {
					reviewId: 'older',
					createdAt: instant(2),
					draft: earnings('2026-03-01', 2026, 'Q3') // a higher checkpoint with an older review date
				})
			)
		);
		expect(backdated.detail.summary.currentReviewId).toBe('current');
		expect(backdated.detail.summary.lastReviewedEarningsPeriod).toStrictEqual({
			fiscalYear: 2026,
			period: 'Q3'
		});
		expect(backdated.detail.summary.nextReviewPeriod).toStrictEqual({
			fiscalYear: 2026,
			period: 'FY'
		});
		expect(backdated.detail.symbolRevision).toBeGreaterThan(before.symbolRevision);
		// The current review row itself was not touched by the backdated append.
		expect(backdated.detail.currentReview.lastModifiedRevision).toBe(
			before.currentReview.lastModifiedRevision
		);
		// Its own snapshot is derived from the unchanged current review (frequency inherited).
		expect(backdated.review.review.reviewFrequency).toBeUndefined();
	});

	it('only the current review is editable; historical entries stay immutable', async () => {
		const store = storeFor(freshUser());
		const generation = await generationOf(store);
		for (const [n, date] of [
			[1, '2026-01-01'],
			[2, '2026-02-01'],
			[3, '2026-03-01']
		] as const) {
			ok(
				await store.appendReview(
					appendCommand(generation, {
						reviewId: `r${n}`,
						createdAt: instant(n),
						draft: earnings(date, 2025 + (n > 2 ? 1 : 0), n > 2 ? 'Q1' : 'Q4')
					})
				)
			);
		}
		const detail = await assessed(store);
		const historyBefore = await fullHistory(store);

		const notCurrent = await store.editCurrentReview(
			editCommand(generation, detail, { reviewId: 'r1', draft: { thesisStatus: 'AT_RISK' } })
		);
		expect(notCurrent).toMatchObject({
			status: 'rejected',
			rejection: { code: 'REVIEW_NOT_CURRENT' }
		});
		const unknown = await store.editCurrentReview(
			editCommand(generation, detail, { reviewId: 'missing', draft: { thesisStatus: 'AT_RISK' } })
		);
		expect(unknown).toMatchObject({ status: 'rejected', rejection: { code: 'REVIEW_NOT_FOUND' } });
		expect(await fullHistory(store)).toStrictEqual(historyBefore);

		const edited = ok(
			await store.editCurrentReview(
				editCommand(generation, detail, {
					draft: { thesisStatus: 'AT_RISK', comment: 'Corrected' }
				})
			)
		);
		expect(edited.review.review).toMatchObject({
			id: 'r3',
			createdAt: instant(3),
			thesisStatus: 'AT_RISK'
		});
		const historyAfter = await fullHistory(store);
		expect(historyAfter.filter((entry) => entry.review.id !== 'r3')).toStrictEqual(
			historyBefore.filter((entry) => entry.review.id !== 'r3')
		);
	});

	it('requires an explicit intent on edit (omitted frequency or override is rejected)', async () => {
		const store = storeFor(freshUser());
		const generation = await generationOf(store);
		ok(await store.appendReview(appendCommand(generation)));
		const detail = await assessed(store);
		const command = editCommand(generation, detail);
		const incomplete: Record<string, unknown> = { ...command.draft };
		delete incomplete.reviewFrequency;
		const outcome = await store.editCurrentReview({
			...command,
			draft: incomplete as unknown as EditCurrentReviewDraft
		});
		expect(outcome).toMatchObject({
			status: 'invalid',
			errors: [{ field: 'reviewFrequency', code: 'REQUIRED' }]
		});
	});

	it('an edit that demotes the current review re-derives current, anchor and correction context', async () => {
		const store = storeFor(freshUser());
		const generation = await generationOf(store);
		ok(
			await store.appendReview(
				appendCommand(generation, {
					reviewId: 'a',
					createdAt: instant(1),
					draft: earnings('2026-01-10', 2025, 'Q2', { reviewFrequency: 'QUARTERLY' })
				})
			)
		);
		ok(
			await store.appendReview(
				appendCommand(generation, {
					reviewId: 'b',
					createdAt: instant(2),
					draft: earnings('2026-02-10', 2025, 'Q3', { reviewFrequency: 'ANNUALLY' })
				})
			)
		);
		const detail = await assessed(store);
		expect(detail.summary.currentReviewId).toBe('b');
		expect(detail.correctionContext.alternativeCurrent?.id).toBe('a');
		const result = ok(
			await store.editCurrentReview(
				editCommand(generation, detail, {
					draft: { reviewedAt: '2025-12-01' } // demote b below a
				})
			)
		);
		expect(result.detail.summary.currentReviewId).toBe('a');
		expect(result.detail.summary.reviewFrequency).toBe('QUARTERLY');
		expect(result.detail.correctionContext.alternativeCurrent?.id).toBe('b');
		expect(await integrityProblems(store)).toEqual([]);
	});

	it('matches the pure lifecycle model for random append/edit sequences (seeded)', async () => {
		const periods: FiscalPeriodLabel[] = ['Q1', 'Q2', 'Q3', 'Q4', 'H1', 'H2', 'FY'];
		const frequencies = ['ANNUALLY', 'SEMI_ANNUALLY', 'QUARTERLY'] as const;
		for (const seed of [1, 7, 42, 2026]) {
			const random = seededRandom(seed);
			const pick = <T>(values: readonly T[]) => values[Math.floor(random() * values.length)];
			const store = storeFor(freshUser(`model-${seed}`));
			const generation = await generationOf(store);
			const model = new ReviewModel('AAPL');
			let tick = 0;
			const randomDraft = (): AppendReviewDraft => {
				const date = `20${pick(['24', '25', '26'])}-${pick(['01', '03', '06', '09', '12'])}-${pick(['05', '15', '25'])}`;
				const base = {
					reviewedAt: date,
					thesisStatus: pick(['INTACT', 'UNDER_OBSERVATION', 'AT_RISK'] as const),
					...(random() < 0.4 && { comment: `note ${tick}` })
				};
				const frequency = random();
				const override = random();
				const common = {
					...(frequency < 0.3
						? { reviewFrequency: null }
						: frequency < 0.7
							? { reviewFrequency: pick(frequencies) }
							: {}),
					...(override < 0.15
						? { nextReviewPeriodOverride: null }
						: override < 0.3
							? {
									nextReviewPeriodOverride: {
										fiscalYear: pick([2025, 2026, 2027]),
										period: pick(periods)
									}
								}
							: {})
				};
				return random() < 0.6
					? {
							...base,
							reviewType: 'EARNINGS',
							reportingPeriod: { fiscalYear: pick([2024, 2025, 2026]), period: pick(periods) },
							...common
						}
					: { ...base, reviewType: 'EVENT_DRIVEN', ...common };
			};

			for (let step = 0; step < 30; step += 1) {
				tick += 1;
				if (model.reviews.length > 0 && random() < 0.3) {
					const detail = await assessed(store);
					const draft = randomDraft();
					const edit = editCommand(generation, detail, {
						draft: {
							...draft,
							reviewFrequency: draft.reviewFrequency ?? null,
							nextReviewPeriodOverride: draft.nextReviewPeriodOverride ?? null
						}
					});
					const expected = model.edit(edit);
					const outcome = await store.editCurrentReview(edit);
					expect(outcome.status, `seed ${seed} step ${step} edit`).toBe(
						expected ? 'ok' : 'invalid'
					);
				} else {
					const command = appendCommand(generation, {
						reviewId: `m${seed}-${step}`,
						createdAt: instant(tick),
						draft: randomDraft()
					});
					const expected = model.append(command);
					const outcome = await store.appendReview(command);
					expect(outcome.status, `seed ${seed} step ${step} append`).toBe(
						expected ? 'ok' : 'invalid'
					);
				}
				if (model.reviews.length > 0) {
					expectDetailMatchesModel(await assessed(store), model);
				}
			}
			expectHistoryMatchesModel(await fullHistory(store), model);
			expect(await integrityProblems(store)).toEqual([]);
		}
	});
});
