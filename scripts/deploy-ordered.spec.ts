import { describe, expect, it } from 'vitest';
import { DEPLOYMENT_STEPS, runOrderedDeployment } from './deploy-ordered.mjs';

/** Never executes anything: a mock runner records the commands the script would run. */
function runner(failOn?: string, status = 3) {
	const executed: string[] = [];
	return {
		executed,
		run: (command: string) => {
			executed.push(command);
			return command === failOn ? status : 0;
		}
	};
}

describe('ordered deployment', () => {
	it('builds first, deploys the storage Worker second and the application last', () => {
		expect(DEPLOYMENT_STEPS.map((step) => step.name)).toEqual(['build', 'research-store', 'app']);
		expect(DEPLOYMENT_STEPS.map((step) => step.remote)).toEqual([false, true, true]);
		const storeIndex = DEPLOYMENT_STEPS.findIndex((step) =>
			step.command.includes('src/research-store/wrangler.jsonc')
		);
		const appIndex = DEPLOYMENT_STEPS.findIndex((step) => step.name === 'app');
		expect(storeIndex).toBeLessThan(appIndex);
	});

	it('runs every step in order when all succeed', async () => {
		const mock = runner();
		const logs: string[] = [];
		expect(
			await runOrderedDeployment({ run: mock.run, log: (message) => logs.push(message) })
		).toEqual({
			ok: true
		});
		expect(mock.executed).toEqual(DEPLOYMENT_STEPS.map((step) => step.command));
	});

	it('a failing build stops before any remote step', async () => {
		const mock = runner('npm run build');
		const result = await runOrderedDeployment({ run: mock.run, log: () => {} });
		expect(result).toEqual({ ok: false, failedStep: 'build', status: 3 });
		expect(mock.executed).toEqual(['npm run build']);
	});

	it('a failing storage deployment never starts the application deployment and propagates the status', async () => {
		const storeCommand = DEPLOYMENT_STEPS[1].command;
		const mock = runner(storeCommand, 7);
		const logs: string[] = [];
		const result = await runOrderedDeployment({
			run: mock.run,
			log: (message) => logs.push(message)
		});
		expect(result).toEqual({ ok: false, failedStep: 'research-store', status: 7 });
		expect(mock.executed).toEqual(['npm run build', storeCommand]);
		expect(logs.join('\n')).toContain('NOT started');
	});

	it('a dry run prints the plan and executes nothing', async () => {
		const mock = runner();
		const logs: string[] = [];
		expect(
			await runOrderedDeployment({
				run: mock.run,
				log: (message) => logs.push(message),
				dryRun: true
			})
		).toEqual({
			ok: true
		});
		expect(mock.executed).toEqual([]);
		expect(logs).toHaveLength(DEPLOYMENT_STEPS.length);
	});

	it('uses no remote flags, environment overrides or local-only values', () => {
		for (const step of DEPLOYMENT_STEPS) {
			expect(step.command).not.toMatch(/--var|--remote|LOCAL_DEVELOPMENT/);
		}
	});
});
