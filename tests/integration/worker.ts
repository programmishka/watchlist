/**
 * Test-only Worker entry for the real-workerd integration suite (TASK-049).
 * It exports the production storage class unchanged, plus subclasses that live
 * only in the test bundle and are not part of the deployed storage Worker:
 *
 * - `TunableResearchStore`: limits tests can tune per object, so exact capacity
 *   and budget boundaries are exercised with tiny limits instead of huge
 *   databases.
 * - `RecoverableResearchStore` (TASK-073): per-object recovery configuration
 *   and a **simulated** point-in-time recovery. `workerd` implements neither
 *   PITR nor jurisdictions, so arming and restarting are recorded instead of
 *   performed, the target is matched in the default namespace, and the tests
 *   perform the restore themselves. This is not evidence of platform behaviour.
 */
import { ResearchStore } from '../../src/research-store/ResearchStore';
import {
	DEFAULT_RESEARCH_STORE_LIMITS,
	type ResearchStoreLimits
} from '../../src/research-store/limits';
import type { PointInTimeRecovery } from '../../src/research-store/recovery';
import type { RecoveryEnvironment } from '../../src/research-store/recoveryConfig';

export { ResearchStore };

export class TunableResearchStore extends ResearchStore {
	readonly tuning: { limits: ResearchStoreLimits };

	constructor(ctx: DurableObjectState, env: RecoveryEnvironment) {
		const tuning = { limits: DEFAULT_RESEARCH_STORE_LIMITS };
		super(ctx, env, { limits: () => tuning.limits });
		this.tuning = tuning;
	}
}

/** What a recovery test controls and observes for one object (keyed by its name). */
export interface RecoveryHarness {
	/** Configuration overrides; shared objects model one Worker-wide configuration. */
	config: RecoveryEnvironment;
	/** Resolved by the simulated `getBookmarkForTime`. */
	bookmarkForTime?: string;
	armed: string[];
	restarts: number;
}

export const recoveryHarnesses = new Map<string, RecoveryHarness>();

export class RecoverableResearchStore extends ResearchStore {
	constructor(ctx: DurableObjectState, env: RecoveryEnvironment) {
		const harness = recoveryHarnesses.get(ctx.id.name ?? '');
		const pitr: PointInTimeRecovery = {
			// workerd implements the current bookmark (lexically increasing), not the rest.
			currentBookmark: () => ctx.storage.getCurrentBookmark(),
			bookmarkForTime: async () => {
				if (harness?.bookmarkForTime === undefined) {
					throw new Error('no simulated bookmark');
				}
				return harness.bookmarkForTime;
			},
			arm: async (bookmark) => {
				harness?.armed.push(bookmark);
				return `undo-${harness?.armed.length ?? 0}`;
			},
			restart: () => {
				if (harness) harness.restarts += 1;
			}
		};
		super(ctx, { ...env, ...harness?.config }, { recovery: { pitr, jurisdiction: undefined } });
	}
}

export default {
	fetch(): Response {
		return new Response(null, { status: 404 });
	}
} satisfies ExportedHandler;
