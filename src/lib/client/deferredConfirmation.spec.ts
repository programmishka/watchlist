import { describe, expect, it, vi } from 'vitest';
import { createDeferredConfirmation, type PendingConfirmation } from './deferredConfirmation';

function setup() {
	const requests: (PendingConfirmation | undefined)[] = [];
	const confirmation = createDeferredConfirmation((pending) => requests.push(pending));
	const latest = () => requests[requests.length - 1];
	return { confirmation, requests, latest };
}

/** A stand-in for a workspace action guarded by a synchronous discard question. */
function discardingAction(ask: (message: string) => boolean, dirty: () => boolean) {
	const discarded: string[] = [];
	const action = vi.fn((target: string): boolean => {
		if (dirty() && !ask('Discard your unsaved review?')) {
			return false;
		}
		discarded.push(target);
		return true;
	});
	return { action, discarded };
}

describe('createDeferredConfirmation', () => {
	it('declines the first question, publishes a request and changes nothing', () => {
		const { confirmation, latest } = setup();
		const { action, discarded } = discardingAction(confirmation.ask, () => true);

		expect(confirmation.guard(action)('history')).toBe(false);

		expect(discarded).toEqual([]);
		expect(latest()?.message).toBe('Discard your unsaved review?');
	});

	it('re-runs the same action with its arguments exactly once after confirmation', () => {
		const { confirmation, latest, requests } = setup();
		const { action, discarded } = discardingAction(confirmation.ask, () => true);

		confirmation.guard(action)('history');
		const pending = latest()!;
		pending.confirm();
		pending.confirm();
		pending.cancel();

		expect(discarded).toEqual(['history']);
		expect(action).toHaveBeenCalledTimes(2);
		expect(action).toHaveBeenLastCalledWith('history');
		// Published once, cleared once; the repeated confirm and cancel did nothing.
		expect(requests.map((request) => request?.message)).toEqual([
			'Discard your unsaved review?',
			undefined
		]);
	});

	it('cancellation runs nothing and a later confirm of the settled request is ignored', () => {
		const { confirmation, latest } = setup();
		const { action, discarded } = discardingAction(confirmation.ask, () => true);

		confirmation.guard(action)('close');
		const pending = latest()!;
		pending.cancel();
		pending.confirm();

		expect(latest()).toBeUndefined();
		expect(discarded).toEqual([]);
		expect(action).toHaveBeenCalledTimes(1);
	});

	it('a clean action runs directly without a request', () => {
		const { confirmation, requests } = setup();
		const { action, discarded } = discardingAction(confirmation.ask, () => false);

		expect(confirmation.guard(action)('close')).toBe(true);

		expect(discarded).toEqual(['close']);
		expect(requests).toEqual([]);
	});

	it('the approval is consumed by one question and never leaks into a later action', () => {
		const { confirmation, latest } = setup();
		let dirty = true;
		const { action, discarded } = discardingAction(confirmation.ask, () => dirty);

		confirmation.guard(action)('first');
		dirty = false;
		latest()!.confirm(); // the re-run no longer asks: the approval stays unused
		dirty = true;

		expect(confirmation.guard(action)('second')).toBe(false);
		expect(discarded).toEqual(['first']);
		expect(latest()?.message).toBe('Discard your unsaved review?');
	});

	it('a re-run that asks a second time publishes a new request instead of proceeding', () => {
		const { confirmation, latest } = setup();
		const asked: boolean[] = [];
		const action = () => {
			asked.push(confirmation.ask('first'));
			asked.push(confirmation.ask('second'));
		};

		confirmation.guard(action)();
		latest()!.confirm();

		expect(asked).toEqual([false, false, true, false]);
		expect(latest()?.message).toBe('second');
	});

	it('declines a question asked outside a guarded action without publishing a request', () => {
		const { confirmation, requests } = setup();

		expect(confirmation.ask('Discard your unsaved review?')).toBe(false);
		expect(requests).toEqual([]);
	});

	it('publishes no request when the guarded action throws after asking', () => {
		const { confirmation, requests } = setup();
		const action = () => {
			confirmation.ask('Discard your unsaved review?');
			throw new Error('boom');
		};

		expect(() => confirmation.guard(action)()).toThrow('boom');
		expect(requests).toEqual([]);
		// The failed run left no approval or pending question behind.
		expect(confirmation.ask('Discard your unsaved review?')).toBe(false);
		expect(requests).toEqual([]);
	});
});
