<script lang="ts">
	import { onMount, tick } from 'svelte';
	import {
		formatPriceWithCurrency,
		formatSignedPercentage,
		MISSING_VALUE_PLACEHOLDER
	} from '#lib/client/format.js';
	import { distanceStateFor } from '#lib/client/distancePresentation.js';
	import type { ReviewFormValues } from '#lib/client/researchDraft.js';
	import {
		presentIndicator,
		researchErrorMessage,
		type ResearchIndicatorState,
		type ResearchValuationContext
	} from '#lib/client/researchPresentation.js';
	import { historyTabLabel } from '#lib/client/researchHistory.js';
	import type {
		DrawerPanel,
		ResearchDrawerState,
		ResearchFormView,
		ResearchHistoryView
	} from '#lib/client/researchWorkspace.svelte.js';
	import ResearchDrawerTabs from '#lib/components/ResearchDrawerTabs.svelte';
	import ResearchGlyph from '#lib/components/ResearchGlyph.svelte';
	import ResearchHistoryPanel from '#lib/components/ResearchHistoryPanel.svelte';
	import ResearchReviewDetails from '#lib/components/ResearchReviewDetails.svelte';
	import ResearchReviewForm from '#lib/components/ResearchReviewForm.svelte';

	interface Props {
		drawer: ResearchDrawerState;
		/** The status the Watchlist indicator showed; used until the authoritative detail arrives. */
		indicator: ResearchIndicatorState;
		/** Read-only Valuation values of the stock, when it is in the loaded Watchlist. */
		valuation?: ResearchValuationContext;
		/** Present while a review is being added or corrected. */
		form?: ResearchFormView;
		/** The loaded history of this symbol; only meaningful once History has been selected. */
		history?: ResearchHistoryView;
		/** The close policy; `false` when the dialog stays open (a dirty draft asks first). */
		onClose: () => boolean;
		/** A discard confirmation for this dialog's draft is open above it. */
		suspended?: boolean;
		onReload: () => void;
		onAddReview: () => void;
		onEditReview: () => void;
		onFormChange: (patch: Partial<ReviewFormValues>) => void;
		onSave: () => void;
		onCancelForm: () => void;
		onRetrySave: () => void;
		onAbandonSave: () => void;
		onRebase: () => void;
		/** Returns `false` when the user declined to leave an unsaved draft. */
		onSelectPanel: (panel: DrawerPanel) => boolean;
		onLoadMoreHistory: () => void;
		onReloadHistory: () => void;
	}

	let {
		drawer,
		indicator,
		valuation,
		form,
		history,
		onClose,
		suspended = false,
		onReload,
		onAddReview,
		onEditReview,
		onFormChange,
		onSave,
		onCancelForm,
		onRetrySave,
		onAbandonSave,
		onRebase,
		onSelectPanel,
		onLoadMoreHistory,
		onReloadHistory
	}: Props = $props();

	let dialog: HTMLDialogElement | undefined = $state();
	let heading: HTMLHeadingElement | undefined = $state();

	let detail = $derived(drawer.detail);
	let headerState = $derived<ResearchIndicatorState>(
		detail === undefined
			? indicator
			: detail.assessed
				? { kind: 'assessed', summary: detail.summary }
				: { kind: 'not-assessed' }
	);
	let headerPresentation = $derived(presentIndicator(headerState));
	let distanceState = $derived(distanceStateFor(valuation?.distanceToTarget));
	let reloading = $derived(drawer.detailStatus === 'loading' && detail !== undefined);
	// The authoritative review count of the loaded detail (a confirmed absence is 0).
	let reviewCount = $derived(
		detail === undefined ? undefined : detail.assessed ? detail.summary.reviewCount : 0
	);

	// ---- Native modal dialog mechanics (transient and local to this component) ----

	onMount(() => {
		const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		const symbol = drawer.storedSymbol;
		dialog?.showModal();
		heading?.focus();

		return () => {
			destroyed = true;
			// The dialog leaves the DOM with this component. Return focus to the control that
			// opened it; if a Table/Card swap replaced that control, use the same stock's
			// indicator, and finally the page heading.
			queueMicrotask(() => {
				if (trigger?.isConnected) {
					trigger.focus();
					return;
				}
				const sameStock = Array.from(
					document.querySelectorAll<HTMLElement>('[data-research-trigger]')
				).find((element) => element.dataset.symbol === symbol);
				(sameStock ?? document.getElementById('page-heading'))?.focus();
			});
		};
	});

	// A different symbol keeps the one dialog and moves focus to its heading.
	let lastInstance: number | undefined;
	$effect(() => {
		const instance = drawer.instanceId;
		if (lastInstance !== undefined && instance !== lastInstance) {
			void tick().then(() => heading?.focus());
		}
		lastInstance = instance;
	});

	function handleCancel(event: Event) {
		// Escape: one close policy for every way of closing.
		event.preventDefault();
		onClose();
	}

	// ---- Browser-initiated closing (TASK-075) ----
	// The application closes this dialog only by unmounting it, so a `close` event while it is
	// mounted means the browser closed it anyway: Chrome stops honouring `preventDefault()` on
	// `cancel` after repeated Escape without other user input. That is never a discard. Without
	// a pending confirmation it is routed through the close policy, exactly like Escape (a clean
	// draft closes, a dirty one asks). While the discard confirmation is open (`suspended`), the
	// dialog stays closed so it cannot cover the confirmation. Once the user keeps the draft, it
	// is shown again with focus where it was; after "Discard review" it unmounts as usual.
	let destroyed = false;
	let reopenWhenFree = $state(false);
	let lastFocused: HTMLElement | null = null;

	function handleFocusIn(event: FocusEvent) {
		if (event.target instanceof HTMLElement) {
			lastFocused = event.target;
		}
	}

	function handleClose() {
		if (destroyed || dialog?.open) {
			return;
		}
		if (suspended || !onClose()) {
			reopenWhenFree = true;
		}
	}

	$effect(() => {
		if (!reopenWhenFree || suspended || destroyed || !dialog?.isConnected || dialog.open) {
			return;
		}
		reopenWhenFree = false;
		// Read before `showModal()`, whose own initial focus would report a different element.
		const focusTarget =
			lastFocused?.isConnected && dialog.contains(lastFocused) ? lastFocused : heading;
		dialog.showModal();
		focusTarget?.focus();
	});

	function handleBackdropClick(event: MouseEvent) {
		if (event.target === dialog) {
			onClose();
		}
	}
</script>

<dialog
	bind:this={dialog}
	class="research-dialog"
	aria-labelledby="research-drawer-title"
	data-research-drawer
	oncancel={handleCancel}
	onclose={handleClose}
	onfocusin={handleFocusIn}
	onclick={handleBackdropClick}
>
	<div class="panel">
		<header class="panel-header">
			<div class="titles">
				<h2 id="research-drawer-title" tabindex="-1" bind:this={heading}>
					<span class="sr-only">Research · </span><span class="symbol">{drawer.storedSymbol}</span>
				</h2>
				{#if valuation?.name}
					<p class="company">{valuation.name}</p>
				{/if}
			</div>
			<!-- The one status of the stock: glyph and words, never colour alone. -->
			<p
				class="state glyph-{headerPresentation.glyph}"
				data-testid="research-header-status"
				title={headerPresentation.tooltip}
			>
				<ResearchGlyph glyph={headerPresentation.glyph} size={18} />
				<span>{headerPresentation.label}</span>
			</p>
			<button
				type="button"
				class="btn btn-compact close"
				aria-label="Close research details"
				onclick={onClose}
			>
				<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
					<path
						d="M3 3l10 10M13 3L3 13"
						stroke="currentColor"
						stroke-width="1.8"
						stroke-linecap="round"
					/>
				</svg>
			</button>
		</header>

		<div class="panel-body">
			{#if valuation}
				<!-- Read-only orientation from the loaded Watchlist row; never editable here. -->
				<dl class="valuation" aria-label="Valuation (read-only)">
					<div>
						<dt>Price</dt>
						<dd>{formatPriceWithCurrency(valuation.price, valuation.currency)}</dd>
					</div>
					<div>
						<dt>Target Price</dt>
						<dd>
							{valuation.targetPrice === undefined
								? MISSING_VALUE_PLACEHOLDER
								: formatPriceWithCurrency(valuation.targetPrice, valuation.currency)}
						</dd>
					</div>
					<div>
						<dt>Distance</dt>
						<dd class="distance-{distanceState}">
							{formatSignedPercentage(valuation.distanceToTarget)}
						</dd>
					</div>
				</dl>
			{/if}

			<!-- A compact, polite confirmation; it clears when the next review is started. -->
			{#if drawer.feedback}
				<p class="feedback" role="status" data-testid="research-feedback">
					<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
						<path
							d="M3.5 8.4l3 3 6-6.4"
							fill="none"
							stroke="currentColor"
							stroke-width="1.8"
							stroke-linecap="round"
							stroke-linejoin="round"
						/>
					</svg>
					<span>{drawer.feedback.message}</span>
				</p>
			{/if}

			{#if drawer.detailStatus === 'unavailable' && detail === undefined}
				<div class="unavailable" role="alert">
					<p>
						<strong>Research unavailable.</strong>
						{drawer.symbolValid
							? researchErrorMessage(drawer.detailError?.code ?? 'PERSISTENCE_ERROR')
							: researchErrorMessage('INVALID_SYMBOL')}
						{#if drawer.symbolValid}
							This does not mean the stock has not been assessed.
						{/if}
					</p>
					{#if drawer.symbolValid}
						<button type="button" class="btn btn-primary btn-compact" onclick={onReload}
							>Retry</button
						>
					{/if}
				</div>
			{:else if detail === undefined}
				<p class="status" role="status">Loading research…</p>
			{:else}
				{#if reloading}
					<p class="status" role="status">Refreshing…</p>
				{/if}

				<ResearchDrawerTabs
					panel={drawer.panel}
					historyLabel={historyTabLabel(reviewCount)}
					onSelect={onSelectPanel}
				/>

				<div
					class="panel-content"
					role="tabpanel"
					id="research-drawer-panel"
					aria-labelledby="research-tab-{drawer.panel}"
				>
					{#if drawer.panel === 'history'}
						<ResearchHistoryPanel
							view={history}
							symbol={drawer.symbol}
							onLoadMore={onLoadMoreHistory}
							onReload={onReloadHistory}
						/>
					{:else}
						{#if detail.assessed}
							<ResearchReviewDetails {detail} />
						{:else}
							<section class="not-assessed" aria-labelledby="research-not-assessed-heading">
								<h3 id="research-not-assessed-heading">Not assessed</h3>
								<p>
									No review has been recorded for {drawer.symbol} yet. Add the first review to document
									the thesis and start a review schedule.
								</p>
							</section>
						{/if}

						{#if form}
							<ResearchReviewForm
								{form}
								symbol={drawer.symbol}
								onChange={onFormChange}
								{onSave}
								onCancel={onCancelForm}
								{onRetrySave}
								{onAbandonSave}
								{onRebase}
								{onReload}
							/>
						{:else}
							<div class="actions">
								<button
									type="button"
									class="btn btn-primary"
									disabled={reloading}
									onclick={onAddReview}
								>
									{detail.assessed ? 'Add review' : 'Add first review'}
								</button>
								{#if detail.assessed}
									<button type="button" class="btn" disabled={reloading} onclick={onEditReview}>
										Edit current review
									</button>
								{/if}
							</div>
						{/if}
					{/if}
				</div>
			{/if}
		</div>
	</div>
</dialog>

<style>
	.research-dialog {
		position: fixed;
		inset: 0;
		width: 100%;
		height: 100%;
		max-width: none;
		max-height: none;
		margin: 0;
		padding: 0;
		border: 0;
		background: transparent;
		color: inherit;
		overflow: hidden;
	}

	.research-dialog::backdrop {
		background: rgb(20 24 31 / 0.45);
	}

	/* A modal drawer must not let the page scroll behind it. */
	:global(body:has(dialog.research-dialog[open])) {
		overflow: hidden;
	}

	.panel {
		display: flex;
		flex-direction: column;
		width: min(38rem, 100%);
		height: 100%;
		margin-left: auto;
		background: #fff;
		box-shadow: -8px 0 24px rgb(0 0 0 / 0.18);
	}

	/* One compact row: symbol and company, the status, then Close. On a phone the status
	   moves to its own line so Close always stays in the top-right corner. */
	.panel-header {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto auto;
		align-items: center;
		gap: 0.4rem 0.75rem;
		padding: 0.6rem 0.75rem 0.6rem 1rem;
		border-bottom: 1px solid var(--color-border-subtle);
	}

	.titles {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0 0.6rem;
		min-width: 0;
	}

	h2 {
		margin: 0;
		font-size: 1.25rem;
		overflow-wrap: anywhere;
	}

	h2:focus {
		outline: none;
	}

	h2:focus-visible {
		outline: 2px solid var(--color-primary);
		outline-offset: 2px;
	}

	.company {
		margin: 0;
		min-width: 0;
		color: var(--color-text-muted);
		overflow-wrap: anywhere;
	}

	.state {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		margin: 0;
		padding: 0.2rem 0.6rem;
		border: 1px solid var(--color-border-subtle);
		border-radius: 999px;
		color: var(--color-thesis-muted);
		font-weight: 600;
	}

	.state.glyph-intact {
		color: var(--color-thesis-intact);
	}

	.state.glyph-observation {
		color: var(--color-thesis-observation);
	}

	.state.glyph-risk {
		color: var(--color-thesis-risk);
	}

	.close {
		flex: 0 0 auto;
		min-height: 2.5rem;
		min-width: 2.5rem;
	}

	.panel-body {
		display: grid;
		align-content: start;
		gap: 1rem;
		flex: 1 1 auto;
		min-height: 0;
		padding: 1rem;
		overflow-y: auto;
		overflow-x: hidden;
	}

	/* The selected section; it lays out its own children like the body does. */
	.panel-content {
		display: grid;
		gap: 1rem;
		min-width: 0;
	}

	.not-assessed h3 {
		margin: 0 0 0.4rem;
		font-size: 1rem;
	}

	.not-assessed p {
		margin: 0;
	}

	/* Price, Target Price and Distance as one quiet strip that wraps on a narrow panel. */
	.valuation {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem 1.75rem;
		margin: 0;
		padding: 0.45rem 0.8rem;
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius);
		background: #fafbfc;
	}

	.valuation > div {
		display: flex;
		align-items: baseline;
		gap: 0.4rem;
	}

	.valuation dt {
		color: var(--color-text-muted);
		font-size: 0.8rem;
	}

	.valuation dd {
		margin: 0;
		font-variant-numeric: tabular-nums;
	}

	.valuation .distance-favorable {
		color: var(--color-distance-favorable);
	}

	.valuation .distance-unfavorable {
		color: var(--color-distance-unfavorable);
	}

	.feedback {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		margin: 0;
		color: var(--color-thesis-intact);
		font-weight: 600;
	}

	.feedback svg {
		flex: 0 0 auto;
	}

	.unavailable {
		display: grid;
		gap: 0.6rem;
		padding: 0.8rem 0.9rem;
		border: 1px solid var(--color-border);
		border-left: 3px solid var(--color-danger);
		border-radius: var(--radius);
		background: var(--color-danger-bg);
	}

	.unavailable p {
		margin: 0;
	}

	.unavailable button {
		justify-self: start;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.6rem;
	}

	@media (max-width: 30rem) {
		.panel-header {
			grid-template-columns: minmax(0, 1fr) auto;
		}

		.state {
			grid-row: 2;
			grid-column: 1 / -1;
			justify-self: start;
		}
	}

	@media (max-width: 47.99rem) {
		.panel {
			width: 100%;
			box-shadow: none;
		}
	}
</style>
