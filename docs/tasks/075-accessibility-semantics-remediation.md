# TASK-075 — Accessibility Semantics Remediation

**Status:** Done (local technical completion, 2026-12-24; GitHub CI, Product Owner acceptance and the deployed recheck in TASK-056 B5-4 pending)  
**Source:** TASK-056 Phase B, B2-2 Lighthouse audit (2026-12-23), [B2 record](056-phase-b-remote-operational-verification.md#162-browser-results-product-owner-2026-12-23)  
**Release:** 4.0.0. Schedule before the production release; it does not block TASK-056 B3.

## 1. Objective

Fix the three accessibility findings that Lighthouse 13.4.1 (axe) confirmed on the deployed candidate
(mobile navigation audit, empty-Watchlist state, accessibility score 89). Preserve the existing
appearance, behaviour and keyboard navigation.

## 2. Findings

| # | Rule (axe impact) | Finding | Source |
| --- | --- | --- | --- |
| 1 | `aria-required-children` (critical) | The Watchlist `role="tablist"` contains the active tab's destructive delete `<button>` (inside a `span.tab-item`), which is not a valid tablist child | `src/lib/components/WatchlistTabs.svelte` |
| 2 | `document-title` (serious) | The document has no non-empty `<title>` | `src/routes/+layout.svelte`, `src/app.html` |
| 3 | `landmark-one-main` (moderate) | The page has no `main` landmark | Route layout and page markup |

## 3. Requirements

1. **Tablist structure.** Only `role="tab"` elements may be owned by the tablist. Move the delete
   control out of the tablist, or use another valid ARIA pattern, keeping:
   - the visual placement next to the active tab;
   - its accessible name (`Remove watchlist "<name>"`);
   - the existing delete confirmation and explicit-target safeguards (TASK-069);
   - the busy and disabled states;
   - that clicking delete never selects a tab (the TASK-034 reason for the sibling layout);
   - the current tab and overflow-disclosure behaviour (TASK-035).

   Do not nest interactive elements.
2. **Document title.** Use a stable, non-empty application title, set once (for example in the root
   layout's `<svelte:head>`). No user data in the title.
3. **Main landmark.** Exactly one `main` landmark containing the primary content, without layout or
   breakpoint changes.
4. No CSP relaxation (no `unsafe-inline`), no new production dependency, no API or storage change.

## 4. Verification and acceptance

- Regression tests under `tests/e2e/` (the affected specs, for example `watchlist-tabs.spec.ts`), with
  API responses mocked as usual. They assert:
  - the tablist owns only tabs, and the delete control is still reachable by role and name and still
    confirms deletion of the explicit target;
  - the document title is non-empty;
  - exactly one `main` landmark exists.
- Existing tab, deletion, overflow and responsive specs still pass unchanged in intent.
- **Approved (Product Owner, 2026-12-23):** a development-only axe integration (for example
  `@axe-core/playwright` as a dev dependency) for automated accessibility assertions in the E2E suite.
  It is not a production dependency. Pin it like the other dev dependencies, and keep the role and
  structure assertions as well.
- Accessibility recheck: a Lighthouse accessibility audit (mobile and desktop) of a local production
  build, or of the candidate if the Product Owner deploys it, shows none of the three findings.
- `npm run check`, `npm run lint` and `npm run build` pass; the complete suite runs in GitHub CI.

## 5. Out of scope

Lighthouse's informative security suggestions (HSTS, COOP and Trusted Types headers, and `unsafe-inline`
for backward compatibility), SEO and bundle size. These are recorded in the TASK-056 B2 record.

## 6. Implementation record (2026-12-24)

Implemented on `feature/075-Accessibility-Semantics` against the detailed implementation specification
the Product Owner supplied on 2026-12-24 (phases A–D, test requirements and acceptance criteria). This
section records local technical completion only; GitHub CI, Product Owner acceptance and the deployed
verification are separate, later steps.

### 6.1 Baseline (before any change)

A temporary axe diagnostic (removed afterwards) on the unmodified app, both Playwright projects, with
mocked data (three Watchlists, the active one empty and populated), reproduced exactly the three B2
findings: `aria-required-children` (critical, target `.tabs`), `document-title` (serious, `html`) and
`landmark-one-main` (moderate, `html`). The only other violation of a full axe scan was `region`
(best-practice, moderate: content outside any landmark), a consequence of the missing `main`. The new
`accessibility.spec.ts`, run against the unmodified app, failed its title, landmark and tablist-ownership
assertions in both projects.

### 6.2 Changes and rationale

| File | Change |
| --- | --- |
| `src/lib/components/WatchlistTabs.svelte` | The tablist now contains only the `role="tab"` buttons; the `span.tab-item` wrappers are gone. The delete button is rendered once, for the active Watchlist, as the next sibling of the tablist inside the existing `.tabs` flex row. The tablist uses `display: contents`, so the tabs and the delete button are items of the same row, and CSS `order` (tabs after the active one `order: 2`, delete `order: 1`) renders the delete button directly after the active tab. A `-0.05rem` start margin keeps the former 0.2rem tab-to-delete spacing inside the 0.25rem row gap. Accessible name, `aria-busy`, disabled state and the `onDeleteActive` callback are unchanged. |
| `src/routes/+layout.svelte` | `<title>Watchlist</title>` in the root `<svelte:head>`: stable, server-rendered, no user data. |
| `src/routes/+page.svelte` | One native `<main>` wraps everything below the `<header>` (notices, loading and error states, the Watchlist bar, the view switch, empty states and content). The header stays the banner landmark; the modal Research `<dialog>` stays outside `main`. `main` is unstyled, so it adds no box geometry. The large textual diff is re-indentation; `git diff -w` shows 9 added and 2 removed lines. |
| `tests/e2e/accessibility.spec.ts` | New regression spec (6 tests, both projects). |
| `package.json`, `package-lock.json` | `@axe-core/playwright` `^4.14.1` as a dev dependency (caret, like the other dev dependencies; exact pins are documented exceptions). The lockfile adds exactly `@axe-core/playwright` 4.14.1 and `axe-core` 4.14.1, both `dev: true`, MPL-2.0. Compatibility: requires Node.js ≥ 22.12.0 (local 26.8.1, CI 24.24.0) and `playwright-core >= 1.0.0` (installed 1.62.1). No other package changed; no overrides or forced resolution. |
| `ARCHITECTURE.md`, `docs/development/development-guide.md`, `docs/ROADMAP.md` | Updated in place (navigation and accessibility semantics, testability; how to run and maintain the axe checks; status). |

Alternatives rejected: `aria-owns` re-parenting (axe still counts DOM children as owned, and it is ARIA
where native structure suffices); nesting the delete control in the tab (nested interactive content, and a
delete click would select the tab); a roving-tabindex tab pattern (changes keyboard navigation, out of
scope); moving the delete control to the end of the row (changes the visual placement).

### 6.3 Regression coverage (`tests/e2e/accessibility.spec.ts`)

axe runs with exactly the three remediated rules (no rule disabled, nothing excluded) and every scan also
asserts that each applicable rule appears in axe's `passes`, so an inapplicable rule cannot pass silently.

| Test | States | Asserts |
| --- | --- | --- |
| Server-rendered title | no Watchlists | the SSR HTML contains `<title>Watchlist</title>`; `Watchlist` after hydration |
| No Watchlists | empty application | one `main` (native, no `role="main"`), banner header, create form inside `main`, axe clean |
| Empty Watchlist (B2 audit state) | one empty Watchlist, delete present | the tablist owns one tab and no button; the delete control is reachable by role and name; tab selected; tablist inside `main`; all three rules pass |
| Populated Watchlists | three Watchlists, active in the middle, stocks loaded | tab names and `aria-selected` preserved; one delete control, outside the tablist, directly right of the active tab on the same row (desktop: before the next tab); mobile: only the active tab direct; all three rules pass |
| Delete control | three Watchlists | keyboard focus and Enter open the confirmation; dismiss deletes nothing and keeps the selection; accept deletes exactly the captured ID `wl-2` (TASK-069) |
| Loading and error | metadata held, then 500 | one `main` while loading and after the error, both inside `main`; axe clean |

### 6.4 Visual and functional regression evidence

- **Geometry:** a temporary diagnostic (removed afterwards) measured the boxes of every tab, the delete
  control, the overflow toggle, the create input, the Watchlist bar, the heading, the view switch, the
  stock presentation and the count line at 375, 768, 1024, 1280 and 1600 px for four tab layouts (three
  Watchlists with the active one in the middle; 13 Watchlists with overflow; five long names wrapping onto
  several rows; a single Watchlist), first on the original code and then on the changed code. All 20
  scenarios match within 0.02 px, with no structural difference (same elements, rows and wrapping).
- **Functional specs:** `accessibility`, `watchlist-tabs`, `watchlist-management`, `responsive-layout`,
  `ui-polish`, `security-headers`, `research-layout`, `research-overview`, `watchlist-filtering`,
  `watchlist-sorting` and `investment-allocation`, both projects: 260 passed, 62 skipped (existing
  per-project skips), 0 failed, 0 flaky. These cover selection, active-tab indication, the overflow
  disclosure with keyboard and Escape, creation, deletion confirmation and cancellation, explicit-target
  deletion, failed deletion, duplicate-submission protection, responsive navigation without horizontal
  overflow, and Valuation/Research navigation. No existing test was changed.
- **Security:** no change to the CSP module, `hooks.server.ts`, `vite.config.ts` or the CI workflow;
  `security-headers.spec.ts` passed. The built output (`.svelte-kit/cloudflare`, `.svelte-kit/output`)
  contains no axe code (the only text match, in a source map, was `wideQuery`).

### 6.5 Local verification

| Check | Result |
| --- | --- |
| `npm run check` | passed (0 errors, 0 warnings) |
| `npm run lint` | passed |
| `npm run build` | passed; `<title>Watchlist</title>` is in the server layout output |
| `npm audit --audit-level=high` | 0 vulnerabilities before and after the dependency change |
| Playwright | as in 6.4 (local configuration: no retries) |
| Unit and integration tests | not run: no business logic, application service, persistence or API boundary changed, and no unit test covers the changed components |

Pending in GitHub CI: the complete suite (Static Analysis, Unit Tests, Storage Integration, Browser Tests,
Build Verification, Dependency Audit, Dependency Review, CodeQL) and the CI Gate.

### 6.6 Limitations and deviations

1. **Tab order of the delete control (inherent to the fix).** A tablist's children are contiguous in the
   DOM, so a control outside it can only precede the first tab or follow the last. The delete control now
   follows the last directly visible tab in the Tab sequence. On mobile (one direct tab) and whenever the
   active tab is the last direct tab, the sequence is unchanged. On wider screens with tabs after the
   active one, Tab reaches the later tabs first and then the delete control, which is drawn next to the
   active tab. Every control stays reachable and operable, and the control's accessible name identifies
   its target. Reaching it straight from the active tab would need the roving-tabindex tab pattern, which
   is out of scope here.
2. **Row wrapping.** The active tab and the delete control used to wrap as one unit; they are now
   separate flex items. In theory a full row could wrap the delete control alone onto the next line. This
   did not happen in any measured scenario (6.4), including the multi-row long-name layouts.
3. **Lighthouse recheck (§4).** No Lighthouse audit was run locally: the normal local preview of the
   built Worker fails closed without Cloudflare Access, an authenticated local run would need the
   temporary synthetic-JWT setup that is not scripted (see the development guide, "Local runtime modes"),
   Lighthouse is not a project tool, and remote audits are outside this implementation. The axe checks above (the engine behind Lighthouse's
   accessibility audits) stand in locally. The authenticated Lighthouse recheck (mobile, empty-Watchlist
   scenario as in B2) is carried forward to TASK-056 B5-4.
4. **Unrelated findings.** With the three rules fixed, a full axe scan (all default rules) of the empty and
   populated states in both projects reports no violations; `region` is resolved too. No other finding was
   recorded.
