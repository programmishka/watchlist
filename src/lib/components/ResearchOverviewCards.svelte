<script lang="ts">
	import ResearchStatusIndicator from '#lib/components/ResearchStatusIndicator.svelte';
	import {
		presentOverviewRow,
		RESEARCH_OVERVIEW_COLUMNS,
		type ResearchOverviewRow,
		type ResearchOverviewSort,
		type ResearchOverviewSortColumn
	} from '#lib/client/researchOverview.js';
	import { MISSING_RESEARCH_VALUE } from '#lib/client/researchPresentation.js';

	interface Props {
		rows: readonly ResearchOverviewRow[];
		sort: ResearchOverviewSort;
		onSort: (column: ResearchOverviewSortColumn) => void;
		onOpenResearch: (symbol: string) => void;
	}

	let { rows, sort, onSort, onOpenResearch }: Props = $props();

	// Cards have no sortable headers, so a labelled column select and a direction button drive the
	// same sort state as the table headers: selecting another column starts ascending, and the
	// direction button re-fires the current column, which the workspace reverses.
	let directionLabel = $derived(sort.direction === 'desc' ? 'descending' : 'ascending');
</script>

<div class="cards-toolbar">
	<label class="sort-label" for="research-card-sort-column">Sort by</label>
	<select
		id="research-card-sort-column"
		class="field-input card-sort-select"
		value={sort.column}
		onchange={(event) => onSort(event.currentTarget.value as ResearchOverviewSortColumn)}
	>
		{#each RESEARCH_OVERVIEW_COLUMNS as column (column.key)}
			<option value={column.key}>{column.label}</option>
		{/each}
	</select>
	<button
		type="button"
		class="btn btn-compact card-sort-direction"
		aria-label={`Sort direction: ${directionLabel}`}
		onclick={() => onSort(sort.column)}
	>
		<span aria-hidden="true">{sort.direction === 'desc' ? '↓' : '↑'}</span>
	</button>
</div>

<ul class="cards-grid">
	{#each rows as row (row.symbol)}
		{@const cells = presentOverviewRow(row)}
		<li class="research-row research-card" data-symbol={row.symbol}>
			<div class="card-header">
				<span class="symbol">{row.symbol}</span>
				<span class="card-name" title={row.name}>{row.name ?? MISSING_RESEARCH_VALUE}</span>
				<span class="card-status">
					<ResearchStatusIndicator
						symbol={row.symbol}
						state={row.state}
						showLabel
						onOpen={onOpenResearch}
					/>
				</span>
			</div>

			<div
				class="card-next"
				class:missing={cells.nextReviewPeriod.missing}
				title={cells.nextReviewPeriod.title}
			>
				<span class="card-label">Next review period</span>
				<span class="next-period">{cells.nextReviewPeriod.text}</span>
				{#if cells.nextReviewPeriod.schedule}
					<span class="next-schedule">{cells.nextReviewPeriod.schedule}</span>
				{/if}
			</div>

			<dl class="card-details">
				<div class="card-field" title={cells.lastReview.title}>
					<dt class="card-label">Last review</dt>
					<dd class:missing={cells.lastReview.missing}>{cells.lastReview.text}</dd>
				</div>
				<div class="card-field" title={cells.latestEarningsPeriod.title}>
					<dt class="card-label">Latest reviewed earnings period</dt>
					<dd class:missing={cells.latestEarningsPeriod.missing}>
						{cells.latestEarningsPeriod.text}
					</dd>
				</div>
				<div class="card-field" title={cells.reviewFrequency.title}>
					<dt class="card-label">Review frequency</dt>
					<dd class:missing={cells.reviewFrequency.missing}>{cells.reviewFrequency.text}</dd>
				</div>
			</dl>
		</li>
	{/each}
</ul>

<style>
	.cards-toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
		margin-bottom: 0.75rem;
	}

	.sort-label {
		color: var(--color-text-muted);
		font-size: 0.9rem;
	}

	.card-sort-select {
		width: auto;
		min-width: 0;
		max-width: 100%;
	}

	.card-sort-direction {
		flex: 0 0 auto;
	}

	.cards-grid {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.75rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	/* Two cards per row only where each stays readable. */
	@media (min-width: 48rem) {
		.cards-grid {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}

	.research-card {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		min-width: 0;
		padding: 0.8rem 0.9rem;
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius);
		background: #fff;
	}

	.card-header {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem 0.5rem;
	}

	.card-header .symbol {
		font-size: 1.1rem;
		font-weight: 700;
		overflow-wrap: anywhere;
	}

	.card-name {
		min-width: 0;
		color: var(--color-text-muted);
		overflow-wrap: anywhere;
	}

	.card-status {
		min-width: 0;
		max-width: 100%;
		margin-left: auto;
	}

	.card-next {
		display: flex;
		flex-direction: column;
		gap: 0.1rem;
		padding-block: 0.5rem;
		border-block: 1px solid var(--color-border-subtle);
	}

	.next-period {
		font-size: 1.25rem;
		font-weight: 700;
		overflow-wrap: anywhere;
	}

	.card-next.missing .next-period {
		font-size: 1.05rem;
		font-weight: 400;
		color: var(--color-text-muted);
	}

	.next-schedule {
		color: var(--color-text-muted);
		font-size: 0.85rem;
	}

	.card-details {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(8rem, 1fr));
		gap: 0.4rem 1rem;
		margin: 0;
	}

	.card-field {
		min-width: 0;
	}

	.card-field dd {
		margin: 0;
		overflow-wrap: anywhere;
	}

	.card-label {
		color: var(--color-text-muted);
		font-size: 0.85rem;
	}

	dd.missing {
		color: var(--color-text-muted);
	}
</style>
