import { describe, expect, it } from 'vitest';
import { DEPLOYMENT_STEPS } from '../deploy-ordered.mjs';
import { deliverySteps, parseDeployedVersionId, runDelivery } from './deploySequence.mjs';

const SHA = 'f'.repeat(40);
const STORE_ID = '22222222-2222-4222-8222-222222222222';
const APP_ID = '11111111-1111-4111-8111-111111111111';

const entry = (worker: string, versionId: string) =>
	JSON.stringify({ type: 'deploy', version: 1, worker_name: worker, version_id: versionId });
const active = (versionId: string, percentage = 100) => ({
	deployments: [{ versions: [{ version_id: versionId, percentage }] }]
});

/** Never executes anything: records the commands, appends the Wrangler output entries per step. */
function harness(
	options: {
		status?: Record<string, number>;
		output?: Record<string, string | undefined>;
		deployments?: Record<string, unknown>;
	} = {}
) {
	const executed: string[] = [];
	let output = '';
	const steps = deliverySteps({ version: '4.1.0', sha: SHA });
	const outputs: Record<string, string | undefined> = {
		'research-store': entry('watchlist-research-store', STORE_ID),
		app: entry('watchlist', APP_ID),
		...options.output
	};
	return {
		executed,
		run: () =>
			runDelivery({
				steps,
				log: () => {},
				execute: (command: string) => {
					executed.push(command);
					const step = steps.find((item) => item.command === command)!;
					const status = options.status?.[step.name] ?? 0;
					if (status === 0 && outputs[step.name]) output += `${outputs[step.name]}\n`;
					return status;
				},
				readOutput: () => output,
				readDeployments: async (worker: string) => {
					const value =
						options.deployments?.[worker] ?? active(worker === 'watchlist' ? APP_ID : STORE_ID);
					if (value instanceof Error) throw value;
					return value;
				}
			})
	};
}

describe('delivery steps', () => {
	it('reuse the remote steps of the manual ordered deployment: storage Worker first, then the application', () => {
		const steps = deliverySteps({ version: '4.1.0', sha: SHA });
		expect(steps.map((step) => step.name)).toEqual(['research-store', 'app']);
		const remote = DEPLOYMENT_STEPS.filter((step) => step.remote);
		steps.forEach((step, index) =>
			expect(step.command.startsWith(remote[index].command)).toBe(true)
		);
		expect(steps[1].command).toBe(
			'wrangler deploy --message "Watchlist 4.1.0 (ffffffffffff), production delivery"'
		);
	});

	it('never supply, change or read a Secret, roll back or touch data', () => {
		for (const step of deliverySteps({ version: '4.1.0', sha: SHA })) {
			expect(step.command).not.toMatch(/secret|rollback|--var|kv |d1 |delete|--env|--dry-run/);
		}
	});

	it('refuse values that could reach the shell unvalidated', () => {
		expect(() => deliverySteps({ version: '4.1.0"; rm -rf /', sha: SHA })).toThrow();
		expect(() => deliverySteps({ version: '4.1.0', sha: 'main' })).toThrow();
	});
});

describe('ordered, verified deployment', () => {
	it('deploys both Workers in order and verifies each at 100 % before continuing', async () => {
		const mock = harness();
		expect(await mock.run()).toEqual({
			phase: 'complete',
			deployed: [
				{ worker: 'watchlist-research-store', versionId: STORE_ID },
				{ worker: 'watchlist', versionId: APP_ID }
			]
		});
		expect(mock.executed).toHaveLength(2);
	});

	it('a failing storage deployment never starts the application deployment', async () => {
		const mock = harness({ status: { 'research-store': 7 } });
		expect(await mock.run()).toMatchObject({
			phase: 'partial',
			deployed: [],
			failedStep: 'research-store',
			reason: 'wrangler deploy exited with status 7'
		});
		expect(mock.executed).toHaveLength(1);
	});

	it('an unverified storage deployment (not at 100 %, unreadable, no version ID) stops before the application', async () => {
		for (const options of [
			{ deployments: { 'watchlist-research-store': active(STORE_ID, 90) } },
			{ deployments: { 'watchlist-research-store': active(APP_ID) } },
			{ deployments: { 'watchlist-research-store': new Error('HTTP 500') } },
			{ output: { 'research-store': undefined } }
		]) {
			const mock = harness(options);
			expect(await mock.run()).toMatchObject({ phase: 'partial', failedStep: 'research-store' });
			expect(mock.executed).toHaveLength(1);
		}
	});

	it('a failing application deployment is a partial deployment that reports the deployed storage version', async () => {
		const mock = harness({ status: { app: 1 } });
		expect(await mock.run()).toMatchObject({
			phase: 'partial',
			failedStep: 'app',
			deployed: [{ worker: 'watchlist-research-store', versionId: STORE_ID }]
		});
	});

	it('reads the version ID of the right Worker from the ND-JSON output', () => {
		const output = [
			JSON.stringify({ type: 'wrangler-session' }),
			entry('watchlist-research-store', STORE_ID),
			'not json',
			entry('watchlist', APP_ID)
		].join('\n');
		expect(parseDeployedVersionId(output, 'watchlist')).toBe(APP_ID);
		expect(parseDeployedVersionId(output, 'watchlist-research-store')).toBe(STORE_ID);
		expect(parseDeployedVersionId(output, 'other')).toBeUndefined();
	});
});
