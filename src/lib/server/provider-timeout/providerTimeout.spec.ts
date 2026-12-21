import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	ProviderTimeoutError,
	runWithTimeout,
	startDeadline,
	untilAborted
} from './providerTimeout';

afterEach(() => {
	vi.useRealTimers();
});

describe('runWithTimeout', () => {
	it('settles with the work and clears its timer', async () => {
		vi.useFakeTimers();
		await expect(runWithTimeout(1_000, async () => 'done')).resolves.toBe('done');
		expect(vi.getTimerCount()).toBe(0);
	});

	it('aborts the signal handed to the work and rejects with a TimeoutError at the timeout', async () => {
		vi.useFakeTimers();
		let signal: AbortSignal | undefined;
		const pending = runWithTimeout(1_000, (s) => {
			signal = s;
			return new Promise(() => {});
		});
		const assertion = expect(pending).rejects.toBeInstanceOf(ProviderTimeoutError);

		await vi.advanceTimersByTimeAsync(999);
		expect(signal?.aborted).toBe(false);
		await vi.advanceTimersByTimeAsync(1);
		await assertion;
		expect(signal?.aborted).toBe(true);
		expect(vi.getTimerCount()).toBe(0);
	});

	it('aborts early when the outer deadline aborts', async () => {
		vi.useFakeTimers();
		const deadline = startDeadline(100, 'Batch deadline');
		let signal: AbortSignal | undefined;
		const pending = runWithTimeout(
			1_000,
			(s) => {
				signal = s;
				return new Promise(() => {});
			},
			deadline.signal
		);
		const assertion = expect(pending).rejects.toThrow('Batch deadline exceeded 100 ms');

		await vi.advanceTimersByTimeAsync(100);
		await assertion;
		expect(signal?.aborted).toBe(true);
		expect(vi.getTimerCount()).toBe(0);
	});

	it('does not start work once the outer deadline has expired', async () => {
		const controller = new AbortController();
		controller.abort(new ProviderTimeoutError('expired'));
		const work = vi.fn(async () => 'never');

		await expect(runWithTimeout(1_000, work, controller.signal)).rejects.toThrow('expired');
		expect(work).not.toHaveBeenCalled();
	});
});

describe('untilAborted', () => {
	it('does not leave an unhandled rejection when abandoned work fails later', async () => {
		const controller = new AbortController();
		let rejectLater!: (error: unknown) => void;
		const work = new Promise((_, reject) => {
			rejectLater = reject;
		});
		const pending = untilAborted(work, controller.signal);
		controller.abort(new ProviderTimeoutError('stop'));
		await expect(pending).rejects.toThrow('stop');

		const unhandled = vi.fn();
		process.on('unhandledRejection', unhandled);
		rejectLater(new Error('late failure'));
		await new Promise((resolve) => setTimeout(resolve, 0));
		process.off('unhandledRejection', unhandled);
		expect(unhandled).not.toHaveBeenCalled();
	});
});
