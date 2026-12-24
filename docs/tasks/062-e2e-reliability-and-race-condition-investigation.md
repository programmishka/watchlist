# TASK-062 — E2E Reliability and Race Condition Investigation

**Status:** Done  
**Prerequisites:** TASK-053 accepted after CI; TASK-063 operational  
**Type:** Investigation, controlled experiments and evidence-based remediation

## 1. Objective

Determine whether the intermittent local E2E failures and extended verification times originate in Playwright itself, the application, the Vite/SvelteKit development runtime, the local environment, or interactions between these layers. Improve reliability and execution efficiency only where supported by evidence. Do not assume that Playwright must be replaced or that the application is free of races.

GitHub CI has so far shown no conspicuous long-running tests attributable to retries, according to the Product Owner. This is an observation, not proof of zero intermittent failures. Preserve the successful CI infrastructure and the full regression coverage.

## 2. Required reading and baseline

Read CLAUDE.md, ARCHITECTURE.md, docs/ROADMAP.md, the development guide, ADR-011, the CI workflow, Playwright configuration, test fixtures and relevant task records (049–053, 051 follow-up, 063). Inspect actual scripts and installed versions rather than relying on historical descriptions. Record the current commit, working-tree state, Node/npm, Playwright/browser, Vite/SvelteKit/workerd versions, OS, CPU/memory, worker count, retry settings, server lifecycle, and relevant environment differences. Do not modify or discard unrelated working-tree changes.

Use the existing records to build a failure inventory:

| Observation | Evidence / initial hypothesis |
|---|---|
| Disabled Add stock button (049) | Unresolved; initialization or busy state possible |
| Stock Cards failures (050) | Unresolved |
| Request-count race (051) | Previously diagnosed and fixed; preserve regression coverage |
| ERR_EMPTY_RESPONSE / execution context destroyed / missing allocation | Unresolved; navigation or server lifecycle possible |
| Sorting clicks not reflected (051 follow-up) | Unresolved; parallel load, hydration or reload possible |
| High host load during fiscal-year addendum | Environmental hypothesis, not proven |
| Mid-test page reloads (052) | Traces and Vite log show generated files changing; writer unknown |
| Single-spec reload of .svelte-kit/generated/client/nodes/1.js (063) | Observed even without other intentional verification commands; clean clone run had none |
| Extra summary request (053) | Passed isolated rerun; reload hypothesis not confirmed |
| Linux Research table clipping (063) | Diagnosed layout regression, fixed; not a flaky-test example |

## 3. Investigation boundaries

- Use synthetic fixtures, local storage and mocked browser API traffic only. No production data, credentials, deployment or remote resource changes.
- Public CI run metadata may be read without authentication. Request specific sanitized logs or traces from the Product Owner if unavailable; never infer their contents.
- No new paid service, test framework migration, browser matrix reduction, or broad application refactoring without separate approval.
- Do not raise timeouts, increase retries, weaken assertions, hide failures, or skip meaningful tests to obtain a green result.
- TASK-062 is exempt from the ordinary local full-suite execution limit only for justified, bounded experiments. This exemption does not authorize unlimited reruns.

## 4. Hypotheses to test

Evaluate separately:

1. Playwright runner/browser defects, worker scheduling, retries, fixture isolation, locator semantics and test readiness.
2. Vite HMR/full reloads and SvelteKit generated-file rewrites, including startup, file watching, sync/type generation, editor or background processes and concurrent server instances.
3. Application races: hydration, event handlers, busy guards, workspace initialization, stale responses, sorting and responsive switching.
4. Local environment: macOS file watching, CPU/memory pressure, filesystem behavior, Node version differences (local versus pinned CI), ports and orphan processes.
5. CI differences: clean checkout, Linux, isolated jobs, cache, worker count and retries. A green run with retries is not equivalent to a first-attempt pass.

## 5. Instrumentation and reproducibility

Capture traces for selected failing and passing attempts, browser console/page errors, navigation events, request counts, Vite server logs and timestamps of relevant file writes. Correlate timestamps to distinguish reloads from deliberate navigation and browser crashes. Where feasible identify the process writing generated files using appropriate local process/file monitoring; do not claim attribution based on timestamps alone. Use lightweight instrumentation and note any observer effect.

Record the exact command, configuration, seed/fixture, viewport, project, concurrency, attempt count, elapsed time and result. Keep diagnostic files outside watched source paths. Avoid logging tokens, personal paths where unnecessary, author emails, real research data or raw sensitive payloads. Do not terminate unrelated processes.

## 6. Controlled experiment matrix

Start with a small representative set: watchlist-sorting, watchlist-filtering, investment-allocation, stock-cards, research-indicators and research-overview/history as relevant. Select specific cases from the inventory. Keep code, fixtures, browser and viewport fixed when changing one variable.

| Experiment | Comparison |
|---|---|
| Baseline | Existing dev:valuation E2E server and existing configuration |
| Clean checkout | Current working tree versus isolated clean checkout of equivalent source |
| Runtime | Local Node version versus pinned CI Node version, if available |
| Parallelism | One worker versus normal configured workers; higher load only if safe and justified |
| Server mode | Vite dev versus once-built application served by a compatible preview runtime |
| Generated-file control | Observe idle server and normal tests; deliberately trigger a benign generated-file rewrite in an isolated copy to establish a positive control if safe |
| Retry visibility | First-attempt results with diagnostic retries disabled versus existing CI retry behavior |

Use a bounded initial sample (e.g. 3–5 repetitions per selected condition); expand only where it materially distinguishes hypotheses. Do not run a full factorial matrix or repeatedly execute the entire suite. Report sample sizes and failures, not just percentages. A non-reproduction is inconclusive, not proof of absence. Stop experiments under abnormal host load or if resource consumption becomes excessive.

## 7. Built-preview feasibility

Investigate whether the existing browser tests can run against an immutable production build, without HMR or generated-file rewrites during execution. Build once per experiment, then start the server; do not build concurrently with browser tests in the same workspace.

Inspect authentication and route mocking, SSR/hydration, local bindings, generated types, asset serving, server readiness, port ownership and teardown. Determine whether preview:valuation or another existing local runtime is suitable. Preserve test meaning and production-like behavior; no production authentication bypass, no real external API calls, and no new privileged credentials. Verify that mocked HTTP routes still intercept the intended requests and that tests exercise actual UI behavior rather than a different application.

Compare reliability, startup cost, test execution time and total elapsed time. If preview is incompatible, document why. Do not switch CI or local defaults solely because preview appears theoretically more stable.

## 8. CI evidence and retry policy

Review available recent develop and PR runs, including TASK-063 and TASK-053 where available. Record job durations, first-attempt failures, flaky counts, retry costs and artifacts when accessible. Distinguish public metadata, Product Owner observations and verified logs. Do not trigger remote runs or change settings.

Assess whether existing CI retries (reported as two) mask relevant failures. Recommend whether to retain retries, report flaky tests separately or make flaky results fail the future quality gate. Do not activate a stricter merge gate as part of this task; coordinate with TASK-064. Do not optimize healthy CI merely to match local timing.

## 9. Remediation and decision criteria

For each finding classify: confirmed application defect, confirmed test defect, confirmed runtime/environment issue, plausible hypothesis, or unresolved. Provide a reproducible case and causal evidence where possible.

Implement narrow local fixes for confirmed defects when compatible with the accepted architecture. Examples include deterministic readiness checks, fixture isolation, server lifecycle correction or preventing unwanted file regeneration. Preserve all meaningful assertions and test coverage. If a built-preview switch is demonstrated to preserve semantics and materially improve reliability, propose the exact configuration and migration implications; implement locally only if the change is narrow, reversible and justified. Any broader runtime/framework change or CI workflow change requires Product Owner review before implementation.

If Playwright itself is implicated, identify the specific version/component and reproduce with a minimal test independent of the application where practical. Compare an appropriate supported version only in an isolated experiment; do not update dependencies without approval. If evidence instead implicates Vite or the application, say so explicitly. Retaining Playwright unchanged is an acceptable outcome.

## 10. Verification and execution budget

Follow the CI-backed policy in CLAUDE.md. Use targeted tests for diagnosis. Timebox initial investigation to approximately two hours of active work; report progress and request approval before materially extending it. Keep a run ledger and avoid repeated successful full suites. After any accepted local fix, run relevant regression tests, npm run check, npm run lint and npm run build. A single full local E2E comparison may be justified for a server/runtime change; further full runs require a specific experimental rationale and should be bounded. Full regression remains GitHub CI responsibility after the Product Owner pushes.

For documentation-only outcomes, no full suite is required. Never report pending CI as passed.

## 11. Deliverables

Create docs/development/e2e-reliability-investigation.md (or an equivalent existing appropriate location) containing:

- failure inventory and evidence provenance;
- environment baseline, experiment matrix and run ledger;
- confirmed causes versus unresolved hypotheses;
- before/after timings, attempt counts and failure signatures;
- assessment of Playwright, dev server, preview and local/CI differences;
- any fixes, regression tests and remaining limitations;
- recommendation for local E2E execution, CI runtime and retry/quality-gate policy;
- reproducible commands and safe cleanup instructions.

Update existing development/architecture documentation in place only where authoritative behavior changes. Update ROADMAP.md and carry forward unresolved security/quality gate decisions to TASK-064 and architectural findings to TASK-057. Keep historical task records intact. Record TASK-053 acceptance only if explicitly confirmed by the Product Owner; do not infer it from technical completion.

## 12. Acceptance criteria

1. Investigation is hypothesis-driven and does not presume Playwright is responsible.
2. Observed reloads and historical failure signatures are examined with traceable evidence.
3. Local versus CI and dev versus built-preview comparisons are documented, or blockers explicitly explained.
4. No meaningful test coverage or assertions are weakened; no retry/timeout inflation.
5. Any implemented fix has targeted regression evidence and preserves Valuation and Research behavior.
6. Recommendations distinguish first-attempt reliability from retry-assisted success and total runtime from test execution time.
7. Remaining uncertainties are explicit; no claim that flakiness is eliminated based on a small successful sample.
8. Documentation and roadmap are consistent with actual implementation.
9. No unauthorized Git, GitHub or Cloudflare operations occur.

## 13. Completion report and stop condition

Provide a concise report with verdict **CONFIRMED CAUSE / PARTIAL DIAGNOSIS / INCONCLUSIVE**, separate from technical task status. Multiple causes may coexist. List files changed, experiments and sample sizes, timing comparisons, fixes, local verification, pending CI, unresolved risks and decisions requiring approval. If evidence is insufficient, stop with the next most informative experiment rather than testing until green.

Mark Done only when the agreed investigation and applicable local verification are complete; if a required experiment remains blocked, retain Ready and explain the blocker. Product Owner acceptance and CI verification remain separate.

Do not stage, commit, push, merge, change GitHub settings, deploy or begin TASK-064. The Product Owner controls the subsequent PR and release decisions.

## 14. Completion report

**Verdict: CONFIRMED CAUSE** (one cause for the mid-test reload family; `ERR_EMPTY_RESPONSE` remains
unresolved). **Task status:** `Done` = local technical completion. GitHub CI has not run on this change,
and Product Owner acceptance is not claimed. Full evidence, run ledger and reproduction:
[`docs/development/e2e-reliability-investigation.md`](../development/e2e-reliability-investigation.md).

### Finding

The intermittent local E2E failures were full page reloads that the Vite dev server pushed into pages
under test. Three links had to coincide:

1. SvelteKit rewrites every `.svelte-kit/generated/*` file about 1 s after each dev-server start.
2. In the checkout under `~/Documents`, a process outside the test's Node processes changes only the
   metadata of those files 6–52 s later (xattr and BSD `hidden` flag; content, mtime and inode
   unchanged). The process is not attributed; the iCloud Drive / File Provider stack is a plausible
   hypothesis.
3. Vite's bundled chokidar classifies that macOS event as a change, and Vite full-reloads every page
   (`[vite] (client) page reload .svelte-kit/generated/client/nodes/1.js`).

An identical copy outside `~/Documents` showed no metadata events, no reload and no failure (5 runs).
The mechanism was proven with a positive control. Every natural failure in the affected checkout (5 in
2 of 5 baseline runs) belonged to a test running during a logged reload burst. Fault injection
reproduced the historical signatures: lost allocation `Allocated savings: €997`, sort reverted, drawer
state lost, `Execution context was destroyed`, extra summaries requests, 30 s timeouts. Playwright is
not implicated. No application race was found; that is not proven absent. High load alone caused no
failure.

### Fix and files changed

| File | Change |
| --- | --- |
| `vite.config.ts` | `server.hmr` is `false` when `E2E_DISABLE_HMR=1`; otherwise Vite's default |
| `playwright.config.ts` | `webServer.env: { E2E_DISABLE_HMR: '1' }` for the server Playwright starts |
| `docs/development/e2e-reliability-investigation.md` | New evidence report (deliverable §11) |
| `docs/development/development-guide.md` | macOS checkout-location prerequisite; HMR-off test server; CI diagnostics text |
| `ARCHITECTURE.md` (*Testability*) | The E2E server runs with HMR disabled |
| `docs/ROADMAP.md`, `docs/README.md` | Status and carry-forwards (TASK-053, 062, 064, 057); documentation map |

No test, assertion, timeout, retry, worker count, skip rule, CI workflow or dependency was changed.

### Experiments (sample sizes)

23 bounded Playwright runs, including 1 full suite. Plus 4 positive controls, 3 idle observations and
2 builds, all with mocked `/api/*` and synthetic fixtures.

| Condition | Runs | Failed runs (tests) |
| --- | --- | --- |
| Dev server baseline, `~/Documents` checkout | 6 | 2 (5); each failure inside a reload burst |
| Same specs, copy outside `~/Documents` | 5 | 0 |
| HMR off, `~/Documents` checkout (natural trigger present in every run) | 3 + 1 full suite | 0 |
| Built preview, `~/Documents` checkout | 4 | 0 |
| Fault injection without / with the fix | 3 / 1 | 3 with first-attempt failures (7; 3 with one worker; 1 that passed on retry, exit code 0) / 0 |

Timings for the 8-spec set: dev server 53–66 s, HMR off 65–67 s (no speed-up), built preview 27–28 s
plus a 5 s build. CI's *Browser Tests* step took 151–224 s with 0 flaky tests in all 6 green runs
(public metadata). Not performed: a local Node 24 comparison (not installed; Node was constant across
the decisive comparison and is not needed to explain it), and a copy inside `~/Documents` (it would
have synchronised to the owner's iCloud).

### Local verification

- `npm run check`: 0 errors, 0 warnings.
- `npm run lint`: clean.
- `npm run build`: succeeded.
- Targeted Vitest (`src/bootstrap.spec.ts`, `scripts/dev.spec.ts`): 6 passed, confirming the changed
  configuration still loads under Vitest.
- E2E with the fix: one full suite in the affected checkout, **549 passed, 129 skipped, 0 failed, no
  reload**; the 8-spec set under fault injection, 274 passed, 0 failed.

**Pending in GitHub CI:** all six jobs and the CI Gate, after the Product Owner's push.

### Unresolved risks and decisions for the Product Owner

1. Accept the HMR-off E2E server configuration. It changes the runtime of the existing E2E server, not
   the CI workflow, and is reverted by removing the two settings.
2. Optionally move the local checkout out of iCloud-synced folders. This also stops spontaneous reloads
   during manual `npm run dev` use, which the fix does not cover.
3. Retry and flaky-gate policy for TASK-064: keep `retries: 2`, fail on flaky results.
4. For TASK-057: `ERR_EMPTY_RESPONSE`, the ADR-011 worker-pin rationale, and the optional built-preview
   runtime.
5. A manually started dev server reused by Playwright keeps HMR (documented).
6. TASK-053's acceptance was recorded from this specification's prerequisites line ("TASK-053 accepted
   after CI"), following the project's convention for prerequisite statements. Please correct it if
   that line was not meant as acceptance.

No Git, GitHub (beyond unauthenticated reads of public run metadata), Cloudflare or remote operation
was performed. TASK-064 was not started.

### CI verification and acceptance (2026-12-16)

The Product Owner confirmed that GitHub CI passed and accepted TASK-062, including the HMR-off E2E
server configuration (item 1). Item 3 was realized by TASK-064 (`failOnFlakyTests` under CI). Items 2
and 4 remain as recorded: item 2 is a recommendation only, and item 4 is carried forward to TASK-057.
