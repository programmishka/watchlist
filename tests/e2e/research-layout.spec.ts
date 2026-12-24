import { expect, test } from './support/test';
import type { Page } from '@playwright/test';
import { AAPL_STOCK, GAW_L_STOCK, JPY_LARGE_PRICE_STOCK, SAP_DE_STOCK } from './fixtures/stocks';
import {
	assessedDetailDto,
	assessedEntryDto,
	notAssessedEntryDto,
	summariesDto
} from './fixtures/research';
import { mockWatchlistView, mockWatchlistsMetadata } from './support/watchlistRoutes';
import { mockResearch } from './support/researchRoutes';
import { stockRows } from './support/stockLocators';
import type { WatchlistStock } from '../../src/lib/client/watchlistApi';

/**
 * Measured layout regression for the Research indicator (TASK-051 §4). The
 * "before" values were measured on the unchanged Valuation table (same stocks,
 * 900 px high viewport) before any Research code existed and are recorded in the
 * task record: container 1088/1248/1568 px at 1120/1280/1600, a Name cell of
 * 168/328/648 px and a 96 px Target Price input; cards fit at 375/768/900 px.
 * The marker sits beside the company name, so none of those may change.
 */

const WATCHLIST_ID = 'wl-1';
const LONG_NAME_STOCK: WatchlistStock = {
	...SAP_DE_STOCK,
	symbol: 'HEXA-B.ST',
	name: 'Hexagon AB (publ) Long Company Name Holding'
};
const STOCKS = [AAPL_STOCK, SAP_DE_STOCK, GAW_L_STOCK, JPY_LARGE_PRICE_STOCK, LONG_NAME_STOCK];

const BEFORE_NAME_WIDTH = { 1120: 168, 1280: 328, 1600: 648 } as const;

async function openApp(page: Page, width: number) {
	await page.setViewportSize({ width, height: 900 });
	await mockWatchlistsMetadata(page, {
		activeWatchlistId: WATCHLIST_ID,
		watchlists: [{ id: WATCHLIST_ID, name: 'Main' }]
	});
	await mockWatchlistView(page, WATCHLIST_ID, {
		id: WATCHLIST_ID,
		name: 'Main',
		stocks: STOCKS,
		warnings: []
	});
	await mockResearch(page, {
		summaries: () =>
			summariesDto(WATCHLIST_ID, [
				assessedEntryDto('AAPL', { thesisStatus: 'INTACT' }),
				assessedEntryDto('SAP.DE', { thesisStatus: 'UNDER_OBSERVATION' }),
				assessedEntryDto('GAW.L', { thesisStatus: 'AT_RISK' }),
				notAssessedEntryDto('JPYBIG'),
				assessedEntryDto('HEXA-B.ST', { thesisStatus: 'INTACT' })
			]),
		detail: (symbol) =>
			assessedDetailDto(symbol, {
				review: {
					monitoringFocus:
						'Order backlog, pricing power and the integration of the recent acquisition',
					comment: 'A deliberately long comment line that has to wrap inside the panel '.repeat(6)
				}
			})
	});
	await page.goto('/');
	await expect(stockRows(page).first()).toBeVisible();
	await expect(page.locator('[data-research-trigger][data-research-state="loading"]')).toHaveCount(
		0
	);
}

test.describe('Research indicator layout (measured)', () => {
	// eslint-disable-next-line no-empty-pattern -- Playwright requires the object-destructuring form even with no fixtures used
	test.beforeEach(({}, testInfo) => {
		test.skip(
			testInfo.project.name !== 'chromium-desktop',
			'resizes the viewport itself; one project is enough'
		);
	});

	for (const width of [1120, 1280, 1600] as const) {
		test(`the Table keeps its fit and Target Price legible at ${width}px`, async ({
			page
		}, testInfo) => {
			await openApp(page, width);

			const measured = await page.evaluate(() => {
				const container = document.querySelector('.table-container') as HTMLElement;
				const nameCell = document.querySelector('td.name') as HTMLElement;
				const targetCell = document.querySelector('td.target-price-cell') as HTMLElement;
				const targetInput = targetCell.querySelector('input') as HTMLElement;
				const marker = nameCell.querySelector('[data-research-trigger]') as HTMLElement;
				const nextCell = nameCell.nextElementSibling as HTMLElement;
				const nameBox = nameCell.getBoundingClientRect();
				const markerBox = marker.getBoundingClientRect();
				return {
					docScrollWidth: document.documentElement.scrollWidth,
					docClientWidth: document.documentElement.clientWidth,
					containerScrollWidth: container.scrollWidth,
					containerClientWidth: container.clientWidth,
					nameWidth: nameBox.width,
					targetCellWidth: targetCell.getBoundingClientRect().width,
					targetInputWidth: targetInput.getBoundingClientRect().width,
					markerWidth: markerBox.width,
					markerInsideNameCell: markerBox.left >= nameBox.left && markerBox.right <= nameBox.right,
					markerClearOfNextCell: markerBox.right <= nextCell.getBoundingClientRect().left + 0.5
				};
			});
			await testInfo.attach(`table-${width}-measurements.json`, {
				body: JSON.stringify(measured, null, 2),
				contentType: 'application/json'
			});
			await page.screenshot({ path: testInfo.outputPath(`table-${width}.png`), fullPage: true });
			await testInfo.attach(`table-${width}.png`, {
				path: testInfo.outputPath(`table-${width}.png`),
				contentType: 'image/png'
			});

			// No page overflow and no horizontal scrolling where the table used to fit.
			expect(measured.docScrollWidth).toBe(measured.docClientWidth);
			expect(measured.containerScrollWidth).toBe(measured.containerClientWidth);
			// The Valuation columns kept their measured geometry.
			expect(Math.round(measured.nameWidth)).toBe(BEFORE_NAME_WIDTH[width]);
			expect(Math.round(measured.targetCellWidth)).toBe(128);
			expect(Math.round(measured.targetInputWidth)).toBe(96);
			// The marker is compact (and a usable target) and stays inside the company-identity cell.
			expect(measured.markerWidth).toBeGreaterThanOrEqual(28);
			expect(measured.markerWidth).toBeLessThanOrEqual(32);
			expect(measured.markerInsideNameCell).toBe(true);
			expect(measured.markerClearOfNextCell).toBe(true);

			// Target Price stays an editable, prominent control with its full value visible.
			const aaplTarget = page.getByLabel('Target price for SAP.DE');
			await expect(aaplTarget).toBeVisible();
			await expect(aaplTarget).toHaveValue('150.00');
			await expect(page.getByRole('columnheader', { name: 'Savings Amount' })).toBeVisible();
		});
	}

	for (const width of [1120, 1280, 1600] as const) {
		test(`the Table marker follows the company name and survives long names at ${width}px`, async ({
			page
		}, testInfo) => {
			await openApp(page, width);

			const rows = await page.evaluate(() =>
				Array.from(document.querySelectorAll<HTMLElement>('tr.stock-row')).map((row) => {
					const cell = row.querySelector('td.name') as HTMLElement;
					const text = cell.querySelector('.name-text') as HTMLElement;
					const marker = cell.querySelector('[data-research-trigger]') as HTMLElement;
					const next = cell.nextElementSibling as HTMLElement;
					const cellBox = cell.getBoundingClientRect();
					const textBox = text.getBoundingClientRect();
					const markerBox = marker.getBoundingClientRect();
					return {
						symbol: (row.querySelector('.symbol') as HTMLElement).innerText,
						title: text.getAttribute('title'),
						truncated: text.scrollWidth > text.clientWidth + 1,
						gap: markerBox.left - textBox.right,
						markerRight: markerBox.right,
						cellRight: cellBox.right,
						nextLeft: next.getBoundingClientRect().left,
						markerWidth: markerBox.width,
						markerHeight: markerBox.height,
						visible: markerBox.width > 0 && markerBox.right <= cellBox.right + 0.5
					};
				})
			);
			await testInfo.attach(`marker-placement-${width}.json`, {
				body: JSON.stringify(rows, null, 2),
				contentType: 'application/json'
			});
			await page.locator('.table-container').screenshot({
				path: testInfo.outputPath(`table-names-${width}.png`)
			});
			await testInfo.attach(`table-names-${width}.png`, {
				path: testInfo.outputPath(`table-names-${width}.png`),
				contentType: 'image/png'
			});

			expect(rows).toHaveLength(STOCKS.length);
			for (const row of rows) {
				// Always visible, full size, clear of the next cell, and a pointer-friendly target.
				expect(row.visible, row.symbol).toBe(true);
				expect(row.markerRight, row.symbol).toBeLessThanOrEqual(row.nextLeft);
				expect(row.markerWidth, row.symbol).toBeGreaterThanOrEqual(28);
				expect(row.markerHeight, row.symbol).toBeGreaterThanOrEqual(28);
				// Immediately after the name, not at the far end of the cell.
				expect(row.gap, row.symbol).toBeLessThanOrEqual(12);
				expect(row.gap, row.symbol).toBeGreaterThanOrEqual(0);
				// The full company name stays available.
				expect(row.title, row.symbol).toBeTruthy();
			}
			const longName = rows.find((row) => row.symbol === 'HEXA-B.ST');
			expect(longName?.title).toBe(LONG_NAME_STOCK.name);
			if (width === 1120) {
				// The name gives way, the marker does not.
				expect(longName?.truncated).toBe(true);
			}
		});
	}

	test('the Table marker has a complete tooltip, an accessible name and a visible focus ring', async ({
		page
	}) => {
		await openApp(page, 1280);
		const aapl = page.locator('[data-research-trigger][data-symbol="AAPL"]');
		await expect(aapl).toHaveAccessibleName('Research for AAPL: Intact. Open details');
		const title = await aapl.getAttribute('title');
		expect(title).toContain('Thesis: Intact');
		expect(title).toContain('Last review');
		expect(title).toContain('Next review period: FY2026 (Automatic schedule)');

		// Not hover-only and not colour-only: keyboard focus draws an outline, the glyph shape differs.
		await aapl.focus();
		const outline = await aapl.evaluate((element) => {
			const style = getComputedStyle(element);
			return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
		});
		expect(outline.style).not.toBe('none');
		expect(outline.width).toBeGreaterThanOrEqual(2);
		const shapes = await page
			.locator('[data-research-trigger] svg')
			.evaluateAll((svgs) => new Set(svgs.map((svg) => svg.innerHTML)).size);
		expect(shapes).toBeGreaterThanOrEqual(4);

		// The unassessed and the assessed marker say different things in words, too.
		const jpy = page.locator('[data-research-trigger][data-symbol="JPYBIG"]');
		await expect(jpy).toHaveAttribute('title', /Not assessed\. No research review/);
	});

	for (const width of [375, 768, 900] as const) {
		test(`Cards keep their fit and show a labelled status at ${width}px`, async ({
			page
		}, testInfo) => {
			await openApp(page, width);
			await expect(page.getByRole('table')).toHaveCount(0);

			const measured = await page.evaluate(() => {
				const card = document.querySelector('.stock-card') as HTMLElement;
				const cardBox = card.getBoundingClientRect();
				const markers = Array.from(card.querySelectorAll<HTMLElement>('[data-research-trigger]'));
				const marker = markers[0].getBoundingClientRect();
				return {
					docScrollWidth: document.documentElement.scrollWidth,
					docClientWidth: document.documentElement.clientWidth,
					cardScrollWidth: card.scrollWidth,
					cardClientWidth: card.clientWidth,
					markersInCard: markers.length,
					markerInsideCard: marker.left >= cardBox.left && marker.right <= cardBox.right,
					markerHeight: marker.height
				};
			});
			await testInfo.attach(`cards-${width}-measurements.json`, {
				body: JSON.stringify(measured, null, 2),
				contentType: 'application/json'
			});
			await page.screenshot({ path: testInfo.outputPath(`cards-${width}.png`), fullPage: true });
			await testInfo.attach(`cards-${width}.png`, {
				path: testInfo.outputPath(`cards-${width}.png`),
				contentType: 'image/png'
			});

			expect(measured.docScrollWidth).toBe(measured.docClientWidth);
			expect(measured.cardScrollWidth).toBeLessThanOrEqual(measured.cardClientWidth);
			expect(measured.markersInCard).toBe(1);
			expect(measured.markerInsideCard).toBe(true);
			// A finger-sized control with the status written out.
			expect(measured.markerHeight).toBeGreaterThanOrEqual(32);
			await expect(
				page
					.locator('.stock-card')
					.first()
					.getByText(/Intact|Under observation|At risk|Not assessed/)
			).toBeVisible();
		});
	}

	for (const width of [1280, 375] as const) {
		test(`the drawer fits without horizontal scrolling at ${width}px (screenshots for review)`, async ({
			page
		}, testInfo) => {
			await openApp(page, width);
			await page.locator('[data-research-trigger][data-symbol="AAPL"]').click();
			const dialog = page.locator('dialog[data-research-drawer]');
			await expect(dialog.getByRole('heading', { name: 'Current review' })).toBeVisible();
			await page.screenshot({ path: testInfo.outputPath(`drawer-view-${width}.png`) });
			await testInfo.attach(`drawer-view-${width}.png`, {
				path: testInfo.outputPath(`drawer-view-${width}.png`),
				contentType: 'image/png'
			});

			await dialog.getByRole('button', { name: 'Edit current review' }).click();
			await expect(dialog.getByRole('button', { name: 'Save correction' })).toBeVisible();
			await page.screenshot({ path: testInfo.outputPath(`drawer-form-${width}.png`) });
			await testInfo.attach(`drawer-form-${width}.png`, {
				path: testInfo.outputPath(`drawer-form-${width}.png`),
				contentType: 'image/png'
			});

			const geometry = await page.evaluate(() => {
				const panel = document.querySelector('.research-dialog .panel') as HTMLElement;
				const body = document.querySelector('.research-dialog .panel-body') as HTMLElement;
				return {
					panelWidth: panel.getBoundingClientRect().width,
					viewport: window.innerWidth,
					bodyOverflowX: body.scrollWidth - body.clientWidth,
					pageScrollsBehind: getComputedStyle(document.body).overflow
				};
			});
			expect(geometry.bodyOverflowX).toBeLessThanOrEqual(0);
			expect(geometry.panelWidth).toBeLessThanOrEqual(geometry.viewport);
			if (width === 375) {
				expect(Math.round(geometry.panelWidth)).toBe(375);
			} else {
				expect(geometry.panelWidth).toBeLessThanOrEqual(608);
			}
			expect(geometry.pageScrollsBehind).toBe('hidden');

			// Save and Cancel stay reachable while the long form scrolls.
			await dialog.getByRole('button', { name: 'Cancel' }).scrollIntoViewIfNeeded();
			await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeInViewport();
			await expect(dialog.getByRole('button', { name: 'Save correction' })).toBeInViewport();
		});
	}
});
