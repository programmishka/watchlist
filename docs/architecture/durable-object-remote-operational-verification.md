# TASK-048b — Durable Object Remote Deployment and Operational Verification

> **Evidence record (marked by TASK-059).** The decisions and requirements recorded here are
> consolidated in [`research-target-architecture.md`](research-target-architecture.md) and the
> [decision register](../decisions/README.md#research-decision-register). References to
> `ARCHITECTURE.md §N` point to the pre-TASK-059 snapshot in
> [`history/architecture-before-task-059.md`](history/architecture-before-task-059.md).

Dates: local phase 2026-12-03 (Part A) · authorized remote phase 2026-12-11 (Part B) · Part C (final phase) 2026-12-11 · Status: **investigation complete; remote resources deleted** · Verdict: **CONDITIONAL** (see §28 for residual limitations; TASK-049 recommendation in §28)

This report extends [`durable-object-compatibility-spike.md`](./durable-object-compatibility-spike.md) (TASK-048a, preserved unchanged). **Part A** (§1–§16) is the local/documentation phase and is preserved as written; where **Part B** (§17 onward) states a newer fact, Part B supersedes it. Part A's statements "no remote action was taken" and "nothing deployed" describe 2026-12-03 only: two temporary Workers existed remotely between Part B and Part C and **have since been deleted (§27)**. All data is synthetic; production KV, secrets, routes, Access policies and the production Worker `watchlist` were not touched (the production Worker was only read via `wrangler deployments list` in 048a's name check). Nothing was staged, committed or pushed.

Evidence labels: **[Documented]** = official Cloudflare page read on 2026-12-03; **[Observed-local]** = measured in this task on local workerd; **[Observed-remote]** = measured on Cloudflare (none yet); **[Unverified]** = neither.

> **Source-quality caveat.** Documentation pages were read through a summarising fetch tool, not a raw browser. Quoted fragments are the tool's quotations and must be re-read against the live pages before TASK-049 relies on an exact wording. One page's fetched content contained an embedded instruction aimed at automated agents; it was ignored.

## 1. Gate summary (final, after Part C)

| Gate | Topic                            | Final status | Basis |
| ---- | -------------------------------- | ------------ | ----- |
| G1   | Plan entitlements and limits     | **PARTIAL** — Free plan, SQLite DOs, cross-script bindings, EU namespace and PITR restore verified on this account; 1 GB vs 10 GB unresolved (accepted under the 1 GB planning policy); storage-billing state and usage metrics not evidenced | §17, §28 |
| G2   | Jurisdiction and object identity | **PASS** (API behaviour and identity); physical residency is a documented guarantee only; **EU approved by the PO as final production jurisdiction** | §18, §25 |
| G3   | Remote deployment                | **PASS** | §19 |
| G4   | Resource accounting / budget     | **PARTIAL** — SQL counters measured remotely; billing/dashboard equivalence **NOT VERIFIED** | §20, §26 |
| G5   | Integration-test tooling         | **PASS** (isolated copy; not rerun) | §6 |
| G6   | Point-in-time recovery           | **PASS** for restore-to-bookmark on a synthetic object; time-based bookmark inconclusive, undo and 30-day retention not exercised | §27.1 |
| G7   | Private storage Worker           | **PARTIAL** — no deployed targets and platform error 1042 observed; no dashboard confirmation supplied; both Workers now deleted | §19.3, §27.2 |

Overall: **CONDITIONAL** — see §28.

## 2. G1 — Plan entitlements and platform limits

Sources, all fetched 2026-12-03:
[limits](https://developers.cloudflare.com/durable-objects/platform/limits/),
[pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/),
[SQLite storage API](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/),
[data location](https://developers.cloudflare.com/durable-objects/reference/data-location/),
[migrations](https://developers.cloudflare.com/durable-objects/reference/durable-objects-migrations/),
[known issues](https://developers.cloudflare.com/durable-objects/platform/known-issues/),
[Workers limits](https://developers.cloudflare.com/workers/platform/limits/),
[workers.dev](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/),
[storage best practices](https://developers.cloudflare.com/durable-objects/best-practices/access-durable-objects-storage/).

| Item | Finding |
| --- | --- |
| SQLite DOs on Free | **[Documented]** (048a, pricing page) only SQLite-backed DOs can be created on Free. Account entitlement **[Unverified]**. |
| Free daily quotas | **[Documented]** 100,000 requests; 13,000 GB-s duration; 5 M rows read; 100,000 rows written; 5 GB stored (total). Reset 00:00 UTC. "If you exceed any one of the free tier limits, further operations of that type will fail with an error." The pricing page does not say these are account-wide; the storage figure is "5 GB (total)" and the limits page calls it "5 GB total Durable Objects storage" for Free accounts. Treat all as **account-wide** (conservative). Exhaustion fails DO operations only; no charge on Free, and no documented effect on KV or the Worker's non-DO routes. |
| Request accounting | **[Documented]** Workers Free: 100,000 requests/day (Error 1027 beyond). The Workers-limits page does not say whether DO RPC is a request or subrequest; the DO limits page lists no hard SQLite request cap and a ~1,000 req/s soft per-object limit. **[Unverified]** how one user request that RPCs into the DO is counted. |
| Rows | **[Documented]** "Deletes are counted as rows written"; "rows read/written … match D1" and every index update counts as an additional row (048a). COUNT behaviour is not documented. |
| Per-object storage | **[Documented, still inconsistent]** limits table: "10 GB" with no plan qualifier; the same page's FAQ: "10 GB on Workers Paid, or 1 GB on the Free plan"; footnote: Free accounts "limited to 5 GB total". The FAQ is the more specific statement, so **the planning ceiling stays 1 GB** for a Free account. The discrepancy is _not_ resolved by documentation alone; a successful small write cannot resolve it and none was attempted. Dashboard/support confirmation is a PO action. |
| Classes / Workers | **[Documented]** 100 DO classes (Free), 100 Workers per account (Free). Two Workers and one class are far inside both. |
| Storage billing | **[Documented]** SQLite storage billing "will be enabled in January 2026" (target 2026-01-07, "no earlier"). That date has passed; the account's current state **[Unverified]**. Free-plan storage billing semantics are not stated beyond the 5 GB total. |
| Migrations | **[Documented]** `new_sqlite_classes` creates SQLite-backed classes. Deleting a class "removes its namespace and all of its stored data permanently". For the newer `exports` mechanism, "rollbacks cannot cross a lifecycle change"; for the legacy `migrations` array the page says nothing about rollback — **do not assume code rollback reverses a schema/class migration**. This project would use the legacy `migrations` array (as in 048a); whether to adopt `exports` is a TASK-049 question. |
| Local development | **[Documented]** `wrangler dev` writes to DOs in memory unless the binding names `script_name`, in which case writes persist (consistent with 048a, where cross-script state persisted). |

**PO actions for G1** (cannot be resolved from here): in the Cloudflare dashboard confirm (a) the account is on Workers Free, (b) Durable Objects → SQLite is available, (c) the per-object limit shown (1 GB or 10 GB), (d) whether any storage billing banner applies, and (e) whether PITR and jurisdictions appear as available. Record the answers in §13.

## 3. G2 — Jurisdiction and object identity

- **[Documented]** API: `env.NS.jurisdiction('eu')` returns a namespace; `.idFromName(name)` on it yields a jurisdiction-bound ID. `newUniqueId({ jurisdiction })` exists but "Cloudflare does not recommend this approach". Values: `eu`, `us`, `fedramp`. The data-location page states **no plan requirement and no price** for jurisdictions. **[Unverified]** for this account.
- **Jurisdiction ≠ location hint.** A jurisdiction is a constraint ("only controls where the Durable Object itself runs and persists data"); a location hint is best-effort latency placement honoured only when the object is first created.
- **What EU jurisdiction does _not_ cover.** The Worker caller can run anywhere and reach the object from anywhere; the ID is "logged outside of the specified jurisdiction for billing and debugging purposes"; request termination (TLS, the app Worker, Cloudflare Access) is outside the constraint. So the guarantee is _storage and DO execution residency_, **not** end-to-end processing residency. The application server (SvelteKit Worker) and Access still process the data wherever Cloudflare routes the request.
- **Identity.** `idFromName('x')` on the default namespace and `jurisdiction('eu').idFromName('x')` produce different IDs (048a, documented). Changing jurisdiction after the first write therefore addresses a **different, empty object**; the old data is orphaned and no in-place jurisdiction change is documented. Migration would mean read-from-old / write-to-new through the same store Worker, with a per-user cut-over marker — new code, not a config switch. Treat the choice as **irreversible without a data migration**.
- **Local behaviour [Observed-local, 048a]:** workerd throws `Jurisdiction restrictions are not implemented in workerd.` Local runs prove nothing about residency. TASK-049 needs an explicit, visible configuration (e.g. `RESEARCH_JURISDICTION=eu|none`) that is **required** in deployed environments and only allowed to be `none` in local development, so a deployed Worker can never silently fall back to the default namespace.
- **User identifiers.** The DO name should be an opaque derivation of the authenticated subject (e.g. HMAC or hash with a server-side secret) rather than the raw ID, so object names never expose the identifier. The Cloudflare ID is logged outside the jurisdiction, which is a further reason not to use the raw subject.
- **Not done:** the EU namespace demonstration with synthetic objects (stable repeated derivation, separation from the default namespace). It is part of the remote proposal (§11). A successful call would show _API acceptance_, not physical location; the contractual/evidence position (Cloudflare's Customer DPA / Data Localization Suite documentation) must be gathered separately by the PO.

**Recommendation (proposed, for PO decision O12):** use `eu` if the account can use it without an upgrade, decided **before any production Research write**, with no fallback. If `eu` is unavailable on Free, stop and report; do not accept the default namespace silently.

## 4. G3 and G7 — Remote deployment and private storage Worker

**Done (read-only / local):**

- Name availability: `wrangler deployments list --name watchlist-spike-app` → "This Worker does not exist on your account [code: 10007]". The same check for `watchlist-spike-research-store` also reported no deployments. Both proposed names appear free. (Re-check immediately before deploying.) The existing production Worker `watchlist` was only read via the same read-only `deployments list` and was not changed.
- Isolated sources: TASK-048a fixtures were re-extracted verbatim by script into a temporary copy at `/tmp/spike48b/repo` (see the fixtures addendum). A storage-Worker config named `watchlist-spike-research-store` was prepared (`workers_dev:false`, `preview_urls:false`, no routes, default `fetch` → 404).
- **Deployment failure gate [Observed-local, mock]:** `spike-48b/scripts/deploy-ordered.mjs` runs the store deploy command first and runs the app command only on exit 0. With `STORE_DEPLOY_CMD='exit 3'` the script exited 3 and the app command did **not** run; with a succeeding store command the app command ran and the script exited 0. (Commands are injected via environment variables so no real deployment was involved.) The future `npm run deploy` should have this shape.

**Documented switches for a private storage Worker** (not yet verified remotely):

| Surface | Switch | Status |
| --- | --- | --- |
| workers.dev | `"workers_dev": false` — "When you redeploy your Worker with this change, the workers.dev route will be disabled." | **[Documented]**, **[Unverified]** remotely |
| Preview URLs | `"preview_urls": false` | The workers.dev page does not mention this key; it must be confirmed in current Wrangler docs/config schema and in the dashboard after deploy |
| Version / Deployment URLs | the workers.dev page states disabling workers.dev "does not disable" Version URLs, Preview URLs or Deployment URLs and gives no switch | **Open** — may be a platform-managed URL that cannot be disabled |
| Routes / custom domains | none configured | **[Unverified]** until inventory |

The page does not state what a Worker with `workers_dev:false` and no routes exposes. An application-generated 403/404 is **not** evidence; the checks that must be run after a real deploy are: dashboard Settings → Domains & Routes (workers.dev, preview URLs, routes, custom domains), `curl` against `https://watchlist-spike-research-store.<account-subdomain>.workers.dev/` (expecting a platform-level "not found"/no route, not an application response), and against any version/preview URL the dashboard lists. If a platform-managed URL stays reachable, the storage Worker's default `fetch` returning 404 for everything (and no DO `fetch` surface) is the compensating control and must be documented as such.

**Not done (blocked on approval):** remote deployment of both Workers; typed cross-script RPC remotely; read-after-write and persistence across invocations on Cloudflare; compatible redeployment; remote conflict/append/retry/rollback/isolation checks; old-app/new-store rollout compatibility; the protected test mechanism.

**Proposed ordering and rollout notes (design, not verified):**

1. Deploy the storage Worker first; it owns the class and the `new_sqlite_classes` migration. The app binding carries `script_name` and no migration.
2. Deploy the app second. Whether a binding to a not-yet-deployed script is accepted is **[Unverified]** — this ordering is a precaution; the remote test (§11) establishes it.
3. **Old app / new store:** store RPC changes must be additive (new methods, optional fields) so the previously deployed app keeps working between the two deploys. Removing or renaming an RPC method requires two releases.
4. **Rollback:** the app can roll back independently. A store code rollback restores old code but **not** a migrated schema or class; make SQL schema changes additive with a `schema_version` in `meta` and forward-only migrations.

## 5. G4 — Resource accounting and storage budget

### 5.1 Method

Fixture `MeasureStore` (verbatim in the fixtures addendum) in the isolated copy, real SQLite under workerd 1.20261129.1 via `@cloudflare/vitest-plugin`. Synthetic schema, **not** the Research schema: `review(id TEXT PK, symbol, seq, body, revision)` with a unique `(symbol, seq)` index, a `symbol_summary` row per symbol, and a user counter. Bodies are 4,000 bytes of 2-byte UTF-8 characters (`é`) to include encoding cost. Numbers are `SqlStorageCursor.rowsRead/rowsWritten` (SQL counters), **not billing**. No remote measurements were taken.

### 5.2 Local results [Observed-local]

| Operation | Existing rows for the symbol | rowsRead | rowsWritten |
| --- | --- | --- | --- |
| Insert one `review` row | any | 0 | **3** (table + PK index + unique `(symbol,seq)` index) |
| Append, variant A: per-symbol `COUNT(*)` | 10 / 200 / 20 | **13 / 203 / 24** (= N + 3 or 4) | 5 |
| Append, variant B: maintained counter in `symbol_summary` | 10 / 200 / 20 | **4 / 4 / 4** | 5 |
| Edit latest review (lookup via summary, update) | any | 2 | 1 (no index column changed) |
| Summary read (`ORDER BY symbol LIMIT 100`) | 1 / 1 / 100 symbols | 1 / 1 / **100** | 0 |
| History page, keyset, 20 rows (`WHERE symbol=? AND seq<? ORDER BY seq DESC LIMIT 20`) | 12 / 202 / 22 | 12 / 20 / 20 | 0 |
| `COUNT(*)` over all reviews | 12 / 202 / 2,002 | **12 / 202 / 2,002** (= N) | 0 |
| `COUNT(*)` over `symbol_summary` | 1 / 1 / 100 | 1 / 1 / 100 | 0 |

Findings:

- **The 048a "~6 rows read per append" is superseded.** With `COUNT(*)` it is `N + ~4` (O(history)); with a transactionally maintained counter it is a constant **4 rows read, 5 rows written** (meta read, meta update, review insert incl. two index entries, summary upsert) in this schema. Recommend the maintained counter plus a unique `(symbol, seq)` index for ordering/keyset reads; unique-index conflicts then serve as a second consistency guard.
- Every `COUNT(*)` reads N rows locally. Whether billing counts them is **[Unverified]**; do not rely on a cheap count anywhere (per-user symbol count should come from a counter, or at most from the small `symbol_summary` table).
- Keyset history reads cost the page size, independent of depth.
- Seed workload sizes: 10 reviews → 77,824 B DB; 200 → 856,064 B; 2,000 reviews (100 symbols) → 8,327,168 B. That is about **4.1 KB per 4,000-byte review**, i.e. ≈ 3% overhead above payload for the table, two indexes and page granularity, dominated by the page-granular file (4 KB pages). 048a measured ≈ 360 B per small row.

### 5.3 Storage extrapolation (clearly labelled extrapolation)

Row ≈ payload × 1.03–1.1 + per-row overhead (~100–360 B depending on columns/indexes). The 048a design estimate of 6,340 B per review at the field maxima (comment 1,000 + monitoring focus 250 + URL 2,048 characters, worst-case 2–4 UTF-8 bytes per character) still governs the worst case:

| Scenario | Estimate | vs 1 GB ceiling | vs 500 MB proposal |
| --- | --- | --- | --- |
| Realistic (048 design: ≈2.9 MB/user) | ≈3 MB | 0.3% | 0.6% |
| Cap worst case: 1,000 symbols × 200 reviews × ~6.3 KB (design) | ≈1.27 GB | **exceeds** | **exceeds** |
| Worst case with 3-byte-heavy text, extra 10% index/page overhead | ≈1.4 GB | **exceeds** | **exceeds** |

The caps (200 reviews/symbol, 1,000 symbols) are kept as proposed business limits (O9b), but **they cannot guarantee that a single object stays below 1 GB at maximal field sizes**. A technical storage budget is therefore needed in addition to the business caps. No object was filled to a platform limit and no large remote datasets were generated.

### 5.4 Size API semantics and a proposed 500 MB budget [Observed-local]

- `sql.databaseSize` is page-granular (multiples of 4,096 B), includes the schema and free pages, and **updates inside an open transaction**: 200 inserts of 2,000-byte text moved it from 106,496 to 516,096 B before commit, and a thrown exception rolled it back to 106,496 B. So an in-transaction check observes the transaction's own pending growth.
- `PRAGMA page_count` is not permitted in the DO SQL API (error). `databaseSize` is the only size source.
- **Atomic admission is feasible.** `appendWithSizeBudget` checks `databaseSize + conservative_estimate > budget` inside one `transactionSync` and returns a rejection without writing. 40 concurrent 20 KB appends against a 400,000 B budget → 16 accepted, 24 rejected, final size 364,544 B (below budget; no overshoot). Concurrent callers are serialised by the DO, so the check is race-free.
- Rejection must be performed **before** any write (or by throwing a private sentinel caught outside the transaction — the 048a pitfall).
- **Actual-size vs byte accounting.** `databaseSize` includes free pages and index overhead, so it is an upper-bound-ish, authoritative measure but moves in 4 KB steps; a conservative per-row estimate (payload × 2 for UTF-8 worst case + fixed overhead) as headroom covers the granularity. Rows deleted by edits/pruning do not shrink the file immediately (free pages) — no deletion/pruning is proposed and none may be added silently.
- **Proposal (not an approved domain rule):** per-user technical budget **500 MB** against the conservative 1 GB ceiling, leaving ≥ 500 MB headroom for index growth, migration copies (a table rebuild temporarily doubles a table) and page overhead. Enforce with the atomic `databaseSize` admission check on every append/edit that can grow storage; reject with a **typed** result (e.g. `STORAGE_BUDGET_EXCEEDED`), never truncating or expiring history. Reads and deletes are unaffected. Because the 1,000 × 200 cap worst case (≈1.3 GB) exceeds the budget, **the budget, not the caps, is the real ceiling in pathological use**; realistic use is 100–200× below it.
- A reliable limitation: `databaseSize` is only trustworthy as a bound if the budget is far below the platform ceiling, which is why 500 MB (half of the conservative ceiling) is recommended rather than something near 1 GB.

### 5.5 Remote measurement and billing

**NOT VERIFIED.** Remote `rowsRead/rowsWritten` for the same workload, dashboard usage metrics, and the relation between SQL cursor counters and billed usage are not established. Do not claim billing equivalence. If dashboard granularity cannot attribute rows to a single object/Worker, the report must say so after the remote test.

**Free-tier capacity implication (using local counters as an upper-bound proxy):** per append ≈ 5 rows written; 100,000 rows written/day account-wide → on the order of 20,000 appends/day at most, shared by every user, plus edits. For a personal tool with a handful of users this is ample; exhaustion makes DO writes fail with an error until 00:00 UTC (valuation, KV-backed features are unaffected per the docs read, **[Unverified]** remotely).

## 6. G5 — Integration-test tooling

Isolated temporary copy of the real repository (`/tmp/spike48b/repo`: `tar` copy excluding `node_modules`/`.git`/`.svelte-kit`/`.wrangler`, then `npm ci`), so its real `vite.config.ts`, `vitest@4.1.11`, `wrangler@4.128.0` and lockfile were used. The real repository's `package.json`/lockfile were **not** changed.

| Check | Result |
| --- | --- |
| Version | `@cloudflare/vitest-plugin@1.10.2` is still the npm `latest` tag (checked 2026-12-03). Installed with `npm i -D --save-exact`. |
| Dependency tree | The plugin brings `miniflare@5.20261129.0-beta` / `workerd@1.20261129.1`, alongside the project's `wrangler@4.128.0` → `miniflare@5.20260831.0-alpha` / `workerd@1.20260831.1`. **Two workerd binaries** are installed (≈ one extra runtime download). Compatibility date `2026-09-03` is accepted by both. |
| Dedicated config | `vitest.research-store.config.ts` (`cloudflareTest({ wrangler: { configPath } })`, `include: tests/integration/**`). |
| Single-Worker real-SQLite tests | 5/5 pass: conflicting edits (exactly one succeeds) with two independent appends (both survive, revision 4, consistent summary); rollback after writes; retry-key reuse; user isolation; size probe; measurements; atomic budget admission. 10 consecutive runs → exit 0 ×10. |
| Cross-script RPC | `vitest.research-store.cross.config.ts` (second Worker via `miniflare.workers` + `durableObjects.scriptName`, `useSQLite: true`, storage Worker pre-bundled with esbuild) → 1/1; conflicting edits + independent appends via cross-script stubs; 10 consecutive runs → exit 0 ×10. |
| Existing tests unchanged | `npx vitest --run` in the copy: **48 files / 1,187 tests pass** both before and after adding the plugin and the integration config (the existing `vite.config.ts` projects and `include` globs are untouched; `tests/integration*` is outside `src/**`). |
| Dev deps | `vitest-plugin` only (exact pin). `esbuild` was available **transitively**; if cross-script bundling is kept in CI, depend on it explicitly or use `wrangler deploy --dry-run --outdir`. |
| Gotchas | Throwing RPCs may be reported as unhandled when called across the stub; call them via `runInDurableObject` (048a). `console.log` from tests needs `--disable-console-intercept` to be visible. `npm install` printed `install-scripts` warnings for `workerd`/`esbuild` postinstall; tests still ran (binaries resolved through optional platform packages), but CI should be checked on a clean runner. |
| Fallback | If the plugin cannot coexist later: the scripted `wrangler dev` supervisor (048a §7) with `--run` provides end-to-end coverage; `@cloudflare/vitest-pool-workers@0.23.0` is rejected (deprecated; required a lowered compatibility date). |

**Recommendation (O14, awaiting PO approval):** add `@cloudflare/vitest-plugin@1.10.2` (exact pin) as a devDependency in TASK-049, with `vitest.research-store.config.ts` and `npm run test:integration`; keep `npm run test` unchanged. This task does **not** add it.

**G5: PASS** for compatibility with the real Vitest setup in isolation. Residual: CI on a clean runner, the beta miniflare, and the second workerd copy remain PO-accepted risks.

## 7. G6 — Point-in-time recovery

**[Documented]**, not exercised:

- SQLite-backed DOs can "restore … to any point in time in the past 30 days" (SQL and KV storage).
- API: `ctx.storage.getCurrentBookmark()`, `getBookmarkForTime(date)` (within 30 days), and `onNextSessionRestoreBookmark(bookmark)`; recovery is applied only when the object **restarts** — "the application should typically invoke `ctx.abort()`". The call returns a bookmark for the instant before recovery so recovery can itself be undone.
- Not available in local development ("The PITR API is not supported in local development").
- **No plan restriction is stated** on the pages read; Free-plan entitlement, cost and the granularity of recovery points are **[Unverified]**.
- It is DO-level recovery of one object. It is distinct from Worker version rollback (code only) and from an external export/backup (the 048a design has none).

**Not demonstrated** (needs explicit approval, §11): baseline writes → capture bookmark → later mutation → restore → verify records, `revision`, retry keys.

**Data-loss window and semantics (design analysis):** restore discards every committed write after the chosen bookmark, including acknowledged ones. Because retry keys and revisions live in the same database, restored state forgets keys/revisions issued after the bookmark: a client retrying an acknowledged-but-lost create would create a duplicate rather than replay, and `revision` goes backwards, so a client holding a newer cached revision gets a conflict. The runbook must therefore: (1) prefer restoring to a bookmark taken immediately before a known-bad write; (2) record the pre-recovery bookmark; (3) tell the affected user their last changes may be lost and caches must reload; (4) restore **only** the affected user's object, never in bulk; (5) never restore from a client request.

**Proposed TASK-049 recovery strategy:** no automatic recovery endpoint; an operator-only procedure (Worker-owned admin RPC not reachable from the public app, or `wrangler`-driven) that takes an object name, a time, and calls `onNextSessionRestoreBookmark` then `ctx.abort()`; plus an optional per-user JSON export (read-only RPC) as an external backup that does not depend on PITR. Without a verified Free-plan PITR entitlement, the export is the only independent recovery path.

## 8. Developer and deployment workflow (proposed; scripts not changed)

The verified 048a supervisor (`supervise.mjs`: store first, IPv4/IPv6-safe readiness probing, process-group signal forwarding, failure propagation, no orphan `workerd`) is the basis for `npm run dev`. It was **not re-run** in this task.

| Script | Proposed responsibility |
| --- | --- |
| `npm run dev` | Supervisor: start the storage Worker (`wrangler dev -c src/research-store/wrangler.jsonc --port 8801`) then `vite dev`; one command, shared shutdown |
| `npm run gen` | `wrangler types -c wrangler.jsonc -c src/research-store/wrangler.jsonc` (typed cross-script binding; `check`/`build` need no change — 048a §3) |
| `npm run test` | Existing unit tests (unchanged discovery) |
| `npm run test:integration` | `vitest --run -c vitest.research-store.config.ts` (+ cross-script config), real SQLite |
| `npm run test:e2e` | Existing Playwright tests (mock `/api/*`; no store Worker needed) |
| `npm run build` | Existing |
| `npm run deploy` | `deploy-ordered.mjs` shape: deploy store, **then** app only on exit 0 |

Local state: the storage Worker's DO state lives under its own `--persist-to` directory (e.g. `.wrangler/state/research-store`), separate from the app's local KV; cleanup of the spike removes only `/tmp/spike48b`. The user's existing `.wrangler/state` must never be deleted.

## 9. Remaining implementation requirements for TASK-049 (not implemented)

Opaque DO naming from the authenticated subject; mandatory jurisdiction configuration with no silent fallback; maintained counters + unique `(symbol, seq)` index; atomic storage-budget admission with a typed rejection; all mutations as async-first then one synchronous `transactionSync`; unexpected RPC exceptions mapped to a generic `PERSISTENCE_ERROR` (never exception text); additive RPC and schema evolution with `schema_version`; carry-forward items from 048a §14 unchanged; the two-Worker `deploy` and `gen` scripts; `test:integration`.

## 10. Local cleanup and verification

- Temporary files live in `/tmp/spike48b` only (no repository file besides the documents listed below changed). They are left in `/tmp` for reproducibility until the PO decides; remove with `rm -rf /tmp/spike48b` (not run).
- Documentation changes: this report, the fixtures addendum, and short supersession notes in `ARCHITECTURE.md` §35.2 and the design document.
- Verification results are in §14.

## 11. Remote action proposal — awaiting explicit PO approval (nothing executed)

> **Superseded/updated by Part B:** steps 1–4 were authorized and executed on 2026-12-11 (§19–§20); PITR restoration (step 5) and cleanup (step 6) were **not** authorized and remain pending (§21, §23). The text below is the original proposal, preserved.

**Not authorised yet.** Scope, for the PO to approve, modify or reject:

- **Account/environment:** the Cloudflare account currently authenticated in Wrangler (OAuth; Free plan assumed — the PO must confirm). Two new Workers only: `watchlist-spike-research-store` and `watchlist-spike-app`. The production Worker `watchlist`, its KV namespace, routes, Access policies, bindings and secrets are not touched.
- **Cost:** none expected on Free (no paid service is enabled; no plan upgrade). Usage: a few thousand DO requests and < 20,000 SQL rows written, well inside the daily Free limits, shared account-wide.
- **Steps (each needs approval):**
  1. `wrangler deploy -c <tmp>/store/wrangler.jsonc` (storage Worker, `new_sqlite_classes` migration `v1`, `workers_dev:false`, `preview_urls:false`, no routes).
  2. Private-access checks on the storage Worker (dashboard + unauthenticated `curl` of the workers.dev/preview/version URL candidates).
  3. `wrangler deploy -c <tmp>/app/wrangler.jsonc` (app Worker bound by `script_name`). **Test mechanism needing approval:** a fetch handler on `workers.dev` that answers `404` unless a request carries a random bearer token generated locally and stored only as a Worker Secret via `wrangler secret put` (never logged, never committed). It exposes no unauthenticated mutation.
  4. Bounded RPC checks: read-after-write, persistence across invocations, a compatible redeploy, conflicting edits (exactly one succeeds), independent appends, retry keys, rollback, user isolation, remote `rowsRead/rowsWritten` for the §5 workload, and (if available without upgrading) the `jurisdiction('eu')` namespace with synthetic names. The jurisdiction call is confirmed or aborted before any further write.
  5. PITR demonstration on one disposable synthetic object (separate approval).
  6. Cleanup — separate approval: `wrangler delete --name watchlist-spike-app`, then `wrangler delete --name watchlist-spike-research-store` (this permanently deletes its Durable Object data, which is intended), followed by inventory (`wrangler deployments list`, dashboard Workers list, `curl` of the former URLs). Approval for creation does not imply approval for deletion or PITR.
- **Stop conditions:** a missing entitlement, any prompt to upgrade, or a name collision at deploy time.

## 12. Verdict and TASK-049 readiness

**CONDITIONAL.** Established: local feasibility (048a), integration-test tooling in the real Vitest setup, the deploy-ordering gate (mock), local resource measurements, atomic storage-budget admission feasibility, and documentation findings for limits, jurisdiction and PITR. **Outstanding blockers:** G1 account entitlements; G2 jurisdiction demonstration/decision; G3/G7 remote deployment and private-access evidence; G4 remote and billing evidence; G6 PITR demonstration; PO decisions in §13.

**TASK-049 cannot proceed.** It requires an explicit architecture release by the PO after the blockers are closed or explicitly accepted.

## 13. PO decision register

> **Superseded/updated by Part B:** decisions received on 2026-12-11 are recorded in §22; this table is the pre-decision state.

| # | Decision | State |
| --- | --- | --- |
| O6 | SQLite-backed DO per user | **Recommended; awaiting PO confirmation** (not received) |
| O6c | Embedded SQLite as an exception to "no relational DBMS" (§4.2) | **Recommended; awaiting PO confirmation** |
| O12 | EU jurisdiction (no fallback) | **Recommended if available without upgrade; awaiting remote evidence and PO confirmation** |
| O14 | `@cloudflare/vitest-plugin@1.10.2` as test devDependency | **Recommended; awaiting PO confirmation** (compatibility now shown in isolation) |
| O15 | Second Worker and two-process local development | **Recommended; awaiting PO confirmation** |
| O16 | Reject normalized Source URLs containing `\` or `"` | **Recommended; awaiting PO confirmation** (implemented in TASK-048) |
| O17 | Explicit edit intent (`null` clears frequency; `PUT` requires explicit fields) | **Recommended; awaiting PO confirmation** |
| O9b | Caps 200 / 1,000 | Keep as business limits; add the technical budget below |
| Budget | **Proposed** 500 MB per-user technical storage budget under a conservative 1 GB ceiling, atomic admission via `databaseSize`, typed rejection, no silent deletion | **Proposal, not an approved domain rule** |
| Remote | Approval of §11 (deploy, test mechanism, EU namespace, PITR, cleanup — each separately) | **Pending** |
| G1 | Dashboard confirmation of plan, SQLite DO, per-object limit, PITR/jurisdiction availability | **Pending (PO action)** |

No confirmation has been received for any item above; none is recorded as approved.

## 14. Verification

Executed from the real repository after all documentation edits: see the completion report in the task conversation for the exact commands and results (`npm run test`, `npm run test:e2e`, `npm run check`, `npm run lint`, `npm run build`). The isolated integration tests were run in `/tmp/spike48b/repo` as described in §6.

## 15. Resource inventory and cleanup status

> **Superseded/updated by Part B:** remote resources now exist; see §23. The table below was true on 2026-12-03 only.

| Resource | Created | Status |
| --- | --- | --- |
| Remote Workers, versions, routes, DO objects, secrets | **None** | Nothing to clean up remotely |
| `/tmp/spike48b` (local temporary copy, node_modules, dist, state) | Yes | Left in place for reproducibility; delete with `rm -rf /tmp/spike48b` |
| Repository working tree | Only documentation edits | No production configuration, package or lockfile change |

## 16. Deviations and unverified claims

- The remote gates were not executed because they require PO approval that was not given in this session.
- Documentation was read through a summarising tool; exact wording must be re-verified.
- Local SQL counters are not billing. Local `databaseSize` behaviour might differ on Cloudflare.
- The supervisor was not re-run; `wrangler` 4.128.0 is installed while 4.170.0 exists — whether newer Wrangler changes any switch (e.g. a Version-URL option) was not tested and no upgrade was made.

---

# Part B — Authorized remote phase (2026-12-11)

Authorization (TASK-048b continuation): steps 1–4 of §11 — deploy the private storage Worker and the token-protected app Worker, verify cross-script RPC and private access, EU jurisdiction, bounded correctness and resource checks — limited to `watchlist-spike-research-store` and `watchlist-spike-app`. **Not authorized:** PITR restoration, any deletion/cleanup, plan upgrades, production changes. Account identifiers, email and the workers.dev subdomain are deliberately omitted (`<account-subdomain>`).

Pre-flight (immediately before deployment): `wrangler whoami` confirmed the same OAuth-authenticated account as in Part A; `wrangler deployments list --name <each name>` returned "This Worker does not exist on your account [code: 10007]" for both names. Workers account scope used by Wrangler: `workers (write)`, `workers_scripts (write)`, `workers_kv`, `workers_routes` — no other resource type was touched.

Environment: wrangler 4.128.0 (4.173.1 available; not upgraded), workerd 1.20260831.1 locally; compatibility date 2026-09-03; Node v26.8.1.

## 17. G1 — Entitlements and limits (rechecked 2026-12-11)

### 17.1 PO dashboard observations (account-specific evidence, as reported by the PO)

| Observation                                                               | Interpretation (what it does and does not establish)                                                                                                                                                                                   |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Active subscription: **Free**                                             | Account is on Workers Free (consistent with the Worker deploys succeeding without any paid prompt).                                                                                                                                      |
| Workers: 100,000 requests/day                                             | Workers Free limit, matches the docs.                                                                                                                                                                                                    |
| SQLite allowance: 5 M reads/day, 100,000 writes/day, 5 GB; "up to 10 databases" | The first three match the Durable Objects Free quotas. The **"10 databases" figure is _not_ evidence of a Durable Object limit**: this spike created about 130 SQLite-backed objects (§19.4) without error, so no 10-object limit applies to Durable Objects. It most likely describes D1 databases. |
| Observability: 0.50 GB logs ingestion/day, unused                         | Logging quota, unrelated to SQLite storage. Note: the spike Workers do not enable observability (no `observability` block), so no log ingestion was caused.                                                                              |
| No Regional Services / Customer Metadata Boundary / Geo Key Manager; no zones; Data Localization Suite not in Free | These are zone/enterprise products, **distinct from** Durable Object namespace jurisdictions, which worked without any of them (§18). They also mean there is no contractual/DLS residency guarantee beyond the DO documentation. |
| D1 Time Travel: 7 days on Free                                            | D1 feature ([docs](https://developers.cloudflare.com/d1/reference/time-travel/): "within the last 7 days on the Workers Free plan or 30 days on the Workers Paid plan"; the page does not mention Durable Objects). **It is not Durable Object PITR** and says nothing about DO retention. |

### 17.2 Documentation recheck (retrieved 2026-12-11 through a summarising fetch tool; re-read live pages before TASK-049)

| Topic                         | Finding and source                                                                                                                                                                                                                                                                                                    |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Requests (Free)               | [pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/): 100,000/day; includes "HTTP requests, RPC sessions, WebSocket messages, and alarm invocations". **Each RPC method call on a stub is its own session and counts as one request.** Soft 1,000 req/s per object ([limits](https://developers.cloudflare.com/durable-objects/platform/limits/)). |
| Duration, rows (Free)         | 13,000 GB-s/day; 5 M rows read/day; 100,000 rows written/day; 5 GB stored (total). Reset 00:00 UTC. "If you exceed any one of the free tier limits, further operations of that type will fail with an error." Deletes count as rows written. The pricing page still does not state how indexes or `COUNT(*)` are counted (048a quoted "every row update of an index counts as an additional row" from the pricing/D1 text). |
| Objects/classes               | "Number of Objects: Unlimited (within an account or of a given class)"; **100 classes per account on Free**. No per-account database-count limit is stated for Durable Objects.                                                                                                                                         |
| Storage per object            | Limits **table**: "Storage per Durable Object: 10 GB" (no plan split). **FAQ**: "Each SQLite-backed Durable Object has a storage limit of 10 GB on a Workers Paid plan" and, for overflow, "(10 GB on Workers Paid, or 1 GB on the Free plan)". Footnote: Free accounts are "limited to 5 GB total Durable Objects storage". The page metadata shows `dateModified` 2026-11-13. **Unresolved:** the inconsistency persists; no account-specific evidence resolves it. **Planning ceiling stays 1 GB.** The application budget stays 500,000,000 bytes. |
| Storage billing               | Pricing page still says billing "will be enabled in January 2026 (target 2026-01-07)"; current account state **not verifiable from documentation** — PO should check the dashboard billing section.                                                                                                                         |
| Jurisdiction                  | [data location](https://developers.cloudflare.com/durable-objects/reference/data-location/): no plan requirement or price stated. Demonstrated to work on this Free account (§18).                                                                                                                                      |
| PITR                          | [SQLite storage API](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/): "any point in time in the past 30 days" for the object's embedded SQLite database; **no plan restriction stated**; "not supported in local development"; restart via `ctx.abort()`. This is separate from D1 Time Travel (7 days on Free). Entitlement to _restore_ is not verified (§21). |

Classification: **Documented** = the above; **account-specific (PO)** = §17.1; **experimentally verified on this account** = SQLite DO creation (Free), cross-script bindings, EU namespace, `getCurrentBookmark`. **Not verified:** the actual per-object ceiling, billing state, restoration, billable usage.

## 18. G2 — EU jurisdiction (experiment result)

Synthetic object name `jur-r1`, scenario `jurisdiction`, run through the deployed app Worker:

| Check                                                               | Result                                                                                                       |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `env.SPIKE_STORE.jurisdiction('eu')` on a cross-script namespace   | **Accepted** (no error, no paid prompt)                                                                      |
| Repeated `idFromName(name)` derivation, default namespace          | Stable (identical IDs)                                                                                        |
| Repeated `idFromName(name)` derivation, EU namespace               | Stable                                                                                                        |
| EU ID vs default ID for the same name                               | **Different**                                                                                                 |
| Bounded storage operation on the EU object (append, read, re-acquire stub, read) | `append` ok; 1 record; re-acquired stub reads the same 1 record                                       |
| Default-namespace object of the same name                           | Empty (0 records) — separate object, as documented                                                           |
| Runtime-reported object jurisdiction (`ctx.id.jurisdiction`)        | `"eu"`                                                                                                        |
| Local workerd (Part A / local smoke test)                           | Throws `Jurisdiction restrictions are not implemented in workerd.` — confirmed again this phase               |

Interpretation and limits:

- This shows the API works on a Free account and that identity is stable and distinct. It is **not independent proof of physical location**. The documented guarantee is only that the constraint "controls where the Durable Object itself runs and persists data"; the Worker callers can run and terminate requests anywhere, the object ID is "logged outside of the specified jurisdiction for billing and debugging purposes", and Regional Services / DLS (not available on this account) govern request termination. SvelteKit/Access processing is **not** covered. No contractual evidence (DPA) was gathered; that remains a PO action.
- **Changing jurisdiction later** addresses a different, empty object (verified: the EU object and the default object of the same name are independent). Existing data is orphaned; a change needs an explicit copy through the store Worker (read from old namespace, write to new, per-user cut-over marker, then retire the old object), which is new work and has a dual-write/lag window. Treat it as irreversible without a migration.
- **Required decision (O12 final):** the PO must confirm `eu` (or an alternative) explicitly **before the first production Research write**. The code must require an explicit jurisdiction setting in deployed environments, allow "none" only in local development, and never fall back silently.
- User identifiers were not exposed: names are synthetic; the object ID is a hash.

## 19. G3 and G7 — Remote deployment, private access and correctness

### 19.1 Deployment ordering and migration (actual)

1. `wrangler deploy -c spike-48b/store/wrangler.jsonc` → "Uploaded watchlist-spike-research-store"; **"No targets deployed for watchlist-spike-research-store"** (no workers.dev, no routes); version `e4890e57…`. The migration `v1` (`new_sqlite_classes: [SpikeStore, MeasureStore]`) applied on first deployment; both classes were then exercised successfully.
2. `wrangler deploy -c spike-48b/app/wrangler.jsonc` only after (1) succeeded → deployed to its workers.dev target; bindings printed as `SpikeStore, defined in watchlist-spike-research-store`. Binding by `script_name` to an **already deployed** store worked. The reverse order (binding to a not-yet-existing script) was **not** tried and not needed; remaining a precaution.
3. Secret `SPIKE_TOKEN` was created with `wrangler secret put … < <0600 file>` — this creates an additional app version (so the app has more versions than deploys).
4. Compatible redeployment: the store was redeployed (new version, no schema/class change, migration tag unchanged → no migration re-run) while the **old** app version kept running; the old app + new store call (`persist-read`) succeeded, and then the new app deployed and the same data was read again. Later a second redeploy with an additive RPC method (`pitrProbe`) was done through `deploy-ordered.mjs` with the real commands (store then app); prior data still read correctly. This is evidence for additive-RPC compatibility during a rollout. A breaking RPC change was not tested.
5. Failure gate: preserved mock evidence from §4 (store failure → app deployment not run). No remote resource was damaged to demonstrate it.
6. Typed binding: `wrangler types -c app/wrangler.jsonc -c store/wrangler.jsonc` generated `SPIKE_STORE: DurableObjectNamespace<import("./store/src/worker").SpikeStore>`, and `tsc --strict` passed for both Workers (the app uses typed RPC results; an RPC type error on a bad call is a compile error).
7. Rollback limitation (documentation only, not exercised): Worker code can be rolled back per version; migrations/class lifecycle are not reversed by redeploying older code, and class deletion permanently deletes data.

### 19.2 App Worker authentication checks (before any authenticated run)

| Request                                                              | Result                                                                  |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Secret not yet configured, `Authorization: Bearer x`                 | **404** (fails closed)                                                  |
| After `secret put`: no auth / wrong token / `GET /` / authed `GET /run` | **404**                                                              |
| Valid token, unknown scenario / oversize body                        | 400 (bounded: 512-byte body limit, fixed scenario allow-list, run id `^[a-z0-9-]{1,24}$`) |
| Valid token, valid scenario                                           | 200 JSON                                                                 |

Observation: for a few seconds after `secret put`, an authenticated request still returned 404 (secret propagation); retrying succeeded. This is fail-closed behaviour. The token (64 hex characters from `openssl rand`) is stored only as the Worker Secret and in a `0600` file under `/tmp/spike48b/private/` for the test client; it was never placed in a URL, argument, source file, or this report. The app exposes no arbitrary SQL or arbitrary RPC dispatch; failure details are mapped to `PERSISTENCE_ERROR` without exception text.

### 19.3 Storage Worker reachability (G7)

| Probe (harmless unauthenticated `GET`)                                                   | Observation                                                                                  |
| ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `https://watchlist-spike-research-store.<account-subdomain>.workers.dev/` (and `/anything`) | HTTP 404, 17-byte body **`error code: 1042`** (platform/edge error)                       |
| Short-prefix preview-style URL `https://e4890e57-watchlist-spike-research-store.<account-subdomain>.workers.dev/` | Same 404 / `error code: 1042`                                          |
| Full-version-ID-prefixed hostname                                                         | No response (hostname label too long; not a usable probe)                                   |
| Control: nonexistent Worker name on the same subdomain                                    | Identical 404 / `error code: 1042`                                                           |
| Control: app Worker (workers.dev enabled), unauthenticated                                | HTTP 404 with the Worker's own 9-byte body `Not found` (different body, `content-type` without space) |
| `wrangler deploy` output for the storage Worker                                           | "No targets deployed"                                                                        |

Interpretation: the storage Worker's own fetch handler (which would answer a 9-byte `Not found`) is **not reached**; the response is indistinguishable from a nonexistent Worker. That supports "no public workers.dev endpoint and no preview URL in the short form" and is not an application-level 404. Limits: (a) the version-URL/preview-URL pattern was inferred, not read from the dashboard — no positive control exists showing that URL form _would_ resolve if enabled; (b) deployment URLs are not documented with a switch; (c) the platform API's actual subdomain/preview flags were not read. **PO action:** open the storage Worker's Settings → Domains & Routes in the dashboard and confirm that workers.dev, preview URLs, routes and custom domains all show disabled/none. Residual exposure: **none observed**; (a)–(c) remain verification gaps, not observed exposure.

The service-binding/DO RPC path from the app is the only access path exercised, and the storage Worker exposes no public storage operations.

### 19.4 Remote correctness and transaction results (bounded)

Reusing the 048a scenarios at reduced volume (`correctness` ×3 invocations of 10 repetitions each; each repetition uses fresh synthetic objects; about 35 RPC calls per repetition):

| Check                                                                                         | Result (30 repetitions)         |
| --------------------------------------------------------------------------------------------- | ------------------------------- |
| Conflicting edits at the same revision: exactly one succeeds (concurrent with two independent appends) | **30/30**                |
| Both acknowledged independent appends survive; 3 records, revision 4, summary consistent      | **30/30**                       |
| Read-after-write (immediate read reflects the append)                                          | **30/30**                       |
| Rollback: sentinel-thrown expected rejection after writes (state unchanged) **and** unexpected thrown SQL/platform error (state unchanged) | **30/30** |
| Unexpected RPC exception mapped to `PERSISTENCE_ERROR`; message text did not leak ("injected") (also `unexpected` scenario ×1) | **31/31** |
| Retry key: 4 concurrent identical creates → 1 record, 1 original + 3 replays; same key with different payload → `RETRY_KEY_REUSED` | **30/30** |
| Atomic capacity: 8 concurrent appends with capacity 3 → exactly 3 succeed, 3 rows              | **30/30**                       |
| User isolation: distinct object IDs, no cross-read, cross-edit → `NOT_FOUND`                   | **30/30**                       |
| Persistence across separate invocations and across redeployments (`persist-write`/`persist-read`, replay of key P1) | 4 reads over 3 redeployments — all consistent |
| Failures                                                                                      | **0**                           |

No negative control (the "return a rejection from inside the transaction" pitfall) was re-run remotely; it was shown locally in 048a. Intermittent failures were not seen, but 30 repetitions is a bounded sample, not a stress test. Objects created: about 130 (30 reps × 4 per-rep objects plus the single-purpose ones), none near any limit — which also disproves any 10-object limit for Durable Objects.

## 20. G4 — Remote resource counters, billing uncertainty and the storage budget

### 20.1 Remote SQL cursor counters (`measure` scenario; fresh objects; same fixture as the local run)

| Operation (existing rows for the symbol → counters)                        | Local (Part A §5.2)         | **Remote**                  |
| -------------------------------------------------------------------------- | --------------------------- | --------------------------- |
| Seed 10 / 200 / 20×100 symbols: rows written                                | 33 / 603 / 6,201            | **33 / 603 / 6,201**        |
| Append with per-symbol `COUNT(*)` (10 / 200 / 20 existing)                  | 13 / 203 / 24 read; 5 written | **13 / 203 / 24** read; **5** written |
| Append with maintained counter                                              | 4 read; 5 written (constant) | **4** read; **5** written (constant) |
| Edit latest review                                                           | 2 read; 1 written           | **2 / 1**                   |
| Summary read (1 / 1 / 100 symbols)                                           | 1 / 1 / 100                 | **1 / 1 / 100**             |
| Keyset history page (20) at 12 / 202 / 22 rows                                | 12 / 20 / 20 read           | **12 / 20 / 20**            |
| `COUNT(*)` over all reviews (12 / 202 / 2,002 rows)                           | N read                      | **12 / 202 / 2,002**        |
| Index maintenance: one `review` insert writes table + PK index + unique `(symbol, seq)` index | 3 rows       | **3 rows** (6,201 written = 2,000×3 + 100 summary×2 + 1 counter)   |
| Database size: 10 / 200 / 2,000 reviews (4,000-byte bodies)                   | 77,824 / 856,064 / 8,327,168 B | **81,920 / 860,160 / 8,339,456 B** |

The remote counters equal the local ones, so the local analysis (maintained counter: constant 4 read / 5 written; `COUNT(*)`: N + ~4) holds on Cloudflare as **SQL cursor counters**. Remote database files are 4–12 KB larger (one extra page of overhead on a fresh DB), i.e. ≈ 4.17 KB per 4,000-byte review including both indexes. The maintained-counter variant is **accepted by the PO** (§22) on the condition that it is updated atomically with the mutation and that there is no independent mutable projection.

### 20.2 Quota consumption and billing evidence

- Measurement interval: single-session, 2026-12-11 ≈ 16:36–16:50 UTC (after the 00:00 UTC reset). Baseline account usage was not read (no dashboard access from this environment); a clean baseline is plausible because production uses no Durable Objects, but this is **not verified**.
- Estimated consumption (from counters and call counts; **estimate**): ≈ 1.4–1.6 k Durable Object RPC requests (each RPC call is one request per the pricing page) — about 1.5% of 100,000; **≈ 9–11 k rows written** (mostly the 6.9 k seed; includes rolled-back probe work whose billing treatment is unknown) — about 10% of 100,000; **< 20 k rows read** — < 0.5% of 5 M; stored data ≈ 15–20 MB of 5 GB. Worker (app) requests: ≈ 60 including probes.
- **Billing/dashboard equivalence: NOT VERIFIED.** The runtime counters are cursor values; whether rolled-back work, index maintenance and `COUNT(*)` reads are billed identically is not established, and the account metrics were not accessible here. **PO action:** open the Durable Objects metrics for 2026-12-11 (UTC) and record requests, rows read and rows written and the delay before they appear; compare with the estimates above. Because this account has no other Durable Object usage, attribution to this spike should be unambiguous if the dashboard shows data.
- Exhaustion behaviour was not tested (not authorized and not needed).

### 20.3 Remote `databaseSize` and atomic budget admission (synthetic 400,000-byte budget)

| Check                                                                                         | Result                                                                                       |
| --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| 40 concurrent 20,000-byte appends against a 400,000-byte budget (admission check inside the transaction using `databaseSize + 2×payload`) | **16 accepted, 24 rejected; final `databaseSize` 368,640 B (< budget); no overshoot** |
| `databaseSize` inside an open transaction after 200 inserts (rolled back)                      | 778,240 B inside the transaction → **368,640 B after rollback** (identical to before)        |
| `PRAGMA page_count`                                                                            | Rejected by the API (no pragma access) — `databaseSize` is the only size source             |
| Storage-**reducing** correction at the boundary: `UPDATE review SET body='x'` on a 20,000-byte row | **Allowed** (1 row written); `databaseSize` fell 368,640 → 352,256 B immediately         |

Findings for TASK-049 (design recommendations, not implemented):

- `databaseSize` is page-granular (4 KB multiples), counts index and free pages, and is transaction-consistent, so an in-transaction admission check against the `500,000,000`-byte budget is atomic and race-free (the object serialises requests).
- **Storage-neutral/reducing corrections remain possible** if admission is computed on the **delta**: an edit that does not increase the stored payload (new UTF-8 byte length ≤ old) must be admitted even when `databaseSize + conservative_margin` would exceed the budget; only operations whose estimated growth would cross the budget are rejected with a typed result (e.g. `STORAGE_BUDGET_EXCEEDED`). Observed: a shrinking `UPDATE` frees pages immediately. A same-size edit can still temporarily allocate pages (copy-on-write) — verify with a boundary test in TASK-049; the margin must therefore be small but non-zero (≥ a few pages), and rejection must be decided before any write.
- Appends and edits that grow beyond the budget are rejected; the user can still reduce an existing review's text or read everything. **No automatic deletion, truncation or expiry.** Deleting history is not a "correction" and is not proposed.
- The margin used in the test (2× payload) is conservative; the real rule should use the exact UTF-8 byte length of the serialized row plus a fixed per-row index overhead (≈ 100–300 B measured/estimated) and a page-size slack.
- Budget exactly 500,000,000 bytes (PO decision, §22) is half the conservative 1 GB ceiling; the 1,000 × 200 cap worst case (~1.27 GB) means the budget, not the caps, is the binding limit in pathological use.

## 21. G6 — Point-in-time recovery (not executed; approval gate)

> **Superseded by Part C:** the experiment in §21.2 was approved and executed; results are in §27.1.

### 21.1 What was observed (read-only, remote)

- A read-only RPC `pitrProbe()` was added to the storage Worker (additive, redeployed through the ordered deploy script). On a fresh synthetic object: **`getCurrentBookmark()` succeeded** on this Free account and returned a 59-character string; **`getBookmarkForTime(now − 1 s)` failed with "This database has no history."** (twice, ~5 s apart). The second result is **inconclusive**: the object had just been created and had no earlier history, and the docs do not describe this error. Time-based bookmarks must be tested on an object with prior committed writes and elapsed time (done in the experiment below by using `getCurrentBookmark()` instead). **No restoration capability or retention was verified.**
- Local workerd does not support PITR ("not supported in local development"), so the experiment must be remote.

### 21.2 Exact proposed experiment (awaiting separate approval; nothing deployed or run)

**Subject:** one new synthetic object `pitr-exp-1` of `SpikeStore` (default namespace — EU not needed for this question), in `watchlist-spike-research-store`. No production object exists in this Worker.

**Preparation (requires approval because it deploys code):** redeploy the storage Worker, then the app, adding additive RPC methods `armRestore(bookmark)` (calls `ctx.storage.onNextSessionRestoreBookmark`) and `restart()` (calls `ctx.abort()`), plus three fixed app scenarios `pitr-baseline`, `pitr-mutate`, `pitr-restore`/`pitr-verify`. Source is preserved, **undeployed**, in the fixtures document.

| Step | Action                                                                                                              | Verification / expected                                                                                  |
| ---- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| 1    | Append 3 records with keys `K1..K3`; read                                                                            | 3 records, revision 3                                                                                    |
| 2    | `getCurrentBookmark()` → bookmark `B0`, returned to the test client (opaque string, no secret)                       | non-empty string                                                                                         |
| 3    | Wait ≥ 5 s, then: edit record 1, append two records with keys `K4`, `K5`; read                                        | 5 records, revision 6, record 1 edited                                                                   |
| 4    | `armRestore(B0)` → returns undo bookmark `U`; then call `restart()` (the in-flight call is expected to fail)         | undo bookmark returned; RPC error from `abort()` is expected and mapped to `PERSISTENCE_ERROR`           |
| 5    | Read object (new session)                                                                                            | **3 records, revision 3, record 1 unedited**                                                             |
| 6    | Replay `K3` / create with `K4`                                                                                       | `K3` replays; `K4` is **new** (idempotency for post-bookmark keys is lost); next revision is 4 (not 7)   |
| 7    | (Optional, only if separately approved) `armRestore(U)` + restart                                                    | state returns to the 5-record, revision-6 state — shows recovery is undoable                              |

**Impact/cost:** one synthetic object, ≈ 30 RPC requests and < 100 rows written; Free-plan; expected cost 0. The only data that can be lost is the post-`B0` writes of that single synthetic object. **Risks:** the restore API restarts the object; if the Free plan disallows the call, it fails and nothing changes. **Stop condition:** any error other than the expected abort, or any paid prompt.

**Design consequences to document regardless of the result:** restore discards acknowledged writes after the bookmark, rewinds `revision` and forgets retry keys/revisions issued after it (§7); recovery must be operator-only, per object, and preceded by recording the undo bookmark. D1 Time Travel does not apply to Durable Objects.

## 22. PO decision register (updated 2026-12-11)

> **Superseded by Part C:** final decisions, including O12, are in §25.

Recorded from the TASK-048b continuation specification (the PO's written decisions). Items not listed there are **not** approved.

| #                   | Decision                                                                                                                                                                                                                                                                      | State                                                                                                        |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| O6                  | One SQLite-backed Durable Object per authenticated user                                                                                                                                                                                                                       | **Approved**                                                                                                 |
| O6c                 | Embedded SQLite permitted for Research data; existing Watchlists and Target Prices stay in KV; **no migration**                                                                                                                                                              | **Approved** (ARCHITECTURE §4.2/§5/§10 still to be updated by TASK-049's release, not here)                  |
| O12                 | EU jurisdiction preferred, conditional on availability without paid upgrade; final jurisdiction needs explicit PO confirmation after the experiment; no silent global fallback                                                                                                | **Condition met on this account (§18); final PO confirmation outstanding**                                    |
| O14                 | `@cloudflare/vitest-plugin@1.10.2` for isolated storage integration tests; keep the existing unit-test runtime; do not use `vitest-pool-workers`                                                                                                                              | **Approved** (dependency/lockfile change deferred to TASK-049; not made here)                                |
| O15                 | Second Worker accepted; unified local dev command and fail-fast deployment ordering required                                                                                                                                                                                 | **Approved** (mock fail-fast evidence §4; real ordered deploy exercised §19)                                 |
| O16                 | Accept TASK-048 Source URL validation, including normalized URL length and rejection of literal backslash and double quote                                                                                                                                                      | **Approved**                                                                                                 |
| O17                 | Accept TASK-048 explicit-intent semantics for frequency and override (explicit `null`, required intent fields on edits)                                                                                                                                                       | **Approved**                                                                                                 |
| Storage budget      | Exactly **500,000,000 bytes** per user Durable Object, in addition to 1,000 research symbols per user and 200 reviews per symbol; enforced atomically in TASK-049; never automatic deletion; investigate storage-neutral/reducing corrections at the boundary (§20.3)          | **Approved** (the 1 GB planning ceiling stays conservative; per-object platform limit unresolved)             |
| Maintained counters | Accepted when updated atomically with the mutation; no independent mutable projection                                                                                                                                                                                          | **Approved**                                                                                                 |
| O9b                 | Caps 200 reviews/symbol, 1,000 symbols/user                                                                                                                                                                                                                                    | Kept (now stated together with the byte budget)                                                              |
| O10b, O13           | Future-date tolerance (TASK-050); `MAX_USER_ID_LENGTH` security task                                                                                                                                                                                                          | **Still open — not inferred**                                                                                |
| PITR restoration    | Execute the §21.2 experiment                                                                                                                                                                                                                                                  | **Awaiting separate approval**                                                                               |
| Cleanup             | Execute the §23 deletion commands                                                                                                                                                                                                                                             | **Awaiting separate approval**                                                                               |
| G1 dashboard        | Per-object limit (1 vs 10 GB), storage-billing state, DO usage metrics for 2026-12-11                                                                                                                                                                                         | **Pending PO action**                                                                                        |
| TASK-049            | Release                                                                                                                                                                                                                                                                       | **Not released**                                                                                             |

## 23. Remote resource inventory and proposed cleanup (awaiting approval)

> **Superseded by Part C:** both Workers were deleted; evidence is in §27.2. The inventory below is the pre-cleanup state.

### 23.1 Inventory (as of the end of the executed phase)

| Resource                                                     | Detail                                                                                                                                                                                                                       |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Worker `watchlist-spike-research-store`                      | 3 versions (`e4890e57…`, `2bdae8f7…`, `d0ab4a25…`; current = latest). No routes, no workers.dev, preview URLs off. Migration `v1`: `new_sqlite_classes` `SpikeStore`, `MeasureStore`. ≈ 130 SQLite-backed objects (≈ 15–20 MB total). One object is in the EU jurisdiction namespace (`jur-r1`). |
| Worker `watchlist-spike-app`                                 | 4 versions (`33e378ab…` initial, `14316538…` created by the secret, `12d92960…` redeploy, `02ea19e7…` current, after the `pitrProbe` redeploy); workers.dev target **enabled**; preview URLs off; secret `SPIKE_TOKEN`. |
| Secret `SPIKE_TOKEN`                                         | Worker Secret on the app (value never recorded).                                                                                                                                                                              |
| Local files                                                  | `/tmp/spike48b/private/token` (0600; holds the test token), `/tmp/spike48b/repo` (temporary copy, `node_modules`, remote configs), `/tmp/spike48b/*.json` (measurement outputs).                                               |
| Production                                                   | Worker `watchlist`, its KV namespace, routes, Access policies, secrets: **untouched**.                                                                                                                                       |

**Operational concern while approvals are pending:** the app Worker's workers.dev endpoint stays reachable on the internet; every request without the valid bearer token returns 404 and the Worker accepts only fixed, bounded scenarios, but it will keep running (and consuming Free-tier requests only if someone calls it). It holds no production data. If cleanup is delayed, consider asking for early deletion of the app Worker alone; this would not affect the storage data needed for PITR.

### 23.2 Proposed cleanup commands (not executed; each needs explicit approval)

Order: app first (it depends on the store), then the store. Deleting the store Worker **permanently deletes all of its Durable Object namespaces and stored data** (≈ 130 synthetic objects, including the EU object) — acceptable only because it is all synthetic; do not use `--force`.

```bash
cd /tmp/spike48b/repo/spike-48b
npx wrangler delete watchlist-spike-app            # removes versions and secret SPIKE_TOKEN
npx wrangler delete watchlist-spike-research-store # permanently deletes classes + data
# verify
npx wrangler deployments list --name watchlist-spike-app            # expect: does not exist [code: 10007]
npx wrangler deployments list --name watchlist-spike-research-store # expect: does not exist [code: 10007]
curl -s https://watchlist-spike-app.<account-subdomain>.workers.dev/           # expect: error code: 1042
curl -s https://watchlist-spike-research-store.<account-subdomain>.workers.dev/ # expect: error code: 1042
# local
shred/rm -f /tmp/spike48b/private/token && rm -rf /tmp/spike48b
```

If the PITR experiment is approved it must run **before** cleanup.

## 24. Verdict, readiness and remaining uncertainties (Part B)

> **Superseded by Part C:** the final verdict and recommendation are in §28.

**CONDITIONAL.** Established remotely: SQLite-backed DOs, cross-script RPC, ordered deployment and compatible redeployment on this Free account; fail-closed token-protected app; the storage Worker is not reachable on workers.dev/short preview URLs (platform error 1042, same as a nonexistent Worker); EU namespace accepted with stable, distinct IDs; transactional correctness (0 failures in 30 repetitions); SQL counters identical to local; atomic budget admission and storage-reducing corrections.

Outstanding blockers before TASK-049 can be released: (1) PITR restoration is unverified (needs approval); (2) cleanup is pending approval and the temporary app remains reachable; (3) dashboard evidence for per-object limit, storage billing and usage metrics (PO); (4) final jurisdiction confirmation (PO); (5) dashboard confirmation of storage-Worker URL settings; (6) O10b and O13 remain open; (7) billing equivalence of SQL counters is unverified. TASK-048b is **not** marked Done.

Assumptions/deviations: the task's "approvals" were taken from the continuation specification; documentation was read through a summarising tool; the temporary directory `/tmp/spike48b` was partly purged by the system between sessions and was rebuilt from the repository plus the fixtures document (which doubled as a reproducibility check); a `pkill -f workerd` used to stop local smoke-test processes could have stopped unrelated `workerd` processes of the user (none were observed running before); a stray `npx tsc` call fetched an unrelated npm package into the npx cache (no project change).

---

# Part C — Final phase (2026-12-11): PITR, final decisions and cleanup

## 25. Final PO decisions (recorded from the PO's instruction; nothing else inferred)

| Decision | Final state |
| --- | --- |
| **O12 jurisdiction** | **Approved: EU.** Production Research Durable Objects must use `jurisdiction("eu")` **exclusively**; no silent fallback to the default global namespace; any future jurisdiction change requires an explicit migration strategy (§18: a different jurisdiction is a different, empty object) |
| Per-object planning ceiling | **1 GB retained** as the conservative ceiling; the 1 GB vs 10 GB documentation discrepancy is accepted as unresolved under that policy |
| Storage budget | **500,000,000 bytes** retained (approved), in addition to 1,000 symbols/user and 200 reviews/symbol |
| Maintained capacity counters | Retained (approved), updated atomically with the mutation, no independent mutable projection |
| Storage boundary | Storage-neutral and storage-reducing corrections must remain possible (§26) |
| PITR experiment (§21.2) | Approved and executed (§27.1); undo-restore (step 7) was **not** approved and was not run |
| Cleanup | Approved and executed (§27.2) |
| O6, O6c, O14–O17, O9b | As in §22 (approved / kept) |
| O10b, O13 | Still open; unrelated to these gates |
| TASK-049 | **Not released**; separate authorization required |

**Implementation requirement derived from O12 (for TASK-049):** deployed configuration must name the jurisdiction explicitly and fail closed if it is missing or not `eu`; only local development (workerd cannot emulate jurisdictions) may use the default namespace, through an explicit, visibly named development switch that cannot be enabled in a deployed Worker. Add a test that the production factory refuses the default namespace. Object names must be derived from the authenticated subject without exposing it (e.g. a keyed hash).

## 26. Logical data size vs physical `databaseSize` (storage boundary)

| | Logical size | Physical size (`sql.databaseSize`) |
| --- | --- | --- |
| Definition | Application-defined sum of UTF-8 byte lengths of the stored domain fields (comment, monitoring focus, URL, other text, fixed-width fields) | Bytes of the SQLite file: whole 4,096-byte pages, including table, **index** and overflow pages, free pages and per-object overhead |
| Source | Computed by domain/repository code, deterministic, independent of SQLite layout | Platform API; page-granular; **updates inside an open transaction and rolls back with it** (Part B §20.3) |
| Observed relation | 4,000-byte bodies | ≈ 4.17 KB per review including two indexes (8,339,456 B for 2,000 reviews); empty database ≈ 28–32 KB; remote files 4–12 KB larger than local at the same content |
| Behaviour on a reducing edit | Decreases by the exact byte delta | Fell 368,640 → 352,256 B on one shrinking update (overflow pages freed immediately); not guaranteed to shrink for every change or after deletes (free pages) |
| Role | Decides whether a correction is **storage-neutral or reducing** (`new ≤ old`) | Safety gate for the 500,000,000-byte budget and the 1 GB ceiling |

Recommended rule (proposal for TASK-049, **not implemented here**): inside the same `transactionSync` as the mutation, compute the logical delta first. **If delta ≤ 0, admit** the correction regardless of how close `databaseSize` is to the budget (it cannot meaningfully increase storage; no capacity rejection of neutral or reducing corrections). If delta > 0, admit only when `databaseSize + delta + indexOverhead + pageSlack ≤ 500,000,000`, else return a typed `STORAGE_BUDGET_EXCEEDED` result before any write. Physical overhead cannot be reduced deterministically, but the budget is half of the 1 GB ceiling, so physical overhead (indexes, copy-on-write pages, schema migrations that rebuild a table) is absorbed by the headroom. A same-size edit may transiently allocate pages; TASK-049 must test boundary behaviour at a small synthetic budget (as in §20.3) rather than assume it. No automatic deletion, truncation or expiry; deletion is not a "correction".

## 27. Final remote operations

### 27.1 G6 — PITR experiment, executed (object `pitr-exp-1`, plus isolation object `pitr-iso-exp-1`; synthetic)

Redeployment (approved): storage Worker then app Worker through the ordered deploy script; additive RPC methods `bookmarks`, `armRestore`, `restart`; fixed scenarios restricted to run id `exp-1` (any other run id returned `NOT_APPROVED`). One redeploy of the app was needed to fix a missing `await` on the restart call (an operator error caught before the experiment ran). No paid service was involved.

| Step | Observation |
| --- | --- |
| 1 Baseline | 3 records `K1..K3`, revision 3, summary count 3, consistent. Isolation object: 2 records (`I1`, `I2`) |
| 2 Bookmark | `getCurrentBookmark()` returned bookmark `B0` (opaque string of 4 hyphen-separated hexadecimal groups) |
| 3 Mutation (after ≥ 6 s) | Record 1 edited (`r1-EDITED`, revision 4); `K4`, `K5` appended; **revision 6, 5 records**, consistent. The isolation object also received `I3` (3 records) |
| 4 Arm + restart | `onNextSessionRestoreBookmark(B0)` returned an undo bookmark. `restart()` (`ctx.abort()`) made the in-flight RPC **fail as expected** |
| 5 Verify (new session) | **3 records, revision 3, record 1 back to `r1`, summary count 3, consistent** |
| 6 Idempotency/revisions | `K3` replays (`replay: true`); `K4` (acknowledged before restore) is **new** (`replay: false`) — post-bookmark idempotency keys are forgotten, as predicted; next revision is **4** (the revision moved backwards from 6) |
| 7 Subsequent write | New append succeeded (revision 5); final state 5 records, consistent |
| Isolation | The isolation object was **unchanged** by the restore: still 3 records including `I3`, written after `B0` |
| Time-based bookmark | `getBookmarkForTime(now − 3 s)` failed with "This database has no history." on every attempt (four attempts across two objects, up to ~10 s after writes). **Unexplained/unresolved**; the restore used `getCurrentBookmark()`, which worked. Do not rely on time-based recovery until it is tested over a longer interval |
| Not tested | Undo restore (`undo bookmark`), 30-day retention (documentation only), restore of an object holding a large database, effect on concurrent in-flight requests |

Classification: restore-to-bookmark on Free is **experimentally verified** for one synthetic object. Retention and plan terms remain **documented only**. The recovery operations were exposed only through the temporary token-protected app and are not part of any production API; no recovery endpoint may be added to the product (operator-only procedure, per §7).

### 27.2 Cleanup (executed; approved)

| Action | Result |
| --- | --- |
| `wrangler delete watchlist-spike-app` (no `--force`) | "Successfully deleted watchlist-spike-app" (its versions and secret `SPIKE_TOKEN` go with the Worker) |
| `wrangler delete watchlist-spike-research-store` (no `--force`) | "Successfully deleted watchlist-spike-research-store" (its Durable Object classes and ≈ 130 synthetic objects, including the EU object, permanently deleted — approved) |
| `wrangler deployments list --name` for both | "This Worker does not exist on your account [code: 10007]" (app: also `versions list`) |
| Unauthenticated `GET` of the app workers.dev URL, the store workers.dev URL and the short preview-style URL | All HTTP 404 with body `error code: 1042` (the platform's response for a nonexistent Worker) |
| Authenticated-style `POST` to the former app URL | `error code: 1042` — no Worker answers |
| Production Worker `watchlist` | Still present (read-only `deployments list` showed its existing deployments); no production resource was modified |
| Local artifacts | `/tmp/spike48b` (including the token file and the temporary repository copy) removed; no experiment processes were started in this phase, so none were stopped and no unrelated `workerd` process was touched |

Not independently confirmed: a dashboard/account inventory listing (Wrangler offers no list-all command here; absence was confirmed by name through the API). Account-level DO usage metrics were not available to this environment and none were supplied; **no dashboard evidence is claimed in this report**.

## 28. Final verdict, limitations and TASK-049 recommendation

**Verdict: CONDITIONAL.** All mandatory architectural requirements were met on a Free account: cross-script SQLite Durable Object RPC with ordered deployment, EU jurisdiction, private storage Worker, transactional correctness, atomic budget admission and PITR restore. The verdict is not PASS because the following were **not** established with evidence and have not been explicitly accepted by the PO (the 1 GB vs 10 GB item is accepted):

| # | Residual limitation | Type |
| --- | --- | --- |
| 1 | Billing/dashboard equivalence of SQL counters (and rolled-back work, index rows, `COUNT(*)`) | Unverified billing assumption |
| 2 | Storage-billing state and DO usage metrics for 2026-12-11 (PO dashboard) | Pending PO observation; none recorded |
| 3 | Dashboard confirmation that the storage Worker had workers.dev/preview/routes disabled; the version-URL pattern was inferred (no positive control) | Unverified; now moot for the deleted Workers but must be re-checked for the production storage Worker |
| 4 | EU physical residency and end-to-end processing (Access, SvelteKit Worker, request termination are outside the DO guarantee; no DLS on Free) | Documented platform guarantee only |
| 5 | PITR: undo restore, 30-day retention, plan terms beyond this account, time-based bookmark failure | Documented / unresolved |
| 6 | Per-object limit 1 GB vs 10 GB | Accepted under the 1 GB policy |
| 7 | Rollback of migrations/class lifecycle; breaking-RPC rollout; migration ordering when the app binds to a store that does not exist yet | Documentation only / not tested |
| 8 | Test tooling relies on a second (beta) miniflare/workerd; CI on a clean runner untested | Accepted risk (O14) |
| 9 | O10b and O13 remain open | Outside these gates |

**Recommendation:** TASK-049 **may begin technically** — there is no remaining technical blocker for the Durable Object design — but only after the PO's explicit architecture release, ideally with items 1–3 and 5 acknowledged (items 1–2 can be closed by reading the DO usage and billing pages once). TASK-049 must carry forward: mandatory EU namespace with no fallback (§25); atomic 500,000,000-byte admission with the logical-vs-physical rules (§26); maintained counters; additive RPC/schema evolution; generic `PERSISTENCE_ERROR`; two-`-c` `npm run gen`; `test:integration` with the pinned plugin; ordered `npm run deploy`; operator-only recovery runbook (§7, §27.1: restoring rewinds revisions and forgets later retry keys).

## 29. Final verification of the repository

The repository commands run after the documentation changes and their results are listed in the completion report in the task conversation. `package.json`, `package-lock.json`, `wrangler.jsonc`, generated types and local KV state were not changed by this task.
