import type {
	AppendReviewDraft,
	EditCurrentReviewDraft,
	ResearchReviewCore
} from '../lib/shared/research';
import type { FiscalPeriod } from '../lib/shared/fiscalPeriod';

/**
 * Canonical retry intent and its SHA-256 (ADR-015).
 *
 * The hash is computed **before** the transaction from the *validated,
 * normalized* intent, never from raw JSON text, so property order and
 * insignificant whitespace cannot change it. It deliberately excludes
 * server-generated values (review ID, creation instant) and the generation
 * (a separate part of the retry scope). It includes the symbol, the
 * operation, the edit's target review ID and every applicable precondition.
 *
 * Every optional or three-state value is encoded with an explicit tag, so
 * **omitted**, **null** and an **explicit value** can never collide:
 * `[0]` omitted, `[1]` null, `[2, value]` value.
 */
type Tagged = readonly [0] | readonly [1] | readonly [2, unknown];

const tag = (value: unknown): Tagged => {
	if (value === undefined) {
		return [0];
	}
	return value === null ? [1] : [2, value];
};

const period = (value: FiscalPeriod | null | undefined): Tagged =>
	tag(value === undefined || value === null ? value : [value.fiscalYear, value.period]);

/**
 * The slot of the retired Source link, permanently "omitted". Keeping it, and
 * appending the reassessment triggers only when present, leaves the hash of
 * every intent without either field unchanged, so a retry that spans the
 * deployment which retired the one and introduced the other is still
 * recognized. The triggers are the last element of a fixed-length prefix, so
 * their presence cannot collide with any other encoding; an edit's explicit
 * clear (`null`) is tagged `[1]`, distinct from an omission that keeps them.
 */
const RETIRED_SOURCE_LINK: Tagged = [0];

function content(fields: ResearchReviewCore | AppendReviewDraft | EditCurrentReviewDraft) {
	return [
		fields.reviewedAt,
		fields.reviewType,
		period(fields.reportingPeriod),
		fields.thesisStatus,
		tag(fields.reviewFrequency),
		period(fields.nextReviewPeriodOverride),
		tag(fields.monitoringFocus),
		tag(fields.comment),
		RETIRED_SOURCE_LINK,
		...(fields.reassessmentTriggers === undefined ? [] : [tag(fields.reassessmentTriggers)])
	];
}

const INTENT_VERSION = 1;

export function canonicalAppendIntent(input: {
	readonly symbol: string;
	readonly expectedSymbolRevision?: number;
	readonly draft: AppendReviewDraft;
}): string {
	return JSON.stringify([
		'research-intent',
		INTENT_VERSION,
		'append',
		input.symbol,
		tag(input.expectedSymbolRevision),
		content(input.draft)
	]);
}

export function canonicalEditIntent(input: {
	readonly symbol: string;
	readonly reviewId: string;
	readonly expectedSymbolRevision: number;
	readonly draft: EditCurrentReviewDraft;
}): string {
	return JSON.stringify([
		'research-intent',
		INTENT_VERSION,
		'edit',
		input.symbol,
		input.reviewId,
		input.expectedSymbolRevision,
		content(input.draft)
	]);
}

export async function sha256Hex(text: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
	let hex = '';
	for (const byte of new Uint8Array(digest)) {
		hex += byte.toString(16).padStart(2, '0');
	}
	return hex;
}
