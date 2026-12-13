<script lang="ts">
	import type { ResearchAssessedDetailDto } from '$lib/shared/researchApi';
	import {
		formatFiscalPeriod,
		nextReviewSourceLabel,
		presentIndicator,
		REVIEW_FREQUENCY_LABELS,
		REVIEW_TYPE_LABELS,
		safeHttpUrl,
		THESIS_STATUS_LABELS
	} from '$lib/client/researchPresentation';

	interface Props {
		detail: ResearchAssessedDetailDto;
	}

	let { detail }: Props = $props();

	let summary = $derived(detail.summary);
	let current = $derived(detail.currentReview);
	let glyph = $derived(presentIndicator({ kind: 'assessed', summary }).glyph);
	let sourceHref = $derived(safeHttpUrl(current.sourceUrl));
</script>

<!--
	Read-only, plain-text presentation of the authoritative detail. Comments keep
	their line breaks through CSS only; nothing is interpreted as HTML and the
	source URL is shown as text (a link only for http/https) and never fetched.
-->
<section class="details" aria-labelledby="research-current-heading">
	<h3 id="research-current-heading">Current review</h3>

	<p class="thesis glyph-{glyph}" data-testid="research-thesis">
		<span class="thesis-label">Thesis</span>
		<strong>{THESIS_STATUS_LABELS[summary.thesisStatus]}</strong>
	</p>

	<dl>
		<div>
			<dt>Last fundamental review</dt>
			<dd>{summary.lastFundamentalReviewDate}</dd>
		</div>
		<div>
			<dt>Review type</dt>
			<dd>{REVIEW_TYPE_LABELS[current.reviewType]}</dd>
		</div>
		<div>
			<dt>Reviewed reporting period</dt>
			<dd>{formatFiscalPeriod(current.reportingPeriod)}</dd>
		</div>
		<div>
			<dt>Earnings anchor</dt>
			<dd>{formatFiscalPeriod(summary.lastReviewedEarningsPeriod)}</dd>
		</div>
		<div>
			<dt>Review frequency</dt>
			<dd>
				{summary.reviewFrequency ? REVIEW_FREQUENCY_LABELS[summary.reviewFrequency] : 'Not set'}
			</dd>
		</div>
		<div>
			<dt>Next review period</dt>
			<dd>
				{formatFiscalPeriod(summary.nextReviewPeriod)}
				{#if summary.nextReviewPeriodSource}
					<span class="source">({nextReviewSourceLabel(summary.nextReviewPeriodSource)})</span>
				{/if}
			</dd>
		</div>
		{#if current.monitoringFocus}
			<div>
				<dt>Monitoring focus</dt>
				<dd>{current.monitoringFocus}</dd>
			</div>
		{/if}
		{#if current.comment}
			<div>
				<dt>Comment</dt>
				<dd class="comment">{current.comment}</dd>
			</div>
		{/if}
		{#if current.sourceUrl}
			<div>
				<dt>Source</dt>
				<dd class="source-url">
					{#if sourceHref}
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- an external, validated http(s) address, not an application route -->
						<a href={sourceHref} target="_blank" rel="noopener noreferrer nofollow"
							>{current.sourceUrl}</a
						>
					{:else}
						{current.sourceUrl}
					{/if}
				</dd>
			</div>
		{/if}
		<div>
			<dt>Reviews recorded</dt>
			<dd>{summary.reviewCount}</dd>
		</div>
	</dl>
</section>

<style>
	.details h3 {
		margin: 0 0 0.5rem;
		font-size: 1rem;
	}

	.thesis {
		display: flex;
		align-items: baseline;
		gap: 0.5rem;
		margin: 0 0 0.6rem;
		font-size: 1.05rem;
	}

	.thesis-label {
		color: var(--color-text-muted);
		font-size: 0.85rem;
	}

	.glyph-intact strong {
		color: var(--color-thesis-intact);
	}

	.glyph-observation strong {
		color: var(--color-thesis-observation);
	}

	.glyph-risk strong {
		color: var(--color-thesis-risk);
	}

	dl {
		display: grid;
		gap: 0.45rem;
		margin: 0;
	}

	dl > div {
		display: grid;
		grid-template-columns: minmax(8.5rem, 11rem) minmax(0, 1fr);
		gap: 0.75rem;
	}

	dt {
		color: var(--color-text-muted);
		font-size: 0.9rem;
	}

	dd {
		margin: 0;
		overflow-wrap: anywhere;
	}

	.source {
		color: var(--color-text-muted);
		font-size: 0.9rem;
	}

	.comment {
		white-space: pre-wrap;
	}

	@media (max-width: 30rem) {
		dl > div {
			grid-template-columns: 1fr;
			gap: 0.1rem;
		}
	}
</style>
