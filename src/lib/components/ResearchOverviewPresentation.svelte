<script lang="ts">
	import { browser } from '$app/environment';
	import ResearchOverviewTable from '$lib/components/ResearchOverviewTable.svelte';
	import ResearchOverviewCards from '$lib/components/ResearchOverviewCards.svelte';
	import {
		overviewModeForWidth,
		RESEARCH_TABLE_BREAKPOINT_PX,
		type ResearchOverviewMode,
		type ResearchOverviewRow,
		type ResearchOverviewSort,
		type ResearchOverviewSortColumn
	} from '$lib/client/researchOverview';

	interface Props {
		rows: readonly ResearchOverviewRow[];
		sort: ResearchOverviewSort;
		onSort: (column: ResearchOverviewSortColumn) => void;
		onOpenResearch: (symbol: string) => void;
	}

	let { rows, sort, onSort, onOpenResearch }: Props = $props();

	// Table or Cards, selected at the Research Overview's own measured breakpoint (not the
	// Valuation one). Exactly one presentation is mounted, so no per-stock control is duplicated
	// in the accessibility tree. Crossing the breakpoint recomputes this local mode only: no
	// request is made and everything the workspaces own (rows, filters, sort, the page-owned
	// drawer and its draft) is untouched.
	function currentMode(): ResearchOverviewMode {
		return browser ? overviewModeForWidth(window.innerWidth) : 'table';
	}

	let mode = $state(currentMode());

	$effect(() => {
		if (!browser) {
			return;
		}
		const query = window.matchMedia(`(min-width: ${RESEARCH_TABLE_BREAKPOINT_PX}px)`);
		const update = () => {
			mode = currentMode();
		};
		query.addEventListener('change', update);
		return () => query.removeEventListener('change', update);
	});
</script>

{#if mode === 'table'}
	<ResearchOverviewTable {rows} {sort} {onSort} {onOpenResearch} />
{:else}
	<ResearchOverviewCards {rows} {sort} {onSort} {onOpenResearch} />
{/if}
