<script lang="ts">
	import type { PlanPreviewView } from '$lib/client/researchPlanPreview';
	import {
		formatFiscalPeriod,
		nextReviewSourceLabel,
		REVIEW_FREQUENCY_LABELS,
		THESIS_STATUS_LABELS
	} from '$lib/client/researchPresentation';
	import type { ReviewFormMode } from '$lib/client/researchDraft';

	interface Props {
		preview: PlanPreviewView;
		mode: ReviewFormMode;
		eventDriven: boolean;
	}

	let { preview, mode, eventDriven }: Props = $props();
</script>

<!--
	Non-authoritative preview (TASK-051 §7): the shared lifecycle run over the
	detail's correction context. It appears only for a valid draft based on the
	displayed data, and the server's own result replaces it after saving.
-->
<section class="preview" aria-labelledby="research-preview-heading">
	<h4 id="research-preview-heading">Preview of the result</h4>
	<p class="caveat">Not authoritative: the server recalculates this when you save.</p>

	{#if preview.kind === 'ready'}
		<dl>
			<div>
				<dt>Thesis</dt>
				<dd>
					{THESIS_STATUS_LABELS[preview.after.thesisStatus]}
					{#if preview.before && preview.before.thesisStatus !== preview.after.thesisStatus}
						<span class="was">(was {THESIS_STATUS_LABELS[preview.before.thesisStatus]})</span>
					{/if}
				</dd>
			</div>
			<div>
				<dt>Earnings anchor</dt>
				<dd>
					{formatFiscalPeriod(preview.after.lastReviewedEarningsPeriod)}
					{#if preview.anchorChange === 'moves' && preview.before}
						<span class="was"
							>(moves from {formatFiscalPeriod(preview.before.lastReviewedEarningsPeriod)})</span
						>
					{:else if preview.anchorChange === 'unchanged'}
						<span class="was">(unchanged)</span>
					{/if}
				</dd>
			</div>
			<div>
				<dt>Review frequency</dt>
				<dd>
					{preview.after.reviewFrequency
						? REVIEW_FREQUENCY_LABELS[preview.after.reviewFrequency]
						: 'Not set'}
				</dd>
			</div>
			<div>
				<dt>Next review period</dt>
				<dd>
					{formatFiscalPeriod(preview.after.nextReviewPeriod)}
					{#if preview.after.nextReviewPeriodSource}
						<span class="was">({nextReviewSourceLabel(preview.after.nextReviewPeriodSource)})</span>
					{/if}
				</dd>
			</div>
		</dl>

		<ul class="notes">
			{#if mode === 'append' && !preview.becomesCurrent}
				<li>
					This review is dated earlier than the current review. It will be added to the history, but
					the current review and plan stay as they are.
				</li>
			{/if}
			{#if preview.demotesCorrectedReview}
				<li>
					After this correction the corrected review is no longer the current review; the previous
					review becomes current.
				</li>
			{/if}
			{#if eventDriven}
				<li>An event-driven review does not move the earnings anchor.</li>
			{/if}
			{#if preview.overrideWarning}
				<li class="warning">{preview.overrideWarning}</li>
			{/if}
		</ul>
	{:else}
		<p class="placeholder">
			Complete the required fields to see the resulting thesis, earnings anchor and next review
			period.
		</p>
	{/if}
</section>

<style>
	.preview {
		padding: 0.75rem 0.9rem;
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
		grid-template-columns: minmax(8rem, 10rem) minmax(0, 1fr);
		gap: 0.6rem;
	}

	dt {
		color: var(--color-text-muted);
		font-size: 0.9rem;
	}

	dd {
		margin: 0;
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

	.notes:empty {
		display: none;
	}

	.warning {
		color: var(--color-warning);
		font-weight: 600;
	}

	@media (max-width: 30rem) {
		dl > div {
			grid-template-columns: 1fr;
			gap: 0.05rem;
		}
	}
</style>
