/// <reference types="@cloudflare/vitest-plugin/types" />

// Bindings of the integration test Worker (tests/integration/wrangler.jsonc).
declare namespace Cloudflare {
	interface Env {
		TUNABLE_RESEARCH_STORE: DurableObjectNamespace<import('./worker').TunableResearchStore>;
		RECOVERABLE_RESEARCH_STORE: DurableObjectNamespace<import('./worker').RecoverableResearchStore>;
	}
}
