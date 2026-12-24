<script lang="ts">
	import type { DrawerPanel } from '#lib/client/researchWorkspace.svelte.js';

	interface Props {
		panel: DrawerPanel;
		/** `History (3)` when the authoritative review count is known, otherwise `History`. */
		historyLabel: string;
		/** Returns `false` when the change was declined (a dirty draft was kept). */
		onSelect: (panel: DrawerPanel) => boolean;
	}

	let { panel, historyLabel, onSelect }: Props = $props();

	const TAB_IDS: Readonly<Record<DrawerPanel, string>> = {
		current: 'research-tab-current',
		history: 'research-tab-history'
	};
	const ORDER: readonly DrawerPanel[] = ['current', 'history'];

	let tabs: Partial<Record<DrawerPanel, HTMLButtonElement>> = {};

	function labelOf(target: DrawerPanel): string {
		return target === 'current' ? 'Current review' : historyLabel;
	}

	// Manual activation: the arrow keys, Home and End only move focus between the tabs; Enter or
	// Space (a native button click) selects. Changing section can ask to discard a draft, so moving
	// focus must never select by itself.
	function handleKeydown(event: KeyboardEvent, from: DrawerPanel) {
		const index = ORDER.indexOf(from);
		let next: number | undefined;
		if (event.key === 'ArrowRight') {
			next = (index + 1) % ORDER.length;
		} else if (event.key === 'ArrowLeft') {
			next = (index - 1 + ORDER.length) % ORDER.length;
		} else if (event.key === 'Home') {
			next = 0;
		} else if (event.key === 'End') {
			next = ORDER.length - 1;
		}
		if (next !== undefined) {
			event.preventDefault();
			tabs[ORDER[next]]?.focus();
		}
	}
</script>

<!--
	Current review / History navigation of the detail drawer (TASK-053): the ARIA tabs
	pattern with native buttons. The selected tab is `aria-selected` and also drawn bold
	and underlined, so it reads without colour. The selected tab alone is in the tab
	order; the arrow keys move between the tabs.
-->
<div class="tabs" role="tablist" aria-label="Research sections">
	{#each ORDER as target (target)}
		<button
			type="button"
			role="tab"
			id={TAB_IDS[target]}
			class="tab"
			class:selected={panel === target}
			aria-selected={panel === target}
			aria-controls="research-drawer-panel"
			tabindex={panel === target ? 0 : -1}
			data-testid="research-tab-{target}"
			bind:this={tabs[target]}
			onclick={() => onSelect(target)}
			onkeydown={(event) => handleKeydown(event, target)}
		>
			{labelOf(target)}
		</button>
	{/each}
</div>

<style>
	.tabs {
		display: flex;
		gap: 0.25rem;
		border-bottom: 1px solid var(--color-border-subtle);
	}

	.tab {
		min-height: 2.75rem;
		padding: 0.4rem 0.9rem;
		border: 0;
		border-bottom: 3px solid transparent;
		background: transparent;
		color: var(--color-text-muted);
		font: inherit;
		cursor: pointer;
	}

	.tab:hover {
		background: #f2f4f7;
	}

	.tab.selected {
		border-bottom-color: var(--color-primary);
		color: var(--color-text);
		font-weight: 700;
	}

	.tab:focus-visible {
		outline: 2px solid var(--color-primary);
		outline-offset: -2px;
	}
</style>
