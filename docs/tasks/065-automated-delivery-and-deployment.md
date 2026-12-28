# TASK-065 — Automated Delivery and Deployment

**Status:** Done. Phases A and B were implemented on 2026-12-26 ([§18](#18-implementation-record-2026-12-26)). Phase C (pipeline enablement) was **accepted by the Product Owner on 2026-12-27** ([§19.3](#193-final-verification-and-phase-c-acceptance-2026-12-27)). The **first automated production delivery** (Phase D, release 4.1.0 / TASK-080) **succeeded** ([§20](#20-first-automated-production-delivery-phase-d))  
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

## 18. Implementation record (2026-12-26)

Phases A and B were implemented locally. Nothing was staged, committed or pushed. No remote resource,
GitHub setting, credential or production system was read or changed. The status stays `Ready`: the
acceptance criteria that need the bootstrap, GitHub CI and the first real delivery are still open
(§18.6).

### 18.1 Conflicts reported and Product Owner decisions (2026-12-26)

| Conflict | Decision |
| --- | --- |
| The ROADMAP row and the TASK-063 record planned *Cloudflare Workers Builds, no Cloudflare deployment token at GitHub*. This specification asks for GitHub Actions with environment secrets. Workers Builds cannot gate on GitHub CI for an exact commit, order two Workers fail-fast, or run a preflight (Cloudflare documentation) | **GitHub Actions** with Cloudflare tokens in a protected environment; the earlier note is superseded ([ADR-018](../decisions/ADR-018-automated-production-delivery.md)) |
| `workflow_run` runs the default branch's (`develop`) workflow file with `GITHUB_REF` = `develop`, so a `main`-only environment never gives it secrets. A job inside `ci.yml` would break the CLAUDE.md rule that `ci.yml` is verification only | **A separate push-on-`main` workflow** that waits for CI of the same commit |
| Access service-token JWTs have `sub: ""` (Cloudflare documentation), which the identity policy rejects | **Service token, document-level coverage**; the authenticated data path and Research reachability are reported as unavailable |
| ROADMAP dependency 065 → 057 (057 still deferred) | This specification schedules 065 before TASK-080; recorded in the ROADMAP |

### 18.2 Design

Summary as revised after the Product Owner's code review ([§18.8](#188-code-review-and-simplification-2026-12-26)).
The details are in the [deployment runbook](../operations/deployment.md#automated-production-delivery-task-065).

- **Trigger and trust:** `.github/workflows/delivery.yml` has three jobs:
  - *Plan* (no secrets);
  - *Deliver* (environment `production`);
  - *Publish* (`contents: write`).

  It runs on push and dispatch on `main` only; every job is limited to this repository and
  `refs/heads/main`. `permissions: {}` at the top, concurrency group `production-delivery` without
  cancellation, the same pins and Node.js version as `ci.yml`, no persisted credentials, no dependency
  cache, no `${{ }}` in `run`. Each credential reaches only its step; the wrangler child process gets
  only the deploy token.
- **Exact commit:** the plan waits up to 60 minutes for the `push` CI run of the same commit on `main`
  (`.github/workflows/ci.yml`, success, exactly one successful `CI Gate`). The final preflight rechecks
  this, and that `main` still points to the commit.
- **Last verified delivery:** the newest published release whose delivery record names an ancestor
  commit; before the first one, the committed 4.0.0 baseline (`e111860`, `fb57b7a1`, `6e11c34d`). Tags
  are not proof of delivery.
- **Classification** (`plan.mjs`): paths only. Documentation and an explicit tooling list skip, runtime
  paths deploy, anything else stops. The reviewed `## Delivery` declaration decides the class; path
  minimums (`elevated` for security, persistence, the storage Worker, Wrangler and build configuration)
  can only raise it. Critical releases stop, `Production backup: required` waits for `confirm_backup`.
- **Deliver order:** `npm ci`, `npm run gen`, `npm run build`, then the **final preflight** (live,
  read-only), then the deployment, then the smoke tests.
- **Preflight** (`preflight.mjs`):
  - the interlock;
  - the committed configurations read by Wrangler's own reader (`experimental_readRawConfig`). These
    invariants refuse critical configuration and migration changes;
  - the active versions against the expected state;
  - bindings, no recovery plan Secret, exposure, Cron Triggers, the SQLite namespace, routes (from the
    account-level script list) and Custom Domains.

  Unexpected response shapes and incomplete pages fail closed. Setting a Secret creates a new version,
  so a hold or epoch change since the last delivery fails the version check.
- **Deployment** (`deploySequence.mjs`): always both Workers, through `runOrderedDeployment` and the
  remote `DEPLOYMENT_STEPS` of `scripts/deploy-ordered.mjs` (made `async`, behaviour unchanged). Each
  step is followed by a 100 % verification of the version from Wrangler's ND-JSON output.
- **Smoke tests** (`smoke.mjs`): at most 12 GET requests; normally 8. Checks:
  - the exact version element;
  - the committed security headers and CSP directives, imported from `responseSecurity.ts` and
    `contentSecurityPolicy.ts`, with the CSP nonce equal to every script element's nonce;
  - the API status before its body.

  A `2xx` for the machine identity stops the suite without reading the body. Credentials go only to
  the application origin.
- **Release** (`publishRelease.mjs`): tag, release and delivery record for the exact commit,
  idempotent, never edited on conflict.
- **Exceptions:**
  - `mode: verify`: a read-only check.
  - With `accept_production_versions`: a retry after a partial delivery.
  - `mode: reconcile`: records a lost publication or a manual deployment without redeploying, for an
    explicit `reconcile_commit` (never the run head). Both active versions must carry that commit's
    deployment message.

  A failed publication is normally completed by *Re-run failed jobs*.

### 18.3 Changed files

- New: `.github/workflows/delivery.yml`.
- New: `scripts/delivery/`. Modules: `cli.mjs`, `ciEligibility.mjs`, `deploySequence.mjs`, `http.mjs`,
  `plan.mjs`, `preflight.mjs`, `publishRelease.mjs`, `smoke.mjs`; with seven spec files.
- Changed: `scripts/deploy-ordered.mjs` (async runner that passes the step to `run`; header comment)
  and `scripts/deploy-ordered.spec.ts` (awaits).
- New: `docs/decisions/ADR-018-automated-production-delivery.md`.
- Updated in place:
  - `ARCHITECTURE.md` §12.1 (rule 11), §14 and §17;
  - `docs/operations/deployment.md` (status, section *Automated production delivery*, storage
    requirements 4, 5, 6 and 8);
  - `docs/operations/recovery.md` (release backup policy, freeze interlock in safeguard 2);
  - `docs/operations/diagnostics.md` (delivery evidence);
  - `docs/development/development-guide.md` (release step, CI boundary);
  - `docs/decisions/README.md`, `docs/ROADMAP.md`, `CLAUDE.md` (delivery authorization boundary);
  - this record.

`ci.yml` and `package.json` are unchanged.

### 18.4 Local verification (after the revision)

| Check | Result |
| --- | --- |
| `npx vitest run scripts/` (delivery specs plus the existing script specs) | 9 files, **155 tests passed** (after §18.9) |
| Document policy against the real SSR output and headers of the built application (`npm run preview`, local only) | version element `Application version v4.0.0`, no CSP or nonce deviation |
| The delivery's own deploy commands with `--dry-run --outdir <temp>`, through the same shell path | Both accepted (status 0); bindings `RESEARCH_STORE`, `WATCHLIST_KV` (the production namespace), `ASSETS`, `RESEARCH_STORE_JURISDICTION ("eu")` |
| Classification of this working tree against the 4.0.0 baseline commit | `none`, no runtime change. The untracked `scripts/delivery.zip` would be `unclassified` if it were committed |
| CLI negative paths (no network) | unknown command exit 2; `plan` on `develop` stops; `reconcile` without `reconcile_commit`, or with a commit outside the run's history, stops before any request; `deploy` without credentials stops before any command; verify-mode `preflight` reads the configuration with Wrangler, then stops without credentials |
| `npm run lint` | passed |
| `npm run check` | 0 errors, 0 warnings |
| `npm run build` | passed |

Not run locally (justified by scope: no file under `src/` or `tests/` changed): the complete unit
suite, the integration suite and the E2E suite. They, *Dependency Audit*, *Dependency Review* and
CodeQL **remain pending in GitHub CI**. No dependency was added.

### 18.5 Automated versus unavailable checks

- **Automated:**
  - CI eligibility;
  - classification;
  - version and release-notes reconciliation;
  - the preflight items in §18.2;
  - the ordered deployment with per-Worker verification;
  - the smoke tests;
  - release publishing.
- **Unavailable, reported in every run:**
  - the authenticated data path and Research reachability (requirement 8 of the storage deployment
    requirements stays a manual check after every delivery);
  - resource headroom;
  - the epoch and hold values (by design; covered by the version match, the plan and Cron checks and
    the interlock).
- **Not detected automatically:** destructive schema changes (declaration and CI compatibility tests).
- **Assumptions to confirm in the validation run:** taken from Cloudflare's documentation, only
  mock-tested, and failing closed if wrong:
  - the response shapes of `deployments`, `versions/{id}` (`resources.bindings`), `subdomain`,
    `schedules`, the script list (`routes`), `durable_objects/namespaces` and `workers/domains`;
  - whether the deploy token needs *Account Settings: Read*;
  - whether *Individual Workers* permissions can replace the account-wide *Workers Scripts: Edit*;
  - that Workers Logs and Wrangler output stay free of the masked account subdomain.

### 18.6 Acceptance criteria (§15)

| Criterion | State |
| --- | --- |
| Existing CI and branch protection preserved; exact successful `main` SHA required | Met locally (`ci.yml` unchanged; exact-commit gate tested). GitHub CI pending |
| Routine merge to `main` is the sole deployment approval after enablement | Met; effective since Phase C was accepted (2026-12-27) |
| No deployment for documentation-only changes; runtime, build and configuration changes detected | Met (tested; dry run); unknown paths stop |
| Least-privilege credentials and trusted workflow boundaries documented and verified | Met. The read-only token and the service token were verified by the read-only validation (§19.3). The deploy token is first used by the 4.1.0 delivery |
| Automated preflight, risk classification and safe backup decision | Met (mock-tested) |
| Worker order, serialized execution, partial-failure stop | Met (tested; concurrency statically checked) |
| Bounded smoke tests with explicit authenticated coverage status | Met; coverage "document level, data path unavailable" |
| No routine production mutations, provider load, recovery changes or automatic rollback | Met by design and tests |
| Release metadata only after verification; reruns safe | Met (tested) |
| Concise actionable summary; no sensitive data in logs or artifacts | Implemented; redaction tested; no artifacts are uploaded. Live log content unverified |
| Local tests, static checks and required GitHub CI pass | Local passed. All corrections reached `main`, which the ruleset admits only with a successful *CI Gate*. No individual CI run result was supplied to the agent |
| Runbooks and ROADMAP updated; residual risks retained | Met |
| One-time bootstrap approved and completed before automatic production writes | Met: approved 2026-12-26, completed and accepted 2026-12-27 (§19), before any automated production write |
| First real automated production delivery verified, or explicitly recorded as pending | Recorded as **pending:** TASK-080 / 4.1.0 |

### 18.7 Next approval (Phase C, consolidated)

One Product Owner decision covers:

- the two Cloudflare tokens with the listed permissions;
- the Access service token and its *Service Auth* policy on the production Access application;
- the GitHub environment `production` (created first and frozen), its secrets and the variable
  `PRODUCTION_DELIVERY`;
- one read-only validation dispatch with `mode: verify` against the running 4.0.0, with its exit
  criterion.

Exact steps and the safe order are in the
[deployment runbook](../operations/deployment.md#one-time-enablement-phase-c-product-owner). The
account-wide scope of *Workers Scripts: Edit* needs explicit acceptance, unless *Individual Workers*
permissions turn out to suffice.

### 18.8 Code review and simplification (2026-12-26)

The Product Owner's review accepted the architecture and asked for a smaller pipeline and for
correctness fixes. Findings and their handling:

| Review item | Accepted? | Change |
| --- | --- | --- |
| 1. Simplify classification | Accepted | Removed the import-closure resolver, the storage-affected detection, the added-line SQL heuristic and the content diffs of configurations and manifests. Classification is now by path only. The reviewed declaration decides; path minimums raise it. Both Workers deploy on every delivery (the documented safe order, as `npm run deploy`). Unknown paths, including any new script outside an explicit tooling list, stop. `src/**` test-support files and `worker-configuration.d.ts` now count as runtime |
| 2. Preflight timing | Accepted | The build runs first; the final preflight (CI and head recheck, live state) is the last step before the first write. The interlock value is a job-start snapshot (a workflow token cannot read variables, GitHub documentation). The live signals are therefore the version match (Secret changes create versions), the plan Secret and the Cron Triggers. The recovery runbook now waits for running deliveries; the remaining seconds-wide race is documented |
| 3. Response validation | Accepted | `list()` rejects non-arrays and incomplete pages; every object endpoint validates its shape; nothing defaults to an empty list. Routes come from the account-level script list (documented `routes` field), which removes the zone-visibility gap and the read token's zone permissions. The custom JSONC parser is replaced by Wrangler's own `experimental_readRawConfig`, which also reports a redirected deploy configuration |
| 4. Smoke tests | Accepted | Checks the exact text of the version element, the committed CSP directives with exactly one `script-src` nonce equal to every script's nonce, and the committed header values. The API status is checked before the body, and a `2xx` stops the suite unread. Credentials go to the application origin only. Coverage reporting is unchanged |
| 5. Release reconciliation | Accepted | Only delivery records (and the committed 4.0.0 baseline, which replaces the `DELIVERY_BASELINE_VERSIONS` variable) count as deliveries. A tag on the same commit no longer means "delivered". A failed publication is completed by *Re-run failed jobs*, or by `mode: reconcile` without redeployment. Tag and release conflict safeguards are unchanged |
| 6. Workflow | Accepted | `plan` requires `refs/heads/main`. Three jobs kept; pins, permissions, environment and concurrency unchanged; no required reviewer |
| 7. Scope | Accepted | No new dependency, service, staging environment or approval gate. Deployment reuses `scripts/deploy-ordered.mjs`; smoke tests reuse the application's policy modules. Tests for deleted mechanisms were removed |

**Size** (lines, Prettier-formatted):

| Part | Before | After |
| --- | --- | --- |
| Implementation, including the workflow | 2,465 (11 modules) | 2,124 (8 modules) |
| Specs | 1,568 | 1,554 |

The smoke module grew (from 245 to 332 lines) for the stricter checks.

**Checks after the revision:** as in §18.4 (all run after the revision).

### 18.9 Final code review (2026-12-26)

The Product Owner accepted the revised architecture and asked for four points only:

| Point | Change |
| --- | --- |
| 1. Recovery interlock | The recovery runbook's incident checklist (both stores, new step 4) and Research safeguard 2 now require `PRODUCTION_DELIVERY` = `frozen` **and** waiting until no delivery run is queued or in progress, before any production recovery action. Both runbooks and ADR-018 state that the variable is a job-start snapshot, not an atomic lock. There is no locking mechanism |
| 2. Reconciliation provenance | `mode: reconcile` needs `reconcile_commit` (full SHA, on `main`, with successful CI), and that commit is checked out, read and recorded; the run head never is. The preflight additionally requires both active versions to carry the deployment message `Watchlist <version> (<12-character commit>),` (Cloudflare version annotation `workers/message`, written by every delivery's `--message`; field name confirmed in the installed Wrangler). The message format has one definition (`releaseLabel`). Manual deployments to be recorded set the same message (runbook) |
| 3. Custom domain validation | Every Custom Domain entry must name its Worker; a malformed entry fails the check |
| 4. Verification and Phase C | Focused tests added (provenance, malformed domains, checkout of the planned commit). The [Phase C procedure](../operations/deployment.md#one-time-enablement-phase-c-product-owner) is consolidated into one approval with steps, an exit criterion and an undo. It also corrects the order: create the protected environment first, frozen, because GitHub creates a referenced but missing environment without protection rules |

Checks after this review: the script specs (9 files, 155 tests passed), `npm run lint` passed,
`npm run check` 0 errors and 0 warnings, `npm run build` passed.

### 18.10 CodeQL findings in PR #40 (2026-12-27)

Three High findings: *incomplete multi-character sanitization* in `smoke.mjs` and in `smoke.spec.ts`,
and a *bad HTML filtering regexp* in `smoke.spec.ts`. The cause was regex replacement applied to HTML:
stripping comments and tags to read the version element, and removing a script element from a test
fixture. Neither was sanitization (the output is never rendered), but stripping HTML is fragile.

The fix inspects instead of rewriting:

- `versionElementText` matches the exact server-rendered markup of the version element (only Svelte's
  scoping classes may vary) and requires exactly one occurrence, so anything else fails closed;
- the spec builds its document variants from an explicit fixture function instead of filtering HTML.

Exact version and CSP nonce validation are unchanged, and no alert was dismissed. Checks: the delivery
specs (7 files, 142 tests passed), `npm run lint`, `npm run check` (0 errors, 0 warnings); the real SSR
document still yields `v4.0.0` with no policy deviation. CodeQL itself runs in GitHub.

## 19. Phase C enablement record

**Approval (Product Owner, 2026-12-26):** the revised implementation and the final review findings are
accepted. The account-wide scope of *Workers Scripts: Edit* is accepted as a residual security risk.
Phase C is approved according to the
[consolidated procedure](../operations/deployment.md#one-time-enablement-phase-c-product-owner), with
these conditions:

- the protected environment exists before the workflow is merged into `main`;
- `PRODUCTION_DELIVERY` stays `frozen` until provisioning and configuration are complete;
- production authentication and user-data isolation are unchanged;
- no credential value reaches the agent, a log or the repository;
- exactly one read-only verification against 4.0.0, and no redeployment of 4.0.0.

**Approved adjustment (Product Owner, 2026-12-26):** the deploy token includes **Account Settings:
Read** from the start, as a least-privilege adjustment for Wrangler compatibility. The read-only
validation never uses the deploy token, so it could not show the need. All other permissions are
unchanged and restricted to the intended Cloudflare account. No further permission investigation at
this stage.

The Product Owner performs every step. The agent provided the instructions and records the results it
is given; it changed no GitHub or Cloudflare setting and dispatched no workflow.

Before the merge, the committed `scripts/delivery.zip` had to be removed. It is an unknown path, so the
merge run would have stopped (pre-write) instead of skipping.

| Step | State |
| --- | --- |
| 1. Environment `production` (branch `main`, no reviewer, no bypass), `PRODUCTION_DELIVERY` = `frozen` | Performed (reported by the PO) |
| 2. Merge into `main`; the *Production Delivery* run skips | Performed (reported by the PO) |
| 3. Cloudflare deploy token and read-only token | Performed (reported by the PO) |
| 4. Access service token and *Service Auth* policy | Performed; the Access application was saved only after the first verification (19.1) |
| 5. Environment secrets; `PRODUCTION_DELIVERY` = `open` | Performed; `PRODUCTION_DELIVERY` is `frozen` again since the failed verification |
| 6. Read-only `mode: verify` run against 4.0.0 | **Passed** on the third run (19.3), after the failed first (19.1) and second (19.2) runs and their corrections |

**Distinction:** *pipeline enabled* means steps 1–6 completed, with the verification passed. *First
automated production delivery* is TASK-080 / 4.1.0, and stays pending until it has been delivered and
recorded. The deploy token is first exercised by that delivery.

### 19.1 First verification and corrections (2026-12-27)

The first read-only `mode: verify` run against 4.0.0 failed. Nothing was deployed or published. The
Product Owner reset `PRODUCTION_DELIVERY` to `frozen`.

- **Preflight: passed**, including Cloudflare API authentication and both expected Worker versions.
- **Service-token checks: denied.** The *Service Auth* policy had been attached, but the Access
  application had not been saved. The Product Owner saved it. No code change, new credential or
  further Access investigation was needed.
- **Private-endpoint checks: failed against the configured state.** Cloudflare confirms that storage
  `workers.dev` and both preview URLs are disabled. The expected answer is HTTP 404 with Cloudflare
  error 1042. The response bodies were not captured. The check had only accepted the plain-text form,
  `error code: 1042`. *Correction:* `isCloudflare1042` (`scripts/delivery/smoke.mjs`) requires HTTP
  404 and a 1042 marker. The marker may be plain text, or Cloudflare's HTML error page
  (`class="cf-error-code"` … `1042`). The check only inspects the body and never rewrites it. A bare
  404 is still a failure, because the storage Worker's own handler answers 404 with an empty body. A
  non-404 response with the marker also fails. The detail now reports only the status, media type and
  verdict (for example `HTTP 404 (text/html), no Cloudflare 1042 marker`), so the next failure can be
  diagnosed without logging a body or hostname. The request budget is unchanged.
- **setup-node caching:** the logs showed `package-manager-cache: true`. setup-node v7.2.0 enables
  this by default when `package.json` declares npm as the package manager. *Correction:* all three
  delivery jobs set `package-manager-cache: false`, so no job restores or saves a dependency cache.
  This matters most in the credentialed `deliver` job.
- **Regression coverage:**
  - `smoke.spec.ts` accepts both 1042 forms. It rejects an empty 404, an unrelated 404 body, `10420`,
    the marker with 200 and with 403, and checks the sanitized detail.
  - `workflow.spec.ts` requires `package-manager-cache: false` in every job's setup-node step, and
    no `cache:` input.
  - Both assertions were checked against a temporary revert of their correction, and both failed.
- **Local checks:** `npx vitest run scripts/` passed (9 files, 157 tests). `npm run lint` passed.
  `npm run check` reported 0 errors and 0 warnings. CI on the pull request is pending.

`PRODUCTION_DELIVERY` stays `frozen` until the corrections are merged into `main`. Then the Product
Owner performs one consolidated read-only verification (step 6).

### 19.2 Second verification and corrections (2026-12-27)

The second read-only `mode: verify` ran on `main` commit `aaa4e73`. Nothing was deployed or
published, and `PRODUCTION_DELIVERY` is `frozen`.

- **Passed:**
  - the preflight, with both production Worker versions unchanged;
  - the unauthenticated document and API redirects to Access;
  - the authenticated document: exact version 4.0.0, title, `main`, `no-store`, committed CSP with
    matching script nonce, security headers;
  - the machine-identity rejection (application 401 `UNAUTHENTICATED`, API security headers).

  The Access correction from 19.1 is confirmed. No further authentication or credential change is
  needed.
- **Failed:** four mandatory smoke checks, from two issues.

**1. Private endpoints.** All three answered `HTTP 404 (text/html), no Cloudflare 1042 marker`. The
19.1 rule, which made the marker mandatory, is replaced, as the Product Owner directed: delivery no
longer depends on the wording of Cloudflare's error page.

- *Correction:* a private endpoint passes only with HTTP 404 **and** this run's preflight confirming
  that it is disabled.
- `privateEndpointsDisabled` (`preflight.mjs`) requires a passing preflight in which the live
  subdomain checks (`app-exposure`, `store-exposure`) and the committed configuration checks
  (`committed-app-config`, `committed-store-config`) all passed.
- The preflight step outputs `private_endpoints`, and the smoke step receives it as
  `PRIVATE_ENDPOINTS`.
- A 404 without the confirmation fails, because the storage Worker itself answers 404. Any other
  status fails.
- The 1042 marker (`hasCloudflare1042Marker`) is reported in the detail as a diagnostic only.
- The configuration preflight and its fail-closed behaviour are unchanged.

**2. Immutable asset discovery** (`no immutable asset referenced`).

- *Reproduction:* the application source, `package.json` and lockfile are unchanged since the 4.0.0
  commit `e1118602`. The current tree was built (`npm run build`) and its SSR document captured from
  the built Worker (`npm run preview`). The document references every hashed asset relatively, as
  `./_app/immutable/...`, in the `modulepreload` links and in the inline `import(...)` calls. The
  captured asset answers `public, immutable, max-age=31536000`.
- *Cause:* SvelteKit's default `paths.relative` emits these relative references. The discovery
  pattern accepted only root-relative `"/_app/immutable/..."` references. The earlier test fixture was
  hand-written with root-relative paths, so it did not reveal this.
- *Correction:* `immutableAssetPath` (`smoke.mjs`) accepts `./_app/immutable/` and `/_app/immutable/`
  references and resolves them against the document path `/`. It keeps only a same-origin path that
  is still under `/_app/immutable/` after resolution, so another host, a protocol-relative URL or a
  `..` escape (also percent-encoded) fails closed.
- The request still goes through the origin-checked credential path. The `Cache-Control` assertion is
  unchanged.
- There is no HTML parser, browser automation or new dependency.

**Evidence and regression coverage**

- The captured document is committed byte for byte as `scripts/delivery/fixtures/document-4.0.0.html`
  and excluded from Prettier. It contains no personal data; only its nonce and build timestamp vary
  between builds.
- `smoke.spec.ts`:
  - runs the whole suite against the real document (all mandatory checks pass, the asset
    `/_app/immutable/entry/start.BgeZFvxj.js` is requested on the application origin, eight
    requests);
  - checks discovery: relative and root-relative references are accepted; cross-origin,
    protocol-relative, `..` and `%2e%2e` references are rejected; with no asset the check fails
    without a request;
  - checks the private endpoints: 404 with confirmation passes; 404 without confirmation fails, even
    with the marker; 200, 302, 401, 403 and 500 fail with sanitized details;
  - checks the marker as a diagnostic.
- `preflight.spec.ts`: there is no confirmation for an exposed or unreadable subdomain, a frozen
  interlock or a missing committed check.
- `workflow.spec.ts`: the smoke step's `PRIVATE_ENDPOINTS` comes from this run's preflight step.
- Each new assertion was checked against a temporary revert of its correction, and each failed. With
  the old pattern, the real document reproduces `no immutable asset referenced`.
- The runbook's smoke-test table (`docs/operations/deployment.md`) is updated. The request budget is
  unchanged (eight, at most 12).
- **CodeQL compatibility:** all HTML handling is inspection only, with no replacement or filtering.
  The new fixtures are explicit or captured, never derived by rewriting HTML.
- **Local checks:** `npx vitest run scripts/` passed (9 files, 164 tests). `npm run lint` passed.
  `npm run check` reported 0 errors and 0 warnings. CI and CodeQL on the pull request are pending.

`PRODUCTION_DELIVERY` was kept `frozen` until these corrections had been merged into `main`.

### 19.3 Final verification and Phase C acceptance (2026-12-27)

The final read-only `mode: verify` run against production 4.0.0 succeeded, with every mandatory
preflight and smoke check passing, as reported by the Product Owner. Only the documented gaps are
unavailable: headroom, the authenticated data path and Research reachability. Nothing was deployed or
published. **The Product Owner accepted Phase C.** `PRODUCTION_DELIVERY` is `open`.

- **Pipeline enabled:** steps 1–6 are complete. From now on, a merge of a reviewed release PR into
  `main` authorizes the routine delivery of that commit.
- **First automated production deployment: pending.** It will be release 4.1.0 (TASK-080), and its
  evidence is recorded there when it happens (Phase D). Until then, the automated path has never
  written to production. The deploy token and the deployment and publish steps have run only against
  mocks. The delivery baseline is still the committed 4.0.0 record.
- **Unchanged limitations and accepted residual risks:**
  - the account-wide *Workers Scripts: Edit* scope (accepted 2026-12-26);
  - *Account Settings: Read* (approved adjustment);
  - `PRODUCTION_DELIVERY` is a job-start snapshot, not an atomic lock;
  - smoke coverage stops at document level: the authenticated data path and Research reachability are
    unavailable, so Research availability (TASK-073 requirement 8) stays a manual check after every
    delivery;
  - resource headroom is not measured;
  - no automatic rollback, backup or recovery.

## 20. First automated production delivery (Phase D)

Release 4.1.0 (TASK-080, PR #48) was the first real run of *Production Delivery*. As reported by the
Product Owner on 2026-12-28, it completed successfully after the merge into `main`, with no manual
intervention and no additional approval. The Product Owner then performed the manual Research check in
production: the new fields work, and existing review content was reorganized and saved. The agent did
not dispatch, observe or inspect the run, and inspected no Cloudflare resource.

This replaces the "pending" statement of §19.3: the deployment and publish steps have now run against
production once. Every limitation and accepted residual risk listed in §19.3 is unchanged, including
the manual Research availability check after every delivery (TASK-073 requirement 8).
