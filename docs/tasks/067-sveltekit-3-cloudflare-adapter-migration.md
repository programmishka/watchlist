# TASK-067 – SvelteKit 3 and Cloudflare Adapter Migration

**Status:** Done (Phase B, §12; GitHub CI passed and accepted by the Product Owner, §12.4)  
**Dependencies:** TASK-064 Phase A, TASK-066 partial remediation  
**Decision:** D-066  
**Branch:** Existing TASK-064 feature branch; existing PR #14 into `develop`.

## 1. Objective

Resolve the remaining high-severity dependency advisory GHSA-3r8g-jcqq-3p5j through a controlled SvelteKit and Cloudflare adapter migration, without weakening the security gate or changing product behaviour. Prefer native platform capabilities and the smallest maintainable solution.

Phase A is authorized by this specification. Phase B requires explicit Product Owner approval of the migration plan. Do not implement the migration during Phase A.

## 2. Starting point

TASK-066 reports 26 of 27 high/critical advisories remediated, with no critical advisories remaining. The remaining advisory concerns remote-function form parsing. The application reportedly does not use remote functions. This is not an approved security exception.

Reported current versions: SvelteKit 2.70.4, adapter-cloudflare 7.2.10, Vite 8.2.4, Wrangler 4.172.1, and exactly pinned @cloudflare/vitest-plugin 1.11.1. Verify installed and declared versions from the actual tree. The reported first fixed SvelteKit version is 3.1.1; Dependabot PR #12 proposes 3.5.3. Neither is an approved target version yet.

Verify the working tree and the TASK-066 changes before starting. Do not discard unrelated changes. The Product Owner manages Git operations.

## 3. Phase A – Evidence and migration analysis

- Reproduce the current audit using `npm audit --audit-level=high` and inspect the JSON report. Distinguish affected packages from distinct advisories. Verify the advisory, affected ranges, fixed releases and any newly published compatible fixes against official sources. If a safe 2.x fix exists, report it as the preferred alternative rather than migrating unnecessarily.
- Read official SvelteKit, adapter-cloudflare, Svelte, Vite and Wrangler migration/release documentation for the actual candidate versions. Verify peer dependencies, Node 24.24.0 compatibility, and the pinned integration-test runtime. Do not assume the reported removal of `event.platform` or other breaking changes is accurate without checking the relevant releases.
- Inspect Dependabot PR #12 and overlapping dependency updates using public read-only information where available. Do not merge or modify PRs.
- Inventory actual usages of platform bindings, hooks, authentication, composition roots, generated types, `$lib` aliases, cookies, error handling, form actions, route handlers, SSR/hydration, build output and local runtime configuration. Identify affected files and distinguish mandatory changes from unrelated cleanup.
- Verify whether remote functions are enabled or reachable, and distinguish source inspection, bundle evidence and runtime evidence. Do not infer safety solely from absence of an import.
- Evaluate the official replacement for platform bindings, if required, including request isolation, SSR safety, fail-closed behaviour, cross-script Durable Object RPC, local development and preview. No module-level mutable per-user state or production credential fallback.
- Inspect compatibility of the generated Worker entrypoint, both Wrangler configurations, `npm run gen`, the supervisor and ordered deployment script. Verify whether the adapter overwrites or changes the entrypoint. Preserve the separate storage Worker.
- If needed, perform bounded experiments in a disposable local copy using synthetic data only. Do not modify the main application tree or its local storage. Do not deploy or create remote resources. Report experiment commands, versions and limitations.

## 4. Phase A deliverable and approval gate

Add a concise migration analysis to this task record, not a separate large guide. Include:

1. Verified advisory and compatible alternatives.
2. Recommended exact resolved target versions and rationale.
3. Breaking-change matrix: actual usage, impact, required modification, verification.
4. Expected file changes and a minimal migration sequence.
5. Risks to authentication, persistence, RPC, build and deployment; rollback strategy and unverified assumptions.
6. Whether the migration can preserve all invariants below.
7. Verdict: feasible, conditional or blocked, with explicit decisions needed from the Product Owner.

Stop after Phase A. Keep status Ready. No production dependency, application, CI or runtime configuration changes in the working tree during this phase. Do not begin Phase B until approved.

## 5. Architecture invariants (both phases)

- Preserve the two separate Cloudflare Workers, private Research storage Worker and ordered fail-fast deployment (storage first, app second).
- Preserve one SQLite-backed Durable Object per authenticated user, EU jurisdiction and existing object identity. No data migration, reset, schema change or jurisdiction change.
- Preserve KV namespaces, key layouts, user identity validation and existing data.
- Preserve Cloudflare Access JWT verification, authorization, user isolation, fail-closed behaviour and all request limits.
- Preserve all REST contracts, status/error semantics, Research scheduling, revisions, retry keys, pagination and investment allocation formulas.
- Preserve Valuation and Research UI, responsive breakpoints, draft handling and existing workflows.
- Preserve local dev/preview behaviour, synthetic test authentication, generated binding types and real workerd/SQLite integration coverage.
- Preserve CI checks, `failOnFlakyTests`, retries and the TASK-062 HMR fix. No audit exceptions, severity reductions, `continue-on-error` or weakened assertions.

## 6. Phase B – Implementation (approval required)

Implement only the approved migration plan. Update dependencies and lockfile using standard npm commands; avoid `npm audit fix --force`, blanket upgrades and overrides. Prefer the smallest compatible secure release set, not automatically the latest major of every dependency. Keep related framework and adapter versions compatible. Review all lockfile changes and verify no new high/critical advisories.

Use the official binding-access mechanism appropriate to the selected adapter version. Preserve typed dependency injection and request-scoped identity. Do not add a compatibility framework or custom infrastructure scripts unless a concrete blocker requires separate approval. Update tests only for genuine framework contract changes; preserve meaningful assertions and coverage.

If a new architectural decision, data migration, incompatible RPC change or security regression becomes necessary, stop and request approval rather than expanding scope.

## 7. Verification (Phase B)

Because this is a framework migration, broader local verification is justified. Use the CI Node/npm versions and a clean disposable checkout/copy of the final tree, with synthetic fixtures only.

- `npm ci`: reproducible installation, unchanged lockfile.
- `npm audit --audit-level=high`: exit 0; record before/after counts and remaining low/moderate findings.
- `npm run gen`, `npm run check`, `npm run lint`, `npm run build`: all successful; verify generated binding types for both Workers.
- `npm run test:coverage`: full unit suite once, compare with baseline; explain meaningful changes.
- `npm run test:integration`: full real workerd/SQLite suite once, including cross-script RPC, isolation, concurrency, retries and rollback.
- Targeted E2E: authentication-related flows where supported, Valuation, Research drawer/history, allocation and responsive layout. Full E2E once in GitHub CI; local full E2E only if specifically justified.
- Exercise local dev and built preview, both Workers, clean startup/shutdown and binding access. Verify authenticated synthetic requests where existing fixtures permit; verify unauthenticated requests fail closed. Report any unverified authenticated built-runtime path explicitly.
- Inspect generated Worker output and deployment ordering with local/mock verification only. No actual deployment.

Do not repeatedly run successful suites. Investigate failures with targeted tests; do not hide flaky results. Full remote regression is delegated to the existing PR CI.

## 8. Dependabot simplification

The Product Owner has configured native Dependabot alerts, security updates and grouped security updates. Regular automated version-update PRs are not required. In Phase B remove `.github/dependabot.yml` introduced by TASK-064, if still present, and update the affected documentation. Do not introduce replacement scripts or configuration files. Preserve Dependency Audit and Dependency Review. Do not modify remote settings or close existing PRs. Record overlapping PRs for Product Owner review after merge.

## 9. Documentation and scope

Follow the existing documentation maintenance policy. Update ARCHITECTURE.md only where the actual implemented architecture changes; use the existing development/deployment guides, ADRs and decision register only where necessary. Keep ROADMAP.md and TASK-064/066/067 records consistent. Record D-066 resolution only when supported by the approved decision and verification. Avoid task-log sections in ARCHITECTURE.md and unnecessary new documents.

No new product features, unrelated refactoring, new CI infrastructure, production credentials, remote settings changes, staging, commits, pushes, merges or deployments.

## 10. Completion and acceptance

Phase A: analysis delivered, status Ready, stop for approval.

Phase B: migration implemented, local verification successful, audit gate exits 0, invariants preserved and limitations reported. Mark TASK-067 Done only for local technical completion; distinguish CI and Product Owner acceptance. If audit remains red, keep the blocker explicit and do not claim TASK-066 resolved.

The Product Owner commits and pushes to the existing PR #14. TASK-064 Phase B requires successful PR and post-merge CI, including Dependency Audit, Dependency Review where applicable, and CI Gate. Branch protection and native CodeQL enforcement are configured separately by the Product Owner after successful commissioning. Do not start TASK-060 or subsequent work.

Completion report: versions, files changed, advisory counts, verification results, architecture impacts, decisions, deviations, blockers and pending remote checks.

---

## 11. Phase A – Migration analysis

Status stays **Ready**; Phase B is not started. Date: 2026-12-15. Branch
`feature/064-Automated-Quality-and-Security-Gates`, `HEAD` `6df5491`, clean working tree, TASK-066
changes present (`@sveltejs/kit` 2.70.4, `@sveltejs/adapter-cloudflare` 7.2.10, `vite` 8.2.4,
`wrangler` 4.172.1, `@cloudflare/vitest-plugin` 1.11.1 exact, `svelte` 5.57.0, all as declared and
installed). The main tree was not modified except for this record and the roadmap.

**Method.** All commands ran with the CI versions, Node 24.24.0 / npm 11.21.3 (official
`darwin-arm64` build checked against `SHASUMS256.txt`, kept outside the repository). Experiments ran
in disposable copies made with `git archive HEAD` under `/tmp`, installed with `npm ci`, using
synthetic data and the copies' own local state only. Sources: the npm registry, the GitHub advisory
and repository APIs (public, read-only), the published package tarballs, the official SvelteKit 3
migration guide and the official `kit` and `adapter-cloudflare` changelogs. No deployment, no remote
Cloudflare resource, no credential.

### 11.1 Advisory and alternatives

- **Audit reproduced:** 20 vulnerable packages (2 low, 17 moderate, 1 high), 28 distinct
  advisories, one high: GHSA-3r8g-jcqq-3p5j. Identical to TASK-066 §10.3.
- **Advisory** (GitHub advisory database): CVE-2026-128120, CVSS 3.1 7.5
  (`AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:H`), CWE-407, published 2026-11-16, not withdrawn. Affected
  `@sveltejs/kit` ≥ 2.42.0, ≤ 3.1.0; first patched **3.1.1**. Official text: it "only affects
  applications using the experimental remote functions flag and utilizing the `form`, `query`, or
  `command` remote functions". The fix (commit `24d8ee4`) replaces the per-name `FormData.getAll`
  loop (quadratic) with a single-pass `group_formdata` in `form-utils.js` and `remote/form.js`.
- **No 2.x fix:** 2.70.4 is the latest 2.x (dist-tag `version-2`, published after 3.1.1) and is in
  the affected range. There is no compatible alternative to a major upgrade.
- **Further constraints on the target:** GHSA-m9j8-jcmv-hp69 (high, Kit 3.0.0–3.1.0) excludes Kit
  3.0.x and 3.1.0; GHSA-5wg4-q3ww-283h (moderate, adapter 8 < 8.0.2) excludes adapter 8.0.0–8.0.1.
- **Exposure, by evidence type** (none of this is a security exception; the gate cannot see reachability):
  - *Source:* `experimental.remoteFunctions` defaults to `false` and is not set; no `$app/server`
    import and no remote module exists.
  - *Bundle:* the vulnerable `convert_formdata` is compiled into the 2.70.4 Worker (via
    `deserialize_binary_form`). Both entry paths, `/_app/remote/<hash>/<name>` and
    `POST ?/remote=<id>`, look up `manifest._.remotes[hash]` before reading the body; the built
    manifest has `remotes: {}`.
  - *Runtime:* a 20,000-field form POST to both paths returned 404 and 405 within 3–10 ms in dev and
    in the built preview, on 2.70.4 and on 3.1.1 alike.

### 11.2 Recommended target versions

| Package | Now (declared / locked) | Recommended | Rationale |
| --- | --- | --- | --- |
| `@sveltejs/kit` | `^2.70.4` / 2.70.4 | `^3.1.1` / **3.1.1** | First release fixing GHSA-3r8g-jcqq-3p5j and GHSA-m9j8-jcmv-hp69; released together with adapter 8.0.2 |
| `@sveltejs/adapter-cloudflare` | `^7.2.10` / 7.2.10 | **8.0.2** (exact pin recommended, decision B3) | Smallest adapter for Kit 3 without known advisories; same Worker template and `cloudflare:workers` emulation as 8.0.4, but without `@cloudflare/vite-plugin` |
| `svelte` | `^5.56.1` / 5.57.0 | `^5.57.1` / **5.57.1** | Kit 3 peer `^5.57.1`. Correction to TASK-066 §10.8: the installed 5.57.0 does *not* meet it |
| Unchanged | | | `vite` 8.2.4 (peer `^8.0.12`), `@sveltejs/vite-plugin-svelte` 7.3.0 (`^7`), `typescript` 6.0.3 (`^6`), `wrangler` 4.172.1 (adapter peer `^4.118.0`), `@cloudflare/vitest-plugin` 1.11.1, `workerd` 1.20261207.1, Node 24.24.0 (Kit engines `>=22.17`) |

Resulting lockfile: 453 → 449 entries; changed `@sveltejs/kit`, `@sveltejs/adapter-cloudflare`,
`cookie` 0.6.0 → 2.0.2 and `svelte`; added Kit's nested `magic-string` 1.5.0; removed `@types/cookie`,
`regexparam`, `set-cookie-parser`, `worktop` and the adapter's nested `@cloudflare/workers-types`.
**Audit:** `npm audit --audit-level=high` exit **0**; 17 vulnerable packages (17 moderate, 0 low),
23 advisories. Removed: GHSA-3r8g-jcqq-3p5j (high), GHSA-6cf5-gc4q-fm3x (moderate),
GHSA-pfhg-q3qv-9q6r and GHSA-27mw-82g8-phjj (low, Kit), GHSA-pxg6-pf52-xh8x (low, `cookie`). None
added. The remaining moderate findings are the TASK-066 §10.3 list without the Kit/`cookie` items
(MCP SDK chain, `@vitest/mocker`, `minimatch`, `postcss-selector-parser`).

Rejected or deferred alternatives (install-only audits of A and B were also clean at high/critical):

- **Adapter 8.0.3 / 8.0.4** (set A): adds `@cloudflare/vite-plugin` 1.72.2, which pins `wrangler`
  4.171.0 and `miniflare` 5.20261201.0-beta exactly: a second Wrangler, a beta `miniflare` and a
  second `workerd` binary (what TASK-066 removed), 11 more lockfile entries. Since 8.0.3 it also
  copies Wrangler `vars` and local `.dev.vars` secrets into `process.env` during `vite dev` and
  `vite build` (official changelog). No security benefit for this app.
- **Adapter 9.x:** sets the Worker `main` itself and rejects `main: .svelte-kit/cloudflare/...`, so
  `wrangler.jsonc`, the preview command and the deployment flow (`.wrangler/deploy/config.json`)
  would change. Not needed.
- **Adapter 10.x:** replaces `wrangler.jsonc` with `cloudflare.config.ts` and depends on
  release-candidate packages (`@cloudflare/vite-plugin` 2.0.0-rc, `@cloudflare/config` rc). Rejected.
- **Kit 3.5.3 with adapter 8.0.2** (set B; Dependabot's target): audit-equivalent, not
  runtime-verified here, and not needed for security. Trade-off: SvelteKit publishes fixes for the
  latest minor only, so a future Kit advisory will probably require 3.x-latest anyway (decision B2).

### 11.3 Breaking-change matrix (verified in the experiment, Kit 3.1.1 / adapter 8.0.2)

| Change (source) | Actual usage | Impact | Required modification | Verification |
| --- | --- | --- | --- | --- |
| Adapter 8 removes the `platform` object; `env`/`ctx` come from `cloudflare:workers` (adapter 8.0.0 changelog; the generated Worker calls `server.respond(req, { getClientAddress })` without `platform`) | `event.platform` in `hooks.server.ts` (Access configuration) and all 14 handlers in 11 `+server.ts` files; `createApplicationServices(platform)`, `createResearchServices(platform, …)`; `App.Platform` | **Mandatory.** Unchanged code still type-checks (Kit 3 keeps `event.platform` typed) but fails closed at runtime: every API request 401 in production, 500 in dev | Hooks and routes `import { env } from 'cloudflare:workers'`; the composition roots take `env: Env \| undefined` with unchanged fail-closed checks; remove `App.Platform` | check; dev KV and RPC 200; preview bindings connected; built Worker reads Access configuration from `env` (§11.5) |
| `$lib` removed, build error unless re-aliased; `alias` option deprecated in favour of `#lib` subpath imports | 170 imports in 39 files; integration alias | **Mandatory** | Minimal: `alias: { $lib: 'src/lib' }` (deprecation warning on every dev/build). Alternative: rewrite to `#lib/…` with extensions (decision B4) | check, build |
| `$app/environment` → `$app/env` (types removed, runtime deprecated) | 8 source modules and 2 specs; integration alias key | **Mandatory** for `check` | Rename import and alias key | check |
| `Handle` type moved to `@sveltejs/kit/hooks` | `hooks.server.ts`, its spec | **Mandatory** | Import path | check |
| `tsconfig.json` must extend `$app/tsconfig` with explicit `include` | `tsconfig.json` | **Mandatory** (`check` fails) | `extends: "$app/tsconfig"`, `include: ["src", "tests", "vite.config.ts"]` (the previous scope), `exclude: ["src/service-worker"]` | check: 1,616 files as before (+1 test double) |
| Tests inject bindings via `event.platform`; the adapter's plugin maps `cloudflare:workers` to an external stub that `vi.mock` cannot intercept | `hooks.server.spec`, `researchRoutes.spec`, `routeWiring.spec`, `createApplicationServices.spec`; `tests/integration/research-api.test.ts` | **Mandatory** (53 unit tests fail unadapted) | Unit project aliases `cloudflare:workers` to a test double with `env` and `withEnv` (AsyncLocalStorage, no shared mutable state); handlers run inside `withEnv(bindings)`; the workerd test uses the real `withEnv`. Assertions unchanged | 2,050 unit and 95 integration tests pass |
| Adapter 8 starts `getPlatformProxy` in `configureServer`, also inside Vitest | unit suite | New side effect: a `workerd` process and local binding state during unit tests; "something prevents the main process from exiting" | `adapter: process.env.VITEST ? undefined : adapter()` | no `workerd`, no warning, 2,050 pass, build still adapts |
| `cookie` v2, default path `/` | no `cookies` API; Access reads only the `Cf-Access-Jwt-Assertion` header | none | — | code inspection |
| Errors: `App.Error.status`, `error()` arguments, `handleError` receives all errors | no `error()`, `handleError` or error pages; REST errors from `mapErrorToResponse` | REST contracts unchanged; Kit's own error JSON gains `status` (e.g. unknown remote path) | none | probes |
| Form actions use the `fail()` status; `enhance` changes | no actions, no `+page.server`, no `use:enhance` | none | — | code inspection |
| CSRF always on; cross-origin mutations without `Content-Type` rejected | same-origin `fetch` only | expected none; not exercised by unit/integration (direct handler calls) or E2E (`/api` intercepted) | none | Phase B: same-origin mutation probe in dev |
| Empty 2xx returns no body; broader server-only rule; `json()` deprecated; `$app/stores`, `$app/paths`, `goto`, `$env` changes; `svelte.config.js` unsupported | no 204, server code only under `src/lib/server` and `hooks.server.ts`; `json()` used but only deprecated; others unused; config already in `vite.config.ts` | none | none (`json()` replacement is unrelated cleanup) | check, build |
| Worker output | `main` `.svelte-kit/cloudflare/_worker.js`, `assets` | Same path, template and `.assetsignore`; `env` from `cloudflare:workers`; `export default` only | none | `wrangler deploy --dry-run`: identical bindings (`RESEARCH_STORE` → `watchlist-research-store`, `WATCHLIST_KV`, `ASSETS`, jurisdiction `"eu"`), fix present, `remotes: {}`, 1,820 → 1,745 KiB |
| Generated types | `npm run gen` with both configurations | none | none | `worker-configuration.d.ts` byte-identical |

### 11.4 Expected file changes and migration sequence

Mandatory (25 files, about +140/−90 lines in the experiment, plus one new test double):
`package.json`, `package-lock.json`; `vite.config.ts` (`$lib` alias, unit-test alias, adapter
excluded under Vitest), `tsconfig.json`, `vitest.integration.config.ts`; `src/app.d.ts`,
`src/hooks.server.ts`, `src/lib/server/composition/createApplicationServices.ts`, the 11 API
`+server.ts` files, 3 Svelte components (`$app/env`); tests: `hooks.server.spec.ts`,
`createApplicationServices.spec.ts`, `researchRoutes.spec.ts`, `routeWiring.spec.ts`,
`tests/integration/research-api.test.ts`; new `src/lib/server/composition/cloudflareWorkersTestDoubles.ts`.
Unchanged: both `wrangler.jsonc` files, `scripts/dev.mjs`, `scripts/deploy-ordered.mjs`,
`scripts/bundle-research-store.mjs`, the storage Worker, CI, Playwright configuration and E2E specs.
Phase B also: remove `.github/dependabot.yml` (§8; **already removed** by commit `b6332bd`, only the
documentation check remains); documentation in place: `ARCHITECTURE.md` composition and request-flow
text (`createApplicationServices(platform)`), the development guide if it names binding access, the
roadmap, D-066 and the TASK-064/066 records. ADR-001 and ADR-013 stay valid (the adapter Worker still
exports only `default`; local dev still uses `getPlatformProxy`).

Sequence: (1) dependencies with `npm install @sveltejs/kit@3.1.1 @sveltejs/adapter-cloudflare@8.0.2
svelte@5.57.1` and the lockfile review; (2) `tsconfig.json`, `vite.config.ts`, the `$lib`/`$app/env`
and `Handle` changes until `check` passes; (3) binding access in hooks, routes and the composition
root; (4) test seams; (5) the §7 verification; (6) documentation.

### 11.5 Experiment results (disposable copy, not the deliverable)

| Check | Baseline 2.70.4 | Kit 3.1.1 / adapter 8.0.2 |
| --- | --- | --- |
| `npm ci`, `npm run gen` | pass | pass |
| `npm audit --audit-level=high` | exit 1 | exit 0 |
| `npm run check` / `lint` / `build` | pass | pass (0 errors, 0 warnings; build prints the `$lib` alias deprecation) |
| `vitest run --coverage` | 2,050 passed; 68.54 / 70.76 / 70.80 / 69.96 % (TASK-066) | 2,050 passed; identical coverage |
| `npm run test:integration` | 95 passed (TASK-066) | 14 files, 95 passed, including cross-script |
| Targeted E2E (TASK-066 set, both projects) | 234 passed, 48 skipped | 234 passed, 48 skipped, 0 failed, 0 flaky |
| `scripts/dev.mjs dev --run` | KV 200, Research RPC 200 | same; clean teardown |
| `scripts/dev.mjs preview --run` | bindings connected; API 401 (not configured) | same; clean teardown |
| Built Worker, synthetic Access vars (`*.invalid`) | — | the "not configured" path disappears, so the Access configuration is read from `env`; no token and a forged header still 401 |

**Limitations:** an authenticated request against the built Worker (KV and Durable Object access
after JWT verification) was not exercised; no synthetic signed-JWT fixture exists (TASK-056 scope).
Kit 3.5.3 and adapter 8.0.4 were only install-audited. The experiment used macOS, not the Linux
CI runner. Experiment logs stayed in `/tmp` and are not evidence for Phase B.

### 11.6 Risks, rollback and unverified assumptions

- **Authentication:** a missed `platform` access fails closed (401/500), not open; Kit 3 does not
  flag it at compile time. Phase B should search for `platform` and keep the hooks and route tests.
  The `env` module is per isolate and identical for every request; identity stays request-scoped
  in `event.locals`; no per-user module state is introduced. The development context still depends
  only on the build-time `dev` flag.
- **Persistence and RPC:** binding names, KV ids, the Durable Object `script_name`, jurisdiction
  handling, object identity, schema and both Wrangler configurations are unchanged; no data migration.
- **Build and deployment:** same entry path and ordered deployment; the bundle differs only in
  framework code. Wrangler, `miniflare` and `workerd` are unchanged.
- **Tooling:** the `$lib` alias is deprecated and will need the `#lib` rewrite with a later Kit
  major; the `VITEST` condition depends on Vitest's documented `VITEST` variable.
- **Rollback:** revert the Phase B commit (manifest, lockfile and code together). No data or
  configuration migration, so a rollback is code-only.
- **Unverified:** authenticated built-runtime path; Linux CI behaviour (expected in PR CI); the
  CSRF behaviour of same-origin mutations; future adapter 8.x maintenance.

### 11.7 Invariants and verdict

Every §5 invariant can be preserved: two Workers and ordered deployment, Durable Object identity
and jurisdiction, KV layouts, Access verification and fail-closed behaviour, request limits, REST
contracts, UI, local dev/preview, generated types, real `workerd` integration coverage and CI policy.
The test seams change shape but keep their assertions.

**Verdict: feasible**, with the Product Owner decisions below. Phase B needs no new architectural
decision, data migration, RPC change or custom infrastructure.

- **B1** Approve the migration plan (§11.2–§11.4) for Phase B.
- **B2** Kit target: 3.1.1 (recommended: smallest, fully verified here) or 3.5.3 (latest minor;
  re-verification needed).
- **B3** Adapter: exact pin `8.0.2` (recommended, so a later `npm install` cannot float to 8.0.4
  with its duplicate Wrangler and `process.env` secret copy) or `^8.0.2`.
- **B4** `$lib`: deprecated alias now (recommended, smallest) or the `#lib` rewrite of 170 imports.
- **B5** The unit-test seam (alias to a `cloudflare:workers` test double and the adapter excluded
  under Vitest), as the minimal test infrastructure change §6 requires approval for.

**Overlapping Dependabot PRs** (public metadata, read only; nothing modified): #12 was closed by
Dependabot on 2026-12-15 as superseded by **#15**, a grouped security update against `develop`
(20 packages, including `@sveltejs/kit` 3.5.3 with adapter **7.2.10**, which is peer-incompatible,
plus `vite` 8.4.3, `wrangler` 4.173.1, `eslint`, `typescript-eslint`, `vitest`). #6–#11 were closed
the same day; #5 and #13 are open. Review #5, #13 and #15 against `develop` after the merge.

---

## 12. Phase B – Implementation report

**Status: Done** (local technical completion). Date: 2026-12-15. Authorized by the Product Owner's
Phase B authorization, which accepted §11 and decided: **B1** migrate; **B2** `@sveltejs/kit` 3.1.1;
**B3** `@sveltejs/adapter-cloudflare` exactly `8.0.2`; **B4** `$lib` → `#lib` if purely mechanical;
**B5** the `cloudflare:workers` test double and no adapter under Vitest; `svelte` 5.57.1; no
unrelated upgrades. Nothing was staged, committed, pushed or deployed; no remote resource was used.

### 12.1 Changes

| Part | Files | Content |
| --- | --- | --- |
| Dependencies | `package.json`, `package-lock.json` | `@sveltejs/kit` `^3.1.1`, `@sveltejs/adapter-cloudflare` `8.0.2` (exact), `svelte` `^5.57.1`; `imports` `#lib`/`#lib/*`. Installed with npm 11.21.3. Lockfile 453 → 449 entries, exactly the §11.2 delta; no other version changed |
| `#lib` imports (B4, mechanical) | 45 files under `src/` and `tests/`; 26 of them contain nothing else | 171 `$lib/…` specifiers rewritten to `#lib/…` with the extension of the file that exists (`.js` for a `.ts` module, `.svelte`, `.svelte.js` for the two rune modules), plus 5 comments naming `$lib` paths; `vitest.integration.config.ts` drops its `$lib` alias. A normalization check (reverse the rewrite, ignore whitespace) reproduced `HEAD` for all 45 files. No structural change was needed |
| Binding access | `src/hooks.server.ts`, 11 `+server.ts` (14 handlers), `createApplicationServices.ts`, `src/app.d.ts` | `env` from `cloudflare:workers`; the composition roots take `env: Env \| undefined` with unchanged fail-closed checks; `App.Platform` removed. No production code reads `event.platform` (search of `src/`) |
| Framework renames | 3 components, `hooks.server.ts`, 4 routes, 2 specs, the integration alias and stub | `$app/environment` → `$app/env`; `Handle` from `@sveltejs/kit/hooks` |
| Configuration | `tsconfig.json`, `vite.config.ts`, `vitest.integration.config.ts` | `extends: "$app/tsconfig"` with the previous scope (`src`, `tests`, `vite.config.ts`) and `types` including `$app/types`; adapter omitted under Vitest; unit-project alias for `cloudflare:workers` |
| Tests (B5) | new `cloudflareWorkersTestDoubles.ts`; `hooks.server.spec.ts`, `createApplicationServices.spec.ts`, `researchRoutes.spec.ts`, `routeWiring.spec.ts`, `tests/integration/research-api.test.ts` | Handlers run inside `withEnv(bindings, …)` (test double, AsyncLocalStorage; workerd's own in the integration test). No assertion removed or changed |
| Documentation | `ARCHITECTURE.md` (§6.6, §7.1, §7.5, §15.1, technology table), `README.md`, development guide, ADR-001 (implementation note), roadmap, TASK-064/066 records, this record | In place |

Unchanged: both Wrangler configurations, `scripts/dev.mjs`, `scripts/deploy-ordered.mjs`,
`scripts/bundle-research-store.mjs`, the storage Worker, `.github/workflows/ci.yml`, Playwright
configuration and E2E specs. `.github/dependabot.yml` stays removed; the native grouped security
updates are untouched.

**Adapter pin rationale (B3):** `8.0.2` is the smallest adapter for Kit 3 without known advisories.
8.0.3 and later add `@cloudflare/vite-plugin` (a second, exactly pinned Wrangler and a beta
Miniflare/`workerd`) and copy Wrangler `vars` and `.dev.vars` secrets into `process.env` during
dev and build; the exact pin prevents a silent move there. Recorded in the development guide.

**Corrections to Phase A:** Kit 3 also requires `tsconfig.json` `types` to include `$app/types`
(a `tsconfig_invalid` warning that §11.3 missed); the TypeScript file scope is unchanged (256 project
files before and after, plus the new test double). The `$lib` alias of §11.4 was replaced by the
`#lib` rewrite (B4). The Node.js minimum rises from 22.13 to 22.17 (SvelteKit 3 `engines`); CI's
24.24.0 meets it, and the now outdated "22.13" remark in a `ci.yml` comment was left unchanged
because CI is out of scope.

### 12.2 Verification (clean copy of the final tree, Node 24.24.0 / npm 11.21.3, synthetic data)

The copy contained only tracked and new files (no ignored files, no `.claude/`, no credentials).

| Check | Result |
| --- | --- |
| `npm ci` | exit 0; `package.json` and `package-lock.json` SHA-256 unchanged; `npm ls --all` clean |
| `npm audit --audit-level=high` | **exit 0**. Before: 20 packages (2 low, 17 moderate, 1 high), 28 advisories. After: 17 packages (all moderate), 23 advisories (3 low, 20 moderate); `--omit=dev`: 4 moderate. Remaining: `hono`, `@hono/node-server`, `ip-address`, `fast-uri` (MCP SDK chain), `@vitest/mocker`, `minimatch`, `postcss-selector-parser` |
| `npm run gen` | pass; `worker-configuration.d.ts` byte-identical to the Kit 2 baseline (both Workers' bindings, including `DurableObjectNamespace<ResearchStore>`) |
| `npm run check` | 0 errors, 0 warnings, no SvelteKit warning (1,619 files) |
| `npm run lint` | pass |
| `npm run build` | pass, no deprecation warning |
| `npm run test:coverage` (once) | 79 files, **2,050 passed**; 68.54 / 70.76 / 70.80 / 69.96 %, identical to the baseline. No `workerd` process during the run |
| `npm run test:integration` (once) | 14 files (13 `storage`, 1 `cross-script`), **95 passed**, real `workerd` 1.20261207.1 and SQLite |
| Targeted E2E, both projects: `watchlist-table`, `target-price`, `investment-allocation`, `research-review-form`, `research-history`, `responsive-layout`, `watchlist-tabs`, `research-overview` | **304 passed, 56 skipped** (existing project skips), 0 failed, 0 flaky |
| `scripts/dev.mjs dev --run` | storage Worker, then Vite; `GET /api/watchlists` 200, `GET /api/research/AAPL` 200 with a store generation (KV and cross-Worker RPC); clean teardown |
| `scripts/dev.mjs preview --run` | built Worker with `RESEARCH_STORE` connected; API 401 `UNAUTHENTICATED`; page 200; clean teardown |
| `wrangler deploy --dry-run --outdir` (application) | pass, nothing contacted; bindings `RESEARCH_STORE` → `watchlist-research-store`, `WATCHLIST_KV`, `ASSETS`, `RESEARCH_STORE_JURISDICTION` `"eu"`; 1,745 KiB. The storage Worker's dry-run bundle is built by `pretest:integration`. `deploy-ordered.spec.ts` (mocked ordering) passes in the unit suite |

**Secrets.** With a synthetic canary `.dev.vars` (`ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`) in the copy,
neither value appeared in `.svelte-kit/` (build output), the dry-run bundle, the build, dev, preview
or dry-run logs, Wrangler's 55 debug logs of the day, or local `.wrangler/` state. Wrangler lists
them only as `(hidden)`. In preview the "not configured" path disappeared, so the values did reach
the built Worker through `cloudflare:workers` and requests still failed closed (401). The canary
file was deleted afterwards.

**Same-origin and CSRF behaviour** (same matrix against the Kit 2 baseline and the final build):

| Request | Built preview, Kit 2 → Kit 3 | Dev, Kit 2 → Kit 3 |
| --- | --- | --- |
| Same-origin POST JSON, POST without `Content-Type`, DELETE; no-`Origin` POST | 401 → 401 (reaches authentication) | 200 → 200; POST without `Content-Type` 400 → 200 |
| Cross-origin POST/PUT JSON | 401 → 401 | 200 → 200 |
| Cross-origin POST `text/plain`, urlencoded, multipart | 403 → 403 | `text/plain` 200 → 200; form types 400 → 400 |
| Cross-origin POST or DELETE **without** `Content-Type` | 401 → **403** | 400/200 → 200 |

Same-origin behaviour is unchanged in the built Worker. Kit 3 is stricter for cross-origin
mutations without `Content-Type` (documented SvelteKit 3 change). As before, SvelteKit performs no
CSRF check in dev (`!__SVELTEKIT_DEV__` in both versions). The dev-only change for bodies without
`Content-Type` comes from Kit's Node request conversion: Kit 2 dropped such bodies, Kit 3 reads them
by length, as workerd always did. REST contracts are unchanged. Remote-function probes: 404/405 within
milliseconds, as in Phase A.

### 12.3 Limitations and pending checks

- **Authenticated built-Worker path not verified:** no synthetic signed-JWT fixture exists, so a
  request that passes Access verification against the built Worker (and then reaches KV and the
  Durable Object) was not exercised. Recorded as an explicit TASK-056 requirement in the roadmap.
  Covered instead: dev with the synthetic user (KV and RPC), the built Worker's configuration path
  and fail-closed path, and the unit/integration tests of the handlers with real bindings.
- Verified on macOS only; Linux CI is pending.
- **Pending in GitHub CI** (Product Owner push to PR #14): every job, in particular *Dependency
  Audit*, *Dependency Review* and *CI Gate*, the full E2E suite, and the post-merge `develop` run.
  Product Owner acceptance is separate. TASK-064 Phase B was not started.
- Dependabot PRs to review after the merge: #5, #13, #15 (§11.7).

### 12.4 CI verification and acceptance (2026-12-16)

The Product Owner confirmed that PR and post-merge CI verification succeeded on Linux, with every
applicable job green, including *Dependency Audit*, *Dependency Review* (PR), *Browser Tests* and
*CI Gate*. The Product Owner accepted TASK-067 with the TASK-064 Phase B commissioning
([TASK-064 record §10.17](064-automated-quality-and-security-gates-revised.md#1017-phase-b-commissioning-product-owner-confirmation-2026-12-16)).
These items in §12.3 stay open:

- the authenticated built-Worker path (TASK-056);
- the Dependabot PR review.
