# TASK-056 — Operational Readiness and Recovery

**Status:** Ready  
**Release:** 4.0.0  
**Predecessors:** TASK-055, 069–072; confirm acceptance and CI evidence rather than inferring it from merges.  
**Successors:** TASK-057, TASK-065, TASK-058

## 1. Objective

Assess operational readiness of the existing Watchlist application and establish practical, reproducible recovery procedures. Preserve the two-Worker architecture, KV-based Valuation, per-user SQLite-backed Research Durable Objects, EU jurisdiction, existing identity and storage layouts, and ordered deployment. Prefer native platform capabilities and concise existing documentation over custom tooling.

This is an assessment and operational preparation task, not release approval or a general refactoring task. Phase A is authorized locally. Stop for Product Owner approval before Phase B or any remediation outside documentation.

## 2. Baseline and evidence

Read CLAUDE.md, ARCHITECTURE.md, ROADMAP, relevant ADRs, the development and operations guides, Research API contract, TASK-048a/048b reports and TASK-049/050/054/055/067/070/071/072 records. Verify current source and configuration rather than treating historical reports as current implementation. Record branch, commit and relevant runtime versions.

Carry forward the CONDITIONAL remote spike verdict: bookmark restore worked on synthetic data; revisions moved backwards and post-bookmark retry keys were forgotten; time-based bookmark lookup failed on the tested object; undo and retention were not verified. SQL counters were measured but billing equivalence was not established. EU namespace addressing worked; physical residency is a documented platform guarantee, not an experimentally verified fact. Preserve the 1 GB conservative planning ceiling and 500,000,000-byte per-user budget unless separately approved.

TASK-072 already demonstrated authenticated local built-Worker requests using synthetic JWTs, Valuation and Research isolation, append/replay/conflict and no-store. Reuse this evidence; do not repeat broad suites without justification. Deployed Access behavior remains open.

## 3. Phase A — Deployment and runtime assessment

- Inspect both Wrangler configurations, binding names, generated types, jurisdiction, migrations, runtime versions and dev/preview/deploy scripts. Confirm storage-first, fail-fast deployment and private storage Worker configuration. Distinguish configuration evidence from remote exposure evidence.
- Review compatible and incompatible RPC/schema rollout, partial deployment failure, forward-only migration behavior and application rollback. Do not assume Worker rollback reverses stored data or schema migrations.
- Verify reproducible build and local dry-run where useful, with synthetic configuration only. Inspect bundles and logs for secret leakage without printing secrets. No remote deployment, including preview deployment, is authorized.
- Prepare a concise operator checklist for first 4.0.0 deployment and rollback, including stop conditions and verification of both Workers. Leave automated deployment and GitHub integration to TASK-065.

## 4. Authentication and HTTP security

Review TASK-072 evidence and identify missing checks. Use synthetic signed tokens and local fixtures for targeted tests if needed; do not add a production authentication bypass or persist private keys.

Prepare Phase B checks for actual Access-protected hostname: authenticated and unauthenticated API behavior, session expiration and client handling of redirects or HTML instead of JSON, cookie attributes without cookie values, issuer/audience/signature enforcement, key rotation and JWKS cache behavior, spoofed identity headers, user isolation using synthetic accounts where authorized, and CSRF behavior. Simulate rotation locally rather than rotating real Access keys. Distinguish Access-generated responses from application responses.

Verify production CSP including hydration, navigation and accessibility announcer hash; identify potential Cloudflare-injected scripts. Check no-store on API success/error responses and whether personalized HTML also requires no-store; verify HSTS responsibility and other headers. Do not weaken CSP or change Access settings to make tests pass. If current production runs an older release, label observations accordingly; do not claim they verify the candidate.

## 5. Research recovery

Inspect actual schema, revision/generation identity, retry keys, counters and pagination cursors. Design a recovery runbook covering:

- Incident identification, affected user/object, authorization, write quiescence and backup/bookmark selection.
- Supported PITR APIs, actual plan entitlement and retention; distinguish D1 from Durable Object SQLite recovery.
- Restore and restart semantics, integrity checks, summary/counter reconciliation and isolation from other objects.
- Explicit renewal of generation identity after restore before writes resume, using a supported mechanism; do not assume generation stored in the restored database survives rollback. If no safe mechanism exists, report a blocker and propose a minimal separately approved correction. Do not add a public admin endpoint.
- Rejection of stale revisions/cursors and handling of retry keys acknowledged after the recovery point. Do not promise exactly-once behavior across recovery.
- Undo/rollback limitations, recovery point and recovery time objectives (measured or explicitly unknown), operator decision and post-recovery verification.

Use local synthetic experiments for applicable invariants. Remote restore, undo, restart, object deletion or creation of temporary Workers require separate explicit approval with exact scope. Never restore production user data as an experiment.

## 6. Valuation backup and recovery

Review existing user-scoped KV documents for Watchlists and Target Prices. Prepare a minimal backup/export and restore procedure using native tooling where feasible. Preserve exact keys, values, active selection, retained prices and user identity; do not normalize legacy keys or silently truncate over-limit documents. Validate backups using synthetic data, including malformed data, missing documents and partial restore failure. Specify secure storage, access, retention, verification, rollback and deletion of backup copies. Do not commit raw exports or user identifiers.

KV lacks atomic multi-document restore and compare-and-swap. Explain how writes must be quiesced and how partial failure and eventual consistency are handled; do not claim atomic snapshots or restores. No production export, read, write or restore by the agent without explicit approval. A user-operated read-only check may be proposed using aggregate results only. Keep SDI-02 mitigated, not resolved, and SDI-03 documented for uninspected legacy data; neither risk is accepted by this task.

## 7. Capacity, provider bounds and cost (SDI-07)

Review current Cloudflare Free-plan documentation and distinguish account-wide quotas, per-object limits, daily requests/reads/writes, storage and log ingestion. Dashboard evidence is required for account-specific entitlement and billing; do not infer it from public docs. No paid upgrade.

Measure representative and worst permitted workloads locally using synthetic data and mocked providers: empty watchlist, typical watchlist, 1,000-stock watchlist, 50 watchlists, 5,000 retained prices, Research summary/history and mutations. Do not generate maximum-size production objects or issue bulk real Yahoo requests. Quantify KV reads/writes, DO RPC and SQL rows, serialized sizes, provider batch sizes, request counts, concurrency, retries/timeouts and failure behavior. Distinguish measured results, estimates and unknowns. Include the extra KV read from TASK-070. Check that empty and USD-only cases avoid unnecessary provider calls where applicable.

Assess Yahoo batch/rate bounds, provider throttling, partial failures and request amplification. Use bounded local experiments and existing provider documentation; any real-provider load experiment requires explicit approval and a request budget. Do not invent a provider quota or guarantee. Recommend minimal remediation if needed, with a separate approval before implementation.

## 8. Observability and operational procedures

Review existing diagnostics and Cloudflare logging configuration. Identify useful signals for auth failures, persistence failures, provider degradation, conflicts, capacity and deployment failures. Verify that tokens, secrets, raw user identifiers and private financial data are not unnecessarily logged or exported. Distinguish actual log fields from proposed changes. Document how the owner can inspect health and troubleshoot failures without adding monitoring infrastructure, new endpoints or paid services. Record the unresolved historical UUID fixture provenance without exposing its value or assuming it is synthetic.

## 9. Phase A deliverables and approval gate

Update existing operations deployment/diagnostics guides and ROADMAP in place where facts or procedures change. Add a concise operational assessment and recovery plan to the TASK-056 record; create a dedicated recovery guide only if necessary for a usable standalone runbook. Keep ARCHITECTURE.md a current architecture description, not a task log.

Provide a table of checks with PASS, FAIL, PARTIAL, NOT VERIFIED or NOT APPLICABLE, evidence, limitations and release impact. List exact proposed Phase B actions, target environment, resource names to be confirmed, synthetic data, expected cost/request budget, cleanup, and separate approvals for any remote mutation. Prefer an isolated preview or temporary environment for candidate verification; if unavailable, defer deployed-candidate checks to a separately approved release procedure. Existing production observations cannot prove candidate behavior.

Stop after Phase A. TASK-056 stays Ready. Do not start TASK-057 or TASK-065. Product Owner must approve Phase B scope and any residual-risk decisions separately.

## 10. Phase B — Remote verification (not yet authorized)

After explicit approval, execute only the agreed checks. Prefer owner-operated dashboard/browser checks and aggregate evidence. Do not request tokens, cookies, private keys or production exports in chat or commit them. Verify account limits and usage, actual binding and private Worker exposure, Access and security behavior, and approved synthetic recovery tests. Separate read-only checks from remote creation/deployment, restore and deletion approvals. Do not bypass Access, change jurisdiction, alter production data, upgrade plans or enable new public endpoints. If a candidate environment cannot be verified safely, record the remaining release gate rather than claiming success.

Record exact evidence, environment/version, failures, cleanup and unresolved items. A successful local assessment is not remote verification.

## 11. Verification policy

Follow CLAUDE.md: targeted unit/integration/E2E checks only where justified by the investigation. For documentation-only changes, verify links, formatting and consistency; no routine full local suites. Preserve failed logs/traces before reruns. No arbitrary sleeps, increased retries/timeouts, weakened assertions or disabled gates. Use real workerd for relevant storage experiments. Full regression, dependency checks and CodeQL remain GitHub CI responsibilities. Report local versus pending CI separately.

## 12. Acceptance criteria

1. Current deployment topology and operational constraints verified against source/configuration.
2. Practical deployment and rollback procedure with partial-failure handling.
3. Research recovery procedure addresses generation renewal, stale clients, retry loss and isolation, or explicitly identifies blockers.
4. Valuation backup/restore procedure addresses consistency, privacy and partial failure.
5. Resource and Yahoo request bounds assessed with reproducible measurements and clearly labeled unknowns.
6. Authentication/HTTP checks distinguish local built Worker, current deployed version and candidate verification.
7. Free-tier and remote exposure claims supported by appropriate evidence or explicitly unverified.
8. SDI-07 disposition and all outstanding release risks documented; no implicit risk acceptance.
9. Phase B approved scope completed or explicitly deferred by Product Owner with remaining release gates recorded.
10. Documentation concise, consistent and operationally usable; no unnecessary infrastructure code.

Final verdict: READY FOR NEXT REVIEW, CONDITIONAL or BLOCKED. Explain release blockers separately from task completion. Done means technical completion of agreed scope, not CI success, Product Owner acceptance or release approval.

## 13. Non-goals and restrictions

No application refactoring, new dependencies, permanent diagnostic scripts, persistence migration, new admin API, CI/CD changes, paid services or autonomous remote operations. No production data access or mutation, deployment, restore, deletion, settings changes or key rotation without separate explicit approval. No staging, committing, pushing, merging, stash or other Git-state changes. Stop and report if remediation is necessary. Preserve existing Security Gates and architecture decisions.
