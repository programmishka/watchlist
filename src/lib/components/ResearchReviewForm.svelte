<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { FISCAL_PERIOD_LABELS } from '$lib/shared/fiscalPeriod';
	import {
		MAX_MONITORING_FOCUS_LENGTH,
		MAX_REVIEW_COMMENT_LENGTH,
		MAX_SOURCE_URL_INPUT_LENGTH,
		REVIEW_FREQUENCIES,
		THESIS_STATUSES
	} from '$lib/shared/research';
	import {
		suggestedFrequencyFor,
		type ReviewFormField,
		type ReviewFormValues
	} from '$lib/client/researchDraft';
	import type { ResearchFormView } from '$lib/client/researchWorkspace.svelte';
	import { REVIEW_FREQUENCY_LABELS, THESIS_STATUS_LABELS } from '$lib/client/researchPresentation';
	import ResearchPlanPreview from '$lib/components/ResearchPlanPreview.svelte';

	interface Props {
		form: ResearchFormView;
		symbol: string;
		onChange: (patch: Partial<ReviewFormValues>) => void;
		onSave: () => void;
		onCancel: () => void;
		onRetrySave: () => void;
		onAbandonSave: () => void;
		onRebase: () => void;
		onReload: () => void;
	}

	let {
		form,
		symbol,
		onChange,
		onSave,
		onCancel,
		onRetrySave,
		onAbandonSave,
		onRebase,
		onReload
	}: Props = $props();

	let values = $derived(form.values);
	let isEdit = $derived(form.mode === 'edit');
	let saving = $derived(form.operation?.status === 'saving');
	let ambiguous = $derived(form.operation?.status === 'ambiguous');
	let suggestion = $derived(suggestedFrequencyFor(values.thesisStatus));

	let dateInput: HTMLInputElement | undefined = $state();

	onMount(() => {
		dateInput?.focus();
	});

	function error(field: ReviewFormField): string | undefined {
		return form.errors[field];
	}

	function describedBy(field: ReviewFormField, ...extra: string[]): string | undefined {
		const ids = [...(error(field) ? [`rf-${field}-error`] : []), ...extra];
		return ids.length > 0 ? ids.join(' ') : undefined;
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		onSave();
		// Move focus to the first field the attempt marked invalid.
		await tick();
		document.querySelector<HTMLElement>('.review-form [aria-invalid="true"]')?.focus();
	}

	const frequencyOptions = REVIEW_FREQUENCIES.map((value) => ({
		value,
		label: REVIEW_FREQUENCY_LABELS[value]
	}));
</script>

<form class="review-form" onsubmit={submit} novalidate aria-labelledby="rf-heading">
	<h3 id="rf-heading">
		{isEdit ? 'Edit current review' : form.isFirstReview ? 'Add first review' : 'Add review'}
	</h3>
	<p class="intent">
		{#if isEdit}
			<strong>Correction.</strong> This changes the current review in place. Its identity and creation
			time are kept; older reviews are never edited.
		{:else}
			<strong>New review.</strong> This adds a record to the history of {symbol}. Nothing recorded
			earlier is changed.
		{/if}
	</p>

	{#if form.convertedToAppend}
		<p class="status status-warning" role="status">
			The review you were correcting is no longer the current review. Your text was kept and will be
			saved as a <strong>new review</strong> if you save.
		</p>
	{/if}

	{#if form.rebaseRequired}
		<div class="banner" role="status">
			<p>
				This research changed while you were editing. Your draft is unchanged. Review the current
				data above, then continue.
			</p>
			<button type="button" class="btn btn-compact" onclick={onRebase}
				>Continue with current data</button
			>
		</div>
	{:else if form.requiresReload}
		<div class="banner banner-error" role="alert">
			<p>
				{form.operation?.message ?? 'Reload the current data before saving again.'} Your draft is kept.
			</p>
			<button type="button" class="btn btn-compact" onclick={onReload} disabled={form.reloading}
				>Reload current data</button
			>
		</div>
	{/if}

	{#if form.abandonedPreviousAttempt}
		<p class="status status-warning" role="status">
			The earlier attempt may nevertheless have been saved. Check the current data above before
			saving again.
		</p>
	{/if}

	{#if saving}
		<p class="status" role="status">Saving…</p>
	{:else if ambiguous}
		<div class="banner banner-error" role="alert">
			<p>{form.operation?.message}</p>
			<p>
				Retrying sends exactly the same review again and cannot create a duplicate. If you discard
				this attempt, it may still have been saved.
			</p>
			<div class="banner-actions">
				<button type="button" class="btn btn-primary btn-compact" onclick={onRetrySave}
					>Retry save</button
				>
				<button type="button" class="btn btn-compact" onclick={onAbandonSave}
					>Discard this attempt and check current data</button
				>
			</div>
		</div>
	{:else if form.operation?.status === 'rejected' && form.operation.message}
		<p class="status status-error" role="alert">{form.operation.message}</p>
	{:else if form.operation?.status === 'conflict' && !form.requiresReload && form.operation.message}
		<p class="status status-error" role="alert">{form.operation.message}</p>
	{/if}

	{#if error('form')}
		<p class="status status-error" role="alert">{error('form')}</p>
	{/if}

	<fieldset class="fields" disabled={form.locked}>
		<legend class="sr-only">Review fields</legend>

		<div class="field">
			<label for="rf-reviewedAt">Review date</label>
			<input
				id="rf-reviewedAt"
				class="field-input"
				type="date"
				min="1900-01-01"
				max="2100-12-31"
				value={values.reviewedAt}
				bind:this={dateInput}
				aria-invalid={error('reviewedAt') ? 'true' : undefined}
				aria-describedby={describedBy(
					'reviewedAt',
					...(form.dateAdvisory ? ['rf-date-advisory'] : [])
				)}
				oninput={(event) => onChange({ reviewedAt: event.currentTarget.value })}
			/>
			{#if error('reviewedAt')}
				<p class="field-error" id="rf-reviewedAt-error">{error('reviewedAt')}</p>
			{/if}
			{#if form.dateAdvisory}
				<p class="hint hint-warning" id="rf-date-advisory">{form.dateAdvisory}</p>
			{/if}
		</div>

		<div class="field">
			<label for="rf-reviewType">Review type</label>
			<select
				id="rf-reviewType"
				class="field-input"
				value={values.reviewType}
				onchange={(event) =>
					onChange({ reviewType: event.currentTarget.value as ReviewFormValues['reviewType'] })}
			>
				<option value="EARNINGS">Earnings review</option>
				<option value="EVENT_DRIVEN">Event-driven review</option>
			</select>
		</div>

		<fieldset
			class="field group"
			aria-describedby={describedBy('reportingPeriod', 'rf-period-hint')}
		>
			<legend>
				Reporting period
				{#if values.reviewType === 'EARNINGS'}<span class="required">(required)</span>{:else}<span
						class="optional">(optional)</span
					>{/if}
			</legend>
			<div class="inline">
				<div>
					<label for="rf-fiscalYear">Fiscal year</label>
					<input
						id="rf-fiscalYear"
						class="field-input year"
						type="text"
						inputmode="numeric"
						maxlength="4"
						autocomplete="off"
						value={values.fiscalYear}
						aria-invalid={error('reportingPeriod') ? 'true' : undefined}
						oninput={(event) => onChange({ fiscalYear: event.currentTarget.value })}
					/>
				</div>
				<div>
					<label for="rf-period">Period</label>
					<select
						id="rf-period"
						class="field-input"
						value={values.period}
						aria-invalid={error('reportingPeriod') ? 'true' : undefined}
						onchange={(event) =>
							onChange({ period: event.currentTarget.value as ReviewFormValues['period'] })}
					>
						<option value="">Choose…</option>
						{#each FISCAL_PERIOD_LABELS as label (label)}
							<option value={label}>{label}</option>
						{/each}
					</select>
				</div>
			</div>
			<p class="hint" id="rf-period-hint">
				As the company reports it (for example Q3 of fiscal year 2026). It is not derived from the
				review date.
			</p>
			{#if error('reportingPeriod')}
				<p class="field-error" id="rf-reportingPeriod-error">{error('reportingPeriod')}</p>
			{/if}
		</fieldset>

		<div class="field">
			<label for="rf-thesisStatus">Thesis status</label>
			<select
				id="rf-thesisStatus"
				class="field-input"
				value={values.thesisStatus}
				aria-invalid={error('thesisStatus') ? 'true' : undefined}
				aria-describedby={describedBy('thesisStatus')}
				onchange={(event) =>
					onChange({ thesisStatus: event.currentTarget.value as ReviewFormValues['thesisStatus'] })}
			>
				<option value="">Choose…</option>
				{#each THESIS_STATUSES as status (status)}
					<option value={status}>{THESIS_STATUS_LABELS[status]}</option>
				{/each}
			</select>
			{#if error('thesisStatus')}
				<p class="field-error" id="rf-thesisStatus-error">{error('thesisStatus')}</p>
			{/if}
		</div>

		<div class="field">
			<label for="rf-frequency">Review frequency</label>
			<select
				id="rf-frequency"
				class="field-input"
				value={values.frequency}
				aria-invalid={error('frequency') ? 'true' : undefined}
				aria-describedby={describedBy('frequency', 'rf-frequency-hint')}
				onchange={(event) =>
					onChange({ frequency: event.currentTarget.value as ReviewFormValues['frequency'] })}
			>
				{#if !isEdit}
					<option value="INHERIT">
						{form.isFirstReview ? 'Not set' : 'Keep the previous review’s frequency'}
					</option>
				{/if}
				<option value="NONE">No frequency</option>
				{#each frequencyOptions as option (option.value)}
					<option value={option.value}>{option.label}</option>
				{/each}
			</select>
			<p class="hint" id="rf-frequency-hint">
				{#if isEdit}
					The stored value is shown. Choose “No frequency” to clear it explicitly.
				{:else if form.isFirstReview}
					“Not set” leaves it empty; “No frequency” records that none is wanted.
				{:else}
					Keeping the previous frequency is the default; “No frequency” explicitly clears it.
				{/if}
			</p>
			{#if suggestion && values.frequency !== suggestion}
				<p class="hint">
					Suggested for {THESIS_STATUS_LABELS[
						values.thesisStatus as keyof typeof THESIS_STATUS_LABELS
					]}:
					{REVIEW_FREQUENCY_LABELS[suggestion]}.
					<button
						type="button"
						class="link-button"
						onclick={() => onChange({ frequency: suggestion })}>Use suggestion</button
					>
					Your selection is never changed automatically.
				</p>
			{/if}
			{#if error('frequency')}
				<p class="field-error" id="rf-frequency-error">{error('frequency')}</p>
			{/if}
		</div>

		<fieldset class="field group" aria-describedby={describedBy('override', 'rf-override-hint')}>
			<legend>Next review period</legend>
			<label class="sr-only" for="rf-overrideChoice">Next review period source</label>
			<select
				id="rf-overrideChoice"
				class="field-input"
				value={values.overrideChoice}
				onchange={(event) =>
					onChange({
						overrideChoice: event.currentTarget.value as ReviewFormValues['overrideChoice']
					})}
			>
				{#if !isEdit}
					<option value="DEFAULT">Follow the automatic schedule</option>
				{/if}
				<option value="NONE">
					{isEdit ? 'Automatic (no manual period)' : 'Automatic, clearing any manual period'}
				</option>
				<option value="SET">Set a period manually</option>
			</select>
			{#if values.overrideChoice === 'SET'}
				<div class="inline">
					<div>
						<label for="rf-overrideFiscalYear">Fiscal year</label>
						<input
							id="rf-overrideFiscalYear"
							class="field-input year"
							type="text"
							inputmode="numeric"
							maxlength="4"
							autocomplete="off"
							value={values.overrideFiscalYear}
							aria-invalid={error('override') ? 'true' : undefined}
							oninput={(event) => onChange({ overrideFiscalYear: event.currentTarget.value })}
						/>
					</div>
					<div>
						<label for="rf-overridePeriod">Period</label>
						<select
							id="rf-overridePeriod"
							class="field-input"
							value={values.overridePeriod}
							aria-invalid={error('override') ? 'true' : undefined}
							onchange={(event) =>
								onChange({
									overridePeriod: event.currentTarget.value as ReviewFormValues['overridePeriod']
								})}
						>
							<option value="">Choose…</option>
							{#each FISCAL_PERIOD_LABELS as label (label)}
								<option value={label}>{label}</option>
							{/each}
						</select>
					</div>
				</div>
			{/if}
			<p class="hint" id="rf-override-hint">
				{#if isEdit}
					A manual period replaces the automatic one. It may be earlier than the automatic period;
					you will be warned, not blocked.
				{:else}
					By default an earnings review resets a manual period, and an event-driven review keeps it
					when the frequency is unchanged. A manual period replaces the automatic schedule and may
					be earlier than it; you will be warned, not blocked.
				{/if}
			</p>
			{#if error('override')}
				<p class="field-error" id="rf-override-error">{error('override')}</p>
			{/if}
		</fieldset>

		<div class="field">
			<label for="rf-monitoringFocus"
				>Monitoring focus <span class="optional">(optional)</span></label
			>
			<input
				id="rf-monitoringFocus"
				class="field-input"
				type="text"
				maxlength={MAX_MONITORING_FOCUS_LENGTH}
				autocomplete="off"
				value={values.monitoringFocus}
				aria-invalid={error('monitoringFocus') ? 'true' : undefined}
				aria-describedby={describedBy('monitoringFocus')}
				oninput={(event) => onChange({ monitoringFocus: event.currentTarget.value })}
			/>
			{#if error('monitoringFocus')}
				<p class="field-error" id="rf-monitoringFocus-error">{error('monitoringFocus')}</p>
			{/if}
		</div>

		<div class="field">
			<label for="rf-comment">Comment <span class="optional">(optional)</span></label>
			<textarea
				id="rf-comment"
				class="field-input"
				rows="4"
				maxlength={MAX_REVIEW_COMMENT_LENGTH}
				value={values.comment}
				aria-invalid={error('comment') ? 'true' : undefined}
				aria-describedby={describedBy('comment', 'rf-comment-count')}
				oninput={(event) => onChange({ comment: event.currentTarget.value })}></textarea>
			<p class="hint" id="rf-comment-count">
				{values.comment.length} / {MAX_REVIEW_COMMENT_LENGTH.toLocaleString('en')} characters. Plain text;
				line breaks are kept.
			</p>
			{#if error('comment')}
				<p class="field-error" id="rf-comment-error">{error('comment')}</p>
			{/if}
		</div>

		<div class="field">
			<label for="rf-sourceUrl">Source link <span class="optional">(optional)</span></label>
			<input
				id="rf-sourceUrl"
				class="field-input"
				type="text"
				inputmode="url"
				maxlength={MAX_SOURCE_URL_INPUT_LENGTH}
				autocomplete="off"
				spellcheck="false"
				value={values.sourceUrl}
				aria-invalid={error('sourceUrl') ? 'true' : undefined}
				aria-describedby={describedBy('sourceUrl', 'rf-sourceUrl-hint')}
				oninput={(event) => onChange({ sourceUrl: event.currentTarget.value })}
			/>
			<p class="hint" id="rf-sourceUrl-hint">
				An http or https address. It is stored as text and never opened or fetched by the
				application.
			</p>
			{#if error('sourceUrl')}
				<p class="field-error" id="rf-sourceUrl-error">{error('sourceUrl')}</p>
			{/if}
		</div>
	</fieldset>

	{#if !form.rebaseRequired}
		<ResearchPlanPreview
			preview={form.preview}
			mode={form.mode}
			eventDriven={values.reviewType === 'EVENT_DRIVEN'}
		/>
	{/if}

	{#if isEdit && form.unchanged}
		<p class="hint" role="status">No changes to save: this matches the stored review.</p>
	{/if}

	<div class="actions">
		<button type="submit" class="btn btn-primary" aria-busy={saving} disabled={!form.canSave}>
			{saving ? 'Saving…' : isEdit ? 'Save correction' : 'Save review'}
		</button>
		<button type="button" class="btn" onclick={onCancel} disabled={form.locked}>Cancel</button>
	</div>
</form>

<style>
	.review-form {
		display: grid;
		gap: 0.9rem;
	}

	h3 {
		margin: 0;
		font-size: 1.05rem;
	}

	.intent {
		margin: 0;
		color: var(--color-text-muted);
		font-size: 0.9rem;
	}

	.fields {
		display: grid;
		gap: 0.9rem;
		margin: 0;
		padding: 0;
		border: 0;
		min-width: 0;
	}

	.field {
		display: grid;
		gap: 0.3rem;
		min-width: 0;
	}

	.group {
		margin: 0;
		padding: 0;
		border: 0;
	}

	legend {
		padding: 0;
		font-weight: 600;
	}

	label {
		font-weight: 600;
		font-size: 0.95rem;
	}

	.optional,
	.required {
		color: var(--color-text-muted);
		font-size: 0.85rem;
		font-weight: 400;
	}

	.inline {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem;
		margin-top: 0.3rem;
	}

	.inline > div {
		display: grid;
		gap: 0.25rem;
	}

	.year {
		width: 6rem;
	}

	select.field-input,
	input.field-input,
	textarea.field-input {
		width: 100%;
		max-width: 100%;
	}

	.inline .field-input {
		width: auto;
	}

	.inline .year {
		width: 6rem;
	}

	textarea.field-input {
		resize: vertical;
	}

	.hint {
		margin: 0;
		color: var(--color-text-muted);
		font-size: 0.85rem;
	}

	.hint-warning {
		color: var(--color-warning);
		font-weight: 600;
	}

	.field-error {
		margin: 0;
		color: var(--color-danger);
		font-weight: 600;
		font-size: 0.9rem;
	}

	.link-button {
		padding: 0;
		border: 0;
		background: none;
		color: var(--color-primary);
		font: inherit;
		text-decoration: underline;
		cursor: pointer;
	}

	.banner {
		display: grid;
		gap: 0.5rem;
		padding: 0.7rem 0.9rem;
		border: 1px solid var(--color-border);
		border-left: 3px solid var(--color-warning);
		border-radius: var(--radius);
		background: var(--color-warning-bg);
	}

	.banner p {
		margin: 0;
	}

	.banner-error {
		border-left-color: var(--color-danger);
		background: var(--color-danger-bg);
	}

	.banner-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	/* Save and Cancel stay reachable while the long form scrolls inside the drawer. */
	.actions {
		position: sticky;
		bottom: 0;
		display: flex;
		flex-wrap: wrap;
		gap: 0.6rem;
		padding: 0.6rem 0;
		border-top: 1px solid var(--color-border-subtle);
		background: #fff;
	}
</style>
