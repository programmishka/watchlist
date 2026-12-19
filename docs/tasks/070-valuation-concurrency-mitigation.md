# TASK-070 — Valuation Concurrency Mitigation

**Status:** Ready  
**Finding:** SDI-02 (TASK-055), Medium  
**Prerequisite:** TASK-069 accepted after successful PR and post-merge CI.  
**Suggested branch:** `fix/070-valuation-concurrency-mitigation`

## 1. Context and objective

TASK-055 reproduced lost updates in concurrent writes to the same Valuation KV document. Both writers can receive success even though one mutation is overwritten. In particular, addStock reads a Watchlist document, awaits Yahoo Finance, and subsequently writes an old snapshot. Reduce this avoidable exposure without replacing KV or introducing a concurrency framework.

Read CLAUDE.md, ARCHITECTURE.md, docs/ROADMAP.md, the SDI-02 audit evidence and the relevant service, repository, route and client code before implementation. Verify the actual current behaviour rather than relying on historical descriptions.

## 2. Scope and constraints

- Preserve the existing KV documents, keys, user isolation, REST contracts, financial calculations and Research architecture.
- Preserve TASK-054 identity validation, TASK-061 capacity limits, TASK-068 clear semantics and TASK-069 explicit deletion targets.
- No new dependencies, storage keys, locks, counters, revision protocol, Durable Objects, migrations or generic mutation framework.
- No extra Yahoo requests, speculative retries or changes to provider semantics.
- Do not claim atomicity, strong consistency or elimination of lost updates. KV reads may themselves be stale across locations.

## 3. Investigate mutation windows

Inventory every Valuation mutation, including create/select/delete Watchlist, add/remove stock, and save/clear Target Price. Identify document reads, external awaits, validation, writes and response construction. Distinguish avoidable waits from unavoidable KV read/write windows. Check whether any mutation implicitly resolves its target again after an await.

Reproduce the audited addStock failure with deterministic synthetic data and a controllable deferred provider response. Do not use arbitrary sleeps or production data.

## 4. Narrow implementation

For addStock, retain early validation and existing inexpensive rejection paths. Capture the intended Watchlist identity before awaiting the provider. After the provider operation completes, obtain the latest available user document through the existing repository, re-resolve the same target ID, and revalidate all mutation preconditions against that document. Never redirect the operation to another Watchlist because the active selection changed.

Recheck target existence, symbol membership, capacity and any other existing domain invariants. Preserve unrelated changes in the newly read snapshot, including active selection and other Watchlists. If the target was deleted, reject without recreating it or writing another target. Use existing applicable error semantics. If the symbol was added meanwhile, follow the existing duplicate policy without an unnecessary write. Construct the response from the actual mutation result and preserve existing client contract semantics. Verify stale-selection behaviour end to end; if the existing response contract cannot safely represent it, stop and request a decision rather than silently changing the API.

Keep the final read/validation/mutation/write sequence as short as reasonably possible. Do not insert provider calls or other avoidable asynchronous work between the final read and write. A second read is a mitigation only, not a compare-and-swap.

For other mutations, apply an equally small correction only where the inventory proves an analogous avoidable wait. In particular, inspect whether Target Price quote lookup happens before or after persistence and preserve existing partial-success semantics. If broader changes are necessary, report them separately and seek approval.

## 5. Deterministic regression tests

Use existing test doubles and deferred promises to control interleaving. Demonstrate that the original implementation fails the principal regression and the corrected implementation passes.

Cover at least:

- A concurrent change to another Watchlist while addStock awaits the provider is preserved when the final read observes it.
- A concurrent stock addition or removal in the same Watchlist is preserved.
- A changed active selection does not redirect the addition or revert the selection.
- A deleted target is not recreated; no unintended write occurs.
- A duplicate symbol introduced during the provider wait follows existing duplicate semantics.
- A Watchlist filled to its existing capacity during the wait rejects the addition without a write.
- Provider failure and final-read/write failure preserve existing error and partial-success contracts.
- User isolation and existing validation remain intact.
- Existing provider call counts are unchanged; measure the additional KV read cost.
- A controlled interleaving after the final read demonstrates the remaining lost-update window. Record it as a limitation, not a passing guarantee of concurrency safety.

Where relevant, verify that legacy over-limit data is not truncated and that deletion and existing Target Price updates remain possible. Do not weaken existing assertions or introduce arbitrary timing dependencies.

## 6. Verification

Follow the CI-backed verification policy in CLAUDE.md. Run targeted unit tests for affected services, repositories and routes, and targeted E2E tests if client-visible behaviour is affected. Run npm run check, npm run lint and npm run build. Run integration tests if an integration boundary changes. Delegate the full regression suite, dependency checks and CodeQL to GitHub CI. Do not repeatedly run successful full suites.

## 7. Documentation and residual risk

Update existing documentation in place, concisely:

- ARCHITECTURE.md: actual KV mutation behaviour and remaining consistency limitations.
- SDI-02 in the audit report: append remediation evidence without rewriting original findings.
- docs/ROADMAP.md: status, residual risk and a proposed future transactional persistence assessment (potentially 4.1.0, not an approved migration).
- This task record: changed files, experiment results, added KV read cost, verification and deviations.

Explicitly distinguish changes observed by the final read from writes occurring afterwards or not visible due to KV eventual consistency. Do not mark SDI-02 fully resolved or accept its residual risk on behalf of the Product Owner. The remaining risk requires an explicit release decision before 4.0.0. If the mitigation cannot be demonstrated, report that rather than adding speculative infrastructure.

## 8. Acceptance criteria

1. The original provider-wait lost-update scenario is reproduced and mitigated with deterministic evidence.
2. The same intended Watchlist is addressed throughout the operation, and all final preconditions are checked again.
3. Existing unrelated changes visible to the final read are preserved.
4. No additional provider requests, schema changes or unnecessary abstractions are introduced.
5. Existing behaviour, capacity rules, authentication and user isolation are preserved.
6. Remaining KV consistency risks are accurately documented and awaiting explicit Product Owner acceptance.
7. Targeted local verification passes; full CI and Product Owner acceptance are recorded separately.

## 9. Completion and boundaries

Mark Done only for local technical completion if the implementation criteria are satisfied. Report pending CI and acceptance explicitly. Do not access production data, deploy, modify remote settings, stage, commit, push, merge, stash or otherwise change Git state. Stop before TASK-071 or TASK-072. TASK-071 remains conditional on the legacy-symbol assessment.
