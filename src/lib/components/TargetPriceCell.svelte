<script lang="ts">
	import { parseTargetPriceInput } from '#lib/client/targetPriceInput.js';
	import { formatEditableNumber } from '#lib/client/format.js';
	import { TARGET_PRICE_INPUT_MAX_LENGTH } from '#lib/shared/targetPrice.js';

	export type TargetPriceSaveResult =
		{ ok: true; warningMessage?: string } | { ok: false; message: string };

	interface Props {
		symbol: string;
		targetPrice?: number;
		busy?: boolean;
		onSave: (symbol: string, targetPrice: number) => Promise<TargetPriceSaveResult>;
		onClear: (symbol: string) => Promise<TargetPriceSaveResult>;
	}

	let { symbol, targetPrice, busy = false, onSave, onClear }: Props = $props();

	// Locale-aware editable formatting (TASK-046): the same decimal-separator
	// policy as the display formatters, not a hardcoded separator, and never
	// rounds a stored value with more than two decimal places (TASK-038).
	function formatForInput(value: number | undefined): string {
		return formatEditableNumber(value);
	}

	let inputValue = $state('');
	let committedValue = $state<number | undefined>(undefined);
	let saving = $state(false);
	let errorMessage = $state<string | undefined>(undefined);
	let warningMessage = $state<string | undefined>(undefined);

	// Resyncs local editable state (including on mount) when the
	// server-confirmed value changes, e.g. after this row's own successful
	// save (TASK-021 §22).
	$effect(() => {
		inputValue = formatForInput(targetPrice);
		committedValue = targetPrice;
	});

	let feedbackId = $derived(`target-price-feedback-${symbol}`);
	let hintId = $derived(`target-price-hint-${symbol}`);
	let feedback = $derived(errorMessage ?? warningMessage);
	// The clearing instruction is only relevant while a value is committed.
	let describedBy = $derived(
		[feedback ? feedbackId : undefined, committedValue !== undefined ? hintId : undefined]
			.filter((id) => id !== undefined)
			.join(' ') || undefined
	);

	async function commit() {
		if (saving) {
			return;
		}

		if (inputValue === formatForInput(committedValue)) {
			// Unmodified from the last canonical/server-confirmed text: a pure
			// no-op, even for a representability edge case (TASK-046 follow-up
			// §5) where that canonical text itself cannot be parsed back
			// exactly (e.g. an extremely small Target Price still shown in
			// scientific notation) — merely focusing and leaving the field must
			// never produce a spurious validation error or mutation.
			return;
		}

		const parsed = parseTargetPriceInput(inputValue);
		if (parsed === undefined) {
			// Whitespace-only text counts as empty, as in `parseTargetPriceInput`.
			const isEmpty = inputValue.trim().length === 0;
			if (isEmpty && committedValue === undefined) {
				// Started and remains empty: nothing was entered, so there is nothing to validate.
				return;
			}
			if (isEmpty) {
				// Emptying a committed value and committing it explicitly clears the
				// Target Price (TASK-068). Invalid non-empty text, including zero,
				// stays a validation error below and never clears.
				await submit(() => onClear(symbol));
				return;
			}
			errorMessage = 'Enter a target price greater than 0, e.g. 200 or 200,5.';
			warningMessage = undefined;
			return;
		}

		if (parsed === committedValue) {
			errorMessage = undefined;
			warningMessage = undefined;
			return;
		}

		await submit(() => onSave(symbol, parsed));
	}

	// One mutation at a time per cell: `saving` (checked at the top of `commit`)
	// and the disabled input keep Enter followed by blur from sending twice.
	async function submit(mutation: () => Promise<TargetPriceSaveResult>) {
		errorMessage = undefined;
		warningMessage = undefined;
		saving = true;
		try {
			const result = await mutation();
			if (result.ok) {
				warningMessage = result.warningMessage;
			} else {
				errorMessage = result.message;
			}
		} finally {
			saving = false;
		}
	}

	function handleKeydown(event: KeyboardEvent) {
		if (event.key === 'Enter') {
			event.preventDefault();
			(event.currentTarget as HTMLInputElement).blur();
		} else if (event.key === 'Escape') {
			// Discards the draft without a request; the next blur sees an unchanged value.
			event.preventDefault();
			inputValue = formatForInput(committedValue);
			errorMessage = undefined;
		}
	}
</script>

<input
	type="text"
	inputmode="decimal"
	class="target-price-input"
	maxlength={TARGET_PRICE_INPUT_MAX_LENGTH}
	aria-label={`Target price for ${symbol}`}
	aria-invalid={errorMessage !== undefined}
	aria-describedby={describedBy}
	aria-busy={saving}
	disabled={busy || saving}
	bind:value={inputValue}
	onblur={commit}
	onkeydown={handleKeydown}
/>
{#if committedValue !== undefined}
	<span id={hintId} class="sr-only"
		>To clear the target price, delete the value and press Enter.</span
	>
{/if}
{#if errorMessage}
	<p id={feedbackId} class="target-price-feedback error" role="alert">{errorMessage}</p>
{:else if warningMessage}
	<p id={feedbackId} class="target-price-feedback warning" role="status">{warningMessage}</p>
{/if}

<style>
	.target-price-input {
		width: 6rem;
		max-width: 100%;
		min-height: 2.25rem;
		padding: 0.35rem 0.4rem;
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
		font: inherit;
		text-align: right;
	}

	.target-price-input[aria-invalid='true'] {
		border-color: var(--color-danger);
		background: var(--color-danger-bg);
	}

	.target-price-input:disabled {
		cursor: default;
		opacity: 0.6;
	}

	.target-price-feedback {
		margin: 0.25rem 0 0;
		white-space: normal;
		text-align: left;
		font-size: 0.8rem;
		max-width: 12rem;
		font-weight: 600;
	}

	.target-price-feedback.error {
		color: var(--color-danger);
	}

	.target-price-feedback.warning {
		color: var(--color-warning);
	}
</style>
