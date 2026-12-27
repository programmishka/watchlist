import { describe, expect, it } from 'vitest';
import {
	checkEventOrigin,
	ciGateSucceeded,
	isSuperseded,
	selectCiRun,
	waitForSuccessfulCi
} from './ciEligibility.mjs';

const SHA = 'c'.repeat(40);

function run(overrides: Record<string, unknown> = {}) {
	return {
		id: 1,
		head_sha: SHA,
		event: 'push',
		head_branch: 'main',
		path: '.github/workflows/ci.yml',
		status: 'completed',
		conclusion: 'success',
		created_at: '2026-12-26T10:00:00Z',
		...overrides
	};
}

const GATE = [{ name: 'CI Gate', status: 'completed', conclusion: 'success' }];

describe('event origin', () => {
	const origin = {
		eventName: 'push',
		ref: 'refs/heads/main',
		sha: SHA
	};

	it('accepts a push or manual dispatch on main with a full SHA', () => {
		expect(checkEventOrigin(origin).ok).toBe(true);
		expect(checkEventOrigin({ ...origin, eventName: 'workflow_dispatch' }).ok).toBe(true);
	});

	it.each([
		{ eventName: 'pull_request' },
		{ eventName: 'pull_request_target' },
		{ eventName: 'workflow_run' },
		{ ref: 'refs/heads/develop' },
		{ ref: 'refs/pull/7/merge' },
		{ sha: 'abc' }
	])('refuses %o', (override) => {
		expect(checkEventOrigin({ ...origin, ...override }).ok).toBe(false);
	});
});

describe('CI run of the exact commit', () => {
	it('ignores runs of other commits, events, branches and workflows', () => {
		expect(
			selectCiRun({
				sha: SHA,
				runs: [
					run({ head_sha: 'd'.repeat(40) }),
					run({ event: 'pull_request' }),
					run({ head_branch: 'develop' }),
					run({ path: '.github/workflows/other.yml' })
				]
			}).state
		).toBe('missing');
	});

	it('uses the most recent run of the commit', () => {
		const selection = selectCiRun({
			sha: SHA,
			runs: [
				run({ id: 1, conclusion: 'success', created_at: '2026-12-26T10:00:00Z' }),
				run({ id: 2, conclusion: 'failure', created_at: '2026-12-26T11:00:00Z' })
			]
		});
		expect(selection).toMatchObject({ state: 'failed', run: { id: 2 } });
	});

	it('requires exactly one successful CI Gate job', () => {
		expect(ciGateSucceeded(GATE)).toBe(true);
		expect(ciGateSucceeded([])).toBe(false);
		expect(ciGateSucceeded([{ name: 'CI Gate', status: 'completed', conclusion: 'skipped' }])).toBe(
			false
		);
		expect(ciGateSucceeded([...GATE, ...GATE])).toBe(false);
	});

	it('waits, bounded, until the run completes successfully', async () => {
		const responses = [[], [run({ status: 'in_progress', conclusion: null })], [run()]];
		let time = 0;
		const result = await waitForSuccessfulCi({
			sha: SHA,
			listRuns: async () => responses.shift() ?? [],
			listJobs: async () => GATE,
			sleep: async (ms: number) => {
				time += ms;
			},
			now: () => time,
			intervalMs: 1000,
			timeoutMs: 10_000
		});
		expect(result).toEqual({ ok: true, runId: 1 });
		expect(time).toBe(2000);
	});

	it('fails on a failed or cancelled run, a failed gate and on the time limit', async () => {
		const common = {
			sha: SHA,
			listJobs: async () => GATE,
			sleep: async () => {},
			intervalMs: 1000
		};
		expect(
			(
				await waitForSuccessfulCi({
					...common,
					listRuns: async () => [run({ conclusion: 'cancelled' })]
				})
			).ok
		).toBe(false);
		expect(
			(
				await waitForSuccessfulCi({
					...common,
					listRuns: async () => [run()],
					listJobs: async () => [{ name: 'CI Gate', status: 'completed', conclusion: 'failure' }]
				})
			).ok
		).toBe(false);
		let time = 0;
		const timedOut = await waitForSuccessfulCi({
			...common,
			listRuns: async () => [run({ status: 'queued', conclusion: null })],
			sleep: async (ms: number) => {
				time += ms;
			},
			now: () => time,
			timeoutMs: 3000
		});
		expect(timedOut).toMatchObject({ ok: false });
	});

	it('the pre-write recheck does not wait', async () => {
		const result = await waitForSuccessfulCi({
			sha: SHA,
			wait: false,
			listRuns: async () => [],
			listJobs: async () => GATE,
			sleep: async () => {
				throw new Error('must not wait');
			}
		});
		expect(result.ok).toBe(false);
	});

	it('a run is superseded once main points elsewhere', () => {
		expect(isSuperseded({ sha: SHA, branchHead: SHA })).toBe(false);
		expect(isSuperseded({ sha: SHA, branchHead: 'e'.repeat(40) })).toBe(true);
	});
});
