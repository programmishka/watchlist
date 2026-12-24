import { runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { DEFAULT_RESEARCH_STORE_LIMITS } from '../../src/research-store/limits';
import { commitAppend, commitEdit } from '../../src/research-store/mutations';
import { prepareAppend, prepareEdit } from '../../src/research-store/prepare';
import { readDetailSnapshot, readHistory, readSummaries } from '../../src/research-store/reads';
import { createSqlMeter, type StoreStorage } from '../../src/research-store/sqlRunner';
import type {
	AppendReviewCommand,
	EditCurrentReviewCommand
} from '../../src/lib/server/research/researchStoreContract';
import type { AppendReviewDraft, EditCurrentReviewDraft } from '../../src/lib/shared/research';
import { freshUser, generationOf, storeFor } from './support';

/**
 * Measures the REAL repository operations (review row and indexes, summary row,
 * counters, retry metadata, correction context) on real SQLite. The figures are
 * the SQL cursor counters `rowsRead` / `rowsWritten` plus `databaseSize`; they
 * are NOT verified billing figures (TASK-048b residual limitation 1). Data is
 * synthetic. The report is printed once (see MEASUREMENT_REPORT in stderr) and
 * summarized in the task record; the assertions below are regression guards.
 */

const REPRESENTATIVE: Pick<AppendReviewDraft, 'comment' | 'monitoringFocus' | 'sourceUrl'> = {
	comment: 'Quarterly review: margins stable, guidance unchanged. '.repeat(3).trim(),
	monitoringFocus: 'Gross margin and capex trend',
	sourceUrl: 'https://example.com/investor-relations/q4-report'
};
const MAXIMAL: Pick<AppendReviewDraft, 'comment' | 'monitoringFocus' | 'sourceUrl'> = {
	comment: 'c'.repeat(1000),
	monitoringFocus: 'f'.repeat(250),
	sourceUrl: `https://example.com/${'u'.repeat(2048 - 'https://example.com/'.length)}`
};

type Text = typeof REPRESENTATIVE;

const symbolName = (index: number) => `S${String(index).padStart(4, '0')}`;
const iso = (n: number) => new Date(Date.UTC(2020, 0, 1) + n * 1000).toISOString();
const dateFor = (n: number) => {
	const d = new Date(Date.UTC(2000, 0, 1) + n * 86_400_000);
	return d.toISOString().slice(0, 10);
};

function appendFor(
	generation: string,
	symbol: string,
	n: number,
	text: Text,
	extra: Partial<AppendReviewCommand> = {}
): AppendReviewCommand {
	return {
		symbol,
		expectedGeneration: generation,
		retryKey: `k-${symbol}-${n}`,
		reviewId: `r-${symbol}-${n}`,
		createdAt: iso(n),
		draft: {
			reviewedAt: dateFor(n),
			reviewType: n % 2 === 0 ? 'EARNINGS' : 'EVENT_DRIVEN',
			...(n % 2 === 0 && {
				reportingPeriod: { fiscalYear: 2000 + (Math.floor(n / 4) % 100), period: 'Q4' as const }
			}),
			thesisStatus: 'INTACT',
			reviewFrequency: 'QUARTERLY',
			...text,
			...extra.draft
		},
		...extra
	};
}

async function seedSymbol(
	storage: StoreStorage,
	generation: string,
	symbol: string,
	count: number,
	text: Text
) {
	for (let n = 0; n < count; n += 1) {
		const prepared = await prepareAppend(appendFor(generation, symbol, n, text));
		if (!prepared.ok) throw new Error(JSON.stringify(prepared.errors));
		const outcome = commitAppend(storage, DEFAULT_RESEARCH_STORE_LIMITS, prepared.value);
		if (outcome.status !== 'ok') throw new Error(JSON.stringify(outcome));
	}
}

interface Measured {
	statements: number;
	rowsRead: number;
	rowsWritten: number;
	sizeBefore: number;
	sizeAfter: number;
}

function measure<T>(storage: StoreStorage, run: (meter: ReturnType<typeof createSqlMeter>) => T) {
	const meter = createSqlMeter();
	const sizeBefore = storage.sql.databaseSize;
	const result = run(meter);
	const measured: Measured = { ...meter, sizeBefore, sizeAfter: storage.sql.databaseSize };
	return { result, measured };
}

async function scenario(
	label: string,
	build: (storage: StoreStorage, generation: string) => Promise<void>,
	operations: (
		storage: StoreStorage,
		generation: string,
		report: Record<string, Measured>
	) => Promise<void>
) {
	const store = storeFor(freshUser(`measure-${label}`));
	const generation = await generationOf(store);
	return runInDurableObject(store, async (_instance, state) => {
		const storage = state.storage as unknown as StoreStorage;
		await build(storage, generation);
		const report: Record<string, Measured> = {};
		await operations(storage, generation, report);
		const sql = storage.sql;
		const totals = sql
			.exec('SELECT COUNT(*) AS reviews, COALESCE(SUM(logical_size), 0) AS logical FROM review')
			.one();
		return {
			label,
			databaseBytes: sql.databaseSize,
			reviews: Number(totals.reviews),
			logicalBytes: Number(totals.logical),
			report
		};
	});
}

async function editFor(
	storage: StoreStorage,
	generation: string,
	symbol: string,
	retryKey: string,
	draft: Partial<EditCurrentReviewDraft>
): Promise<EditCurrentReviewCommand> {
	const detail = readDetailSnapshot(storage, symbol);
	if (!detail.assessed) throw new Error('unassessed');
	const current = detail.currentReview.review;
	return {
		symbol,
		reviewId: current.id,
		expectedGeneration: generation,
		expectedSymbolRevision: detail.symbolRevision,
		retryKey,
		draft: {
			reviewedAt: current.reviewedAt,
			reviewType: current.reviewType,
			...(current.reportingPeriod && { reportingPeriod: current.reportingPeriod }),
			thesisStatus: current.thesisStatus,
			reviewFrequency: current.reviewFrequency ?? null,
			nextReviewPeriodOverride: null,
			...(current.comment && { comment: current.comment }),
			...(current.monitoringFocus && { monitoringFocus: current.monitoringFocus }),
			...(current.sourceUrl && { sourceUrl: current.sourceUrl }),
			...draft
		}
	};
}

async function standardOperations(
	storage: StoreStorage,
	generation: string,
	report: Record<string, Measured>,
	symbol: string,
	text: Text
) {
	const history = readHistory(storage, { symbol, limit: 20 });
	if (history.status !== 'ok') throw new Error('history');
	const count = history.value.reviews.length;
	void count;

	// append (a new, backdated-free review at the end of the symbol's history)
	const nextIndex = 10_000;
	const appendCommand = appendFor(generation, symbol, nextIndex, text);
	const prepared = await prepareAppend(appendCommand);
	if (!prepared.ok) throw new Error('prepare');
	const appended = measure(storage, (meter) =>
		commitAppend(storage, DEFAULT_RESEARCH_STORE_LIMITS, prepared.value, meter)
	);
	if (appended.result.status !== 'ok') throw new Error(JSON.stringify(appended.result));
	report.append = appended.measured;

	// replay of that append (lost response)
	const replay = measure(storage, (meter) =>
		commitAppend(storage, DEFAULT_RESEARCH_STORE_LIMITS, prepared.value, meter)
	);
	if (replay.result.status !== 'ok' || !replay.result.value.replayed) throw new Error('replay');
	report.replayAppend = replay.measured;

	// edit of the current review
	const editCommandValue = await editFor(storage, generation, symbol, 'edit-1', {
		comment: 'corrected'
	});
	const editPrepared = await prepareEdit(editCommandValue);
	if (!editPrepared.ok) throw new Error('prepare edit');
	const edited = measure(storage, (meter) =>
		commitEdit(storage, DEFAULT_RESEARCH_STORE_LIMITS, editPrepared.value, meter)
	);
	if (edited.result.status !== 'ok') throw new Error(JSON.stringify(edited.result));
	report.edit = edited.measured;

	const replayEdit = measure(storage, (meter) =>
		commitEdit(storage, DEFAULT_RESEARCH_STORE_LIMITS, editPrepared.value, meter)
	);
	if (replayEdit.result.status !== 'ok' || !replayEdit.result.value.replayed)
		throw new Error('replay edit');
	report.replayEdit = replayEdit.measured;

	report.detail = measure(storage, (meter) => readDetailSnapshot(storage, symbol, meter)).measured;
	report.historyPage20 = measure(storage, (meter) =>
		readHistory(storage, { symbol, limit: 20 }, meter)
	).measured;
	const page1 = readHistory(storage, { symbol, limit: 25 });
	if (page1.status === 'ok' && page1.value.nextCursor) {
		report.historyPage25Next = measure(storage, (meter) =>
			readHistory(storage, { symbol, limit: 25, cursor: page1.value.nextCursor }, meter)
		).measured;
	}
}

const results: unknown[] = [];

describe('SQL cost of the real operations (synthetic data; SQL counters, not billing)', () => {
	it('1 symbol, 10 reviews (representative text)', async () => {
		const out = await scenario(
			'small',
			(storage, generation) => seedSymbol(storage, generation, 'AAPL', 10, REPRESENTATIVE),
			(storage, generation, report) =>
				standardOperations(storage, generation, report, 'AAPL', REPRESENTATIVE)
		);
		results.push(out);
		expect(out.report.replayAppend.rowsWritten).toBe(0);
		expect(out.report.replayEdit.rowsWritten).toBe(0);
		expect(out.report.append.rowsWritten).toBeLessThanOrEqual(12);
	});

	it('1 symbol, 199 reviews of maximal text (one below the 200-review cap)', async () => {
		const out = await scenario(
			'near-cap-history',
			(storage, generation) => seedSymbol(storage, generation, 'AAPL', 199, MAXIMAL),
			async (storage, generation, report) => {
				await standardOperations(storage, generation, report, 'AAPL', MAXIMAL);
				// At the cap now (200): a refused append reads the summary row only.
				const refused = await prepareAppend(appendFor(generation, 'AAPL', 20_000, MAXIMAL));
				if (!refused.ok) throw new Error('prepare');
				const measured = measure(storage, (meter) =>
					commitAppend(storage, DEFAULT_RESEARCH_STORE_LIMITS, refused.value, meter)
				);
				expect(measured.result).toMatchObject({
					status: 'rejected',
					rejection: { code: 'REVIEW_LIMIT_REACHED' }
				});
				report.refusedAtCap = measured.measured;
			}
		);
		results.push(out);
		expect(out.report.refusedAtCap.rowsWritten).toBe(0);
		expect(out.report.detail.rowsRead).toBeLessThanOrEqual(8);
	});

	it('100 symbols x 20 reviews (representative text), batch summaries of 100', async () => {
		const out = await scenario(
			'hundred-symbols',
			async (storage, generation) => {
				for (let s = 0; s < 100; s += 1) {
					await seedSymbol(storage, generation, symbolName(s), 20, REPRESENTATIVE);
				}
			},
			async (storage, generation, report) => {
				await standardOperations(storage, generation, report, symbolName(0), REPRESENTATIVE);
				const symbols = Array.from({ length: 100 }, (_, s) => symbolName(s));
				report.summaries100 = measure(storage, (meter) =>
					readSummaries(storage, symbols, meter)
				).measured;
			}
		);
		results.push(out);
		// Overview reads must not load histories: rows read stay on the order of the summary rows.
		expect(out.report.summaries100.rowsRead).toBeLessThanOrEqual(100 + 2);
	});

	it('999 symbols (one below the 1,000-symbol cap): the 1,000th symbol and a 1,000-symbol overview', async () => {
		const out = await scenario(
			'near-cap-symbols',
			async (storage, generation) => {
				for (let s = 0; s < 999; s += 1) {
					await seedSymbol(storage, generation, symbolName(s), 1, REPRESENTATIVE);
				}
			},
			async (storage, generation, report) => {
				const prepared = await prepareAppend(
					appendFor(generation, symbolName(999), 0, REPRESENTATIVE)
				);
				if (!prepared.ok) throw new Error('prepare');
				const appended = measure(storage, (meter) =>
					commitAppend(storage, DEFAULT_RESEARCH_STORE_LIMITS, prepared.value, meter)
				);
				if (appended.result.status !== 'ok') throw new Error('append');
				report.appendNewSymbolAtCapacity = appended.measured;
				const symbols = Array.from({ length: 1000 }, (_, s) => symbolName(s));
				report.summaries1000 = measure(storage, (meter) =>
					readSummaries(storage, symbols, meter)
				).measured;
				report.summaries1 = measure(storage, (meter) =>
					readSummaries(storage, [symbolName(5)], meter)
				).measured;
				report.detailUnassessed = measure(storage, (meter) =>
					readDetailSnapshot(storage, 'ZZZZ', meter)
				).measured;
			}
		);
		results.push(out);
		expect(out.report.summaries1000.rowsRead).toBeLessThanOrEqual(1000 + 2);
		expect(out.report.appendNewSymbolAtCapacity.rowsRead).toBeLessThanOrEqual(20);
	});

	it('publishes the measurement report as a test annotation', async ({ annotate }) => {
		// Console output of test code is not forwarded by the pool; an annotation is.
		await annotate('MEASUREMENT_REPORT ' + JSON.stringify(results), 'measurement');
		expect(results).toHaveLength(4);
	});
});
