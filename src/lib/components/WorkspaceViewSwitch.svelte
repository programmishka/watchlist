<script lang="ts" module>
	export type WorkspaceView = 'valuation' | 'research';
</script>

<script lang="ts">
	interface Props {
		value: WorkspaceView;
		onChange: (view: WorkspaceView) => void;
	}

	let { value, onChange }: Props = $props();

	const OPTIONS: readonly { view: WorkspaceView; label: string }[] = [
		{ view: 'valuation', label: 'Valuation' },
		{ view: 'research', label: 'Research' }
	];
</script>

<!--
	Segmented Valuation / Research switch (TASK-052). Native radio inputs inside a
	labelled group give the selected state (`checked`), arrow-key navigation and a
	focus target for free; the labels are the visible segments. Both views show the
	same active Watchlist, so choosing one makes no request.
-->
<fieldset class="view-switch">
	<legend class="sr-only">View</legend>
	{#each OPTIONS as option (option.view)}
		<label class="segment" class:selected={value === option.view}>
			<input
				type="radio"
				name="workspace-view"
				value={option.view}
				checked={value === option.view}
				onchange={() => onChange(option.view)}
			/>
			<span>{option.label}</span>
		</label>
	{/each}
</fieldset>

<style>
	.view-switch {
		display: inline-flex;
		margin: 0 0 0.25rem;
		padding: 0;
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
		background: #fff;
		overflow: hidden;
	}

	.segment {
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 6.5rem;
		min-height: 2.5rem;
		padding: 0.4rem 1rem;
		font-weight: 600;
		cursor: pointer;
		user-select: none;
	}

	.segment + .segment {
		border-left: 1px solid var(--color-border);
	}

	/* The selected segment is filled and underlined, so it reads without colour. */
	.segment.selected {
		background: var(--color-primary);
		color: #fff;
		box-shadow: inset 0 -3px 0 #fff;
	}

	.segment:not(.selected):hover {
		background: #f2f4f7;
	}

	/* The radio is visually hidden but stays the focus target; its focus ring is drawn on the segment. */
	.segment input {
		position: absolute;
		inset: 0;
		margin: 0;
		opacity: 0;
		cursor: pointer;
	}

	.segment:has(input:focus-visible) {
		outline: 3px solid var(--color-primary);
		outline-offset: -3px;
		box-shadow: inset 0 0 0 5px #fff;
	}

	.segment.selected:has(input:focus-visible) {
		outline-color: #fff;
		box-shadow: inset 0 0 0 5px var(--color-primary);
	}
</style>
