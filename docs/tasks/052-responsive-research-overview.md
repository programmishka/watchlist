# TASK-052 — Responsive Research Overview

**Status:** Done  
**Target release:** 4.0.0  
**Prerequisites:** TASK-051, its UX follow-up and fiscal-year preselection addendum are technically complete and accepted upon handover of this task.

## 1. Objective

Provide a compact, responsive overview of the fundamental Research status of the active Watchlist. The user should immediately understand which companies have been assessed, which require attention, and which fiscal reporting periods are planned for review.

Valuation remains the primary investment and savings-allocation workspace. Research complements it without changing its financial calculations, allocation, or existing presentation.

## 2. Preparation and architecture constraints

Read CLAUDE.md, ARCHITECTURE.md, docs/ROADMAP.md, the Research target architecture, relevant ADRs, docs/development/research-api.md and the TASK-051 records. Inspect actual components, DTOs and workspace methods before implementation. Reuse existing formatting, status classification, API client, revision handling and drawer workflows. Do not invent a parallel Research state model or change accepted API contracts.

Keep WatchlistWorkspace independent of Research. ResearchWorkspace owns Research-specific filter/sort state and derives the overview from active membership and existing summaries. Page-level composition coordinates the two workspaces. Keep presentation components focused on rendering and interaction. Use per-instance reactive state, never module-level mutable singletons. Component names below are suggestions, not mandatory file names.

## 3. View navigation

- Add an accessible Valuation / Research segmented view switch immediately below the Watchlist navigation. Valuation is the default on initial page load.
- Both views refer to the same active Watchlist. Watchlist navigation and creation remain available in either view.
- Show the existing Valuation toolbar only in Valuation; show Research-specific controls only in Research. Do not duplicate stock management or allocation controls in Research.
- Preserve Valuation filter, sort, allocation and existing workflow state when switching views. Preserve Research filter and sort when switching views within the same Watchlist.
- Proposed explicit reset policy: on successful active-Watchlist change, reset Research company filter, status filter and sort to their defaults; keep the selected view. Failed transitions preserve the previous view and state. Do not alter existing Valuation reset rules.
- Switching views must not trigger redundant requests, clear an allocation, mutate data or close an existing Research drawer merely because its underlying presentation changed.
- Use accessible native controls with a programmatically identifiable selected state and visible keyboard focus.

## 4. Research dashboard

Place a compact dashboard above the Research table/cards and below the view switch. Do not add it to Valuation.

Display four primary status tiles, in this order: Intact, Under observation, At risk, Not assessed. Each displays its count, label and existing status glyph/colour. Counts describe the complete active Watchlist membership, not the filtered rows. Clicking a tile selects that status; clicking the selected tile again restores All statuses. The status dropdown and tiles share one state. Selected state must be discernible without colour and exposed to assistive technology (e.g. aria-pressed).

Use the existing seven-state classification consistently. Loading, Research unavailable and Research not loaded are not Not assessed. Display a compact separate coverage/availability line when any of these technical states exist, with counts and a Retry action for failed summary loads. Expose technical states in the status filter so those rows remain discoverable. Do not present an unknown count as a confirmed zero: clearly label incomplete coverage, and distinguish confirmed counts from unavailable data. No fabricated assessments.

The sum of confirmed status counts plus technical-state counts must equal the active membership count, including uncovered/truncated symbols. Empty membership has zero counts and no summary request. Avoid double counting and never count data belonging to a different Watchlist. A successful save updates the relevant status and counts using existing revision-safe merge semantics.

Keep tiles compact: four across where space permits, two across or stacked where needed. No horizontal scrolling. No charts or decorative dashboard elements that consume unnecessary vertical space.

## 5. Filtering and sorting

Provide a company-name filter (reuse existing matching semantics and bounded input policy), an All statuses dropdown, and a clear way to restore all rows. Combine filters with AND semantics. Dashboard tile selection is equivalent to dropdown selection. Filters are client-side only and never affect Valuation or allocation.

Default Research sort: company name ascending (proposed to match Valuation). Support sorting by Symbol, Name, Thesis status, Last review, Latest reviewed earnings period, Review frequency and Next review period. Desktop uses accessible sortable headers; Cards use a labelled sort selector and direction control. Reuse comparator conventions where applicable; keep stable ties and missing values last in both directions. Use semantic values rather than formatted display strings.

For fiscal periods compare fiscal year then the shared checkpoint mapping (Q2/H1 and Q4/H2/FY are equivalent checkpoints); preserve original labels for display. Last review sorts by canonical date-only value. For thesis status use an explicit documented order (proposed ascending: At risk, Under observation, Intact, Not assessed, then technical unknown states); for frequency use a documented semantic order. Keep technical unknown states distinct from confirmed absence. Do not infer due dates, overdue status or actual cross-company chronological urgency from fiscal periods.

Display a consistent footer: Total: N stocks · Filtered: M stocks when filtering is active, following existing count conventions. Distinguish an empty Watchlist from no matching rows, loading and unavailable Research. Provide a clear-filter action for no matches.

## 6. Research table and cards

Desktop table columns, in order:

| Column | Content |
| --- | --- |
| Symbol | Canonical stock symbol |
| Name | Company name |
| Thesis status | Existing status glyph and text; accessible drawer entry |
| Last review | Locale-formatted review date |
| Latest reviewed earnings period | Fiscal earnings anchor from summary, not necessarily the current review's own reporting period |
| Review frequency | Human-readable resolved frequency |
| Next review period | Prominent planned fiscal period; automatic/manual distinction where available |

Use only information actually supplied by existing summary DTOs. Do not fetch each stock's detail or history to populate the overview. If a desired field is not available, report the discrepancy rather than silently mislabelling another field or expanding the API. Use shared date and fiscal-period formatters from TASK-051 follow-up. Missing values use the existing placeholder; distinguish confirmed Not scheduled from unknown/unavailable data. Long names and truncated values retain accessible full text and appropriate tooltips.

Cards show the same information, with symbol/name and thesis status in the header, next review period prominent, and remaining review details in a compact grid. Reuse the same row model, filters and sorting. Do not render both interactive presentations simultaneously. Provide an obvious keyboard-accessible entry to the existing drawer for every stock, including unassessed or unknown stocks. No separate edit form, history button or new mutation workflow.

## 7. Responsive layout and accessibility

Measure the actual minimum usable Research table width before selecting its independent breakpoint. Do not assume the Valuation breakpoint of 1120 px is appropriate. Keep the existing Valuation breakpoint and column sizing unchanged. Use two-column Cards where content fits and one column on narrow screens. The page, dashboard, controls and stock presentation must not require horizontal scrolling.

Verify at 375, 768, 900, 1120, 1280 and 1600 px, and immediately on both sides of the measured Research breakpoint. Include long names, long fiscal labels, large counts, technical states and keyboard focus. Test zoom/narrow layout where practical. Preserve the existing page-owned drawer and its draft across responsive changes; restore focus to a sensible visible trigger if the original trigger is unmounted. Keep English UI labels and existing locale-aware formatting. No new UI library.

## 8. Data lifecycle and consistency

Reuse the active Watchlist summary request initiated by TASK-051. Switching view, filtering, sorting or resizing must not make new requests. A missing or failed summary request must use existing load/retry mechanisms; do not introduce a second fetch path. Empty Watchlists issue no summary request. No per-row request fan-out.

Preserve independent request generations, storage-generation handling, revision-safe merges and unresolved save lifecycles. Late responses from a prior Watchlist must not populate the current overview. A save for a stock no longer visible may complete normally, without overwriting an unrelated drawer or status. Do not treat a truncated membership response as confirmed absence. A Research failure must never disable Valuation. Reuse existing authoritative membership and summary coverage rules.

## 9. Testing

Add focused unit tests for overview derivation, all seven states, count reconciliation, incomplete coverage, filter composition, sort directions, missing-last and stable ties, fiscal checkpoint equivalence, and view/Watchlist transition semantics. Use deterministic deferred promises for relevant stale-response and save races, without duplicating existing workspace coverage unnecessarily.

Add persistent Playwright coverage for default view, switching both ways with preserved state and allocation, dashboard counts and tile/dropdown synchronization, combined filters, sorting in Table and Cards, empty/no-match/loading/error/truncated states, Retry, drawer access and successful mutation updating overview, no extra requests on switch/filter/sort/resize, Watchlist transitions, responsive fit and keyboard access. Mock API responses at the browser network boundary as in existing suites. Ensure request-count baselines account for Research settling without weakening existing Valuation assertions.

Run on the final tree:

```sh
npm run test
npm run test:integration
npm run test:e2e
npm run check
npm run lint
npm run build
```

Report all failed and repeated runs honestly. Capture traces for intermittent failures where possible; do not raise timeouts, add retries or weaken assertions merely to obtain a green run. Record unresolved failures and evidence for TASK-062; do not claim a failure is pre-existing without evidence. A known reproducible product regression or unmet acceptance criterion blocks completion.

## 10. Documentation and roadmap

Follow the documentation maintenance policy in CLAUDE.md. Update existing architecture sections in place to describe the implemented Research overview, ownership, filtering/sorting, coverage and measured breakpoint. Update README and the Research target design only where implementation status or user-facing features changed. Record TASK-051 follow-up/addendum acceptance and TASK-052 completion as appropriate.

Add proposed TASK-062 — E2E Reliability and Race Condition Investigation to docs/ROADMAP.md after TASK-053 and before TASK-060/061 and the final audits. Carry forward intermittent failures from TASK-049 through TASK-051 and its follow-ups, including sorting under parallel load, stock cards, disabled Add Stock, allocation visibility, execution-context and page-load errors. Require trace-based diagnosis, hydration/event/busy-state analysis, test isolation and host-load assessment. Do not execute TASK-062 here. Preserve all other roadmap items and decision states.

## 11. Non-goals

- Research history UI (TASK-053), notifications, actual due dates or earnings calendars.
- Cross-Watchlist aggregation, new Research data fields, provider calls, API/storage/domain changes.
- Changes to financial calculations, allocation, Target Price draft ownership or existing Valuation behaviour.
- Reimplementation of fiscal-year preselection or the completed TASK-051 UX follow-up.
- Broad refactoring, dependency upgrades, production deployment or remote resource access.

## 12. Acceptance criteria

1. Valuation is default; both views are accessible and preserve their independent state on view switch.
2. Dashboard accurately represents the full active membership, including incomplete coverage; tiles and dropdown share filter state.
3. Research filters and semantic sorting work consistently in Table and Cards without affecting Valuation.
4. Overview fields are accurate, locale-formatted and do not misrepresent fiscal periods as calendar due dates.
5. Measured independent breakpoint and responsive layouts have no horizontal overflow; Valuation layout is unchanged.
6. Existing drawer is reused and its draft/save lifecycle survives presentation changes.
7. No redundant summary requests or per-stock detail fan-out; stale responses and failures remain isolated.
8. Tests cover new behaviour and all required verification commands are executed successfully; unresolved failures are explicitly reported.
9. Documentation is maintained in place and TASK-062 is recorded as proposed.
10. No out-of-scope changes, remote operations, staging, commits or pushes.

## 13. Completion report

Report files and responsibilities, actual DTO fields used, view and reset policies, dashboard counting rules, sorting order, measured breakpoint and width results, visual review (distinguish screenshots from numeric assertions), accessibility checks, request counts, tests and all intermittent failures, documentation changes, assumptions and deviations. Identify any acceptance criterion not met. Mark Done only after technical completion under CLAUDE.md; Product Owner acceptance remains separate. Stop before TASK-053. Leave changes in the working tree for manual review.

## 14. Completion report

Technical completion only; Product Owner acceptance is a separate step. Stopped before TASK-053. Nothing was staged, committed, pushed or deployed, and no remote resource was touched.

### Files and responsibilities

| File | Responsibility |
| --- | --- |
| `src/lib/client/researchOverview.ts` | Pure model: seven-state classification, row model, count reconciliation, filtering, semantic sorting, cell wording, measured breakpoint |
| `src/lib/client/researchWorkspace.svelte.ts` (changed) | Overview filter and sort state, `overviewFor()` derivation, tile and dropdown actions, Watchlist-change reset |
| `src/routes/+page.svelte` (changed) | Page-level view state and composition of the two workspaces |
| `WorkspaceViewSwitch`, `ResearchDashboard`, `ResearchOverviewControls`, `ResearchOverviewPresentation`, `ResearchOverviewTable`, `ResearchOverviewCards` (`src/lib/components/`) | Presentation and interaction only |
| `researchOverview.spec.ts`, `researchOverviewWorkspace.spec.ts`, `tests/e2e/research-overview.spec.ts` | New tests |
| `ARCHITECTURE.md`, `README.md`, `docs/ROADMAP.md`, `docs/architecture/research-target-architecture.md`, `CLAUDE.md` | Documentation (see below) |

No change to `WatchlistWorkspace`, the Valuation components, the API, storage, domain or shared modules.

### DTO fields used

Only the existing summary (`ResearchSummary`) through the workspace's `indicatorFor`: `thesisStatus`, `lastFundamentalReviewDate`, `lastReviewedEarningsPeriod`, `reviewFrequency`, `nextReviewPeriod`, `nextReviewPeriodSource`. Company names come from the loaded Watchlist rows. No field was missing; no detail or history request is made.

### View and reset policy

Valuation is the default. The view is page state, survives a Watchlist change and makes no request. Research company filter, status filter and sort reset to their defaults (Name ascending) when the membership sync sees another Watchlist ID (a successful change); a failed switch never reaches the sync and preserves everything. Filters are scoped to their Watchlist, so another Watchlist never renders with the previous filter. Valuation reset rules are untouched. The Research reset is the *proposed* policy of §3, implemented as proposed.

### Counting and sorting

Seven states, each stock counted once; confirmed + technical = membership (unit-tested, including truncation and failure). Counts always describe the whole membership. While no stock is confirmed the tiles show a dash instead of `0`. Sorting: semantic values, ties in membership order in both directions, missing values last in both directions. Thesis status At risk, Under observation, Intact, Not assessed, then technical states (last in both directions); frequency Quarterly, Semi-annually, Annually; fiscal periods by year then shared checkpoint (Q2/H1, Q4/H2/FY tie); Last review by `YYYY-MM-DD`.

### Measured breakpoint

The table needs 1024 px of container (64rem: columns of 53rem plus an 11rem Name floor) plus the 2rem page inset, so the Research breakpoint is **1056 px**. Scan with a long name: a first attempt (60rem, 7.5rem frequency column) clipped "Semi-annually" and left Name at 128 px, so it was widened. At 1052 px the container is 1020 px for a 1024 px table (overflow); at 1056 px it fits, Name 176 px. Valuation (1120 px) is unchanged. Numeric assertions (no page, container or tile overflow, correct presentation) at 375, 768, 900, 1055, 1056, 1120, 1280 and 1600 px, plus a crowded-data check (long names, 12 extra stocks, mixed states) at 375, 1055 and 1056 px and a clipped-cell check at 1056 px.

### Visual review

Screenshots at 375, 768, 1056 and 1280 px were captured with a temporary spec (removed); I **viewed** 375 and 1280 px (tiles, coverage line, table and card layout, ellipsised long name, dashes). The 768 and 1056 px captures were not opened; those widths are covered by the numeric assertions only.

### Accessibility checks (asserted in E2E)

Radio switch with programmatic checked state and arrow-key operation; visible focus on the segment (computed outline); tiles with `aria-pressed`, a check mark and accessible names containing the count; keyboard operation (Enter, Space) and focus ring; `aria-sort` on headers and the labelled Cards sort selector and direction button; every stock has a keyboard entry to the drawer with focus returned; one control per stock (the unmounted presentation adds none).

### Requests

E2E asserts: switching views, filtering, sorting, tile selection and resizing add no `/api/*` request; one summaries request per Watchlist; no detail request; an empty Watchlist makes none; a successful save updates the overview without a reload.

### Tests

New: 25 unit tests (`researchOverview.spec.ts`), 14 workspace tests with deferred promises for stale-response and save races (`researchOverviewWorkspace.spec.ts`), and 21 E2E specs run in the desktop and mobile projects (39 new passes, 3 project-specific skips).

Final tree, each executed once: `npm run test` 1,966 passed (77 files); `npm run test:integration` 95 passed; `npm run test:e2e` 506 passed, 126 skipped, 0 failed (1.7 min); `npm run check` 0 errors; `npm run lint` clean; `npm run build` succeeded.

### Failed and repeated runs (honest account)

1. Full E2E before the new spec: 467 passed.
2. Full E2E on the final tree: **4 failed** (`research-drawer.spec.ts:299`, `watchlist-management.spec.ts:369` desktop; `research-indicators.spec.ts:206`, `research-overview.spec.ts:337` mobile); 502 passed. Not traced at the time. The four, run again alone: 8 passed. Two repeats of the four spec files: one run with 1 failure (my Watchlist-transition spec), one clean.
3. Targeted repeated runs of my own spec with traces (about 25 runs of 126 tests): roughly one run in three had one to three failures (for example a 30 s click timeout, "Execution context was destroyed", an unexpected second summaries request). **Every failing trace inspected shows a second `[vite] connecting…`, i.e. a page reload during the test.** Running the dev server with its log captured showed Vite broadcasting `page reload` for `.svelte-kit/generated/*` files mid-run (and for `playwright-report/*` at run end). A file poll found no changed file under `src/`, `tests/` or the repository root in that window, so what rewrites the generated files is **not identified**.
4. Control: untouched specs (`research-indicators`, `research-drawer`, `watchlist-sorting`), 246 tests per run, two runs with traces: all passed, no reload in any trace. This does not prove the other specs are immune, and it does not prove my spec is the trigger; I do **not** claim the failures in (2) for untouched specs are pre-existing.
5. Final full E2E run (after the CLAUDE.md verification-efficiency policy took effect): green.

The failure mode is also described in the TASK-051 follow-up record (§14, first run after a source edit). The evidence is recorded for **TASK-062** in `docs/ROADMAP.md`. No timeout, retry or assertion was changed to obtain a green run. I consider this an unresolved test-infrastructure risk, not a known product regression: the app has no reload path and the failures coincide with Vite reloads, but this is inference from traces and the dev-server log.

### Documentation changes

`ARCHITECTURE.md` (§1.2, §10.1, §10.6 new *Research Overview* subsection, §16, intro), `README.md`, the Research target design (status only), `docs/ROADMAP.md` (TASK-051 follow-up acceptance recorded, TASK-052 Done, proposed TASK-062 added after TASK-053 with the carried-forward failures and the evidence above; other items and decision states untouched except TASK-057's dependency list) and `CLAUDE.md` (a *Verification Efficiency* policy, requested by the Product Owner during this task).

### Assumptions and deviations

- Not assessed tiles show a dash while nothing is confirmed (spec: never present unknown as confirmed zero).
- The status dropdown lists technical states only while present or selected.
- Ties keep membership order (not the previous sort order), matching Valuation.
- Technical states sort last in both directions (they are unknown, not a rank).
- Research status is also shared by symbol across Watchlists (existing merge semantics: a confirmed assessment is never replaced by an absence), which the E2E data respects.
- The existing Valuation-only Research banner stays in Valuation; Research uses the coverage line.
- No acceptance criterion is unmet. Criterion 8 is met with the caveat above about intermittent infrastructure failures.
