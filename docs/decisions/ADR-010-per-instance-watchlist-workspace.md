# ADR-010: Per-instance reactive WatchlistWorkspace

- **Status:** Accepted
- **Origin:** TASK-041 (audit, Option B), TASK-042 to TASK-044 (implementation)
- **Implementation:** Implemented
- **Recorded:** by TASK-059 from `docs/architecture/frontend-architecture-audit.md` and the pre-TASK-059 `ARCHITECTURE.md` §26.14–§26.17

## Context

By TASK-036, `+page.svelte` owned most page state, derived values, operation status and workflow
orchestration. Several tightly coupled rules (reset filter, sort and allocation on Watchlist
change; invalidate the allocation on mutations; serialize mutations) were duplicated and testable
only through Playwright.

## Decision

- Extract the presentation components first (`StockAddForm`, `InvestmentAllocationControls`,
  `StockPresentation`).
- Move the remaining coupled state and workflow lifecycle into **`WatchlistWorkspace`**, a Svelte 5
  rune class (`watchlistWorkspace.svelte.ts`) **instantiated inside the page component, never as a
  module-level singleton**.
- The workspace calls the stateless `watchlistShell` orchestration, which calls `watchlistApi`. Its
  API dependency is injected through the constructor.
- Component-local state stays local: Target Price row drafts, navigation capacity, and Table/Card
  mode.
- Presentation components never import the workspace.

## Rationale

The reset and invalidation rules are implemented once (`applyActiveWatchlistTransitionReset`) and
unit-tested against a fake API without a DOM. Per-instance construction prevents reactive state from
leaking between SSR requests or page instances.

## Alternatives considered

From the TASK-041 audit:

- **Option A**, page-owned state with component extraction only. Insufficient on its own, because
  the coupled state remained in the page.
- **Option C**, multiple independent feature stores. Rejected: the state is coupled, and stores are
  conventionally module-level singletons, which creates SSR leakage risk.
- **Svelte Context and classic `writable` stores.** Not adopted, for the same coupling and
  singleton reasons.

## Consequences and limitations

- The per-instance invariant must be preserved by every future change.
- Component-local state does not survive a remount. Because Table and Cards each mount their own
  `TargetPriceCell`s, an uncommitted Target Price edit is discarded when the presentation switches
  at the breakpoint (recorded as a finding in the [roadmap](../ROADMAP.md#additional-confirmed-findings)).
- Research will use its own, independent `ResearchWorkspace`; `WatchlistWorkspace` must gain no
  Research knowledge ([target design §10](../architecture/research-target-architecture.md#10-frontend-target)).

## Related

`ARCHITECTURE.md` §10; `docs/architecture/frontend-architecture-audit.md`; `docs/tasks/041-*` to `044-*`.
