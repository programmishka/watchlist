// Trigger eligibility for production delivery (TASK-065): the delivery runs for one exact commit
// on `main` and only after the post-merge CI run of that same commit succeeded, including the
// aggregate `CI Gate` job. Stale or superseded runs never write.

export const PRODUCTION_BRANCH = 'main';
export const CI_WORKFLOW_PATH = '.github/workflows/ci.yml';
export const CI_GATE_JOB = 'CI Gate';

const SHA = /^[0-9a-f]{40}$/;

/**
 * Validates the trusted event context of the delivery run itself.
 * The repository itself is restricted by the workflow's job condition.
 * @param {{ eventName?: string, ref?: string, sha?: string }} context
 * @returns {{ ok: true } | { ok: false, reason: string }}
 */
export function checkEventOrigin({ eventName, ref, sha }) {
	if (eventName !== 'push' && eventName !== 'workflow_dispatch') {
		return { ok: false, reason: `event "${eventName}" never delivers` };
	}
	if (ref !== `refs/heads/${PRODUCTION_BRANCH}`) {
		return { ok: false, reason: `only ${PRODUCTION_BRANCH} delivers; this run is for another ref` };
	}
	if (!sha || !SHA.test(sha)) {
		return { ok: false, reason: 'the run has no full commit SHA' };
	}
	return { ok: true };
}

/**
 * Picks the post-merge CI run of the exact commit from `GET /actions/workflows/ci.yml/runs`.
 * @param {{ runs: any[], sha: string }} input
 * @returns {{ state: 'missing' } | { state: 'pending' | 'failed' | 'completed', run: any }}
 */
export function selectCiRun({ runs, sha }) {
	const candidates = runs
		.filter(
			(run) =>
				run.head_sha === sha &&
				run.event === 'push' &&
				run.head_branch === PRODUCTION_BRANCH &&
				run.path === CI_WORKFLOW_PATH
		)
		.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
	const run = candidates[0];
	if (!run) return { state: 'missing' };
	if (run.status !== 'completed') return { state: 'pending', run };
	if (run.conclusion !== 'success') return { state: 'failed', run };
	return { state: 'completed', run };
}

/**
 * @param {any[]} jobs jobs of the selected run's latest attempt
 * @returns {boolean}
 */
export function ciGateSucceeded(jobs) {
	const gates = jobs.filter((job) => job.name === CI_GATE_JOB);
	return gates.length === 1 && gates[0].status === 'completed' && gates[0].conclusion === 'success';
}

/**
 * Waits, bounded, for the CI run of the exact commit.
 * @param {{
 *   sha: string,
 *   listRuns: () => Promise<any[]>,
 *   listJobs: (runId: number) => Promise<any[]>,
 *   sleep?: (ms: number) => Promise<void>,
 *   now?: () => number,
 *   timeoutMs?: number,
 *   intervalMs?: number,
 *   wait?: boolean
 * }} options
 * @returns {Promise<{ ok: true, runId: number } | { ok: false, reason: string }>}
 */
export async function waitForSuccessfulCi({
	sha,
	listRuns,
	listJobs,
	sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
	now = Date.now,
	timeoutMs = 60 * 60 * 1000,
	intervalMs = 30 * 1000,
	wait = true
}) {
	const deadline = now() + timeoutMs;
	for (;;) {
		const selection = selectCiRun({ runs: await listRuns(), sha });
		if (selection.state === 'failed') {
			return {
				ok: false,
				reason: `CI run ${selection.run.id} for this commit concluded "${selection.run.conclusion}"`
			};
		}
		if (selection.state === 'completed') {
			if (ciGateSucceeded(await listJobs(selection.run.id))) {
				return { ok: true, runId: selection.run.id };
			}
			return { ok: false, reason: `CI run ${selection.run.id} has no successful "${CI_GATE_JOB}"` };
		}
		if (!wait || now() + intervalMs > deadline) {
			return {
				ok: false,
				reason:
					selection.state === 'missing'
						? 'no post-merge CI run exists for this commit'
						: `CI run ${selection.run.id} for this commit has not completed`
			};
		}
		await sleep(intervalMs);
	}
}

/**
 * A run is superseded when `main` no longer points to its commit: the newer push has its own
 * delivery run, which compares against the last delivered release and therefore includes this
 * commit's changes.
 * @param {{ sha: string, branchHead: string }} input
 */
export function isSuperseded({ sha, branchHead }) {
	return branchHead !== sha;
}
