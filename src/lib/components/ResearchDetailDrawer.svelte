<script lang="ts">
	import { onMount, tick } from 'svelte';
	import {
		formatPriceWithCurrency,
		formatSignedPercentage,
		formatWholeEuro,
		MISSING_VALUE_PLACEHOLDER
	} from '$lib/client/format';
	import type { ReviewFormValues } from '$lib/client/researchDraft';
	import {
		presentIndicator,
		researchErrorMessage,
		type ResearchIndicatorState,
		type ResearchValuationContext
	} from '$lib/client/researchPresentation';
	import type { ResearchDrawerState, ResearchFormView } from '$lib/client/researchWorkspace.svelte';
	import ResearchReviewDetails from '$lib/components/ResearchReviewDetails.svelte';
	import ResearchReviewForm from '$lib/components/ResearchReviewForm.svelte';

	interface Props {
		drawer: ResearchDrawerState;
		/** The status the Watchlist indicator showed; used until the authoritative detail arrives. */
		indicator: ResearchIndicatorState;
		/** Read-only Valuation values of the stock, when it is in the loaded Watchlist. */
		valuation?: ResearchValuationContext;
		/** Present while a review is being added or corrected. */
		form?: ResearchFormView;
		onClose: () => void;
		onReload: () => void;
		onAddReview: () => void;
		onEditReview: () => void;
		onFormChange: (patch: Partial<ReviewFormValues>) => void;
		onSave: () => void;
		onCancelForm: () => void;
		onRetrySave: () => void;
		onAbandonSave: () => void;
		onRebase: () => void;
		onDismissFeedback: () => void;
	}

	let {
		drawer,
		indicator,
		valuation,
		form,
		onClose,
		onReload,
		onAddReview,
		onEditReview,
		onFormChange,
		onSave,
		onCancelForm,
		onRetrySave,
		onAbandonSave,
		onRebase,
		onDismissFeedback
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
	let headerLabel = $derived(presentIndicator(headerState).label);
	let reloading = $derived(drawer.detailStatus === 'loading' && detail !== undefined);

	// ---- Native modal dialog mechanics (transient and local to this component) ----

	onMount(() => {
		const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		const symbol = drawer.storedSymbol;
		dialog?.showModal();
		heading?.focus();

		return () => {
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
	onclick={handleBackdropClick}
>
	<div class="panel">
		<header class="panel-header">
			<div class="titles">
				<h2 id="research-drawer-title" tabindex="-1" bind:this={heading}>
					Research · <span class="symbol">{drawer.storedSymbol}</span>
				</h2>
				{#if valuation?.name}
					<p class="company">{valuation.name}</p>
				{/if}
				<p class="state" data-testid="research-header-status">{headerLabel}</p>
			</div>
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
				<section class="valuation" aria-labelledby="research-valuation-heading">
					<h3 id="research-valuation-heading">Valuation (read-only)</h3>
					<dl>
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
							<dd>{formatSignedPercentage(valuation.distanceToTarget)}</dd>
						</div>
						{#if valuation.savingsAmount !== undefined}
							<div>
								<dt>Savings Amount</dt>
								<dd>{formatWholeEuro(valuation.savingsAmount)}</dd>
							</div>
						{/if}
					</dl>
				</section>
			{/if}

			{#if drawer.feedback}
				<div class="feedback" role="status" data-testid="research-feedback">
					<p>{drawer.feedback.message}</p>
					<button type="button" class="btn btn-compact" onclick={onDismissFeedback}>Dismiss</button>
				</div>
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

				{#if detail.assessed}
					<ResearchReviewDetails {detail} />
				{:else}
					<section class="not-assessed" aria-labelledby="research-not-assessed-heading">
						<h3 id="research-not-assessed-heading">Not assessed</h3>
						<p>No review has been recorded for {drawer.symbol} yet.</p>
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

	.panel-header {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 0.75rem;
		padding: 0.9rem 1rem 0.7rem;
		border-bottom: 1px solid var(--color-border-subtle);
	}

	.titles {
		min-width: 0;
	}

	h2 {
		margin: 0;
		font-size: 1.2rem;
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
		margin: 0.1rem 0 0;
		color: var(--color-text-muted);
		overflow-wrap: anywhere;
	}

	.state {
		margin: 0.15rem 0 0;
		font-weight: 600;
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

	.valuation h3,
	.not-assessed h3 {
		margin: 0 0 0.4rem;
		font-size: 1rem;
	}

	.valuation {
		padding: 0.6rem 0.8rem;
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius);
		background: #fafbfc;
	}

	.valuation dl {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem 1.5rem;
		margin: 0;
	}

	.valuation dl > div {
		display: grid;
	}

	.valuation dt {
		color: var(--color-text-muted);
		font-size: 0.8rem;
	}

	.valuation dd {
		margin: 0;
		font-variant-numeric: tabular-nums;
	}

	.not-assessed p {
		margin: 0;
	}

	.feedback {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		padding: 0.6rem 0.8rem;
		border: 1px solid var(--color-border);
		border-left: 3px solid var(--color-thesis-intact);
		border-radius: var(--radius);
		background: #f4faf9;
	}

	.feedback p {
		margin: 0;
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

	@media (max-width: 47.99rem) {
		.panel {
			width: 100%;
			box-shadow: none;
		}
	}
</style>
