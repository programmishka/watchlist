import { expect, test } from './support/test';
import type { Page } from '@playwright/test';
import { AAPL_STOCK, SAP_DE_STOCK } from './fixtures/stocks';
import { assessedDetailDto } from './fixtures/research';
import { mockResearch } from './support/researchRoutes';
import { stockRows } from './support/stockLocators';
import { mockWatchlistView, mockWatchlistsMetadata } from './support/watchlistRoutes';

/**
 * TASK-072 (SDI-04): the application document carries the security headers and an enforced
 * Content-Security-Policy, and that policy does not break hydration or the Valuation and Research
 * workflows (no `securitypolicyviolation` event, no console error). Under `vite dev` SvelteKit
 * adds 'unsafe-inline' to `style-src` for Vite's injected styles; the production `style-src 'self'`
 * is verified against the built Worker (task record).
 *
 * TASK-076: every HTML document the server produces (page, error page, HEAD) is `no-store`.
 */

async function recordProblems(page: Page) {
	const consoleErrors: string[] = [];
	page.on('console', (message) => {
		if (message.type() === 'error') consoleErrors.push(message.text());
	});
	page.on('pageerror', (error) => consoleErrors.push(error.message));
	await page.addInitScript(() => {
		const violations: string[] = [];
		(window as unknown as { __cspViolations: string[] }).__cspViolations = violations;
		document.addEventListener('securitypolicyviolation', (event) => {
			violations.push(`${event.effectiveDirective} ${event.blockedURI}`);
		});
	});
	return {
		consoleErrors,
		cspViolations: () =>
			page.evaluate(() => (window as unknown as { __cspViolations: string[] }).__cspViolations)
	};
}

async function mockApp(page: Page) {
	await mockWatchlistsMetadata(page, {
		activeWatchlistId: 'wl-1',
		watchlists: [{ id: 'wl-1', name: 'Main' }]
	});
	await mockWatchlistView(page, 'wl-1', {
		id: 'wl-1',
		name: 'Main',
		stocks: [AAPL_STOCK, SAP_DE_STOCK],
		warnings: []
	});
	await mockResearch(page, { detail: (symbol) => assessedDetailDto(symbol) });
}

function directives(policy: string): Map<string, string[]> {
	return new Map(
		policy
			.split(';')
			.map((part) => part.trim().split(/\s+/))
			.filter((tokens) => tokens[0])
			.map(([name, ...values]) => [name, values])
	);
}

test.describe('Document security headers and CSP', () => {
	test('serves the application document with an enforced, nonce-based CSP and baseline headers', async ({
		page
	}) => {
		await mockApp(page);

		const response = await page.goto('/');

		expect(response?.status()).toBe(200);
		const headers = response!.headers();
		expect(headers['x-content-type-options']).toBe('nosniff');
		expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
		expect(headers['x-frame-options']).toBe('DENY');
		expect(headers['cache-control']).toBe('no-store');
		expect(headers['content-security-policy-report-only']).toBeUndefined();

		const csp = directives(headers['content-security-policy'] ?? '');
		expect(csp.get('default-src')).toEqual(["'self'"]);
		expect(csp.get('frame-ancestors')).toEqual(["'none'"]);
		expect(csp.get('object-src')).toEqual(["'none'"]);
		expect(csp.get('base-uri')).toEqual(["'self'"]);
		expect(csp.get('connect-src')).toEqual(["'self'"]);
		const scriptSrc = csp.get('script-src') ?? [];
		expect(scriptSrc).toContain("'self'");
		expect(scriptSrc.some((value) => /^'nonce-[^']+'$/.test(value))).toBe(true);
		for (const values of csp.values()) {
			expect(values).not.toContain("'unsafe-eval'");
			expect(values).not.toContain('*');
		}
		expect(scriptSrc).not.toContain("'unsafe-inline'");
	});

	test('applies the same no-store document policy to an HTML error page and to HEAD', async ({
		page
	}) => {
		const errorPage = await page.goto('/does-not-exist');

		expect(errorPage?.status()).toBe(404);
		const errorHeaders = errorPage!.headers();
		expect(errorHeaders['content-type']).toMatch(/^text\/html/);
		expect(errorHeaders['cache-control']).toBe('no-store');
		expect(errorHeaders['x-content-type-options']).toBe('nosniff');
		expect(errorHeaders['content-security-policy']).toContain("frame-ancestors 'none'");

		const head = await page.request.head('/');

		expect(head.status()).toBe(200);
		const headHeaders = head.headers();
		expect(headHeaders['content-type']).toMatch(/^text\/html/);
		expect(headHeaders['cache-control']).toBe('no-store');
		expect(headHeaders['content-security-policy']).toContain("frame-ancestors 'none'");
	});

	test('hydrates and runs the Valuation and Research workflows without CSP violations or console errors', async ({
		page
	}) => {
		const problems = await recordProblems(page);
		await mockApp(page);

		await page.goto('/');
		await expect(stockRows(page).first()).toBeVisible();

		// Research drawer: a client-side interaction that needs a hydrated page.
		await page.locator('[data-research-trigger][data-symbol="AAPL"]').click();
		const drawer = page.locator('dialog[data-research-drawer]');
		await expect(drawer).toBeVisible();
		await expect(drawer).toHaveAccessibleName('Research · AAPL');
		await page.keyboard.press('Escape');
		await expect(drawer).toBeHidden();

		// Research Overview through the view switch, and back to Valuation.
		await page.getByRole('radio', { name: 'Research' }).check();
		await expect(page.getByRole('radio', { name: 'Research' })).toBeChecked();
		await page.getByRole('radio', { name: 'Valuation' }).check();
		await expect(stockRows(page).first()).toBeVisible();

		expect(await problems.cspViolations()).toEqual([]);
		expect(problems.consoleErrors).toEqual([]);
	});
});
