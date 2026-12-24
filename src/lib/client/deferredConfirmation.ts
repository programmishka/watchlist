/**
 * Turns a synchronous "ask the user" callback into an application-owned, asynchronous
 * confirmation dialog (TASK-075).
 *
 * The Research workspace asks `confirm(message)` synchronously before it discards a dirty draft
 * and expects `true` to proceed. A dialog rendered by the page cannot answer synchronously, so:
 *
 * 1. A user action is run through `guard(action)`. If the action asks, `ask` declines (`false`),
 *    so the action leaves everything unchanged, and a pending request is published.
 * 2. Only the request's `confirm()` re-runs the **same** action with a one-shot approval: the next
 *    `ask` returns `true`. The action re-checks its own guards when it runs again.
 * 3. `cancel()`, or never answering, runs nothing.
 *
 * Each request settles once; later `confirm`/`cancel` calls are ignored, so a double activation
 * cannot repeat the destructive action. An `ask` outside a guarded action is declined and raises
 * no request: nothing is discarded without a dialog the user answered.
 */
export interface PendingConfirmation {
	readonly message: string;
	confirm(): void;
	cancel(): void;
}

export interface DeferredConfirmation {
	/** The synchronous callback handed to the code that asks. */
	readonly ask: (message: string) => boolean;
	/** Wraps a user action so that an `ask` during it publishes a pending request. */
	readonly guard: <A extends unknown[], R>(action: (...args: A) => R) => (...args: A) => R;
}

export function createDeferredConfirmation(
	onRequest: (pending: PendingConfirmation | undefined) => void
): DeferredConfirmation {
	let approved = false;
	let guarding = false;
	let requestedMessage: string | undefined;

	const ask = (message: string): boolean => {
		if (approved) {
			approved = false;
			return true;
		}
		if (guarding && requestedMessage === undefined) {
			requestedMessage = message;
		}
		return false;
	};

	const run = <A extends unknown[], R>(action: (...args: A) => R, args: A, approve: boolean): R => {
		const outerGuarding = guarding;
		guarding = true;
		requestedMessage = undefined;
		approved = approve;
		let result: R;
		let message: string | undefined;
		try {
			result = action(...args);
			message = requestedMessage;
		} finally {
			requestedMessage = undefined;
			approved = false;
			guarding = outerGuarding;
		}
		// Only an action that completed normally can be offered again.
		if (message !== undefined) {
			publish(message, action, args);
		}
		return result;
	};

	const publish = <A extends unknown[], R>(
		message: string,
		action: (...args: A) => R,
		args: A
	): void => {
		let settled = false;
		onRequest({
			message,
			confirm: () => {
				if (settled) {
					return;
				}
				settled = true;
				onRequest(undefined);
				run(action, args, true);
			},
			cancel: () => {
				if (settled) {
					return;
				}
				settled = true;
				onRequest(undefined);
			}
		});
	};

	return {
		ask,
		guard:
			(action) =>
			(...args) =>
				run(action, args, false)
	};
}
