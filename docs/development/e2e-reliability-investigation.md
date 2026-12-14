# E2E reliability and race condition investigation (TASK-062)

**Kind:** evidence report (TASK-062, 2026-12-14). The rules that follow from it live in their
authoritative homes: the [development guide](development-guide.md#browser-tests-playwright)
(how to run browser tests), [`ARCHITECTURE.md`, *Testability*](../../ARCHITECTURE.md#151-testability) and the
[roadmap](../ROADMAP.md) (carried-forward decisions). Task scope and completion report: the
[TASK-062 record](../tasks/062-e2e-reliability-and-race-condition-investigation.md).

**Verdict: CONFIRMED CAUSE** for the family of intermittent local E2E failures caused by mid-test page
reloads (destroyed execution contexts, lost UI state, extra requests, timeouts). **Not reproduced and
still unresolved:** `net::ERR_EMPTY_RESPONSE`. Playwright is not implicated and stays unchanged.

## 1. Summary

The intermittent local failures were not application races and not Playwright defects. They were full
page reloads pushed by the Vite dev server into pages under test. Three links had to coincide:

1. **SvelteKit rewrites its generated files on every dev-server start.** `write_if_changed`
   (`@sveltejs/kit/src/core/sync/utils.js`) compares against an in-memory cache that is empty in a
   new process, so `vite dev` rewrites every file under `.svelte-kit/generated/` about 1 s after it
   starts, with identical content (only `server/internal.js` changes).
2. **On this macOS host, something outside the test's Node processes then changes the metadata of
   those files** 6 to 52 s later: a transient `com.apple.decmpfs` attribute and APFS clone events, then
   an extended-attribute change that leaves content, mtime and inode unchanged. The files end up with
   the BSD `hidden` flag. This happens only in the checkout under `~/Documents`. An identical copy under
   `/tmp` showed none of it. Which process does it was **not attributed** (kernel-level tracing needs
   root). The pattern (every item under a dot-directory or with a dot name gets `hidden`; `~/Documents`
   carries iCloud Drive File Provider attributes; `bird` and `fileproviderd` were busy) points to the
   macOS iCloud Drive / File Provider stack. That is a plausible hypothesis, not a finding.
3. **Vite treats a metadata-only macOS event as a file change and full-reloads every connected page.**
   Vite 8.2.2 bundles chokidar 3 with `fsevents`. Any FSEvents flag that is not *removed*, *renamed*,
   *created*, *modified*, *root changed* or *cloned* is classified as `modified`, which chokidar emits
   as `change`. `nodes/*.js`, `app.js`, `matchers.js` and `root.js` are client modules without an HMR
   boundary, so Vite logs `[vite] (client) page reload .svelte-kit/generated/client/nodes/1.js` (the
   TASK-063 message) and every open page reloads (the second `[vite] connecting…` in the TASK-052
   traces). When the coalesced flags happen to include `ItemCloned`, chokidar drops the event. That is
   why the reload appears in some runs and not in others.

A reload resets everything held in page memory. Depending on what each running test was doing at
that moment (up to four, one per worker), it fails with one of the historical signatures (§4).

**Fix (implemented, narrow):** the dev server that Playwright starts runs with `server.hmr: false`
(`E2E_DISABLE_HMR=1` in `playwright.config.ts` → `vite.config.ts`). The watcher still invalidates
changed modules, but nothing is pushed into pages under test. With the fix, the natural trigger
occurred in all four instrumented runs in the affected checkout and caused no reload and no failure.
Under deterministic fault injection the fix turned 7 failures into 0 (§8).

## 2. Evidence provenance

| Source | Used for | Status |
| --- | --- | --- |
| Instrumented local runs of this task (§6 ledger), raw logs kept outside the repository | All findings marked *measured* | Verified by the agent |
| Source of the installed packages (`@sveltejs/kit` 2.70.3, `vite` 8.2.2 with bundled chokidar, `fsevents` 2.3.3, Playwright 1.62.1) | Mechanism statements | Read by the agent |
| Task records 049–053, 051 follow-up, 063 | Failure inventory (§4) | Historical; not re-verified unless stated |
| GitHub REST API, unauthenticated: workflow runs, jobs, steps, artifact counts | CI evidence (§10) | Public metadata; job logs and job summaries need admin access and were **not** read |
| Product Owner | "No conspicuous long-running CI tests attributable to retries" | Observation, consistent with the metadata |

## 3. Environment baseline

| Item | Value |
| --- | --- |
| Commit, working tree | `47ab304` (TASK-062 created), clean at the start |
| OS, hardware | macOS 26.6.2 (25G83), Apple M1 Pro, 8 cores, 16 GiB |
| Node.js, npm (local) | 26.8.1 (Homebrew), 11.19.0. CI pins 24.24.0; no Node 24 is installed locally |
| Playwright | `@playwright/test` 1.62.1, bundled Chromium |
| Vite, SvelteKit, Svelte, plugin | `vite` 8.2.2 (bundled chokidar 3.x, `fsevents` 2.3.3), `@sveltejs/kit` 2.70.3, `svelte` 5.57.0, `@sveltejs/vite-plugin-svelte` 7.3.0 |
| Wrangler, `workerd` | `wrangler` 4.128.0 with `workerd` 1.20260831.1 (the integration plugin has its own 1.20261129.1) |
| Playwright configuration | 2 projects (desktop 1280 × 900, mobile 375 × 812), `fullyParallel`, **4 workers**, retries **0 locally / 2 under `CI`**, trace `on-first-retry`, web server `npm run dev:valuation` on 5173, reused locally (`reuseExistingServer: !CI`) |
| Checkout location | Under `~/Documents`, which carries iCloud Drive File Provider extended attributes |
| Concurrent processes | VS Code with the repository open (TypeScript server, ESLint, JSON and Markdown servers; no Svelte language server); browsers; macOS background services. No other dev server, no orphan process, ports 5173/4173 free before and after every run |
| Host load | 1-minute load average from 2 to 76 during the session. Test runs themselves raised it into the 30–70 range, and unrelated macOS services (for example `ContextStoreAgent`, `generativeexperiencesd`) kept it near 20–40 between runs. Timing figures are therefore noisy (§9) |

## 4. Failure inventory and classification

| Observation (origin) | Classification | Evidence |
| --- | --- | --- |
| Mid-test page reloads, `[vite] connecting…` twice in traces (052) | **Confirmed cause** (runtime/environment) | §7.1–§7.3: the writer is SvelteKit's own start-up rewrite; the reload trigger is the later metadata-only event |
| `page reload .svelte-kit/generated/client/nodes/1.js` in a single-spec run (063) | **Confirmed cause**, same mechanism | Exact message reproduced naturally (R06, R07) and by positive control (PC1) |
| `Execution context was destroyed … navigation` (051, 052) | **Confirmed** reload consequence | Natural: R05 `research-overview.spec.ts:772`, inside a logged reload burst |
| Extra summaries request (053) | **Confirmed** in kind | Natural: R05 `research-overview.spec.ts:705`, `calls.summaries` `['wl-1','wl-1','wl-1']` instead of `['wl-1']`, inside a reload burst. The 053 test itself was not re-observed |
| Missing allocation, `Allocated savings: €997` / `€900` (050, 051) | **Confirmed** in kind | Injection: FI1 `investment-allocation.spec.ts:507`, exactly `Allocated savings: €997` not visible. Natural: R07 `investment-allocation.spec.ts:577` timed out inside a reload burst |
| Stock Cards failures (050) | **Confirmed** in kind | Injection: FI1 `stock-cards.spec.ts:278`, order reverted to the default sort |
| Sorting clicks not reflected (051 follow-up) | **Confirmed** in kind; application race **excluded** for header clicks | A reload restores the default *Name ascending*. The sort buttons exist only after the client-side load, so a click before hydration is structurally impossible, and the initial `load()` never resets the sort. No natural sorting failure in this sample |
| Disabled *Add stock* button (049) | **Plausible**, explained by the mechanism; not reproduced | The button is disabled while the symbol is empty; a reload clears a typed symbol, which leaves it disabled until the 30 s timeout |
| `net::ERR_EMPTY_RESPONSE` (051) | **Unresolved** | 0 occurrences in 23 runs. A request cut off by a reload or navigation is a hypothesis only |
| First run after a source edit failed at page load (051 follow-up addendum) | **Plausible**; not reproduced | A new dev-server process rewrites the generated files, which re-arms the trigger. Cold transforms are an alternative explanation |
| High host load (fiscal-year addendum) | **Not supported** as a sufficient cause | 3 runs in the `/tmp` copy at load average 52–76 had 0 failures. One worker at load ≈ 3–7 still failed under injection (FI2). Load may shift the timing of the trigger; not shown |
| Request-count race (051) | **Confirmed test defect, fixed in TASK-051**; regression coverage preserved | `waitForResearchSettled` is unchanged |
| Linux Research table clipping (063) | **Not flaky**: deterministic layout defect, fixed in TASK-063 | Unchanged |

## 5. Method and instrumentation

All diagnostics ran outside the repository, read-only, with synthetic fixtures and mocked `/api/*` only.

- **Write tracing:** a Node preload (`NODE_OPTIONS=--import=…`) in every Node process of a run
  (Playwright runner and workers, npm, Vite, Wrangler) recorded each `fs` mutation of a path containing
  `.svelte-kit`, with process role and stack.
- **File observer:** raw macOS FSEvents for the checkout with decoded flags, plus a 100 ms stat and
  content-hash poll of `.svelte-kit/generated` (content, mtime, ctime and inode compared separately).
  On metadata-only changes it snapshotted extended attributes and BSD flags.
- **Vite:** `DEBUG=vite:hmr` (every watcher `[file change]` with an ISO timestamp) and Vite's own
  `page reload` messages, forwarded with `DEBUG=pw:webserver`.
- **Correlation:** the Playwright JSON reporter (start and duration of every attempt) aligned with the
  above to list the tests running at each reload.
- **Controls:** a temporary Playwright script, removed afterwards, opened the page against a dev server
  and applied benign metadata-only changes (an `xattr`, `chflags hidden`) to generated files in an
  isolated copy. A shell injector repeated such a change during test runs (fault injection, isolated
  copy only).
- **Observer effect:** the preload adds a string check per `fs` call, and the poll reads about 15
  small files every 100 ms. The JSON and list reporters replaced the HTML reporter, so the experiment
  runs did not write `playwright-report/`. Traces were not enabled (trace recording would add load);
  reloads were identified from the server log instead.

## 6. Experiment matrix and run ledger

Fixed for every run: Chromium, both projects, 4 workers unless stated, retries 0 unless stated, the
same source (`47ab304`), local Node 26.8.1. "8 specs" = `watchlist-sorting`, `watchlist-filtering`,
`investment-allocation`, `stock-cards`, `stock-management`, `research-indicators`,
`research-overview`, `research-history` (336 attempts, 62 project skips). "Repo" = the checkout under
`~/Documents`; "/tmp copy" = `git archive HEAD` plus an APFS clone of `node_modules`, outside
`~/Documents`. "Reloads" = Vite `(client) page reload` messages.

| Run | Location | Server | Specs | Variation | Passed / failed / flaky | Reloads | Test time | Load (before → after) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R01 | repo | dev | `watchlist-tabs` | baseline | 31 / 0 / 0 | 0 (trigger after the server stopped) | 11.4 s | 2.3 → 5.8 |
| R02 | repo | dev | 4 inventory specs | baseline | 127 / 0 / 0 | 0 (trigger masked) | 28.9 s | 4.4 → 12.4 |
| R03, R04 | /tmp copy | dev | 4 inventory specs | location | 127 / 0 / 0 each | 0 | 32.5, 27.1 s | 5.9 → 11.6 |
| R05 | repo | dev | 8 specs | baseline | 271 / **3** / 0 | 6 | 64.9 s | 6.8 → 66.1 |
| R06 | repo | dev | 8 specs | baseline | 274 / 0 / 0 | 1 (only skipped tests running) | 52.7 s | 66.1 → 47.6 |
| R07 | repo | dev | 8 specs | baseline | 272 / **2** / 0 | 6 | 56.3 s | 47.6 → 25.2 |
| R10–R12 | /tmp copy | dev | 8 specs | location | 274 / 0 / 0 each | 0 | 56.9, 54.4, 50.2 s | 11.0 → 76.5 |
| W01 | repo | dev | 8 specs | 1 worker | 274 / 0 / 0 | 0 (trigger masked) | 106.6 s | 18.0 → 9.5 |
| P00 | repo | built preview | `watchlist-tabs` | server mode | 31 / 0 / 0 | n/a (no HMR client) | 6.0 s | 29.5 → 29.6 |
| P01–P03 | repo | built preview | 8 specs | server mode | 274 / 0 / 0 each | n/a | 27.4, 26.3, 26.3 s | 28.8 → 38.2 |
| N01–N03 | repo | dev, HMR off (out-of-tree config) | 8 specs | fix candidate | 274 / 0 / 0 each | 0 (trigger unmasked in all three) | 65.7, 63.8, 63.9 s | 6.0 → 31.2 |
| FI1 | /tmp copy | dev | 8 specs | metadata injection every 5 s (13×) | 267 / **7** / 0 | 13 | 73.1 s | 2.9 → 9.5 |
| FI2 | /tmp copy | dev | 8 specs | injection every 5 s (27×), 1 worker | 271 / **3** / 0 | 27 | 139.1 s | 7.5 → 3.6 |
| FI3 | /tmp copy | dev | 8 specs | one injection at ≈ 10 s, `--retries=2` | 273 / 0 / **1**, exit 0 | 2 | 51.0 s | 3.2 → 20.2 |
| FX1 | /tmp copy | dev with the **fix** | 8 specs | injection every 5 s (10×) | 274 / 0 / 0 | 0 | 61.7 s | 12.8 → 15.8 |
| FULL1 | repo | dev with the **fix** | full suite | single full comparison | **549 / 0 / 0**, 129 skipped | 0 (trigger unmasked) | 122.9 s | 14.7 → 21.3 |

Further runs: PC1–PC4 positive controls (§7.1, §8), IDLE 1–3 (idle dev server in the repo, one page,
25 s each: no reload; once a late `change` reached a non-module file), and two builds (about 5 s each).
In total 23 Playwright runs, all bounded. Only one full suite was run (FULL1).

## 7. Findings

### 7.1 The reload mechanism

Measured sequence in the repo (R02; times after `vite dev` started):

| Time | Observation |
| --- | --- |
| 1.04 s | The Vite process (`write_if_changed`) writes all 9 files in `.svelte-kit/generated/`. Poll: mtime changed, content unchanged (except `server/internal.js`) |
| 1.10–1.14 s | FSEvents `ItemInodeMetaMod,ItemModified`; snapshot shows a `com.apple.decmpfs` attribute and the `hidden` flag |
| 1.35–1.56 s | FSEvents `ItemIsFile,ItemCloned` on each file (APFS clone by another process) |
| 7.2–7.6 s | FSEvents `ItemXattrMod` on each file; poll: **ctime changed, mtime, content and inode unchanged**; attributes removed, `hidden` kept. No traced Node process wrote anything after 1.1 s |

Across the 10 repo runs with dev-server data, the late attribute event arrived between ≈ 6 and ≈ 52 s
after server start. It was unmasked (no `ItemCloned` bit, so chokidar emitted `change`) in 7 of the 9
runs with FSEvents data. In R05 it was followed within milliseconds by `[file change]` and
`(client) page reload` for `matchers.js`, `nodes/1.js`, `app.js`, `root.js`, `nodes/2.js` and
`nodes/0.js`.

**Positive control (PC1, /tmp copy):** with one page connected, an `xattr` add or remove, or
`chflags hidden`/`nohidden`, on `nodes/1.js` (content untouched) produced each time exactly
`[vite] (client) page reload .svelte-kit/generated/client/nodes/1.js` and one page reload with a new
`[vite] connecting…`. The same change on a non-module file (`non-ambient.d.ts`) did nothing.

### 7.2 Location dependence

In the `/tmp` copy (same source, Node, browser and workers), the observer saw only the start-up write
events in 5 runs (R03, R04, R10–R12): no clone, attribute or flag events, no reload and 0 failures in
1,076 executed tests. In the repo, the late metadata event appeared in every run that lasted long
enough, and the dev-server baseline reloaded pages in 3 of 5 runs. The copy also differs in path, the
absence of `.git` and accumulated `.wrangler` state. The direct observations (metadata changes on files
the dev server had just written, only in the repo) and the positive control (the same change in the
copy reloads) tie the difference to the location rather than to those details. A copy inside
`~/Documents` was deliberately not created: it would have been synchronised to the owner's iCloud
account.

### 7.3 From a reload to the historical failure signatures

- **Natural:** every failure of the dev-server baseline (R05: 3, R07: 2) belonged to a test that was
  running during a logged reload burst. No failure occurred in any run without a reload. Signatures
  were `Execution context was destroyed` (R05), an extra summaries request (R05), and 30 s timeouts
  waiting for state that the reload had discarded (R05, R07).
- **Fault injection** (FI1, 13 reloads): 7 failures: allocation lost (`Allocated savings: €997`),
  sort order reverted (`stock-cards`), Research drawer or history tab gone, an expected alert gone
  (`waiting for navigation to finish`), and 30 s timeouts. FI2 shows that one worker at low load also
  fails (3 failures from 27 reloads). More workers only expose more tests to each reload.

### 7.4 Hypotheses assessed

| Hypothesis | Result |
| --- | --- |
| 1. Playwright runner or browser defect, scheduling, retries, fixture isolation, locators, readiness | **Not implicated.** The reloads originate in the server. Playwright reports navigation-induced errors correctly. No failure without a reload; fixtures and locators unchanged. No minimal Playwright reproduction was needed |
| 2. Vite HMR or full reloads, SvelteKit generated-file rewrites | **Confirmed contributor** (links 1 and 3 in §1). The writer of the generated files during a run is the dev server itself, once at start-up. No concurrent `check`, `build`, `gen`, editor or second server wrote them (write tracing and poll). End-of-run reloads for `playwright-report/index.html` (052) come from the HTML reporter writing into a watched folder after the tests; they are harmless |
| 3. Application races (hydration, handlers, busy guards, initialization, stale responses, sorting, responsive switching) | **No evidence.** Every failure coincided with a reload. Click-before-hydration is structurally excluded for the controls involved (they render only after the client-side load). Stale-response and busy-state rules are unit-tested with deferred promises. Not proven absent: a non-reproduction is inconclusive |
| 4. Local environment (file watching, CPU and memory, filesystem, Node version, ports, orphans) | **Confirmed contributor:** the metadata activity in the `~/Documents` checkout (link 2). High load alone produced no failure (R10–R12). Node was not varied: 26.8.1 in both arms of the decisive location comparison; Node 24 is not installed and is not needed to explain the result. No port conflicts or orphans in any run |
| 5. CI differences | **Mechanism absent on CI:** Linux has no FSEvents and no such metadata actor, and chokidar's `fs.watch` path emits `change` only when mtime changed or the file has not been read since its last write. Consistent with 0 flaky tests in all 6 successful CI runs (§10) |

## 8. Fix and regression evidence

`vite.config.ts` sets `server.hmr` to `false` when `E2E_DISABLE_HMR=1`, and to Vite's default
otherwise. `playwright.config.ts` passes that variable to the web server it starts (`webServer.env`,
which Playwright layers over `process.env`). With HMR off, Vite skips `handleHMRUpdate` entirely: the
watcher still invalidates changed modules, so the next navigation loads current code, but no update or
reload is pushed. SvelteKit does not override `server.hmr`. Production builds, Vitest and manual
`npm run dev` / `dev:valuation` are unaffected.

| Evidence | Result |
| --- | --- |
| PC4 positive control (HMR off, /tmp copy) | Page loads and the client connects; none of the 6 metadata changes reloads it |
| N01–N03 (HMR off, repo) | Unmasked natural trigger in all 3 runs; 0 reloads, 822 passed, 0 failed |
| FX1 (the committed configuration, injection every 5 s) | 0 reloads, 274 passed, 0 failed (FI1 without the fix: 7 failed) |
| FULL1 (the committed configuration, repo, full suite, once) | Natural unmasked trigger at 19.5 s; 0 reloads; 549 passed, 129 skipped, 0 failed |

Rejected alternatives: `server.watch: null` does not work with SvelteKit (PC2: the plugin's own
`server.watch` object is merged over `null`, and reloads continue). Excluding `.svelte-kit/generated/**`
from the watcher works (PC3) but leaves source edits hot-updating pages mid-test and is narrower than
needed.

**Limitations.** The fix applies only to a server that Playwright starts. A manually started dev server
on 5173 is reused locally and keeps HMR. Unwanted reloads during *manual* development in the affected
checkout (for example losing an unsaved Research draft 6–52 s after starting `npm run dev`) are not
addressed. Moving the checkout is (§11). The dependency optimizer can still request a reload when it
discovers a new dependency at runtime; this was not observed.

## 9. Timing

Execution times are noisy because host load varied between 2 and 76 (§3).

| Configuration (repo, 8 specs, 4 workers) | Test execution | Total wall time | Notes |
| --- | --- | --- | --- |
| Dev server (baseline) | 52.7–64.9 s | 53.4–65.6 s | 2 of 3 runs failed |
| Dev server, HMR off (the fix) | 63.8–65.7 s | 64.6–66.6 s | No speed-up; reliability only |
| Built preview | 26.3–27.4 s | 26.9–28.1 s, plus a 5.2 s build | About 2× faster test execution |
| Dev server, 1 worker | 106.6 s | 107.5 s | |
| Full suite, dev with the fix | 122.9 s | 123.8 s | Higher than TASK-063's 84–91 s, under higher host load |
| CI *Browser Tests* step (6 green runs) | — | 151–224 s per step; job 226–280 s | No retries used (§10) |

## 10. CI evidence and retry policy

Workflow `CI` has 7 runs: 6 success, 1 failure. The failure was TASK-063 attempt 1, the deterministic
font-metrics defect. The 6 green runs include TASK-053's PR run `49317813770` and its post-merge
`develop` run `49319641041`. In all 6, *Collect* and *Upload browser test diagnostics* were **skipped**
and no artifact exists. Those steps run when the job failed or `stats.flaky > 0`, so every green run
had **0 flaky tests** (inferred from public metadata; the job summaries were not readable without
authentication). The long CI step is therefore not caused by retries; the 4-vCPU runner is about 2×
slower than this machine.

**Assessment.** `retries: 2` can hide an intermittent failure as *flaky* while the job stays green.
FI3 demonstrates this: one reload gave one first-attempt failure, the retry passed, and the exit code
was 0. Today's CI shows no flaky tests, and the confirmed mechanism does not exist there, so the
retries currently mask nothing measurable. Their cost appears only when a test fails.

**Recommendation (for TASK-064; not activated here).** Keep `retries: 2` on CI for the
`on-first-retry` traces, which are the diagnostic artifact. Make flaky results fail the quality gate
with Playwright's `failOnFlakyTests` (or `--fail-on-flaky-tests`) once TASK-064 defines the gate, so a
retry-assisted pass is never silently green. Keep reporting the flaky count in the job summary. Keep
local runs at retries 0 (first-attempt truth).

## 11. Recommendations

1. **Local checkout location (Product Owner action):** keep the working copy outside folders synced by
   iCloud Drive (*Desktop & Documents Folders*), for example `~/Developer/`. This removes the trigger
   for browser tests and for manual development. Not performed by the agent: moving the checkout is the
   owner's decision.
2. **Local E2E execution:** let Playwright start its own server (stop any manually started dev server
   on 5173 first), and run targeted specs as the verification policy prescribes. Do not run `check`,
   `build` or `gen` in the same workspace during a browser run: they delete `.svelte-kit`. Treat any
   `page reload` line in the web-server output (`DEBUG=pw:webserver`) as a test-infrastructure
   event, not a product failure.
3. **E2E runtime:** keep `npm run dev:valuation` with HMR off (implemented). A **built-preview** E2E
   runtime is feasible (§12) and about twice as fast, but it changes the tested build mode and the CI
   job. Do not switch without a Product Owner decision. It becomes worth proposing if E2E runtime cost
   matters more than dev-mode parity.
4. **CI:** leave the healthy workflow unchanged. Retry and flaky-gate policy: §10, for TASK-064.

## 12. Built-preview feasibility

Configuration used (outside the repository): the unchanged `playwright.config.ts` with `baseURL`
`http://localhost:4173` and `webServer.command` `npm run preview:valuation`, after one
`npm run build`. Results (P00–P03): all tests passed on the first attempt.

| Aspect | Finding |
| --- | --- |
| Authentication and mocks | `hooks.server.ts` never rejects a page request; without Access secrets the built Worker fails closed (`401`) only for API routes. All `/api/*` stayed browser-mocked: the server saw **275 page requests and 0 API requests** per run, so the mocks intercept what they did before. No authentication bypass, no credentials |
| Logs | Wrangler warns about the missing required secrets. The application logs one fail-closed `Cloudflare Access authentication is not configured` error per page request (by design). Noisy in CI logs |
| SSR, hydration, assets | Production Svelte build, served through the `ASSETS` binding. There is no Vite client, so no reload channel. Dev-only runtime warnings disappear; no spec asserts on console output |
| Bindings | Local KV; the Research Durable Object binding shows `[not connected]` (Research is mocked); `RESEARCH_STORE_JURISDICTION` is `eu` but never reached |
| Lifecycle | Build first, never concurrently with tests in the same workspace. A reused preview server serves a stale build after source edits, so local reuse would have to go or the build would have to be part of the test script. Port 4173 only; no orphans after teardown |
| CI impact | The *Browser Tests* job would need `npm run gen` and `npm run build` before the tests (workflow change, Product Owner review) |
| Cost | Build 5.2 s plus 26–27 s for the 8 specs, against 53–66 s on the dev server |

## 13. Remaining uncertainties

- The process that changes the metadata is not identified (no root tracing). Whether iCloud Drive
  actively synchronises this checkout was not checked in system settings.
- Natural trigger rate: present in every repo run that lasted long enough. A visible reload came in 3
  of 5 dev-server baseline runs, and failures in 2 of 5. That is a small sample, not a rate.
- `ERR_EMPTY_RESPONSE` and the disabled *Add stock* button were not reproduced. Their explanation is
  plausible, not shown.
- The absence of application races is not proven. The sample contains no failure without a reload.
- Node 24 was not tested locally. CI's Linux environment, not its Node version, removes the mechanism.
- The fix was verified with 4 instrumented repo runs and 1 fault-injection run. That is not proof that
  local flakiness is eliminated; it removes the one confirmed cause.

## 14. Reproduction and cleanup

```sh
# Observe the trigger (repository checkout; read-only): run a spec for longer than ~20 s with the
# web server's output and Vite's watcher debug log, then search for reloads.
DEBUG=pw:webserver,vite:hmr DEBUG_COLORS=0 npx playwright test tests/e2e/research-overview.spec.ts \
  --reporter=list 2>&1 | grep -E "file change\] .svelte-kit/generated|page reload"
# With the fix, Vite no longer handles HMR updates, so this prints nothing. To see the previous
# behaviour, start `npm run dev:valuation` yourself (HMR on) and let Playwright reuse it.

# Metadata-only changes on a generated file (repository checkout; macOS):
stat -f 'mtime=%Fm ctime=%Fc flags=%Sf' .svelte-kit/generated/client/nodes/1.js; xattr .svelte-kit/generated/client/nodes/1.js

# Positive control, only in a disposable copy outside the checkout, with a page open on its dev server:
xattr -w org.example.probe 1 <copy>/.svelte-kit/generated/client/nodes/1.js   # Vite: page reload
xattr -d org.example.probe <copy>/.svelte-kit/generated/client/nodes/1.js
```

Cleanup: the diagnostics lived in `/tmp/task062-diag` (preload, observer, injector, harness, logs)
and the isolated copy in `/tmp/task062-iso`. The temporary browser scripts and the isolated copy were
removed at the end of the task. To discard the remaining logs, delete `/tmp/task062-diag`. Nothing in
the repository, `.git`, `.wrangler` or the owner's iCloud account was changed by the diagnostics. Only
git-ignored `.svelte-kit/` and `test-results/` were regenerated by normal runs.
