<script lang="ts">
	import { onMount } from 'svelte';

	interface Props {
		title: string;
		description: string;
		/** The destructive action, e.g. "Delete watchlist". */
		confirmLabel: string;
		/** The safe action; it has the initial focus. */
		cancelLabel: string;
		onConfirm: () => void;
		onCancel: () => void;
	}

	let { title, description, confirmLabel, cancelLabel, onConfirm, onCancel }: Props = $props();

	const id = $props.id();

	let dialog: HTMLDialogElement | undefined = $state();
	let cancelButton: HTMLButtonElement | undefined = $state();
	let confirmButton: HTMLButtonElement | undefined = $state();

	// Application-owned confirmation of a destructive action (TASK-075). It replaces
	// `window.confirm`, whose keyboard behaviour is the platform's: on macOS, Return activates
	// the default OK button even while Cancel is focused. Here Enter and Space activate the
	// focused button on every platform. The component is mounted only while a confirmation is
	// pending and settles exactly once. Only the destructive button confirms; Escape, the
	// backdrop, the safe button and any other close cancel.
	let settled = false;
	let initiator: HTMLElement | null = null;

	onMount(() => {
		initiator = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		dialog?.showModal();
		cancelButton?.focus();
	});

	function settle(confirmed: boolean) {
		if (settled) {
			return;
		}
		settled = true;
		if (dialog?.open) {
			dialog.close();
		}
		// Back to the control that asked, before the outcome runs, so the outcome (or its
		// caller) can move focus on if that control goes away.
		if (initiator?.isConnected) {
			initiator.focus();
		}
		if (confirmed) {
			onConfirm();
		} else {
			onCancel();
		}
	}

	function handleKeydown(event: KeyboardEvent) {
		// A held Enter or Space that opened the dialog auto-repeats into it: repeated key
		// events never activate a button here.
		if (event.repeat && (event.key === 'Enter' || event.key === ' ')) {
			event.preventDefault();
			return;
		}
		// Tab and Shift+Tab always alternate between the two buttons. Every Tab is handled here,
		// not only at the ends: where the platform does not tab to buttons (macOS without full
		// keyboard access, as in Safari and WebKit), a native Tab would leave the modal.
		if (event.key === 'Tab' && cancelButton && confirmButton) {
			event.preventDefault();
			(document.activeElement === cancelButton ? confirmButton : cancelButton).focus();
		}
	}

	function handleBackdropClick(event: MouseEvent) {
		if (event.target === dialog) {
			settle(false);
		}
	}
</script>

<dialog
	bind:this={dialog}
	class="confirm-dialog"
	role="alertdialog"
	aria-labelledby="{id}-title"
	aria-describedby="{id}-description"
	onclose={() => settle(false)}
	onkeydown={handleKeydown}
	onclick={handleBackdropClick}
>
	<div class="panel">
		<h2 id="{id}-title">{title}</h2>
		<p id="{id}-description">{description}</p>
		<div class="actions">
			<button type="button" class="btn" bind:this={cancelButton} onclick={() => settle(false)}
				>{cancelLabel}</button
			>
			<button
				type="button"
				class="btn btn-destructive"
				bind:this={confirmButton}
				onclick={() => settle(true)}>{confirmLabel}</button
			>
		</div>
	</div>
</dialog>

<style>
	.confirm-dialog {
		width: min(26rem, calc(100% - 2rem));
		max-width: none;
		padding: 0;
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
		background: #fff;
		color: inherit;
		box-shadow: 0 8px 24px rgb(0 0 0 / 0.2);
	}

	.confirm-dialog::backdrop {
		background: rgb(20 24 31 / 0.45);
	}

	.panel {
		padding: 1.1rem 1.25rem 1.25rem;
	}

	h2 {
		margin: 0 0 0.5rem;
		font-size: 1.15rem;
		font-weight: 700;
		overflow-wrap: anywhere;
	}

	p {
		margin: 0 0 1.1rem;
		color: var(--color-text-muted);
		overflow-wrap: anywhere;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: 0.6rem;
	}
</style>
