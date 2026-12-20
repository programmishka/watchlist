// Supervised local development for Research (TASK-049, decision O15).
//
//   npm run dev       storage Worker + Vite dev server (synthetic local user)
//   npm run preview   storage Worker + the BUILT application Worker under workerd
//   (Valuation-only development stays available: npm run dev:valuation / preview:valuation)
//
// Startup order: the storage Worker first; once its port accepts connections, the
// application. If either process exits (or fails to become ready) the other is stopped
// and this supervisor exits non-zero. SIGINT/SIGTERM/SIGHUP stop every process group
// this script started, and ONLY those: it never touches processes it did not spawn,
// and it refuses to start when one of its ports is already taken. `--run "<command>"`
// runs a command once both are ready, tears everything down and exits with its status
// (used for verification). Process groups are POSIX-only (macOS/Linux).
//
// Local state: the storage Worker persists under .wrangler/research-store-state, never
// under .wrangler/state, so local Valuation KV data is not touched.
import { spawn } from 'node:child_process';
import net from 'node:net';
import { pathToFileURL } from 'node:url';

export const STORE_PORT = 8801;
export const APP_PORTS = Object.freeze({ dev: 5173, preview: 4173 });
export const READY_TIMEOUT_MS = 90_000;
/** Visibly named, local-only value; never present in committed deployment configuration. */
export const LOCAL_ONLY_DEFAULT_NAMESPACE = 'LOCAL_DEVELOPMENT_ONLY_DEFAULT_NAMESPACE';
/**
 * Local values for the storage Worker's mandatory recovery Secrets (ADR-017): a fixed,
 * synthetic epoch and no hold. Wrangler reads declared Secrets from the environment of
 * `wrangler dev`. Deployed values are set only with `wrangler secret put`.
 */
export const LOCAL_RECOVERY_SECRETS = Object.freeze({
	RESEARCH_STORE_RECOVERY_EPOCH: 'E-20000101T0000Z',
	RESEARCH_STORE_HOLD: 'off'
});

/**
 * @param {'dev' | 'preview'} mode
 * @returns {{ name: string, command: string, args: string[], env?: Readonly<Record<string, string>>, port: number }[]} in start order
 */
export function planLocalProcesses(mode) {
	const store = {
		name: 'research-store',
		command: 'npx',
		args: [
			'wrangler',
			'dev',
			'-c',
			'src/research-store/wrangler.jsonc',
			'--port',
			String(STORE_PORT),
			'--inspector-port',
			'9230',
			'--persist-to',
			'.wrangler/research-store-state'
		],
		env: LOCAL_RECOVERY_SECRETS,
		port: STORE_PORT
	};
	if (mode === 'dev') {
		return [
			store,
			{
				name: 'app',
				command: 'npx',
				args: ['vite', 'dev', '--port', String(APP_PORTS.dev), '--strictPort'],
				port: APP_PORTS.dev
			}
		];
	}
	return [
		store,
		{
			name: 'app',
			command: 'npx',
			args: [
				'wrangler',
				'dev',
				'.svelte-kit/cloudflare/_worker.js',
				'--port',
				String(APP_PORTS.preview),
				'--inspector-port',
				'9231',
				// workerd cannot emulate Durable Object jurisdictions; this local preview
				// uses the default namespace through the visibly named local-only value.
				'--var',
				`RESEARCH_STORE_JURISDICTION:${LOCAL_ONLY_DEFAULT_NAMESPACE}`
			],
			port: APP_PORTS.preview
		}
	];
}

function probe(port, host) {
	return new Promise((resolve) => {
		const socket = net.connect({ port, host }, () => {
			socket.destroy();
			resolve(true);
		});
		socket.on('error', () => resolve(false));
	});
}

// `localhost` may resolve to ::1 (Vite) or 127.0.0.1 (Wrangler); probe both.
async function portOpen(port) {
	return (await probe(port, '127.0.0.1')) || (await probe(port, '::1'));
}

async function main() {
	const mode = process.argv[2];
	if (mode !== 'dev' && mode !== 'preview') {
		console.error('usage: node scripts/dev.mjs dev|preview [--run "<command>"]');
		process.exit(2);
	}
	const runIndex = process.argv.indexOf('--run');
	const runCommand = runIndex > -1 ? process.argv[runIndex + 1] : undefined;
	const plan = planLocalProcesses(mode);

	const children = new Map();
	const ownedGroups = new Set(); // a group can outlive its leader (orphaned workerd)
	let shuttingDown = false;

	const groupAlive = (pgid) => {
		try {
			process.kill(-pgid, 0);
			return true;
		} catch {
			return false;
		}
	};
	const signalGroups = (signal) => {
		for (const pgid of ownedGroups) {
			try {
				process.kill(-pgid, signal);
			} catch {
				/* already gone */
			}
		}
	};
	async function shutdown(code) {
		if (shuttingDown) return;
		shuttingDown = true;
		signalGroups('SIGINT');
		const deadline = Date.now() + 8000;
		while ([...ownedGroups].some(groupAlive) && Date.now() < deadline) {
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
		signalGroups('SIGKILL');
		process.exit(code);
	}
	for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
		process.on(signal, () => shutdown(130));
	}

	function start({ name, command, args, env }) {
		const child = spawn(command, args, {
			stdio: ['ignore', 'inherit', 'inherit'],
			detached: true,
			env: { ...process.env, ...env }
		});
		children.set(name, child);
		ownedGroups.add(child.pid);
		child.on('exit', (code, signal) => {
			children.delete(name);
			if (!shuttingDown) {
				console.error(
					`[dev] ${name} exited unexpectedly (code=${code}, signal=${signal}); stopping everything`
				);
				shutdown(code || 1);
			}
		});
	}

	async function waitForPort(name, port) {
		const deadline = Date.now() + READY_TIMEOUT_MS;
		while (Date.now() < deadline) {
			if (shuttingDown) return false;
			if (await portOpen(port)) {
				console.error(`[dev] ${name} ready on :${port}`);
				return true;
			}
			await new Promise((resolve) => setTimeout(resolve, 250));
		}
		console.error(`[dev] ${name} not ready within ${READY_TIMEOUT_MS / 1000} s`);
		return false;
	}

	for (const { port } of plan) {
		if (await portOpen(port)) {
			console.error(`[dev] port ${port} is already in use; refusing to start`);
			process.exit(1);
		}
	}
	for (const processPlan of plan) {
		start(processPlan);
		if (!(await waitForPort(processPlan.name, processPlan.port))) {
			await shutdown(1);
		}
	}

	const appPort = plan[plan.length - 1].port;
	if (runCommand) {
		const runner = spawn(runCommand, {
			shell: true,
			stdio: 'inherit',
			env: { ...process.env, DEV_BASE_URL: `http://localhost:${appPort}` }
		});
		runner.on('exit', (code) => shutdown(code ?? 1));
	} else {
		console.error(
			`[dev] storage Worker and application running (http://localhost:${appPort}); Ctrl-C stops both`
		);
	}
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	await main();
}
