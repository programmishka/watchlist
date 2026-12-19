# TASK-069 — Explicit Watchlist Deletion Target

**Status:** Done (local technical completion; GitHub CI and Product Owner acceptance pending)  
**Finding:** SDI-01 (Medium, release blocker)  
**Prerequisite:** TASK-055 audit completed; work from current `develop`.

## 1. Context and objective

The TASK-055 audit reproduced a destructive-operation defect: `DELETE /api/watchlists/active` deletes the server's currently active Watchlist rather than the Watchlist the user confirmed deleting. A stale tab can confirm deletion of A while another tab has selected B; B is then deleted. No concurrent write is required to reproduce this defect.

Make deletion explicitly resource-addressed. Preserve the existing UI and KV architecture. This task resolves SDI-01, not the general KV lost-update finding SDI-02.

## 2. Inspect the existing implementation

Trace the deletion flow from the confirmation dialog through WatchlistWorkspace, client API/shell, route, service and repository. Inspect the current identifier grammar, error mapping, active-selection fallback, last-Watchlist policy, allocation invalidation and Research summary lifecycle. Verify the audit reproduction against the current tree. Reuse existing conventions rather than introducing new abstractions.

## 3. API and server behaviour

- Replace the destructive `DELETE /api/watchlists/active` operation with `DELETE /api/watchlists/{watchlistId}`. Remove the old destructive behaviour entirely; an old client must fail safely, never delete the current active Watchlist implicitly. Preserve unrelated methods on the existing route.
- Authenticate using the existing identity boundary. Resolve the requested ID exclusively within the authenticated user's document; never accept a client-supplied user identity.
- Validate the decoded ID using the existing identifier rules and appropriate input bounds before persistence access. If the existing rules are insufficient, report the gap and propose the smallest compatible validation rule.
- Delete only the explicitly addressed Watchlist. Never fall back to another target when the ID is absent, invalid or unknown.
- Return the existing appropriate not-found response for missing or foreign IDs, without distinguishing foreign ownership. No write on rejection.
- When deleting the active Watchlist, preserve the existing deterministic successor-selection and last-Watchlist rules. When deleting a non-active Watchlist, preserve the current server-side active selection.
- Preserve the existing response shape where possible, including authoritative resulting membership and active selection. Document any necessary contract change.
- Preserve Target Prices, Research data and all unrelated Watchlists. Do not call market-data providers merely to perform deletion. If the existing response composition requires market data, preserve its established failure semantics and distinguish committed deletion from subsequent refresh failure.
- Persistence errors must not be reported as successful deletion.

## 4. Client and UI

Capture the immutable Watchlist ID and display name at the point the user confirms the destructive action. Pass that same ID through the entire client workflow; do not re-read a mutable active ID after confirmation or an asynchronous boundary.

Reuse the existing confirmation UI, busy guards and error display. Cancellation sends no request. Prevent duplicate submissions using existing mechanisms. Apply the authoritative server result and reconcile active selection, visible stocks, filter/sort state, allocation and Research summary lifecycle according to existing transition rules. Do not unnecessarily reset state when the active Watchlist has not changed. A stale or failed response must not be treated as successful deletion. Do not introduce a new UI control or a new workspace.

## 5. Regression tests

Add focused tests at the relevant service, route, client/workspace and E2E boundaries:

- Reproduce the audit scenario deterministically: confirm A in a stale client while B is active on the server; delete A only, preserve B and its active selection.
- Delete the active Watchlist and verify the existing successor-selection behaviour.
- Delete a non-active Watchlist and verify the active selection remains unchanged.
- Preserve the existing last-Watchlist policy.
- Missing, malformed and foreign IDs cannot delete anything; verify no persistence writes and no foreign-data disclosure.
- Unauthenticated requests fail closed. The obsolete active DELETE route cannot mutate data.
- Cancellation, duplicate submission, persistence failure and authoritative response reconciliation.
- Verify exact request method and ID, and preservation of unrelated Watchlists, retained Target Prices and Research data.
- Preserve existing meaningful assertions; update only tests whose old contract is intentionally superseded. Use deterministic request synchronization, not sleeps or increased retries.

Use synthetic data only. Do not inspect production KV.

## 6. Non-goals

No KV-to-Durable-Object migration, locking framework, general concurrency redesign, new dependencies, new infrastructure scripts, broad API refactoring, Research changes or production migration. SDI-02 remains open for TASK-070. Do not claim atomic deletion or elimination of lost updates: KV still lacks transactional read-modify-write semantics.

## 7. Verification

Follow the CI-backed verification policy in CLAUDE.md. Run targeted unit tests and affected Watchlist management E2E specs on both applicable browser projects, plus `npm run check`, `npm run lint` and `npm run build`. Run targeted integration tests if an affected integration boundary requires them. Delegate full regression, dependency checks and CodeQL to GitHub CI. Keep failOnFlakyTests enabled. Do not repeatedly run successful suites.

## 8. Documentation

Update existing documents in place, concisely: ARCHITECTURE.md, relevant API/development documentation if applicable, the SDI-01 finding in the audit report (preserve original evidence), ROADMAP.md and this task record. Record the old endpoint's removal and the residual KV limitation. No new design document is required. Keep SDI-02 and other audit findings open. Mark SDI-01 implemented with acceptance pending until remote verification and Product Owner acceptance.

## 9. Acceptance criteria

1. The audit's stale-tab scenario can no longer delete the wrong Watchlist.
2. Every destructive Watchlist request explicitly names its target and is scoped to the authenticated user.
3. Invalid or missing targets and the obsolete implicit deletion route fail safely.
4. Active-selection, last-Watchlist and unrelated-data semantics are preserved.
5. Existing UI remains usable in Table and Card presentations, with correct confirmation and error handling.
6. Targeted regression tests and static verification pass; full CI and CodeQL are pending until the Product Owner pushes.
7. Documentation reflects actual behaviour and does not overstate concurrency guarantees.

## 10. Completion and handoff

Report changed files, exact API contract, reproduction and regression evidence, local checks, pending CI checks, deviations and remaining limitations. Mark Done only for local technical completion; Product Owner acceptance is separate. Stop and request a decision if preserving the existing behaviour requires a broader architecture or data migration change.

Do not stage, commit, push, merge, deploy, access production data or modify remote settings. Stop before TASK-070.

## 11. Completion record

**Reproduction (current tree, before the change).** `WatchlistService.deleteActiveWatchlist` read the stored
`activeWatchlistId` and the client sent no ID, so confirming A in a stale page while B was active deleted B
(audit evidence C14). The new service, route and workspace tests reproduce that scenario deterministically
against the new contract: A is deleted, B and its active selection survive.

**API contract.**

- `DELETE /api/watchlists/{watchlistId}`, no body, authenticated user only. Response `200` with the unchanged
  metadata shape `{ activeWatchlistId?, watchlists: [{ id, name }] }` (authoritative membership and active
  selection after the deletion).
- Target: the path ID only, resolved inside the authenticated user's document. Deleting the active Watchlist
  keeps the successor rule (previous in order, new first if the first was deleted, none if the last); deleting
  another Watchlist keeps the stored active selection. Target Prices and Research data are untouched; no
  provider call.
- Errors: `401 UNAUTHENTICATED`; `400 INVALID_REQUEST` for an ID above the existing 64-character bound (before
  any persistence access); `404 WATCHLIST_NOT_FOUND` for an unknown or another user's ID, with no write and no
  distinction between the two; `500 PERSISTENCE_ERROR` when the write fails.
- Removed: `DELETE /api/watchlists/active` (the route keeps only `PUT`; SvelteKit answers the old request with
  `405` and nothing is deleted). With it the now-unreachable `NO_ACTIVE_WATCHLIST` error and
  `NoActiveWatchlistError` were removed. The existing identifier rule (length bound) was sufficient; an empty ID
  cannot reach the route.

**Client.** `deleteWatchlist(watchlistId)` in `watchlistApi.ts`; `deleteWatchlistAndTransition` in
`watchlistShell.ts`; `WatchlistWorkspace.deleteWatchlist(watchlistId)`. `+page.svelte` captures the active ID and
name when the confirmation opens and passes that ID on. The composed view is reloaded, and filter, sort and
allocation reset, only when the resulting active Watchlist differs from the one shown. Existing busy guards
prevent duplicate submissions; cancelling sends nothing; a failed or `404` response sets `deleteError` and
changes no state.

**Changed files.** Source: `WatchlistService.ts`, `watchlistHandlers.ts`, `routes/api/watchlists/[watchlistId]/+server.ts`,
`routes/api/watchlists/active/+server.ts`, `WatchlistServiceErrors.ts`, `errorMapping.ts`, `ApiError.ts`,
`watchlistApi.ts`, `watchlistShell.ts`, `watchlistWorkspace.svelte.ts`, `routes/+page.svelte`. Tests: the
matching `*.spec.ts` files (service, handlers, route wiring, API client, shell, workspace, error mapping,
Research workspace fake), `tests/e2e/support/watchlistRoutes.ts` (`mockDeleteWatchlist` replaces
`mockDeleteActiveWatchlist`) and the E2E specs that delete a Watchlist (management, tabs, filtering, sorting,
investment allocation). Documentation: `ARCHITECTURE.md` (§5.2, §7.3, §7.4, §10.4, §12), the SDI-01 entry of the
audit report (remediation status appended; evidence unchanged) and `docs/ROADMAP.md`.

**Local verification.** Unit and route tests for `src/lib/server`, `src/lib/client` and `src/routes` (62 files,
1,618 tests) passed; `npm run check` (0 errors, 0 warnings), `npm run lint` and `npm run build` passed.
Playwright, both projects (`chromium-desktop`, `chromium-mobile`): the deletion-related tests of the five
affected specs (36 selected: 34 passed, 2 skipped by the specs themselves). New E2E tests: stale-tab request
names the confirmed ID, duplicate-submission guard sends one request, `404` keeps all tabs. Integration tests
were not run: no persistence adapter or storage contract changed.

**Pending in GitHub CI.** Complete unit, storage-integration and browser suites, build verification,
dependency audit and review, CodeQL and the `CI Gate`.

**Remaining limitations.** Deletion is still a whole-document read-modify-write on KV without
compare-and-swap (ADR-004): a concurrent write from another page can still be lost or overwrite a deletion.
This task removes the wrong-target defect only; SDI-02 stays open for TASK-070. A stale page that confirms a
Watchlist already deleted elsewhere receives `404` and shows the error; its tab list is not refreshed until
the next load.

### Follow-up: mobile E2E regression fix

**Failure.** GitHub CI failed `watchlist-management.spec.ts` › "keeps every tab and shows the error when the
confirmed watchlist no longer exists" on `chromium-mobile` (including retries) at
`expect(page.getByRole('tab', { name: 'Dividend' })).toBeVisible()`.

**Cause: test defect, not an application regression.** The mobile navigation has a direct-tab capacity of 1
(TASK-035): the inactive Watchlist is an item of the "Watchlists" overflow disclosure, a plain button, not a
`role="tab"`. The assertion assumed the desktop layout. The application kept every Watchlist and the active
selection after the `404`, as required. The defect was not caught locally because the targeted Playwright run
used a `-g` title filter that did not match this test, so it never ran; the earlier verification statement
overstated coverage for this one test.

**Correction.** The test now asserts on both projects that Main stays the selected tab, its delete control is
enabled, its content is shown and no extra composed-Watchlist GET occurred. Dividend's presence is checked with
the existing responsive pattern: two tabs with Dividend unselected on desktop; one tab and Dividend as an item
of the opened "Watchlists" disclosure on mobile. No application change, no skip, no timeout, retry or sleep.

**Verification.** `CI=1 npx playwright test tests/e2e/watchlist-management.spec.ts` (both projects, CI retries
and `failOnFlakyTests`): 40 passed, 2 skipped by existing project-specific skips, none flaky. `npm run check`,
`npm run lint` and `npm run build` passed. Full regression remains pending in GitHub CI.
