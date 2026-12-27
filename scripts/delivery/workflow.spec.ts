// Static validation of the delivery workflow's trust boundaries (TASK-065). Text-based on purpose:
// no YAML dependency, and every assertion names the exact property it protects.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const delivery = readFileSync('.github/workflows/delivery.yml', 'utf8');
const ci = readFileSync('.github/workflows/ci.yml', 'utf8');

/** The workflow split into its top-level jobs (two-space indented keys below `jobs:`). */
function jobs(workflow: string): Record<string, string> {
	const body = workflow.slice(workflow.indexOf('\njobs:\n') + 7);
	const result: Record<string, string> = {};
	let current = '';
	for (const line of body.split('\n')) {
		const key = /^ {2}([a-z-]+):\s*$/.exec(line);
		if (key) current = key[1];
		if (current) result[current] = `${result[current] ?? ''}${line}\n`;
	}
	return result;
}

/** The steps of a job, split at `- name:`. */
function steps(job: string): string[] {
	return job.split(/\n {6}- name: /).slice(1);
}

const deliveryJobs = jobs(delivery);

describe('production delivery workflow', () => {
	it('is triggered only by a push to main or a manual dispatch', () => {
		const on = delivery.slice(delivery.indexOf('\non:\n'), delivery.indexOf('\npermissions:'));
		expect(on).toMatch(/push:\n {4}branches: \[main\]/);
		expect(on).toContain('workflow_dispatch:');
		for (const forbidden of [
			'pull_request',
			'workflow_run',
			'schedule',
			'repository_dispatch',
			'release:'
		]) {
			expect(on).not.toContain(forbidden);
		}
	});

	it('grants no default permissions and serializes deliveries without cancelling one midway', () => {
		expect(delivery).toMatch(/\npermissions: \{\}\n/);
		expect(delivery).toMatch(
			/concurrency:\n(?: {2}#.*\n)* {2}group: production-delivery\n {2}cancel-in-progress: false/
		);
	});

	it('has exactly the jobs plan, deliver and publish, in that dependency order', () => {
		expect(Object.keys(deliveryJobs)).toEqual(['plan', 'deliver', 'publish']);
		expect(deliveryJobs.deliver).toContain('needs: plan');
		expect(deliveryJobs.publish).toContain('needs: [plan, deliver]');
		expect(deliveryJobs.publish).toContain("needs.deliver.outputs.smoke == 'passed'");
	});

	it('only the deliver job uses the production environment and Cloudflare or Access credentials', () => {
		expect(deliveryJobs.plan).not.toContain('secrets.');
		expect(deliveryJobs.plan).not.toContain('environment:');
		expect(deliveryJobs.publish).not.toContain('secrets.');
		expect(deliveryJobs.publish).not.toContain('environment:');
		expect(deliveryJobs.deliver).toMatch(/environment:\n {6}name: production/);
	});

	it('gives each credential only to the steps that need it', () => {
		const deliverSteps = steps(deliveryJobs.deliver);
		const using = (secret: string) =>
			deliverSteps
				.filter((step) => step.includes(`secrets.${secret}`))
				.map((step) => step.split('\n')[0]);
		expect(using('CLOUDFLARE_DEPLOY_TOKEN')).toEqual([
			'Deploy (storage Worker first, then application)'
		]);
		expect(using('ACCESS_SERVICE_TOKEN_SECRET')).toEqual(['Smoke tests']);
		expect(using('CLOUDFLARE_READ_TOKEN')).toEqual([
			'Preflight (read-only, immediately before writing)',
			'Deploy (storage Worker first, then application)',
			'Smoke tests'
		]);
		for (const step of deliverSteps.filter((item) => /run: npm /.test(item))) {
			expect(step).not.toContain('secrets.');
		}
	});

	it('builds first, then runs the final preflight immediately before the deployment', () => {
		const deliverSteps = steps(deliveryJobs.deliver);
		expect(deliverSteps.map((step) => step.split('\n')[0]).slice(2)).toEqual([
			'Install dependencies',
			'Generate Cloudflare Worker types',
			'Production build',
			'Preflight (read-only, immediately before writing)',
			'Deploy (storage Worker first, then application)',
			'Smoke tests'
		]);
		expect(deliverSteps[6]).toContain("steps.preflight.outputs.proceed == 'true'");
		// The smoke tests accept the private endpoints' HTTP 404 only with this run's preflight confirmation.
		expect(deliverSteps[7]).toContain(
			'PRIVATE_ENDPOINTS: ${{ steps.preflight.outputs.private_endpoints }}'
		);
	});

	it('deploys, checks and records only the planned commit', () => {
		for (const job of [deliveryJobs.deliver, deliveryJobs.publish]) {
			expect(job).toContain('ref: ${{ needs.plan.outputs.record_commit }}');
			expect(job).not.toContain('ref: ${{ github.sha }}');
		}
		expect(deliveryJobs.plan).toContain('RECONCILE_COMMIT: ${{ inputs.reconcile_commit }}');
	});

	it('limits the run to this repository and main', () => {
		expect(deliveryJobs.plan).toContain(
			"if: ${{ github.repository == 'programmishka/watchlist' && github.ref == 'refs/heads/main' }}"
		);
	});

	it('has write access only in the publish job', () => {
		expect(deliveryJobs.plan).toMatch(/permissions:\n {6}contents: read\n {6}actions: read\n/);
		expect(deliveryJobs.deliver).toMatch(/permissions:\n {6}contents: read\n {6}actions: read\n/);
		expect(deliveryJobs.publish).toMatch(/permissions:\n {6}contents: write\n/);
		expect(delivery.match(/^ +[a-z-]+: write$/gm)).toHaveLength(1);
	});

	it('pins every action to a full commit SHA, never persists credentials and has no shell tracing or ignored failures', () => {
		const uses = [...delivery.matchAll(/uses: (\S+)/g)].map((match) => match[1]);
		expect(uses.length).toBeGreaterThan(0);
		for (const action of uses) expect(action).toMatch(/^[\w-]+\/[\w-]+@[0-9a-f]{40}$/);
		expect(delivery.match(/uses: actions\/checkout@/g)?.length).toBe(
			delivery.match(/persist-credentials: false/g)?.length
		);
		expect(delivery).not.toContain('continue-on-error');
		expect(delivery).not.toMatch(/set -x|set -o xtrace|ACTIONS_STEP_DEBUG/);
		expect(delivery).not.toMatch(/^\s+cache:/m);
		// setup-node caches npm automatically by default; every delivery job disables it.
		for (const job of Object.values(deliveryJobs)) {
			expect(job.match(/uses: actions\/setup-node@/g)).toHaveLength(1);
			expect(job).toMatch(
				/uses: actions\/setup-node@\S+.*\n(?: {8,}[^\s-].*\n)*? {10}package-manager-cache: false\n/
			);
		}
	});

	it('never interpolates event or input data into a shell command', () => {
		for (const line of delivery.split('\n').filter((item) => /^\s+run: /.test(item))) {
			expect(line).not.toContain('${{');
		}
	});

	it('uses the same action pins and Node.js version as CI', () => {
		const pins = (workflow: string) =>
			new Set(
				[...workflow.matchAll(/uses: (actions\/(?:checkout|setup-node)@[0-9a-f]{40})/g)].map(
					(m) => m[1]
				)
			);
		expect(pins(delivery)).toEqual(pins(ci));
		expect(/NODE_VERSION: (\S+)/.exec(delivery)?.[1]).toBe(/NODE_VERSION: (\S+)/.exec(ci)?.[1]);
	});
});

describe('CI workflow stays verification only', () => {
	it('references no secret, environment or deployment', () => {
		expect(ci).not.toContain('secrets.');
		expect(ci).not.toContain('environment:');
		expect(ci).not.toMatch(/wrangler deploy(?! --dry-run)|npm run deploy/);
		expect(ci).toMatch(/\npermissions:\n {2}contents: read\n/);
	});
});
