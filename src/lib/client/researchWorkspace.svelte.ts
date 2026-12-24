import type {
	AppendResearchReviewRequest,
	EditResearchReviewRequest,
	ResearchDetailResponse,
	ResearchHistoryResponse,
	ResearchMutationResponse,
	ResearchReviewDto,
	ResearchSummariesResponse
} from '../shared/researchApi';
import { parseStockSymbol } from '../shared/stockSymbol';
import {
	defaultResearchApi,
	isAmbiguousMutationFailure,
	ResearchApiError,
	type ResearchApi
} from './researchApi';
import {
	buildFormContext,
	futureDateAdvisory,
	isUnchangedCorrection,
	mapServerFieldErrors,
	newReviewValues,
	parseReviewForm,
	reviewValuesEqual,
	reviewValuesFromReview,
	type ReviewFormContext,
	type ReviewFormErrors,
	type ReviewFormMode,
	type ReviewFormValues
} from './researchDraft';
import {
	applyDetail,
	applySummariesResponse,
	emptyMap,
	emptySet,
	mapWith,
	mapWithout,
	sameSymbols,
	setOf,
	systemNow,
	type CoverageEntry,
	type SymbolRecord
} from './researchState';
import { buildPlanPreview, type PlanPreviewView } from './researchPlanPreview';
import { mergeHistoryPage } from './researchHistory';
import {
	buildOverviewRows,
	countOverviewRows,
	DEFAULT_RESEARCH_FILTERS,
	DEFAULT_RESEARCH_SORT,
	filterOverviewRows,
	isResearchFilterActive,
	sortOverviewRows,
	toggleOverviewSort,
	toggleStatusFilter,
	type ResearchOverviewCounts,
	type ResearchOverviewFilters,
	type ResearchOverviewRow,
	type ResearchOverviewSort,
	type ResearchOverviewSortColumn,
	type ResearchOverviewStock,
	type ResearchStatusFilter,
	type ResearchStatusKey
} from './researchOverview';
import { researchErrorMessage, type ResearchIndicatorState } from './researchPresentation';

/**
 * Owns the reactive state and request lifecycles of Stock Research for one
 * rendered page (TASK-051). It is the Research counterpart of
 * `WatchlistWorkspace` (ADR-010) and knows nothing about it: the page hands it
 * the active Watchlist's authoritative membership and nothing else.
 *
 * Per-instance rule: construct one per page instance (see `+page.svelte`) and
 * never export a constructed instance from a module.
 *
 * ## Request ownership and versions
 *
 * - Summary and detail reads have **independent sequence numbers**; only the
 *   latest request of a kind may apply its response.
 * - Every request also captures the current **epoch**. The epoch advances
 *   whenever a response shows a different storage generation than the one this
 *   workspace already accepted. A generation is opaque and unordered, so such a
 *   response cannot be classified as older or newer: it is discarded, every
 *   cached summary, detail and in-flight read is invalidated, and the data is
 *   reloaded. A delayed pre-recovery response belongs to an older epoch and can
 *   never switch the accepted generation back.
 * - Within one generation a response only replaces what it is **not older**
 *   than, per symbol, by the symbol revision (a symbol's revision is
 *   monotonic; assessed never reverts to unassessed). A stale GET therefore
 *   cannot overwrite a newer confirmed save.
 * - A save is a server mutation: closing the drawer, switching symbol or
 *   Watchlist never cancels it. Its outcome is merged into the originating
 *   symbol and scoped to its own draft and operation.
 *
 * ## History (TASK-053)
 *
 * The drawer's History panel is read-only and lazy: nothing is requested until
 * it is first selected. Its state (`history`) belongs to one **drawer
 * instance**, so it is discarded when the drawer closes or another symbol is
 * opened, and never shows another symbol's reviews. It has its own request
 * sequence (`historySeq`) next to the summary and detail ones, and every request
 * also captures the epoch, so a late response of a closed drawer, an earlier
 * symbol, a superseded request or an earlier storage generation is ignored.
 * Cancellation is not relied on. Pagination is not a snapshot: whenever the
 * server reports `historyChanged`, a cursor is refused, the symbol's revision
 * differs from the one the loaded pages describe, or a save of this symbol
 * succeeds, pagination stops and the user reloads from the first page.
 *
 * Research state never participates in Valuation's `managementBusy`.
 */

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type SummaryStatus = 'idle' | 'loading' | 'loaded' | 'unavailable';
export type DetailStatus = 'loading' | 'loaded' | 'unavailable';
/** The two sections of the detail drawer. `current` is the default of every opened drawer. */
export type DrawerPanel = 'current' | 'history';

/** The authoritative membership snapshot the page supplies (never filtered or sorted rows). */
export interface ResearchMembership {
	readonly watchlistId: string;
	readonly symbols: readonly string[];
}

/**
 * What the page hands the overview: the active Watchlist's authoritative
 * membership with the company names it filters by (never filtered or sorted
 * rows, never Valuation figures).
 */
export interface ResearchOverviewSource {
	readonly watchlistId: string;
	readonly stocks: readonly ResearchOverviewStock[];
}

/** Everything the Research Overview presents, derived from the membership and the existing summaries. */
export interface ResearchOverviewView {
	/** Counts of the complete membership; independent of the filters. */
	readonly counts: ResearchOverviewCounts;
	/** Filtered, then sorted rows. */
	readonly rows: readonly ResearchOverviewRow[];
	readonly filters: ResearchOverviewFilters;
	readonly sort: ResearchOverviewSort;
	readonly filtered: boolean;
	/** The loading state of the summaries of this Watchlist. */
	readonly summaryStatus: SummaryStatus;
	readonly membershipTruncated: boolean;
}

export interface ResearchFeedback {
	readonly kind: 'success' | 'info';
	readonly message: string;
}

export interface ResearchDrawerState {
	/** Distinguishes drawer instances: results are scoped to the instance and symbol that asked. */
	readonly instanceId: number;
	/** Canonical Research identity (or the normalized text when it is not a valid symbol). */
	readonly symbol: string;
	/** The symbol as the stock row displays it. */
	readonly storedSymbol: string;
	readonly symbolValid: boolean;
	/** The selected section; a newly opened drawer always starts at `current`. */
	readonly panel: DrawerPanel;
	readonly detailStatus: DetailStatus;
	readonly detail?: ResearchDetailResponse;
	readonly detailError?: ResearchApiError;
	readonly feedback?: ResearchFeedback;
}

/** `loading`: the first page is in flight. `unavailable`: the first page failed (nothing to show). */
export type HistoryStatus = 'loading' | 'ready' | 'unavailable';

/**
 * The loaded history of the open drawer's symbol. Entries are held in the
 * server's order; the cursor is opaque. See the class comment for the lifecycle.
 */
export interface ResearchHistoryState {
	/** The drawer instance this history belongs to. */
	readonly instanceId: number;
	readonly symbol: string;
	readonly status: HistoryStatus;
	readonly reviews: readonly ResearchReviewDto[];
	/** Present only while the server reported a further page. */
	readonly nextCursor?: string;
	readonly loadingMore: boolean;
	/** The first page failed. */
	readonly error?: ResearchApiError;
	/** A later page failed; the loaded entries are kept and `nextCursor` is the cursor to retry. */
	readonly pageError?: ResearchApiError;
	/** The history may no longer match the store. Pagination is stopped until it is reloaded. */
	readonly changed: boolean;
	/** The version of the symbol the loaded pages describe (set by the first page). */
	readonly version?: { readonly generation: string; readonly symbolRevision: number };
}

/** What the History panel presents: the state plus the authoritative current-review identity. */
export interface ResearchHistoryView {
	readonly symbol: string;
	readonly status: HistoryStatus;
	readonly reviews: readonly ResearchReviewDto[];
	readonly hasMore: boolean;
	readonly loadingMore: boolean;
	readonly error?: ResearchApiError;
	readonly pageError?: ResearchApiError;
	readonly changed: boolean;
	/**
	 * The detail's `currentReviewId`, only while the detail describes exactly the
	 * version these pages describe and the history is not marked changed; otherwise
	 * `undefined` (no entry is marked rather than a possibly wrong one).
	 */
	readonly currentReviewId?: string;
}

export type SaveOperationStatus = 'saving' | 'ambiguous' | 'rejected' | 'conflict';

/**
 * One logical mutation. `request` is the immutable canonical payload with its
 * retry key and preconditions; a retry resends exactly this object.
 */
export interface SaveOperation {
	readonly id: number;
	readonly symbol: string;
	readonly mode: ReviewFormMode;
	readonly reviewId?: string;
	readonly request: Readonly<AppendResearchReviewRequest> | Readonly<EditResearchReviewRequest>;
	readonly epoch: number;
	readonly status: SaveOperationStatus;
	readonly attempts: number;
	readonly message?: string;
	readonly fieldErrors?: ReviewFormErrors;
}

export interface ResearchDraft {
	readonly mode: ReviewFormMode;
	readonly values: ReviewFormValues;
	readonly initialValues: ReviewFormValues;
	/** Edit only: the review being corrected. */
	readonly targetReviewId?: string;
	/** The version of the detail this draft is based on; a save sends it as its precondition. */
	readonly base: { readonly generation: string; readonly symbolRevision: number };
	readonly submitAttempted: boolean;
	/** Set after a conflict or an abandoned attempt: saving needs a successful reload first. */
	readonly requiresReload: boolean;
	/** The draft was a correction of a review that is no longer current and is now a new review. */
	readonly convertedToAppend: boolean;
	/** An earlier ambiguous attempt was abandoned; it may nevertheless have been saved. */
	readonly abandonedPreviousAttempt: boolean;
	readonly operation?: SaveOperation;
}

export interface ResearchNotice {
	readonly id: string;
	readonly kind: 'info' | 'success' | 'error';
	readonly message: string;
}

export interface ResearchWorkspaceOptions {
	readonly api?: ResearchApi;
	/**
	 * Asked before a dirty draft is discarded; `true` discards. Defaults to "yes". The page supplies an
	 * application-owned confirmation dialog (TASK-075, `deferredConfirmation`).
	 */
	readonly confirmDiscard?: (message: string) => boolean;
	readonly now?: () => Date;
	readonly createRetryKey?: () => string;
}

/**
 * Everything the review form presents, in one narrow read-only object, so the
 * presentational components need neither the workspace nor its internals.
 */
export interface ResearchFormView {
	readonly mode: ReviewFormMode;
	/** The symbol has no review yet: this is its first review. */
	readonly isFirstReview: boolean;
	/** Stored facts the form words its choices around (existing frequency, manual period, year suggestions). */
	readonly context: ReviewFormContext;
	readonly values: ReviewFormValues;
	readonly errors: ReviewFormErrors;
	readonly dateAdvisory?: string;
	readonly preview: PlanPreviewView;
	/** A save is in flight or unresolved: the draft is the saved intent and is read-only. */
	readonly locked: boolean;
	readonly operation?: { readonly status: SaveOperationStatus; readonly message?: string };
	/** The displayed data changed since the draft started; continuing is an explicit step. */
	readonly rebaseRequired: boolean;
	/** A reload is needed before saving (after a conflict or an abandoned attempt). */
	readonly requiresReload: boolean;
	readonly convertedToAppend: boolean;
	readonly abandonedPreviousAttempt: boolean;
	/** A correction identical to the stored review: nothing to save. */
	readonly unchanged: boolean;
	readonly canSave: boolean;
	/** The authoritative detail is being re-read. */
	readonly reloading: boolean;
}

/** Identity of a membership snapshot: changes only when the Watchlist or its stock list changes. */
export function membershipKey(membership: ResearchMembership | undefined): string | undefined {
	return membership === undefined
		? undefined
		: JSON.stringify([membership.watchlistId, ...membership.symbols]);
}

export const DISCARD_DRAFT_MESSAGE = 'Discard your unsaved review?';

type AcceptOutcome = 'accepted' | 'stale' | 'generation-changed';

const MAX_NOTICES = 4;
/** Consecutive generation changes tolerated before automatic reloading stops and the user retries. */
const MAX_CONSECUTIVE_INVALIDATIONS = 3;
/** Re-reads of a detail that came back older than a confirmed save. */
const MAX_STALE_DETAIL_REREADS = 2;

function defaultRetryKey(): string {
	if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
		return crypto.randomUUID();
	}
	const bytes = new Uint8Array(16);
	crypto.getRandomValues(bytes);
	return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function toApiError(error: unknown): ResearchApiError {
	return error instanceof ResearchApiError
		? error
		: new ResearchApiError('UNKNOWN_ERROR', 'An unexpected error occurred.', 0);
}

const CONFLICT_CODES: readonly string[] = [
	'RESEARCH_CONFLICT',
	'RESEARCH_REVIEW_NOT_EDITABLE',
	'RESEARCH_REVIEW_NOT_FOUND'
];

function isActive(operation: SaveOperation | undefined): boolean {
	return operation?.status === 'saving' || operation?.status === 'ambiguous';
}

export class ResearchWorkspace {
	private readonly api: ResearchApi;
	private readonly confirmDiscard: (message: string) => boolean;
	private readonly now: () => Date;
	private readonly createRetryKey: () => string;

	// --- Summaries (indicators) -------------------------------------------
	summaryScope: string | undefined = $state(undefined);
	summaryStatus: SummaryStatus = $state('idle');
	summaryError: ResearchApiError | undefined = $state(undefined);
	membershipTruncated = $state(false);
	private coverage = $state.raw<ReadonlyMap<string, CoverageEntry>>(emptyMap());
	private records = $state.raw<ReadonlyMap<string, SymbolRecord>>(emptyMap());

	// --- Overview filter and sort (UI state of the Research Overview) -------
	// Scoped to the Watchlist they were set for: another Watchlist sees the defaults, and the
	// next membership sync of a different Watchlist resets them (`syncMembership`).
	overviewNameFilter = $state('');
	overviewStatusFilter: ResearchStatusFilter = $state('all');
	overviewSort: ResearchOverviewSort = $state(DEFAULT_RESEARCH_SORT);
	private overviewScope: string | undefined = $state(undefined);

	// --- Drawer, drafts and notices ---------------------------------------
	drawer: ResearchDrawerState | undefined = $state.raw(undefined);
	/** The open drawer's history; `undefined` until History is first selected. */
	history: ResearchHistoryState | undefined = $state.raw(undefined);
	private drafts = $state.raw<ReadonlyMap<string, ResearchDraft>>(emptyMap());
	notices: readonly ResearchNotice[] = $state.raw([]);

	// --- Non-reactive bookkeeping ----------------------------------------
	private epoch = 0;
	private storeGeneration: string | undefined;
	private summarySeq = 0;
	private detailSeq = 0;
	private historySeq = 0;
	private drawerCounter = 0;
	private operationCounter = 0;
	private consecutiveInvalidations = 0;
	private membership: ResearchMembership | undefined;
	private inFlightSymbols: ReadonlySet<string> = emptySet();
	private lastRequested: ResearchMembership | undefined;

	// --- Derived ----------------------------------------------------------
	activeDraft = $derived(this.drawer ? this.drafts.get(this.drawer.symbol) : undefined);

	/** `view` when no draft exists for the open symbol. */
	drawerMode: 'view' | ReviewFormMode = $derived(this.activeDraft?.mode ?? 'view');

	activeDraftDirty = $derived(
		this.activeDraft !== undefined &&
			!reviewValuesEqual(this.activeDraft.values, this.activeDraft.initialValues)
	);

	/** The draft's base no longer matches the displayed authoritative detail. */
	rebaseRequired = $derived.by(() => {
		const draft = this.activeDraft;
		const detail = this.drawer?.detail;
		return (
			draft !== undefined &&
			detail !== undefined &&
			(draft.base.generation !== detail.version.generation ||
				draft.base.symbolRevision !== detail.version.symbolRevision)
		);
	});

	parsedDraft = $derived(
		this.activeDraft ? parseReviewForm(this.activeDraft.values, this.activeDraft.mode) : undefined
	);

	/** Client-side feedback appears once a save was attempted; server rejections always show. */
	fieldErrors: ReviewFormErrors = $derived.by(() => {
		const draft = this.activeDraft;
		if (draft === undefined) {
			return {};
		}
		const client =
			draft.submitAttempted && this.parsedDraft && !this.parsedDraft.ok
				? this.parsedDraft.errors
				: {};
		return { ...client, ...(draft.operation?.fieldErrors ?? {}) };
	});

	/** Advisory wording for a review date the server may reject (the browser clock is not the authority). */
	get dateAdvisory(): string | undefined {
		return this.activeDraft ? futureDateAdvisory(this.activeDraft.values, this.now()) : undefined;
	}

	/** A correction that would store exactly what is already stored: it is never sent. */
	unchangedCorrection = $derived.by(() => {
		const draft = this.activeDraft;
		const detail = this.drawer?.detail;
		return (
			draft?.mode === 'edit' &&
			this.parsedDraft?.ok === true &&
			this.parsedDraft.mode === 'edit' &&
			detail?.assessed === true &&
			isUnchangedCorrection(detail.currentReview, this.parsedDraft.draft)
		);
	});

	/** Non-authoritative preview; only for a valid draft that is based on the displayed detail. */
	preview = $derived.by(() => {
		const detail = this.drawer?.detail;
		if (!this.activeDraft || !this.parsedDraft || detail === undefined || this.rebaseRequired) {
			return { kind: 'none' } as const;
		}
		return buildPlanPreview(detail, this.parsedDraft);
	});

	/** Whether the Save control may be used right now (the workspace re-checks on submit). */
	canSave = $derived(
		this.activeDraft !== undefined &&
			this.drawer?.detail !== undefined &&
			this.drawer.detailStatus === 'loaded' &&
			!isActive(this.activeDraft.operation) &&
			!this.activeDraft.requiresReload &&
			!this.rebaseRequired &&
			!this.unchangedCorrection
	);

	/** The form's presentation state; `undefined` while the drawer shows the read-only view. */
	formView: ResearchFormView | undefined = $derived.by(() => {
		const draft = this.activeDraft;
		const drawer = this.drawer;
		if (draft === undefined || drawer === undefined) {
			return undefined;
		}
		const operation = draft.operation;
		return {
			mode: draft.mode,
			isFirstReview: drawer.detail?.assessed === false,
			context: buildFormContext(drawer.detail, draft.mode, this.now()),
			values: draft.values,
			errors: this.fieldErrors,
			dateAdvisory: this.dateAdvisory,
			preview: this.preview,
			locked: isActive(operation),
			operation: operation && { status: operation.status, message: operation.message },
			rebaseRequired: this.rebaseRequired,
			requiresReload: draft.requiresReload,
			convertedToAppend: draft.convertedToAppend,
			abandonedPreviousAttempt: draft.abandonedPreviousAttempt,
			unchanged: this.unchangedCorrection,
			canSave: this.canSave,
			reloading: drawer.detailStatus === 'loading'
		};
	});

	/** The History panel's view of the open drawer, or `undefined` while there is no history to present. */
	historyView: ResearchHistoryView | undefined = $derived.by(() => {
		const history = this.history;
		const drawer = this.drawer;
		if (history === undefined || drawer === undefined || history.instanceId !== drawer.instanceId) {
			return undefined;
		}
		const detail = drawer.detail;
		const verified =
			!history.changed &&
			detail?.assessed === true &&
			history.version !== undefined &&
			detail.version.generation === history.version.generation &&
			detail.version.symbolRevision === history.version.symbolRevision;
		return {
			symbol: history.symbol,
			status: history.status,
			reviews: history.reviews,
			hasMore: history.nextCursor !== undefined,
			loadingMore: history.loadingMore,
			error: history.error,
			pageError: history.pageError,
			changed: history.changed,
			currentReviewId: verified && detail?.assessed ? detail.summary.currentReviewId : undefined
		};
	});

	constructor(options: ResearchWorkspaceOptions = {}) {
		this.api = options.api ?? defaultResearchApi;
		this.confirmDiscard = options.confirmDiscard ?? (() => true);
		this.now = options.now ?? systemNow;
		this.createRetryKey = options.createRetryKey ?? defaultRetryKey;
	}

	// =======================================================================
	// Summaries
	// =======================================================================

	/**
	 * Tells the workspace the active Watchlist's authoritative membership. The
	 * page calls this when the Valuation rows become available or the
	 * membership changes, never for filter, sort, allocation or Target Price
	 * changes. A request is made only when the Watchlist changed or a stock
	 * is not yet covered; removing a stock needs no request.
	 */
	syncMembership = (membership: ResearchMembership | undefined): void => {
		if (membership === undefined) {
			return;
		}
		this.membership = membership;
		this.consecutiveInvalidations = 0;

		if (this.overviewScope !== membership.watchlistId) {
			// A different Watchlist became active: its overview starts from the defaults. The
			// selected view is the page's and is kept; the Valuation reset rules are untouched.
			this.resetOverviewFilters();
			this.overviewScope = membership.watchlistId;
		}

		if (membership.symbols.length === 0) {
			// Nothing to show a status for: an empty Watchlist needs no request. Any
			// in-flight request for an earlier membership is superseded.
			this.summarySeq++;
			this.summaryScope = membership.watchlistId;
			this.summaryStatus = 'loaded';
			this.summaryError = undefined;
			this.membershipTruncated = false;
			this.coverage = emptyMap();
			this.inFlightSymbols = emptySet();
			this.lastRequested = membership;
			return;
		}

		const sameScope = this.summaryScope === membership.watchlistId;
		if (
			sameScope &&
			this.summaryStatus === 'unavailable' &&
			this.lastRequested !== undefined &&
			sameSymbols(this.lastRequested.symbols, membership.symbols)
		) {
			// A failed request for exactly this membership is retried explicitly, never implicitly.
			return;
		}
		if (sameScope && (this.summaryStatus === 'loaded' || this.summaryStatus === 'loading')) {
			const covered = membership.symbols.every(
				(symbol) =>
					this.coverage.has(symbol) ||
					(this.summaryStatus === 'loading' && this.inFlightSymbols.has(symbol))
			);
			if (covered) {
				return;
			}
		}
		void this.requestSummaries(membership);
	};

	// =======================================================================
	// Overview
	// =======================================================================

	/**
	 * Derives the Research Overview of the shown Watchlist from its membership and
	 * the summaries already held: no request, no per-row lookup. Filters and sort
	 * that belong to another Watchlist are not applied (until the membership sync
	 * resets them), so a Watchlist change never flashes the previous one's filter.
	 */
	overviewFor = (source: ResearchOverviewSource): ResearchOverviewView => {
		const own = this.overviewScope === source.watchlistId;
		const filters: ResearchOverviewFilters = own
			? { nameFilter: this.overviewNameFilter, statusFilter: this.overviewStatusFilter }
			: DEFAULT_RESEARCH_FILTERS;
		const sort = own ? this.overviewSort : DEFAULT_RESEARCH_SORT;

		const all = buildOverviewRows(source.stocks, (symbol) =>
			this.indicatorFor(source.watchlistId, symbol)
		);
		const filtered = isResearchFilterActive(filters);
		const scoped = this.summaryScope === source.watchlistId;
		return {
			counts: countOverviewRows(all),
			rows: sortOverviewRows(filtered ? filterOverviewRows(all, filters) : all, sort),
			filters,
			sort,
			filtered,
			summaryStatus: scoped ? this.summaryStatus : 'loading',
			membershipTruncated: scoped && this.membershipTruncated
		};
	};

	setOverviewNameFilter = (value: string): void => {
		this.overviewNameFilter = value;
	};

	setOverviewStatusFilter = (value: ResearchStatusFilter): void => {
		this.overviewStatusFilter = value;
	};

	/** A dashboard tile: selects the status, or restores All statuses when it is already selected. */
	toggleOverviewStatus = (status: ResearchStatusKey): void => {
		this.overviewStatusFilter = toggleStatusFilter(this.overviewStatusFilter, status);
	};

	changeOverviewSort = (column: ResearchOverviewSortColumn): void => {
		this.overviewSort = toggleOverviewSort(this.overviewSort, column);
	};

	/** Restores every row: clears the company filter and the status filter (the sort is kept). */
	clearOverviewFilters = (): void => {
		this.overviewNameFilter = DEFAULT_RESEARCH_FILTERS.nameFilter;
		this.overviewStatusFilter = DEFAULT_RESEARCH_FILTERS.statusFilter;
	};

	private resetOverviewFilters(): void {
		this.clearOverviewFilters();
		this.overviewSort = DEFAULT_RESEARCH_SORT;
	}

	/** The compact Retry affordance after *Research unavailable*. */
	retrySummaries = (): void => {
		if (this.membership !== undefined && this.summaryStatus !== 'loading') {
			this.consecutiveInvalidations = 0;
			void this.requestSummaries(this.membership);
		}
	};

	private async requestSummaries(membership: ResearchMembership): Promise<void> {
		const seq = ++this.summarySeq;
		const epoch = this.epoch;
		this.lastRequested = membership;

		if (this.summaryScope !== membership.watchlistId) {
			// Never show another Watchlist's coverage as the current response.
			this.coverage = emptyMap();
			this.membershipTruncated = false;
		}
		this.summaryScope = membership.watchlistId;
		this.summaryStatus = 'loading';
		this.summaryError = undefined;
		this.inFlightSymbols = setOf(membership.symbols);

		let response: ResearchSummariesResponse;
		try {
			response = await this.api.loadResearchSummaries(membership.watchlistId);
		} catch (error) {
			if (seq === this.summarySeq && epoch === this.epoch) {
				this.summaryStatus = 'unavailable';
				this.summaryError = toApiError(error);
				this.coverage = emptyMap();
			}
			return;
		}
		if (seq !== this.summarySeq || epoch !== this.epoch) {
			return;
		}
		if (response.watchlistId !== membership.watchlistId) {
			// Contract violation: never apply another Watchlist's answer.
			this.summaryStatus = 'unavailable';
			this.summaryError = new ResearchApiError('INVALID_RESPONSE', 'Unexpected response.', 200);
			this.coverage = emptyMap();
			return;
		}
		if (!this.acceptGeneration(response.version.generation)) {
			return;
		}
		this.applySummaries(response);
		this.summaryStatus = 'loaded';
		this.membershipTruncated = response.membershipTruncated;
	}

	private applySummaries(response: ResearchSummariesResponse): void {
		const applied = applySummariesResponse(this.records, response);
		this.coverage = applied.coverage;
		this.records = applied.records;
		this.inFlightSymbols = emptySet();
	}

	/**
	 * The state of one stock's indicator for the Watchlist the page is
	 * showing. A different Watchlist than the one the summaries were loaded
	 * for is *loading*, never the other Watchlist's status.
	 */
	indicatorFor = (
		watchlistId: string | undefined,
		storedSymbol: string
	): ResearchIndicatorState => {
		if (watchlistId === undefined || this.summaryScope !== watchlistId) {
			return { kind: 'loading' };
		}
		if (this.summaryStatus === 'unavailable') {
			return { kind: 'unavailable' };
		}
		const entry = this.coverage.get(storedSymbol);
		if (entry === undefined) {
			return this.summaryStatus === 'loaded'
				? { kind: 'unknown', truncated: this.membershipTruncated }
				: { kind: 'loading' };
		}
		if (entry.researchSymbol === undefined) {
			return { kind: 'unavailable' };
		}
		const record = this.records.get(entry.researchSymbol);
		if (record === undefined) {
			return { kind: 'unknown', truncated: false };
		}
		return record.kind === 'assessed'
			? { kind: 'assessed', summary: record.summary }
			: { kind: 'not-assessed' };
	};

	// =======================================================================
	// Generation handling
	// =======================================================================

	/** Equality-only check of the opaque storage generation. `false` means: discarded, everything invalidated. */
	private acceptGeneration(generation: string): boolean {
		if (this.storeGeneration === undefined) {
			this.storeGeneration = generation;
			return true;
		}
		if (this.storeGeneration === generation) {
			return true;
		}
		this.invalidateEverything();
		return false;
	}

	/**
	 * The generation changed. Ordering is ambiguous, so nothing is guessed:
	 * the cache and every in-flight read are dropped and the data is reloaded.
	 * Drafts stay but their base no longer matches, so they cannot be saved
	 * until the user continues from the reloaded data.
	 */
	private invalidateEverything(): void {
		this.epoch++;
		this.summarySeq++;
		this.detailSeq++;
		this.historySeq++;
		this.storeGeneration = undefined;
		this.records = emptyMap();
		this.coverage = emptyMap();
		this.inFlightSymbols = emptySet();
		this.membershipTruncated = false;
		this.consecutiveInvalidations++;
		this.pushNotice({
			id: 'research-reloaded',
			kind: 'info',
			message: 'Research data changed on the server and was reloaded.'
		});

		const reload = this.consecutiveInvalidations <= MAX_CONSECUTIVE_INVALIDATIONS;
		if (this.membership !== undefined) {
			if (reload) {
				void this.requestSummaries(this.membership);
			} else {
				this.summaryStatus = 'unavailable';
				this.summaryError = new ResearchApiError('RESEARCH_CONFLICT', 'Research changed.', 409);
			}
		}
		const drawer = this.drawer;
		if (drawer !== undefined && drawer.symbolValid) {
			this.setDrawer({ detailStatus: 'loading', detail: undefined, detailError: undefined });
			if (reload) {
				void this.loadDetail(drawer.instanceId, 0);
			} else {
				this.setDrawer({
					detailStatus: 'unavailable',
					detailError: new ResearchApiError('RESEARCH_CONFLICT', 'Research changed.', 409)
				});
			}
		}
		// Loaded history and its cursors belong to the old generation: discard them, and reload the
		// first page when the History panel is showing (within the same bounded number of reloads).
		this.history = undefined;
		if (reload && drawer !== undefined && drawer.symbolValid && drawer.panel === 'history') {
			void this.loadHistoryFirstPage(drawer.instanceId);
		}
	}

	// =======================================================================
	// Drawer and detail
	// =======================================================================

	/** Opens (or switches) the detail drawer. Returns `false` if the user declined to discard a draft. */
	openDrawer = (storedSymbol: string): boolean => {
		const parsed = parseStockSymbol(storedSymbol);
		if (this.drawer?.symbol === parsed.symbol) {
			return true;
		}
		if (!this.leaveDrawer('close')) {
			return false;
		}

		this.consecutiveInvalidations = 0;
		const instanceId = ++this.drawerCounter;
		this.resetHistory();
		this.drawer = {
			instanceId,
			symbol: parsed.symbol,
			storedSymbol,
			symbolValid: parsed.valid,
			panel: 'current',
			detailStatus: parsed.valid ? 'loading' : 'unavailable',
			detailError: parsed.valid
				? undefined
				: new ResearchApiError('INVALID_SYMBOL', 'Invalid symbol.', 400)
		};
		if (parsed.valid) {
			void this.loadDetail(instanceId, 0);
		}
		return true;
	};

	/** The single close policy for Escape, backdrop and Cancel. Returns `false` if it stayed open. */
	closeDrawer = (): boolean => {
		if (this.drawer === undefined) {
			return true;
		}
		if (!this.leaveDrawer('close')) {
			return false;
		}
		this.resetHistory();
		this.drawer = undefined;
		return true;
	};

	/**
	 * Applies the discard policy to the current drawer's draft before the drawer
	 * is replaced or closed: a draft with a save in flight (or an unresolved
	 * ambiguous one) is kept for its symbol, a dirty draft needs confirmation,
	 * a clean one is dropped.
	 */
	private leaveDrawer(leaving: 'close' | 'history'): boolean {
		const drawer = this.drawer;
		if (drawer === undefined) {
			return true;
		}
		const draft = this.drafts.get(drawer.symbol);
		if (draft === undefined) {
			return true;
		}
		const operation = draft.operation;
		if (operation !== undefined && isActive(operation)) {
			this.pushNotice({
				id: `save-${operation.id}`,
				kind: 'info',
				message:
					operation.status === 'saving'
						? `Your review for ${drawer.symbol} is still being saved. It may complete after you ${leaving === 'close' ? 'close this panel' : 'leave this view'}.`
						: `The save of your review for ${drawer.symbol} could not be confirmed. Open ${drawer.symbol} to retry or check it.`
			});
			return true;
		}
		if (
			!reviewValuesEqual(draft.values, draft.initialValues) &&
			!this.confirmDiscard(DISCARD_DRAFT_MESSAGE)
		) {
			return false;
		}
		this.removeDraft(drawer.symbol);
		return true;
	}

	/** Reloads the authoritative detail of the open symbol (the explicit "reload" after a conflict). */
	reloadDetail = (): void => {
		const drawer = this.drawer;
		if (drawer !== undefined && drawer.symbolValid) {
			this.consecutiveInvalidations = 0;
			this.setDrawer({ detailStatus: 'loading', detailError: undefined });
			void this.loadDetail(drawer.instanceId, 0);
		}
	};

	private async loadDetail(instanceId: number, rereads: number): Promise<void> {
		const seq = ++this.detailSeq;
		const epoch = this.epoch;
		const symbol = this.drawer?.symbol;
		if (symbol === undefined || this.drawer?.instanceId !== instanceId) {
			return;
		}

		let detail: ResearchDetailResponse;
		try {
			detail = await this.api.loadResearchDetail(symbol);
		} catch (error) {
			if (
				seq === this.detailSeq &&
				epoch === this.epoch &&
				this.drawer?.instanceId === instanceId
			) {
				this.setDrawer({ detailStatus: 'unavailable', detailError: toApiError(error) });
			}
			return;
		}
		if (seq !== this.detailSeq || epoch !== this.epoch) {
			return;
		}

		const outcome = this.acceptDetail(symbol, detail);
		if (outcome === 'generation-changed') {
			return; // invalidation already reloads
		}
		if (outcome === 'stale') {
			if (rereads < MAX_STALE_DETAIL_REREADS) {
				void this.loadDetail(instanceId, rereads + 1);
			} else if (this.drawer?.instanceId === instanceId) {
				this.setDrawer({
					detailStatus: 'unavailable',
					detailError: new ResearchApiError('RESEARCH_CONFLICT', 'Research changed.', 409)
				});
			}
			return;
		}
		if (this.drawer?.instanceId === instanceId) {
			this.setDrawer({ detail, detailStatus: 'loaded', detailError: undefined });
			this.clearReloadRequirement(symbol, detail);
			this.reconcileHistory();
		}
	}

	/**
	 * Merges an authoritative detail (read or mutation result) into the
	 * confirmed state. A detail older than what is already confirmed for the
	 * same generation is discarded.
	 */
	private acceptDetail(symbol: string, detail: ResearchDetailResponse): AcceptOutcome {
		if (!this.acceptGeneration(detail.version.generation)) {
			return 'generation-changed';
		}
		const records = applyDetail(this.records, symbol, detail);
		if (records === undefined) {
			return 'stale';
		}
		this.records = records;
		return 'accepted';
	}

	private setDrawer(patch: Partial<ResearchDrawerState>): void {
		if (this.drawer !== undefined) {
			this.drawer = { ...this.drawer, ...patch };
		}
	}

	// =======================================================================
	// History (read-only, lazy)
	// =======================================================================

	/**
	 * Selects a section of the drawer. Selecting History for the first time loads
	 * its first page; nothing is requested before that. Leaving the form for
	 * History follows the drawer's discard policy: a dirty draft needs the
	 * confirmation (declining keeps the form: returns `false`), a draft with an
	 * unresolved save is kept for its symbol and the save carries on, a clean
	 * draft is dropped. Returning to Current review needs no policy.
	 */
	selectPanel = (panel: DrawerPanel): boolean => {
		const drawer = this.drawer;
		if (drawer === undefined) {
			return false;
		}
		if (drawer.panel === panel) {
			return true;
		}
		if (panel === 'history') {
			if (!drawer.symbolValid || !this.leaveDrawer('history')) {
				return false;
			}
			this.setDrawer({ panel });
			this.ensureHistory();
			return true;
		}
		this.setDrawer({ panel });
		return true;
	};

	/**
	 * Requests the next page with the cursor the server supplied, unchanged.
	 * Ignored while a page is in flight (so a double click cannot send the same
	 * cursor twice), when the server reported no next page and when the history is
	 * marked changed. After a failed page the same call is the retry: the cursor and
	 * the entries loaded so far were kept.
	 */
	loadMoreHistory = (): void => {
		const history = this.history;
		const drawer = this.drawer;
		if (
			history === undefined ||
			drawer === undefined ||
			history.instanceId !== drawer.instanceId ||
			history.status !== 'ready' ||
			history.changed ||
			history.loadingMore ||
			history.nextCursor === undefined
		) {
			return;
		}
		const cursor = history.nextCursor;
		const seq = ++this.historySeq;
		this.history = { ...history, loadingMore: true, pageError: undefined };
		void this.requestHistoryPage(seq, this.epoch, history.instanceId, history.symbol, cursor);
	};

	/**
	 * Reloads the history from the first page: the Retry after a failed first page
	 * and the *Reload history* after a change. Loaded pages and cursors of the
	 * earlier state are dropped. After a change the open detail is refreshed with
	 * them, because whatever changed the history (another session, an unconfirmed
	 * save) may have changed the current review too, and the current review is
	 * identified from the detail.
	 */
	reloadHistory = (): void => {
		const drawer = this.drawer;
		if (drawer === undefined || !drawer.symbolValid || this.history?.status === 'loading') {
			return;
		}
		this.consecutiveInvalidations = 0;
		if (this.history?.changed === true && drawer.detailStatus === 'loaded') {
			this.reloadDetail();
		}
		void this.loadHistoryFirstPage(drawer.instanceId);
	};

	/** Starts the first page unless the open drawer already holds a usable history (the bounded session cache). */
	private ensureHistory(): void {
		const drawer = this.drawer;
		const history = this.history;
		if (drawer === undefined || !drawer.symbolValid) {
			return;
		}
		if (
			history !== undefined &&
			history.instanceId === drawer.instanceId &&
			history.status !== 'unavailable' &&
			!history.changed
		) {
			return;
		}
		void this.loadHistoryFirstPage(drawer.instanceId);
	}

	/** Drops the loaded history and makes every request still in flight for it irrelevant. */
	private resetHistory(): void {
		this.historySeq++;
		this.history = undefined;
	}

	private isCurrentHistoryRequest(seq: number, epoch: number, instanceId: number): boolean {
		return (
			seq === this.historySeq &&
			epoch === this.epoch &&
			this.drawer?.instanceId === instanceId &&
			this.history?.instanceId === instanceId
		);
	}

	private async loadHistoryFirstPage(instanceId: number): Promise<void> {
		const drawer = this.drawer;
		if (drawer === undefined || drawer.instanceId !== instanceId || !drawer.symbolValid) {
			return;
		}
		const seq = ++this.historySeq;
		const epoch = this.epoch;
		const symbol = drawer.symbol;
		this.history = {
			instanceId,
			symbol,
			status: 'loading',
			reviews: [],
			loadingMore: false,
			changed: false
		};
		await this.requestHistoryPage(seq, epoch, instanceId, symbol, undefined);
	}

	private async requestHistoryPage(
		seq: number,
		epoch: number,
		instanceId: number,
		symbol: string,
		cursor: string | undefined
	): Promise<void> {
		let response: ResearchHistoryResponse;
		try {
			response = await this.api.loadResearchHistory(symbol, cursor);
		} catch (error) {
			if (this.isCurrentHistoryRequest(seq, epoch, instanceId)) {
				this.onHistoryFailure(toApiError(error), cursor !== undefined);
			}
			return;
		}
		if (this.isCurrentHistoryRequest(seq, epoch, instanceId)) {
			this.applyHistoryPage(response, cursor);
		}
	}

	private onHistoryFailure(error: ResearchApiError, laterPage: boolean): void {
		const history = this.history;
		if (history === undefined) {
			return;
		}
		if (error.code === 'RESEARCH_CONFLICT') {
			// A cursor of another storage generation. If the server's current generation is not the
			// one this workspace accepted, everything is invalidated and reloaded (the generation is
			// unordered, so nothing is guessed); otherwise only this history is stale.
			const current =
				error.details !== undefined && 'current' in error.details
					? error.details.current.generation
					: undefined;
			if (current === undefined || current !== this.storeGeneration) {
				this.invalidateEverything();
			} else {
				this.markHistoryChanged();
			}
			return;
		}
		if (laterPage) {
			if (error.code === 'INVALID_CURSOR') {
				// A refused cursor is never retried: the pages loaded so far can no longer be continued.
				this.markHistoryChanged();
				return;
			}
			this.history = { ...history, loadingMore: false, pageError: error };
			return;
		}
		this.history = { ...history, status: 'unavailable', loadingMore: false, error };
	}

	private applyHistoryPage(
		response: ResearchHistoryResponse,
		requestedCursor: string | undefined
	): void {
		const history = this.history;
		if (history === undefined) {
			return;
		}
		const laterPage = requestedCursor !== undefined;
		if (response.symbol !== history.symbol) {
			// Contract violation: another symbol's reviews are never shown.
			this.onHistoryFailure(
				new ResearchApiError('INVALID_RESPONSE', 'Unexpected response.', 200),
				laterPage
			);
			return;
		}
		if (!this.acceptGeneration(response.version.generation)) {
			return; // invalidated: everything, including this history, is reloaded
		}
		if (response.historyChanged) {
			this.markHistoryChanged();
			return;
		}
		if (laterPage) {
			if (
				history.version === undefined ||
				response.version.symbolRevision !== history.version.symbolRevision
			) {
				// The symbol changed between pages: this page belongs to another state and is discarded.
				this.markHistoryChanged();
				return;
			}
			if (response.nextCursor === requestedCursor) {
				// A cursor that does not advance would repeat forever.
				this.onHistoryFailure(
					new ResearchApiError('INVALID_RESPONSE', 'Unexpected response.', 200),
					true
				);
				return;
			}
			this.history = {
				...history,
				reviews: mergeHistoryPage(history.reviews, response.reviews),
				nextCursor: response.nextCursor,
				loadingMore: false,
				pageError: undefined
			};
			return;
		}
		this.history = {
			...history,
			status: 'ready',
			reviews: mergeHistoryPage([], response.reviews),
			nextCursor: response.nextCursor,
			loadingMore: false,
			error: undefined,
			pageError: undefined,
			version: {
				generation: response.version.generation,
				symbolRevision: response.version.symbolRevision
			}
		};
		this.reconcileHistory();
	}

	/**
	 * Stops pagination and keeps the loaded entries, flagged as possibly out of
	 * date. Offered next: *Reload history* (the first page again). Used when the
	 * server says the history changed or refuses the cursor.
	 */
	private markHistoryChanged(): void {
		const history = this.history;
		if (history === undefined) {
			return;
		}
		this.historySeq++;
		this.history = {
			...history,
			status: 'ready',
			loadingMore: false,
			nextCursor: undefined,
			pageError: undefined,
			changed: true
		};
	}

	/**
	 * A successful mutation of `symbol`, or a detail that no longer matches the
	 * loaded pages, makes this symbol's loaded history obsolete. Requests in
	 * flight for it are ignored. A history the user is looking at keeps its entries
	 * behind a *changed* notice; one that is not on screen is simply dropped and
	 * loads afresh when History is selected again; a first page still loading just
	 * starts over.
	 */
	private invalidateHistory(symbol: string): void {
		const history = this.history;
		if (history === undefined || history.symbol !== symbol) {
			return;
		}
		const visible =
			this.drawer?.instanceId === history.instanceId && this.drawer.panel === 'history';
		if (history.status === 'unavailable') {
			return;
		}
		if (history.status === 'loading') {
			this.historySeq++;
			if (visible) {
				void this.loadHistoryFirstPage(history.instanceId);
			} else {
				this.history = undefined;
			}
			return;
		}
		if (visible) {
			this.markHistoryChanged();
		} else {
			this.resetHistory();
		}
	}

	/**
	 * The loaded pages and the displayed detail must describe the same state of
	 * the symbol (same generation, same symbol revision). The current review is
	 * identified from the detail, so a mismatch makes the history obsolete.
	 */
	private reconcileHistory(): void {
		const history = this.history;
		const drawer = this.drawer;
		const version = history?.version;
		const detail = drawer?.detail;
		if (
			history === undefined ||
			history.status !== 'ready' ||
			history.changed ||
			version === undefined ||
			drawer === undefined ||
			drawer.instanceId !== history.instanceId ||
			drawer.detailStatus !== 'loaded' ||
			detail === undefined ||
			detail.version.generation !== version.generation
		) {
			return;
		}
		if (detail.version.symbolRevision !== version.symbolRevision) {
			this.invalidateHistory(history.symbol);
		}
	}

	// =======================================================================
	// Drafts
	// =======================================================================

	private setDraft(symbol: string, draft: ResearchDraft): void {
		this.drafts = mapWith(this.drafts, symbol, draft);
	}

	private patchDraft(symbol: string, patch: Partial<ResearchDraft>): void {
		const draft = this.drafts.get(symbol);
		if (draft !== undefined) {
			this.setDraft(symbol, { ...draft, ...patch });
		}
	}

	private removeDraft(symbol: string): void {
		if (this.drafts.has(symbol)) {
			this.drafts = mapWithout(this.drafts, symbol);
		}
	}

	/**
	 * A successful reload satisfies a pending "reload first" requirement. A
	 * conflict message is dropped only when the data turned out not to have
	 * changed; otherwise it stays until the user explicitly continues
	 * (`rebaseDraft`).
	 */
	private clearReloadRequirement(symbol: string, detail: ResearchDetailResponse): void {
		const draft = this.drafts.get(symbol);
		if (draft === undefined || !draft.requiresReload) {
			return;
		}
		const unchanged =
			draft.base.generation === detail.version.generation &&
			draft.base.symbolRevision === detail.version.symbolRevision;
		this.setDraft(symbol, {
			...draft,
			requiresReload: false,
			operation: unchanged && draft.operation?.status === 'conflict' ? undefined : draft.operation
		});
	}

	/** Whether switching to `next` (or leaving) is allowed for the current draft; a draft in flight is never replaced. */
	private prepareNewDraft(): boolean {
		const drawer = this.drawer;
		const draft = drawer ? this.drafts.get(drawer.symbol) : undefined;
		if (draft === undefined) {
			return true;
		}
		if (isActive(draft.operation)) {
			return false;
		}
		if (
			!reviewValuesEqual(draft.values, draft.initialValues) &&
			!this.confirmDiscard(DISCARD_DRAFT_MESSAGE)
		) {
			return false;
		}
		return true;
	}

	/** Starts a new review (also the first review). A dirty draft of another mode needs confirmation. */
	startAppend = (): void => {
		const drawer = this.drawer;
		const detail = drawer?.detail;
		if (
			drawer === undefined ||
			detail === undefined ||
			drawer.detailStatus !== 'loaded' ||
			drawer.panel !== 'current'
		) {
			return;
		}
		const existing = this.drafts.get(drawer.symbol);
		if (existing?.mode === 'append') {
			return;
		}
		if (!this.prepareNewDraft()) {
			return;
		}
		const values = newReviewValues(
			this.now(),
			buildFormContext(detail, 'append', this.now()).reportingYearAnchor
		);
		this.setDraft(drawer.symbol, {
			mode: 'append',
			values,
			initialValues: values,
			base: {
				generation: detail.version.generation,
				symbolRevision: detail.version.symbolRevision
			},
			submitAttempted: false,
			requiresReload: false,
			convertedToAppend: false,
			abandonedPreviousAttempt: false
		});
		this.setDrawer({ feedback: undefined });
	};

	/** Starts a correction of the current review, echoing every stored value. */
	startEdit = (): void => {
		const drawer = this.drawer;
		const detail = drawer?.detail;
		if (
			drawer === undefined ||
			detail === undefined ||
			!detail.assessed ||
			drawer.detailStatus !== 'loaded' ||
			drawer.panel !== 'current'
		) {
			return;
		}
		const existing = this.drafts.get(drawer.symbol);
		if (existing?.mode === 'edit') {
			return;
		}
		if (!this.prepareNewDraft()) {
			return;
		}
		const values = reviewValuesFromReview(detail.currentReview);
		this.setDraft(drawer.symbol, {
			mode: 'edit',
			values,
			initialValues: values,
			targetReviewId: detail.currentReview.id,
			base: {
				generation: detail.version.generation,
				symbolRevision: detail.version.symbolRevision
			},
			submitAttempted: false,
			requiresReload: false,
			convertedToAppend: false,
			abandonedPreviousAttempt: false
		});
		this.setDrawer({ feedback: undefined });
	};

	/** Leaves the form (Cancel inside the form). A draft with a save in flight is kept for its symbol. */
	cancelDraft = (): boolean => {
		const drawer = this.drawer;
		const draft = drawer ? this.drafts.get(drawer.symbol) : undefined;
		if (drawer === undefined || draft === undefined) {
			return true;
		}
		if (isActive(draft.operation)) {
			return false;
		}
		if (
			!reviewValuesEqual(draft.values, draft.initialValues) &&
			!this.confirmDiscard(DISCARD_DRAFT_MESSAGE)
		) {
			return false;
		}
		this.removeDraft(drawer.symbol);
		return true;
	};

	/** Applies an input change. Ignored while a save is unresolved: the draft is the saved intent. */
	updateDraft = (patch: Partial<ReviewFormValues>): void => {
		const drawer = this.drawer;
		const draft = drawer ? this.drafts.get(drawer.symbol) : undefined;
		if (drawer === undefined || draft === undefined || isActive(draft.operation)) {
			return;
		}
		this.setDraft(drawer.symbol, {
			...draft,
			values: { ...draft.values, ...patch },
			// A definitive rejection is answered by editing; a conflict stays until reload.
			operation: draft.operation?.status === 'rejected' ? undefined : draft.operation
		});
	};

	/**
	 * Continues the draft from the **reloaded** authoritative data. This is the
	 * deliberate step that makes a draft valid against a changed version; it is
	 * never taken automatically. A correction whose target is no longer the
	 * current review becomes a new review (and says so).
	 */
	rebaseDraft = (): void => {
		const drawer = this.drawer;
		const draft = drawer ? this.drafts.get(drawer.symbol) : undefined;
		const detail = drawer?.detail;
		if (
			drawer === undefined ||
			draft === undefined ||
			detail === undefined ||
			isActive(draft.operation)
		) {
			return;
		}
		const convert =
			draft.mode === 'edit' &&
			(!detail.assessed || detail.currentReview.id !== draft.targetReviewId);
		this.setDraft(drawer.symbol, {
			...draft,
			mode: convert ? 'append' : draft.mode,
			targetReviewId: convert ? undefined : draft.targetReviewId,
			convertedToAppend: draft.convertedToAppend || convert,
			base: {
				generation: detail.version.generation,
				symbolRevision: detail.version.symbolRevision
			},
			operation: draft.operation?.status === 'conflict' ? undefined : draft.operation,
			requiresReload: false
		});
	};

	// =======================================================================
	// Saving
	// =======================================================================

	/** Submits the open draft as a new logical mutation (fresh retry key, current preconditions). */
	saveDraft = (): Promise<void> => {
		const drawer = this.drawer;
		const draft = drawer ? this.drafts.get(drawer.symbol) : undefined;
		const detail = drawer?.detail;
		if (
			drawer === undefined ||
			draft === undefined ||
			detail === undefined ||
			drawer.detailStatus !== 'loaded' ||
			isActive(draft.operation) ||
			draft.requiresReload ||
			this.rebaseRequired
		) {
			return Promise.resolve();
		}

		const parsed = parseReviewForm(draft.values, draft.mode);
		if (!parsed.ok) {
			this.setDraft(drawer.symbol, { ...draft, submitAttempted: true });
			return Promise.resolve();
		}

		let operation: SaveOperation;
		if (parsed.mode === 'edit') {
			if (!detail.assessed || draft.targetReviewId === undefined) {
				return Promise.resolve();
			}
			if (isUnchangedCorrection(detail.currentReview, parsed.draft)) {
				this.setDraft(drawer.symbol, { ...draft, submitAttempted: true });
				return Promise.resolve();
			}
			const request: EditResearchReviewRequest = Object.freeze({
				...parsed.draft,
				retryKey: this.createRetryKey(),
				expectedGeneration: draft.base.generation,
				expectedSymbolRevision: draft.base.symbolRevision
			});
			operation = {
				id: ++this.operationCounter,
				symbol: drawer.symbol,
				mode: 'edit',
				reviewId: draft.targetReviewId,
				request,
				epoch: this.epoch,
				status: 'saving',
				attempts: 1
			};
		} else {
			const request: AppendResearchReviewRequest = Object.freeze({
				...parsed.draft,
				retryKey: this.createRetryKey(),
				expectedGeneration: draft.base.generation,
				expectedSymbolRevision: draft.base.symbolRevision
			});
			operation = {
				id: ++this.operationCounter,
				symbol: drawer.symbol,
				mode: 'append',
				request,
				epoch: this.epoch,
				status: 'saving',
				attempts: 1
			};
		}

		this.setDraft(drawer.symbol, {
			...draft,
			submitAttempted: true,
			abandonedPreviousAttempt: false,
			operation
		});
		return this.runSave(operation);
	};

	/** Retries an ambiguous save with the **same** key, payload and preconditions. */
	retrySave = (): Promise<void> => {
		const drawer = this.drawer;
		const draft = drawer ? this.drafts.get(drawer.symbol) : undefined;
		const operation = draft?.operation;
		if (drawer === undefined || operation?.status !== 'ambiguous') {
			return Promise.resolve();
		}
		if (
			this.storeGeneration !== undefined &&
			operation.request.expectedGeneration !== this.storeGeneration
		) {
			// The store was renewed since this intent was captured: it must not become valid again.
			this.patchDraft(drawer.symbol, {
				requiresReload: true,
				operation: {
					...operation,
					status: 'conflict',
					message: 'Research data changed since you started, so this attempt cannot be retried.'
				}
			});
			return Promise.resolve();
		}
		const retrying: SaveOperation = {
			...operation,
			status: 'saving',
			attempts: operation.attempts + 1
		};
		this.patchDraft(drawer.symbol, { operation: retrying });
		return this.runSave(retrying);
	};

	/** Gives up the unresolved attempt (it may still have been saved) and reloads the current data. */
	abandonSave = (): void => {
		const drawer = this.drawer;
		const draft = drawer ? this.drafts.get(drawer.symbol) : undefined;
		if (drawer === undefined || draft?.operation?.status !== 'ambiguous') {
			return;
		}
		this.patchDraft(drawer.symbol, {
			operation: undefined,
			requiresReload: true,
			abandonedPreviousAttempt: true
		});
		this.reloadDetail();
	};

	private async runSave(operation: SaveOperation): Promise<void> {
		try {
			const response =
				operation.mode === 'append'
					? await this.api.appendResearchReview(
							operation.symbol,
							operation.request as AppendResearchReviewRequest
						)
					: await this.api.editResearchReview(
							operation.symbol,
							operation.reviewId as string,
							operation.request as EditResearchReviewRequest
						);
			this.onSaveSucceeded(operation, response);
		} catch (error) {
			this.onSaveFailed(operation, toApiError(error));
		}
	}

	private currentOperation(operation: SaveOperation): SaveOperation | undefined {
		const current = this.drafts.get(operation.symbol)?.operation;
		return current?.id === operation.id ? current : undefined;
	}

	private onSaveSucceeded(operation: SaveOperation, response: ResearchMutationResponse): void {
		const { detail, review } = response;
		const symbol = operation.symbol;

		let outcome: AcceptOutcome | undefined;
		if (operation.epoch === this.epoch) {
			outcome = this.acceptDetail(symbol, detail);
		}
		const merged = outcome === 'accepted';
		// The save is committed whatever the merge decided: its draft is complete.
		if (this.currentOperation(operation) !== undefined) {
			this.removeDraft(symbol);
		}
		// An append or correction (also a backdated one, which moves the earnings anchor but not the
		// current review, and a replay, which may follow a write this page never saw) changes this
		// symbol's history. Only this symbol's loaded history is affected.
		this.invalidateHistory(symbol);

		const becameCurrent = detail.currentReview.id === review.id;
		const message = response.replayed
			? `The review for ${symbol} had already been saved. The current data is shown.`
			: becameCurrent
				? `Review for ${symbol} saved.`
				: `Review for ${symbol} saved. Its date is earlier than the current review, so the current review did not change.`;

		const drawer = this.drawer;
		if (drawer?.symbol === symbol) {
			this.dismissNotice(`save-${operation.id}`);
			this.setDrawer({
				...(merged ? { detail, detailStatus: 'loaded' as const, detailError: undefined } : {}),
				feedback: { kind: 'success', message }
			});
			if (outcome === 'stale') {
				this.reloadDetail();
			}
		} else {
			this.pushNotice({ id: `save-${operation.id}`, kind: 'success', message });
		}
	}

	private onSaveFailed(operation: SaveOperation, error: ResearchApiError): void {
		const symbol = operation.symbol;
		if (this.currentOperation(operation) === undefined) {
			return;
		}

		let failed: SaveOperation;
		let requiresReload = false;
		if (isAmbiguousMutationFailure(error)) {
			failed = {
				...operation,
				status: 'ambiguous',
				message: `${researchErrorMessage(error.code)} We could not confirm whether your review was saved.`
			};
		} else if (CONFLICT_CODES.includes(error.code)) {
			failed = { ...operation, status: 'conflict', message: researchErrorMessage(error.code) };
			requiresReload = true;
		} else if (
			error.code === 'INVALID_RESEARCH_REVIEW' &&
			error.details &&
			'fields' in error.details
		) {
			const fields = error.details.fields;
			const stale = fields.some(
				(field) => field.reason === 'INVALID_GENERATION' || field.reason === 'INVALID_REVISION'
			);
			failed = {
				...operation,
				status: stale ? 'conflict' : 'rejected',
				message: researchErrorMessage(error.code),
				fieldErrors: mapServerFieldErrors(fields)
			};
			requiresReload = stale;
		} else {
			failed = { ...operation, status: 'rejected', message: researchErrorMessage(error.code) };
		}
		this.patchDraft(
			symbol,
			requiresReload ? { operation: failed, requiresReload } : { operation: failed }
		);

		if (this.drawer?.symbol !== symbol || this.drawer.panel !== 'current') {
			// The form is not on screen (another symbol, or the History panel): say so.
			this.pushNotice({
				id: `save-${operation.id}`,
				kind: 'error',
				message:
					failed.status === 'ambiguous'
						? `We could not confirm whether your review for ${symbol} was saved. Open ${symbol} to retry or check it.`
						: `Your review for ${symbol} was not saved: ${failed.message} Open ${symbol} to review your draft.`
			});
		}
	}

	// =======================================================================
	// Notices
	// =======================================================================

	private pushNotice(notice: ResearchNotice): void {
		const others = this.notices.filter((existing) => existing.id !== notice.id);
		this.notices = [...others, notice].slice(-MAX_NOTICES);
	}

	dismissNotice = (id: string): void => {
		if (this.notices.some((notice) => notice.id === id)) {
			this.notices = this.notices.filter((notice) => notice.id !== id);
		}
	};

	dismissFeedback = (): void => {
		this.setDrawer({ feedback: undefined });
	};
}
