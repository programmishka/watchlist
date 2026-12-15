<script lang="ts">
	import { previewHighlights, type PlanPreviewView } from '#lib/client/researchPlanPreview.js';
	import type { ReviewFormMode } from '#lib/client/researchDraft.js';

	interface Props {
		preview: PlanPreviewView;
		mode: ReviewFormMode;
		eventDriven: boolean;
	}

	let { preview, mode, eventDriven }: Props = $props();

	let highlights = $derived(
		preview.kind === 'ready' ? previewHighlights(preview, { mode, eventDriven }) : undefined
	);
</script>

<!--
	Non-authoritative outcome of the draft: the shared lifecycle run over the
	detail's correction context. It appears only for a valid draft based on the
	displayed data, and the server's own result replaces it after saving. The
	next review period itself is shown in the Review schedule section.
-->
<section class="preview" aria-labelledby="research-preview-heading">
	<h4 id="research-preview-heading">Review outcome preview</h4>
	<p class="caveat">Not authoritative: the server recalculates this when you save.</p>

	{#if highlights}
		<dl>
			{#each highlights.rows as row (row.key)}
				<div data-preview-row={row.key}>
					<dt>{row.label}</dt>
					<dd>
						{row.value}
						{#if row.detail}<span class="was">({row.detail})</span>{/if}
					</dd>
				</div>
			{/each}
		</dl>

		{#if highlights.notes.length > 0}
			<ul class="notes">
				{#each highlights.notes as note (note)}
					<li>{note}</li>
				{/each}
			</ul>
		{/if}
	{:else}
		<p class="placeholder">
			Complete the required fields to see the resulting thesis and schedule.
		</p>
	{/if}
</section>

<style>
	.preview {
		padding: 0.7rem 0.9rem;
		border: 1px dashed var(--color-border);
		border-radius: var(--radius);
		background: #fafbfc;
	}

	h4 {
		margin: 0;
		font-size: 0.95rem;
	}

	.caveat,
	.placeholder {
		margin: 0.15rem 0 0.5rem;
		color: var(--color-text-muted);
		font-size: 0.85rem;
	}

	dl {
		display: grid;
		gap: 0.3rem;
		margin: 0;
	}

	dl > div {
		display: grid;
		grid-template-columns: minmax(8rem, 12rem) minmax(0, 1fr);
		gap: 0.6rem;
	}

	dt {
		color: var(--color-text-muted);
		font-size: 0.9rem;
	}

	dd {
		margin: 0;
		overflow-wrap: anywhere;
	}

	.was {
		color: var(--color-text-muted);
		font-size: 0.85rem;
	}

	.notes {
		margin: 0.6rem 0 0;
		padding-left: 1.1rem;
		font-size: 0.9rem;
	}

	@media (max-width: 30rem) {
		dl > div {
			grid-template-columns: 1fr;
			gap: 0.05rem;
		}
	}
</style>
