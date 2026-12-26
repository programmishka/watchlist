// Ordered production deployment for the delivery workflow (TASK-065, ADR-018). It reuses the
// manual path's steps and runner (`scripts/deploy-ordered.mjs`): the storage Worker first, then the
// application, fail-fast, always both Workers (the documented safe order). The build is a separate,
// earlier workflow step, so only the two remote steps run here, each followed by a verification that
// the new version serves 100 % of traffic before the next step starts.
//
// Deliberately absent: `--secrets-file`, `wrangler secret …`, rollback, retries, Cron Triggers and
// any data operation. The commands keep every existing Secret (ADR-017 epoch and hold included).
import { DEPLOYMENT_STEPS, runOrderedDeployment } from '../deploy-ordered.mjs';
import { APP_WORKER, STORE_WORKER, activeVersion, releaseLabel } from './preflight.mjs';

const WORKER_OF_STEP = Object.freeze({ 'research-store': STORE_WORKER, app: APP_WORKER });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The remote steps of `DEPLOYMENT_STEPS`, each with a deployment message naming the release. */
export function deliverySteps({ version, sha }) {
	if (!/^\d+\.\d+\.\d+$/.test(version) || !/^[0-9a-f]{40}$/.test(sha)) {
		throw new Error('deliverySteps: invalid version or commit');
	}
	const message = `${releaseLabel(version, sha)}, production delivery`;
	return DEPLOYMENT_STEPS.filter((step) => step.remote).map((step) => ({
		...step,
		command: `${step.command} --message "${message}"`
	}));
}

/** The version ID of a Worker's latest `deploy` entry in Wrangler's ND-JSON output file. */
export function parseDeployedVersionId(outputText, worker) {
	let versionId;
	for (const line of outputText.split('\n')) {
		try {
			const entry = JSON.parse(line);
			if (entry?.type === 'deploy' && entry.worker_name === worker && UUID.test(entry.version_id)) {
				versionId = entry.version_id;
			}
		} catch {
			// Not an output entry.
		}
	}
	return versionId;
}

/**
 * @param {{
 *   steps: ReturnType<typeof deliverySteps>,
 *   execute: (command: string) => number,
 *   readOutput: () => string,
 *   readDeployments: (worker: string) => Promise<any>,
 *   log?: (message: string) => void
 * }} options
 * @returns {Promise<{ phase: 'complete' | 'partial', deployed: Array<{ worker: string, versionId: string }>,
 *                     failedStep?: string, reason?: string }>}
 */
export async function runDelivery({
	steps,
	execute,
	readOutput,
	readDeployments,
	log = console.log
}) {
	const deployed = [];
	let reason;
	const result = await runOrderedDeployment({
		steps,
		log,
		run: async (command, step) => {
			const worker = WORKER_OF_STEP[step.name];
			const status = execute(command);
			if (status !== 0) {
				reason = `wrangler deploy exited with status ${status}`;
				return status;
			}
			const versionId = parseDeployedVersionId(readOutput(), worker);
			if (!versionId) {
				reason = 'the deployed version ID could not be determined';
				return 1;
			}
			let active;
			try {
				active = activeVersion(await readDeployments(worker));
			} catch (error) {
				reason = `the deployment could not be verified: ${error instanceof Error ? error.message : 'error'}`;
				return 1;
			}
			if (!active.ok || active.versionId !== versionId) {
				reason = 'the active deployment is not the new version at 100 % of traffic';
				return 1;
			}
			deployed.push({ worker, versionId });
			log(`[delivery] ${worker} serves version ${versionId} at 100 %`);
			return 0;
		}
	});
	// Any failure here happened after a deploy command started: the remote state may have changed,
	// so it is always reported as a partial deployment that must be reconciled.
	return result.ok
		? { phase: 'complete', deployed }
		: { phase: 'partial', deployed, failedStep: result.failedStep, reason };
}
