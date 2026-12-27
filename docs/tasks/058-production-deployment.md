# TASK-058 — Production Deployment and Release 4.0.0

## 1. Metadata

| Field | Value |
|---|---|
| Task | TASK-058 |
| Title | Production Deployment and Release 4.0.0 |
| Status | Done (accepted by the Product Owner, 2026-12-25) |
| Priority | Release |
| Target release | 4.0.0 |
| Branch | `release/4.0.0`, subject to repository conventions |
| Dependencies | TASK-056 Phase B0–B6, TASK-075, TASK-076, TASK-079 |
| Deployment model | Manual production deployment |
| Operating plan | Cloudflare Workers Free |
| Operating scope | Single productive user |
| Follow-up | TASK-056 Phase B7 — Candidate Cleanup |

## 2. Context

The Watchlist application has completed its planned development and operational verification for release 4.0.0.

The release introduces the Research workspace and its dedicated SQLite-backed Durable Object persistence, together with the security, data-integrity, operational and usability improvements implemented since the previous production release.

The existing production application currently provides Valuation functionality without Research.

The isolated Cloudflare candidate environment has successfully demonstrated:

- Cloudflare Access authentication and user isolation.
- Application and storage Worker deployment.
- Private Research storage exposure.
- EU Durable Object operation.
- Research persistence and generation-based concurrency protection.
- Time-based point-in-time recovery of a synthetic Research dataset.
- Rejection of stale edits, retries and history cursors after recovery.
- Byte-exact Valuation KV backup and restoration.
- Market-data batching and mixed-currency support.
- Successful composition of a 1,000-stock Watchlist.
- HTTP security headers and enforced CSP.
- Explicit HTML and API no-store cache policies.
- Immutable static asset caching.
- Application-owned destructive confirmation dialogs.
- Application version display.
- Preservation of both synthetic users' data after redeployment.

TASK-075, TASK-076 and TASK-079 are merged and have passed GitHub CI.

TASK-056 Phase B0–B6 is accepted, including its documented deviations and limitations.

The Product Owner has explicitly reduced the release scope to prioritize productive Research usage. Exhaustive capacity and scalability investigations are deferred until after release.

This task executes the production release. It does not reopen previously accepted technical investigations.

## 3. Objective

Release Watchlist 4.0.0 to the existing production hostname.

Preserve all existing production Valuation data and authentication boundaries.

Introduce the production Research storage Worker and enable the Research workspace.

Verify the deployed release through a concise authenticated smoke test.

Publish consistent Git and GitHub release metadata after successful production verification.

Retain the candidate environment until production is verified.

## 4. Authoritative documents

Use the existing repository documents as the source of truth:

- `CLAUDE.md`
- `ARCHITECTURE.md`
- `docs/ROADMAP.md`
- `docs/operations/deployment.md`
- `docs/operations/recovery.md`
- `docs/operations/diagnostics.md`
- TASK-056 Phase B operational verification record.
- TASK-073 Research Recovery Operations.
- TASK-075 Accessibility Semantics Remediation.
- TASK-076 Document Cache Policy.
- TASK-079 Application Version Display.
- Relevant architecture decision records and security audit findings.

The existing production deployment procedure in `docs/operations/deployment.md`, including gates G0–G4, remains authoritative for operational commands.

Do not create a competing deployment runbook.

If this task and the existing runbook differ, identify the discrepancy and resolve it before executing the affected operation.

## 5. Release decisions

The following decisions are already approved and must not be reopened without new evidence of an actual defect.

### 5.1 Operating model

- Cloudflare Workers Free remains the operating plan.
- Production deployment remains manual.
- Existing application capacity limits remain unchanged.
- Existing CI and security gates remain mandatory.
- The current release is intended for the existing single-user operating context.

### 5.2 Accepted residual risks

Preserve the documented temporary acceptance of:

- SDI-02 KV lost-update risk.
- Research recovery at maximum supported capacity not demonstrated.
- Stateless Worker CPU measurements above the documented Workers Free limit.
- Provider request amplification and consent-flow uncertainty.
- Sustained provider usage and maximum-size allocation not remotely verified.
- TASK-056 B2 verification deviations.
- Unverified recovery undo, rollback, Secret rollback and accidental plan removal.
- Known Safari compatibility limitations.

These risks are accepted for the current limited operating context only.

Do not describe them as technically resolved.

Reassess them before materially increasing data volumes or expanding the productive user base.

### 5.3 Logging and backups

- Retain the existing logging configuration.
- Keep tracing disabled.
- Preserve the documented provider crumb-logging limitation.
- Keep production backup files in protected local storage.
- Maximum backup retention: 30 days.
- Do not upload backups or operational credentials to Git, GitHub or synchronized storage.

### 5.4 Deferred work

The following items remain post-release work:

- TASK-057 — Architecture and Code Quality Review.
- TASK-065 — Continuous Deployment.
- TASK-077 — Research Recovery Capacity Verification.
- TASK-078 — Valuation CPU Profiling and Optimization.
- Further provider scalability experiments.
- Extended Safari compatibility investigation.
- Provider error-logging hardening.
- Deferred Access session-expiry verification.

No deferred item is an independent blocker for this release.

## 6. Release preparation — G0

### 6.1 Repository and CI verification

Confirm:

- TASK-075, TASK-076 and TASK-079 are merged.
- Their required GitHub CI checks passed.
- TASK-056 B5-4 and B6 acceptance is recorded.
- The intended release source contains the verified candidate implementation.
- No unexpected application changes have been introduced since candidate verification.
- The working tree is clean before release preparation.
- Existing branch protection remains enabled.

Record the exact release source commit.

If uncommitted documentation changes remain from TASK-056, complete their normal review and merge workflow before establishing the release source.

Do not bypass required CI checks.

### 6.2 SDI-11 fixture provenance

Resolve or explicitly disposition the remaining UUID-like test fixture finding.

Inspect only the relevant fixture, its purpose and available Git provenance.

Classify its origin as one of:

- Confirmed synthetic test value.
- Confirmed real Access identifier.
- Unknown.

If synthetic, record the evidence and close the finding.

If real or unknown, present the actual security implications and a proportionate handling recommendation.

Do not assume that a UUID is a credential.

Do not perform broad Git history rewriting, credential rotation or unrelated secret remediation without separate approval.

The Product Owner must explicitly accept the disposition before production deployment.

### 6.3 Version reconciliation

Set the release version to `4.0.0`.

Ensure consistency between:

- Root `package.json`.
- Root package metadata in `package-lock.json`.
- Application version display.
- Git release tag.
- GitHub release metadata.
- Release notes.

Use the existing package-management conventions.

Do not upgrade dependencies as part of the version bump.

Verify that the lockfile changes contain only the intended release-version metadata changes.

The application must display `v4.0.0` in the resulting build.

### 6.4 Release notes

Prepare concise release notes covering the actual changes since the previous production release.

Include:

- Introduction of the Research workspace.
- Research review persistence and history.
- Research recovery and generation-based protection.
- Relevant Valuation improvements.
- Market-data provider resilience.
- Security and data-integrity improvements.
- Accessibility and destructive confirmation improvements.
- Application version display.
- Relevant operational limitations.

Distinguish new functionality from internal technical improvements.

Do not claim:

- Maximum-capacity recovery verification.
- Guaranteed Workers Free CPU compliance.
- Complete Safari compatibility.
- Exhaustive provider scalability verification.
- Full WCAG compliance.

Use the actual repository history and task records when preparing the release notes.

### 6.5 Release integration

Follow the existing repository branch and pull-request conventions.

The intended release flow is:

1. Prepare and review the release-version changes.
2. Integrate the release preparation into `develop`.
3. Create the release pull request from `develop` to `main`.
4. Complete all required GitHub CI checks.
5. Obtain Product Owner approval.
6. Merge through the existing branch protection.
7. Identify the exact resulting release commit on `main`.

Do not bypass branch protection or directly push to protected branches.

If the repository's established workflow differs, preserve its existing conventions and document the chosen release path.

### 6.6 Release tag

Create the tag `4.0.0` on the exact verified release commit after successful CI and before production deployment.

Tag name decided by the Product Owner on 2026-12-24: `4.0.0`, following the existing tag convention
(`1.0.0` … `3.2.2`) and the deployment runbook, not `v4.0.0`. The application footer shows `v4.0.0`.

Confirm that:

- The tag does not already exist.
- The tag points to the intended release commit.
- The deployment checkout matches that commit.
- The working tree is clean.

Do not move, overwrite or recreate an existing release tag without explicit approval.

Publish the GitHub release only after successful production verification.

Tag creation and publication require Product Owner authorization.

## 7. Production preflight and backup — G1

### 7.1 Quiescence

Before reading or modifying production storage:

- Confirm that the Product Owner has stopped using the production application.
- Close other active production application tabs or devices.
- Avoid concurrent production mutations during backup and deployment.
- Confirm that no recovery operation is active.
- Confirm that no unrelated deployment is in progress.

Do not introduce a new maintenance-mode feature.

### 7.2 Production resource inventory

Perform the minimum read-only checks required by the existing deployment runbook.

Confirm:

- Correct Cloudflare account.
- Existing production application Worker.
- Existing production KV namespace.
- Expected production Access application and policy.
- Existing production deployment version.
- Intended production Research storage Worker name.
- Whether the production Research storage Worker already exists.
- Required production bindings.
- No candidate resource identifiers in production configuration.

The previous verification established that the production Research storage Worker did not yet exist.

Reconfirm this before first deployment.

Do not assume that a previously observed remote state is still current.

If an unexpected production Research storage Worker or Research dataset exists, stop before creating or modifying it.

### 7.3 Valuation backup

Create a production Valuation backup using the verified procedure in `docs/operations/recovery.md`.

Back up the existing production user's:

- Watchlists document.
- Target Price document, if present.

Requirements:

- Determine key existence using the documented inventory procedure.
- Record absent keys as absent.
- Do not treat Wrangler's "Value not found" output as stored data.
- Preserve exact document bytes.
- Record file size and SHA-256.
- Create a backup manifest.
- Preserve the original storage key mapping locally.
- Restrict access to the operations folder and backup files.
- Keep all backup data outside the repository.

Do not normalize, reserialize, truncate or otherwise modify backup contents.

Verify that the backup is complete before proceeding.

Do not execute a production restore as a test.

### 7.4 SDI-03 legacy-symbol inventory

Combine the approved read-only legacy-symbol inventory with the production backup.

Inspect the backed-up documents for:

- Non-canonical Watchlist symbols.
- Non-canonical Target Price keys.
- Leading or trailing whitespace.
- Case differences.
- Invalid symbol forms.
- Canonical identity collisions.
- Conflicting Target Price values associated with equivalent symbols.

Report aggregate counts only.

Do not include actual production symbols, prices, user identifiers or document contents in repository documentation.

Apply the previously approved decision:

| Finding | Required action |
|---|---|
| No non-canonical data | Continue without migration |
| Non-canonical data without collisions | Continue; document the residual compatibility risk |
| Canonical identity collisions | Stop for Product Owner decision |
| Unexpected malformed or unreadable documents | Stop for Product Owner decision |

Do not perform automatic data repair or migration.

Record the resulting SDI-03 disposition before deployment.

### 7.5 Production readiness gate

Before the first production deployment, confirm:

- Release commit and tag are correct.
- Required GitHub CI checks are green.
- Production backup is complete.
- SDI-03 disposition is recorded.
- SDI-11 disposition is accepted.
- Production configuration is correct.
- Required Secrets are available through the approved secure procedure.
- Candidate resources remain available.
- Product Owner has explicitly authorized production deployment.

Stop if any mandatory prerequisite is missing.

## 8. Production Research storage deployment — G2

### 8.1 Initial configuration

Deploy the production Research storage Worker using the existing documented configuration.

The storage Worker must:

- Use the intended production Worker name.
- Have the expected SQLite-backed Durable Object class and migration.
- Have no public HTTP route.
- Have no enabled workers.dev hostname.
- Have no enabled preview URLs.
- Have no custom domain.
- Have no Cron Trigger.
- Have no candidate storage binding.
- Preserve the approved Research storage architecture.

Do not add new infrastructure beyond the existing production design.

### 8.2 Required Secrets

Prepare the initial production storage Worker Secrets using a protected JSON Secrets file outside the repository.

Required values:

- `RESEARCH_STORE_RECOVERY_EPOCH`: a fresh, valid UTC timestamp epoch that has never been used for this production store.
- `RESEARCH_STORE_HOLD`: `off`.

The `RESEARCH_STORE_RECOVERY_PLAN` Secret must be absent.

Do not supply an empty recovery plan value.

Use the first-deployment procedure already documented in the runbook.

Do not print Secret values or commit the Secrets file.

Remove the temporary Secrets file after successful use, following the documented local handling procedure.

### 8.3 Storage Worker deployment

Execute the approved storage Worker deployment procedure from the exact release checkout.

Verify:

- Successful deployment.
- Expected Worker name.
- Expected Durable Object namespace and migration.
- Expected Secret names.
- No unexpected bindings.
- No public exposure.
- No Cron Trigger.

Do not proceed to the application deployment if storage deployment fails or the resulting configuration differs from the intended design.

### 8.4 EU jurisdiction

Confirm that the production application configuration uses the approved EU Research jurisdiction.

Distinguish:

- Configuration verification.
- Durable Object namespace creation.
- Actual EU object operation during the authenticated production Research smoke test.

Do not claim actual object placement solely from the presence of a configuration variable.

Use the available operational evidence without introducing a separate jurisdiction investigation.

## 9. Production application deployment — G3

Deploy the application Worker using the existing documented production deployment procedure.

Use `npm run deploy` where required by the authoritative runbook.

Before execution, confirm the exact commands and their effects, including whether the script redeploys the storage Worker.

Preserve:

- Existing production hostname.
- Existing production Access application.
- Existing Access audience and team-domain Secrets.
- Existing production KV namespace binding.
- Approved production Research storage binding.
- EU Research jurisdiction configuration.
- Existing security and logging configuration.
- Disabled tracing.
- Disabled preview URLs.

Do not recreate the production Access application.

Do not replace production KV storage.

Do not modify production Watchlists or Target Prices during deployment.

Do not deploy candidate configuration to production.

After deployment, verify:

- Intended application Worker version is live.
- Intended storage Worker version is live.
- Deployment traffic allocation is correct.
- Required Secret names remain present.
- No unexpected Cron Triggers exist.
- The production storage Worker remains private.

Record deployment timestamps and version identifiers according to existing documentation and privacy conventions.

## 10. Production verification — G4

Perform a concise production smoke test.

Do not repeat the extensive candidate verification suite.

### 10.1 Unauthenticated checks

Verify:

- Production application hostname is reachable through HTTPS.
- Unauthenticated application access is protected by Cloudflare Access.
- Unauthenticated API access does not expose user data.
- Production Research storage Worker is not publicly reachable.
- Production preview URLs are disabled.
- No unexpected public routes or custom domains exist.

Do not perform additional token-forgery experiments or signing-key rotation tests.

### 10.2 Authenticated application smoke test

The Product Owner signs in using the existing production Access identity.

Verify:

- Application loads successfully.
- Footer displays `v4.0.0`.
- Document title is `Watchlist`.
- Existing Watchlists are present.
- Existing active Watchlist is preserved.
- Existing stock membership is preserved.
- Existing Target Prices are preserved.
- Valuation workspace is available.
- Research workspace is available.
- Navigation between workspaces works.
- No unexpected hydration or browser errors occur.

Use the production user's normal supported browser.

The previously accepted Safari compatibility limitation remains documented.

Do not repeat a full browser compatibility matrix.

### 10.3 Valuation smoke test

Load an existing production Watchlist through the normal application UI.

Verify:

- Expected stock rows are present.
- Market data loads or fails through the documented controlled error path.
- Existing Target Prices remain associated with the expected symbols.
- No unexpected application or persistence errors occur.

Use only the ordinary provider requests required by the smoke test.

Do not create large synthetic Watchlists.

Do not perform repeated refreshes, allocation stress tests or additional provider experiments.

If Yahoo or Frankfurter is temporarily unavailable:

- Distinguish provider failure from application failure.
- Preserve the existing controlled error-handling behaviour.
- Do not automatically retry repeatedly.
- Obtain a Product Owner decision if successful Valuation verification remains incomplete.

### 10.4 Research smoke test

Verify that the new production Research workspace is functional.

At minimum:

1. Open Research for an existing production Watchlist stock.
2. Verify that its Research detail loads successfully.
3. Verify that an initially unassessed stock is represented correctly.
4. Open the Research review form.
5. Verify that the form is usable.
6. Verify that cancelling or keeping an unsaved draft behaves correctly.

A production Research write is optional and requires explicit Product Owner approval.

Prefer a genuine first Research review entered by the Product Owner rather than synthetic production test data.

If a review is saved:

- Verify that the operation succeeds.
- Reload the application.
- Verify that the review and history persist.
- Confirm that the stored review belongs to the intended stock.

Do not create synthetic production reviews solely to exercise recovery.

Do not perform production PITR, generation renewal, undo or rollback experiments.

If no review is saved, record that the production write path was not exercised during the smoke test. Candidate write-path verification remains the supporting evidence.

### 10.5 HTTP security and cache verification

Perform a minimal authenticated HTTP check.

Verify:

- HTML document: `Cache-Control: no-store`.
- Authenticated API response: `Cache-Control: no-store`.
- Existing enforced CSP.
- Existing security headers.
- One representative immutable JavaScript or CSS asset retains its existing long-lived cache policy.

Do not repeat all TASK-072 or TASK-076 security-header permutations.

### 10.6 Operational diagnostics

Perform one consolidated read-only inspection of the production Workers after the smoke test.

Verify, where available:

- Application and Research invocations succeed.
- No unexpected persistence or recovery errors.
- No unexpected generation renewal.
- No observed resource-limit violations.
- No Cron Triggers.
- Workers Logs remain enabled.
- Tracing remains disabled.

Use existing filtered logs, dashboard evidence or Cloudflare AI.

Do not request additional permissions solely to retrieve unavailable statistical detail.

Record unavailable information as unavailable, not zero.

Do not persist raw provider URLs, crumbs, cookies, user identifiers or authentication tokens in repository documentation.

## 11. Failure handling

Stop the deployment or verification sequence on any unexpected critical condition.

Critical conditions include:

- Missing or invalid production backup.
- Unresolved production symbol collision.
- Incorrect production resource binding.
- Unexpected production storage namespace.
- Public exposure of the Research storage Worker.
- Authentication bypass or cross-user data exposure.
- Missing or altered production Watchlist data.
- Missing or altered Target Price data.
- Research persistence failure.
- Unexpected recovery operation or generation change.
- Incorrect deployed application version.
- Failed deployment or required CI gate.
- Unexpected destructive action.

Do not automatically retry failed deployments.

Do not automatically restore production data.

Do not automatically roll back either Worker.

Follow the documented partial-deployment and rollback limitations.

If the storage Worker deployment succeeds but the application deployment fails, preserve the resulting state and report the exact failure.

A production rollback, data restore or configuration repair requires a separate Product Owner decision based on the actual failure.

Do not revert or reuse a recovery epoch.

## 12. Release publication

After successful production verification and Product Owner acceptance:

1. Confirm that production runs the intended release commit.
2. Confirm that the application displays `v4.0.0`.
3. Confirm that the `4.0.0` tag identifies the correct commit.
4. Publish the GitHub release using the approved release notes.
5. Record the production deployment outcome.
6. Update the architecture documentation to reflect the actual production state.
7. Update the ROADMAP.
8. Mark TASK-058 complete.

The GitHub release must not be published as a successful production release before production verification is accepted.

If production verification fails after the tag is created, preserve the tag and report the release state. Do not silently retag a different commit.

## 13. Candidate cleanup — follow-up

TASK-056 Phase B7 remains a separate operational cleanup step.

Do not remove the candidate environment during TASK-058.

After successful production verification and separate cleanup approval, execute the existing B7 procedure.

Cleanup includes, as applicable:

- Candidate application Worker.
- Candidate Research storage Worker.
- Candidate KV namespace.
- Candidate Access application.
- Candidate-only Access policy.
- Synthetic Access users or seats.
- Candidate operational files and temporary test data.

Verify that production resources and production Access policies remain unchanged.

Production backups are not candidate cleanup artifacts. Preserve them according to the approved retention policy.

B7 does not block productive Research usage once TASK-058 has been accepted.

## 14. Approval and execution model

Use consolidated approval gates rather than requesting approval for every individual read-only check.

### Approval A — Release preparation

Covers:

- Repository and CI inspection.
- SDI-11 fixture assessment.
- Version reconciliation.
- Release notes preparation.
- Release documentation updates.
- Preparation of the release pull request.

Git commits, pushes, merges and tagging remain subject to the repository's existing authorization rules.

### Approval B — Production deployment

Granted after the release commit is established and required CI is green.

Covers:

- Production quiescence confirmation.
- Production resource preflight.
- Production backup.
- Read-only SDI-03 inventory.
- Initial production storage Worker deployment.
- Production application deployment.
- Read-only exposure and configuration checks.

Proceed sequentially under the existing G1–G3 stop conditions.

Do not request redundant approval between already authorized steps when all preceding checks pass.

Any unexpected critical finding stops the authorized sequence.

### Approval C — Production acceptance and publication

Covers:

- Product Owner authenticated smoke test.
- Optional genuine Research review, if explicitly approved.
- Final operational diagnostics.
- Production acceptance.
- GitHub release publication.
- Final documentation updates.

### Approval D — Candidate cleanup

Separate authorization under TASK-056 Phase B7.

Not included in TASK-058 deployment approval.

## 15. Test and verification requirements

### 15.1 Release preparation

Run the applicable repository checks:

- `npm run check`
- `npm run lint`
- `npm run build`
- `npm audit --audit-level=high`
- Relevant version-display verification.
- Documentation formatting and link checks.
- Git diff checks.
- Identifier and Secret leakage checks.

Verify that the production build displays `v4.0.0`.

The complete GitHub CI suite, Dependency Review, CodeQL and CI Gate remain mandatory.

Do not rerun every previously completed local investigation merely because the release version changed.

### 15.2 Deployment preparation

Run the existing documented deployment dry runs.

Confirm:

- Correct production configuration.
- Correct Worker names.
- Correct binding targets.
- Expected migration behaviour.
- Expected deployment order.
- No candidate resource references.

### 15.3 Production verification

Complete the scoped smoke tests in section 10.

No additional load testing, recovery experiments or provider investigations are required.

## 16. Acceptance criteria

### Release preparation

- [x] TASK-056 B0–B6 acceptance recorded.
- [x] TASK-075, TASK-076 and TASK-079 merged and accepted.
- [x] SDI-11 disposition accepted.
- [x] Release version is 4.0.0.
- [x] Package and lockfile version metadata are consistent.
- [x] Release notes prepared.
- [x] Release pull request merged through existing branch protection.
- [x] Required GitHub CI checks passed.
- [x] Release commit identified.
- [x] `4.0.0` tag points to the correct commit.

### Production readiness

- [x] Production resources verified.
- [x] Production backup complete and byte-preserving.
- [x] Backup manifest and SHA-256 recorded locally.
- [x] SDI-03 inventory completed and disposition recorded.
- [x] Production deployment explicitly authorized.

### Deployment

- [x] Production Research storage Worker successfully deployed.
- [x] Expected SQLite Durable Object migration confirmed.
- [x] Required recovery Secrets configured.
- [x] Recovery plan absent.
- [x] Global hold off.
- [x] No Cron Trigger.
- [x] Storage Worker remains private.
- [x] Production application Worker successfully deployed.
- [x] Correct production bindings and Access configuration preserved.
- [x] EU Research jurisdiction configured and operational evidence recorded.

### Production smoke test

- [x] Existing production authentication works.
- [x] Application displays `v4.0.0`.
- [x] Existing Watchlists and active selection preserved.
- [x] Existing stock membership preserved.
- [x] Existing Target Prices preserved.
- [x] Valuation workspace available.
- [x] Research workspace available.
- [x] Research detail and review form functional.
- [x] Optional production Research write result or omission recorded.
- [x] HTML and API cache policies correct.
- [x] Existing CSP and security headers preserved.
- [x] Immutable asset caching preserved.
- [x] No unexpected critical application or persistence errors.
- [x] Product Owner accepts the deployed release.

### Release completion

- [x] GitHub release published.
- [x] Production deployment record completed.
- [x] ARCHITECTURE.md reflects actual production state.
- [x] ROADMAP updated.
- [x] Accepted residual risks preserved.
- [x] Deferred tasks remain scheduled after release.
- [x] Candidate environment retained for separately approved B7 cleanup.
- [x] Production backup retention deadline recorded.

All criteria are met; evidence in §22 and §23. Qualifications: the GitHub release was published
before verification and its text differs from the repository release notes (§23.2); EU physical
placement and billing remain unverified (§23.1).

## 17. Out of scope

The following are explicitly excluded:

- New product functionality.
- Architecture redesign.
- Additional Accessibility remediation.
- Safari compatibility investigation.
- Maximum-capacity Research recovery experiments.
- Valuation CPU profiling.
- Provider scalability experiments.
- Production PITR experiments.
- Production restore experiments.
- Automated rollback testing.
- Secret rollback experiments.
- Continuous deployment implementation.
- Dependency upgrades unrelated to the release version.
- Changes to application capacity limits.
- Changes to the Cloudflare operating plan.
- Additional logging infrastructure.
- Tracing activation.
- Automatic legacy-data repair.
- Candidate cleanup before production acceptance.

Do not introduce new release blockers based solely on previously accepted theoretical risks.

## 18. Documentation

Update existing authoritative documents in place.

At minimum:

- TASK-058 task record.
- `docs/ROADMAP.md`.
- `ARCHITECTURE.md`.
- `docs/operations/deployment.md`, where actual execution reveals necessary corrections.
- Relevant decision register entries.
- Relevant security audit remediation or acceptance notes.
- Release notes.

Record:

- Release commit and tag.
- CI evidence.
- Production deployment timestamps.
- Deployed application and storage Worker versions.
- Backup completion and retention deadline.
- SDI-03 and SDI-11 dispositions.
- Smoke-test results.
- Product Owner acceptance.
- Remaining limitations.
- Candidate cleanup status.

Do not include production document contents, stock holdings, Target Prices, user identifiers, credentials, audience tags, recovery bookmarks or Secret values.

No new ADR is expected unless an actual architectural decision is required.

## 19. Completion report

Provide a concise final report containing:

1. Release version, commit and tag.
2. GitHub CI results.
3. Production backup verification.
4. SDI-03 and SDI-11 dispositions.
5. Production storage Worker deployment result.
6. Production application deployment result.
7. Authentication and private-exposure verification.
8. Valuation and Research smoke-test results.
9. Production version display.
10. Operational diagnostics.
11. GitHub release publication status.
12. Accepted residual risks and remaining limitations.
13. Candidate cleanup status.
14. Any deviations from this specification.

Distinguish:

- Release preparation complete.
- Production deployment complete.
- Production verification complete.
- Product Owner acceptance.
- GitHub release published.
- Candidate cleanup pending.

Mark TASK-058 Done only after successful production verification, Product Owner acceptance and completion of the release record.

Do not mark TASK-056 Phase B fully complete until B7 has been executed and accepted.

## 20. Execution instructions

Begin with section 6, Release Preparation.

Review the actual repository state and existing deployment runbook.

Keep the release preparation narrowly scoped.

Prepare the version reconciliation, release notes and release pull-request procedure.

Identify any remaining mandatory decision, particularly SDI-11.

Do not execute production deployment, create production resources, modify production storage, create the release tag or publish the GitHub release without the corresponding authorization.

Stop at the production deployment approval gate with a concise, executable release procedure.

The priority is successful production release 4.0.0 and productive Research usage, not additional technical investigation.

## 21. Release preparation record (2026-12-24)

Covers sections 6.1–6.5 under Approval A. Nothing has been committed, pushed, tagged or deployed; no
production or remote resource was read or changed. The Product Owner commits the changes listed in
§21.5.

### 21.1 Repository and CI state (6.1)

| Check | Result | Evidence |
| --- | --- | --- |
| TASK-075, TASK-076, TASK-079 merged | Yes: PR #33 (`11ec1e1`), #34 (`d7ae1eb`), #35 (`1d76f62`) on `develop` | `git log --first-parent` |
| Their GitHub CI passed | Recorded as passed (PR and post-merge `develop`) | ROADMAP rows 15c–15e (Product Owner evidence; the agent did not observe the runs) |
| TASK-056 B5-4 and B6 accepted | Recorded 2026-12-24 | TASK-056 Phase B record §22.9, merged with PR #36 (`e1f7f85`) |
| Release source contains the verified candidate code | Yes. `git diff --stat 1d76f62 HEAD -- src scripts static wrangler.jsonc vite.config.ts svelte.config.js tsconfig.json package.json package-lock.json` is empty before the version change; only documentation changed after `1d76f62` | Local Git |
| `main` and `develop` | `main` = `39abe40` (tag `3.2.2`) is an ancestor of `develop`; `main` has no commit that `develop` lacks | `git log origin/develop..origin/main` is empty |
| Working tree before preparation | Clean, on `release/4.0.0` (`e193917`, which adds this specification on top of `develop` `e1f7f85`) | `git status` |
| Branch protection | Recorded as active (TASK-064). Not re-checked: no GitHub CLI or API access from the workstation. The `main` CI triggers and a merge into `main` under the ruleset have **never run**; the release PR is the first | Development guide, *Branch protection* |
| Release source commit | **Not yet established.** It is the `main` commit produced by the release PR (§21.6) | — |

### 21.2 SDI-11 fixture provenance (6.2)

**Inspected.** One UUID-shaped value (shown here only by its first 8 characters, `ce40d564…`) appears
in three places:

- as the Access `sub` of a correctly signed synthetic token in
  `src/lib/server/auth/CloudflareAccessJwtAuthenticationContext.spec.ts`;
- as the *Access UUID* example of an accepted identity in `src/lib/server/persistence/UserId.spec.ts`;
- as a KV key example (`user:<value>:watchlists`) in §1 of the TASK-007 specification.

No other file in the repository, and no other local project, contains it. The other UUID-shaped
values in the repository (`123e4567…` and the Research design examples) are recognisable
placeholders and are not part of SDI-11.

**Provenance.** It was first committed on 2026-09-03 in `63ccd0e` ("Task 007 done by Claude Code"),
inside the TASK-007 specification text. That task explicitly excluded Cloudflare Access. It was then
copied into unit tests by TASK-008 (`423507b`, same day), TASK-026 (`b70e762`) and TASK-054
(`d60791b`). It is a well-formed RFC 4122 version-4 (random) UUID, so it was generated by a tool and
not typed by hand. That fits a UUID generator just as well as a real Access identity, so Git cannot
decide the question.

**Classification: Unknown.**

**Security implications.** If it were a real Access `sub`, it would be a pseudonymous user identifier
and the KV key prefix of that user. It is not a credential: authentication requires a JWT signed by
Cloudflare Access for the configured audience, and KV is reachable only with Cloudflare account
credentials. Knowing the identifier grants no access. Because the value has been in the (public)
history since September, removing it from current files would not remove it from history. A history
rewrite would be disproportionate.

**Disposition (accepted by the Product Owner, 2026-12-24):**

1. A local, non-disclosing check during the production backup (runbook step 8) compares the value
   with the backup's `user-id` file and records only *match* or *no match*.
2. Whatever the result, the value is accepted for the release as a documented non-credential
   residual. No history rewrite and no credential rotation are needed.
3. After the release, a small follow-up replaces the value in the two unit tests and the TASK-007
   example with an obviously synthetic UUID. This is deferred on purpose: changing files under `src`
   before the release would break runbook step 1 ("only the version lines differ from the verified
   candidate").

Result of the step-8 check (2026-12-24, §22.4): **does not match** the production user identity.

### 21.3 Version reconciliation (6.3)

`npm version 4.0.0 --no-git-tag-version --ignore-scripts` changed exactly three lines: `package.json`
`version`, and the two root `version` fields of `package-lock.json`. No dependency entry changed, and
nothing was installed or upgraded.

| Item | Value | State |
| --- | --- | --- |
| `package.json` | `4.0.0` | Working tree |
| `package-lock.json` (root and `packages[""]`) | `4.0.0` | Working tree |
| Application footer | `v4.0.0` | The local build contains the string `4.0.0` once and `3.2.1` nowhere; `appVersion.spec.ts` passes (3 tests) |
| Git tag | `4.0.0` (Product Owner, 2026-12-24: existing convention, no `v` prefix) | Created after the release PR's CI (runbook step 1) |
| GitHub release | Title `Watchlist 4.0.0`, tag `4.0.0`, text from [`docs/releases/4.0.0.md`](../releases/4.0.0.md) | Published after production acceptance |
| Release notes | [`docs/releases/4.0.0.md`](../releases/4.0.0.md) | Draft |

The historical tags stay as they are. Tag `3.2.2` continues to point to a commit whose package metadata
says `3.2.1`.

### 21.4 Release notes (6.4)

Prepared in [`docs/releases/4.0.0.md`](../releases/4.0.0.md) from the task records and the
first-parent history `3.2.2..HEAD`. The notes separate new functionality, improvements, internal and
operational changes, and known limitations. They make none of the claims excluded by §6.4.

### 21.5 Changed files

- `package.json`, `package-lock.json`: version `4.0.0`.
- `docs/releases/4.0.0.md`: new; the release notes.
- `docs/README.md`: one row for the release notes.
- `docs/operations/deployment.md`: the corrections in §21.7.
- `docs/ROADMAP.md`: version evidence, TASK-058 state, SDI-11 decision.
- This specification: the tag name (§6.6, §12, §16) and this record.

### 21.6 Release integration procedure (6.5, Product Owner)

1. Review the working tree on `release/4.0.0`, then commit and push it.
2. Open a PR from `release/4.0.0` into `develop`. Wait for full CI (CI Gate, CodeQL), then merge.
   Post-merge CI on `develop` must pass.
3. Open the release PR from `develop` into `main`. This is the first run of the `main` triggers and
   the first merge into `main` under the ruleset. Wait for CI Gate, Dependency Review and CodeQL to
   pass, then merge through the ruleset. Post-merge CI on `main` must pass.
4. Identify the release commit: `git fetch && git rev-parse origin/main`. `git diff origin/develop
   origin/main` must be empty, even if the merge method created a merge commit, and runbook step 1
   must show only the version lines against `1d76f62`.
5. Record the commit and the CI run IDs in this record, then grant Approval B.
6. Tag `4.0.0` on that commit (runbook step 1), then continue with runbook steps 2–12.

### 21.7 Discrepancies between this specification and the runbook (resolved)

| # | Discrepancy | Resolution |
| --- | --- | --- |
| 1 | Tag `v4.0.0` (spec) versus `4.0.0` (runbook, existing tags) | Product Owner: `4.0.0`; spec corrected |
| 2 | Tag timing: after verification (runbook step 13) versus before deployment (spec §6.6) | Runbook step 1 now creates the tag before any deployment; step 13 only confirms it and publishes the GitHub release after acceptance |
| 3 | Non-canonical SDI-03 data without a collision: "report for decision" (runbook) versus "continue, record the residual risk" (spec §7.4, approved) | Runbook step 8 follows the spec; it also stops on malformed or unreadable documents |
| 4 | Runbook gates G0–G4 as separate decisions versus consolidated Approvals A–D (spec §14) | Runbook notes the mapping (Approval B = G1–G3, every Stop kept) |
| 5 | SDI-11 has no step in the runbook | Runbook step 8 has the local comparison |
| 6 | ROADMAP row 058 also lists README screenshots, a visual review of every Mermaid diagram and a full regression. The spec does not include them | **Open, not blocking deployment.** The full regression is the CI of the release PRs. Recommendation: defer the screenshots and the Mermaid review until after the release; they change no deployed code |

The command and procedure details of steps 2–12 were checked against the spec and need no change.
`npm run deploy` redeploys the storage Worker (keeping its Secrets) before the application; this is
documented in step 10. Local tools match the candidate: Node.js 26.8.1 and Wrangler 4.172.1.

### 21.8 Local verification

| Check | Result |
| --- | --- |
| `npm run check` | Pass (0 errors, 0 warnings) |
| `npm run lint` (Prettier and ESLint; `docs/` is excluded from Prettier by `.prettierignore`) | Pass |
| Relative links and anchors in the changed documents (local script, not kept) | Pass, 0 broken |
| `npm run build` | Pass; the bundle contains `4.0.0` |
| `npm audit --audit-level=high` | Pass, 0 vulnerabilities |
| `npx vitest run src/lib/client/appVersion.spec.ts` | Pass, 3 tests |
| `git diff` of the lockfile | Only the two root version lines |
| Identifier and Secret leak check of the diff | No UUID, Access value, account or namespace ID, epoch or user data added |

Pending in GitHub CI: the complete suite (Static Analysis, Unit Tests, Storage Integration, Browser
Tests, Build Verification, Dependency Audit, Dependency Review, CI Gate) and CodeQL, for both release
PRs.

### 21.9 State at the Approval B gate

- Release preparation: **complete locally**. It is not integrated: the commit, the two PRs, CI and
  the release commit are pending (§21.6).
- Approval B prerequisites still open: the release commit and green CI on `main`; the tag `4.0.0`; the
  Product Owner's explicit authorization of the production deployment.
- Decided: tag name, SDI-11 disposition.
- Open, not blocking: discrepancy 6.
- Production deployment: not started. Status stays `Ready`.

## 22. Approval B execution record (2026-12-24)

Approval B was granted by the Product Owner on 2026-12-24 after the release PRs were merged, the tag
`4.0.0` was created and the GitHub release was published. Runbook steps 1–11 were executed up to the
unauthenticated checks. The sequence stops at the authenticated smoke-test gate (Approval C). Times
are UTC. No user identifier, epoch value, document content, symbol or price is recorded here; the
local case record `case-058-20261224` (operations folder, mode 700, outside the repository and synced
folders) holds them.

**Executor.** Both runbooks say that agents never run production reads, backups or deployments. For
this task the Product Owner explicitly decided that the agent runs runbook steps 1–11 (decision of
2026-12-24, after the agent identified the discrepancy). Every command was non-disclosing: backup
bytes went straight to files, and only sizes, hashes and aggregate counts were displayed. The Product
Owner wrote the `user-id` file and confirmed quiescence and the dashboard checks.

### 22.1 Release commit, tag and CI (step 1)

| Item | Result |
| --- | --- |
| Release commit | `e111860` (`origin/main`, merge of PR #38 from `develop`); tree identical to `develop` `5c27c88` |
| Tag `4.0.0` | Lightweight tag on `e111860` |
| Code compared with the candidate `1d76f62` | Only the three version lines in `package.json` and `package-lock.json` |
| Post-merge CI on `main` (`e111860`) | Static Analysis, Unit Tests, Storage Integration, Browser Tests, Build Verification, Dependency Audit, CI Gate and CodeQL (actions, javascript-typescript) successful; Dependency Review skipped (push event, as designed). CI Gate completed 22:13:35 |
| Release PR #38 (head `5c27c88`) | All jobs successful, including Dependency Review and CodeQL |
| Evidence | Public GitHub check-run metadata, read by the agent through the GitHub REST API (no GitHub CLI on the workstation) |

**Actual release sequence (deviation from §6.6 and §12).** The GitHub release *Watchlist 4.0.0 —
Research Workspace* (tag `4.0.0`, not a draft, not a prerelease) was published at 22:12:21. That was
**before** the post-merge `main` CI had finished and before the production deployment and its
verification. The specification requires publication only after production acceptance. The release
is therefore public ahead of verification. If production verification fails, see §22.8.

### 22.2 Workstation and production preflight (steps 2–6)

- **Checkout.** The repository checkout under `~/Documents` was not clean: 211 untracked files named
  `* 2.*` appeared during the session (sync-conflict copies; at least one is an older version of a
  document). The Product Owner chose a fresh clone of tag `4.0.0` outside synced folders. HEAD was
  `e111860`, `git status` was empty, `npm ci` ran, and the duplicates in the original checkout are
  untouched.
- **Runbook gap.** On a clean clone, `npm run build` fails at `wrangler types --check` because
  `worker-configuration.d.ts` is git-ignored. `npm run gen` (as in CI) fixed it. Step 2 of the
  runbook now says so. The failed build had no remote effect.
- Node.js 26.8.1 and Wrangler 4.172.1 (same as the candidate). No `RESEARCH_STORE_`, `ACCESS_`,
  `CLOUDFLARE_` or `CF_` environment variable was set.
- `wrangler whoami`: the single account that also holds the candidate.
- Production `watchlist`: active version `fc086830` (2026-11-26), the rollback target. Secrets:
  exactly `ACCESS_AUD` and `ACCESS_TEAM_DOMAIN`.
- `watchlist-research-store`: **did not exist** (API code 10007).
- Committed configuration: `WATCHLIST_KV` is the namespace `watchlist-production`, with no candidate
  identifier. Jurisdiction `"eu"`. Storage Worker: `workers_dev: false`, `preview_urls: false`,
  `triggers.crons: []`, migration `v1`.
- Dashboard (Product Owner, 2026-12-24): 0 Cron Triggers on `watchlist`, the production Access
  application and policy unchanged, enough KV and Durable Object headroom.
- Rehearsal: `npm run deploy -- --dry-run` printed build, research-store, app. Both `wrangler deploy
  --dry-run` runs showed the expected bindings (`RESEARCH_STORE` defined in
  `watchlist-research-store`, `WATCHLIST_KV` on the production namespace, `ASSETS`,
  `RESEARCH_STORE_JURISDICTION ("eu")`). The bundle contains `4.0.0` and no `3.2.1`.

### 22.3 Quiescence and Valuation backup (steps 7–8)

- Quiescence confirmed by the Product Owner at about 22:41, before any production storage read. No
  recovery operation and no other deployment were in progress. The backup started more than 60
  seconds later.
- Backup 22:46–22:47, single production user. `kv key list --prefix` listed exactly 2 keys (Watchlists
  and Target Prices). No key was absent and no other key existed under the prefix.
- **Command defect found.** The documented `kv key get "user:$USER_ID:watchlists"` addresses a
  different key in zsh (variable modifiers). Both first reads failed with `404` and wrote no data.
  They were repeated with `${USER_ID}` and succeeded. `recovery.md` now uses braces in every command,
  including the restore and delete commands, where the defect would have written to a wrong key.
- Result: Watchlists document 929 bytes, Target Prices document 4,434 bytes. Both were listed, both
  are valid JSON, neither is a `Value not found` text, and both have a SHA-256 manifest that was
  verified with `shasum -c`. The manifest file (case label, times, key mapping, sizes, absent keys:
  none) is in the case record. No production restore was performed.
- **Retention:** delete the backup by **2027-01-23** at the latest (30 days; [retention](../operations/recovery.md#retention-and-deletion-of-backup-copies)).

### 22.4 SDI-03 and SDI-11 (step 8)

**SDI-03 inventory** (local, from the backup files, aggregate counts only):

| Measure | Count |
| --- | --- |
| Users / Watchlists / symbols (largest list) | 1 / 3 / 88 (50) |
| Target Price keys | 388 |
| A — non-canonical membership symbols (whitespace, case, invalid form, repeats after uppercasing) | 0 |
| B — non-canonical price keys | 0 |
| C — collisions (price keys, members) | 0 |
| D — price keys without an exact member: canonical / non-canonical | 300 / 0 |
| Structural issues (document shape, active selection, price values) | 0 |

**Disposition:** no non-canonical data, so the release continues **without migration** (§7.4). The
300 canonical unmatched keys are retained prices, legitimate by design (TASK-071 §11.3). The residual
risk for other users does not apply in the single-user installation.

**SDI-11:** the fixture value **does not match** the production user identity (local comparison
showed only the count). The accepted disposition in §21.2 stands; the fixtures are replaced after the
release.

### 22.5 Storage Worker, first deployment (step 9)

- Secrets file: JSON, mode 600, in the case folder. It held a fresh epoch label (format checked, value
  only in the case record) and hold `off`, with no recovery plan key. It was deleted after use.
- `wrangler deploy -c src/research-store/wrangler.jsonc --secrets-file …` (22:48:46–22:48:56): exit 0,
  "No targets deployed", version `68d74b5d`. As on the candidate, Wrangler printed no migration line.
  The migration `v1` is inferred from the successful deployment of the class binding, and from the
  application binding to the class in step 10. **Dashboard confirmation of the `ResearchStore`
  namespace (SQLite) is pending** (smoke-test checklist).
- `secret list`: exactly `RESEARCH_STORE_HOLD` and `RESEARCH_STORE_RECOVERY_EPOCH`.
- Exposure before the application deployment: the Worker hostname, its version hostname and a
  nonexistent control name each returned `error code: 1042`.

### 22.6 Ordered deployment (step 10)

`npm run deploy` (22:49:55–22:50:27), exit 0:

1. Build passed.
2. Storage Worker redeploy: version `6e11c34d`, "No targets deployed", Secrets kept.
3. Application: version `fb57b7a1`, with the binding list of step 6 and the usual `workers.dev`
   hostname. 14 new assets were uploaded.

### 22.7 Unauthenticated verification (step 11, without the smoke test)

| Check | Result |
| --- | --- |
| Active versions | `watchlist` `fb57b7a1` (100 %); `watchlist-research-store` `6e11c34d` (100 %) |
| Secret names | Application: `ACCESS_AUD`, `ACCESS_TEAM_DOMAIN`. Storage: epoch and hold; no plan |
| Application bindings (version view) | `RESEARCH_STORE` (in `watchlist-research-store`), `WATCHLIST_KV` (production namespace), `ASSETS`, `RESEARCH_STORE_JURISDICTION "eu"` |
| `/`, `/api/watchlists`, `/api/research/overview` without a session | `302` to the Access team domain; never the application's `401`; no user data in the response |
| Application short version hostname | `1042` (preview URLs disabled) |
| Storage Worker hostname and both version hostnames | `1042`, identical to the nonexistent control |
| EU jurisdiction | Configuration verified (`"eu"` in the deployed version). Object operation is shown only by the authenticated Research smoke test; physical placement remains unverified |

### 22.8 Authenticated smoke test (§10.2–10.5, Product Owner, 2026-12-24/25)

Run by the Product Owner with the existing production Access identity and their normal browser
(Firefox). Results as reported by the Product Owner; the agent did not observe the session.

| Check | Result |
| --- | --- |
| Cloudflare Access authentication | Works with the existing production identity |
| Version and title | Footer `v4.0.0`; document title `Watchlist`; exactly 1 `main` landmark |
| Valuation data | Existing Watchlists, active selection, stock membership and Target Prices preserved |
| Workspaces | Valuation and Research functional; navigation between them works; confirmation dialogs work |
| Research write (§10.4) | A genuine review was created by the Product Owner and persisted, so the production write path **was exercised**. This is also the operational evidence that the `"eu"` jurisdiction binding works (physical placement remains unverified) |
| HTML document | `200`, `Cache-Control: no-store`, CSP with a nonce, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin` |
| Authenticated API | `200`, `Cache-Control: no-store` |
| Immutable asset | `200`, `public, immutable, max-age=31536000` |
| Console | One CSP warning in Firefox, traced by the Product Owner to the uBlock browser extension: not an application defect, and no CSP change is needed |

### 22.9 Operational diagnostics (§10.6, step 12)

Read-only, by the agent, 2026-12-25:

| Check | Result |
| --- | --- |
| Active versions | Still `watchlist` `fb57b7a1` and `watchlist-research-store` `6e11c34d`, each at 100 %: no deployment after step 10 |
| Workers Logs enabled | By configuration: `observability.enabled: true` in both deployed configurations |
| Tracing disabled | By configuration: no tracing setting in either configuration |
| Cron Triggers | By configuration: the storage Worker deploys `triggers.crons: []`; the application has no trigger configuration, and the Product Owner confirmed 0 before the deployment |
| Invocation outcomes, `research_store_failure`, `research_persistence_failure`, `generation_renewed`, Access configuration errors, resource-limit violations | **Unavailable to the agent.** Wrangler 4.172.1 offers only a live `tail` and no query of stored Workers Logs, and production was quiet afterwards. Not requested through extra permissions (§10.6). Dashboard confirmation pending |

**Dashboard and Cloudflare evidence (Product Owner, verification window 2026-12-24 22:49 to
2026-12-25 12:30 UTC):**

| Check | Result |
| --- | --- |
| Traffic | `watchlist` `fb57b7a1` and `watchlist-research-store` `6e11c34d`, each 100 % |
| Invocations | 68 application HTTP requests and 27 storage RPC invocations; every observed outcome successful |
| Errors | 0 recorded errors and 0 resource-limit violations |
| Research events | 0 `research_store_failure`, 0 `research_persistence_failure`, 0 `research_store_recovery`, 0 `generation_renewed` |
| Authentication | 0 Access configuration errors |
| Storage Worker | `workers.dev` and preview URLs disabled; no public routes or custom domains; no Cron Triggers |
| Storage Worker Secrets | Recovery epoch and hold present; recovery plan absent |
| Durable Objects | The SQLite-backed `ResearchStore` namespace exists, which confirms migration `v1` (§22.5) |
| Observability | Workers Logs and invocation logging enabled, sampling 100 %, tracing disabled; Free-plan observability status normal |
| Cron Triggers, account-wide | 0 of 5 |
| Operational observations | Two market-data warnings: provider-side observations through the controlled market-data path, not application errors |
| Billing and invoices | **Unavailable.** Zero charges were not independently verified |

`generation_renewed` stayed at 0: the first object was created under the current epoch, so no renewal
was needed. The runbook expected at most one such event.

### 22.10 State at acceptance

- Release preparation: complete. Production deployment: **complete**. Production verification:
  **complete** (§22.7–22.9). Product Owner acceptance: **granted 2026-12-25** (§23).
- GitHub release: published on 2026-12-24 at 22:12:21 UTC, **before** the verification (§22.1). Its
  text differs from the repository release notes (§23.2).
- No rollback, restore or retry was performed.
- The candidate environment is retained until B7 (Approval D).

## 23. Product Owner acceptance and release completion (Approval C, 2026-12-25)

### 23.1 Acceptance

The Product Owner accepted Watchlist 4.0.0 in production on 2026-12-25, on the basis of the
authenticated smoke test, the persistence of a genuine Research review, the HTTP security and cache
checks, and the final Cloudflare diagnostics (§22.8, §22.9).

Still unverified, and not claimed:

- The physical EU placement of the Research objects (only the configuration and successful operation
  through the `"eu"` binding are shown).
- Billing: zero charges were not independently verified.
- Every residual risk of §5.2: accepted temporarily for the single-user context and not resolved.

### 23.2 GitHub release check (§12)

| Item | Result (public GitHub data, read 2026-12-25) |
| --- | --- |
| Tag | `4.0.0` → `e111860`, the deployed release commit (§22.1); not moved |
| Release | *Watchlist 4.0.0 — Research Workspace*, tag `4.0.0`, target `main`, not a draft, not a pre-release, no assets, published 2026-12-24 22:12:21 UTC |
| Production runs the release commit | Yes. Both Workers were deployed from a clean checkout of `e111860` (§22.5, §22.6); the footer shows `v4.0.0` (§22.8) |
| Release text compared with [`docs/releases/4.0.0.md`](../releases/4.0.0.md) | **Different.** The published body is a separately written, more promotional text in HTML. It is not the repository release notes |

**Discrepancy and assessment.** The published text was checked against the claims that §6.4 excludes.
It makes none of them:

- It lists maximum-capacity recovery, the Free-plan CPU limit, Safari, sustained provider usage and KV
  concurrency as known limitations.
- It claims the 1,000-stock composition and the recovery demonstration only for the candidate
  environment.
- Its Lighthouse table (100/100/100/91) is the B5-4 candidate result, not a WCAG claim.

The repository notes stay the detailed authoritative record; the GitHub text is the published
summary. The agent did not change the GitHub release (no GitHub access, and publishing is a Product
Owner action).

**Recommendation (Product Owner decision, not blocking):** keep the published text, or replace its
body with the repository notes for consistency. The tag stays as it is in either case.

### 23.3 Records

- Backup `case-058-20261224`: kept until **2027-01-23** at the latest, then deleted by destroying the
  protected storage, with the deletion recorded in the case record.
- Updated: `ARCHITECTURE.md` (production state), [`ROADMAP.md`](../ROADMAP.md), the decision register,
  the Research target design, `README.md`, the [deployment](../operations/deployment.md) and
  [recovery](../operations/recovery.md) runbooks, and the release notes header.
- Deferred work unchanged (§5.4): TASK-057, TASK-065, TASK-077, TASK-078, provider scalability,
  Safari, provider error-logging hardening, Access session expiry. Follow-ups from this task:
  - replace the SDI-11 fixture value (§21.2);
  - the post-release repository cleanup (the iCloud duplicates in the original checkout, §22.2), after
    B7 and with separate approval.
- Open from §21.7, discrepancy 6: README screenshots and the Mermaid review are still not done and
  remain post-release work.
- **Follow-up done:** the TASK-056 Phase B7 candidate cleanup was executed on 2026-12-25 under
  Approval D ([Phase B record
  §23.5](056-phase-b-remote-operational-verification.md#235-b7-execution-record-approval-d-2026-12-25)).
  The candidate environment no longer exists, and production is unchanged.
