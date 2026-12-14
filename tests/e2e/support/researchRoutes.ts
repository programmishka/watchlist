import { expect, type Page, type Route } from '@playwright/test';
import type {
	ResearchDetailResponse,
	ResearchHistoryResponse,
	ResearchMutationResponse,
	ResearchSummariesResponse
} from '../../../src/lib/shared/researchApi';
import { RESEARCH_GENERATION } from '../fixtures/research';

/**
 * Browser-boundary mocks of the five Research endpoints (TASK-051). Every
 * `/api/research*` request is fulfilled here: nothing reaches Cloudflare, the
 * storage Worker, Yahoo or Frankfurter.
 */

interface JsonResponse {
	status: number;
	body: unknown;
}

type Handled<T> = T | JsonResponse | typeof RESEARCH_NETWORK_FAILURE;

function isJsonResponse(value: unknown): value is JsonResponse {
	return (
		typeof value === 'object' &&
		value !== null &&
		'status' in value &&
		'body' in value &&
		typeof (value as JsonResponse).status === 'number'
	);
}

function toJsonResponse(value: unknown, defaultStatus: number): JsonResponse {
	return isJsonResponse(value) ? value : { status: defaultStatus, body: value };
}

/** Return this from a handler to simulate a lost response (the browser sees a network failure). */
export const RESEARCH_NETWORK_FAILURE = Symbol('research-network-failure');

async function respond(route: Route, result: unknown, defaultStatus: number): Promise<void> {
	if (result === RESEARCH_NETWORK_FAILURE) {
		await route.abort('connectionfailed');
		return;
	}
	const { status, body } = toJsonResponse(result, defaultStatus);
	await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

export const RESEARCH_UNAVAILABLE: JsonResponse = {
	status: 500,
	body: { error: { code: 'PERSISTENCE_ERROR', message: 'Research is unavailable.' } }
};

export function researchError(status: number, code: string, details?: unknown): JsonResponse {
	return {
		status,
		body: { error: { code, message: `Mocked ${code}.`, ...(details ? { details } : {}) } }
	};
}

export interface ResearchRouteHandlers {
	summaries?: (
		watchlistId: string
	) => Handled<ResearchSummariesResponse> | Promise<Handled<ResearchSummariesResponse>>;
	detail?: (
		symbol: string
	) => Handled<ResearchDetailResponse> | Promise<Handled<ResearchDetailResponse>>;
	/** `GET /api/research/{symbol}/reviews`: `cursor` is the decoded `cursor` query value, if any. */
	history?: (
		symbol: string,
		query: { cursor?: string; search: string }
	) => Handled<ResearchHistoryResponse> | Promise<Handled<ResearchHistoryResponse>>;
	append?: (
		symbol: string,
		body: Record<string, unknown>
	) => Handled<ResearchMutationResponse> | Promise<Handled<ResearchMutationResponse>>;
	edit?: (
		symbol: string,
		reviewId: string,
		body: Record<string, unknown>
	) => Handled<ResearchMutationResponse> | Promise<Handled<ResearchMutationResponse>>;
}

export interface ResearchCalls {
	readonly summaries: string[];
	readonly detail: string[];
	/** Every history request, with its decoded cursor and raw query string. */
	readonly history: { symbol: string; cursor?: string; search: string }[];
	readonly append: { symbol: string; body: Record<string, unknown> }[];
	readonly edit: { symbol: string; reviewId: string; body: Record<string, unknown> }[];
}

/** Stored symbols of every Watchlist view the test mocked, so the default summaries can cover them. */
const memberships = new WeakMap<Page, Map<string, string[]>>();

export function rememberMembership(page: Page, watchlistId: string, symbols: string[]): void {
	let byId = memberships.get(page);
	if (byId === undefined) {
		byId = new Map();
		memberships.set(page, byId);
	}
	byId.set(watchlistId, symbols);
}

function defaultSummaries(page: Page, watchlistId: string): ResearchSummariesResponse {
	const symbols = memberships.get(page)?.get(watchlistId) ?? [];
	return {
		watchlistId,
		version: { generation: RESEARCH_GENERATION, revision: 1 },
		membershipTruncated: false,
		entries: symbols.map((symbol) => ({
			status: 'NOT_ASSESSED' as const,
			symbol,
			researchSymbol: symbol.toUpperCase()
		}))
	};
}

/**
 * Installs the Research mocks. Without handlers every stock of a mocked Watchlist
 * is confirmed *Not assessed*, a detail read is a confirmed absence and a write
 * fails, which keeps Valuation specs independent of Research. A later call
 * overrides an earlier one (Playwright runs the most recently added route first).
 */
export async function mockResearch(
	page: Page,
	handlers: ResearchRouteHandlers = {}
): Promise<ResearchCalls> {
	const calls: ResearchCalls = { summaries: [], detail: [], history: [], append: [], edit: [] };

	await page.route('**/api/watchlists/*/research-summaries', async (route) => {
		const watchlistId = decodeURIComponent(new URL(route.request().url()).pathname.split('/')[3]);
		calls.summaries.push(watchlistId);
		const result = handlers.summaries
			? await handlers.summaries(watchlistId)
			: defaultSummaries(page, watchlistId);
		await respond(route, result, 200);
	});

	await page.route(/\/api\/research\/[^/]+$/, async (route) => {
		if (route.request().method() !== 'GET') {
			await route.fallback();
			return;
		}
		const symbol = decodeURIComponent(
			new URL(route.request().url()).pathname.split('/').pop() ?? ''
		);
		calls.detail.push(symbol);
		const result = handlers.detail
			? await handlers.detail(symbol)
			: {
					assessed: false,
					symbol,
					version: { generation: RESEARCH_GENERATION, revision: 1, symbolRevision: 0 }
				};
		await respond(route, result, 200);
	});

	await page.route(/\/api\/research\/[^/]+\/reviews$/, async (route) => {
		if (route.request().method() !== 'POST') {
			await route.fallback();
			return;
		}
		const symbol = decodeURIComponent(new URL(route.request().url()).pathname.split('/')[3]);
		const body = route.request().postDataJSON() as Record<string, unknown>;
		calls.append.push({ symbol, body });
		const result = handlers.append ? await handlers.append(symbol, body) : RESEARCH_UNAVAILABLE;
		await respond(route, result, 201);
	});

	// History pages (TASK-053). Registered after the POST route above so it runs first for GETs.
	await page.route(/\/api\/research\/[^/]+\/reviews(\?.*)?$/, async (route) => {
		if (route.request().method() !== 'GET') {
			await route.fallback();
			return;
		}
		const url = new URL(route.request().url());
		const symbol = decodeURIComponent(url.pathname.split('/')[3]);
		const cursor = url.searchParams.get('cursor') ?? undefined;
		calls.history.push({ symbol, cursor, search: url.search });
		const result = handlers.history
			? await handlers.history(symbol, { cursor, search: url.search })
			: RESEARCH_UNAVAILABLE;
		await respond(route, result, 200);
	});

	await page.route(/\/api\/research\/[^/]+\/reviews\/[^/]+$/, async (route) => {
		if (route.request().method() !== 'PUT') {
			await route.fallback();
			return;
		}
		const parts = new URL(route.request().url()).pathname.split('/');
		const symbol = decodeURIComponent(parts[3]);
		const reviewId = decodeURIComponent(parts[5]);
		const body = route.request().postDataJSON() as Record<string, unknown>;
		calls.edit.push({ symbol, reviewId, body });
		const result = handlers.edit
			? await handlers.edit(symbol, reviewId, body)
			: RESEARCH_UNAVAILABLE;
		await respond(route, result, 200);
	});

	return calls;
}

/**
 * For a Watchlist **with stocks**: waits until the rows (and so their Research
 * indicators) exist and every indicator has left *Loading*, i.e. the page's one
 * summaries request has completed. Specs that count `/api/*` requests take their
 * baseline after this, so that the (asynchronous) Research request is part of the
 * baseline rather than a late arrival that looks like an unwanted request.
 */
export async function waitForResearchSettled(page: Page): Promise<void> {
	await expect(page.locator('[data-research-trigger]').first()).toBeVisible();
	await expect(page.locator('[data-research-trigger][data-research-state="loading"]')).toHaveCount(
		0
	);
}
