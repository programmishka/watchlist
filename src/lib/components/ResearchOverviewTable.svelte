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

	function ariaSortFor(column: ResearchOverviewSortColumn): 'ascending' | 'descending' | 'none' {
		if (sort.column !== column) {
			return 'none';
		}
		return sort.direction === 'asc' ? 'ascending' : 'descending';
	}
</script>

<div class="table-container">
	<table>
		<colgroup>
			<col class="col-symbol" />
			<col class="col-name" />
			<col class="col-status" />
			<col class="col-last-review" />
			<col class="col-earnings" />
			<col class="col-frequency" />
			<col class="col-next" />
		</colgroup>
		<thead>
			<tr>
				{#each RESEARCH_OVERVIEW_COLUMNS as column (column.key)}
					<th scope="col" aria-sort={ariaSortFor(column.key)}>
						<button
							type="button"
							class="sort-button"
							aria-label={`Sort by ${column.label}`}
							onclick={() => onSort(column.key)}
						>
							{column.label}
							{#if sort.column === column.key}
								<span class="sort-indicator" aria-hidden="true">
									{sort.direction === 'asc' ? '↑' : '↓'}
								</span>
							{/if}
						</button>
					</th>
				{/each}
			</tr>
		</thead>
		<tbody>
			{#each rows as row (row.symbol)}
				{@const cells = presentOverviewRow(row)}
				<tr class="research-row" data-symbol={row.symbol}>
					<td class="symbol">{row.symbol}</td>
					<td class="name" title={row.name}>{row.name ?? MISSING_RESEARCH_VALUE}</td>
					<td class="status">
						<ResearchStatusIndicator
							symbol={row.symbol}
							state={row.state}
							showLabel
							onOpen={onOpenResearch}
						/>
					</td>
					<td
						class="last-review"
						class:missing={cells.lastReview.missing}
						title={cells.lastReview.title}
					>
						{cells.lastReview.text}
					</td>
					<td
						class="earnings"
						class:missing={cells.latestEarningsPeriod.missing}
						title={cells.latestEarningsPeriod.title}
					>
						{cells.latestEarningsPeriod.text}
					</td>
					<td
						class="frequency"
						class:missing={cells.reviewFrequency.missing}
						title={cells.reviewFrequency.title}
					>
						{cells.reviewFrequency.text}
					</td>
					<td
						class="next"
						class:missing={cells.nextReviewPeriod.missing}
						title={cells.nextReviewPeriod.title}
					>
						<span class="next-period">{cells.nextReviewPeriod.text}</span>
						{#if cells.nextReviewPeriod.schedule}
							<span class="next-schedule">{cells.nextReviewPeriod.schedule}</span>
						{/if}
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>

<style>
	.table-container {
		overflow-x: auto;
	}

	table {
		width: 100%;
		/* The sum of the explicit column widths (56rem) plus an 11rem floor for Name (see the
		   measured breakpoint in researchOverview.ts): below it the table would need to scroll. */
		min-width: 67rem;
		table-layout: fixed;
		border-collapse: collapse;
	}

	/* Column widths are sized from measured text widths in the widest fallback font the
	   generic stack can resolve to (DejaVu Sans on Linux, wider than macOS's system font),
	   for every value a column can show, with a few pixels of margin (TASK-063). */
	.col-symbol {
		width: 7rem;
	}

	/* "Research unavailable" with its glyph and padding: 220 px in DejaVu Sans. */
	.col-status {
		width: 14rem;
	}

	/* Locale dates: 117 px (en-US, de-DE) up to 131 px (hu-HU, ko-KR) in DejaVu Sans. */
	.col-last-review {
		width: 8.5rem;
	}

	/* "Q4 FY2026": 112 px in DejaVu Sans. */
	.col-earnings {
		width: 7.5rem;
	}

	/* "Semi-annually": 139 px in DejaVu Sans. */
	.col-frequency {
		width: 9rem;
	}

	/* "Automatic schedule": 152 px in DejaVu Sans. */
	.col-next {
		width: 10rem;
	}

	th,
	td {
		padding: 0.5rem 0.75rem;
		text-align: left;
		vertical-align: middle;
	}

	td {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	td.symbol {
		white-space: normal;
		overflow: visible;
		overflow-wrap: anywhere;
		font-weight: 600;
	}

	td.status {
		overflow: visible;
		padding-inline: 0.4rem;
	}

	thead th {
		border-bottom: 2px solid #d0d0d0;
		background: #f7f7f8;
		font-weight: 600;
	}

	tbody tr {
		border-bottom: 1px solid #eee;
	}

	tbody tr:hover {
		background: #fafafa;
	}

	td.missing {
		color: var(--color-text-muted);
	}

	.next-period {
		display: block;
		font-size: 1.05rem;
		font-weight: 700;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	td.missing .next-period {
		font-size: 1rem;
		font-weight: 400;
	}

	.next-schedule {
		display: block;
		color: var(--color-text-muted);
		font-size: 0.8rem;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.sort-button {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		min-width: 0;
		padding: 0;
		border: none;
		background: none;
		font: inherit;
		font-weight: 600;
		color: inherit;
		text-align: left;
		white-space: normal;
		cursor: pointer;
	}

	.sort-button:hover {
		text-decoration: underline;
	}

	.sort-indicator {
		font-size: 0.85em;
	}
</style>
