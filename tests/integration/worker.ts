/**
 * Test-only Worker entry for the real-workerd integration suite (TASK-049).
 * It exports the production storage class unchanged, plus a subclass whose
 * limits tests can tune per object, so exact capacity and budget boundaries
 * are exercised with tiny limits instead of huge databases. The subclass
 * lives only in the test bundle; it is not part of the deployed storage Worker.
 */
import { ResearchStore } from '../../src/research-store/ResearchStore';
import {
	DEFAULT_RESEARCH_STORE_LIMITS,
	type ResearchStoreLimits
} from '../../src/research-store/limits';

export { ResearchStore };

export class TunableResearchStore extends ResearchStore {
	readonly tuning: { limits: ResearchStoreLimits };

	constructor(ctx: DurableObjectState, env: unknown) {
		const tuning = { limits: DEFAULT_RESEARCH_STORE_LIMITS };
		super(ctx, env, { limits: () => tuning.limits });
		this.tuning = tuning;
	}
}

export default {
	fetch(): Response {
		return new Response(null, { status: 404 });
	}
} satisfies ExportedHandler;
