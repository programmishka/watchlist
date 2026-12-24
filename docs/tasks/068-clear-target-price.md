# TASK-068 — Clear Target Price

**Status:** Done  
**Prerequisites:** TASK-061 accepted; current develop includes the applicable security fixes and operational CI gates.  
**Next:** TASK-055 — Security and Data Integrity Audit.

## 1. Objective

Allow a user to explicitly clear a previously stored Target Price. TASK-061 introduced a limit of 5,000 retained Target Prices per user, but there is currently no way to release an entry. Clearing is also a legitimate valuation decision when a user no longer has a reliable target.

Keep the implementation small, readable and consistent with existing responsibilities. Follow CLAUDE.md and the native-first principle. Inspect the actual implementation and authoritative documentation before editing; the names and endpoint shape below are proposed integration points, not a substitute for source inspection.

## 2. Business semantics

- A Target Price belongs to an authenticated user and stock symbol, not to an individual Watchlist.
- Clearing removes the stored entry entirely. Do not persist zero, null, an empty string or a tombstone as a substitute for deletion.
- The change applies across all Watchlists containing that symbol. Removing a stock or Watchlist must still retain its Target Price unless the user explicitly clears it.
- A cleared Target Price and its Distance to Target are unavailable. Do not fabricate numeric zero. Preserve the existing distinction between zero distance and missing distance.
- Preserve the existing allocation formula. Invalidate the affected active allocation on successful clearing; on recalculation the cleared stock receives zero allocation under the existing missing-distance rule. Use the existing Savings Amount presentation semantics.
- Clearing releases one stored-entry slot. It must work at or above the 5,000-entry limit, including legacy documents. Updating existing prices and all other capacity rules remain unchanged.
- Clearing an already absent price is an idempotent success, without an unnecessary persistence write.
- No Research data, review schedule, market-data cache or Watchlist membership is modified.

## 3. Interaction and presentation

Reuse TargetPriceCell in both Table and Cards. No new button, modal, column or breakpoint.

- Clearing a previously committed value and committing through the existing Enter/blur interaction explicitly requests deletion. Escape restores the committed value without a request. Typing an empty intermediate draft must not delete anything before commit.
- An initially empty, unchanged field is a no-op. Whitespace-only committed text may be treated as empty, consistently with the existing input normalization; document the choice. Invalid nonempty text and numeric zero must retain their existing validation semantics and must not trigger deletion.
- Preserve the current locale-aware formatting, precision, maxlength, accessible labels and busy/error handling. Add a concise accessible instruction explaining how to clear a price, using existing UI patterns without consuming additional table width.
- While deletion is pending, prevent duplicate submissions and conflicting saves using the existing operation lifecycle. Enter followed by blur must not issue two mutations.
- On success, the committed field becomes empty and the displayed distance becomes unavailable. On failure, the last committed server value remains authoritative, the draft/error follows existing failed-save behaviour, and allocation must not be invalidated merely because a request was attempted. Allow retry without silently losing the user's intent.
- Reuse the existing handling of stale responses, watchlist transitions and component lifetime. A late response must not update a different symbol or active view incorrectly. Do not add a new state-management framework.

## 4. API and application layer

Inspect the current Target Price route and its contracts. Prefer an explicit DELETE operation on the existing symbol-addressed Target Price resource, rather than overloading the numeric PUT contract. Use the existing route naming and response/error conventions. Keep existing clients and PUT semantics compatible.

- Authenticate using the existing Cloudflare Access boundary and derive the user ID server-side. Reuse TASK-054 identity and symbol validation rules appropriate to this resource. Do not accept a user ID from the request body or query.
- No request body is needed for DELETE. Apply existing HTTP security, same-origin and error-mapping conventions. Do not introduce a new endpoint family.
- Add a small, explicit application-service operation and repository operation where necessary. Reuse the existing composition root and client API/shell/workspace boundaries.
- Return the authoritative mutation outcome in the existing response style so the frontend can reconcile the cleared value and distance. If the existing contract cannot be reused without ambiguity, document the minimal additive response contract.
- Do not require a successful market-data provider call to clear a stored price. Avoid extra provider requests. Clearing must work even when quotes are unavailable or the symbol is no longer in any Watchlist, subject to existing symbol admission rules. Inspect whether legacy retained symbols require a narrowly scoped removal boundary; stop for approval if a change to symbol policy is needed.
- Do not report successful deletion when persistence failed. Preserve existing error privacy and diagnostic conventions.

## 5. Persistence and capacity

Use the existing per-user KV Target Price document and key layout. Remove only the requested symbol entry, preserving all other entries. No new key, migration, counter, storage technology or schema is required. Follow existing conventions for an empty document.

Prove that a successful deletion releases capacity and permits a subsequent new entry at the limit. Legacy over-limit documents must remain readable and deletable; a new entry is permitted only once the stored count is below the limit.

KV remains nontransactional. Do not claim atomic deletion, strict quotas or lost-update protection. Concurrent saves and clears may exhibit the existing last-writer-wins limitation; carry this into TASK-055. Do not attempt to solve it in this task.

## 6. Scope and discoverability limitation

This task adds clearing through the existing stock UI and the corresponding authenticated API operation. It does not introduce a retained-price management screen or bulk deletion. A retained price for a removed stock can be cleared through the API or after re-adding the stock if permitted. If a legacy symbol cannot be re-added or addressed by the existing API boundary, report that limitation explicitly for Product Owner review; do not claim that every retained entry is manageable through the UI.

## 7. Tests and acceptance criteria

Use existing test conventions and synthetic data. Add focused regression coverage for:

- Repository: delete one entry, preserve other symbols and users, absent-entry no-op, persistence failure, empty document and legacy over-limit data.
- Service/API: authenticated deletion, invalid identity/symbol, isolation, repeated deletion, provider independence, failure mapping, unchanged PUT validation and capacity release at 5,000 entries.
- Client/workspace: authoritative result, successful allocation invalidation, failed deletion preserving committed state, stale responses, duplicate commit protection and cross-Watchlist consistency.
- E2E: Table and Cards; clear using Enter and blur; Escape cancellation; initially empty no-op; invalid nonempty input not treated as deletion; failed clear and retry; missing distance and recalculated allocation; switching Watchlists; locale formatting unchanged.
- Use deterministic request synchronization. Preserve exact request counts and payload assertions, including checks for duplicate mutations. No arbitrary sleeps, increased timeouts, retries or weakened assertions.

Acceptance requires all relevant targeted checks to pass locally, and all required GitHub CI and CodeQL checks to pass before Product Owner merge. Verify no layout regression at the existing Valuation breakpoint (1120 px); Research breakpoint (1104 px) remains unchanged.

## 8. Verification policy

Run targeted unit and E2E tests for affected behaviour. Run relevant integration tests if an actual integration boundary changes. Run npm run check, npm run lint and npm run build. Delegate full unit coverage, storage integration, full E2E and dependency/security verification to GitHub CI. Do not routinely repeat full suites locally. Keep failOnFlakyTests and existing CI gates unchanged.

## 9. Documentation

Update existing sections of ARCHITECTURE.md, README.md, ADR-008 if applicable, and docs/ROADMAP.md. Describe the current Target Price lifecycle, API semantics, capacity release and known KV concurrency limitation in place. Resolve the TASK-061 clear-price decision to the extent implemented; record any remaining discoverability limitation. Add TASK-068 before TASK-055. Do not turn ARCHITECTURE.md into a task log or create a separate architecture guide.

## 10. Non-goals

No Valuation persistence migration, Research changes, allocation formula changes, new dependencies, unrelated refactoring, new UI library, bulk deletion, new management view, production data inspection, CI configuration changes or deployment.

## 11. Completion report and Git workflow

Work on a new feature branch based on current develop. The Product Owner performs all staging, commits, pushes, PR merges and deployments. Do not perform remote actions.

Report changed files and responsibilities, actual API contract, deletion and capacity semantics, test results (local versus pending CI), assumptions, deviations and unresolved limitations. Mark Done only for local technical completion; CI verification and Product Owner acceptance remain separate. Stop before TASK-055.

## 12. Completion record

Local technical completion only. GitHub CI, CodeQL and Product Owner acceptance are pending.

**API contract (additive).** `DELETE /api/target-prices/{symbol}` on the existing resource; no
request body is read, and a body or query carrying a user ID is ignored. Authentication and the
identity policy are the existing `requireUserId` boundary (`401 UNAUTHENTICATED`). The path symbol
uses the same canonical rule as `PUT` (trim, uppercase, grammar, 20 characters;
`400 INVALID_SYMBOL`), validated in `TargetPriceService` before repository access. Success is
`200 { "symbol": "<canonical>", "warnings": [] }`: the PUT shape with `targetPrice` and
`distanceToTarget` omitted, because both are now unavailable. The same `200` is returned when no
entry existed. A KV failure maps through `mapErrorToResponse` to `500 PERSISTENCE_ERROR` and is
never reported as success; a missing binding fails closed (`500 INTERNAL_ERROR`). No provider is
called (verified with a rejecting `fetch` spy), so clearing works while quotes are unavailable
and for symbols in no Watchlist. `PUT` is unchanged; no error code was added. Same-origin: like
the existing body-less `DELETE` routes, the method is not a CORS-simple request, and no new
convention was introduced.

**Deletion and capacity semantics.** `TargetPriceService.clearTargetPrice` reads the user's
document, returns it unchanged without a write when the canonical key is absent, and otherwise
saves a copy without that key. The repository contract and the KV key layout are unchanged
(`get`/`save` were sufficient, so no repository operation was added); clearing the last entry stores
`{}`, the convention of other emptied documents, which reads like a missing value. No capacity check
applies to clearing, so it works at or above 5,000 entries and for legacy over-limit documents; a
new entry is admitted only once the stored count is below the limit (tests at 5,000 and 5,001
entries, service and real route level). KV remains non-transactional: a concurrent save and clear
can lose either change (last writer wins); carried into TASK-055 in `docs/ROADMAP.md`.

**Frontend.** `TargetPriceCell` (shared by Table and Cards) gained an `onClear` callback, threaded
through `WatchlistTable`, `WatchlistCards`, `StockPresentation` and `+page.svelte` to the new
`WatchlistWorkspace.clearTargetPrice` → `clearTargetPriceForActiveStock` (shell) →
`clearTargetPrice` (API client). Emptying a committed value and committing (Enter or blur) clears;
whitespace-only text counts as empty, consistent with `parseTargetPriceInput`, which trims.
Escape restores the committed value and drops the error without a request (this applies to any
draft, not only an emptied one). An initially empty field, invalid non-empty text and `0` keep
their previous behaviour. Save and clear share one lifecycle (`submit` in the cell, guarded by
`saving` and the disabled input; `targetPriceMutationBusy` in the workspace, which disables all
other controls through `managementBusy`). On success only the confirmed row's Target Price and
distance become `undefined` and the allocation is discarded; on failure the view and allocation are
untouched and the cell keeps the empty draft with the server message, so leaving the field again
retries. While a value is committed, a visually hidden description (`.sr-only`, referenced by
`aria-describedby`) reads *"To clear the target price, delete the value and press Enter."*; it adds
no width (the 1120 px layout measurements in `research-layout.spec.ts` still pass). Formatting,
precision, `maxlength`, labels and busy/error handling are unchanged.

**Tests added or changed.** `TargetPriceService.spec.ts` (clear: one entry, canonicalization,
absent no-op, repeat, invalid symbols, legacy key, isolation, read/write failure, capacity release
at the limit and for a legacy over-limit document; and through the real KV repository: stored
bytes, other users, `{}` document, no write for absent entries, `PersistenceError`, legacy
over-limit document), `targetPriceRoute.spec.ts` (handler response, idempotence, invalid symbol,
failure propagation), `routeWiring.spec.ts` (real `DELETE` handler: added to the 401 and
invalid-identity matrices; response, idempotence, no provider request, symbol in no Watchlist,
400 cases, client-supplied `userId` ignored, `500 PERSISTENCE_ERROR`, missing binding, capacity
release at 5,000 and 5,001 entries, unchanged `PUT` validation for `0`/negative),
`watchlistApi.spec.ts`, `watchlistShell.spec.ts`, `watchlistWorkspace.spec.ts` (authoritative
result, allocation invalidation only on success, failure preserving state, retry, busy blocking
of transitions and other mutations, late response scoped to the confirmed symbol, other Watchlist
loaded from server state), and the fake APIs in `researchWorkspace.spec.ts`. E2E
(`target-price.spec.ts`, both projects, so Table on desktop and Cards on mobile): Enter and blur
clears with exact `DELETE` and `PUT` counts and no second mutation after Enter, whitespace-only,
Escape, initially empty no-op, invalid text and zero, failed clear and retry with the allocation
kept, allocation discarded and recalculated, pending clear blocking a Watchlist switch and the other
Watchlist (desktop only, as both tabs must be visible), German-locale formatting after a clear.
Requests are synchronized by `waitForResponse` and a held route promise, without sleeps,
timeouts or retries. The former test *"clearing an existing target price sends no request and
shows validation feedback"* was removed because this task deliberately replaces that behaviour.

**Local verification (executed).** `npx vitest run src/lib/server src/lib/client src/routes`:
62 files, 1,587 tests passed. Playwright: `target-price.spec.ts` 64 passed, 6 skipped
(project-specific guards); `responsive-layout`, `research-layout`, `stock-cards`,
`watchlist-table`, `investment-allocation`, `ui-polish` 134 passed, 82 skipped; `research-drawer`,
`watchlist-sorting`, `watchlist-filtering`, `research-indicators` 113 passed, 27 skipped.
`npm run check`, `npm run lint` and `npm run build` passed. No failure occurred. Storage
integration tests were not run: no integration boundary changed (the KV repository and the
Research storage are untouched). **Pending in GitHub CI:** the complete unit suite with coverage,
storage integration, the full E2E suite, build verification, dependency audit and review, CodeQL.

**Documentation.** `ARCHITECTURE.md` (§1.2, §5.1, §6.4, §7.3, §8.1, §8.2, §10.4, §11.3, §12.2,
§15.4) updated in place; ADR-008 consequence updated; `README.md` feature line; `docs/ROADMAP.md`:
the TASK-061 Target Price deletion decision recorded as decided and implemented, TASK-068 added
before TASK-055, its concurrency input carried to TASK-055 and to *Valuation Persistence
Consistency*, and TASK-061 recorded as accepted, as stated in this specification's prerequisites.

**Assumptions and deviations.** No repository operation was added (existing `get`/`save` suffice;
§4 asks for one "where necessary"). At the Product Owner's request after the first completion
report, the `TARGET_PRICE_LIMIT_REACHED` message now ends *"… including stocks removed from
watchlists. Existing target prices can still be changed, or cleared to free up space."* (code and
status unchanged; previously *"… Existing target prices can still be changed."*). The task asked for a new feature branch from current
`develop`; the work was done on the existing branch `feature/068-Clear-Target-Price`, created by
the Product Owner, whose base is the TASK-061 merge on `develop`.

**Unresolved limitations (Product Owner review).** (1) No retained-price management view or bulk
deletion: a price kept for a removed stock is clearable in the UI only after re-adding the stock,
which requires that the symbol still passes equity admission; otherwise only through the API.
(2) Legacy non-canonical keys (for example lowercase ones stored before TASK-038) cannot be
addressed, because the path symbol is canonicalized; changing that would change the symbol policy,
so it was not done. Such a key stays stored and counts toward the limit. A row whose stored symbol
is itself non-canonical is a related case: clearing from it removes only the canonical entry, if
one exists, and the row keeps showing its value (the same pre-existing mismatch affects `PUT`).
Whether any such data exists is unknown; production data was not inspected. (3) KV last-writer-wins
between concurrent saves and clears (TASK-055).
