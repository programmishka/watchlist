// Ordered, fail-fast production deployment (TASK-049, decision O15).
//
//   npm run deploy            build, deploy the storage Worker, then the application Worker
//   npm run deploy -- --dry-run   print the plan; execute nothing
//
// Order and rules:
//   1. build   - local only; a build failure stops before ANY remote change.
//   2. store   - the storage Worker owns the Durable Object class and its
//                `new_sqlite_classes` migration, so it goes first.
//   3. app     - only if the storage deployment succeeded. The application binds to the
//                storage Worker by script name, and binding to a not-yet-deployed script
//                is not verified.
// A failing step stops the sequence immediately; nothing after it starts, and the
// failing exit status is propagated. A manual deployment is a Product Owner action. The
// automated delivery (ADR-018, scripts/delivery/) reuses the same steps and runner for its
// two remote steps, with its own verified build and a per-step verification.
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const DEPLOYMENT_STEPS = Object.freeze([
	{ name: 'build', command: 'npm run build', remote: false },
	{
		name: 'research-store',
		command: 'wrangler deploy -c src/research-store/wrangler.jsonc',
		remote: true
	},
	{ name: 'app', command: 'wrangler deploy', remote: true }
]);

/**
 * @param {{ steps?: ReadonlyArray<{name: string, command: string, remote: boolean}>,
 *           run: (command: string, step: {name: string, command: string, remote: boolean}) =>
 *             number | Promise<number>,
 *           log?: (message: string) => void,
 *           dryRun?: boolean }} options
 * @returns {Promise<{ ok: true } | { ok: false, failedStep: string, status: number }>}
 */
export async function runOrderedDeployment({
	steps = DEPLOYMENT_STEPS,
	run,
	log = console.log,
	dryRun = false
}) {
	for (const step of steps) {
		log(`[deploy] ${dryRun ? 'would run' : 'running'} ${step.name}: ${step.command}`);
		if (dryRun) {
			continue;
		}
		const status = await run(step.command, step);
		if (status !== 0) {
			log(
				`[deploy] step "${step.name}" failed (exit ${status}); the remaining steps were NOT started`
			);
			return { ok: false, failedStep: step.name, status };
		}
	}
	return { ok: true };
}

function runShell(command) {
	return spawnSync(command, { shell: true, stdio: 'inherit' }).status ?? 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const dryRun = process.argv.includes('--dry-run');
	const result = await runOrderedDeployment({ run: runShell, dryRun });
	process.exit(result.ok ? 0 : result.status || 1);
}
