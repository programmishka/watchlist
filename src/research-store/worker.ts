/**
 * Entry point of the private Research storage Worker (ADR-013). It exports the
 * SQLite-backed Durable Object class and nothing else. It has no public
 * surface: `workers_dev` and preview URLs are off, no route or custom domain is
 * configured (see `wrangler.jsonc`), and the default `fetch` handler rejects
 * every request. The application reaches the object only through a typed
 * `script_name` Durable Object binding.
 */
export { ResearchStore } from './ResearchStore';

export default {
	fetch(): Response {
		return new Response(null, { status: 404 });
	}
} satisfies ExportedHandler;
