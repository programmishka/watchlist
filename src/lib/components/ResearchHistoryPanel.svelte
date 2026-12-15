<script lang="ts">
	import { tick } from 'svelte';
	import { presentHistoryEntry } from '#lib/client/researchHistory.js';
	import { researchErrorMessage } from '#lib/client/researchPresentation.js';
	import type { ResearchHistoryView } from '#lib/client/researchWorkspace.svelte.js';
	import ResearchGlyph from '#lib/components/ResearchGlyph.svelte';

	interface Props {
		/** `undefined` only for the instant before the first request has been registered. */
		view: ResearchHistoryView | undefined;
		symbol: string;
		onLoadMore: () => void;
		/** Retry after a failed first page, and *Reload history* after a change. */
		onReload: () => void;
	}

	let { view, symbol, onLoadMore, onReload }: Props = $props();

	let entries = $derived(
		(view?.reviews ?? []).map((review) => presentHistoryEntry(review, view?.currentReviewId))
	);

	// ---- Focus after a user-started request -----------------------------------------------
	// Pressing Load more, Retry or Reload removes or replaces the control that had focus. When
	// the request has finished, focus moves to what the user asked for: the first new entry, the
	// retry control of a failed page, or the panel heading. Nothing moves focus on its own.
	let heading: HTMLHeadingElement | undefined = $state();
	let entryElements: (HTMLElement | undefined)[] = $state([]);
	let pageRetry: HTMLButtonElement | undefined = $state();
	let pending: { mode: 'more' | 'reload'; loadedBefore: number; started: boolean } | undefined;

	function isBusy(current: ResearchHistoryView | undefined): boolean {
		return current === undefined || current.status === 'loading' || current.loadingMore;
	}

	function request(mode: 'more' | 'reload', action: () => void) {
		pending = { mode, loadedBefore: view?.reviews.length ?? 0, started: false };
		action();
		// A request that was ignored (nothing started) must not claim focus later.
		void tick().then(() => {
			if (pending !== undefined && !isBusy(view)) {
				pending = undefined;
			}
		});
	}

	$effect(() => {
		const current = view;
		if (pending === undefined) {
			return;
		}
		if (isBusy(current)) {
			pending.started = true;
			return;
		}
		if (!pending.started) {
			return;
		}
		const { mode, loadedBefore } = pending;
		pending = undefined;
		void tick().then(() => {
			if (mode === 'more' && current !== undefined) {
				if (current.reviews.length > loadedBefore) {
					entryElements[loadedBefore]?.focus();
					return;
				}
				if (current.pageError !== undefined) {
					pageRetry?.focus();
					return;
				}
			}
			heading?.focus();
		});
	});
</script>

<!--
	Read-only history of one stock's reviews, newest first in the order the server
	supplied. Every entry is a record: its plan is the plan stored with that review,
	never today's schedule. Text is rendered as text (comments keep their line breaks
	through CSS only) and source addresses are never fetched.
-->
<section class="history" aria-labelledby="research-history-heading" data-testid="research-history">
	<h3 id="research-history-heading" tabindex="-1" bind:this={heading}>Review history</h3>
	<p class="intro">
		Newest first. <em>Plan after this review</em> is the plan recorded when that review was saved, not
		today’s schedule.
	</p>

	{#if view === undefined || view.status === 'loading'}
		<p class="status" role="status">Loading history…</p>
	{:else if view.status === 'unavailable'}
		<div class="problem" role="alert" data-testid="research-history-error">
			<p>
				<strong>History unavailable.</strong>
				{researchErrorMessage(view.error?.code ?? 'PERSISTENCE_ERROR')}
				This does not mean there are no reviews.
			</p>
			<button
				type="button"
				class="btn btn-primary btn-compact"
				onclick={() => request('reload', onReload)}>Retry</button
			>
		</div>
	{:else}
		{#if view.changed}
			<div class="problem changed" role="status" data-testid="research-history-changed">
				<p>
					<strong>History changed.</strong>
					Reviews of {symbol} changed after this list was loaded, so it can no longer be continued and
					may be out of date.
				</p>
				<button
					type="button"
					class="btn btn-primary btn-compact"
					onclick={() => request('reload', onReload)}>Reload history</button
				>
			</div>
		{/if}

		{#if view.reviews.length === 0}
			{#if !view.changed}
				<p class="empty" data-testid="research-history-empty">
					No reviews have been recorded for {symbol} yet.
				</p>
			{/if}
		{:else}
			<ol class="entries" aria-busy={view.loadingMore}>
				{#each entries as entry, index (entry.id)}
					<li
						class="entry"
						class:current={entry.isCurrent}
						aria-current={entry.isCurrent ? 'true' : undefined}
						tabindex="-1"
						data-testid="research-history-entry"
						data-review-id={entry.id}
						bind:this={entryElements[index]}
					>
						<article aria-labelledby="history-title-{entry.id}">
							<h4 id="history-title-{entry.id}">
								<span class="date">{entry.dateText}</span>
								{#if entry.isCurrent}
									<span class="current-badge" data-testid="research-history-current">Current</span>
								{/if}
							</h4>

							<p class="summary">
								<span class="thesis glyph-{entry.thesisGlyph}">
									<ResearchGlyph glyph={entry.thesisGlyph} size={16} />
									<span>{entry.thesisLabel}</span>
								</span>
								<span aria-hidden="true">·</span>
								<span>{entry.typeLabel}</span>
								{#if entry.reportingPeriodText}
									<span aria-hidden="true">·</span>
									<span>{entry.reportingPeriodText}</span>
								{/if}
							</p>

							{#if entry.comment}
								<p class="comment">{entry.comment}</p>
							{/if}

							<dl class="facts">
								{#if entry.monitoringFocus}
									<div>
										<dt>Monitoring focus</dt>
										<dd>{entry.monitoringFocus}</dd>
									</div>
								{/if}
								<div>
									<dt>Review frequency</dt>
									<dd>{entry.frequencyText}</dd>
								</div>
								<div class="plan">
									<dt>{entry.plan.label}</dt>
									<dd>
										<strong>{entry.plan.valueText}</strong>
										{#if entry.plan.sourceText}
											<span class="plan-source">({entry.plan.sourceText})</span>
										{/if}
										{#if entry.plan.reasonText}
											<span class="plan-note">{entry.plan.reasonText}</span>
										{/if}
										{#if entry.plan.recordedManualText}
											<span class="plan-note">{entry.plan.recordedManualText}</span>
										{/if}
									</dd>
								</div>
								{#if entry.sourceUrl}
									<div>
										<dt>Source</dt>
										<dd class="source-url">
											{#if entry.sourceHref}
												<!-- eslint-disable svelte/no-navigation-without-resolve -- an external, validated http(s) address, not an application route -->
												<a
													href={entry.sourceHref}
													target="_blank"
													rel="noopener noreferrer nofollow">{entry.sourceUrl}</a
												>
												<!-- eslint-enable svelte/no-navigation-without-resolve -->
											{:else}
												{entry.sourceUrl}
											{/if}
										</dd>
									</div>
								{/if}
							</dl>
						</article>
					</li>
				{/each}
			</ol>
		{/if}

		{#if view.loadingMore}
			<p class="status" role="status">Loading more reviews…</p>
		{:else if view.pageError}
			<div class="problem" role="alert" data-testid="research-history-page-error">
				<p>
					<strong>More reviews could not be loaded.</strong>
					{researchErrorMessage(view.pageError.code)} The reviews above are still shown, but the list
					is incomplete.
				</p>
				<button
					type="button"
					class="btn btn-primary btn-compact"
					bind:this={pageRetry}
					onclick={() => request('more', onLoadMore)}>Retry</button
				>
			</div>
		{:else if view.hasMore && !view.changed}
			<button type="button" class="btn load-more" onclick={() => request('more', onLoadMore)}>
				Load more
			</button>
		{/if}
	{/if}
</section>

<style>
	.history {
		display: grid;
		gap: 0.8rem;
	}

	h3 {
		margin: 0;
		font-size: 1rem;
	}

	h3:focus {
		outline: none;
	}

	h3:focus-visible {
		outline: 2px solid var(--color-primary);
		outline-offset: 2px;
	}

	.intro {
		margin: 0;
		color: var(--color-text-muted);
		font-size: 0.85rem;
	}

	.status,
	.empty {
		margin: 0;
		color: var(--color-text-muted);
	}

	.problem {
		display: grid;
		gap: 0.6rem;
		padding: 0.8rem 0.9rem;
		border: 1px solid var(--color-border);
		border-left: 3px solid var(--color-danger);
		border-radius: var(--radius);
		background: var(--color-danger-bg);
	}

	.problem.changed {
		border-left-color: var(--color-warning);
		background: var(--color-warning-bg);
	}

	.problem p {
		margin: 0;
		overflow-wrap: anywhere;
	}

	.problem button {
		justify-self: start;
		min-height: 2.5rem;
	}

	.entries {
		display: grid;
		gap: 0.7rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.entry {
		padding: 0.65rem 0.8rem;
		border: 1px solid var(--color-border-subtle);
		border-left: 4px solid var(--color-border-subtle);
		border-radius: var(--radius);
		min-width: 0;
	}

	.entry.current {
		border-color: var(--color-border);
		border-left-color: var(--color-primary);
		background: #f6f9fd;
	}

	.entry:focus {
		outline: none;
	}

	.entry:focus-visible {
		outline: 2px solid var(--color-primary);
		outline-offset: 2px;
	}

	article {
		display: grid;
		gap: 0.35rem;
		min-width: 0;
	}

	h4 {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.2rem 0.6rem;
		margin: 0;
		font-size: 1rem;
	}

	.date {
		font-variant-numeric: tabular-nums;
	}

	/* "Current" is words in a bordered badge: the identity never depends on colour. */
	.current-badge {
		padding: 0 0.45rem;
		border: 1px solid var(--color-primary);
		border-radius: 999px;
		color: var(--color-primary);
		font-size: 0.8rem;
		font-weight: 700;
	}

	.summary {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.1rem 0.45rem;
		margin: 0;
	}

	.thesis {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		color: var(--color-thesis-muted);
		font-weight: 600;
	}

	.thesis.glyph-intact {
		color: var(--color-thesis-intact);
	}

	.thesis.glyph-observation {
		color: var(--color-thesis-observation);
	}

	.thesis.glyph-risk {
		color: var(--color-thesis-risk);
	}

	.comment {
		margin: 0;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}

	.facts {
		display: grid;
		gap: 0.2rem;
		margin: 0;
	}

	.facts > div {
		display: flex;
		flex-wrap: wrap;
		gap: 0 0.4rem;
		min-width: 0;
	}

	dt {
		color: var(--color-text-muted);
		font-size: 0.85rem;
	}

	dt::after {
		content: ':';
	}

	dd {
		min-width: 0;
		margin: 0;
		overflow-wrap: anywhere;
	}

	.plan-source {
		font-weight: 600;
	}

	.plan-note {
		display: block;
		color: var(--color-text-muted);
		font-size: 0.85rem;
	}

	.load-more {
		justify-self: start;
		min-height: 2.75rem;
	}
</style>
