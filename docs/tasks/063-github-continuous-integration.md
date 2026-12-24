# TASK-063 — GitHub Continuous Integration

**Status:** Done  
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

---

## 14. Phase A report — Local implementation complete — remote commissioning pending

Status stays `Ready` (§10): Phase A is complete; Phase B (remote commissioning) is not.

### 14.1 Product Owner decision during implementation

- **Branch name:** the remote has no `development` branch; the integration branch is `develop`
  (then at `69153c7`, TASK-052). The Product Owner chose `develop`. Everywhere this specification
  says `development`, the implementation uses `develop`.

### 14.2 Files

| File | Change |
| --- | --- |
| `.github/workflows/ci.yml` | New: the CI workflow |
| `playwright.config.ts` | `captureGitInfo: { commit: false, diff: false }` (privacy; see 14.6). No change to how tests run |
| `docs/development/development-guide.md` | New section *Continuous integration* (architecture, triggers, jobs, environment, pins, security boundary, diagnostics, responsibilities, commissioning procedure); Node.js prerequisite made precise (22.13+); CI notes in the integration and Playwright subsections |
| `ARCHITECTURE.md` | §14 and §15.1 updated in place (CI verifies, never deploys) |
| `README.md` | Concise CI reference in *Verification* (no badge: the workflow is not on GitHub yet, so its identity is unverified) |
| `CLAUDE.md` | New section *Continuous Integration*: workflow rules; local verification explicitly unchanged |
| `docs/ROADMAP.md` | Agreed execution order (063, 053, 062, 064, 060, 061, 055, 056, 057, 065, 058); TASK-052 accepted for progression; carry-forward rows for 063, 064, 065 and new TASK-062 evidence; open decision on the post-commissioning verification policy |
| `docs/README.md` | Documentation map entry for CI |
| this record | Status unchanged (`Ready`); this report |

No ADR was added: the specification places CI in the development guide and does not ask for a decision
record. ADR-011's limitation "CI on a clean runner is untested" is left as written until
commissioning evidence exists (see 14.9).

### 14.3 Workflow

- **Triggers:** `pull_request` (default activity types: opened, synchronize, reopened) and `push`, both
  for `develop` and `main`; `workflow_dispatch`. No `pull_request_target`, no path filters, no
  deployment trigger.
- **Concurrency:** `ci-${{ github.event_name }}-${{ github.ref }}`, `cancel-in-progress: true`. It cancels
  only a superseded run of the same event type and the same PR (`refs/pull/<n>/merge`) or branch. PR
  and push runs never cancel each other. PR runs verify the merge candidate, push runs the merged
  commit (development guide).
- **Jobs (stable check names):** `Static Analysis` (`npm run gen`, `check`, `lint`; lint also runs when
  `check` fails), `Unit Tests` (`test`), `Storage Integration` (`test:integration`), `Browser Tests`
  (`npx playwright install --with-deps chromium`, `test:e2e`), `Build Verification` (`gen`, `build`), and
  `CI Gate` (`if: always()`, needs all five, succeeds only if all five are `success`).
- **Time limits:** 15 min per job, Browser Tests 30 min with a 20 min limit on the test step (so a
  hung test run fails the step and still uploads diagnostics), CI Gate 5 min. First values, from
  local timings (14.7) with a wide margin for slower runners; adjust from measured durations only.
- **Runtime:** `ubuntu-24.04` (explicit; `ubuntu-latest` now points to 26.04; Playwright 1.62 knows
  both). Node.js `24.24.0` (LTS line, maintenance until 2028-04-30, latest 24.x release on 2026-12-07).
  All 343 `engines.node` ranges in `package-lock.json` were checked programmatically: 24.24.0 and
  22.13.0 satisfy all except `@img/sharp-win32-ia32` (Windows-ia32 only, never installed); 22.12.0
  fails ESLint's range, so the documented minimum is 22.13. `@types/node ^24` matches. No dependency
  or lockfile change.
- **Permissions:** workflow-level `contents: read` only; no job overrides; `persist-credentials: false`
  on every checkout; no `secrets.*` reference; no `github.event.*` expression anywhere; `run` steps use
  only environment variables (fed from trusted `needs.*.result` and `runner.temp`).
- **Cache:** `actions/setup-node` `cache: npm` (npm's download cache, keyed by OS, architecture and
  the lockfile hash). `node_modules`, `.svelte-kit`, `.wrangler`, browsers and build output are not
  cached or shared.
- **Wrangler:** `WRANGLER_SEND_METRICS=false`. Verified locally: Wrangler logged "Dispatching
  disabled" for every metrics event.

### 14.4 Action pins and their verification

| Action | Release | Commit SHA | Verification |
| --- | --- | --- | --- |
| `actions/checkout` | v7.0.1 (2026-07-20) | `3d3c42e5aac5ba805825da76410c181273ba90b1` | `git ls-remote` on the upstream repository; GitHub API `git/ref/tags/v7.0.1` → object type `commit`; release not draft or prerelease; same commit as `v7` |
| `actions/setup-node` | v7.2.0 (2026-12-02) | `8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce` | as above; same commit as `v7` |
| `actions/upload-artifact` | v7.0.2 (2026-10-07) | `cf430e030ddbb5b0abf93d22962f4752f3646cd9` | as above; same commit as `v7` |

All three are lightweight tags pointing directly at commits, so no peeling was needed. The release
notes of each v7.0.0 (the major-version change) and of each pinned release were read; intermediate
releases (setup-node v7.1.0, upload-artifact v7.0.1) were not. Every input used was checked against
the `action.yml` at the pinned commit. All three run on the `node24` action
runtime. No pin was unverifiable.

### 14.5 Artifact policy

- Only the Browser Tests job uploads, and only when the job failed or the run had flaky tests
  (JSON `stats.flaky > 0`). A green run without flaky tests uploads nothing. Presence of
  `test-results/` is not a usable signal: the local green run still left 19 directories there
  (Research layout screenshots attached by design).
- Name `browser-tests-diagnostics-attempt-<run_attempt>`; contents: HTML report, `test-results/`
  (traces, failure screenshots), Playwright JSON results, combined Playwright and dev-server log;
  `retention-days: 7`; `if-no-files-found: warn`; hidden files excluded (default).
- The upload runs after the test step and summary. It cannot turn a failed job green, and no step
  uses `continue-on-error`.
- Sizes in the local run: report 3.7 MB, JSON results 0.9 MB, log 0.12 MB (green run, for scale only).

### 14.6 Privacy finding and configuration change

Playwright 1.62 defaults `captureGitInfo` to on when it detects CI. On GitHub Actions it then stores
the commit's author and committer names and e-mail addresses, the commit message, and (for pull
requests, after fetching the base commit from `origin`) a diff of up to 100,000 characters in the
report metadata. The HTML report is uploaded as a public artifact, so this would publish personal
data. `playwright.config.ts` now sets `captureGitInfo: { commit: false, diff: false }`. There is no
environment-variable alternative in this version.

Controlled check (isolated clone, `GITHUB_ACTIONS=true`, synthetic `pull_request` event, one spec,
desktop project):

| Configuration | `gitCommit` | `gitDiff` | Author e-mail occurrences in the JSON report |
| --- | --- | --- | --- |
| Repository configuration (setting present) | absent | absent | 0 |
| Negative control (setting removed by a temporary config in the clone) | present (author, committer, body, branch, …) | 14,087 characters | 6 |

The remaining `ci` metadata (commit and run links, PR number and title) is already public on GitHub.

### 14.7 Phase A verification

**Workflow validation**

- `actionlint` 1.7.12 with `shellcheck` 0.12.0 (both downloaded into a temporary directory outside the
  repository, SHA-256 verified against the release checksums and the GitHub release asset digest; no
  project dependency): **0 errors** (syntax, expressions, contexts, `needs`, action inputs at the
  pinned versions, embedded shell scripts). `pyflakes` was not installed (no Python in the workflow).
- Structural check of the parsed YAML: triggers as above; every non-gate job is in the gate's `needs`;
  every `uses` is a 40-hex SHA; `persist-credentials: false` on every checkout; no `continue-on-error`,
  `secrets`, `pull_request_target`, `head_ref` or `github.event` interpolation.
- **Gate semantics:** the gate's `run` script was extracted from the YAML and executed under the
  workflow shell (`bash --noprofile --norc -eo pipefail`): all `success` → exit 0; one `failure`, one
  `cancelled`, one `skipped`, one missing result, or a mix → exit 1. That `always()` makes the gate run
  after failed, skipped or cancelled dependencies is documented GitHub behaviour, verified by
  actionlint only syntactically. It is **not** exercised remotely yet.
- **Summary step:** extracted and run against a synthetic results file (flaky 3 → table and
  `flaky=3`), a missing file (`flaky=0`, exit 0) and the real full-run results (below).
- **Failure propagation through `tee`:** under the workflow shell, `false 2>&1 | tee …` exits 1.
- **Reporter and log forwarding:** a targeted run of `watchlist-tabs.spec.ts` with the CI reporter
  arguments and `DEBUG=pw:webserver` (working tree, Node 26.8.1, not CI mode): exit 0, 31 passed and
  5 skipped; Vite's output appeared in the log with a `[WebServer]` prefix; the JSON stats were written.

**Clean-install path (isolated clone)**

A fresh `git clone` of the local repository at `129fa45` into `/tmp`, with the working-tree changes
copied over (identical files). Every command ran under `env -i` with Node.js 24.24.0 (official
darwin-arm64 build, SHA-256 verified against `SHASUMS256.txt`), npm 11.21.3, an empty throwaway `HOME`
(no Wrangler login or other credentials reachable), an empty npm cache, `CI=true` and
`WRANGLER_SEND_METRICS=false`. The order proves which jobs need generated types: tests first, while
`worker-configuration.d.ts` did not exist.

| Step (job) | Command | Result | Local time |
| --- | --- | --- | --- |
| all jobs | `npm ci` (empty cache) | exit 0; 335 packages; lockfile unchanged | 48 s |
| Unit Tests | `npm run test` | **1,966 passed** (77 files) | 4 s |
| Storage Integration | `npm run test:integration` | **95 passed** (14 files); bundling with `wrangler deploy --dry-run` contacted nothing | 6 s |
| Browser Tests | `npx playwright install chromium` (browsers already cached; `--with-deps` is Linux-only) | exit 0 | 1 s |
| Browser Tests | the workflow's test step script, verbatim | exit 0: **506 passed, 126 skipped, 0 failed, 0 flaky**, 0 retried results of 632 | 91 s |
| Browser Tests | the workflow's summary script, verbatim | table written, `flaky=0` | — |
| Static Analysis | `npm run gen`, `npm run check`, `npm run lint` | exit 0 each; svelte-check 0 errors, 0 warnings; Prettier and ESLint clean | 1 s, 7 s, 8 s |
| Build Verification | `npm run gen`, `npm run build` | exit 0 each | 1 s, 4 s |
| negative control | `npm run check` without `npm run gen` | exit 1: `Types file not found at worker-configuration.d.ts` | — |

The generated types are deterministic: the header hash (`ab6a739d…`) equals that of the existing
local file. No tracked file changed in the clone.

**Final tree (working tree, local Node.js 26.8.1, not CI mode):** `npm run test` 1,966 passed;
`npm run test:integration` 95 passed; `npm run check` 0 errors, 0 warnings; `npm run lint` clean;
`npm run build` succeeded; actionlint 0 errors. The full E2E suite ran **once** (the clone run above,
identical files). Following the verification-efficiency policy, the successful full run was not
repeated. No E2E failure occurred, so no diagnosis rerun was needed.

### 14.8 E2E reliability evidence (for TASK-062)

- Carried forward unchanged: the TASK-049 to TASK-052 intermittent failures and the TASK-052 Vite
  reload evidence (ROADMAP, TASK-062 row). Nothing here resolves them, and a green CI run would not
  prove them resolved.
- **New observation:** the targeted working-tree run (one spec, nothing else running, no source
  change) logged `[vite] (client) page reload .svelte-kit/generated/client/nodes/1.js` about 14 s into
  the run; all its tests passed. The rewrite therefore happens without a concurrent `check`, `build`
  or `gen`. The full clone run (fresh `.svelte-kit` from `npm ci`, CI mode) logged **no** `page reload`
  and no dependency-optimizer message. Two runs prove nothing about the cause; recorded as evidence only.
- In CI no other job shares the Browser Tests filesystem, and nothing else writes to `.svelte-kit`
  during the run. Vite's watcher ignores `test-results/` but not `playwright-report/`, which Playwright
  writes after the tests (the reload at the end of a run seen in TASK-052); logs and JSON results go
  to `$RUNNER_TEMP`, outside the watched root.
- The existing configuration retries failed tests twice under CI. CI therefore reports intermittent
  failures as *flaky* (job summary, artifact) rather than failing. This is unchanged by design and
  recorded for TASK-062. Not observed: a cold dependency-optimizer reload on fresh runners (hypothesis).
- The standard public-repository runner has 4 vCPUs; the suite keeps 4 workers (host load: TASK-062).
- No E2E request reaches a real service in the specs run: every `/api/*` call is intercepted, and the
  pages have no server `load`. There is no network-level block, though. An unmocked `/api/*` request
  would reach the dev server (synthetic local user, empty local KV). Recorded, not changed.

### 14.9 Other findings, assumptions and deviations

- **Linux not executed locally:** no Docker or Linux host is available. Linux compatibility of the
  pinned `@cloudflare/vitest-plugin` 1.10.2 and its beta `workerd` is established only by inspection:
  the lockfile contains `@cloudflare/workerd-linux-64` for both `workerd` copies and the Linux x64
  `esbuild`, `rolldown`, `lightningcss` and `sharp` binaries. The first real proof is the commissioning
  run.
- **npm 11.21.3 (bundled with Node 24.24.0)** prints `install-scripts … not yet covered by
  allowScripts` for `esbuild`, `workerd` and `fsevents`. With the default `strict-allow-scripts=false`
  the scripts still run (npm's `config` documentation; confirmed by the hard-linked native `workerd`
  and `esbuild` binaries in the clone). Not changed here; an `allowScripts` policy is a candidate for
  TASK-064.
- `npm ci` reports 35 advisories from `npm audit` (1 low, 18 moderate, 14 high, 2 critical). Not
  assessed or changed (TASK-064: dependency scanning).
- **Reporter override:** CI passes `--reporter=list,html,json`, which replaces the configured
  `html` reporter for that run with the same default output folder (`playwright-report`). The HTML
  report never opens without a TTY. Local runs are unchanged.
- **Assumption:** standard GitHub-hosted runners are free for public repositories and their artifact
  storage is not billed. To be confirmed from the run's *Usage* view during commissioning.
- **Outstanding decisions:** the post-commissioning verification policy (ROADMAP, open decisions);
  whether ADR-011's "CI on a clean runner is untested" limitation should be updated once commissioning
  succeeds; required checks and branch protection (TASK-064).

### 14.10 Boundaries kept

The implementation agent performed no Git operation beyond read-only inspection (`git status`, `git
diff`, `git log`, `git ls-remote`, and a local `git clone` into `/tmp` for the isolated check). It did not
stage, commit, push, open PRs, change GitHub settings, trigger workflow runs, access production data,
use credentials, or deploy anything. External network access was limited to public, unauthenticated
reads: upstream tags and release metadata of the three actions and of actionlint and shellcheck, the
Node.js release index and schedule, the runner-images README, the `node-versions` manifest, and npm
registry downloads for `npm ci`.

## 15. Phase B — Product Owner commissioning

Procedure: [development guide, *Commissioning procedure*](../development/development-guide.md#commissioning-procedure-product-owner).
Suggested PR: from this feature branch into `develop`.

### 15.1 Remote evidence

Sources: the Product Owner's confirmation (2026-12-14, §16) and the public, unauthenticated GitHub REST
API (runs, jobs, steps, artifact metadata, workflow), read by the implementation agent. Job logs, job
summaries and artifacts need repository-admin authentication and were not inspected. Values that only
they contain are marked *not verified*.

| Item | Value |
| --- | --- |
| Settings check (Actions enabled, read-only token, PR creation by Actions disabled, contributor approval policy) | Reviewed and configured, confirmed by the Product Owner; individual values not supplied |
| Workflow identity | `CI`, `.github/workflows/ci.yml`, workflow id `452749909`, state `active`; README badge for `develop` returns "CI - passing" |
| PR run attempt 1 | [`49172627739`](https://github.com/programmishka/watchlist/actions/runs/49172627739), head `bdc68c6`: **failure** (Browser Tests; see 15.2) |
| PR run (corrected) | [`49174831598`](https://github.com/programmishka/watchlist/actions/runs/49174831598), PR #1 *TASK-063: Introduce GitHub Continuous Integration*, head `9b1841ab5e9f49cd513cbc509db19fe498e1d82b`, 2026-12-13 22:49:28 – 22:53:40 UTC: **success**, all six jobs. The merge-candidate SHA appears only in the checkout log (*not verified*) |
| Job results and durations, corrected PR run | Static Analysis success 46 s; Unit Tests success 34 s; Storage Integration success 32 s; Browser Tests success 244 s (Playwright install 31 s, test step 184 s); Build Verification success 33 s; CI Gate success 3 s |
| Elapsed / summed job time, corrected PR run | about 4 min 12 s elapsed; 392 s summed (from API timestamps, not from the *Usage* view) |
| Post-merge `push` run on `develop` | [`49240827758`](https://github.com/programmishka/watchlist/actions/runs/49240827758), merge commit `771e90f9bdb6fd75b118c82a9d3f79c3f6743c2a` (*Merge pull request #1*), 2026-12-14 08:05:16 – 08:09:14 UTC: **success**, all six jobs; confirmed by the Product Owner and by the API |
| Job results and durations, post-merge run | Static Analysis success 82 s; Unit Tests success 73 s; Storage Integration success 69 s; Browser Tests success 226 s (Playwright install 20 s, test step 151 s); Build Verification success 70 s; CI Gate success 5 s |
| Elapsed / summed job time, post-merge run | about 3 min 58 s elapsed; 525 s summed |
| Browser test counts (passed, skipped) | *not verified* (job summary needs authentication) |
| Failed or flaky browser tests in both successful runs | **None**, inferred from the workflow: *Collect* and *Upload browser test diagnostics* were **skipped**, and they run when the job failed or `stats.flaky > 0` |
| Artifacts | None in either successful run (API: `total_count` 0); one in attempt 1 (15.2) |
| Secrets or production resources | The workflow references no secret; both runs succeeded without any. Logs not inspected |
| npm cache | The PR run installed in 8–13 s (cache restored); the post-merge run on `develop` needed 43–48 s, because caches saved on a PR ref are not readable from `develop` (GitHub cache scoping). Later `develop` runs can use the cache saved by this run |
| `main` PR and push triggers | **Not exercised**; first run with the next normal release PR into `main` |
| Optional negative control (separately authorized) | Not performed. Remote failure handling was nevertheless demonstrated by attempt 1: summary, collection and upload ran after the failed step, the artifact was kept, and *CI Gate* failed |

### 15.2 Commissioning attempt 1: first remote run failed (Browser Tests), cause and fix

**Run.** Workflow `CI`, run `49172627739`, event `pull_request`, branch
`feature/063-GitHub-Continuous-Integration`, PR head `bdc68c6`, created 2026-12-13 22:28:35 UTC, attempt 1.
Source: the Product Owner's report (failing test and assertion) and the public, unauthenticated GitHub
REST API (run, jobs, steps, artifact metadata), read by the implementation agent. Job logs and the artifact
need repository-admin authentication (`403 Must have admin rights`) and were **not** inspected. No
credentials were requested.

| Job | Result | Duration (job start → end) | Notes |
| --- | --- | --- | --- |
| Static Analysis | success | 83 s | `npm ci` 47 s |
| Unit Tests | success | 73 s | `npm ci` 55 s |
| Storage Integration | success | 84 s | `npm ci` 64 s; first real proof that the Cloudflare Vitest plugin and its beta `workerd` run on the Linux runner |
| Browser Tests | **failure** | 288 s | Playwright install 25 s; test step 191 s (failed); summary, collect and upload ran; artifact `browser-tests-diagnostics-attempt-1`, 10,898,181 bytes, expires 2026-12-20 |
| Build Verification | success | 75 s | |
| CI Gate | **failure** | 3 s | Failed because Browser Tests failed, as designed |

Elapsed about 4 min 55 s; summed job time about 10.1 min (from the API timestamps, not from the *Usage*
view). Failure handling worked remotely as designed: the failed test step did not stop the summary,
collection and upload steps, the artifact was kept, and the gate turned the run red. The npm cache was
not saved by the failed job (`post-if: success()`), as expected.

**Failure (reported by the Product Owner).** `tests/e2e/research-overview.spec.ts:772` [chromium-desktop]
*Responsive layout (measured) › keeps long names, long counts and every status readable without overflow*:
`expect(clipped).toEqual([])` failed because several `last-review` and `frequency` cells were clipped.

**Cause: font metrics, not flakiness.** The application font stack is `system-ui, -apple-system,
'Segoe UI', Roboto, sans-serif`. On macOS it resolves to the system font (SF). The Ubuntu 24.04 runner has
none of the named fonts. Playwright's `--with-deps` installs Liberation (Arial metrics), FreeFont, IPA,
WenQuanYi, Loma and Unifont, and the base image's fontconfig normally provides DejaVu Sans, which
fontconfig prefers for `sans-serif`. The Research table uses fixed column widths in `rem`, sized on macOS
with almost no spare room, so a wider font clips deterministically. The failure did not depend on timing.

Measurement (temporary diagnostic spec, removed): the real page with the real fixtures at the then
breakpoint (1056 px), with DejaVu Sans 2.37 and GNU FreeSans served to the page, Arial standing in for
Liberation Sans (metric-compatible), and the macOS system font, in en-US and de-DE.

| Font | Clipped cells (old widths) |
| --- | --- |
| macOS system font (SF) | none (the frequency cell is filled exactly) |
| **DejaVu Sans** | **`last-review` 10 (needs 116 px, has 112), `frequency` 7 (needs 138, has 136)**, in both locales |
| FreeSans, Arial/Liberation | none |

Only DejaVu Sans reproduces exactly the two columns reported from CI, so it is the most likely runner
font (inferred; not confirmed from the runner, whose logs were not accessible). Locale is not the cause:
the en-US and de-DE dates have the same width. Playwright sets no `locale`, so the browser follows the
host: German here, presumably en-US on the runner.

Intrinsic widths of **every** value each column can show, in DejaVu Sans, including the cell padding,
compared with the old column widths:

| Column | Old width | Widest value (DejaVu Sans) | Finding |
| --- | --- | --- | --- |
| Status | 200 px | "Research unavailable" 220 px; "Under observation" 199 px | Would overflow into the next column (cell `overflow: visible`); not covered by the old fixture |
| Last review | 112 px | 117 px (en-US, de-DE), 126 px (cs-CZ), 131 px (hu-HU, ko-KR); 18 locales measured | Clipped (the CI failure) |
| Latest reviewed earnings period | 136 px | 112 px ("Q4 FY2026") | 24 px spare |
| Review frequency | 136 px | 139 px ("Semi-annually") | Clipped (the CI failure) |
| Next review period | 152 px | Schedule line 152 px ("Automatic schedule"); period 127 px | 0 px spare; the inner line ellipsises without the `td` check noticing |

**Fix (layout, not the assertion).** In `ResearchOverviewTable.svelte` the columns were resized from the
measurements, with a few pixels of margin in the widest font: Status 12.5 → 14rem, Last review 7 → 8.5rem,
Earnings 8.5 → 7.5rem, Frequency 8.5 → 9rem, Next 9.5 → 10rem; Symbol 7rem and the 11rem Name floor are
unchanged. Explicit columns grow from 53 to 56rem, so the minimum table width grows from 64 to 67rem
(`RESEARCH_TABLE_MIN_WIDTH_REM`). The measured **Research Table/Cards breakpoint moves from 1056 to 1104
px**; between 1056 and 1103 px the Research view now shows Cards. No platform-specific CSS, font
download or font change; the Valuation layout and its 1120 px breakpoint are untouched.

**Test changes (stronger, not weaker).** The breakpoint constants follow the new measurement
(`BREAKPOINT = 1104`, viewport lists now 1056/1103/1104; unit test expects 1104). The readability test
gained a row in the *Research unavailable* state (the widest status label) and now also checks the
inner next-period and schedule lines for clipping. No assertion, timeout or retry was relaxed.

**Verification after the fix (local, macOS).**

- The same diagnostic with the strengthened check at 1104 px, in 4 fonts (macOS system font, DejaVu
  Sans, FreeSans, Arial/Liberation) × 3 locales (en-US, de-DE, hu-HU, the widest date): 12/12 with no
  clipped cell and no page overflow. Minimum spare room in DejaVu Sans: status 4 px, last review 5 px
  (hu-HU), earnings 8 px, frequency 5 px, next period 21 px, schedule 8 px. With the old widths, DejaVu
  Sans fails this check as on CI (negative control above).
- Targeted: `src/lib/client/researchOverview.spec.ts` 25 passed; `tests/e2e/research-overview.spec.ts`
  39 passed, 3 skipped (desktop-only measurements skipped on mobile by design).
- Full final verification: see 15.3.

The diagnostic downloaded DejaVu Sans 2.37 (`dejavu-fonts-ttf-2.37.zip`, SHA-256 `7576310b…908b0a`) and
GNU FreeFont 20120503 (`freefont-ttf-20120503.zip`, SHA-256 `7c85baf1…ae89af`) into a temporary directory
outside the repository. No upstream checksum is published for these archives, so only their use as
measurement fonts was relied on. Both were deleted afterwards, together with the diagnostic spec.

**Not resolved by this fix and still open:** whether DejaVu Sans is really the runner font (to be read
from the next run's artifact or trace if needed), and the reason for the longer E2E step on CI (191 s
against 91 s locally; with `retries: 2` the failing test ran three times, and other retries are unknown
without the log). Please supply the job summary's counts (passed, failed, flaky, skipped) for run
`49172627739` if available. This failure is **not** evidence of the intermittent E2E problems
tracked for TASK-062: it was a deterministic layout defect.

### 15.3 Final local verification after the fix

Working tree, macOS, Node.js 26.8.1, not CI mode, each command run once: `npm run test` 1,966 passed
(77 files); `npm run test:integration` 95 passed (14 files); `npm run test:e2e` (list reporter) **506
passed, 126 skipped, 0 failed** (1.4 min, first and only full run after the fix); `npm run check` 0 errors,
0 warnings; `npm run lint` clean; `npm run build` succeeded. Remote verification of the fix followed
with the corrected PR run (15.1).

## 16. Acceptance and closure

**Product Owner acceptance (2026-12-14):** GitHub Actions settings reviewed and configured; the
corrected PR run passed all six jobs; PR #1 was merged into `develop`; the post-merge run on `develop`
succeeded; the cross-platform Research layout correction and the 1104 px Research breakpoint are
accepted; **TASK-063 is accepted** and GitHub CI is operational. Status: `Done`.

**Verification policy update (Product Owner decision, same date):** the local full-suite requirement
is replaced by the CI-backed policy in [`CLAUDE.md`, Verification Policy](../../CLAUDE.md#verification-policy):
targeted local tests plus `check`, `lint` and `build`; the complete regression suite in GitHub CI,
whose jobs must all succeed before the Product Owner accepts a merge; failure-handling rules; and
three distinct completion states (local technical completion, CI verification, Product Owner
acceptance). The standard workflow is in the
[development guide](../development/development-guide.md#development-and-pull-request-workflow).
This resolves §10 and the open decision recorded in the ROADMAP.

**Closure documentation (no code, workflow, dependency or settings change):** `CLAUDE.md`,
`ARCHITECTURE.md` §15.1, `README.md` (status badge, verification overview),
`docs/development/development-guide.md`, `docs/development/agent-collaboration.md`, `docs/ROADMAP.md`,
ADR-011 (its clean-runner CI limitation marked as resolved) and this record. No tests were run for the
closure (documentation only). Prettier checked the formatted files and relative links were checked.

**Carried forward, not implemented:** TASK-062 (E2E reliability, Vite reloads, CI retry semantics),
TASK-064 (quality and security gates, coverage baseline, dependency advisories, branch protection and
required checks), TASK-065 (Cloudflare continuous deployment without Cloudflare credentials in
GitHub). The `main` triggers are still unexercised. **Next task:** TASK-053, which needs its own `Ready`
specification.
Stable check names for TASK-064: `Static Analysis`, `Unit Tests`, `Storage Integration`,
`Browser Tests`, `Build Verification`, `CI Gate`.
