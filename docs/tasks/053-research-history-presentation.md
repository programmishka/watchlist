# TASK-053 – Research History Presentation

**Status:** Ready  
**Dependencies:** TASK-048, TASK-049, TASK-050, TASK-051 and follow-up, TASK-052, TASK-063  
**Target release:** 4.0.0

## 1. Objective

Complete the Research feature by presenting the historical reviews of a stock in the existing Research Detail Drawer. Users must be able to understand how their investment thesis and review planning evolved without leaving the active Watchlist or losing their Valuation or Research overview state.

History is read-only. The existing Add review and Edit current review workflows remain the only mutation entry points.

## 2. Preparation and authoritative references

Read CLAUDE.md, ARCHITECTURE.md, docs/ROADMAP.md, docs/architecture/research-target-architecture.md, docs/development/research-api.md, ADR-015 and the relevant completed task records. Inspect the actual ResearchWorkspace, typed HTTP client, drawer components, shared formatters and history DTOs before implementing.

Use the implemented API and accepted domain rules as authoritative. Do not invent DTO fields or change persistence semantics to simplify the UI. Report any contract gap before expanding scope.

TASK-052 and its subsequent cross-platform layout correction are accepted for progression. TASK-063 is operational. Preserve the Research breakpoint of 1104 px and Valuation breakpoint of 1120 px.

## 3. User experience

Add a compact, accessible Current review / History navigation inside the existing drawer. Current review remains the default. Display the authoritative review count in the History label when available. Do not add a separate main view, route or drawer.

History should use a compact chronological timeline or vertically stacked review entries, newest first in the order supplied by the API. Do not reorder pages independently in the browser. The current review must be explicitly identified using its authoritative identity, not merely its position or date.

Each entry should display the available historical information:

- Review date, localized using the existing date-only formatter.
- Thesis status, using the existing status vocabulary, colors and glyphs.
- Review type: Earnings review or Event-driven review.
- Reviewed reporting period, if present, using the existing fiscal-period formatter.
- Review frequency and historical next-review plan, including manual/automatic provenance where supported by the stored snapshot.
- Monitoring focus, comment and source URL, when present.

Clearly label historical planning information as **Plan after this review** or equivalent. It must not be presented as the current schedule or recalculated using today's state. Distinguish missing values from explicitly unscheduled reviews where the contract permits. Do not fabricate unavailable historical information.

Example (illustrative data only):

```text
Current review | History (3)

13.12.2026    Current
Intact · Earnings review · FY2026
Investment thesis remains intact.
Plan after this review: FY2027 (Automatic)

24.11.2026
Under observation · Event-driven review
Regulatory developments require monitoring.
Plan after this review: FY2026

[Load more]
```

Keep the drawer header and compact read-only Valuation context consistent with TASK-051. Avoid redundant status labels, excessive cards and decorative UI. Long notes must wrap; long URLs must not cause horizontal overflow. Optional fields may be omitted when absent. External source links must use safe rendering and appropriate opener isolation; never render notes as HTML or fetch source URLs.

## 4. Lazy loading and pagination

Use the existing authenticated GET `/api/research/{symbol}/reviews` endpoint and its actual documented query/response contract. Reuse or extend the typed researchApi client as necessary.

- Do not request history on page load, summary loading, or opening the drawer in Current review mode.
- Load the first page when History is first selected. Use the existing default page size (20) and maximum (25); verify against the contract.
- Use an explicit Load more action, not infinite scrolling. Treat cursors as opaque and pass them unchanged.
- Append pages in server order; prevent duplicate review identities and concurrent duplicate page requests.
- Hide Load more when the server reports no next page. Do not infer completion from page length alone.
- Preserve loaded entries when loading another page fails; offer a targeted retry using the same cursor.
- Reuse already loaded history during navigation within the same drawer session when it is still valid. Reopening or switching symbols may start a fresh session; document the chosen bounded cache lifetime. Never show another symbol's history.
- Do not load all 200 possible reviews merely to display the first page or compute the current plan.

## 5. Consistency and request lifecycle

Extend the existing per-instance ResearchWorkspace or introduce a narrowly scoped history state owner if justified by cohesion. Keep the page composition-oriented and the WatchlistWorkspace independent. Components must not perform ad hoc fetches. No module-level reactive singleton.

Use an independent history request generation/session identity in addition to the existing summary/detail/save lifecycles. Late responses from a closed drawer, previous symbol, superseded request or previous storage generation must not overwrite current state. Cancellation is optional optimization, not the correctness mechanism.

Respect the existing generation-aware revision and revision-bound cursor contracts. If the API reports historyChanged, or the workspace knows a successful mutation invalidated loaded history, mark the history as changed and provide a clear Reload history action. Do not silently combine incompatible snapshots or claim snapshot isolation across pages. Follow the actual API contract for whether a changed page is usable; prefer stopping pagination and reloading from the first page when consistency is uncertain. Handle invalid/stale cursors without endless retry loops.

On storage-generation change, discard stale history and cursors and reload authoritative context using the existing workspace recovery behavior. Do not weaken existing mutation conflict or idempotency guarantees.

A save completing after drawer closure, symbol change or view switch remains a successful save; history navigation must not cancel or misreport it. Successful append/correction invalidates history for the affected symbol only, including when a backdated append changes the earnings anchor but not the current review. An idempotent replay must not create duplicate history entries.

## 6. Interaction and state semantics

Provide distinct states for initial loading, authoritative empty history, initial failure with Retry, loaded history, loading more, page failure, and changed history. An unavailable response is not empty history. Preserve already loaded entries on recoverable pagination errors and identify them as potentially stale when appropriate.

History navigation must not silently discard a dirty review draft. Reuse existing discard confirmation and unresolved-save handling. Do not introduce historical edit/delete buttons. The existing current-review correction action remains in Current review mode.

Opening the drawer from either Valuation or Research must expose the same history experience. Preserve the selected overview, filters, sorts, allocation and existing responsive behavior. A resize must not reset history, scroll unnecessarily or issue duplicate requests. A watchlist transition must follow existing drawer lifecycle rules.

## 7. Responsive design and accessibility

Reuse native dialog behavior and existing styling conventions. History navigation must be keyboard accessible, have an explicit selected state, and expose meaningful accessible names. Use semantic headings and list structure; do not rely on color alone for thesis status or current-review identity.

Provide visible focus, accessible loading/error announcements, usable touch targets and sensible focus handling after loading more or retrying. Preserve Escape, close and focus restoration behavior. Keep the drawer header and actions usable at small widths and ensure long content scrolls within the drawer without horizontal overflow.

Review actual screenshots at representative desktop and mobile widths (at least 1280 and 375 px), including long notes, multiple pages and error states. Measure intermediate widths and report which were visually inspected versus measured only. No new UI or icon library.

## 8. Testing

Add focused unit tests for history state and client mapping, using deterministic deferred promises for races. Cover:

- No eager history request; first activation and reuse.
- Empty, loading, failure, retry and end-of-history states.
- Multiple pages, opaque cursor forwarding, ordering, deduplication and duplicate-click protection.
- Pagination failure preserves entries; retry uses the correct cursor.
- Late responses after close, symbol change, reload or generation change.
- historyChanged and successful mutation invalidation, including backdated append and correction.
- Current review identification and historical snapshot rendering without recalculation.
- Dirty draft and pending-save behavior during navigation.

Add targeted Playwright coverage for the user-visible workflow, including opening from both overview modes, lazy loading, pagination, retry/reload, historical details, responsive layout, keyboard navigation and preservation of existing state. Use synthetic fixtures only. Do not weaken existing assertions or increase timeouts/retries to obtain passing results.

Existing API/storage contracts should remain unchanged. Run targeted integration tests if any affected boundary warrants them; explain if none are needed.

## 9. Verification policy (TASK-063)

Follow the current CLAUDE.md CI-backed policy, not the historical full-suite requirements from older tasks.

Locally run targeted affected unit and E2E tests, relevant integration tests where justified, and `npm run check`, `npm run lint`, `npm run build`. Full local suites are not routinely required; justify any additional full execution. Do not repeat successful runs merely to demonstrate stability.

GitHub CI will run the complete six-command regression verification after the Product Owner commits and pushes a PR into develop. Explicitly distinguish local results from pending remote CI. Investigate and report unresolved failures; do not claim that remote CI passed or that a failure is pre-existing without evidence.

TASK-062 remains responsible for the systematic E2E reliability investigation, including Vite generated-file reloads and CI retry semantics. Preserve any new evidence for that task without expanding this feature task into a stress-testing exercise.

## 10. Documentation

Update existing architecture sections in place only where the implemented behavior changes. Update the Research target design, README and API/development documentation where materially necessary. Do not append a task chronicle to ARCHITECTURE.md or duplicate authoritative rules.

Update docs/ROADMAP.md and the task record to reflect technical completion, pending CI and Product Owner acceptance separately. Keep TASK-062 next in the execution order, followed by TASK-064 and the remaining agreed roadmap. Preserve the deferred security, operational and release requirements.

## 11. Non-goals

- No historical review editing or deletion, export/import, cross-watchlist history, or calendar-based due-date calculation.
- No new scheduling rules, domain boundaries, REST endpoints, schema migrations or persistence changes.
- No changes to Target Prices, Savings Amount, investment allocation or Valuation behavior.
- No CI workflow, dependency, GitHub settings or deployment changes.
- No staging, committing, pushing, merging, remote resource access or deployment.
- Do not begin TASK-062 or any subsequent task.

## 12. Acceptance criteria

1. History is accessible in the existing drawer from both overview modes and loaded only on demand.
2. Historical entries accurately reflect authoritative data and stored planning snapshots; the current review is unambiguous.
3. Keyset pagination, retry and changed-history reload work without duplicate entries or misleading consistency claims.
4. Independent request lifecycles prevent stale responses and preserve existing save/draft semantics.
5. Desktop and mobile presentation is readable, accessible and free of horizontal overflow in tested cases.
6. Existing Valuation and Research workflows and breakpoints remain intact.
7. Targeted local verification, check, lint and build pass; unresolved findings are explicitly reported.
8. Documentation follows the maintenance policy and records technical completion separately from remote CI and acceptance.

## 13. Completion report

Report files changed, component/state ownership, actual DTO fields and pagination behavior, cache lifetime, consistency handling, screenshots/viewport evidence, test commands and results, pending GitHub checks, assumptions, deviations and unresolved findings. Mark technical completion according to CLAUDE.md; do not claim Product Owner acceptance or remote verification.

Suggested branch: `feature/053-research-history` (Product Owner creates and manages the branch). Stop after implementation and local verification for review.
