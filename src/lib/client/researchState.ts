import type { ResearchSummary } from '../shared/research';
import type { ResearchDetailResponse, ResearchSummariesResponse } from '../shared/researchApi';

/**
 * Pure, immutable state transitions of the Research workspace's confirmed
 * data (TASK-051). The workspace keeps these values in `$state.raw` and
 * replaces them wholesale, so the maps here are never mutated after they are
 * returned. Keeping them out of the `.svelte.ts` file keeps the reactive class
 * about lifecycle, and makes the merge rules unit-testable on their own.
 */

export interface CoverageEntry {
	/** `undefined`: the server reported the stored symbol as unusable (`UNAVAILABLE`). */
	readonly researchSymbol?: string;
}

export type SymbolRecord =
	| { readonly kind: 'unassessed' }
	| {
			readonly kind: 'assessed';
			readonly symbolRevision: number;
			readonly summary: ResearchSummary;
	  };

export function emptyMap<K, V>(): ReadonlyMap<K, V> {
	return new Map<K, V>();
}

export function emptySet<T>(): ReadonlySet<T> {
	return new Set<T>();
}

export function setOf<T>(values: readonly T[]): ReadonlySet<T> {
	return new Set(values);
}

export function mapWith<K, V>(map: ReadonlyMap<K, V>, key: K, value: V): ReadonlyMap<K, V> {
	const copy = new Map(map);
	copy.set(key, value);
	return copy;
}

export function mapWithout<K, V>(map: ReadonlyMap<K, V>, key: K): ReadonlyMap<K, V> {
	const copy = new Map(map);
	copy.delete(key);
	return copy;
}

/** The symbol revision a record stands for: unassessed is `0`, nothing known is `-1`. */
function revisionOf(record: SymbolRecord | undefined): number {
	return record === undefined ? -1 : record.kind === 'assessed' ? record.symbolRevision : 0;
}

/**
 * Applies one authoritative summaries response: the coverage of exactly the
 * stored symbols it answered, and records merged by symbol revision (a record
 * is replaced only by an answer that is not older, and a confirmed absence
 * never replaces a confirmed assessment).
 */
export function applySummariesResponse(
	records: ReadonlyMap<string, SymbolRecord>,
	response: ResearchSummariesResponse
): {
	coverage: ReadonlyMap<string, CoverageEntry>;
	records: ReadonlyMap<string, SymbolRecord>;
} {
	const coverage = new Map<string, CoverageEntry>();
	const merged = new Map(records);
	for (const entry of response.entries) {
		if (entry.status === 'UNAVAILABLE') {
			coverage.set(entry.symbol, {});
			continue;
		}
		coverage.set(entry.symbol, { researchSymbol: entry.researchSymbol });
		const existing = merged.get(entry.researchSymbol);
		if (entry.status === 'ASSESSED') {
			if (revisionOf(existing) <= entry.symbolRevision) {
				merged.set(entry.researchSymbol, {
					kind: 'assessed',
					symbolRevision: entry.symbolRevision,
					summary: entry.summary
				});
			}
		} else if (existing === undefined) {
			merged.set(entry.researchSymbol, { kind: 'unassessed' });
		}
	}
	return { coverage, records: merged };
}

/**
 * Merges an authoritative detail (a read or a mutation result) into the
 * records, or returns `undefined` when it is older than what is already
 * confirmed for the same generation.
 */
export function applyDetail(
	records: ReadonlyMap<string, SymbolRecord>,
	symbol: string,
	detail: ResearchDetailResponse
): ReadonlyMap<string, SymbolRecord> | undefined {
	if (detail.version.symbolRevision < revisionOf(records.get(symbol))) {
		return undefined;
	}
	return mapWith(
		records,
		symbol,
		detail.assessed
			? {
					kind: 'assessed',
					symbolRevision: detail.version.symbolRevision,
					summary: detail.summary
				}
			: { kind: 'unassessed' }
	);
}

export function sameSymbols(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && a.every((symbol, index) => symbol === b[index]);
}

/** Wall-clock default for the workspace; injected in tests. */
export function systemNow(): Date {
	return new Date();
}
