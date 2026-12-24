# TASK-066 - Dependency Security Remediation

**Status:** Done (the last advisory was resolved by TASK-067, §11; GitHub CI passed and accepted by the Product Owner, §12)  
**Prerequisite:** TASK-064 revised Phase A implemented; first PR CI run completed with the expected Dependency Audit failure.  
**Branch:** Existing TASK-064 feature branch and pull request into `develop`.

## 1. Objective

Resolve known high and critical npm dependency vulnerabilities with the smallest maintainable set of compatible dependency changes. Restore a passing `npm audit --audit-level=high` without weakening the existing CI or security gates.

Prefer standard npm tooling and upstream fixes over custom infrastructure, forks or workarounds. Preserve application behaviour and the existing architecture.

## 2. Baseline

The first remote TASK-064 run passed Static Analysis, Unit Tests, Storage Integration, Browser Tests, Build Verification and Dependency Review. Dependency Audit and CI Gate failed as expected. The Product Owner supplied CI screenshots showing 36 npm-reported vulnerabilities: 1 low, 19 moderate, 14 high and 2 critical.

The earlier local investigation identified 27 distinct high/critical advisories. These are different counting units; do not assume the counts are directly comparable. Re-establish the current baseline from the actual lockfile and registry before making changes.

Known affected packages include `cross-spawn`, `proxy-addr`, `@sveltejs/kit`, `body-parser`, `brace-expansion`, `devalue`, `sharp`, `source-map-js`, `undici`, `vite` and `ws`. This is not an exhaustive inventory.

## 3. Establish the baseline

- Inspect Git status and confirm the TASK-064 changes are present. Preserve all unrelated changes.
- Use the CI Node/npm environment where practical; record actual versions.
- Run `npm audit --json`, `npm audit --audit-level=high` and, for comparison, `npm audit --omit=dev`.
- Identify advisory IDs, affected versions, dependency paths and available patched versions using standard npm commands (`npm explain`, `npm ls`, `npm view`) and upstream advisories/release notes.
- Distinguish direct/transitive dependencies, individual advisories and npm package-level vulnerability counts. Include development/build dependencies; dev-only classification is not evidence that code is absent from the deployed bundle.
- Review relevant open Dependabot PRs using public read-only information if available. Do not merge, close, approve or modify them. Report overlaps and any inaccessible information.

## 4. Remediation sequence

### 4.1 Compatible updates

Run `npm audit fix --dry-run` and inspect the proposed changes. Apply compatible fixes in a controlled manner, using standard `npm audit fix` or targeted npm updates as appropriate. Inspect manifest and lockfile diffs after each logical group. Reject unrelated version churn and unexpected dependency additions.

### 4.2 Targeted dependency updates

Investigate the smallest supported patched versions of SvelteKit, its Cloudflare adapter, Vite, Wrangler, `@cloudflare/vitest-plugin` and `yahoo-finance2` as required by the remaining findings.

The earlier investigation suggested `@cloudflare/vitest-plugin` 1.10.2 to 1.11.3 and `yahoo-finance2` 4.0.6 as candidates. These are hypotheses, not mandatory targets or verified current fixes. Check actual availability, advisories, peer dependencies, engine requirements and release notes. Preserve exact pins where the project intentionally uses them.

For Cloudflare tooling, preserve the two-Worker topology, cross-script RPC, SQLite transactions, generated binding types, compatibility date, EU jurisdiction and ordered deployment contract. Do not change runtime configuration merely to accommodate an upgrade. If a necessary update requires a material migration, stop and request approval.

### 4.3 Remaining findings

Re-run the full dependency audit after each meaningful update group. Investigate remaining high/critical advisories individually.

For the Yahoo Finance / MCP SDK / Express chain, verify the installed dependency paths and whether the affected code is included in the actual Worker bundle or reachable during runtime, build or tooling execution. Earlier local inspection suggested this chain is absent from the Worker; verify rather than assume. Check that the existing market-data provider behaviour is preserved. Do not replace the provider or introduce a new adapter solely to obtain a green audit without approval.

Prefer supported upstream updates. A narrowly scoped npm override is a last resort and requires explicit Product Owner approval, with evidence of compatibility and a removal plan. Do not use `npm audit fix --force`, blanket overrides, patched forks, audit suppression or severity downgrades.

If no compatible fix exists, report the exact remaining advisory, affected dependency path, exposure, attempted remedies and available alternatives. Do not implement an exception mechanism or accept risk on behalf of the Product Owner. Keep the audit gate red and report the blocker.

Low/moderate findings may be resolved incidentally by compatible updates; do not expand scope into unrelated upgrades. Record remaining findings.

## 5. Scope and simplicity

Expected changes are primarily `package.json` and `package-lock.json`, plus concise updates to existing documentation and this task record. Minimal compatibility changes to existing configuration or code are permitted only when necessary and justified by the dependency updates; test any such change. Seek approval for major upgrades with breaking changes, architectural changes or substantial migration work.

No new CI scripts, audit framework, exception register, security workflow or separate documentation guide. Do not modify the audit threshold, Dependency Review, CodeQL setup, CI Gate, Playwright retry policy or TASK-062 HMR fix. Do not change application features, API contracts, persistence schema, scheduling, allocation formulas, authentication policy or production deployment configuration.

Historical secret-scan findings and the provenance of the Access UUID remain separate open issues; do not silently suppress or resolve them in this dependency task.

## 6. Verification

Follow the CI-backed verification policy in `CLAUDE.md`. Dependency updates have cross-cutting risk, so the following local checks are explicitly required:

- `npm ci` from the final lockfile, preferably in a clean isolated checkout/copy without credentials; verify that installation does not modify the lockfile.
- `npm audit --audit-level=high` and final audit JSON; compare before/after counts and advisory IDs.
- `npm run gen`, `npm run check`, `npm run lint`, `npm run build`.
- `npm run test:coverage` once (covers the complete unit suite); compare coverage and test counts without imposing new thresholds.
- `npm run test:integration` once, including real workerd/SQLite and cross-script RPC tests, particularly concurrency, revision/retry, rollback and isolation invariants.
- Targeted E2E tests for affected framework/provider workflows, including Watchlist loading, Target Price, allocation, Research review/history and responsive presentation as relevant. Use the existing test fixtures and synthetic data.
- Where Cloudflare tooling changes, verify local dev/preview startup and shutdown, generated types and cross-worker connectivity using existing procedures. No remote deployment or production access.

The full E2E regression suite is delegated to GitHub CI unless a specific local reproduction requires it. Do not repeat successful full suites. Do not weaken assertions, change timeouts, increase retries or remove coverage. Report intermittent failures with evidence and uncertainty.

Check the built Worker for relevant dependency changes and record any limitations of the inspection. Do not claim that absence from a bundle proves absence of all security risk.

## 7. Documentation

Update existing documents only where facts or responsibilities change:

- TASK-066 record: concise before/after advisory counts, affected packages and selected versions, reasons for changes, verification results and remaining blockers.
- TASK-064 revised record: first remote run evidence and remediation status; preserve the historical failed audit.
- `docs/ROADMAP.md`: TASK-066 progress and TASK-064 commissioning dependency.
- Existing architecture/development documentation or ADRs only if an actual documented dependency, constraint or decision changes.

Do not turn ARCHITECTURE.md into a task log. No new standalone security report is required.

## 8. Acceptance criteria

1. All high/critical npm findings are resolved and `npm audit --audit-level=high` exits 0, or remaining blockers are explicitly reported for Product Owner decision. A blocked audit is not successful remediation.
2. Dependency changes are minimal, justified and reproducible with `npm ci`.
3. Required local verification passes; any unresolved failures are disclosed.
4. Existing application behaviour, storage guarantees and CI/security policy remain intact.
5. No new custom infrastructure or unapproved exceptions.
6. The existing TASK-064 PR passes all applicable CI jobs after the Product Owner pushes the remediation commit. Dependency Review must also pass; do not bypass it.
7. Product Owner acceptance remains separate from local technical completion.

Mark TASK-066 Done for local technical completion only when the remediation objective and local checks are satisfied. If unresolved high/critical findings prevent success, leave it Ready and report the blocker. Remote CI and acceptance must be recorded separately.

## 9. Handoff and next steps

Provide a concise completion report with the dependency diff, before/after audit summary, remaining low/moderate findings, local checks and pending CI checks. Identify overlapping Dependabot PRs for the Product Owner to review after merge.

The Product Owner will review, commit and push to the existing TASK-064 branch. Do not stage, commit, push, merge, change GitHub settings, trigger remote workflows or deploy. Do not access production data or credentials.

After a successful PR run and Product Owner merge, verify the post-merge CI on `develop`. TASK-064 Phase B (branch protection and native security commissioning) remains a separate Product Owner-controlled step. Do not activate branch protection or start TASK-060 as part of this task.

---

## 10. Implementation report — remediation implemented locally, one blocker

Status stays **Ready** (§8): one high advisory remains and needs a Product Owner decision (§10.8).
Date: 2026-12-14. Branch `feature/064-Automated-Quality-and-Security-Gates`, base commit `8ae936e`
(TASK-064 Phase A present). Nothing was staged, committed or pushed.

### 10.1 Environment and baseline

- Dependency changes were made with the local Node 26.8.1 / npm 11.19.0. Every verification in §10.6
  ran with the CI versions, **Node 24.24.0 / npm 11.21.3** (official `darwin-arm64` build, checked
  against the release's `SHASUMS256.txt`, kept outside the repository).
- Baseline from the lockfile at `8ae936e`: **36 vulnerable packages** (1 low, 19 moderate, 14 high,
  2 critical), matching the CI screenshots, made of **81 distinct advisories**, of which **27 high or
  critical**, matching the TASK-064 record. `--omit=dev`: 10 packages (2 critical, 3 high), all on the
  `yahoo-finance2` → `@modelcontextprotocol/sdk` → `express` path.
- npm counts *packages*, including dependents flagged only through a vulnerable dependency
  (`yahoo-finance2`, `miniflare`, `wrangler`, `@cloudflare/vitest-plugin`); advisories are counted by
  GHSA ID. The two units are not comparable.
- `npm audit fix --dry-run` was inspected and **not used**: it leaves the SvelteKit advisory in place
  and adds unrelated churn (for example `eslint` 10.17, `flat-cache` 6, `wrangler` 4.173.1).

### 10.2 Changes

| Group | Change | Reason |
| --- | --- | --- |
| Production chain (lockfile only, in range) | `@modelcontextprotocol/sdk` 1.30.0 → 1.32.2, `cross-spawn` 7.0.6 → 7.1.2, `proxy-addr` 2.0.7 → 2.0.8, `body-parser` 2.3.0 → 2.4.0; `qs` 6.16.0 → 6.17.2 as required by `body-parser` | 2 critical and 7 high advisories. `yahoo-finance2` stays **4.0.2**: its `^1.30.0` range already admits the fixed SDK, so the provider code is unchanged. Versions 4.0.3–4.0.6 would also change Yahoo schema validation. npm's "fix via `yahoo-finance2` 3.14.3 (major)" is a downgrade caused by the `npm:` alias range and was not used. |
| Tooling transitives (lockfile only, in range) | `devalue` 5.9.2 → 5.9.4, `brace-expansion` 5.0.9 → 5.1.4, `source-map-js` 1.2.1 → 1.3.0 | 7 high advisories. npm takes the newest version in the parents' ranges. |
| `vite` | `^8.0.16` → `^8.2.4`, locked 8.2.4 | GHSA-587h-7wmj-h5pm (high) and five low/moderate advisories; 8.2.4 is the smallest fixed version in the installed 8.2 line |
| Cloudflare tooling | `wrangler` `^4.97.0` → `^4.172.1` (locked 4.128.0 → 4.172.1); `@cloudflare/vitest-plugin` `1.10.2` → `1.11.1` (exact pin kept) | `miniflare` pins `ws`, `undici` and `sharp` exactly; `ws` ≥ 8.23 only arrives with `miniflare` 5.20261201.0-beta (`wrangler` 4.171.0). Both packages now use the same stable `miniflare` 5.20261207.1 and `workerd` 1.20261207.1. That removes the plugin's separate beta runtime (64 lockfile entries), and 4.172.1 / 1.11.1 also carry the upstream remote-preview fix released the same day. Since 4.165, `wrangler` itself depends on the `cloudflare` API SDK (with `node-fetch` 2), `@cloudflare/workers-types` and `@cloudflare/workers-utils` (33 new lockfile entries); no newer `wrangler` avoids them. |
| SvelteKit patch line | `@sveltejs/kit` `^2.63.0` → `^2.70.4`, `@sveltejs/adapter-cloudflare` `^7.2.8` → `^7.2.10` | The latest 2.x / 7.x security patch releases, with identical dependencies. They fix GHSA-rqp5-r3wg-vg35, GHSA-mw6w-2fmv-pvw3 and GHSA-5wg4-q3ww-283h (moderate). They **do not** fix the high GHSA-3r8g-jcqq-3p5j (§10.8). |
| Policy test | `deploymentConfiguration.spec.ts`: the expected exact plugin version 1.10.2 → 1.11.1 | The test enforces the O14 exact pin. The assertion stays exact, and the deprecated-pool and production-dependency checks are unchanged. |

Lockfile: 484 → 453 entries (33 added, 64 removed, 78 changed, of which 57 are platform binaries of
`esbuild`, `sharp` and `workerd`). No override, fork, suppression, audit-threshold or CI change.
Generated `worker-configuration.d.ts` (git-ignored) was regenerated with `npm run gen`. The `Env` section is
unchanged; the runtime types follow the new `workerd`. Compatibility date, flags, bindings, EU
jurisdiction, the two-Worker topology and the deploy scripts are unchanged.

### 10.3 Audit after remediation

| | Before | After |
| --- | --- | --- |
| Vulnerable packages (npm) | 36: 1 low, 19 moderate, 14 high, 2 critical | 20: 2 low, 17 moderate, 1 high, 0 critical |
| Distinct advisories | 81 | 28 |
| High / critical advisories | 27 (25 high, 2 critical) | **1** (GHSA-3r8g-jcqq-3p5j) |
| `--omit=dev` | 10 packages (2 critical, 3 high) | 4 packages, all moderate |
| `npm audit --audit-level=high` | exit 1 | **exit 1** (the remaining advisory) |

No advisory is new. `@sveltejs/adapter-cloudflare` is listed as low only through `@sveltejs/kit`.

**Remaining low/moderate findings** (27 advisories, not in scope):

- `hono`, `@hono/node-server`, `ip-address`, `fast-uri`: MCP SDK chain, in-range fixes available
  (Dependabot #8, #9, #10); not in the Worker bundle (§10.5).
- `@vitest/mocker` (through `vitest`, `@vitest/coverage-v8`): fixed in 4.1.12 (Dependabot #5); the
  exact coverage pin would move with it.
- `minimatch` (through `eslint`, `@eslint/config-array`, `typescript-eslint`) and
  `postcss-selector-parser` (through `eslint-plugin-svelte`): linting tooling.
- `@sveltejs/kit` GHSA-pfhg-q3qv-9q6r, GHSA-27mw-82g8-phjj (low) and GHSA-6cf5-gc4q-fm3x (moderate), and
  `cookie` GHSA-pxg6-pf52-xh8x (low, `cookie` 0.6 through `@sveltejs/kit` 2): fixed only by SvelteKit 3.

### 10.4 Dependabot PRs (public metadata, read only; nothing merged, closed or modified)

| PR | Proposal | Relation to this remediation |
| --- | --- | --- |
| #6 `devalue` 5.9.4, #7 `body-parser` 2.4.0 | lockfile | Covered (same versions) |
| #11 `vite` 8.4.3 | minor upgrade | Security content covered by 8.2.4; the minor upgrade remains optional |
| #13 `sharp` and `wrangler` `^4.173.1` | | Security content covered by 4.172.1; 4.173.x also moves `miniflare` to `undici` 8 |
| #12 `@sveltejs/kit` `^3.5.3` | major | The open decision (§10.8). On its own it breaks the peer range of `@sveltejs/adapter-cloudflare` 7.x (`@sveltejs/kit ^2`) |
| #5 `vitest` 4.1.12, #8 `fast-uri`, #9 `hono`, #10 `ip-address` | | Moderate/low only; not addressed |

After the merge, the Product Owner should review these PRs against `develop`. Several will become
obsolete or conflict.

### 10.5 Worker bundle inspection

`npm run build` leaves npm dependencies as bare imports, which Wrangler bundles at deployment. To
avoid a deploy command, I bundled `.svelte-kit/cloudflare/_worker.js` with the project's own `esbuild`
in a temporary script outside the repository (since deleted), using Wrangler's Worker conditions (`workerd`, `worker`, `browser`) and
`cloudflare:*` / `node:*` external. I did this for the baseline (`8ae936e`) and the final tree.

- Same package set in both: `@sveltejs/kit`, `clsx`, `cookie`, `devalue`, `esm-env`, `jose`,
  `set-cookie-parser`, `tldts`, `tldts-core`, `tough-cookie`, `yahoo-finance2`. Size 1,802,113 →
  1,805,190 bytes.
- Only dependency code change: `devalue` 5.9.2 → 5.9.4 (the patched serializer). `yahoo-finance2`
  is byte-identical.
- No code from `@modelcontextprotocol/sdk`, `express`, `body-parser`, `proxy-addr`, `cross-spawn`,
  `hono`, `ip-address`, `fast-uri` or `undici`. The only `modelcontextprotocol` strings are an embedded
  `deno.json` import map inside `yahoo-finance2`.
- **Limitations:** the bundle is an approximation of Wrangler's build, not the deployed artifact. This
  is static evidence, not a reachability proof. The MCP chain still runs wherever `yahoo-finance2` is loaded in Node (unit tests,
  tooling), and the app's own SvelteKit build output (including the `@sveltejs/kit` runtime) is
  compiled before this step.

### 10.6 Local verification (Node 24.24.0 / npm 11.21.3, clean copy without ignored files or credentials)

| Command | Result |
| --- | --- |
| `npm ci` | exit 0, 373 packages; `package.json` and `package-lock.json` byte-identical afterwards (SHA-256); `npm ls --all` clean. npm's existing `allowScripts` notice (`esbuild`, `workerd`, `fsevents`) is unchanged. |
| `npm audit --audit-level=high` | exit 1 (§10.3) |
| `npm run gen` | passed |
| `npm run check` | 0 errors, 0 warnings (1,622 files); `wrangler types --check` up to date |
| `npm run lint` | passed |
| `npm run build` | passed |
| `npm run test:coverage` | 79 files, **2,050 passed**. Coverage 68.54 / 70.76 / 70.80 / 69.96 % (statements, branches, functions, lines), identical to the TASK-064 baseline. The first run failed only the pin test (§10.2), which is the expected effect of the plugin update. |
| `npm run test:integration` | 14 files, **95 passed**, on `workerd` 1.20261207.1, including the cross-script project. The Research store bundle was rebuilt by the new Wrangler (`pretest`). The logged uncaught exceptions are the deliberate unsupported-schema and store-failure tests, as in earlier records. |
| Targeted E2E (`watchlist-table`, `target-price`, `investment-allocation`, `research-review-form`, `research-history`, `responsive-layout`; both projects) | **234 passed, 48 skipped** (the existing project-specific skips), 0 failed, 0 flaky |
| `node scripts/dev.mjs dev --run …` | Storage Worker, then Vite 8.2.4 ready. `GET /api/research/AAPL` returned 200 with a store-issued generation, which shows the app → storage Worker RPC works. Teardown exit 0; ports released and no processes left. |
| `node scripts/dev.mjs preview --run …` | The built Worker ran under the new `workerd` with `RESEARCH_STORE` "local [connected]". Without a token, the API returned 401 `UNAUTHENTICATED` (fail-closed Access path, as documented). Clean teardown. |

One environmental false alarm was found during verification: a downloaded registry document named
`wrangler.json` in the clean copy's parent directory was picked up by Wrangler's config discovery. It
was moved away before the recorded runs. This does not affect the repository.

**Not run locally:** the complete E2E suite, which is left to CI. **Pending in CI:** every job for
the remediation commit. *Dependency Audit* and therefore *CI Gate* are expected to **fail** until
§10.8 is decided. *Dependency Review* is expected to pass because no new high advisory was
introduced; this is unverified.

### 10.7 Documentation

The exact plugin version was updated in the
[development guide](../development/development-guide.md), [ADR-011](../decisions/ADR-011-test-strategy.md)
(implementation line), the [decision register](../decisions/README.md) (O14 note) and the
[target design](../architecture/research-target-architecture.md) (implemented row). The roadmap and
the [TASK-064 record](064-automated-quality-and-security-gates-revised.md) record progress and the
open decision. Historical evidence (the TASK-062 investigation report and the TASK-049 carry-forward
text) keeps the old versions. `ARCHITECTURE.md` names no affected version and is unchanged.

### 10.8 Blocker and options for the Product Owner

**GHSA-3r8g-jcqq-3p5j** (high): SvelteKit DoS while parsing form data from a remote-functions `form`.

- **Affected:** `@sveltejs/kit` ≥ 2.42.0, ≤ 3.1.0. The installed version is 2.70.4, a direct development dependency whose runtime is
  compiled into the Worker. The first fixed version is **3.1.1**. No 2.x backport exists (2.70.4 is the latest
  2.x).
- **Exposure:** the app uses no remote functions. Nothing imports `$app/server`, and
  `experimental.remoteFunctions` is not enabled. The vulnerable path therefore looks unreachable, but
  this is code inspection, not proof. `npm audit` and the CI gate cannot see reachability.
- **Tried:** in-range and patch updates (2.70.4) do not fix it. `npm audit fix` cannot fix it.
- **The fix is a material migration** (§4.2): SvelteKit 3 requires `@sveltejs/adapter-cloudflare` ≥ 8.
  Adapter 8 removes the Cloudflare `platform` object in favour of `cloudflare:workers`, but this app
  reads every binding through `event.platform.env` (`hooks.server.ts`, the composition root). SvelteKit 3
  itself changes the `$lib` alias, cookie handling (`cookie` v2), error and form-action semantics, and
  the adapter's Worker output. Node ≥ 22.17, Svelte ≥ 5.57.1, TypeScript 6 and Vite 8 are already met.
  The migration would also resolve the remaining SvelteKit and `cookie` low/moderate findings.

Options (decision D-066 in the [roadmap](../ROADMAP.md#open-decisions)); none is taken here:

1. Approve the SvelteKit 3 / adapter 8+ migration as an extension of TASK-066, with its own
   verification of bindings, authentication, the two-Worker topology and deployment output.
2. Specify the migration as its own task, and in the meantime explicitly decide on the remaining
   risk (no exception mechanism exists or was added). The audit gate stays red until then.
3. Another decision of the Product Owner's choosing.

## 11. Resolution of the blocker (2026-12-15)

The Product Owner chose option 2: the migration was specified as
[TASK-067](067-sveltekit-3-cloudflare-adapter-migration.md) and its Phase B was approved (D-066
resolved). TASK-067 upgraded `@sveltejs/kit` to 3.1.1, `@sveltejs/adapter-cloudflare` to 8.0.2 (exact)
and `svelte` to 5.57.1. In a clean copy with the CI Node/npm versions, `npm audit --audit-level=high`
exits **0**: 17 vulnerable packages, all moderate (23 advisories, 3 of them low); `--omit=dev`: 4
moderate. GHSA-3r8g-jcqq-3p5j, GHSA-6cf5-gc4q-fm3x, GHSA-pfhg-q3qv-9q6r, GHSA-27mw-82g8-phjj and the
`cookie` GHSA-pxg6-pf52-xh8x are gone; no advisory is new. The remaining findings are those of
§10.3 without the SvelteKit and `cookie` items.

The remediation objective (§8, criterion 1) is therefore met locally, and the status is **Done**
(technical completion; the §10 checks still apply, TASK-067 repeated them on the final tree).
Pending: the PR CI run for both tasks (criterion 6) and Product Owner acceptance (criterion 7).
Superseded detail: Dependabot #12 was closed by Dependabot as superseded by the grouped security
update #15 (see the TASK-067 record).

## 12. CI verification and acceptance (2026-12-16)

The Product Owner confirmed that PR and post-merge CI verification succeeded, including
*Dependency Audit* and *Dependency Review* (criterion 6). The Product Owner accepted TASK-066 with
the TASK-064 Phase B commissioning (criterion 7;
[TASK-064 record §10.17](064-automated-quality-and-security-gates-revised.md#1017-phase-b-commissioning-product-owner-confirmation-2026-12-16)).
