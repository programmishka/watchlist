<script lang="ts">
	import { fiscalYearChoices, parseFiscalYearText } from '#lib/client/researchFiscalYears.js';

	interface Props {
		id: string;
		/** The year as the draft holds it: `''` (unset) or four digits. */
		value: string;
		/** Centre of the convenient window (a suggestion, never a selection). */
		anchor: number;
		invalid?: boolean;
		describedBy?: string;
		onChange: (value: string) => void;
	}

	let { id, value, anchor, invalid = false, describedBy, onChange }: Props = $props();

	let choices = $derived(fiscalYearChoices(anchor));
	// A value the domain would reject cannot come from this control, but a draft must never be
	// silently emptied: show it as an extra, clearly marked option instead.
	let unlisted = $derived(value !== '' && parseFiscalYearText(value) === undefined);
</script>

<!--
	A bounded native <select>: every year the shared domain accepts is reachable,
	with the years around the anchor first. Nothing is pre-selected; an unset
	optional period stays unset.
-->
<select
	{id}
	class="field-input year"
	{value}
	aria-invalid={invalid ? 'true' : undefined}
	aria-describedby={describedBy}
	onchange={(event) => onChange(event.currentTarget.value)}
>
	<option value="">Choose…</option>
	{#if unlisted}
		<option {value}>{value} (not a valid year)</option>
	{/if}
	{#each choices.nearby as year (year)}
		<option value={String(year)}>{year}</option>
	{/each}
	{#if choices.earlier.length > 0}
		<optgroup label="Earlier years">
			{#each choices.earlier as year (year)}
				<option value={String(year)}>{year}</option>
			{/each}
		</optgroup>
	{/if}
	{#if choices.later.length > 0}
		<optgroup label="Later years">
			{#each choices.later as year (year)}
				<option value={String(year)}>{year}</option>
			{/each}
		</optgroup>
	{/if}
</select>
