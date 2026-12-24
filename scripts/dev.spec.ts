import { describe, expect, it } from 'vitest';
import {
	APP_PORTS,
	LOCAL_ONLY_DEFAULT_NAMESPACE,
	LOCAL_RECOVERY_SECRETS,
	planLocalProcesses,
	STORE_PORT
} from './dev.mjs';

describe('local process plan', () => {
	it.each(['dev', 'preview'] as const)(
		'starts the storage Worker first, then the application (%s)',
		(mode) => {
			const plan = planLocalProcesses(mode);
			expect(plan.map((process) => process.name)).toEqual(['research-store', 'app']);
			expect(plan[0].port).toBe(STORE_PORT);
			expect(plan[0].args).toContain('src/research-store/wrangler.jsonc');
			expect(plan[1].port).toBe(APP_PORTS[mode]);
		}
	);

	it('keeps local Research state apart from the local Valuation KV state', () => {
		const [store] = planLocalProcesses('dev');
		const persist = store.args[store.args.indexOf('--persist-to') + 1];
		expect(persist).toBe('.wrangler/research-store-state');
		expect(persist).not.toContain('.wrangler/state');
	});

	it('passes the visibly named local-only namespace value to the built preview only', () => {
		const preview = planLocalProcesses('preview')[1];
		expect(preview.args).toContain(`RESEARCH_STORE_JURISDICTION:${LOCAL_ONLY_DEFAULT_NAMESPACE}`);
		const dev = planLocalProcesses('dev');
		expect(dev.flatMap((process) => process.args).join(' ')).not.toContain(
			LOCAL_ONLY_DEFAULT_NAMESPACE
		);
	});

	it.each(['dev', 'preview'] as const)(
		'gives the local storage Worker an open recovery configuration (%s)',
		(mode) => {
			const [store, app] = planLocalProcesses(mode);
			expect(store.env).toEqual({
				RESEARCH_STORE_RECOVERY_EPOCH: 'E-20000101T0000Z',
				RESEARCH_STORE_HOLD: 'off'
			});
			expect(store.env).toBe(LOCAL_RECOVERY_SECRETS);
			expect(app.env).toBeUndefined();
		}
	);

	it('never deploys or talks to a remote account', () => {
		for (const mode of ['dev', 'preview'] as const) {
			for (const process of planLocalProcesses(mode)) {
				const line = [process.command, ...process.args].join(' ');
				expect(line).not.toMatch(/deploy|--remote|publish/);
			}
		}
	});
});
