# TASK-048b — Durable Object Remote Deployment and Operational Verification

## Status

Done — investigation and report complete; final verdict CONDITIONAL (see docs/architecture/durable-object-remote-operational-verification.md §28). TASK-049 not released.

## Objective

Complete the remaining operational verification gates before TASK-049. Local feasibility has already been demonstrated in TASK-048a and the local phase of TASK-048b. Preserve that evidence; do not repeat completed experiments without a concrete reason. This is an infrastructure spike, not implementation of production Research persistence.

## Required context

Read CLAUDE.md, ARCHITECTURE.md, TASK-047 and its follow-up, TASK-048, TASK-048a, the existing TASK-048b, and:

- docs/architecture/stock-research-architecture-design.md
- docs/architecture/durable-object-compatibility-spike.md
- docs/architecture/durable-object-compatibility-spike-fixtures.md
- docs/architecture/durable-object-remote-operational-verification.md (especially sections 2 and 11)

Reconcile this continuation with the existing task. Preserve historical findings and supersession notes.

## 1. Product Owner decisions

Record the following approvals in the decision register:

- O6: one SQLite-backed Durable Object per authenticated user.
- O6c: embedded SQLite is permitted. Existing Watchlists and Target Prices remain in KV; no migration.
- O12: EU jurisdiction preferred, conditional on availability without paid upgrade. Final jurisdiction requires explicit PO confirmation after the experiment. No silent global fallback.
- O14: @cloudflare/vitest-plugin@1.10.2 accepted for isolated storage integration tests. Preserve the existing unit-test runtime. Do not introduce the deprecated vitest-pool-workers package.
- O15: second Worker accepted; unified local development command and fail-fast deployment ordering required for the eventual implementation.
- O16: accept TASK-048 Source URL validation, including normalized URL length and rejection of literal backslashes and double quotes.
- O17: accept TASK-048 explicit-intent semantics for frequency and override, including explicit null and required intent fields on edits.
- Storage budget: exactly 500,000,000 bytes per user Durable Object, in addition to 1,000 research symbols per user and 200 reviews per symbol. Enforce atomically in TASK-049; never automatically delete data. Investigate how storage-neutral or reducing corrections remain possible at the boundary.
- Maintained capacity counters are accepted when updated atomically with the corresponding mutation. No independent mutable projection.

Do not infer approval of other unresolved decisions.

## 2. Product Owner dashboard evidence

The PO inspected the account and reported:

- Active subscription: Free plan.
- Workers: 100,000 requests/day included.
- SQLite allowance shown: 5 million reads/day, 100,000 writes/day, 5 GB storage; dashboard also mentions up to 10 SQLite databases.
- Observability: 0.50 GB ingestion/day, currently unused at inspection.
- No Regional Services, Customer Metadata Boundary or Geo Key Manager configuration; no zones. Data Localization Suite is not included in the Free plan.
- D1 Time Travel: seven days on Free.

Distinguish these observations from Durable Object-specific entitlements. In particular, do not interpret the ten-database figure as a limit on individual Durable Objects without evidence. D1 Time Travel is not Durable Object PITR. Data Localization Suite is distinct from Durable Object namespace jurisdiction. Logging ingestion is not SQLite storage.

Recheck current official Cloudflare documentation for DO requests, object/class limits, SQL reads/writes, storage, jurisdiction and PITR. Record URLs, retrieval date and exact relevant limits. The prior review found contradictory 1 GB versus 10 GB per-object limits; retain 1 GB as the conservative planning ceiling unless authoritative account-specific evidence resolves it. The application budget remains 500,000,000 bytes. Prior documentation indicates a 30-day DO PITR window; verify separately from D1. Distinguish documented capabilities from account-specific and experimentally verified capabilities.

## 3. Remote experiment authorization and boundaries

The PO authorizes steps 1–4 of section 11 of the existing report, within the following scope. Only these temporary Workers may be created or modified:

- watchlist-spike-research-store
- watchlist-spike-app

Verify the authenticated account and name availability again immediately before deployment. Stop on any collision or uncertainty. Do not overwrite an existing resource.

Use synthetic data only. No production bindings, data, secrets, routes, migrations, configuration changes or deployments. No plan upgrade, paid add-on or additional charges. Stop if an operation requires paid activation or if remaining free quota cannot reasonably accommodate the bounded experiment. Do not exhaust quotas to prove limits.

PITR restoration and resource deletion are NOT authorized by this phase. Stop for separate approval before either action. Do not stage, commit or push.

## 4. Deployment and access (G3, G7)

Use the preserved spike fixtures, with isolated temporary configurations. Deploy the private storage Worker first, including its SQLite class migration. Only deploy the app Worker after successful storage deployment. Verify actual cross-script RPC and typed binding behavior. Record deployment ordering, migration behavior, and relevant sanitized evidence. Preserve the existing mock fail-fast evidence; do not intentionally damage remote resources to demonstrate failure.

The temporary app Worker may expose a workers.dev endpoint protected by a cryptographically random bearer token. Store the token only as a Worker Secret and hold it transiently in the test client. Never put it in source, URLs, logs, command history, reports or committed files. Fail closed if the secret is missing. Return 404 for absent or invalid credentials. Verify rejection before running authenticated experiments. Bound all operations, payloads, concurrency and request counts independently of authentication. Do not expose arbitrary SQL or arbitrary RPC dispatch.

Configure the storage Worker without public routes, workers.dev access or preview URLs wherever supported. Verify actual reachability of applicable public, preview and version URLs using harmless requests. Distinguish a disabled endpoint from a reachable endpoint returning 404. Record configuration and observations; do not claim network inaccessibility solely from an application-level 404. No public storage operations may be available. Report any residual exposure as a blocker for PO review.

## 5. EU jurisdiction (G2)

Verify whether namespace.jurisdiction('eu') works on this Free account using only synthetic objects. Check namespace identity and successful bounded RPC/storage operations. Do not enable Data Localization Suite or any paid feature. A successful API call is not independent proof of physical data residency; report the documented guarantee separately.

If unavailable, report the exact sanitized failure and stop that branch. Do not silently substitute the global namespace. The PO must choose the final production jurisdiction before the first production Research write. Explain the identity and migration consequences of changing jurisdiction later.

## 6. Remote correctness and resource consumption (G4)

Run bounded representative checks for conflicting edits, independent appends, rollback, retry identity, atomic capacity, user isolation and read-after-write. Reuse TASK-048a evidence rather than repeating its full stress matrix. Report exact run counts and failures. Conflicting edits using the same revision must not both succeed; independent successful appends must not be lost.

Preserve the transaction rule: expected rejection after writes must explicitly abort the transaction (private sentinel caught outside transactionSync); returning a rejection is not rollback. Unexpected RPC/SQLite exceptions map generically to PERSISTENCE_ERROR, not by message text.

Compare remote SQL cursor counters and available account usage/billing metrics for COUNT(*) versus maintained counters, including index writes. Record workload sizes, baseline and final counters, measurement interval and attribution limitations. Local findings were N+approximately 4 reads for COUNT(*) and constant 4 reads/5 writes for the tested maintained-counter variant. Do not equate runtime counters with billed usage without evidence. If billing metrics are delayed or insufficiently granular, mark equivalence unverified.

Confirm databaseSize behavior remotely using a small synthetic budget, not the actual 500 MB budget. Verify rollback and no overshoot under bounded concurrency. Document physical SQLite size, index overhead and implications for storage-neutral/reducing corrections. No large-scale quota exhaustion experiment.

## 7. Test tooling (G5)

G5 already passed in an isolated copy of the real repository: single-Worker and cross-script tests passed 10/10 runs each using @cloudflare/vitest-plugin@1.10.2. Preserve this result and the proposed separate integration-test configuration/script. No permanent dependency or lockfile changes in this spike. Do not rerun unless necessary for a new finding.

## 8. Point-in-time recovery (G6) — approval gate

Review current DO SQLite Storage API documentation and account entitlement evidence. Prepare an exact synthetic recovery experiment: create known records, capture a bookmark, mutate records, restore to the bookmark, verify state and explain restart/consistency effects. Identify the exact temporary object, impact, expected cost and verification steps.

Do not execute restoration before separate PO approval. Do not use any production object. Distinguish documentation, read-only capability observations and actual recovery verification.

## 9. Cleanup — approval gate

Prepare an exact inventory of temporary Workers, versions, migrations, objects and secrets created. Propose cleanup order (app before storage), exact scoped commands and permanent data-loss implications. Do not execute wrangler delete or other remote destructive cleanup until separately approved. Keep the temporary app protected while awaiting approval; report any residual exposure or operational concern immediately.

## 10. Documentation and verification

Update docs/architecture/durable-object-remote-operational-verification.md with G1–G7 evidence, decisions, remaining uncertainties, and remote resource inventory. Update the design decision register and ARCHITECTURE.md with concise supersession notes where warranted. Preserve previous evidence.

Keep the production application, package.json, lockfile, generated types, local KV state and production Wrangler configuration unchanged. Remove only temporary local artifacts that are safe to remove; preserve reproducible sanitized fixtures. Verify the working tree and report changes. Run npm run test, npm run check, npm run lint and npm run build after any relevant local changes; run npm run test:e2e if application/test code was changed or the existing task requires it. Distinguish previously executed checks from newly executed checks.

## 11. Completion report and stopping point

After the approved remote phase, stop and report:

1. G1–G7 status (PASS, PARTIAL, BLOCKED, NOT VERIFIED or FAIL) with evidence and limitations.
2. Actual deployment and migration ordering, cross-script RPC and transactional results.
3. Storage Worker public/preview/version URL checks and app authentication checks.
4. Free-plan entitlements, quota usage, resource counters and observable billing evidence.
5. EU jurisdiction result and required final PO decision.
6. Storage-budget and counter findings.
7. Exact proposed PITR experiment and impact, awaiting approval.
8. Exact temporary resource inventory and cleanup commands, awaiting approval.
9. Updated decision register, files changed and verification results.
10. Assumptions, deviations, blockers and overall PASS/CONDITIONAL/FAIL verdict.

Do not mark TASK-048b Done while required remote gates or cleanup remain pending unless the PO explicitly accepts a documented exception. Do not begin TASK-049. Its implementation requires explicit architecture release after the remaining operational gates are resolved or explicitly accepted by the PO.
