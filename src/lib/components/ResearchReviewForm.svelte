<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { FISCAL_PERIOD_LABELS } from '#lib/shared/fiscalPeriod.js';
	import {
		MAX_MONITORING_FOCUS_LENGTH,
		MAX_REASSESSMENT_TRIGGERS_LENGTH,
		MAX_REVIEW_COMMENT_LENGTH,
		THESIS_STATUSES
	} from '#lib/shared/research.js';
	import {
		frequencyChoices,
		overrideChoices,
		overridePatchFor,
		suggestedFrequencyFor,
		type ReviewFormField,
		type ReviewFormValues
	} from '#lib/client/researchDraft.js';
	import type { ResearchFormView } from '#lib/client/researchWorkspace.svelte.js';
	import {
		FISCAL_PERIOD_OPTION_TEXT,
		formatFiscalPeriod,
		nextReviewScheduleLabel,
		notScheduledReason,
		REVIEW_FREQUENCY_LABELS,
		scheduleKindOf,
		THESIS_STATUS_LABELS,
		thesisGlyph
	} from '#lib/client/researchPresentation.js';
	import FiscalYearSelect from '#lib/components/FiscalYearSelect.svelte';
	import ResearchGlyph from '#lib/components/ResearchGlyph.svelte';
	import { automaticPeriodOf } from '#lib/client/researchPlanPreview.js';
	import ResearchPlanPreview from '#lib/components/ResearchPlanPreview.svelte';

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
	let context = $derived(form.context);
	let isEdit = $derived(form.mode === 'edit');
	let saving = $derived(form.operation?.status === 'saving');
	let ambiguous = $derived(form.operation?.status === 'ambiguous');
	let suggestion = $derived(suggestedFrequencyFor(values.thesisStatus));
	let frequencyOptions = $derived(frequencyChoices(context));
	let overrideOptions = $derived(overrideChoices(context, values));
	let automaticPeriod = $derived(automaticPeriodOf(form.preview));
	let ready = $derived(form.preview.kind === 'ready' ? form.preview : undefined);
	let nextPeriod = $derived(ready?.after.nextReviewPeriod);
	let nextSchedule = $derived(scheduleKindOf(ready?.after.nextReviewPeriodSource));
	let eventDriven = $derived(values.reviewType === 'EVENT_DRIVEN');

	// Said only when the actual preview result supports it.
	let standardHandlingResult = $derived(
		ready !== undefined &&
			values.overrideChoice === 'DEFAULT' &&
			context.existingOverride !== undefined
			? ready.after.nextReviewPeriodSource === 'override'
				? 'Result: the existing manual period stays.'
				: 'Result: the automatic schedule is used.'
			: undefined
	);

	let dateInput: HTMLInputElement | undefined = $state();

	onMount(() => {
		dateInput?.focus();
	});

	function error(field: ReviewFormField): string | undefined {
		return form.errors[field];
	}

	/** A control is invalid for its own error or for an error about its whole group. */
	function invalid(...fields: ReviewFormField[]): 'true' | undefined {
		return fields.some((field) => error(field) !== undefined) ? 'true' : undefined;
	}

	function describedBy(fields: ReviewFormField[], ...extra: string[]): string | undefined {
		const ids = [
			...fields.filter((field) => error(field) !== undefined).map((field) => `rf-${field}-error`),
			...extra
		];
		return ids.length > 0 ? ids.join(' ') : undefined;
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		onSave();
		// Move focus to the first control the attempt marked invalid. A radio group is
		// marked as a whole, so its first option receives the focus.
		await tick();
		const marked = document.querySelector<HTMLElement>('.review-form [aria-invalid="true"]');
		const target = marked?.matches('input, select, textarea, button')
			? marked
			: marked?.querySelector<HTMLElement>('input, select, textarea');
		target?.focus();
	}
</script>

<form class="review-form" onsubmit={submit} novalidate aria-labelledby="rf-heading">
	<h3 id="rf-heading">
		{isEdit ? 'Edit current review' : form.isFirstReview ? 'Add first review' : 'Add review'}
	</h3>
	<p class="intent">
		{#if isEdit}
			<strong>Correction.</strong> Changes the current review in place; older reviews are never edited.
		{:else}
			<strong>New review.</strong> Adds a record to the history of {symbol}; earlier records stay as
			they are.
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

		<!-- ============================ Review details ============================ -->
		<section class="section" aria-labelledby="rf-details-heading">
			<h4 id="rf-details-heading">Review details</h4>

			<div class="grid">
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
						aria-invalid={invalid('reviewedAt')}
						aria-describedby={describedBy(
							['reviewedAt'],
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
			</div>
			<p class="hint">
				{#if eventDriven}
					Event-driven: an update between reports. The reporting period is optional and never moves
					the latest reviewed earnings period.
				{:else}
					Earnings: records the period the company reported and updates the latest reviewed earnings
					period.
				{/if}
			</p>

			<fieldset class="group" aria-describedby={describedBy(['reportingPeriod'], 'rf-period-hint')}>
				<legend>
					Reporting period
					{#if !eventDriven}<span class="required">(required)</span>{:else}<span class="optional"
							>(optional)</span
						>{/if}
				</legend>
				<div class="grid pair">
					<div class="field">
						<label for="rf-period">Period</label>
						<select
							id="rf-period"
							class="field-input"
							value={values.period}
							aria-invalid={invalid('period', 'reportingPeriod')}
							aria-describedby={describedBy(['period', 'reportingPeriod'])}
							onchange={(event) =>
								onChange({ period: event.currentTarget.value as ReviewFormValues['period'] })}
						>
							<option value="">Choose…</option>
							{#each FISCAL_PERIOD_LABELS as label (label)}
								<option value={label}>{FISCAL_PERIOD_OPTION_TEXT[label] ?? label}</option>
							{/each}
						</select>
					</div>
					<div class="field">
						<label for="rf-fiscalYear">Fiscal year</label>
						<FiscalYearSelect
							id="rf-fiscalYear"
							value={values.fiscalYear}
							anchor={context.reportingYearAnchor}
							invalid={invalid('fiscalYear', 'reportingPeriod') === 'true'}
							describedBy={describedBy(['fiscalYear', 'reportingPeriod'])}
							onChange={(fiscalYear) => onChange({ fiscalYear })}
						/>
					</div>
				</div>
				<p class="hint" id="rf-period-hint">
					As the company reports it; never derived from the review date.
				</p>
				{#each ['reportingPeriod', 'fiscalYear', 'period'] as const as field (field)}
					{#if error(field)}
						<p class="field-error" id={`rf-${field}-error`}>{error(field)}</p>
					{/if}
				{/each}
			</fieldset>

			<fieldset
				class="group"
				role="radiogroup"
				aria-invalid={invalid('thesisStatus')}
				aria-required="true"
				aria-describedby={describedBy(['thesisStatus'])}
			>
				<legend>Thesis status</legend>
				<div class="choices">
					{#each THESIS_STATUSES as status (status)}
						<label class="choice thesis-{thesisGlyph(status)}">
							<input
								type="radio"
								name="rf-thesisStatus"
								value={status}
								checked={values.thesisStatus === status}
								onchange={() => onChange({ thesisStatus: status })}
							/>
							<ResearchGlyph glyph={thesisGlyph(status)} />
							<span>{THESIS_STATUS_LABELS[status]}</span>
						</label>
					{/each}
				</div>
				{#if error('thesisStatus')}
					<p class="field-error" id="rf-thesisStatus-error">{error('thesisStatus')}</p>
				{/if}
			</fieldset>
		</section>

		<!-- ============================ Review schedule ============================ -->
		<section class="section" aria-labelledby="rf-schedule-heading">
			<h4 id="rf-schedule-heading">Review schedule</h4>

			<fieldset
				class="group"
				role="radiogroup"
				aria-invalid={invalid('frequency')}
				aria-describedby={describedBy(['frequency'], 'rf-frequency-hint')}
			>
				<legend>Review frequency</legend>
				<div class="choices">
					{#each frequencyOptions as option (option.value)}
						<label class="choice">
							<input
								type="radio"
								name="rf-frequency"
								value={option.value}
								checked={values.frequency === option.value}
								onchange={() => onChange({ frequency: option.value })}
							/>
							<span>{option.label}</span>
						</label>
					{/each}
				</div>
				<p class="hint" id="rf-frequency-hint">
					{#if isEdit}
						“No scheduled review” clears the stored frequency.
					{:else if context.existingFrequency === undefined}
						“Not set” leaves it empty; “No scheduled review” records that none is wanted.
					{:else}
						“Keep existing” inherits the current frequency; “No scheduled review” clears it.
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
					</p>
				{/if}
				{#if error('frequency')}
					<p class="field-error" id="rf-frequency-error">{error('frequency')}</p>
				{/if}
			</fieldset>

			<!-- The calculated result of the choices around it. -->
			<div
				class="next-period schedule-{ready ? nextSchedule : 'pending'}"
				data-testid="form-next-review"
			>
				<p class="next-label">Next review period</p>
				{#if ready}
					{#if nextPeriod}
						<p class="next-value">
							<strong>{formatFiscalPeriod(nextPeriod)}</strong>
							<span class="next-basis"
								>{nextReviewScheduleLabel(ready.after.nextReviewPeriodSource)}</span
							>
						</p>
					{:else}
						<p class="next-value"><strong>Not scheduled</strong></p>
						<p class="hint">{notScheduledReason(ready.after)}</p>
					{/if}
					{#if ready.overrideWarning}
						<p class="hint hint-warning">{ready.overrideWarning}</p>
					{/if}
				{:else}
					<p class="next-value"><strong>—</strong></p>
					<p class="hint">Complete the required fields to see it.</p>
				{/if}
			</div>

			<fieldset
				class="group"
				role="radiogroup"
				aria-invalid={invalid('override')}
				aria-describedby={describedBy(['override'], 'rf-override-hint')}
			>
				<legend>Schedule source</legend>
				<div class="choices">
					{#each overrideOptions as option (option.value)}
						<label class="choice">
							<input
								type="radio"
								name="rf-override"
								value={option.value}
								checked={values.overrideChoice === option.value}
								onchange={() =>
									onChange(overridePatchFor(option.value, values, context, automaticPeriod))}
							/>
							<span>{option.label}</span>
						</label>
					{/each}
				</div>
				{#if values.overrideChoice === 'SET'}
					<div class="grid pair manual">
						<div class="field">
							<label for="rf-overridePeriod">Manual period</label>
							<select
								id="rf-overridePeriod"
								class="field-input"
								value={values.overridePeriod}
								aria-invalid={invalid('overridePeriod', 'override')}
								aria-describedby={describedBy(['overridePeriod', 'override'])}
								onchange={(event) =>
									onChange({
										overridePeriod: event.currentTarget.value as ReviewFormValues['overridePeriod']
									})}
							>
								<option value="">Choose…</option>
								{#each FISCAL_PERIOD_LABELS as label (label)}
									<option value={label}>{FISCAL_PERIOD_OPTION_TEXT[label] ?? label}</option>
								{/each}
							</select>
						</div>
						<div class="field">
							<label for="rf-overrideFiscalYear">Fiscal year</label>
							<FiscalYearSelect
								id="rf-overrideFiscalYear"
								value={values.overrideFiscalYear}
								anchor={context.overrideYearAnchor}
								invalid={invalid('overrideFiscalYear', 'override') === 'true'}
								describedBy={describedBy(['overrideFiscalYear', 'override'])}
								onChange={(overrideFiscalYear) => onChange({ overrideFiscalYear })}
							/>
						</div>
					</div>
				{/if}
				<p class="hint" id="rf-override-hint">
					{#if standardHandlingResult}
						{standardHandlingResult}
					{/if}
					A manual period replaces the automatic one and may be earlier than it; you will be warned, not
					blocked.
				</p>
				{#each ['override', 'overrideFiscalYear', 'overridePeriod'] as const as field (field)}
					{#if error(field)}
						<p class="field-error" id={`rf-${field}-error`}>{error(field)}</p>
					{/if}
				{/each}
			</fieldset>
		</section>

		<!-- ============================ Research notes ============================ -->
		<section class="section" aria-labelledby="rf-notes-heading">
			<h4 id="rf-notes-heading">Research notes</h4>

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
					placeholder="What to watch until the next review"
					value={values.monitoringFocus}
					aria-invalid={invalid('monitoringFocus')}
					aria-describedby={describedBy(['monitoringFocus'])}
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
					placeholder="Plain text; line breaks are kept"
					value={values.comment}
					aria-invalid={invalid('comment')}
					aria-describedby={describedBy(['comment'], 'rf-comment-count')}
					oninput={(event) => onChange({ comment: event.currentTarget.value })}></textarea>
				<p class="hint" id="rf-comment-count">
					{values.comment.length} / {MAX_REVIEW_COMMENT_LENGTH.toLocaleString('en')} characters
				</p>
				{#if error('comment')}
					<p class="field-error" id="rf-comment-error">{error('comment')}</p>
				{/if}
			</div>

			<div class="field">
				<label for="rf-reassessmentTriggers"
					>Event-driven reassessment triggers <span class="optional">(optional)</span></label
				>
				<textarea
					id="rf-reassessmentTriggers"
					class="field-input"
					rows="4"
					maxlength={MAX_REASSESSMENT_TRIGGERS_LENGTH}
					placeholder="Specify material developments that would trigger an unscheduled fundamental review."
					value={values.reassessmentTriggers}
					aria-invalid={invalid('reassessmentTriggers')}
					aria-describedby={describedBy(['reassessmentTriggers'], 'rf-reassessmentTriggers-count')}
					oninput={(event) => onChange({ reassessmentTriggers: event.currentTarget.value })}
				></textarea>
				<p class="hint" id="rf-reassessmentTriggers-count">
					{values.reassessmentTriggers.length} / {MAX_REASSESSMENT_TRIGGERS_LENGTH.toLocaleString(
						'en'
					)} characters
				</p>
				{#if error('reassessmentTriggers')}
					<p class="field-error" id="rf-reassessmentTriggers-error">
						{error('reassessmentTriggers')}
					</p>
				{/if}
			</div>
		</section>
	</fieldset>

	{#if !form.rebaseRequired}
		<ResearchPlanPreview preview={form.preview} mode={form.mode} {eventDriven} />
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
	/* The drawer's width, not the viewport's, decides between one and two columns. */
	.review-form {
		container-type: inline-size;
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
		gap: 1.25rem;
		margin: 0;
		padding: 0;
		border: 0;
		min-width: 0;
	}

	.section {
		display: grid;
		gap: 0.8rem;
		min-width: 0;
		padding-top: 0.9rem;
		border-top: 1px solid var(--color-border-subtle);
	}

	h4 {
		margin: 0;
		font-size: 0.95rem;
	}

	.grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.7rem 0.9rem;
	}

	.manual {
		margin-top: 0.5rem;
	}

	.field {
		display: grid;
		align-content: start;
		gap: 0.3rem;
		min-width: 0;
	}

	.group {
		display: grid;
		gap: 0.4rem;
		min-width: 0;
		margin: 0;
		padding: 0;
		border: 0;
	}

	legend {
		padding: 0;
		margin-bottom: 0.3rem;
		font-weight: 600;
		font-size: 0.95rem;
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

	/* Keep a focused control clear of the sticky action bar. */
	.field-input,
	input[type='radio'] {
		scroll-margin-block: 1rem 5rem;
	}

	select.field-input,
	input.field-input,
	textarea.field-input {
		width: 100%;
		max-width: 100%;
	}

	textarea.field-input {
		resize: vertical;
	}

	/* Compact radio options: one wrapping row, each a comfortable target. */
	.choices {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem 0.5rem;
	}

	.choice {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		min-height: 2.25rem;
		padding: 0.2rem 0.7rem 0.2rem 0.55rem;
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
		background: #fff;
		font-weight: 500;
		cursor: pointer;
	}

	.choice:has(input:checked) {
		border-color: var(--color-primary);
		background: #f2f7fd;
		font-weight: 600;
	}

	.choice:has(input:focus-visible) {
		outline: 2px solid var(--color-primary);
		outline-offset: 1px;
	}

	.choice input {
		margin: 0;
	}

	.thesis-intact {
		color: var(--color-thesis-intact);
	}

	.thesis-observation {
		color: var(--color-thesis-observation);
	}

	.thesis-risk {
		color: var(--color-thesis-risk);
	}

	.choice span {
		color: var(--color-text);
	}

	.next-period {
		padding: 0.6rem 0.85rem;
		border: 1px solid var(--color-border);
		border-left: 4px solid var(--color-thesis-intact);
		border-radius: var(--radius);
		background: #f6faf9;
	}

	.next-period.schedule-manual {
		border-left-color: var(--color-thesis-observation);
	}

	.next-period.schedule-not-scheduled,
	.next-period.schedule-pending {
		border-left-color: var(--color-thesis-muted);
		background: #fafbfc;
	}

	.next-period p {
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
		font-size: 1.25rem;
	}

	.next-basis {
		font-weight: 600;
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

	/* Save and Cancel stay reachable while the long form scrolls inside the drawer. The bar is
	   the last element of the form, so at the end of the scroll nothing is hidden behind it. It
	   reaches over the scroll area's padding (negative inset and margins) so scrolled content
	   never shows around it. */
	.actions {
		position: sticky;
		bottom: -1rem;
		z-index: 1;
		display: flex;
		flex-wrap: wrap;
		gap: 0.6rem;
		margin-inline: -1rem;
		padding: 0.6rem 1rem 1.6rem;
		border-top: 1px solid var(--color-border-subtle);
		background: #fff;
	}

	@container (max-width: 26rem) {
		.grid:not(.pair) {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
