import { expect, test as base } from '@playwright/test';
import { mockResearch } from './researchRoutes';

/**
 * The suite's `test`: identical to Playwright's, plus an automatic default
 * Research mock (TASK-051). The page requests Research summaries for every
 * loaded Watchlist, and no E2E test may reach a real endpoint, so Valuation
 * specs get an inert, deterministic Research layer without having to mention it.
 * A spec that exercises Research installs its own `mockResearch` afterwards,
 * which takes precedence.
 */
export const test = base.extend<{ defaultResearchMock: void }>({
	defaultResearchMock: [
		async ({ page }, use) => {
			await mockResearch(page);
			await use();
		},
		{ auto: true }
	]
});

export { expect };
