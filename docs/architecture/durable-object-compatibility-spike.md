# TASK-048a — Durable Object Compatibility Spike

> **Evidence record (marked by TASK-059).** The decisions informed by this spike are
> consolidated in [`research-target-architecture.md`](research-target-architecture.md) and the
> [decision register](../decisions/README.md#research-decision-register); decision states in
> §13 below are as of 2026-12-03 and were later updated by TASK-048b. References to
> `ARCHITECTURE.md §N` point to the pre-TASK-059 snapshot in
> [`history/architecture-before-task-059.md`](history/architecture-before-task-059.md).

Date: 2026-12-03 · Status: **complete** · Verdict: **PASS (local feasibility)** with explicit deployment gates (§12)

This report records an isolated, time-boxed experiment. It is **not** the Research
persistence implementation. All data was synthetic; no production KV, secrets,
Access credentials or user data were used; nothing was deployed or provisioned.
The runnable fixture was removed after verification; its exact sources are preserved
verbatim in [`durable-object-compatibility-spike-fixtures.md`](./durable-object-compatibility-spike-fixtures.md).

Evidence labels used throughout: **[Observed]** = measured/seen in this spike on the
local runtime; **[Documented]** = stated by official Cloudflare documentation fetched
2026-12-03; **[Unverified]** = neither, an assumption or a remote/account-specific fact.

## 1. Installed versions

| Component | Version |
| --- | --- |
| Node / npm | v26.8.1 / 11.19.0 |
| wrangler / miniflare (project) | 4.128.0 / 5.20260831.0-alpha |
| workerd (project, local runtime) | 1.20260831.1 |
| `@sveltejs/adapter-cloudflare` / `@sveltejs/kit` | 7.2.9 / 2.70.3 |
| vite / vitest / typescript / svelte | 8.2.2 / 4.1.11 / 6.0.3 / 5.57.0 |
| `compatibility_date` (existing app, reused for the storage Worker) | 2026-09-03 |
| `@cloudflare/vitest-pool-workers` (tested, isolated dir) | 0.23.0 (bundles wrangler 4.124.0, miniflare 5.20260815.0-alpha, workerd 1.20260815.1) |
| `@cloudflare/vitest-plugin` (tested, isolated dir) | 1.10.2 (bundles miniflare 5.20261129.0-beta, workerd 1.20261129.1) |

## 2. Experimental setup

* **Worker B** (`spike-do/`, own `wrangler.jsonc`): exports `SpikeStore extends DurableObject`
  (SQLite-backed via `migrations: [{ tag: "v1", new_sqlite_classes: ["SpikeStore"] }]`) and a
  default `fetch` returning `404` for everything. `workers_dev: false`, `preview_urls: false`, no `routes`.
* **Worker A** (existing app): temporary binding
  `{ "name": "SPIKE_STORE", "class_name": "SpikeStore", "script_name": "spike-research-store" }`
  and a temporary route `src/routes/api/__spike/[op]/+server.ts` calling the typed stub
  (`env.SPIKE_STORE.get(env.SPIKE_STORE.idFromName(user))`). The route accepted a **synthetic**
  identity from an `x-spike-user` header; the production authentication path was not touched.
* **Minimal schema** (not the Research schema): `meta(key,value)` holding `revision`;
  `record(id PK, content, revision, create_key, payload_hash)` with a partial `UNIQUE` index on
  `create_key`; `summary(id=1, record_count, last_record_id)`.
* **RPC methods:** `append`, `edit`, `read`, `measure`, `runtimeInfo`. Async work (SHA-256) precedes
  `transactionSync`; the callback is synchronous SQL only.
* **Isolation:** all persistence in `/tmp/spike-state/*` (`--persist-to`, adapter
  `platformProxy.persist.path`), so `.wrangler/state` (the user's local KV) was never opened.
  Verified: no file under `.wrangler/` changed during the spike.
* `package.json`, `package-lock.json`, and the production source tree were not modified (verified by diff);
  the test-harness packages were installed only in throwaway directories under `/tmp`.

### Commands (reproducible)

```bash
# Worker B (separate process; local dev registry connects A to it)
npx wrangler dev -c spike-do/wrangler.jsonc --port 8801 --inspector-port 9230 --persist-to /tmp/spike-state/do
# Worker A, development path (adapter getPlatformProxy)
npm run dev
# Worker A, built path
npm run build && npm run preview -- --persist-to /tmp/spike-state/app-preview --inspector-port 9231
# Types (multi-config)
npx wrangler types -c wrangler.jsonc -c spike-do/wrangler.jsonc
# Driver: node spike-do/scripts/experiments.mjs <baseUrl> <repetitions> [all|write|verify]
node spike-do/scripts/experiments.mjs http://localhost:5173 50   # dev
node spike-do/scripts/experiments.mjs http://localhost:4173 50   # built
# One-command supervisor / CI mode
node spike-do/scripts/supervise.mjs dev     --run 'node spike-do/scripts/experiments.mjs $SPIKE_BASE_URL 3'
node spike-do/scripts/supervise.mjs preview --run 'node spike-do/scripts/experiments.mjs $SPIKE_BASE_URL 3'
```

## 3. U1–U5 outcomes

| # | Question | Outcome |
| --- | --- | --- |
| **U1** | Typed namespace for a cross-script binding? | **Resolved — yes, with a flag.** `npx wrangler types` (main config only) emits an **untyped** `SPIKE_STORE: DurableObjectNamespace /* SpikeStore from spike-research-store */;`. Passing both configs — `wrangler types -c wrangler.jsonc -c spike-do/wrangler.jsonc` — emits `SPIKE_STORE: DurableObjectNamespace<import("./spike-do/src/worker").SpikeStore>;`. No `any`, no casts. `svelte-check` confirmed the typing is real: `// @ts-expect-error` on an unknown RPC method and on `append({ content: 42 })` were both required (i.e. both failed to compile), and `r.ok`/`r.code` narrowing worked. |
| **U2** | Does `getPlatformProxy` (`npm run dev`) resolve the cross-script DO and RPC? | **Resolved — yes.** RPC (not `fetch`) works through `npm run dev` provided Worker B runs in a **separate** `wrangler dev` process (the documented requirement). Worker B can be restarted while Vite keeps running; the proxy reconnects with no app restart. With B stopped, only Research calls fail; the existing valuation/watchlist routes (`GET /api/watchlists`, `GET /`) still returned 200. |
| **U3** | `String.prototype.isWellFormed()` in workerd? | **Resolved — available** in workerd 1.20260831.1; behaved correctly (`'ab'` true, `'a\uD800b'` false), verified inside the DO. The dependency-free fallback in §R10.2 remains valid and unchanged. |
| **U4** | `@cloudflare/vitest-pool-workers` for real-storage tests? | **Resolved with a change of recommendation** — see §6. |
| **U5** | Second Worker acceptable operationally? | **Locally resolved; remote gates remain** — see §7–§9. |

### Dev path vs built path (relevant divergence)

* **Built (`wrangler dev .svelte-kit/cloudflare/_worker.js`):** `npm run build` succeeded; the adapter only rewrote
  `.svelte-kit/cloudflare/_worker.js` (exports only `default`, no `SpikeStore`) and Worker B's entry
  (`spike-do/src/worker.ts`) had an identical SHA-256 before and after build and preview. Wrangler printed
  `env.SPIKE_STORE (SpikeStore, defined in spike-research-store)  Durable Object  local [connected]`.
  Both paths resolved to the **same** object ID for the same name, i.e. the same persisted object.
* **Error fidelity differs.** A thrown `Error('injected platform-style failure')` inside the DO reached the app unchanged in the
  built path, but through the dev `getPlatformProxy` path it arrived as
  `AssertionError: The expression evaluated to a falsy value: (typeHeader === "Promise")`; with B stopped it was
  `Network connection lost.` (dev) vs `Worker "spike-research-store" not found. Make sure it is running locally.` (built).
  **Consequence:** never branch on thrown-error message/name from the stub; return expected failures as a result
  object (as §R7.5 already specifies) and map every thrown error generically to `PERSISTENCE_ERROR`.

### `wrangler types --check` and the existing scripts

`npm run build`/`check` call plain `wrangler types --check`. After regenerating with two `-c` flags, the plain `--check`
**passed** (the generated header records the configs and `--check` re-uses them), and a tampered hash made it fail. So
`check`/`build` need no change; only `npm run gen` must pass both `-c` flags in TASK-049.
Pre-existing quirk, unrelated to the spike: `--check` fails if `.svelte-kit/cloudflare` exists, which is why the npm scripts
clean `.svelte-kit` first (observed on the unmodified single-config setup too).

## 4. Real-storage experiments (actual workerd + SQLite, no mocks)

Every case was driven through the real app → cross-script RPC → DO path, once against `npm run dev` and once against the built app.
Each repetition uses a fresh synthetic user (fresh object). Concurrency used `Promise.all` over HTTP, with a `delayMs` knob
widening the window between the async hash and the transaction.

| Experiment | Assertions | Dev runs | Built runs |
| --- | --- | --- | --- |
| Persistence across restart | 2 committed records + create key survive; replaying key `P1` returns `replay:true` | Restart of B only: 1 (app not restarted) | **Full restart** of A and B on same persist dir: 1; also verified by the supervisor flow |
| Concurrent conflicting edits (same expected revision) | exactly 1 ok / 1 `REVISION_CONFLICT`; content = winner; revision +1; conflict reports current revision | 50/50 | 50/50 |
| Concurrent independent appends (4 at once) | 4 records, revision 4, `summary.count` 4, per-row revisions {1,2,3,4} | 50/50 | 50/50 |
| Rollback — thrown platform error after revision+record+summary writes | revision, records and summary identical to pre-call snapshot | 50/50 | 50/50 |
| Rollback — rejected result via private sentinel thrown after writes, caught **outside** `transactionSync` | `{ok:false, code}` returned; state unchanged | 50/50 | 50/50 |
| **Negative control** — rejected result *returned from inside* the callback after writes | state **was committed** (1 record, revision 1) — proving the pitfall is real | 3/3 | 3/3 |
| Unique retry key | 5 concurrent identical creates → 1 record, 1 original + 4 replays, same id; same key + different payload → `RETRY_KEY_REUSED`, state unchanged | 50/50 | 50/50 |
| Atomic capacity | capacity 5, 14 concurrent appends → exactly 5 ok, 9 `CAPACITY_REACHED`; 5 rows, revision 5 | 50/50 | 50/50 |
| User isolation | two users → distinct object IDs; neither sees the other's rows; B cannot edit A's record by id (`NOT_FOUND`); identical create key is independent per user | 50/50 | 50/50 |
| Read-after-write | after each of 5 appends and 1 edit the immediate RPC read reflects it | 50/50 | 50/50 |
| Append/edit race (extra) | edit + append concurrently → both survive, revision 3, summary consistent | 50/50 | 50/50 |

Smaller preliminary runs (3–5 repetitions) also passed. No intermittent failure occurred in any run.
In the supervised (`--run`) flow the same suite passed 3/3 in both modes.

Notes:

* `transactionSync` was used with synchronous SQL only; the SHA-256 (`crypto.subtle`, async) runs before it. Documented: the callback
  "must complete synchronously" and "if `callback()` throws … the transaction will be rolled back".
* **Platform errors vs expected conflicts** are reported separately: conflicts/capacity/retry-key are `{ok:false}` results; the injected
  throw surfaces as a rejected RPC (HTTP 500 in the spike route). Workerd also logs each thrown RPC exception as `Uncaught Error`.
* The spike proves mechanisms, not the TASK-049 contract. The pure lifecycle functions in `src/lib/shared/` remain the business-rule source.

## 5. Measurements (local cursor metrics — not billing)

`SqlStorageCursor.rowsRead/rowsWritten` and `sql.databaseSize` for the spike schema (200-char content, 64-char hash, two indexes
on `record`: the TEXT primary-key autoindex and the partial unique index), built app:

| Observation | Result |
| --- | --- |
| Rows written per `INSERT` into `record` | **3** (table row + PK index + partial unique index) |
| Representative append (revision read+bump, insert, summary `UPDATE … SELECT COUNT(*)`) | rows written **5**; rows read **4 + N** where N = existing rows (N=0 → 4, 10 → 14, 200 → 204) |
| `SELECT COUNT(*) FROM record` | rowsRead = **N** (1000 for 1000 rows) — not 1 |
| Full scan / PK lookup / unique-index lookup | N / 1 / 1 rows read |
| Database size: empty / 100 rows / 1000 rows | 28,672 B / 61,440 B / 389,120 B (≈ 360 B per row incl. indexes; page-granular) |

Interpretation: locally, index entries **are** counted in `rowsWritten` and `COUNT(*)` **does** read O(N) rows. Official docs agree on indexes
("every row update of an index counts as an additional row") but say nothing about `COUNT`. Whether **billing** matches the local
cursor numbers is **[Unverified]**; do not claim a COUNT costs one billed row. Consequence for TASK-049: recomputing
`COUNT(*)` on every append (capacity and summary) makes rows-read grow with history; prefer a transactionally maintained counter
or a bounded index-only count, and size the full workload there. This revises the §R7.8 table's "~6 rows read" append figure,
which is only true for small N.

## 6. Integration-test strategy (U4 / O14)

Run in isolated directories (`/tmp`), vitest 4.1.11 (the project's installed version), nothing added to the repository.

| Candidate | Result |
| --- | --- |
| `@cloudflare/vitest-pool-workers@0.23.0` | **Starts only after lowering the compatibility date.** It bundles workerd 1.20260815.1, which rejects the project's `2026-09-03` (`newest date supported … is "2026-08-22"`). With `miniflare.compatibilityDate: '2026-08-22'` 4/4 tests passed — but that tests a different runtime date than production. It also prints that the package **"has been renamed to @cloudflare/vitest-plugin … will not receive future updates"**. Not recommended. |
| `@cloudflare/vitest-plugin@1.10.2` | **Works with the unchanged `2026-09-03` date.** Single-Worker DO tests (real SQLite; `env.SPIKE_STORE` stubs; TypeScript `main` bundled automatically): 4/4. **Cross-script** test (caller + DO in a second Worker via `miniflare.workers` + `durableObjects.scriptName`, `useSQLite: true`): 1/1. 30 consecutive runs (15 single + 15 cross) → 0 failures. A deliberately wrong assertion exits `1`. |
| Scripted `wrangler dev` harness (§7) | Works as the end-to-end alternative; suitable for CI via `--run`. |

Findings that affect the recommendation:

* The plugin brings its **own** miniflare/workerd (`5.20261129.0-beta` / `1.20261129.1`), newer than the project's wrangler 4.128.0 stack
  (`5.20260831.0-alpha` / `1.20260831.1`) — a second runtime copy, and a *beta* miniflare. Accepting it is a PO decision (O14).
* Cross-script tests need the auxiliary Worker pre-bundled (I used `esbuild`, a plugin dependency) and explicit `miniflare` options;
  direct DO tests need neither. **Storage semantics do not require cross-script**, so a single-Worker suite plus one cross-script smoke
  test is sufficient; full app-level RPC is covered by the supervised end-to-end run.
* A DO method that *throws* (even when the test catches it) is reported by the pool as an unhandled error and fails the run (observed with
  0.23.0: tests green, exit 1). Calling the method inside `runInDurableObject(stub, instance => …)` avoids it.
* **Not tested:** adding the plugin as a `projects` entry of the repository's real `vite.config.ts` (it would change `package.json` and the
  lockfile, which the task forbids). Compatibility with the project's multi-project Vitest setup is therefore **[Unverified]**.
* A fake `sql` object cannot prove any of §4's results (§R13.2 stands).

**Recommendation (smallest maintainable):** `@cloudflare/vitest-plugin` (not the deprecated pool) as a *separate* Vitest project for the storage
Worker's integration tests, plus the supervised end-to-end script only if the PO wants app-level CI coverage. Re-verify the dependency in TASK-049's first step.

## 7. Local development workflow (U5 / O15)

`supervise.mjs` (see fixtures) demonstrates one command supervising both processes:

* **Order/readiness:** start Worker B (`:8801`), wait until its port accepts TCP (probing both `127.0.0.1` and `::1` — Vite
  listens on `localhost`/IPv6 and my first version missed it, hanging 60 s), then start the app (`:5173` dev, `:4173` built).
* **Ports:** 8801 (B), 5173/4173 (A), inspector ports 9230/9231. Refuses to start if a port is taken (exit 1).
* **Persistence:** B `--persist-to <dir>/do`; app proxy via adapter `platformProxy.persist.path` (dev) or `--persist-to` (built).
  In TASK-049 the default `.wrangler/state` is acceptable because B's DO state lives under its own subdirectory; the spike isolated it deliberately.
* **Signals:** SIGINT/SIGTERM/SIGHUP stop every child **process group**; remaining members are SIGKILLed after 8 s.
* **Failure propagation:** if either child exits, the other is stopped and the supervisor exits non-zero; `--run <cmd>` returns that
  command's exit code (verified: `exit 7` → 7; SIGINT → 130; SIGKILL of B → 1; busy port → 1).
* **Orphans:** my first version leaked two `workerd` processes when B's leader died but its group survived; fixed by tracking every
  process-group id and signalling the whole group on shutdown. Re-tested: 0 leftover `workerd`/`wrangler`/`vite` processes after every scenario.
* **Process count:** two developer-visible commands (`vite dev` + `wrangler dev` for B). Underneath: for the built app, 4 `workerd`
  processes were observed (B's runtime plus the app's); `npm run dev` additionally hosts the adapter's proxy runtime.
* **Existing behaviour preserved:** `npm run dev` alone (no Worker B) still serves valuation features with the synthetic
  `local-development-user`; only Research calls fail. Valuation-only developers need not start B.

## 8. Proposed deployment (unverified remotely)

1. Deploy **Worker B first** (`wrangler deploy -c src/research-store/wrangler.jsonc`) — it owns the class and the
   `new_sqlite_classes` migration (`v1`). Worker A's binding carries `script_name` and **no** migration.
2. Deploy **Worker A** (`npm run deploy`, i.e. `npm run build && wrangler deploy`) afterwards. A binding to a not-yet-existing script is not
   documented to succeed — **[Unverified]**; the order above is a precaution, to be confirmed on a throwaway preview before first use.
3. Type generation: `npm run gen` becomes `wrangler types -c wrangler.jsonc -c src/research-store/wrangler.jsonc`; the generated file
   records the configs, so `check`/`build` continue to work unchanged (§3). The generated file imports Worker B's source by relative path, so
   B's source must stay inside A's type-checking scope.
4. **Rollback:** Worker A can be rolled back independently. Worker B's migration is **not** reversible by redeploying older code; a DO class
   rename/transfer needs `renamed_classes`/`transferred_classes` migrations **[Documented in Wrangler config; not exercised]**. Schema changes
   must therefore be additive, with `schema_version` in `meta`. PITR (30 days) is the data-level safety net (§9), unavailable locally.
5. The manual deployment convention (`npm run deploy`) would need a second command or a small wrapper; not changed in this spike.
6. Worker B must have **no public surface**: `workers_dev: false`, `preview_urls: false`, no `routes`, default `fetch` → 404.
   **[Documented]** `workers_dev: false` disables the workers.dev route on the next Wrangler deploy; but "disabling your workers.dev route does not
   disable Version URLs, Preview URLs, or Deployment URLs", and the docs do not state the state of a Worker with no routes. Verifying that B has no
   reachable URL after a real deploy is a **PO action/deployment gate**.

## 9. Jurisdiction, quotas and operational findings (O12) — sources fetched 2026-12-03

Sources: [pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/),
[limits](https://developers.cloudflare.com/durable-objects/platform/limits/),
[data location](https://developers.cloudflare.com/durable-objects/reference/data-location/),
[SQLite storage API](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/),
[workers.dev](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/),
[Wrangler configuration](https://developers.cloudflare.com/workers/wrangler/configuration/),
[RPC](https://developers.cloudflare.com/durable-objects/best-practices/create-durable-object-stubs-and-send-requests/),
[known issues](https://developers.cloudflare.com/durable-objects/platform/known-issues/).
(Pages were read through a summarising fetch tool; quotes should be re-checked against the pages before TASK-049.)

| Topic | Finding |
| --- | --- |
| Free plan | **[Documented]** "Workers Free plan can only create and access SQLite-backed Durable Objects." |
| Free daily limits (account-wide) | **[Documented]** 100,000 requests; 13,000 GB-s duration; 5 M rows read; 100,000 rows written; 5 GB stored (total). Reset 00:00 UTC. "If you exceed any one of the free tier limits, further operations of that type will fail with an error." |
| Rows billed | **[Documented]** "Rows read and rows written included limits and rates match D1 pricing." "Deletes are counted as rows written." "Every row update of an index counts as an additional row." COUNT behaviour not documented. |
| Storage billing | **[Documented]** SQLite storage billing target date 2026-01-07 (already past); 5 GB-month included on Paid. Account-specific state **[Unverified]**. |
| Per-object storage | **[Documented, contradictory]** limits table: 10 GB; the same page's FAQ describes Free as **1 GB**. §R7.8 assumed 10 GB; its worst case (1,268 MB/user) would exceed 1 GB. Needs PO/dashboard confirmation; realistic usage (≈3–96 MB) is unaffected. |
| When full | **[Documented]** writes fail with `SQLITE_FULL`; reads and `DELETE` still work. |
| Other limits | **[Documented]** 100 classes/account (Free); 100 columns; 100 bound parameters; 100 KB statement; 8 MB row; ~1,000 req/s soft per object (single-threaded; "overloaded" error when queued). |
| EU jurisdiction API | **[Documented]** `env.NS.jurisdiction('eu')` then `.idFromName(name)` / `.newUniqueId()`; `newUniqueId({jurisdiction})` works but is not recommended. Supported: `eu`, `us`, `fedramp`. Plan requirement: **not stated** on the page. |
| Guarantees/limits | **[Documented]** "only controls where the Durable Object itself runs and persists data"; Workers can reach it from anywhere; the **ID is logged outside the jurisdiction** for billing/debugging; request termination location needs Regional Services. Location hints are best-effort and respected only on the first `get()`. |
| Identity | **[Documented]** `idFromName('x')` ≠ `jurisdiction('eu').idFromName('x')`; mismatched namespace/ID jurisdiction errors. Therefore changing jurisdiction (or Worker/class identity) after data exists produces different objects and **orphans existing data**; no in-place change is documented. Not verifiable locally. |
| Local emulation | **[Observed]** workerd 1.20260831.1 throws `Jurisdiction restrictions are not implemented in workerd.` on `jurisdiction('eu')`. Local runs prove nothing about residency, and TASK-049 needs a code path (or config flag) that works locally without a jurisdiction and applies one remotely — the choice must not silently differ between environments. |
| PITR | **[Documented]** SQLite DOs, any point in last 30 days via bookmarks; **not supported in local development**; plan limits not stated. Not exercised. |
| Two Workers on Free | Class count and per-account limits are comfortably within Free; there is no documented per-Worker fee. Worker count limits and plan entitlements for this account are **[Unverified]** → PO action: confirm in the dashboard. |

Account-specific entitlements (plan, jurisdiction availability, PITR, per-object limit) must **not** be inferred from the above; list as PO actions (§12).

## 10. Evidence matrix

| Requirement | Evidence | Status |
| --- | --- | --- |
| Typed cross-script RPC from the SvelteKit app | `svelte-check` clean; negative `@ts-expect-error` proofs; HTTP calls via route | **Observed** |
| Works in `npm run dev` (`getPlatformProxy`) | experiments 50× | **Observed** (separate process required) |
| Works in built app under local workerd; adapter does not clobber B | experiments 50×; SHA-256 of B entry unchanged; `_worker.js` exports only `default` | **Observed** |
| Atomic conflict detection, no lost update | 50×2 | **Observed** |
| Rollback on throw; rejected-result rollback via sentinel | 50×2; negative control proves the pitfall | **Observed** |
| Idempotent create key, atomic capacity, isolation, read-after-write | 50×2 each | **Observed** |
| Persistence across restart | dev (B only), built (full) | **Observed** |
| Real-storage CI testing | vitest-plugin 1.10.2: single + cross-script, 30 runs | **Observed** (outside repo) |
| One-command local workflow, no orphans | supervisor scenarios (§7) | **Observed** |
| Remote deployment, deploy order, no public URL, migrations on real Cloudflare | — | **Unverified (gate)** |
| EU jurisdiction, PITR, billing of COUNT/index rows, per-object limit | docs only / not locally testable | **Documented / Unverified (gate)** |
| Plugin inside the repository's own Vitest projects | — | **Unverified** |

## 11. Cleanup and reproduction

Removed after verification: `spike-do/` (Worker B, scripts), `src/routes/api/__spike/`, the temporary `durable_objects` block in `wrangler.jsonc`,
the temporary `platformProxy.persist` option in `vite.config.ts`, the regenerated multi-config `worker-configuration.d.ts` (restored to the
original, ignored-by-git file; `wrangler types --check` passes after the npm clean step), `/tmp/spike-*` state and the throwaway `/tmp` Vitest projects.
`package.json` and `package-lock.json` were never changed. No pre-existing file or `.wrangler` KV state was removed or modified.
No reproducibility fixture was kept in executable form; the verbatim sources are in the fixtures document.

To reproduce: recreate the files from the fixtures document at the stated paths, apply the two temporary diffs, then run the commands in §2.

## 12. Verdict, recommendation and gates

**Verdict: PASS (local feasibility).** Cross-script RPC works in both the real `npm run dev` path and the built application under local workerd;
all real-SQLite transaction/concurrency/isolation experiments passed with no intermittent failure; and a reproducible testing
(`@cloudflare/vitest-plugin`) and local-operations (supervised two-process) approach exists. This is **not** evidence of remote deployment feasibility.

**Recommended implementation approach for TASK-049** (proposed, requires PO approval):

1. Worker B at `src/research-store/` with its own `wrangler.jsonc` (`workers_dev:false`, `preview_urls:false`, no routes, `new_sqlite_classes`), default `fetch` → 404.
2. Repository interface unchanged; `DurableObjectResearchRepository` is the only code that knows the stub. Expected failures are **result objects**; every thrown
   error → generic `PERSISTENCE_ERROR` (dev-proxy error text is unreliable).
3. All mutations: async work first, then one `transactionSync` of synchronous SQL; domain rejections after any write must throw a private sentinel caught outside
   the transaction (never `return` a rejection from inside after writing).
4. Replace per-append `COUNT(*)` with maintained counters or bounded counts; size rows read/written in TASK-049.
5. `npm run gen` → two `-c` flags; extend CI with a storage-Worker Vitest project.
6. A local-only code path for jurisdiction (workerd cannot emulate it).

**Deployment gates (must be closed by the PO / a remote check before first production write):**

| Gate | Needed |
| --- | --- |
| G1 Plan & entitlements | Dashboard confirmation of Free-plan SQLite DO, EU jurisdiction availability, PITR, and the effective per-object storage limit (1 GB vs 10 GB doc conflict) |
| G2 Jurisdiction (O12) | Explicit decision (`eu`/none), made before the first write; irreversible without data migration |
| G3 Remote preview | PO-approved throwaway preview: deploy order, binding to existing script, migration behaviour, **no reachable public/preview/version URL for Worker B** |
| G4 Billing | Measure real rows read/written for append/COUNT on a remote object before sizing the free-tier budget |
| G5 Test dependency (O14) | Accept `@cloudflare/vitest-plugin` (second, beta miniflare/workerd) after a first-step compatibility check with the repository's Vitest projects |

## 13. Remaining Product Owner decisions

| # | Decision | State |
| --- | --- | --- |
| O6 / O6c | SQLite-backed per-user DO; SQLite does not violate §4.2 "no relational DBMS" | **Open** — now feasible locally; approval still required |
| O12 | Jurisdiction | **Open** (G2) |
| O14 | Test dependency | **Open**; recommendation changed from `vitest-pool-workers` to `vitest-plugin` (§6) |
| O15 | Second Worker and two-process dev | **Open**; locally demonstrated (§7) |
| O9b | Caps 200/1,000 | **Open**; re-check against the 1 GB-vs-10 GB per-object ambiguity (G1) |
| O10b | Future-date tolerance | **Open** (TASK-050) |
| **O16** | Reject normalized Source URLs containing literal `\` or `"` (percent-encoded forms stay allowed) | **Recommended, awaiting explicit PO confirmation** — not changed here |
| **O17** | Explicit `null` clears frequency; `PUT` requires explicit frequency and override fields | **Recommended, awaiting explicit PO confirmation** — not changed here |
| O13 | `MAX_USER_ID_LENGTH` | Open, independent security task |

**TASK-049 must not start** until O6, O6c, O12, O14, O15 are approved and gates G1–G3 are acknowledged by the PO.

## 14. Carry-forward requirements (recorded, not implemented)

* **TASK-049:** keep the immutable create request ID/hash separate from the last-edit request ID/hash; define bounded edit-retry semantics, including retries
  after subsequent edits; keep revisions out of pure domain summaries; make SQL ordering and lifecycle derivation agree with TASK-048 (resolved frequency, deterministic tie-breaks).
* **TASK-050:** finalize O10b; enforce the endpoint-specific 8 KiB raw body limit while keeping 4 KiB elsewhere and test serialized legal maximal payloads; define a minimal
  authoritative detail/preview context sufficient to compute consequences without a fully loaded history (see §R16.6).
* **TASK-051:** reject stale read responses that would overwrite newer confirmed revisions; scope save results/errors to the originating drawer instance and symbol;
  preserve explicit frequency clearing and independent valuation state.
* **Separate security task:** bound authenticated user IDs by UTF-8 bytes including KV key overhead, without changing existing identities.

## 15. Deviations and unverified claims

* The time-box (~4 h) was respected for the experiments; the doc fetches used a summarising tool (see §9).
* Remote behaviour, jurisdiction, PITR, billing equivalence of local cursor metrics, deploy ordering and public-URL absence were **not** verified.
* The test plugin was never installed in the repository; its fit inside the real Vitest `projects` configuration is unverified.
* A dev-only `getPlatformProxy` error-fidelity gap exists (§3); it is a documentation/design constraint, not a blocker.
