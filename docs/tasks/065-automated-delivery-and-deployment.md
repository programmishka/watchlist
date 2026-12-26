# TASK-065 — Automated Delivery and Deployment

**Status:** Ready (implementation and local verification; remote bootstrap requires approval)  
**Target:** Before TASK-080 / release 4.1.0  
**Branch:** `feature/065-Automated-Delivery-and-Deployment` (adapt to repository conventions)  
**Baseline:** Production 4.0.0, Cloudflare Workers Free, single-user operation.

## 1. Objective

Make merging a reviewed release PR into `main` the sole routine production deployment authorization. Automate technical verification, deployment and reporting so the Product Owner focuses on requirements and functional acceptance rather than dashboards, test accounts, browser consoles and release checklists.

Reuse existing CI, deployment scripts, tests and operational safeguards. Do not repeat the extensive TASK-056 architecture verification for routine releases. Preserve accepted residual risks without claiming they are resolved.

## 2. Baseline inspection

Read CLAUDE.md, ROADMAP, existing TASK-065 material, TASK-056/058 records, deployment/recovery/diagnostics runbooks, package scripts, Wrangler configurations, GitHub workflows and branch protection evidence. Reconcile this specification with existing requirements; report material conflicts before implementation.

Inspect the current two-Worker architecture, production KV, private SQLite Durable Object storage, EU jurisdiction configuration, Access JWT validation, recovery epoch/hold/plan semantics and version injection. Identify which checks can be automated using supported APIs and which cannot. Verify current GitHub and Cloudflare capabilities from authoritative documentation, including plan restrictions and token scopes. Do not assume dashboard or API access.

## 3. Delivery contract

- Feature branches: local verification and PR into develop.
- Develop: existing integration CI and required quality/security gates.
- Main: protected release PR; successful merge authorizes routine deployment of that exact commit, after required post-merge CI succeeds.
- No production credentials or deployment privileges in PR jobs, fork workflows or untrusted code contexts.
- No additional permanent release branch or mandatory manual environment approval for routine releases.
- Preserve branch protection; never bypass failed or missing required checks.
- Documentation-only changes must not deploy. Changes to runtime code, build inputs, dependencies, configuration or version metadata must not be accidentally excluded. Unknown change classifications fail closed or require review.
- Require explicit release version reconciliation using package.json and package-lock.json; retain the existing tag convention (e.g. 4.1.0, no v prefix). Do not silently bump versions or overwrite tags.

## 4. Workflow architecture

Implement a dedicated GitHub Actions production delivery workflow using Wrangler and the existing deployment mechanism where appropriate. Select the trigger design after inspecting existing CI: either a dependent deployment job or a verified successful main CI completion. Bind the deployment to the exact tested SHA, not a moving branch head. Verify event origin, branch, CI conclusion and required jobs; reject stale or superseded runs.

Serialize production deployments with a dedicated concurrency group. Do not cancel an in-progress deployment midway. Recheck eligibility immediately before writes. Ensure reruns are safe and cannot silently repeat a partially failed deployment; reconcile remote state before an explicitly authorized retry.

Use pinned action revisions according to repository policy, minimal GitHub token permissions, locked dependencies and the supported Node version. Build with npm ci, npm run gen and npm run build as required. Deploy the verified build rather than rebuilding from an unrelated checkout. Avoid redundant builds where existing tooling permits.

## 5. Risk-based release policy

| Class | Examples | Required treatment |
|---|---|---|
| Standard | UI, compatible business logic, tests | CI, automatic preflight, deploy, smoke tests |
| Elevated | Storage schema, auth, CSP, Worker configuration, dependency changes affecting persistence | Explicit PR risk assessment; targeted tests; isolated remote verification and protected backup when warranted |
| Critical | Destructive migration, PITR, restore, deletion, recovery epoch changes | Separate explicit approval and existing operational runbook; excluded from routine automation |

Define a conservative, testable classification mechanism. Do not infer safety solely from a PR label or filename. Ambiguous changes stop for review. TASK-080 requires targeted schema compatibility and recovery compatibility tests; it does not automatically require a full candidate recreation.

## 6. Credentials and trust boundaries

Design least-privilege Cloudflare credentials for deployment and read-only verification. Separate privileges where feasible; restrict to the intended account and resources to the extent supported. Document any unavoidable account-wide scope and obtain approval before provisioning. Store credentials in protected GitHub environment secrets, restricted to trusted main workflows. Never print tokens, Access cookies, audience values, user identifiers, provider crumbs or production data. Disable shell tracing around sensitive commands. Do not expose secrets in artifacts, caches, summaries or failure output.

One-time bootstrap may require the Product Owner to create credentials or configure GitHub/Cloudflare settings. Consolidate this into one concise request with exact permissions and steps. Do not request broad permissions simply to obtain optional telemetry. No production operations are authorized merely by this task being Ready.

## 7. Automated production preflight

Before any deployment, verify as supported:

- Correct account, target Worker names and expected current deployment state.
- Production KV and Research bindings; no candidate/staging identifiers.
- Private storage Worker: no public hostname, preview URLs, routes or custom domains.
- Expected SQLite namespace and migration configuration, EU jurisdiction setting.
- Required Access and recovery Secret names; recovery plan absent, no active recovery or hold, no unexpected Cron Trigger.
- Sufficient relevant resource headroom where measurable.

Secret names alone do not prove hold is off or epoch is correct. Establish a safe, non-disclosing verification mechanism or a conservative explicit operational interlock. Never read or reset secret values merely to satisfy preflight. If a required invariant cannot be verified, stop; optional telemetry may be reported unavailable. Do not equate missing analytics with zero.

## 8. Backup policy

Routine non-persistence releases need no new production backup. For elevated changes requiring backup, design a protected procedure preserving exact bytes, key presence, SHA-256 and manifest, with explicit retention and deletion. Never upload production holdings, prices or Research data to ordinary GitHub artifacts, logs or caches. Do not put a production user identifier into CI solely to automate backups. If no approved secure backup destination and access model exist, retain the existing manual backup gate for those changes only. Do not automate production restores or PITR. Document the distinction between KV backup and Research recovery.

## 9. Deployment sequence

Determine affected Workers from the last successfully deployed release, not merely the previous commit. Include shared dependencies and configuration changes. Deploy the storage Worker first when required, then the application Worker. Skip unnecessary storage deployments only when compatibility and change detection are established; otherwise use the documented safe order. Preserve existing secrets, recovery epoch, hold, bindings, Access policies and disabled tracing. Never introduce a recovery plan, cron or production data mutation as part of routine deployment.

Verify each deployment before continuing. Record exact commit, package version, Worker version identifiers, traffic allocation and timestamps. A partial failure stops subsequent operations and produces an actionable report. Do not automatically roll back either Worker, restore data, retry writes or change recovery state.

## 10. Automated smoke tests

Implement a small bounded post-deployment suite with explicit timeouts and sanitized output:

- HTTPS and unauthenticated Access protection for app/API; no user data exposure.
- Private storage and disabled preview exposure, using configuration and representative edge checks.
- Authenticated document: expected package version, title, main landmark, no-store, enforced CSP with nonce and existing security headers.
- Authenticated API: expected status, no-store, safe response shape.
- Representative immutable asset cache policy.
- Read-only Research/storage reachability and isolated test identity, if safely supported.
- Deployment versions and configuration match expected state; operational errors/resource violations where available.

Investigate Cloudflare Access Service Tokens and compatibility with the actual JWT issuer/audience/algorithm/sub validation. Use a dedicated machine identity, never the Product Owner's session or OTP. Prove it cannot impersonate or access the productive user's data. Do not weaken existing authentication, introduce a bypass, or expose a privileged diagnostic endpoint. If service identity cannot be supported safely, implement all other checks and propose the smallest separately approved solution; explicitly report authenticated coverage as unavailable until resolved. A routine release must not be declared fully verified when mandatory smoke tests are missing.

Avoid production writes, synthetic reviews, market-data calls and repeated page refreshes in automated smoke tests. Any necessary test-state initialization must be separately approved and isolated. Use mocked provider tests in CI. Do not require manual browser scripts or multiple user accounts for ordinary releases.

## 11. Staging and verification strategy

Prefer local deterministic integration/E2E tests for routine changes. Evaluate a reusable isolated staging environment only for elevated-risk changes where remote evidence is necessary. It must use separate storage, credentials/audience and synthetic data; no production bindings. Do not recreate the previous candidate environment automatically or incur paid usage without approval. Use existing axe tests; do not make manual Lighthouse runs a routine gate. Recovery/capacity/provider stress experiments remain separate tasks.

## 12. Release metadata and reporting

After successful deployment and mandatory smoke tests, create or publish the release for the exact deployed SHA and package version, using reviewed release notes and the existing tag convention. Never overwrite an existing tag or release for a different commit. Handle reruns idempotently. If deployment or smoke tests fail, do not publish a successful release; report partial state and preserve evidence. If an existing release conflicts, stop rather than silently editing it.

Provide a concise GitHub Actions summary and normal workflow notification: version, SHA, deployment status, smoke results, skipped/unavailable checks, any partial deployment and next action. No routine manual confirmation after a successful merge. No extra notification service required.

## 13. Failure and recovery policy

CI failure, missing credentials, ambiguous target, failed mandatory preflight or backup, incompatible schema, active recovery, failed deployment or mandatory smoke failure must stop the relevant sequence. Distinguish pre-write failure from partial deployment and post-deploy verification failure. Provide exact safe next steps without exposing secrets. Retain manual emergency deployment/recovery runbooks and existing explicit approvals for destructive operations. No automatic rollback in this task.

## 14. Implementation and verification phases

### A — Design and local implementation

Inspect baseline, document concise design and required one-time bootstrap. Implement workflow, scripts, tests and runbook updates. Use mocked Cloudflare/GitHub responses and local dry runs; no remote production reads or writes. Test trigger eligibility, exact SHA, stale runs, concurrency, docs-only changes, credential absence, wrong bindings, active recovery, backup requirement, partial deployment, smoke failure and release idempotency. Verify secret redaction on failure paths.

### B — CI and isolated validation

Run existing check, lint, build, unit/integration/E2E suites as applicable, dependency audit and workflow validation. Required GitHub CI/CodeQL/Dependency Review remain unchanged. Validate the deployment sequence with mocks and Wrangler dry runs. If remote staging is necessary, propose one bounded automated run with resource names, budget, cleanup and credentials; obtain approval before creating resources. Do not require the Product Owner to execute technical test scripts.

### C — One-time production enablement

Stop for a consolidated approval before changing GitHub environment settings, provisioning credentials, enabling automatic production deployment or performing production operations. Reconcile existing runbook restrictions explicitly: routine trusted CI deployment may be authorized by merge after bootstrap; agent-driven production reads/writes and critical operations retain their separate restrictions. Provide a safe enablement order so merging the workflow itself cannot unexpectedly redeploy 4.0.0 or publish duplicate metadata. Validate with a bounded authorized run or the first real release, as agreed. Do not manufacture a release solely for testing.

### D — First routine release

Use TASK-080 / 4.1.0 as the intended first functional delivery after pipeline readiness. Record the actual automated deployment and smoke evidence. Until that occurs, distinguish implementation complete, pipeline enabled, and end-to-end production delivery verified.

## 15. Acceptance criteria

- [ ] Existing CI and branch protection preserved; exact successful main SHA required.
- [ ] Routine merge to main is the sole deployment approval after one-time enablement.
- [ ] No deployment for docs-only changes; relevant runtime/build/config changes detected.
- [ ] Least-privilege credentials and trusted workflow boundaries documented and verified.
- [ ] Automated preflight, risk classification and safe backup decision implemented.
- [ ] Correct Worker order, serialized execution and partial-failure stop behavior tested.
- [ ] Automated bounded smoke tests with explicit authenticated coverage status.
- [ ] No routine production mutations, provider load tests, recovery changes or automatic rollback.
- [ ] Release metadata published only after successful verification; reruns safe.
- [ ] Concise actionable summary; no sensitive data in logs or artifacts.
- [ ] Local tests, static checks and required GitHub CI pass.
- [ ] Runbooks and ROADMAP updated; accepted residual risks retained.
- [ ] One-time bootstrap approved and completed before automatic production writes.
- [ ] First real automated production delivery verified, or explicitly recorded as pending.

## 16. Scope and documentation

Update existing deployment/recovery/diagnostics runbooks, ARCHITECTURE.md, ROADMAP and TASK-065 record in place. Keep documentation proportional to the change. Update CLAUDE.md only where necessary to describe the new delivery authorization boundary; broader workflow simplification belongs to TASK-081.

Out of scope: TASK-080 implementation, architecture redesign, paid-plan upgrade, capacity investigations, provider logging remediation, automatic rollback, production PITR/restore, broad browser testing and unrelated dependency upgrades. Do not change production 4.0.0 or its tag/release during local implementation.

## 17. Completion report

Report briefly: chosen trigger and trust model, changed files, tests and results, automated versus unavailable checks, required one-time setup, remaining risks and exact next approval. Escalate only material blockers or security decisions. Do not stage, commit, push, merge, provision credentials or modify remote resources without the applicable authorization. Stop at the enablement gate. The goal is a repeatable delivery pipeline, not another lengthy manual release verification exercise.
