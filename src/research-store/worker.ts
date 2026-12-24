/**
 * Entry point of the private Research storage Worker (ADR-013). It exports the
 * SQLite-backed Durable Object class and nothing else. It has no public
 * surface: `workers_dev` and preview URLs are off, no route or custom domain is
 * configured (see `wrangler.jsonc`), and the default `fetch` handler rejects
 * every request. The application reaches the object only through a typed
 * `script_name` Durable Object binding.
 *
 * The `scheduled` handler exists only for recovery (ADR-017): a temporary Cron
 * Trigger, added by the operator during a recovery and removed by every normal
 * deployment (`triggers.crons` is empty), wakes the plan's target object. It
 * takes no input besides configuration and does nothing without a valid plan.
 */
import { wakeRecoveryTarget } from './recovery';

export { ResearchStore } from './ResearchStore';

export default {
	fetch(): Response {
		return new Response(null, { status: 404 });
	},
	async scheduled(_controller, env): Promise<void> {
		await wakeRecoveryTarget(env);
	}
} satisfies ExportedHandler<Cloudflare.Env>;
