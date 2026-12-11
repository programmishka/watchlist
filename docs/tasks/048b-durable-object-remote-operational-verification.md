# TASK-048b — Durable Object Remote Deployment and Operational Verification

## Status

Done — investigation and report complete; final verdict CONDITIONAL (see docs/architecture/durable-object-remote-operational-verification.md §28). TASK-049 not released.

## Context and objective

TASK-048 implemented the pure Research domain. TASK-048a established local feasibility of a SQLite-backed Durable Object per authenticated user, hosted in a separate Worker and accessed through a typed cross-script RPC binding. Its verdict was PASS (local feasibility), not production readiness.

Resolve the remaining operational gates before TASK-049. This is a bounded compatibility spike, not the implementation of the Research repository or a production rollout.

## Required reading

- CLAUDE.md and ARCHITECTURE.md, especially §35 and §35.2.
- TASK-047, its follow-up, TASK-048 and TASK-048a.
- docs/architecture/stock-research-architecture-design.md, including Revision 2b and §R17.
- docs/architecture/durable-object-compatibility-spike.md.
- docs/architecture/durable-object-compatibility-spike-fixtures.md.
- Current Wrangler configurations, package scripts, generated types and Vitest configuration.

Verify the actual repository and installed versions. Preserve historical findings and explicitly supersede outdated recommendations.

## 1. Scope and approval boundaries

The working architectural direction is one SQLite-backed Durable Object per authenticated user, in a second Worker. Existing Watchlists, active Watchlist state and Target Prices remain in KV. No migration is permitted.

The following are architectural recommendations pending explicit PO confirmation: O6 (DO), O6c (embedded SQLite exception), O12 (EU jurisdiction if available without upgrading), O14 (new integration-test dependency), O15 (second Worker), O16 (URL validation), O17 (explicit edit intent). Record confirmations only when actually received. Do not change TASK-048 domain behavior.

Local experiments, documentation review and preparation of temporary configurations may proceed. Before any remote deployment, migration, resource creation, recovery operation or deletion, present the exact account/environment, resource names, commands, expected cost and consequences to the PO and obtain explicit approval. Approval for creation is not approval for deletion or recovery. Never upgrade the plan or enable paid services. Stop if a required entitlement or approval is missing.

Use synthetic identities and synthetic data only. Do not access production KV, production Research data, authentication secrets or real user records. Do not alter production Worker configuration, routes, Access policies or bindings. Do not stage, commit or push.

## 2. G1 — Plan entitlements and platform limits

Consult current official Cloudflare documentation directly; record URLs, access dates and exact relevant limits. Ask the PO to verify account-specific dashboard entitlements where necessary. Distinguish documented limits, observed runtime behavior and account-specific evidence.

Verify SQLite-backed DO availability on Free, request and duration quotas, SQL rows read/written, aggregate storage, per-object storage, migration support, jurisdiction availability and point-in-time recovery. Clarify whether quotas are account-wide and what happens when exhausted.

Resolve the 1 GB versus 10 GB per-object documentation discrepancy if possible. Do not infer the actual limit from a successful small write. If unresolved, use 1 GB as the conservative planning ceiling and record the uncertainty. Do not fill an object to its platform limit.

## 3. G2 — Jurisdiction and object identity

Investigate EU jurisdiction support and cost on the actual plan, including the correct namespace API and object identity derivation. Distinguish jurisdiction from location hints, and storage residency from end-to-end application data processing.

If approved and available, demonstrate the EU namespace with synthetic objects. Verify stable identity for repeated derivation and separation from the default namespace, without exposing user identifiers. Local workerd cannot prove jurisdiction. A successful API call is not independent proof of physical data location; document the contractual guarantee and evidence separately.

Explain the migration consequences of changing jurisdiction after first write. Present the final jurisdiction choice to the PO before any production Research write. Do not silently fall back to the default jurisdiction.

## 4. G3 and G7 — Remote deployment and private storage Worker

Prepare isolated temporary Workers, proposed names `watchlist-spike-app` and `watchlist-spike-research-store`. Verify name availability; never overwrite existing resources. Use separate temporary configs and isolated state. Reuse TASK-048a fixtures where appropriate. No production secrets or bindings.

The storage Worker must have no public routes, custom domains, workers.dev endpoint, preview URL or version URL. Verify the supported configuration switches against current Wrangler and Cloudflare documentation. Check dashboard configuration and actual unauthenticated external reachability of applicable endpoints; an application-generated 403 alone is not evidence that a public endpoint is disabled. Document any platform-managed URL that cannot be disabled or verified.

The temporary app Worker must not expose an unauthenticated mutation or test endpoint. Use a protected, narrowly scoped test mechanism approved by the PO. Do not log credentials.

After approval, deploy the storage Worker with its SQLite class migration first, then the dependent app Worker. Verify typed cross-script RPC, read-after-write, persistence across separate invocations and a compatible redeployment. Exercise conflicting edits, independent appends with the intended revision semantics, retry-key uniqueness, rollback and user isolation with bounded synthetic requests. Verify exactly one conflicting edit succeeds and neither acknowledged independent append disappears. Expected business rejections are typed results; unexpected RPC exceptions map generically to PERSISTENCE_ERROR, not exception text.

Demonstrate the deployment failure gate: if storage deployment fails, dependent app deployment must not run. Use a local/mock failure test rather than deliberately damaging remote infrastructure. Document migration ordering, compatibility of old app/new store during rollout, and rollback limitations. Do not assume Worker code rollback reverses a SQLite schema migration.

## 5. G4 — Resource accounting and storage budget

Use bounded representative workloads. Measure SQL rowsRead/rowsWritten where exposed, including index maintenance, COUNT(*) at different cardinalities, append, edit, summary reads and keyset history reads. Compare local and remote measurements and available dashboard usage metrics. Distinguish SQL operation counters from actual billable account usage; if dashboard granularity prevents attribution, say so. Do not claim billing equivalence without evidence.

Revisit the existing estimate of approximately six rows read per append. Evaluate indexed queries and transactionally maintained counters where useful, without implementing the production repository.

Keep the proposed business limits of 200 reviews per symbol and 1,000 research symbols per user. Assess realistic and worst-case storage including indexes, SQLite overhead and text encoding. Use representative measured database sizes and explicitly label extrapolations. Do not generate hundreds of thousands of remote records to test a theoretical maximum.

Investigate a provisional 500 MB per-user technical storage budget under the conservative 1 GB ceiling. Verify available database-size APIs and their semantics, overhead, update timing, transaction behavior and whether an atomic admission check is feasible. Consider headroom for indexes and migrations. Compare actual-size checks with conservative byte accounting. Recommend an enforceable strategy and typed rejection behavior; do not silently delete, truncate or expire history. The 500 MB value is a proposal, not an approved domain rule. Report if reliable enforcement is unavailable.

## 6. G5 — Integration-test tooling

TASK-048a found @cloudflare/vitest-pool-workers deprecated/incompatible with the project compatibility date and found @cloudflare/vitest-plugin@1.10.2 working in isolation. Verify current compatibility and pin the experimentally verified version for the spike. Investigate dependency and runtime differences, including the bundled beta Miniflare/workerd.

Test integration with the actual repository's Vitest setup in an isolated temporary copy/configuration. Prefer a dedicated `vitest.research-store.config.ts` and future `npm run test:integration`, leaving existing unit tests in their existing runtime. Demonstrate that cross-script RPC and real SQLite transaction tests run without changing existing test discovery or compatibility settings. Verify repeatability and CI suitability. No permanent dependency or lockfile change without PO approval. Report a fallback if the plugin cannot coexist with the current toolchain.

## 7. G6 — Point-in-time recovery

Verify Free-plan entitlement, retention, recovery granularity, bookmark APIs, operational prerequisites, effects on active requests and costs. Distinguish DO recovery from Worker version rollback and external backup/export.

If explicitly approved, demonstrate recovery only on a disposable synthetic object: write baseline records, capture a recovery point, make a later mutation, restore using the documented procedure and verify the resulting records and revision state. Document any restart requirements, data loss window and effects on idempotency/revision semantics. Never restore an existing production object. If unavailable or not approved, document the limitation and a proposed recovery strategy for TASK-049; do not claim empirical success.

## 8. Developer and deployment workflow

Build on the verified TASK-048a supervisor design: one developer command, readiness checks, IPv4/IPv6-safe probing, signal forwarding, failure propagation and no orphan processes. Describe the future scripts:

| Script | Responsibility |
|---|---|
| npm run dev | Start both local Workers |
| npm run gen | Generate types from both Wrangler configs |
| npm run test | Existing unit tests |
| npm run test:integration | Dedicated real-storage tests |
| npm run test:e2e | Existing browser tests |
| npm run build | Build application |
| npm run deploy | Deploy store first, then app only on success |

Do not permanently replace production scripts during this spike. Keep the final implementation for TASK-049. Document isolated local state paths and cleanup procedures.

## 9. Cleanup and verification

Inventory every remote resource created, including versions, routes and test data. Present exact cleanup commands and obtain explicit deletion approval. Delete only verified spike resources. Confirm cleanup through account inventory and applicable endpoint checks. If approval is pending or cleanup fails, report remaining resources and potential cost; never claim cleanup succeeded without evidence.

Remove temporary local fixtures and restore any temporary config/type/dependency changes without discarding unrelated working-tree changes. Preserve reproducible fixture sources or commands in documentation. Never delete existing .wrangler/state or local KV data.

After cleanup execute npm run test, npm run test:e2e, npm run check, npm run lint and npm run build. Execute the isolated integration tests as part of the spike and record their exact command and results. Explain skipped or blocked checks; do not report unexecuted tests as passing.

## 10. Deliverables

Create `docs/architecture/durable-object-remote-operational-verification.md` containing:

- Evidence and status for G1–G7, including source URLs, dates, commands, sanitized outputs and limitations.
- Plan/entitlement and jurisdiction recommendation.
- Deployment and private-access evidence.
- Resource measurements, billing uncertainty and storage-budget recommendation.
- Recovery findings and operational runbook.
- Integration-test compatibility and recommended dependency versions.
- Proposed developer/deployment workflow and remaining implementation requirements.
- Resource inventory and cleanup status.
- Updated PO decision register, including O6, O6c, O12, O14–O17 and the proposed storage budget.

Update ARCHITECTURE.md and the design document with concise supersession notes; distinguish experimentally established facts from proposed architecture. Preserve TASK-048 and TASK-048a history. Do not implement TASK-049.

## Acceptance criteria and verdict

- Every gate G1–G7 has an explicit evidence-backed status: PASS, FAIL, BLOCKED or NOT VERIFIED.
- Remote feasibility, access restrictions, costs and recovery are not inferred from local results.
- No production resources or data were modified.
- All external actions were explicitly approved and scoped; temporary resources are cleaned up or precisely accounted for.
- Existing tests and build remain green, or failures are transparently reported.
- The report states whether TASK-049 can proceed, with remaining PO decisions and operational risks.

Overall verdict:

- **PASS:** mandatory remote deployment, isolation, private access, plan/jurisdiction decision, integration testing and operational gates are satisfied with evidence; any residual uncertainty is explicitly accepted by the PO.
- **CONDITIONAL:** local feasibility remains valid, but approvals, entitlements, measurements, recovery or other operational evidence remain outstanding. Identify exact blockers and next steps.
- **FAIL:** a mandatory architectural requirement cannot be met; explain alternatives without implementing them.

Mark TASK-048b Done only when the investigation and report are complete and the verdict accurately reflects the evidence. A completed investigation does not itself authorize TASK-049. If essential work is awaiting approval, retain an appropriate pending status. TASK-049 requires explicit architecture release by the PO.

## Completion report

Report files changed, installed/tested versions, gate-by-gate results, exact remote actions and approvals, measured resource usage, billing limitations, jurisdiction and recovery findings, test dependency recommendation, deployment workflow, cleanup inventory, verification results, assumptions/deviations, remaining decisions and final verdict. No production deployment, staging, commit or push.
