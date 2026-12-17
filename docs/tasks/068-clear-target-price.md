# TASK-068 — Clear Target Price

**Status:** Ready  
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
