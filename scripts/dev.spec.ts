import { describe, expect, it } from 'vitest';
import { APP_PORTS, LOCAL_ONLY_DEFAULT_NAMESPACE, planLocalProcesses, STORE_PORT } from './dev.mjs';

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

	it('never deploys or talks to a remote account', () => {
		for (const mode of ['dev', 'preview'] as const) {
			for (const process of planLocalProcesses(mode)) {
				const line = [process.command, ...process.args].join(' ');
				expect(line).not.toMatch(/deploy|--remote|publish/);
			}
		}
	});
});
