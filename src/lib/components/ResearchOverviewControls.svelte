<script lang="ts">
	import { MAX_COMPANY_NAME_FILTER_LENGTH } from '#lib/client/watchlistFilter.js';
	import {
		CONFIRMED_STATUS_KEYS,
		RESEARCH_STATUS_LABELS,
		TECHNICAL_STATUS_KEYS,
		type ResearchOverviewCounts,
		type ResearchOverviewFilters,
		type ResearchStatusFilter
	} from '#lib/client/researchOverview.js';

	interface Props {
		filters: ResearchOverviewFilters;
		counts: ResearchOverviewCounts;
		filtered: boolean;
		onNameFilter: (value: string) => void;
		onStatusFilter: (value: ResearchStatusFilter) => void;
		onClear: () => void;
	}

	let { filters, counts, filtered, onNameFilter, onStatusFilter, onClear }: Props = $props();

	// Technical states are offered whenever a stock is in that state (or the filter already
	// selects it), so those rows stay discoverable without cluttering a fully loaded list.
	let technicalOptions = $derived(
		TECHNICAL_STATUS_KEYS.filter((key) => counts.byStatus[key] > 0 || filters.statusFilter === key)
	);
</script>

<div class="research-controls">
	<label class="sr-only" for="research-company-filter">Filter by company name</label>
	<input
		id="research-company-filter"
		class="field-input filter-input"
		type="text"
		placeholder="Filter by company name"
		maxlength={MAX_COMPANY_NAME_FILTER_LENGTH}
		value={filters.nameFilter}
		oninput={(event) => onNameFilter(event.currentTarget.value)}
		autocomplete="off"
	/>

	<label class="sr-only" for="research-status-filter">Thesis status</label>
	<select
		id="research-status-filter"
		class="field-input status-select"
		value={filters.statusFilter}
		onchange={(event) => onStatusFilter(event.currentTarget.value as ResearchStatusFilter)}
	>
		<option value="all">All statuses</option>
		{#each CONFIRMED_STATUS_KEYS as key (key)}
			<option value={key}>{RESEARCH_STATUS_LABELS[key]}</option>
		{/each}
		{#each technicalOptions as key (key)}
			<option value={key}>{RESEARCH_STATUS_LABELS[key]}</option>
		{/each}
	</select>

	{#if filtered}
		<button type="button" class="btn btn-compact" onclick={onClear}>Clear filters</button>
	{/if}
</div>

<style>
	.research-controls {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 0.75rem;
		margin-bottom: 0.5rem;
	}

	.filter-input {
		flex: 1 1 14rem;
		min-width: 0;
		max-width: 25rem;
	}

	.status-select {
		flex: 0 1 14rem;
		min-width: 0;
	}
</style>
