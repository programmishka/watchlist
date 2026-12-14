# TASK-064 — Automated Quality and Security Gates

**Status:** Ready  
**Dependencies:** TASK-063 operational; TASK-062 technically complete and subject to CI/PO acceptance.  
**Execution order:** Before TASK-060 and TASK-061.

## 1. Objective

Extend the existing GitHub Actions CI for the public Watchlist repository with reproducible quality and security checks and enforce successful verification before merging into `develop` or `main`. Keep the Free plan, the sole human Product Owner's release authority, and the existing separation between GitHub CI and future Cloudflare CD. No production credentials or data may enter GitHub Actions.

Read CLAUDE.md, ARCHITECTURE.md, docs/ROADMAP.md, the development guide, TASK-063 and TASK-062 reports, the actual workflow, package manifests, Vitest and Playwright configurations before making changes. Verify current repository facts rather than assuming earlier reports remain current. Record TASK-053/062 acceptance only if explicitly confirmed; do not infer acceptance from green CI alone.

## 2. Baseline and capability audit

Inventory current workflows, required checks, test commands, dependency graph, existing coverage configuration, security tools and repository settings visible without privileged access. Verify current official GitHub documentation for Free public repositories, CodeQL, Dependabot, dependency review, secret scanning, push protection and branch rules. Record links and date checked. Distinguish documented availability from actual enabled settings. Do not change remote settings, trigger remote runs, authenticate with new credentials or activate paid products. Report any feature unavailable on this account and propose a free alternative.

## 3. E2E reliability gate

Carry forward TASK-062's confirmed Vite reload mechanism and HMR-off Playwright-managed server. Do not change manual development HMR, worker counts, test assertions, test timeouts or the CI test runtime. Keep existing CI retries (2) for diagnostics, but configure Playwright's `failOnFlakyTests` for CI so a test that passes only on retry fails the Browser Tests job and aggregate CI Gate. Verify the installed Playwright version supports this option. Preserve local retry behaviour. Prove with an isolated deterministic fail-first/pass-second fixture that CI exits nonzero and uploads diagnostics; also verify clean and permanently failing cases. Remove temporary fixtures. If a previously running server can bypass HMR-off, document it for TASK-057 rather than expanding scope. Preserve the unresolved ERR_EMPTY_RESPONSE finding.

## 4. Coverage baseline

Inspect existing Vitest configuration. Introduce a compatible, pinned coverage provider only if needed (prefer the matching Vitest V8 provider). Keep ordinary unit and workerd integration runtimes separate. Provide a documented npm coverage command and CI coverage execution without needlessly running the entire unit suite twice. Report statements, branches, functions and lines, with meaningful breakdowns for domain, application, infrastructure and frontend. Include untested production modules where supported; document exclusions (generated files, tests, configuration and unsupported instrumentation) and distinguish unit coverage from integration coverage. Do not claim combined coverage unless measured correctly. Produce human-readable CI summary and bounded artifacts with seven-day retention. Check reports for secrets, personal data and local absolute paths before upload.

Do not impose arbitrary 80% thresholds, optimize code solely for coverage, or exclude poorly covered code to inflate metrics. Propose justified future thresholds and regression policy for PO approval; baseline measurement is the initial gate (coverage command must succeed, percentages are informational).

## 5. Dependency security

Re-run npm audit on the current lockfile and distinguish production-only and all-dependency results. The earlier TASK-063 count of 35 advisories is historical, not an expected current count. Record advisory identifiers, severity, affected packages and paths, direct/transitive status, runtime/build/test exposure, available fixes, and uncertainty about reachability. Deduplicate findings where appropriate. Do not equate development-only with harmless.

Implement a reproducible dependency audit gate for high/critical findings, including development dependencies. Existing findings must not be silently ignored: propose a narrowly scoped, time-bounded exception register with advisory/package identity, rationale, owner, expiry and remediation plan for explicit PO approval. No blanket severity suppression, `continue-on-error`, or `npm audit fix --force`. Distinguish scanner/network failure from a clean result and fail closed for required checks. If existing findings block the gate, report that honestly and keep commissioning pending until fixed or explicitly accepted. Do not approve exceptions yourself. Do not undertake broad upgrades or breaking changes; propose separate remediation tasks. Any minimal tooling dependency changes must be justified, locked and verified.

Add Dependabot configuration for npm and GitHub Actions updates, with a conservative schedule (weekly) and bounded open PR count; no auto-merge. Enable dependency review for PRs targeting develop/main, using the free public-repository capability and a pinned action. Block newly introduced high/critical vulnerabilities, subject only to explicit documented exceptions. Verify how the action behaves for fork PRs and absent dependency graph. No secrets or privileged PR execution.

## 6. Code scanning

Use GitHub CodeQL for JavaScript/TypeScript. Prefer one explicit advanced workflow under version control rather than enabling both default and advanced setup. Confirm supported language identifiers, runner and action versions from official documentation. Run on PRs into develop/main, pushes to both and a modest scheduled scan (e.g. weekly); avoid duplicate configurations. Grant only the permissions required for analysis and SARIF upload, scoped to the relevant job. Verify public fork PR behaviour without pull_request_target or privileged execution of untrusted code.

Distinguish successful analysis/upload from absence of security alerts. Propose a native code-scanning merge protection rule for new high/critical findings if available; otherwise document a safe enforceable alternative and its limitations. Do not claim a green CodeQL job means no vulnerabilities. Triage baseline findings; do not dismiss alerts or invent risk acceptances. Record unresolved findings for TASK-055 or dedicated remediation tasks.

## 7. Secret protection and workflow security

Use GitHub native secret scanning and push protection where available. Add a free complementary secret scanner (e.g. Gitleaks CLI, not a paid integration), pinned and integrity-verified. Scan relevant PR changes and perform a one-time full-history baseline locally or in a separately approved safe run. Never print detected secret values, raw matching lines or sensitive artifacts; redact output. If a real secret is found, stop and notify the PO with safe identifiers and rotation guidance; do not rewrite history or revoke credentials autonomously. Use only synthetic fixtures for scanner tests.

Add actionlint (and shellcheck where supported) to workflow validation. Preserve full-SHA action pinning, read-only default permissions, persist-credentials false, isolated runners, bounded job timeouts and artifact retention. Audit cache and artifact trust boundaries, shell interpolation, fork PRs, and token permissions. Do not use pull_request_target to execute PR code. Do not expose production data, local environment files, Access tokens or Cloudflare credentials. No paid services, self-hosted runners or external SaaS accounts.

## 8. CI architecture and aggregate gates

Preserve all six existing verification commands and existing CI trigger coverage (PRs into and pushes to develop/main, manual dispatch). Keep stable existing check names where possible. Integrate quality/security checks with clearly named jobs and document which are required for each event. A required check that fails, is cancelled, missing or unexpectedly skipped must not result in a successful aggregate gate. Handle PR-only dependency review explicitly; it must not block push runs merely because it is not applicable. If CodeQL uses a separate workflow, document its independent required check/rule rather than pretending the existing CI Gate observes it. Do not add path filters that leave required checks pending. Keep documentation-only PRs fully verified for now; any optimization is a separate proposal.

Use clean independent runner workspaces; avoid duplicate full test execution. Measure elapsed and summed runner time during commissioning. Preserve the CI-backed local verification policy in CLAUDE.md.

## 9. Branch protection — Phase B, PO only

Prepare exact GitHub UI instructions based on the actual successful check names and current available rules. Use either branch rulesets or classic protection consistently for `develop` and `main`. Require pull requests and successful required checks, require up-to-date branches where supported and appropriate, prohibit force pushes and deletion, and prevent routine administrator bypass where feasible. Do not require a second reviewer (sole contributor). Do not grant Actions permission to approve PRs. Keep develop as default branch if already configured; main remains the production branch. Explain any bypass/emergency recovery mechanism and its limitations. Do not enable protection until checks have appeared and succeeded on GitHub; avoid locking the PO out. Do not merge to main solely to test configuration. Main-specific checks can remain explicitly unverified until the normal release PR.

## 10. Verification and commissioning

Phase A: run targeted tests and relevant tooling checks, check/lint/build, workflow syntax validation, coverage baseline and security scanner checks. Test aggregate gate logic including failure/cancellation/skip/missing results and PR versus push applicability. Use synthetic negative controls for flaky tests, secret scanner and dependency gate policy without introducing real vulnerable production dependencies. Record commands, outcomes, limitations and exact changed files. Full local regression only if justified under CLAUDE.md.

Phase B: PO reviews, commits, pushes and opens PR into develop. Verify all required jobs, CodeQL results, dependency review, coverage summary, artifact privacy and runner times. Record actual run URLs, commit SHAs, job names, results and observed alerts. Verify post-merge develop run. PO activates native security features and branch rules only after required checks are stable. Verify rules block a merge with a failing required check using a safe synthetic/non-production test or documented UI evidence; no bypass or production deployment. Record any unverified main-specific behaviour. TASK-064 stays Ready until remote commissioning and PO acceptance; report local technical completion separately. Do not fabricate unavailable logs or metrics.

## 11. Documentation

Update existing sections in ARCHITECTURE.md, CLAUDE.md, README.md, docs/development/development-guide.md and docs/ROADMAP.md as applicable. Add a focused quality/security gates guide under docs/development/ or docs/security/ and link it from docs/README.md. Document commands, coverage scope, advisory baseline, exception process, gate matrix, settings and troubleshooting. Preserve historical evidence in task records, not the architecture narrative. Update ADRs only for actual decisions. Keep TASK-055 manual security audit, TASK-056 operational readiness, TASK-057 quality review (including built-preview assessment, worker limit and ERR_EMPTY_RESPONSE), TASK-065 CD and TASK-058 release gates in the roadmap. TASK-060 remains next after acceptance. Do not silently mark TASK-053 or TASK-062 accepted.

## 12. Acceptance criteria

- Existing CI and test coverage preserved; CI flaky results fail the gate with diagnostics retained.
- Coverage baseline reproducible and honest about scope; no arbitrary threshold imposed.
- Dependency findings assessed and high/critical gate enforced without silent exceptions.
- CodeQL and dependency review configured securely, with actual alert enforcement distinguished from scan success.
- Native secret protection commissioning instructions and complementary redacted secret scanning available.
- Workflow validation and least-privilege/SHA-pinning verified.
- Required checks cannot silently pass when unsuccessful; PR/push applicability documented.
- Free-plan constraints respected, no production secrets/data or deployment.
- PO can configure both protected branches without needing a second reviewer.
- Remote evidence and PO acceptance recorded before Done.

## 13. Non-goals and completion report

No application feature changes, broad dependency remediation, architecture refactoring, Cloudflare deployment, production access, paid services, autonomous Git operations or GitHub settings changes. Do not begin TASK-060. Provide a concise report with baseline findings, coverage table, gate names and behaviour, negative controls, local checks, pending remote checks, proposed exceptions requiring approval, exact PO dashboard steps, costs/limits and all deviations. Stop after Phase A for commissioning approval.
