<script lang="ts">
	import type { ResearchAssessedDetailDto } from '#lib/shared/researchApi.js';
	import {
		formatFiscalPeriod,
		formatReviewDate,
		formatReviewFrequency,
		nextReviewScheduleLabel,
		notScheduledReason,
		REVIEW_TYPE_LABELS,
		safeHttpUrl,
		scheduleKindOf
	} from '#lib/client/researchPresentation.js';

	interface Props {
		detail: ResearchAssessedDetailDto;
	}

	let { detail }: Props = $props();

	let summary = $derived(detail.summary);
	let current = $derived(detail.currentReview);
	let schedule = $derived(scheduleKindOf(summary.nextReviewPeriodSource));
	let sourceHref = $derived(safeHttpUrl(current.sourceUrl));
</script>

<!--
	Read-only, plain-text presentation of the authoritative detail. Comments keep
	their line breaks through CSS only; nothing is interpreted as HTML and the
	source URL is shown as text (a link only for http/https) and never fetched.
	The thesis is shown once, in the drawer header.
-->
<section class="details" aria-labelledby="research-current-heading">
	<h3 id="research-current-heading">Current review</h3>

	<div class="next schedule-{schedule}" data-testid="research-next-review">
		<p class="next-label">Next review period</p>
		{#if summary.nextReviewPeriod}
			<p class="next-value">
				<strong>{formatFiscalPeriod(summary.nextReviewPeriod)}</strong>
				<span class="next-basis">{nextReviewScheduleLabel(summary.nextReviewPeriodSource)}</span>
			</p>
			<p class="next-note">A fiscal period, not a calendar due date.</p>
		{:else}
			<p class="next-value">
				<strong>Not scheduled</strong>
			</p>
			<p class="next-note">{notScheduledReason(summary)}</p>
		{/if}
	</div>

	<dl class="facts">
		<div>
			<dt>Last review</dt>
			<dd>{formatReviewDate(summary.lastFundamentalReviewDate)}</dd>
		</div>
		<div>
			<dt>Review type</dt>
			<dd>{REVIEW_TYPE_LABELS[current.reviewType]}</dd>
		</div>
		<div>
			<dt>Reporting period</dt>
			<dd>{formatFiscalPeriod(current.reportingPeriod)}</dd>
		</div>
		<div>
			<dt>Review frequency</dt>
			<dd>{formatReviewFrequency(summary.reviewFrequency)}</dd>
		</div>
		<div>
			<dt>Latest reviewed earnings period</dt>
			<dd>{formatFiscalPeriod(summary.lastReviewedEarningsPeriod)}</dd>
		</div>
		<div>
			<dt>Reviews recorded</dt>
			<dd>{summary.reviewCount}</dd>
		</div>
	</dl>

	{#if current.monitoringFocus || current.comment || current.sourceUrl}
		<dl class="notes">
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
		</dl>
	{/if}
</section>

<style>
	.details {
		display: grid;
		gap: 0.9rem;
	}

	.details h3 {
		margin: 0;
		font-size: 1rem;
	}

	/* The one thing the user comes here to learn: when this stock is next reviewed. */
	.next {
		padding: 0.65rem 0.85rem;
		border: 1px solid var(--color-border);
		border-left: 4px solid var(--color-thesis-intact);
		border-radius: var(--radius);
		background: #f6faf9;
	}

	.next.schedule-manual {
		border-left-color: var(--color-thesis-observation);
	}

	.next.schedule-not-scheduled {
		border-left-color: var(--color-thesis-muted);
		background: #fafbfc;
	}

	.next p {
		margin: 0;
	}

	.next-label {
		color: var(--color-text-muted);
		font-size: 0.85rem;
	}

	.next-value {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.2rem 0.6rem;
	}

	.next-value strong {
		font-size: 1.35rem;
		line-height: 1.3;
	}

	.next-basis {
		font-weight: 600;
	}

	.next-note {
		color: var(--color-text-muted);
		font-size: 0.85rem;
	}

	dl {
		margin: 0;
	}

	.facts {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.6rem 1.25rem;
	}

	.notes {
		display: grid;
		gap: 0.6rem;
		padding-top: 0.75rem;
		border-top: 1px solid var(--color-border-subtle);
	}

	dt {
		color: var(--color-text-muted);
		font-size: 0.85rem;
	}

	dd {
		margin: 0;
		overflow-wrap: anywhere;
	}

	.comment {
		white-space: pre-wrap;
	}

	@media (max-width: 30rem) {
		.facts {
			grid-template-columns: 1fr;
		}
	}
</style>
