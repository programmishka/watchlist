# TASK-064 – Automated Quality and Security Gates (Revised)

**Status:** Ready  
**Supersedes:** Original TASK-064 implementation specification  
**Prerequisites:** TASK-063 operational; TASK-062 HMR fix retained.

## 1. Objective

Extend the existing GitHub CI with minimal, maintainable quality and security checks. Prefer native GitHub capabilities, declarative configuration and standard tools. A developer must be able to understand the complete CI workflow without following custom infrastructure scripts.

The Product Owner intends to reset the previous uncommitted TASK-064 implementation before starting this task. Verify the starting tree and report unexpected changes; do not reset, clean, stash or overwrite unrelated work yourself. Preserve the accepted TASK-063/062 baseline. Do not assume previous TASK-064 files exist.

## 2. Scope and prior evidence

The repository is public, uses `develop` and `main`, and has one human contributor. The Product Owner reports enabling the native security settings discussed previously. CodeQL Default Setup remains unverified because its configuration dialog unexpectedly redirects to a runner-information page.

Prior investigation reported 27 distinct high/critical dependency advisories (2 critical, 25 high), two generic-api-key history findings, and unit coverage of 69.79% statements, 71.51% branches, 72.12% functions and 71.19% lines. These are historical observations, not current measurements. Recheck where relevant and preserve concise evidence without publishing suspected identifiers or secrets.

## 3. Minimal implementation

Extend the existing `.github/workflows/ci.yml` rather than redesigning it. Retain its triggers, isolated verification jobs, pinned actions, least-privilege permissions, diagnostics, concurrency and aggregate gate. No production credentials, deployment or privileged execution of untrusted PR code.

- Dependency Audit: use `npm audit --audit-level=high` after `npm ci`. Do not suppress failures, introduce an exception engine or automatically upgrade dependencies. Record current high/critical findings and remediation options for TASK-066.
- Dependency Review: use the official GitHub dependency-review action, pinned to a verified full commit SHA, on pull requests only. Configure high severity as the blocking threshold. Verify required permissions and fork compatibility; do not use pull_request_target to bypass restrictions.
- Coverage: use the compatible, pinned `@vitest/coverage-v8` package and standard Vitest reporters (text and machine-readable or HTML report as appropriate). Add `npm run test:coverage`; replace the CI unit-test command with this command so tests run only once. Use existing Vitest configuration conventions and exclude generated files and test fixtures appropriately. Retain existing test discovery and coverage scope. Upload a standard coverage report with seven-day retention if useful. No custom coverage parser, threshold or no-regression engine. Document that unit coverage excludes E2E and workerd integration coverage.
- Playwright: retain the existing CI retries and set `failOnFlakyTests` for CI. Preserve TASK-062 HMR isolation, assertions, browser matrix and timeouts.
- Dependabot: a small `.github/dependabot.yml` for weekly npm and GitHub Actions updates targeting the actual development branch where supported. Limit open version-update PRs to five per ecosystem; no auto-merge. Do not duplicate existing configuration. Do not merge or close existing Dependabot PRs.
- Aggregate CI Gate: retain the original inline gate and minimally extend its job dependencies and conditions. It must fail on failed, cancelled, missing or unexpectedly skipped required jobs. Dependency Review may be skipped only for non-PR events. Do not add a gate script. Check the event/result matrix explicitly.

## 4. Native security capabilities

Use GitHub Dependency Graph, Dependabot alerts/security updates, Secret Scanning, Push Protection and CodeQL Default Setup. The Product Owner owns all dashboard settings. Document which settings are confirmed by the owner and which remain unverified. Do not create a CodeQL workflow while Default Setup is being investigated. If Default Setup cannot be commissioned, report the blocker and propose a minimal official advanced-setup workflow for separate approval, not automatic implementation.

Do not add Gitleaks automation, custom secret scanners, workflow-policy engines or new CI validation frameworks. Validate changed YAML with actionlint locally if available, without adding a repository dependency or installation framework. Native secret scanning is not equivalent to a generic full-history Gitleaks scan: preserve the two previous findings as unresolved follow-up evidence. Verify the UUID provenance with the Product Owner, and distinguish the reported prose false positive. Do not expose the value, rewrite history or create broad suppressions.

## 5. Change budget and non-goals

Expected files: `.github/workflows/ci.yml`, `.github/dependabot.yml`, `package.json`, `package-lock.json`, existing Vitest configuration, `playwright.config.ts`, `.gitignore` if needed, and targeted edits to existing documentation. No new custom scripts or their tests, no separate quality framework, no new exception register, no new CodeQL YAML by default, no application code changes. Explain any additional file before introducing it; stop for approval if a requirement cannot be satisfied simply.

No dependency remediation beyond the coverage package and necessary lockfile changes. No paid services, production data, Cloudflare credentials, remote settings changes, commits, pushes, merges or deployments.

## 6. Documentation

Update existing sections in `CLAUDE.md`, `ARCHITECTURE.md`, the development guide, README and ROADMAP only where necessary. Keep operational setup instructions in the development guide. Do not create a lengthy standalone quality guide or append task history to ARCHITECTURE.md. Record historical findings and the revised implementation evidence in this task record. Add TASK-066 (Dependency Security Remediation) before final TASK-064 commissioning; retain TASK-055, 056, 057, 065 and other roadmap entries. Document the native-first principle and retain the CI-backed local verification policy.

## 7. Phase A – local verification

Run targeted verification, coverage once, check, lint and build. Validate YAML and gate semantics; verify that CI flaky results fail without changing retry counts. Do not routinely run the complete E2E suite locally. Report exact commands and outcomes, dependency changes, coverage baseline and unresolved advisories. A failing audit is expected if high/critical advisories remain; do not hide it. Keep status Ready. Provide a concise diff/file inventory and justify any deviation from the minimal scope.

## 8. Phase B – commissioning (Product Owner controlled)

After review, the Product Owner commits, pushes and opens a PR into develop. Observe actual CI jobs, coverage output, Dependency Review and the native CodeQL scan separately. A green CI Gate does not by itself prove CodeQL or native secret scanning passed. Record run URLs and verified results; do not invent inaccessible evidence. Do not merge while mandatory checks fail. TASK-066 should remediate the dependency findings before commissioning completes; any remaining risk requires an explicit owner decision and a separately approved minimal mechanism if needed.

Only after successful remote checks, provide exact dashboard instructions for protecting develop and main using available rulesets or classic branch protection. Require PRs and stable CI Gate status; require applicable CodeQL/security checks through native controls where available. Do not require a second reviewer for the sole contributor. Prevent force pushes, deletion and unchecked direct pushes; avoid bypasses where supported. Verify required checks are compatible with PR and push triggers. Do not enable a rule that requires a check that never runs. Record limitations of native enforcement separately from owner policy.

Confirm successful PR and post-merge CI and owner acceptance before marking TASK-064 Done. No merge to main solely to test commissioning. Stop before TASK-066 implementation or other tasks unless explicitly released.

## 9. Acceptance criteria

- Existing CI remains understandable from one CI YAML file, with only minimal declarative additions.
- Standard audit, dependency review, coverage and flaky-test checks operate as specified.
- No custom infrastructure scripts or broad security suppressions introduced.
- Required failures cannot be masked by the aggregate gate.
- Native security setup and remaining limitations are accurately recorded.
- All applicable local checks pass except explicitly reported outstanding security findings; remote verification and enforcement are separately evidenced.
- Documentation remains concise and consistent; Product Owner retains release authority.
