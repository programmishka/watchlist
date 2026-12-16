# TASK-064 – Automated Quality and Security Gates (Revised)

**Status:** Done (Phase B commissioning complete, §10.17)  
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

---

## 10. Phase A report — local implementation complete, commissioning pending

Status stays **Ready** (§7). Date: 2026-12-14. Branch `feature/064-Automated-Quality-and-Security-Gates`,
base commit `8aac3bb`. Nothing was staged, committed or pushed.

### 10.1 Starting tree

`git status` was clean at commit `8aac3bb`. Two untracked leftovers of the reset, both invisible
to Git, were found and left in place: an empty `coverage/` directory, and an extraneous
`node_modules/@vitest/coverage-v8@4.1.11` that was not in `package.json` or the lockfile. The
proper `npm install` below made the package regular. No previous TASK-064 files existed. The
TASK-063 workflow and the TASK-062 HMR isolation were intact.

### 10.2 Changed files

| File | Change |
| --- | --- |
| `.github/workflows/ci.yml` | *Unit Tests* runs `npm run test:coverage` (once) and uploads the HTML coverage report (7 days). New jobs *Dependency Audit* and *Dependency Review* (pull requests only). The inline *CI Gate* gets two more dependencies and an explicit Dependency Review rule. Triggers, permissions, concurrency, pins, diagnostics and the other jobs are unchanged. |
| `.github/dependabot.yml` (new) | npm and GitHub Actions, weekly, `target-branch: develop`, `open-pull-requests-limit: 5`, no auto-merge |
| `package.json`, `package-lock.json` | `@vitest/coverage-v8` **4.1.11** (exact pin, matching `vitest` 4.1.11) as a dev dependency. The lockfile has additions only (the package and 15 transitive packages); no existing version changed. Script `test:coverage` (`vitest run --coverage`). |
| `vite.config.ts` | `test.coverage`: provider `v8`, include `src/**/*.{js,ts,svelte}` and `scripts/**/*.{js,mjs,ts}`, exclude `*.d.ts`, `*TestFixtures.ts` and `*TestDoubles.ts`, reporters `text` and `html`. Test discovery is unchanged. |
| `playwright.config.ts` | `failOnFlakyTests: !!process.env.CI`. Retries, workers, timeouts, projects, assertions and the HMR-off web server are unchanged. |
| `.gitignore` | `/coverage/` (also covers Prettier and ESLint, which read `.gitignore`) |
| `CLAUDE.md`, `ARCHITECTURE.md` §15.1, `README.md`, development guide, `docs/ROADMAP.md` | Targeted in-place updates. The guide got a short *Quality and security gates* subsection. TASK-066 was added to the roadmap. |

No application code, custom scripts, CodeQL workflow, secret scanner or exception mechanism was
added. The JSON coverage summary reporter was tried and dropped: its keys are absolute local paths,
and nothing consumes it.

### 10.3 Gate design and event matrix

`Dependency Review` has `if: github.event_name == 'pull_request'`. *CI Gate* (`if: always()`)
requires `success` from Static Analysis, Unit Tests, Storage Integration, Browser Tests, Build
Verification and Dependency Audit. It also requires Dependency Review to be `success` on
`pull_request` and `skipped` on any other event.

I ran the gate's `run:` block, extracted verbatim from `ci.yml`, under
`bash --noprofile --norc -eo pipefail` with injected results. That made **89 of 89 cases** behave
as expected, for each of `pull_request`, `push` and `workflow_dispatch`:

- All required jobs succeed and the review is as expected: the gate passes (the only 3 passing cases).
- Each of the six required jobs is `failure`, `cancelled`, `skipped` or missing: the gate fails.
- The review is `failure`, `cancelled` or missing: the gate fails.
- The review is `skipped` on a PR, or `success` on a non-PR event: the gate fails.
- A missing event name with the review `success` fails; with the review `skipped` it passes (non-PR rule).

The test script was temporary and has been deleted.

### 10.4 Dependency Review

`actions/dependency-review-action` **v5.0.1**, pinned to `bbc44d14a204704ccc493733616cd1e93a0321ec`,
read with `git ls-remote --tags` from the upstream tag (lightweight tag). Its `action.yml` at that
commit was checked: `runs.using: node24`, and the inputs used exist. The configuration is
`fail-on-severity: high` and `fail-on-scopes: runtime, development, unknown`. The action's default
is `runtime` only, but here development dependencies reach the Worker bundle (see `devalue` below).

- **Permissions:** workflow-level `contents: read`, which the upstream README states is sufficient.
  `comment-summary-in-pr` stays `never`, so no `pull-requests: write` is needed.
- **Forks:** the `pull_request` read-only token is enough, because the action only reads the
  dependency-graph comparison. No `pull_request_target` is used.
- **Dependency graph:** if it is disabled or the API fails, the action reports an error, so the job
  and the gate fail (fail closed). This was not observed remotely.
- **Scope:** only dependency changes in the PR are judged. The coverage package this PR adds
  brought no new advisory (§10.5), so no failure is expected from it.

### 10.5 Dependency Audit and advisory baseline (re-measured)

Command: `npm audit --audit-level=high`, exit **1** before and after the change.

- **Totals before:** 35 vulnerable packages (1 low, 18 moderate, 14 high, 2 critical).
- **Totals after:** 36. The extra entry is `@vitest/coverage-v8`, listed as moderate only because
  it depends on `vitest`, which already carried a moderate advisory.
- **Distinct advisories:** 81 at all severities, the same set before and after. **No new advisory
  was introduced.**
- **High and critical:** **27 distinct advisories (2 critical, 25 high) in 12 packages**, the same as
  the historical observation.
- **Production-only** (`--omit=dev`): 10 vulnerable packages (5 moderate, 3 high, 2 critical). npm
  classifies by manifest, which does **not** match what is deployed.

*Bundle* means the local `npm run build` server output, checked with `grep` for the package code.
This is static evidence only, not a reachability proof.

| Package | Advisories (severity) | Path | npm class | In Worker bundle | Fix |
| --- | --- | --- | --- | --- | --- |
| `cross-spawn` 7.0.6 | GHSA-ghv9-86vm-4v8m (critical); GHSA-m6qr-m48x-3xhh, GHSA-w3gc-668g-rf8f (high). All Windows-only. | `yahoo-finance2` → `@modelcontextprotocol/sdk`; `eslint` | prod and dev | not found | ≥ 7.1.1 |
| `proxy-addr` 2.0.7 | GHSA-jqcg-44mw-7w3h (critical) | `yahoo-finance2` → MCP SDK → `express` | prod | not found | ≥ 2.0.8 |
| `body-parser` 2.3.0 | GHSA-27r3-jxmh-p828 | same `express` path | prod | not found | 2.4.0 (Dependabot PR #7) |
| `@modelcontextprotocol/sdk` 1.30.0 | GHSA-22jm-h49p-29qw, GHSA-46jr-4wx8-v453, GHSA-f897-62hf-6gxq, GHSA-6qxp-vccf-f47h | `yahoo-finance2` 4.0.2 (`^1.30.0`) | prod | not found | ≥ 1.32.0, within range. `yahoo-finance2` 4.0.6 requires `^1.32.0`. npm's "fix via 3.14.3 (major)" is a downgrade and not useful. Dependabot's update job for this package failed (run `49363281242`; cause not inspected). |
| `@sveltejs/kit` 2.70.3 (direct, dev) | GHSA-3r8g-jcqq-3p5j (form data DoS in remote functions) | direct | dev | **yes** (framework runtime) | 3.5.3 is a **major** upgrade (Dependabot PR #12). The app has no `$app/server` remote functions (code search), so reachability looks unlikely. |
| `devalue` 5.9.2 | GHSA-j22f-vq7h-c4qm, GHSA-mcm9-63f2-9j32, GHSA-x5rw-q4pp-hg5g, GHSA-r9w8-h9r3-54w4 | `@sveltejs/kit`, `svelte` | dev | **yes** | 5.9.4 (Dependabot PR #6) |
| `undici` | GHSA-rfgv-xxqx-mfg5, GHSA-w293-vg96-wgc3, GHSA-xjj6-f33q-929c, GHSA-4w7w-5xrc-9h26, GHSA-2m5v-pch6-74hx, GHSA-qrxm-fqhp-jwvm | `miniflare` (`wrangler`, `@cloudflare/vitest-plugin`) | dev (local tooling) | n/a | via `@cloudflare/vitest-plugin` 1.11.3 or newer `wrangler` |
| `sharp` | GHSA-rgj7-g3m4-5g8c, GHSA-wq5f-xc86-pv6w | `miniflare` | dev | n/a | same; Dependabot PR #13 |
| `ws` | GHSA-37g9-w4hg-h9qr | `miniflare` | dev | n/a | same |
| `vite` (direct, dev) | GHSA-587h-7wmj-h5pm (`launch-editor`, Windows) | direct | dev (dev server) | n/a | 8.4.3 (Dependabot PR #11) |
| `brace-expansion` | GHSA-qhr7-859c-m2p7, GHSA-6j4f-fj2g-mc7p | tooling | dev | n/a | ≥ 5.0.11 |
| `source-map-js` | GHSA-68fv-2mgg-jv7q | tooling | dev | n/a | ≥ 1.2.2 |

npm also lists the dependents `yahoo-finance2`, `miniflare`, `wrangler` and
`@cloudflare/vitest-plugin` as affected through these packages.

**Remediation options for TASK-066** (not performed here):

1. In-range lockfile updates (`yahoo-finance2` 4.0.6, `@cloudflare/vitest-plugin` 1.11.3 or newer,
   `wrangler`, `vite` 8.4.x and transitive refreshes).
2. Review the 9 open Dependabot security PRs, #5–#13. None was merged or closed here.
3. Assess `@sveltejs/kit` 3 as a separate breaking upgrade.
4. Re-audit afterwards.

Until then *Dependency Audit*, and therefore *CI Gate*, fails on every run, including the TASK-064
PR itself. This is intended (§7) and must not be hidden.

### 10.6 Coverage baseline (unit and application suite only)

Command: `npm run test:coverage`. Result: 79 test files, 2050 tests passed, exit 0. Test discovery
is unchanged from `npm run test`.

| Metric | Covered / total | % | Historical observation |
| --- | --- | --- | --- |
| Statements | 2802 / 4088 | **68.54** | 69.79 |
| Branches | 2145 / 3031 | **70.76** | 71.51 |
| Functions | 628 / 887 | **70.80** | 72.12 |
| Lines | 2740 / 3916 | **69.96** | 71.19 |

The historical figures came from an earlier configuration whose scope is not recorded, so they are
not directly comparable. This configuration counts every production module, including
`scripts/*.mjs`, and excludes only `*.d.ts` and the two test-support modules.

By area (statements, branches, functions, lines in %):

- **Server domain:** `server/domain` 100 / 97.6 / 100 / 100.
- **Application services:** `server/watchlist` 98.8 / 95.8 / 100 / 98.7, `server/research`
  98.0 / 97.1 / 100 / 97.9, and `server/investment-allocation` and `server/target-price` 100.
- **Infrastructure:** `server/persistence` 94.9 / 91.5 / 100 / 94.9, `server/market-data` 100,
  `server/exchange-rates` 95.2 / 100 / 91.7 / 95.0, `server/auth` 76.7 / 75 / 83.3 / 76.7,
  `server/api` 99.6 / 96.6 / 100 / 99.5.
- **Shared and client:** `lib/shared` 98.4 / 96.4 / 100 / 98.3, `lib/client`
  94.4 / 90.4 / 95.3 / 94.6.
- **Frontend components:** `lib/components` (Svelte) 0, because the node unit runtime does not
  render them; the Playwright suite covers them.
- **Storage Worker:** `src/research-store` 22.8 / 29.1 / 18.6 / 23.1; the workerd integration suite
  covers it.
- **Scripts:** `scripts` 19.6 / 30.9 / 10.5 / 21.1.

The HTML report (about 3.7 MB) was checked: it contains no absolute local paths and no personal
data. Combined unit, integration and E2E coverage is **not** measured.

### 10.7 Flaky-test gate

Playwright 1.62.1 supports `failOnFlakyTests` (checked in `types/test.d.ts`). I ran a temporary
fixture spec (deleted afterwards) with `--project=chromium-desktop`, using the real configuration
and its HMR-off web server:

| Case | Environment | Outcome | Exit |
| --- | --- | --- | --- |
| Clean | `CI=1` | 1 passed | 0 |
| Fails on attempt 1, passes on retry #1 | `CI=1` (config retries 2) | 1 flaky | **1** |
| Always fails | `CI=1` | 1 failed | 1 |
| Fails first, passes on retry | local (no `CI`), `--retries=2` | 1 flaky | 0 (local behaviour unchanged) |

In CI the test step pipes through `tee` under `pipefail`, so exit 1 fails the job. The existing
diagnostics upload condition (`failure()`) still fires.

Real targeted spec: `CI=1 npx playwright test tests/e2e/watchlist-tabs.spec.ts` gave 31 passed and
5 skipped (the existing project-specific skips), exit 0.

### 10.8 Workflow validation

**actionlint:** not installed locally. Version 1.7.12 (official release `darwin_arm64`, SHA-256
checked against the release's `checksums.txt`) was run from a temporary directory that was then
deleted; it adds no repository dependency. `actionlint .github/workflows/ci.yml` found **0 errors**.
Its shellcheck integration was skipped because shellcheck is not installed.

**Other checks:**

- `dependabot.yml` keys were checked against the documented schema. Its YAML syntax is parsed by
  `prettier --check` in `npm run lint`.
- Unchanged properties: full-SHA pins, `permissions: contents: read`, `persist-credentials: false`,
  `pull_request` only, no path filters, no `continue-on-error`, no secrets.

### 10.9 Local checks

| Command | Result |
| --- | --- |
| `npm install --save-dev --save-exact @vitest/coverage-v8@4.1.11` | Added 16 lockfile entries (the coverage package and its 15 transitive dependencies) |
| `npm run test:coverage` (run twice: before and after removing the JSON reporter, to verify the final configuration) | 79 files, 2050 tests passed, exit 0 |
| `npm audit --audit-level=high` | exit 1: 27 high/critical advisories (expected, §10.5) |
| Gate matrix (§10.3) | 89 / 89 as expected |
| Flaky controls (§10.7), `watchlist-tabs.spec.ts` under `CI=1` | as tabled |
| actionlint 1.7.12 | 0 errors |
| `npm run check` | 0 errors, 0 warnings |
| `npm run lint` | passed |
| `npm run build` | passed |

Not run locally: the complete Playwright suite, `npm run test:integration` (the integration
configuration is unchanged) and the complete unit suite separately (coverage already ran it).
**Pending in CI:** every job on GitHub, including the first real *Dependency Review*.

### 10.10 Native security capabilities

| Capability | Owner-reported | Observed (public, unauthenticated GitHub metadata, 2026-12-14) | Unverified |
| --- | --- | --- | --- |
| Dependency graph | enabled | Implied by Dependabot security updates | Settings page |
| Dependabot alerts and security updates | enabled | Dynamic workflow *Dependabot Updates*; 10 update jobs on `develop` (9 succeeded, 1 failed: `@modelcontextprotocol/sdk`); 9 open PRs #5–#13 into `develop` | Alert list (requires authentication) |
| Secret scanning, push protection | enabled | Not observable without authentication | Everything: settings and any alerts |
| CodeQL default setup | configuration dialog redirected to a runner-information page | Dynamic workflow *CodeQL* (`dynamic/github-code-scanning/codeql`) is active. Run `49382248116` ("CodeQL Setup", 2026-12-14 20:14 UTC, `develop` at `b613fe3`) succeeded with `Analyze (javascript-typescript)` and `Analyze (actions)`. | Whether the setup is saved as intended (languages, query suite, schedule); code-scanning alert results |

The public run metadata suggests that Default Setup was in fact activated and completed an initial
analysis despite the dialog behaviour. The Product Owner should confirm this in Settings → *Code
security* and the Security tab. No CodeQL workflow file was created. If Default Setup turns out to
be unusable, the fallback is a minimal official advanced-setup workflow, proposed separately and not
implemented.

### 10.11 Secret-history findings (carried forward, unresolved)

The earlier full-history generic scan (Gitleaks) reported two `generic-api-key` findings, recorded
in §2. They stay **unresolved follow-up evidence**. Per §2, one is a UUID-like value whose
provenance the Product Owner must confirm, and the other was reported as a prose false positive.

No rescan was made, no values are recorded here, no history was rewritten and no suppression was
added. Native secret scanning matches known provider patterns and does not replace a generic
full-history scan.

### 10.12 Deviations and open points for the Product Owner

1. **Merge sequencing.** With 27 advisories open, *CI Gate* fails on the TASK-064 PR, so it cannot
   be merged under the "all checks green" rule until TASK-066 lands. The Product Owner decides the
   order, for example TASK-066 on a branch on top of this one, or an explicit risk decision.
2. **Dependency Review scope.** All scopes are blocking, which is stricter than the action's
   `runtime` default. The reason is that development-classified packages reach the Worker bundle.
3. **Dependabot.** Version updates may open up to 5 npm and 5 Actions PRs per week in addition to
   the 9 existing security PRs. The exact `NODE_VERSION` is not covered by Dependabot.
4. **Two extra moves beyond the change budget:** the temporary actionlint download (outside the
   repository) and the read-only public GitHub API queries used for §10.10.
5. **UUID provenance** of the historical secret finding needs the owner's confirmation (§10.11).

### 10.13 Phase B checklist (Product Owner)

1. Commit, push, and open a PR into `develop`.
2. Record from the run: run URL, the 8 jobs, the *Dependency Review* summary, the coverage artifact
   and the expected *Dependency Audit* failure.
3. Confirm the CodeQL and secret-scanning state separately (§10.10).
4. Resolve TASK-066 or record an explicit risk decision.
5. After green PR and post-merge runs, ask for the exact branch-rule instructions. Only `CI Gate` is
   suitable as the required check from this workflow, because it runs for every event.

### 10.14 First remote run and remediation status (recorded by TASK-066)

- **First PR run:** PR #14 into `develop`, workflow *CI* run `49400119606` (2026-12-14, head
  `c096c1e`; Product Owner screenshots, confirmed from public run metadata). Static Analysis, Unit
  Tests, Storage Integration, Browser Tests, Build Verification and **Dependency Review** succeeded.
  **Dependency Audit failed as expected**, reporting 36 vulnerable packages (1 low, 19 moderate, 14 high,
  2 critical), and therefore **CI Gate failed**. The dynamic CodeQL run for the PR (`49400111334`) also succeeded. This failed audit is the
  historical baseline of §10.5 and stays recorded.
- **Remediation (TASK-066, local, not yet pushed):** 26 of the 27 high and critical advisories are
  resolved with targeted compatible updates. The remaining one, GHSA-3r8g-jcqq-3p5j in `@sveltejs/kit`,
  is fixed only by the SvelteKit 3 major migration, which needs a Product Owner decision (roadmap
  D-066; [TASK-066 record §10.8](066-dependency-security-remediation.md#108-blocker-and-options-for-the-product-owner)).
  Until then, *Dependency Audit* and *CI Gate* keep failing, and Phase B step 4 stays open.
- **Resolution (TASK-067, local, not yet pushed; 2026-12-15):** the Product Owner approved the migration
  (D-066 resolved). With `@sveltejs/kit` 3.1.1 and `@sveltejs/adapter-cloudflare` 8.0.2,
  `npm audit --audit-level=high` exits 0 locally (17 moderate packages remain, none new;
  [TASK-067 record](067-sveltekit-3-cloudflare-adapter-migration.md)). *Dependency Audit*, *Dependency
  Review* and *CI Gate* are expected to pass in the next PR run; this is unverified until the Product
  Owner pushes. Phase B step 4 is therefore satisfied locally; the remaining Phase B steps are unchanged.

### 10.15 Dependabot version updates removed (Product Owner decision, 2026-12-15)

The Product Owner configured native Dependabot alerts, security updates and grouped security updates
in the repository settings and decided that scheduled version-update PRs are not required. Routine
dependency updates are coordinated manually when necessary. `.github/dependabot.yml` (§10.2) was
therefore deleted. This changes the §3 Dependabot item (and the expected-files list in §5) of this specification by explicit Product Owner
instruction. The §10.12 note about the extra version-update PRs no longer applies.

Unchanged: the *Dependency Audit* and *Dependency Review* jobs, *CI Gate* and the rest of
`.github/workflows/ci.yml`. No replacement script or configuration file was added, and no GitHub
setting was changed by the agent. The existing Dependabot PRs #5–#13 are security updates and are
not affected by the deletion.

### 10.16 Post-merge flaky Browser Test (2026-12-15)

- **Report (Product Owner):** the post-merge `develop` run of the merged TASK-064/066/067 pull request
  passed every applicable job, including *Dependency Audit*, except *Browser Tests*, which
  `failOnFlakyTests` failed (§10.7), and therefore *CI Gate*. The flaky test was
  `watchlist-management.spec.ts` "the watchlist-name input has maxlength=50 …" (TASK-038).
  Its first attempt failed at `expect(createCalls.calls).toEqual(['A'.repeat(50)])` with
  `Received: []`, and a retry passed. The agent could not read the CI logs (no GitHub CLI here). A
  trace exists only for the passing retry (`trace: on-first-retry`).
- **Root cause (test defect, not an application defect):** the recorder array is filled by the
  Playwright route handler in the test process. `click()` resolves when the browser has dispatched the
  click and does not wait for the request it starts. The app sends the POST synchronously in the
  submit handler, since the form only renders after the initial load and the button is enabled only
  for a non-empty bound name. The intercepted request then reaches the Node handler asynchronously, so
  a synchronous assertion right after the click races that handoff.
- **Reproduction:** in a temporary spec (deleted), an extra route registered last delayed the
  handoff by 200 ms. The original assertion then failed with exactly `Received: []`, and the
  corrected assertion passed. Throttling the renderer CPU 50× did not reproduce it, which is
  consistent with the race lying in the interception handoff and not in the page.
- **Correction:** `watchlist-management.spec.ts` now uses
  `await expect.poll(() => recorder.calls)` with unchanged matchers (`toEqual([...])`,
  `toHaveLength(1)`). That is the suite's existing pattern (`research-indicators`, `research-drawer`).
  It is applied at the failing assertion and at the five other sites in the same spec with the same
  defect: the create tests (2) and the confirmed-delete tests (3). Request count and payload are
  unchanged. There are no sleeps, timeout or retry changes, or application changes, and
  `failOnFlakyTests` stays on.
  Not changed:
  - assertions of zero calls;
  - an assertion that follows an awaited UI state which can only appear after the request was handled.
- **Extension (approved by the Product Owner, 2026-12-15):** the same correction was applied to 17
  assertions in four more specs, each checked individually. Each one asserts an exact list, follows
  its triggering click with nothing awaited in between, and reads a shared mock recorder:
  - `stock-management.spec.ts` (10): add-stock and remove-stock calls;
  - `investment-allocation.spec.ts` (4): three allocation calls, one create call;
  - `watchlist-tabs.spec.ts` (2): selections from the overflow menu;
  - `stock-cards.spec.ts` (1): a remove call.

  That makes 23 polled assertions in five specs. Zero-call assertions stay synchronous.
- **Duplicates stay detected:** every recorder only ever grows, so once an extra request is recorded,
  the exact matcher can never pass again. The poll checks immediately at the point of the old
  assertion and then until the normal `expect` timeout. It therefore rejects every duplicate the
  synchronous check would have rejected, plus any that arrive while it is still waiting.
- **Local verification (Node 24.24.0):**
  - `CI=1 npx playwright test tests/e2e/watchlist-management.spec.ts`: 32 passed, 2 skipped (the
    existing project-specific skips), exit 0.
  - The four extended specs, run once with `CI=1`: 155 passed, 37 skipped (existing skips), 0 flaky,
    exit 0.
  - `npm run lint`, `npm run check` (0 errors, 0 warnings) and `npm run build` passed. Prettier
    re-wrapped three multi-line assertions in `investment-allocation.spec.ts`; layout only.

  Full regression is left to GitHub CI. TASK-064 stays **Ready** until remote verification succeeds.

### 10.17 Phase B commissioning (Product Owner confirmation, 2026-12-16)

Status: **Done**. The evidence below is the Product Owner's confirmation. The agent did not observe
the runs or settings itself, and no run identifiers were supplied for this record.

- **CI:** PR and post-merge `develop` CI verification succeeded, with every applicable job green
  (*Dependency Review* runs on the PR only). That includes *Dependency Audit*, *Browser Tests* with
  `failOnFlakyTests`, and *CI Gate*. The §10.16 correction reached `develop` with PR #18 (Git
  history).
- **Branch ruleset:** active enforcement, targeting `develop` and `main` explicitly, with no bypass
  actors. A direct push was rejected, which verified three rules:
  - changes must be made through a pull request;
  - the required status check `CI Gate` is expected;
  - code scanning requires CodeQL results.

  No second reviewer is required (sole contributor).
- **Native security settings:** dependency graph, Dependabot alerts, security updates and grouped
  security updates (no `.github/dependabot.yml`, §10.15), secret scanning, push protection and CodeQL
  default setup are configured. Copilot Autofix stays disabled. Code scanning results now gate merges
  through the ruleset, which resolves the open CodeQL question of §10.10.
- **Pending (not yet verified):**
  - a successful merge under the newly activated ruleset. It is verified with the next regular PR
    into `develop`;
  - the `main` triggers and the ruleset on `main`. They are verified with the next normal release
    PR into `main`; no merge into `main` is made solely for testing.
- **Not reported:** whether the ruleset also restricts deletion and force pushes was not part of the
  reported verification.
- **Unchanged:** the two historical `generic-api-key` findings stay unresolved follow-up evidence
  (§10.11).
- **Phase A note:** the stale Node.js minimum in a `ci.yml` comment (22.13, raised to 22.17 by
  TASK-067) was corrected. This is a comment-only change; the workflow behaviour is unchanged.
