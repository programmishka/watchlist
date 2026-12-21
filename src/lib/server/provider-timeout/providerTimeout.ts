/**
 * Timeout and deadline handling for outbound provider requests (TASK-074).
 * Provider-neutral: adapters hand the signal to their transport (`fetch`, or a
 * library that forwards it to `fetch`), so expiry cancels the actual request,
 * and additionally stop waiting on any work the signal does not reach.
 */

/** Abort reason of an expired request timeout or deadline. */
export class ProviderTimeoutError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'TimeoutError';
	}
}

/**
 * Settles like `promise`, or rejects with the signal's reason as soon as it
 * aborts, so work that ignores the signal cannot hold the caller.
 */
export function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
	// An abandoned promise may still reject later; that must not surface as unhandled.
	promise.catch(() => {});
	if (signal.aborted) {
		return Promise.reject(signal.reason);
	}
	return new Promise<T>((resolve, reject) => {
		const onAbort = () => reject(signal.reason);
		signal.addEventListener('abort', onAbort, { once: true });
		promise.then(
			(value) => {
				signal.removeEventListener('abort', onAbort);
				resolve(value);
			},
			(error: unknown) => {
				signal.removeEventListener('abort', onAbort);
				reject(error);
			}
		);
	});
}

export interface Deadline {
	readonly signal: AbortSignal;
	/** Releases the timer; call when the guarded work has finished. */
	clear(): void;
}

/** A signal that aborts with `ProviderTimeoutError` after `ms`. */
export function startDeadline(ms: number, description: string): Deadline {
	const controller = new AbortController();
	const timer = setTimeout(
		() => controller.abort(new ProviderTimeoutError(`${description} exceeded ${ms} ms`)),
		ms
	);
	return { signal: controller.signal, clear: () => clearTimeout(timer) };
}

/**
 * Runs `run` with a signal that aborts after `timeoutMs` or as soon as the
 * optional outer `deadline` aborts, whichever comes first, and rejects with the
 * abort reason at that moment.
 */
export async function runWithTimeout<T>(
	timeoutMs: number,
	run: (signal: AbortSignal) => Promise<T>,
	deadline?: AbortSignal
): Promise<T> {
	const timeout = startDeadline(timeoutMs, 'Request timeout');
	const controller = new AbortController();
	const forward = (source: AbortSignal) => () => controller.abort(source.reason);
	const onTimeout = forward(timeout.signal);
	const onDeadline = deadline ? forward(deadline) : undefined;
	timeout.signal.addEventListener('abort', onTimeout, { once: true });
	if (deadline && onDeadline) {
		if (deadline.aborted) {
			onDeadline();
		} else {
			deadline.addEventListener('abort', onDeadline, { once: true });
		}
	}
	try {
		if (controller.signal.aborted) {
			throw controller.signal.reason;
		}
		return await untilAborted(run(controller.signal), controller.signal);
	} finally {
		timeout.clear();
		timeout.signal.removeEventListener('abort', onTimeout);
		if (deadline && onDeadline) {
			deadline.removeEventListener('abort', onDeadline);
		}
	}
}
