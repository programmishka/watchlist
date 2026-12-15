<script lang="ts">
	import ResearchGlyph from '#lib/components/ResearchGlyph.svelte';
	import {
		CONFIRMED_STATUS_KEYS,
		RESEARCH_STATUS_LABELS,
		TECHNICAL_STATUS_KEYS,
		type ResearchOverviewCounts,
		type ResearchStatusFilter,
		type ResearchStatusKey
	} from '#lib/client/researchOverview.js';
	import type { ResearchIndicatorGlyph } from '#lib/client/researchPresentation.js';
	import type { SummaryStatus } from '#lib/client/researchWorkspace.svelte.js';

	interface Props {
		counts: ResearchOverviewCounts;
		selected: ResearchStatusFilter;
		summaryStatus: SummaryStatus;
		membershipTruncated: boolean;
		onToggle: (status: ResearchStatusKey) => void;
		onRetry: () => void;
	}

	let { counts, selected, summaryStatus, membershipTruncated, onToggle, onRetry }: Props = $props();

	const GLYPHS: Readonly<Record<(typeof CONFIRMED_STATUS_KEYS)[number], ResearchIndicatorGlyph>> = {
		intact: 'intact',
		'under-observation': 'observation',
		'at-risk': 'risk',
		'not-assessed': 'not-assessed'
	};

	/** The same wording the status filter uses for the confirmed tiles. */
	const TILE_LABELS: Readonly<Record<(typeof CONFIRMED_STATUS_KEYS)[number], string>> = {
		intact: RESEARCH_STATUS_LABELS.intact,
		'under-observation': RESEARCH_STATUS_LABELS['under-observation'],
		'at-risk': RESEARCH_STATUS_LABELS['at-risk'],
		'not-assessed': RESEARCH_STATUS_LABELS['not-assessed']
	};

	// When no stock has a confirmed status yet the tiles must not read as "0 stocks": the
	// number is unknown, not zero.
	let nothingConfirmed = $derived(counts.technical > 0 && counts.confirmed === 0);

	function countText(key: (typeof CONFIRMED_STATUS_KEYS)[number]): string {
		return nothingConfirmed ? '—' : String(counts.byStatus[key]);
	}

	function tileName(key: (typeof CONFIRMED_STATUS_KEYS)[number]): string {
		const label = TILE_LABELS[key];
		if (nothingConfirmed) {
			return `${label}: count not available`;
		}
		const count = counts.byStatus[key];
		return `${label}: ${count} ${count === 1 ? 'stock' : 'stocks'}`;
	}

	let technicalParts = $derived(
		TECHNICAL_STATUS_KEYS.filter((key) => counts.byStatus[key] > 0).map((key) => ({
			key,
			text:
				key === 'loading'
					? `${counts.byStatus[key]} loading`
					: key === 'unavailable'
						? `${counts.byStatus[key]} unavailable`
						: `${counts.byStatus[key]} not loaded`
		}))
	);
</script>

<!--
	Compact Research dashboard (TASK-052). The four tiles count the complete active
	membership and share one filter state with the status dropdown. Technical states
	(loading, unavailable, not loaded) are never part of "Not assessed": they get
	their own coverage line, so an unknown count is never shown as a confirmed zero.
-->
<section class="dashboard" aria-label="Research status overview">
	<ul class="tiles">
		{#each CONFIRMED_STATUS_KEYS as key (key)}
			{@const pressed = selected === key}
			<li>
				<button
					type="button"
					class="tile glyph-{GLYPHS[key]}"
					class:pressed
					aria-pressed={pressed}
					aria-label={tileName(key)}
					data-status={key}
					onclick={() => onToggle(key)}
				>
					<span class="tile-glyph"><ResearchGlyph glyph={GLYPHS[key]} size={20} /></span>
					<span class="tile-count" aria-hidden="true">{countText(key)}</span>
					<span class="tile-label" aria-hidden="true">{TILE_LABELS[key]}</span>
					{#if pressed}
						<span class="tile-selected" aria-hidden="true">✓</span>
					{/if}
				</button>
			</li>
		{/each}
	</ul>

	{#if technicalParts.length > 0}
		<p class="coverage" role="status" data-coverage="incomplete">
			<span class="coverage-text">
				<strong>Incomplete coverage:</strong>
				{technicalParts.map((part) => part.text).join(', ')}.
				{#if membershipTruncated && counts.byStatus['not-loaded'] > 0}
					Research status is only loaded for the first 1,000 stocks of this watchlist.
				{/if}
				The counts above include only stocks with a confirmed status.
			</span>
			{#if summaryStatus === 'unavailable'}
				<button type="button" class="btn btn-compact" onclick={onRetry}>Retry</button>
			{/if}
		</p>
	{/if}
</section>

<style>
	.dashboard {
		margin-block: 0.5rem 0.75rem;
	}

	/* Four across where there is room, two across or stacked below; never a horizontal scroll. */
	.tiles {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 0.5rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	@media (max-width: 40rem) {
		.tiles {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}

	@media (max-width: 18rem) {
		.tiles {
			grid-template-columns: minmax(0, 1fr);
		}
	}

	.tile {
		position: relative;
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		grid-template-areas:
			'glyph count'
			'label label';
		align-items: center;
		column-gap: 0.5rem;
		width: 100%;
		min-height: 3.5rem;
		padding: 0.4rem 0.6rem;
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
		background: #fff;
		color: var(--color-text);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.tile:hover {
		background: #f6f8fa;
	}

	.tile:focus-visible {
		outline: 3px solid var(--color-primary);
		outline-offset: 2px;
	}

	/* Selected: a thicker border, a tinted fill and a check mark, so it is not colour alone. */
	.tile.pressed {
		border-width: 2px;
		padding: calc(0.4rem - 1px) calc(0.6rem - 1px);
		border-color: var(--color-primary);
		background: #eef4fc;
		font-weight: 600;
	}

	.tile-glyph {
		grid-area: glyph;
		display: inline-flex;
	}

	.tile-count {
		grid-area: count;
		min-width: 0;
		font-size: 1.35rem;
		font-weight: 700;
		line-height: 1.2;
		font-variant-numeric: tabular-nums;
		overflow-wrap: anywhere;
	}

	.tile-label {
		grid-area: label;
		min-width: 0;
		font-size: 0.9rem;
		overflow-wrap: anywhere;
	}

	.tile-selected {
		position: absolute;
		top: 0.15rem;
		right: 0.4rem;
		color: var(--color-primary);
		font-weight: 700;
	}

	.glyph-intact .tile-glyph {
		color: var(--color-thesis-intact);
	}

	.glyph-observation .tile-glyph {
		color: var(--color-thesis-observation);
	}

	.glyph-risk .tile-glyph {
		color: var(--color-thesis-risk);
	}

	.glyph-not-assessed .tile-glyph {
		color: var(--color-thesis-muted);
	}

	.coverage {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem 0.75rem;
		margin: 0.5rem 0 0;
		padding: 0.35rem 0.6rem;
		border-left: 3px solid var(--color-warning);
		background: var(--color-warning-bg);
		color: var(--color-warning);
		font-size: 0.9rem;
	}

	.coverage-text {
		min-width: 0;
		overflow-wrap: anywhere;
	}
</style>
