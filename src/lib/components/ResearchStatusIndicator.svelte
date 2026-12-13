<script lang="ts">
	import {
		indicatorAccessibleName,
		presentIndicator,
		type ResearchIndicatorState
	} from '$lib/client/researchPresentation';

	interface Props {
		/** The symbol exactly as the stock row shows it. */
		symbol: string;
		state: ResearchIndicatorState;
		/** Cards show the status as visible text next to the glyph; the compact table does not. */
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
	title={`${presentation.label}. ${presentation.description}`}
	data-research-trigger
	data-symbol={symbol}
	data-research-state={state.kind === 'assessed' ? state.summary.thesisStatus : state.kind}
	onclick={() => onOpen(symbol)}
>
	<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
		{#if presentation.glyph === 'intact'}
			<circle cx="8" cy="8" r="6.5" fill="currentColor" />
			<path
				d="M5 8.3l2.1 2.1L11 6.2"
				fill="none"
				stroke="#fff"
				stroke-width="1.8"
				stroke-linecap="round"
				stroke-linejoin="round"
			/>
		{:else if presentation.glyph === 'observation'}
			<path
				d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z"
				fill="none"
				stroke="currentColor"
				stroke-width="1.5"
				stroke-linejoin="round"
			/>
			<circle cx="8" cy="8" r="2" fill="currentColor" />
		{:else if presentation.glyph === 'risk'}
			<path d="M8 1.8L15 14H1z" fill="currentColor" stroke="currentColor" stroke-linejoin="round" />
			<path d="M8 6v4M8 11.6v.4" stroke="#fff" stroke-width="1.6" stroke-linecap="round" />
		{:else if presentation.glyph === 'not-assessed'}
			<circle
				cx="8"
				cy="8"
				r="6.2"
				fill="none"
				stroke="currentColor"
				stroke-width="1.5"
				stroke-dasharray="2.4 2"
			/>
		{:else if presentation.glyph === 'unknown'}
			<circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.5" />
			<path
				d="M6.2 6.4a1.9 1.9 0 113 1.5c-.7.5-1.2.8-1.2 1.6M8 11.5v.3"
				fill="none"
				stroke="currentColor"
				stroke-width="1.5"
				stroke-linecap="round"
			/>
		{:else if presentation.glyph === 'unavailable'}
			<circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.5" />
			<path
				d="M5.6 5.6l4.8 4.8M10.4 5.6l-4.8 4.8"
				stroke="currentColor"
				stroke-width="1.5"
				stroke-linecap="round"
			/>
		{:else}
			<circle cx="3.5" cy="8" r="1.4" fill="currentColor" />
			<circle cx="8" cy="8" r="1.4" fill="currentColor" />
			<circle cx="12.5" cy="8" r="1.4" fill="currentColor" />
		{/if}
	</svg>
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
		min-width: 1.75rem;
		height: 1.75rem;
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

	.research-indicator.with-label {
		height: 2.25rem;
		padding: 0 0.6rem;
		border-color: var(--color-border-subtle);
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

	svg {
		display: block;
		flex: 0 0 auto;
	}
</style>
