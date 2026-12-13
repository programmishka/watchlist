# TASK-063 — GitHub Continuous Integration

**Status:** Ready  
**Target release:** 4.0.0  
**Execution order:** After TASK-052, before TASK-053

## 1. Context and objective

Watchlist is a public GitHub repository maintained by a single human contributor. The application uses SvelteKit, Cloudflare Workers, KV and a separate SQLite-backed Research Durable Object Worker. Existing verification includes unit, integration and Playwright E2E tests, type checking, linting and a production build.

Introduce GitHub Actions as an independent, reproducible CI environment using free standard GitHub-hosted Linux runners. Preserve the existing test coverage and human control over Git operations and production releases. CI must require no Cloudflare credentials or production resources.

Read CLAUDE.md, ARCHITECTURE.md, docs/ROADMAP.md, the development and deployment guides, package.json, the lockfile, existing test configurations and the TASK-052 completion report before implementation. Inspect actual repository configuration rather than assuming script or dependency versions.

## 2. Scope and approval boundaries

Phase A is local implementation and verification. Phase B is owner-controlled GitHub commissioning. Do not stage, commit, push, create or merge PRs, change GitHub settings, access production data, deploy Workers or activate paid services. Do not request or introduce Cloudflare credentials, GitHub personal access tokens or production secrets.

The Product Owner will create the feature branch as needed, review the changes, commit, push and open the PR. Provide exact commissioning instructions. Do not claim remote success based on local validation.

TASK-052 is accepted for progression, with its unresolved E2E reload finding retained. Do not begin TASK-053 automatically.

## 3. Workflow and triggers

Create `.github/workflows/ci.yml` (or justify an equivalent cohesive structure).

Run full CI on:

- `pull_request` targeting `development` or `main` (including updates to the PR).
- `push` to `development` or `main`, verifying the actual merged commit.
- `workflow_dispatch` for owner-triggered verification.

Use the normal pull_request event, not pull_request_target. Verify the PR merge candidate using normal checkout semantics. Do not use path filters that could bypass required checks. Do not introduce deployment triggers.

Cancel superseded runs for the same PR or branch using event-aware concurrency groups. Do not cancel unrelated PRs or branch runs. Use stable, clearly named jobs suitable for future required status checks. Explain that PR and post-merge runs are intentionally distinct.

## 4. Reproducible environment

- Use a standard GitHub-hosted Ubuntu runner, not a larger or self-hosted runner. Select a supported explicit runner image and document it.
- Determine a compatible supported Node.js version from the actual repository and dependencies; pin it consistently in CI and document the choice. Avoid unnecessary dependency or runtime upgrades.
- Install with `npm ci`; never regenerate the lockfile in CI.
- Cache npm downloads if useful, keyed appropriately to the lockfile and runtime. Do not share node_modules, .svelte-kit, build outputs or mutable test state between jobs.
- Use separate job checkouts and workspaces. Generate required SvelteKit or Wrangler types locally in each job only where necessary. Verify that generated types do not require authentication or remote resources.
- Pin all Actions to verified full commit SHAs, with readable release-version comments. Obtain SHAs from authoritative upstream references; never invent them. Report any pin that cannot be verified.

## 5. Required jobs

| Job | Required commands |
| --- | --- |
| Static Analysis | `npm run check`, `npm run lint` |
| Unit Tests | `npm run test` |
| Storage Integration | `npm run test:integration` |
| Browser Tests | `npm run test:e2e` |
| Build Verification | `npm run build` |

Use independent jobs to isolate generated files and test processes. Run all existing applicable tests, including the complete desktop/mobile Playwright project matrix and real local workerd/SQLite integration tests. Do not change test assertions, skip rules, coverage, retries or timeouts merely to obtain a passing pipeline.

Install the browser binaries and Linux system dependencies required by the existing Playwright configuration, using the repository-pinned Playwright version. Verify compatibility of the pinned Cloudflare Vitest plugin with the Linux runner. Use synthetic fixtures and local storage only. Existing E2E tests must not contact real market-data services or production APIs.

Use reasonable job-level execution limits and document them. A failed, cancelled or timed-out required job must not be reported as successful. Do not use continue-on-error for required checks.

Provide a stable aggregate CI gate job that runs even when a dependency fails or is skipped and succeeds only when every required job succeeds. Test or inspect its failure/cancellation/skip semantics. This is a technical CI result, not yet an enforced branch-protection rule.

## 6. E2E reliability and evidence

Preserve the existing E2E runtime initially. TASK-062 owns the systematic investigation of Vite reloads and the possible move to a built preview runtime. Do not silently solve that problem by changing the test architecture here.

Inspect whether CI commands can rewrite .svelte-kit/generated files while Playwright is running. Ensure no other CI job shares its filesystem. Capture useful server logs and Playwright traces on failure using existing supported configuration or narrowly scoped CI-only configuration.

Upload failure artifacts (reports, traces, screenshots and relevant sanitized logs) with a seven-day retention period. Ensure artifacts contain synthetic data only and no credentials, authorization headers or personal information. Avoid unnecessary successful-run artifacts and excessive storage. Artifact handling must not mask the original test failure.

Record the existing TASK-049–052 intermittent failures and the observed Vite reload evidence for TASK-062. Do not claim the issue is resolved merely because CI passes.

## 7. Security and cost boundaries

- Explicitly restrict workflow permissions to `contents: read` unless a specific additional permission is justified and approved.
- Disable persisted checkout credentials where not needed. Do not grant write, deployment or OIDC permissions.
- Treat fork PR code, PR titles, branch names and other event inputs as untrusted. Do not interpolate untrusted values into executable shell code.
- Do not use privileged workflows, production secrets, remote Cloudflare bindings or production data.
- Review workflow logs and artifact paths for accidental disclosure. Public repository CI logs and artifacts must be treated as potentially public.
- Use only free standard runner infrastructure. Measure job durations and total runner minutes during commissioning; distinguish elapsed time from summed runner usage.

TASK-064 will introduce dependency/security scanners, coverage baselines and enforced merge rules. Do not introduce arbitrary coverage thresholds, new security products or paid services in this task.

## 8. Phase A — local verification

Validate workflow YAML, job dependencies, event filters, expressions, permissions, action pins and failure propagation. Use an available workflow validator such as actionlint if practical, without adding an unnecessary application dependency. Document what was actually validated and any tooling limitations.

Verify the clean-install path and the existing commands:

```sh
npm ci
npm run test
npm run test:integration
npm run check
npm run lint
npm run build
npm run test:e2e
```

Use an isolated temporary checkout/copy for clean-install experiments where necessary; preserve the owner's local data and working tree. Apply the verification-efficiency policy in CLAUDE.md: targeted tests during implementation, one full final E2E run, at most one additional full run after diagnosis. Do not repeatedly run until green. Report unresolved failures honestly.

Do not alter application behavior. Any necessary test-tooling/configuration adjustment must be narrowly justified and documented. Stop and request guidance if Linux compatibility requires substantive dependency or product changes.

## 9. Phase B — Product Owner commissioning

After local implementation, provide a concise step-by-step guide:

1. Check Settings → Actions → General: Actions enabled, read-only default workflow permissions, Actions cannot create/approve PRs, existing external-contributor approval policy retained.
2. Review and commit the workflow on a feature branch, push it, and open a PR targeting development. The owner performs these operations.
3. Inspect the Actions run, all five required jobs and the aggregate gate. Record run URL, commit SHA, job results, durations, runner usage and any failures. Confirm no secrets or production resources were needed.
4. Verify failure reporting and artifact behavior using a controlled, non-production test where necessary; do not merge deliberately failing changes. A negative-control experiment must be separately authorized if it requires remote changes beyond the owner's normal PR.
5. After successful review, the owner merges to development and verifies the post-merge run. Verify main-target PR/push behavior when a normal release PR becomes available; do not merge to main merely to test CI.
6. Record stable check names for TASK-064. Do not enable required checks or branch protection prematurely.

A successful development PR and post-merge run establish initial commissioning. Clearly distinguish any main-branch trigger not yet exercised remotely. Do not manufacture evidence or claim a remote run occurred without the owner's supplied results.

## 10. Verification policy transition

Do not relax the current local verification requirements until CI commissioning is accepted by the Product Owner. Propose the subsequent policy: targeted local tests plus check/lint/build, full regression suite in GitHub CI before merge, with additional local checks when warranted by risk or task scope.

Keep technical completion, Product Owner acceptance and CI acceptance distinct. Until Phase B is verified, report `Local implementation complete — remote commissioning pending` and retain Ready status (or the repository's existing equivalent non-Done status). Only mark Done after the required commissioning evidence is supplied and accepted. No automatic progression to the next task.

## 11. Documentation and roadmap

Follow the documentation maintenance policy: update existing architecture sections in place, not a task chronology. Document CI architecture, workflow triggers, jobs, security boundary, local/remote verification responsibilities and commissioning procedure in the appropriate development guide. Update README with a concise CI reference; add a status badge only if the repository URL and workflow identity are verified. Update CLAUDE.md with the approved CI workflow rules without prematurely relaxing local verification.

Update docs/ROADMAP.md with the agreed execution order:

| Order | Task | Responsibility |
| --- | --- | --- |
| 1 | 063 | GitHub Continuous Integration |
| 2 | 053 | Research History Presentation |
| 3 | 062 | E2E Reliability and Race Condition Investigation |
| 4 | 064 | Automated Quality and Security Gates |
| 5 | 060 | Dividend Yield Availability Semantics |
| 6 | 061 | Valuation Resource Capacity Hardening |
| 7 | 055 | Research Security and Data Integrity Audit |
| 8 | 056 | Research Operational Readiness and Recovery Procedures |
| 9 | 057 | Architecture and Code Quality Review |
| 10 | 065 | Cloudflare Continuous Deployment |
| 11 | 058 | Version 4.0.0 Release Readiness |

Preserve all existing carry-forward requirements. TASK-064 covers coverage measurement, dependency and secret scanning, CodeQL where available, workflow security and branch protection suitable for a solo contributor (no mandatory second reviewer). TASK-065 investigates Cloudflare Workers Builds with a single ordered, fail-fast two-Worker deployment, no Cloudflare deployment token at GitHub, and explicit owner approval before activation. Neither is authorized for implementation here.

## 12. Acceptance criteria

- All required workflow triggers and five isolated verification jobs exist, with a reliable aggregate gate.
- Reproducible clean install and compatible runtime; all existing test suites and build checks retained.
- Verified action SHA pins, least-privilege permissions, safe PR handling and bounded failure artifacts.
- No production access, deployment credentials, paid services or autonomous Git operations.
- Local verification completed and results documented; unresolved failures disclosed.
- Owner commissioning instructions and remote evidence recorded separately; initial PR and development push CI successful before final completion.
- Roadmap and documentation updated without introducing unapproved architecture changes.

## 13. Completion report

Report files changed, workflow triggers, job names, runtime versions, action pins and their verification, permissions, cache strategy, artifact policy, exact commands and results, test counts and failures, local versus remote evidence, observed timings and usage, assumptions, deviations and outstanding decisions. Identify any main-branch checks still awaiting a normal release. State explicitly whether Phase A or both phases are complete.

Confirm that no Git operations, remote settings changes, production access or deployment were performed by the implementation agent. Stop before TASK-053.
