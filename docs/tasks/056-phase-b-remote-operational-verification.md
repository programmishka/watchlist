# TASK-056 Phase B — Remote Operational Verification

**Status:** Ready for B0 only  
**Prerequisites:** TASK-056 Phase A, TASK-072, TASK-073 and TASK-074; verify their actual CI and acceptance status.  
**Release:** 4.0.0  
**Findings:** R1, SDI-07

## 1. Objective

Verify the actual Cloudflare operational behaviour of the release candidate, not merely local workerd behaviour. Close R1 and SDI-07 only on sufficient evidence. Reuse TASK-048b, TASK-056 Phase A, TASK-072, TASK-073 §14.6 and TASK-074 evidence and reconcile this specification with the current authoritative documentation. Report discrepancies before proceeding. No production deployment is authorized.

## 2. Constraints and approval model

Follow CLAUDE.md and the native-first policy. No new permanent infrastructure, dependencies, application changes or operational scripts. No Git-state changes (including stash), pushes, merges or workflow triggers. No production data access or mutation. Never use production bindings, secrets or object identities for experiments. Use synthetic data and separate identities; the operator performs real Access login without sharing credentials or tokens. Do not put credentials, raw logs, user IDs, backup contents or secrets in the public repository.

Every remote action or explicitly bounded batch of actions requires separate Product Owner approval of exact commands, account, resources, expected effects, budget and stop conditions. Read-only remote inspection also requires approval. Destructive restores, rollback, undo and cleanup require their own approval. This task authorizes local B0 preparation only. Stop at each gate; do not infer approval from previous tasks. No paid upgrade or paid resource. Stop on unexpected usage, exposure, resource identity, authentication, integrity or cost. Preserve evidence before rerunning tests.

## 3. B0 — Local preparation

Read current runbooks, ADR-015/017, decision register, roadmap, Wrangler configs and relevant task records. Identify candidate commit and exact build/runtime versions; verify green CI and unresolved acceptance decisions without inventing evidence. Prepare an ordered command plan and resource inventory. Proposed names: watchlist-candidate, watchlist-candidate-research-store and a dedicated candidate KV namespace; verify availability before creation. Use isolated configuration and local state, not production config substitutions that could accidentally target production. Identify how a real Access-protected candidate hostname can be provisioned on the existing Free account; do not assume a zone or custom domain exists. If unavailable, propose a narrower synthetic-auth experiment and leave real Access gates open.

Prepare account-wide quota baseline, expected requests, reads, writes, storage, CPU, logging and cleanup costs. Obtain current official limits and distinguish dashboard observations from documentation. Proposed provider experiment ceiling: fewer than 40 Yahoo network requests (including cookie/crumb calls), at most one KV write for the provider experiment; other setup/recovery writes have separate explicit budgets. Use a smaller approved budget if necessary. Define stop conditions and exact measurement methodology. Present B1 plan and stop.

## 4. B1 — Candidate provisioning (approval required)

Create only approved temporary resources. Deploy private storage Worker first, then app; verify migration, cross-script binding and EU jurisdiction. Provision required recovery epoch (fresh UTC label, never reuse), hold=off and plan absent in normal operation using the documented first-deploy secrets-file mechanism. Reconcile any parser ambiguity concerning absent plan before deployment. Keep secret files outside repo, restrict permissions, remove after use. Verify storage workers.dev, preview/version URLs, routes and custom domains are disabled or unreachable; record any unverified URL form. No permanent cron. Verify app is Access-protected before exposing test data. Use two synthetic users and isolated KV documents. Verify normal Valuation and Research access. Record versions and stop for B2 approval.

## 5. B2 — Authentication and HTTP security

Using operator-approved authenticated sessions and synthetic data, verify RS256, issuer/audience/expiry enforcement, fail-closed behaviour, user isolation and spoofed identity rejection. Check real Access login, session expiration behaviour, cookie attributes (record attributes only), and API response handling after expiry. Do not change production Access policy or force real key rotation; use existing synthetic rotation evidence and document any unverified real rotation. Verify no-store on successful/error API responses, framework-generated redirects/CSRF responses separately, authenticated HTML caching, nosniff, referrer policy, frame protection, HSTS at edge, enforced production CSP, hydration and accessibility, and any injected Cloudflare scripts. Test ordinary desktop/mobile interactions. Record exact scope of any unverified checks. No token capture in reports.

## 6. B3 — Research recovery (R1)

Follow TASK-073 §14.6 and recovery runbook; reconcile with actual code before execution. Use two synthetic EU objects; establish baseline records, generation, revision, retry keys, cursor and bookmark; add later mutations and independently mutate the second user. Confirm object name/jurisdiction and actual bookmark semantics. Test time-based bookmarks after realistic delay within approved budget; distinguish bookmark restore from time-based lookup. Do not implement bookmark logging here.

Freeze storage deployments/rollbacks except explicitly required recovery configuration transitions. Activate independent global hold; verify all Research access is blocked and Valuation remains available. Quiesce target, bump epoch once with a never-used value, arm restore and wake via approved temporary cron. Verify actual PITR and restart, target data restored, atomic generation renewal, integrity check and completion. Do not release hold before verified completion and explicit operator approval. Verify stale edits, retry intents and cursors rejected, fresh mutation succeeds, second user's acknowledged data unchanged (generation may change). Verify cron removal and normal configuration after completion.

Separately approve and test accidental plan removal while hold remains on; verify no premature reopening, fresh generation and a safe documented completion path. Never intentionally revert epoch or rollback during an active recovery except a separately approved isolated destructive experiment with no production impact. Undo and secret rollback semantics are optional separate experiments; report as unverified if omitted. If time-based lookup fails, report exact limitation and request D4 decision; do not claim arbitrary-time recovery. R1 remains open unless required actual restore, generation, isolation, integrity and safe reopening evidence succeeds and operator accepts remaining limitations.

## 7. B4 — Market data and resource measurements (SDI-07)

Use approved representative valid symbol sets, no fabricated live symbols or unnecessary requests. Measure staged sizes 50, 100, 200, 500, 1000 where budget permits; stop escalation on provider throttling, timeout, CPU/resource error or budget exhaustion. Count actual outbound requests including library authentication calls, FX and other subrequests separately. Verify 200-symbol/8000-byte batch bounds, concurrency <=2, max 10 batches, 5-second call timeout and 10-second Yahoo deadline as implemented; distinguish observed live behaviour from local deterministic failure tests. Do not deliberately overload provider or induce outages. Verify partial results and allocation 503 policy using existing controlled evidence or approved synthetic tests. Record Cloudflare CPU (not wall time), duration, outcome, subrequests, KV/DO usage and available dashboard counters. Compare with current Free limits; no extrapolation from local CPU alone. If 1000 stocks cannot be verified or exceed limits, keep SDI-07 open and propose optimization, supported limit adjustment or explicit operating decision. No code change or plan upgrade.

## 8. B5 — Backup, restore and deployment operations

Use candidate KV only. Follow recovery runbook: distinguish absent key from literal 'Value not found', preserve bytes, verify backup integrity, restore only approved synthetic keys and confirm second user unaffected. Approve destructive restore separately. Verify partial deployment failure handling and ordered deployment without inducing production failures. A Worker rollback is not data rollback; test compatible candidate rollback only with separate approval and outside recovery. Verify recovery secrets survive ordinary deployment and no epoch changes or cron remains. If secret rollback semantics cannot be established, retain documented freeze requirement. Propose protected local backup retention of at most 30 days; record as decision pending unless explicitly accepted.

## 9. B6 — Observability and privacy

Inspect approved candidate logs and dashboard metrics. Record only redacted aggregate evidence. Assess URL, symbol, IP, header and Yahoo crumb logging, native yahoo-finance2 logger configuration and Cloudflare sampling/retention options. Do not intentionally leak tokens or generate provider errors to collect secrets. No logging changes without approval. Recommend minimal settings and record O-LOG decision separately. Distinguish SQL counters from billed usage and verify available account metrics, not assumed equivalence.

## 10. B7 — Evidence, cleanup and completion

Prepare gate table with PASS/FAIL/PARTIAL/NOT VERIFIED, exact evidence, dates, candidate versions, limitations, actual resource use and required decisions. Obtain separate cleanup approval listing exact candidate resources and destructive effects. Remove app before store, then isolated KV and candidate-only Access configuration as appropriate; remove temporary cron, local secret files and synthetic backups according to approved plan. Verify candidate resources gone and production untouched. Never delete shared or production resources. If cleanup is deferred, document remaining exposure and owner.

Update existing TASK-056 record, recovery/deployment/diagnostics runbooks, ROADMAP and decision register concisely. Update ARCHITECTURE only for actual architectural facts; preserve historical audit evidence and append remediation status. No new report file unless necessary and approved. Carry forward first-deploy secrets, secret preservation, epoch monotonicity, recovery freeze, private store, EU jurisdiction and no permanent cron to TASK-065 and TASK-058. Record SDI-02/03 residual risks, UUID provenance and other open decisions without assuming acceptance.

Verdict: PASS only for verified mandatory gates; CONDITIONAL for explicit outstanding limitations or deferred tests; BLOCKED for failed mandatory release gates. Technical completion is separate from Product Owner acceptance and release approval. R1 and SDI-07 must not be closed merely because local tests passed. If real Access or CPU evidence is unavailable, state that explicitly. No production release authorization. Stop before TASK-057 and TASK-065.

## 11. Verification policy

Use existing tests and prior evidence; targeted local checks only if necessary. Documentation-only changes require formatting and link checks, not repeated full suites. Full regression and CodeQL remain GitHub CI responsibilities. Report actual executed checks, skipped checks and reasons, failures and preserved diagnostics. Do not rerun until green without diagnosis.

## 12. First deliverable

Complete B0 only and return the exact proposed B1 commands, resource names, Access feasibility, budget, prerequisites, stop conditions and approval request. Do not perform remote actions until approved.
