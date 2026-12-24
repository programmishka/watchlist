import { expect, test as base } from '@playwright/test';
import { mockResearch } from './researchRoutes';

/**
 * The suite's `test`: identical to Playwright's, plus two automatic fixtures.
 *
 * - A default Research mock (TASK-051). The page requests Research summaries for every
 *   loaded Watchlist, and no E2E test may reach a real endpoint, so Valuation
 *   specs get an inert, deterministic Research layer without having to mention it.
 *   A spec that exercises Research installs its own `mockResearch` afterwards,
 *   which takes precedence.
 * - A guard against native browser dialogs (TASK-075). Destructive actions are confirmed in an
 *   application-owned dialog; a native `alert`/`confirm`/`prompt` would be answered by the
 *   platform's keyboard rules, so any native dialog fails the test (it is dismissed first).
 */
export const test = base.extend<{ defaultResearchMock: void; noNativeDialogs: void }>({
	defaultResearchMock: [
		async ({ page }, use) => {
			await mockResearch(page);
			await use();
		},
		{ auto: true }
	],
	noNativeDialogs: [
		async ({ page }, use) => {
			const opened: string[] = [];
			page.on('dialog', (dialog) => {
				opened.push(`${dialog.type()}: ${dialog.message()}`);
				void dialog.dismiss();
			});
			await use();
			expect(opened, 'the application opened a native browser dialog').toEqual([]);
		},
		{ auto: true }
	]
});

export { expect };
