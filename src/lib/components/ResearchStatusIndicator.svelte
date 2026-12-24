<script lang="ts">
	import {
		indicatorAccessibleName,
		presentIndicator,
		type ResearchIndicatorState
	} from '#lib/client/researchPresentation.js';
	import ResearchGlyph from '#lib/components/ResearchGlyph.svelte';

	interface Props {
		/** The symbol exactly as the stock row shows it. */
		symbol: string;
		state: ResearchIndicatorState;
		/** Cards show the status as visible text next to the glyph; the compact table shows the glyph (and a tooltip) only. */
		showLabel?: boolean;
		onOpen: (symbol: string) => void;
	}

	let { symbol, state, showLabel = false, onOpen }: Props = $props();

	let presentation = $derived(presentIndicator(state));
	let accessibleName = $derived(indicatorAccessibleName(symbol, state));
</script>

<!--
	One keyboard-operable control per stock (TASK-051 §4). The accessible name
	always contains the symbol and the status; the glyph shape (not only its
	colour) distinguishes the states, and the same control opens the detail
	drawer in every state, including unavailable and unknown.
-->
<button
	type="button"
	class="research-indicator glyph-{presentation.glyph}"
	class:with-label={showLabel}
	aria-label={accessibleName}
	title={presentation.tooltip}
	data-research-trigger
	data-symbol={symbol}
	data-research-state={state.kind === 'assessed' ? state.summary.thesisStatus : state.kind}
	onclick={() => onOpen(symbol)}
>
	<ResearchGlyph glyph={presentation.glyph} />
	{#if showLabel}
		<span class="label">{presentation.label}</span>
	{/if}
</button>

<style>
	.research-indicator {
		display: inline-flex;
		flex: 0 0 auto;
		align-items: center;
		justify-content: center;
		gap: 0.35rem;
		min-width: 2rem;
		height: 2rem;
		padding: 0 0.25rem;
		border: 1px solid transparent;
		border-radius: var(--radius);
		background: transparent;
		color: var(--color-thesis-muted);
		font: inherit;
		font-size: 0.85rem;
		font-weight: 600;
		cursor: pointer;
		vertical-align: middle;
	}

	.research-indicator:hover {
		background: #f2f4f7;
		border-color: var(--color-border-subtle);
	}

	/* A clear keyboard focus ring that does not depend on the glyph colour. */
	.research-indicator:focus-visible {
		outline: 2px solid var(--color-primary);
		outline-offset: 1px;
	}

	/* Cards write the status out; it wraps rather than overflowing a narrow card. */
	.research-indicator.with-label {
		height: auto;
		min-height: 2.25rem;
		padding: 0.2rem 0.6rem;
		border-color: var(--color-border-subtle);
		text-align: left;
	}

	.label {
		min-width: 0;
		overflow-wrap: anywhere;
	}

	/* Touch screens get a larger target; the Table is not shown on phones. */
	@media (pointer: coarse) {
		.research-indicator {
			min-width: 2.75rem;
			min-height: 2.75rem;
		}
	}

	.glyph-intact {
		color: var(--color-thesis-intact);
	}

	.glyph-observation {
		color: var(--color-thesis-observation);
	}

	.glyph-risk {
		color: var(--color-thesis-risk);
	}
</style>
