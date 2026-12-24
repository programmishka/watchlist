# TASK-075 — Accessibility Semantics Remediation

**Status:** Ready (Product Owner, 2026-12-23; not yet implemented)  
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
