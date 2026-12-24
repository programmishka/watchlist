# TASK-049 — Transactional Research Persistence

**Status:** Done  
**Product Owner acceptance:** recorded through the delivery of the `Ready` TASK-050 specification (§1), together with TASK-054; the TASK-048b conditional verdict and residual limitations are preserved.  
**Target release:** 4.0.0  
**Prerequisites:** TASK-048, TASK-048a, TASK-048b, TASK-054 and TASK-059 (including follow-up).

## 1. Objective and authorization

Implement the production-capable Research persistence infrastructure locally. A successfully acknowledged review must never be silently lost through concurrent mutations. Preserve the existing Valuation application and its KV data model.

Delivery of this Ready specification by the Product Owner authorizes local implementation and the design decisions explicitly stated below. It does not authorize deployment, remote resource changes, production data access, recovery or the next task. Accept the residual limitations of TASK-048b for local implementation only; billing and production exposure checks remain release gates.

## 2. Authoritative inputs

Read CLAUDE.md, ARCHITECTURE.md, docs/ROADMAP.md, the Research decision register and relevant ADRs, docs/architecture/research-target-architecture.md, TASK-048 and TASK-054, and both Durable Object spike reports and fixtures. Inspect actual source and configuration before implementation. This task explicitly supersedes conflicting proposed details of the target design; report any conflict with an accepted decision before proceeding. Do not reconstruct rules from historical documents when a current authoritative document exists.

Record PO acceptance of TASK-054/O13 and its implemented limits (493 UTF-8 bytes for identity; removal 1024 raw and 256 trimmed bytes). No production inspection or migration is authorized.

## 3. Scope and architecture

- Introduce an application-owned ResearchRepository contract and a Durable Object adapter. Keep Cloudflare bindings, RPC and SQL out of pure domain modules and callers of the repository interface.
- One SQLite-backed Durable Object per authenticated user, holding all Research for that user; a separate storage Worker with a typed cross-script binding. No migration of Watchlists or Target Prices.
- Research identity is user plus canonical symbol, independent of Watchlist membership. Reuse TASK-054 identity validation without truncation, normalization or a new identity grammar. Validate defensively before deriving the object ID. Use jurisdiction("eu").idFromName(userId) in deployed environments; no keyed hash or global fallback.
- Local workerd cannot emulate jurisdiction. Provide an explicit local-only configuration path that cannot be selected by request input or accidentally enabled in production. Fail closed on missing or incorrect deployed jurisdiction. Test the production factory and exact identity preservation.
- Storage Worker: workers_dev false, preview_urls false, no routes/custom domains, default fetch rejects all requests. No public recovery or administrative endpoints. Verify configuration locally; actual deployed exposure remains TASK-056/058.
- Reuse the shared Research lifecycle, validation and summary functions from TASK-048. Do not duplicate scheduling or lifecycle rules in SQL. Storage metadata stays outside pure domain types.
- Define small, cohesive modules for schema/migrations, SQL access, transaction orchestration, RPC contract and repository adapter as justified by actual responsibilities. Avoid speculative frameworks and giant infrastructure classes.

## 4. Repository contract and reads

Support batch summaries for a bounded set of canonical symbols (maximum 1,000), detail for one symbol, paginated history, append review and edit current review. Use typed discriminated outcomes for expected failures. Confirmed absence must be distinguishable from infrastructure failure. No provider calls or Watchlist membership requirement in the store.

Return authoritative versioned state after mutations, including replay results. Detail must expose enough scheduling context for a correct future preview (including alternatives when the current review is corrected); agree the public DTO shape in TASK-050. Never derive a summary from a paginated subset. Keep full-history reads bounded by the 200-review limit; batch overview reads must not load all histories. Use transactionally maintained summary rows, not an independently repaired projection. Read consistency across multiple queries must be explicit.

## 5. SQLite schema and migration

Design and document the concrete schema based on the target design: metadata/schema version, reviews, per-symbol summaries, maintained counters, revision and retry metadata. Use primary/unique constraints and indexes for identity, retry lookup and history ordering; parameterize every external SQL value. Preserve domain review IDs, creation timestamps, original period labels, resolved frequency and historical plan snapshots. Only the current review is editable; historical entries are immutable. No deletion API.

Initialize schema idempotently and safely on new objects; reject unsupported newer schemas rather than resetting data. Use additive forward migrations and column-level updates. Test reopening an existing database, migration idempotence and failure rollback. Document compatibility with older app RPC clients and that code rollback does not undo schema migration. No destructive migration or remote migration execution.

## 6. Revision identity — decision for ADR-015

Adopt generation-aware optimistic concurrency control:

- A randomly generated, opaque storage generation identifies a recovery epoch; persist it in metadata. A per-user safe-integer mutation counter increases exactly once per accepted content mutation, never on rejection, read or replay. Guard overflow; never wrap.
- Expose generation plus mutation revision on versioned reads and writes. Keep a last-modified revision for each review and a per-symbol state revision (including changes to anchor or summary from backdated appends). These are distinct from domain IDs and timestamps.
- Edit requires the expected generation and expected per-symbol state revision, checked atomically with current-review identity. This deliberately rejects edits based on stale scheduling context even if the review row itself has not changed. Unrelated symbols must not cause edit conflicts. Return current version information on conflict without leaking other users' data.
- Append requires the expected generation (obtained from an authoritative detail/summary read, including confirmed empty state); an expected symbol revision is optional. Independent appends with distinct retry keys and no symbol revision precondition can both succeed. If a symbol precondition is supplied, enforce it atomically. Recompute domain results against authoritative current history, not a stale draft snapshot.
- A recovery can rewind both generation metadata and revisions. The operational recovery procedure must quiesce access, restore, explicitly renew the generation before reopening reads/writes, and invalidate old client state. No claim that generation renewal happens automatically. Implement and test a narrowly scoped internal generation-renewal primitive if needed; no public RPC/HTTP recovery operation. TASK-056 owns the actual operator procedure and safe maintenance gate. Simulate restored metadata locally and prove old generation requests/cursors cannot mutate or match the renewed state.
- Clients will need generation-aware cache invalidation (TASK-051); generations are opaque, not numerically ordered. Record this carry-forward requirement.

## 7. Idempotency — decision for ADR-015

Use bounded, validated client-generated retry keys (proposed concrete format: 1–64 ASCII alphanumeric, underscore or hyphen). Scope keys by user, generation, symbol and operation; include target review ID for edits in the canonical request hash. Document scope and collision behavior. Hash normalized validated intent with SHA-256 before the transaction, preserving omitted versus null versus explicit value and applicable preconditions. Do not hash raw JSON property order or server-generated IDs/timestamps.

Persist immutable create key/hash separately from the latest successful edit key/hash. Create retry must remain recognizable after subsequent edits; identical retry returns current authoritative state, not an obsolete response. Same recognized key with different intent is a typed conflict. For edit, retain only the latest accepted edit retry identity per review; an identical latest retry returns current state without a write, even if its original revision is now stale. An older edit whose retry identity has been superseded must fail its original stale revision/current-review precondition; do not promise unlimited historical edit replay or detection of arbitrary reused forgotten keys. Clients must generate fresh keys for new intents and resend the original preconditions on retries.

Check generation first, then recognized retry identity, then normal revision/current-review/capacity preconditions. Replays never increment revisions or counters. A new generation invalidates old request expectations; no exactly-once guarantee across administrative restore. Do not silently retry conflicts with fresh preconditions. Test lost response, simultaneous identical retries, conflicting payloads, create retry after edit, older edit retry after later edit, and replay at capacity. Document exact no-op edit semantics; an accepted no-op must not accidentally enable a stale retry to mutate later (retain retry metadata atomically or explicitly treat it as a revisioned mutation).

## 8. Transaction integrity

Perform async work (including hashing) before transactionSync. Inside one synchronous transaction read authoritative state, check preconditions and capacity, call pure domain lifecycle functions, persist review, summary, revision, retry metadata and counters, and check storage budget. No await inside the transaction. Async RPC requests can interleave; correctness must come from atomic read-check-write, not assumed request serialization.

A rejection after any write must throw a private sentinel and be caught outside transactionSync; returning a rejection after writing commits. Unexpected exceptions roll back and map generically to PERSISTENCE_ERROR at the adapter boundary. Never classify exceptions by message text or expose SQL, raw provider errors, identity, notes, URLs, keys or tokens. Use allowlisted diagnostic context only.

## 9. Capacity and storage admission

Enforce 200 reviews per symbol, 1,000 researched symbols per user, and 500,000,000 bytes physical SQLite storage budget. Keep the conservative 1 GB platform planning ceiling. Maintain symbol/review counters atomically; do not COUNT(*) on every append. Verify counters against actual records in tests. No automatic deletion or truncation.

For appends and edits with positive logical size delta, measure actual databaseSize after all writes (including indexes, counters and metadata) inside the transaction. If above budget, throw the rollback sentinel. Do not substitute estimated overhead/slack for the actual check. Logical size is deterministic UTF-8 size of normalized persisted review content; define exact fields and serialization, excluding incidental revision metadata from edit classification. Storage-neutral and shrinking corrections remain possible at the application budget boundary, subject to platform availability; reads remain available. Physical page size need not shrink when logical content shrinks. Report this deliberate exception to a strict physical ceiling and any measured overhead; do not claim a hard ceiling for exempt edits. Use injectable small budgets in integration tests, not huge databases. Test exact boundaries, concurrent admission, rollback of every affected row, and neutral/reducing edits.

## 10. History pagination

Use keyset order (reviewedAt DESC, createdAt DESC, id DESC) consistent with the domain comparator. Default page size 20, maximum 25. Cursor maximum 256 characters; validate strictly, bind to symbol and generation, include last ordering key and originating symbol revision. Treat cursor as untrusted input; never interpolate it into SQL. Reject malformed, wrong-symbol or old-generation cursors with typed outcomes. Same-generation revision change returns historyChanged and allows reload; document that pagination is not a snapshot and edits/backdated inserts may move entries. Test ties, empty pages, limits, changed history, malformed cursors and cross-user isolation. If the proposed encoding cannot fit the bound, report and resolve without silently increasing it.

## 11. Toolchain and developer workflow

Use the verified cross-script configuration from the spikes. Generate typed bindings with both Wrangler configs; never hand-edit generated types. Preserve existing unit-test runtime. Pin @cloudflare/vitest-plugin@1.10.2 as a development dependency, with separate integration configuration and npm run test:integration. Do not introduce deprecated vitest-pool-workers. Verify clean installation and lockfile reproducibility where practical.

Provide a single npm run dev command supervising both local Workers, readiness, signal forwarding, failure propagation and cleanup of owned processes only. Preserve an explicit Valuation-only development path. Support built local preview with the storage Worker as needed. Do not delete existing .wrangler state or touch local user KV. Update build/check/gen scripts only as needed and verify generated types. Prepare fail-fast ordered deployment scripts (store first, app only on success); test with mocks, never execute a remote deployment. Preserve human deployment control.

## 12. Verification requirements

Persistent unit tests for repository mapping, identity, cursor and error contracts; real workerd/SQLite integration tests for schema, typed RPC, persistence across restart where supported, isolation, domain integration, revisions, retries, counters, storage budget and rollback. Use actual concurrency tests with repeated conflicting edits (exactly one accepted), independent appends (both retained), identical retries (one mutation), and capacity races. Include negative controls demonstrating tests detect a missing precondition or rollback. Restore any deliberately mutated source. Test historical snapshots, backdated anchor changes, resolved frequency and edit-current rules through persistence, not only pure domain tests.

Measure real SQL rows read/written and database size for append, edit, replay, detail, history and batch summaries at representative sizes including near capacity. Distinguish SQL counters from unverified billing. Report full operation costs, not the spike's counter-only 4/5 measurements. Identify inefficient full-history or overview fan-out and justify trade-offs. Use synthetic data only.

Run npm run test, npm run test:integration, npm run check, npm run lint, npm run build, npm run test:e2e and the applicable type-generation verification. Report exact results, skips and any tooling limitations. Verify local dev and built workerd RPC without adding a permanent public test route. Do not claim remote verification or production readiness.

## 13. Documentation and carry-forward

Follow CLAUDE.md maintenance policy. Update ARCHITECTURE.md in place to describe the actual implemented infrastructure and its integration status; do not claim Research API/UI exists. Update target design, ADR-013/014/016 implementation status and ADR-015 with the decisions in this task (record PO authorization source; distinguish accepted design from implementation). Update decision register and ROADMAP. Document schema, repository contract, revision/retry guarantees, local development and deployment preparation in their authoritative homes. Preserve historical spike evidence.

Carry forward to TASK-050: REST DTOs, error/status mapping, O10b, 8 KiB request limits and measured serialized payloads, preview context, generation/revision transport and authenticated user scoping. TASK-051: generation-aware response handling, independent request lifecycles and retry intent. TASK-056: recovery quiescence and generation renewal, authenticated local preview procedure, migration/rollout compatibility, billing/dashboard and private exposure verification. TASK-058: production release gates. Do not implement these tasks now.

## 14. Non-goals

No public Research REST endpoints, Research UI, market-data changes, allocation changes, Valuation persistence migration, unrelated refactoring, production data access, remote resources, remote recovery, paid upgrades or deployment. No Git staging, commits, pushes or history changes. No automatic start of TASK-050.

## 15. Acceptance criteria and completion report

All preceding requirements are acceptance criteria. In particular, demonstrate atomicity and user isolation under real SQLite, generation-aware stale-write rejection, bounded retry semantics, accurate summary and history, atomic counters and actual storage checks, typed cross-Worker RPC, private storage configuration, reproducible local workflow and unchanged Valuation behavior. No unresolved correctness or security blocker may be marked Done.

Report files and responsibilities, schema/indexes and migration behavior, repository/RPC contract, exact revision and retry semantics, concurrency and rollback evidence, capacity and size measurements, pagination behavior, local/production configuration separation, commands and dependency changes, all verification results, documentation updates, and every assumption/deviation or unresolved decision. Explicitly distinguish tested behavior from documented platform guarantees. If a proposed implementation detail conflicts with accepted requirements, stop for PO clarification rather than silently weakening it. Mark this task Done only after technical completion; PO acceptance remains separate. Leave all changes in the working tree and stop.

---

## 16. Completion report

**Technical completion only.** Product Owner acceptance is a separate, later step. Nothing was deployed, no
remote resource was created or changed, no production data was accessed, and no Git history was touched:
all changes are in the working tree.

### 16.1 Result in one paragraph

A private storage Worker hosts one SQLite-backed Durable Object per user that holds all of that user's
Research. An application-owned `ResearchRepository` and a Durable Object adapter sit in front of it, and a
fail-closed factory addresses objects only through `jurisdiction("eu").idFromName(userId)` after the
TASK-054 identity check. Mutations are single synchronous transactions over the shared pure lifecycle,
with generation-aware optimistic concurrency, bounded retry semantics, atomic capacity counters, and a
storage budget checked against the actual `databaseSize`. Valuation (KV) is unchanged, and **nothing in the
running application calls the new code** (no REST endpoint, UI or composition-root wiring), as required.

### 16.2 Files and responsibilities

| Path | Responsibility |
| --- | --- |
| `src/research-store/wrangler.jsonc`, `worker.ts` | Private storage Worker: config (`workers_dev` and `preview_urls` off, no routes, migration `v1`), entry exporting the class, default `fetch` → empty `404` |
| `src/research-store/ResearchStore.ts` | Durable Object class: five RPC methods; async prep, then one synchronous transaction; generic failure mapping; allowlisted failure log |
| `schema.ts`, `generation.ts` | Tables, indexes, forward-only migrations, newer-schema rejection; generation creation and the internal renewal primitive (not an RPC method) |
| `sqlRunner.ts`, `reviewRows.ts` | Bound-parameter SQL access with optional row metering; row mapping, review/summary queries and writes, retry lookup |
| `mutations.ts`, `reads.ts` | `commitAppend` / `commitEdit` transactions with the sentinel rollback; consistent snapshot reads (summaries, detail, history) |
| `prepare.ts`, `requestHash.ts`, `cursor.ts`, `logicalSize.ts`, `limits.ts`, `integrity.ts` | Untrusted-input validation; canonical intent and SHA-256; history cursor codec; logical size; injectable limits; consistency checker used by tests |
| `src/lib/server/research/researchStoreContract.ts` | Plain-data contract: commands, versions, typed outcomes, the five operations, validators |
| `ResearchRepository.ts`, `DurableObjectResearchRepository.ts`, `researchStorageConfig.ts`, `createResearchRepository.ts` | App-owned interface; the only class that knows a Durable Object exists; jurisdiction and identity; factory from the Worker bindings |
| `scripts/dev.mjs`, `deploy-ordered.mjs`, `bundle-research-store.mjs` | Supervised local development; ordered fail-fast deployment (never run); store bundling for the cross-script tests |
| `vitest.integration.config.ts`, `tests/integration/`, `tests/integration-cross/` | The `workerd` integration suite (two projects) |
| `wrangler.jsonc`, `package.json`, `package-lock.json`, `playwright.config.ts`, `vite.config.ts`, `DiagnosticLogger.ts` | Binding and variable; scripts and the pinned plugin; E2E server command; unit-test include for `scripts/`; one new diagnostic event name |
| Documentation | `ARCHITECTURE.md` §8.3 and others, ADR-011/013/014/015/016, decision register, roadmap, target design, development guide, deployment, README |

### 16.3 Schema, indexes and migration behaviour

Tables `meta`, `store_state`, `review`, `symbol_summary`; indexes `review_history`, unique
`review_create_key`, unique partial `review_edit_key`; `CHECK` constraints for enumerations, paired
nullable columns and the single state row (described in `ARCHITECTURE.md` §8.3). Migrations run in one
`transactionSync`, are idempotent, additive and forward-only, and reject a newer schema version without
resetting data. **Tested on real SQLite:** fresh creation; reopening after eviction with identical data
and generation; running the migrations again (no-op); a newer version (rejected, data intact, the object
refuses to start); a failing migration (rolled back completely, version unchanged); an additive v2
migration followed by an older-code edit that leaves the newer column intact; `EXPLAIN QUERY PLAN` shows
the three indexes used. **Compatibility:** RPC evolution is additive; code rollback does not undo a
migration (documented in `ARCHITECTURE.md` and the deployment guide; not exercised remotely).

### 16.4 Repository and RPC contract

`getSummaries(symbols ≤ 1,000)`, `getDetail(symbol)` (including a confirmed `assessed: false` state, a
correction context with the review that would become current and the anchor that would remain),
`getHistory({symbol, limit, cursor})`, `appendReview`, `editCurrentReview`. Results are
`ok | invalid | rejected` unions. Rejections: `GENERATION_MISMATCH`, `REVISION_CONFLICT`,
`REVIEW_NOT_FOUND`, `REVIEW_NOT_CURRENT`, `RETRY_KEY_REUSED`, `REVIEW_LIMIT_REACHED`,
`SYMBOL_LIMIT_REACHED`, `STORAGE_BUDGET_EXCEEDED`, `REVISION_EXHAUSTED`, `INVALID_CURSOR`,
`HISTORY_CHANGED`. Infrastructure failures are thrown and mapped to `PersistenceError`. The binding is
typed by `npm run gen` with both configurations (`DurableObjectNamespace<ResearchStore>`) and was
exercised across a real script boundary.

### 16.5 Revision and retry semantics

Exactly as in [ADR-015](../decisions/ADR-015-research-revision-and-idempotency.md). Points that needed a
decision beyond the specification text: **an accepted no-op edit is a revisioned mutation** (it advances
all three revisions and replaces the latest edit identity); a review ID is unique **per symbol**
(`PRIMARY KEY (symbol, id)`), matching the lifecycle's duplicate rule; the correction context is kept as
two review IDs in the summary row, so detail reads stay at a handful of rows.

### 16.6 Concurrency and rollback evidence (tested on real SQLite)

- 25 repetitions × 6 simultaneous conflicting edits: exactly one accepted, five `REVISION_CONFLICT`.
- Independent concurrent appends (12 in 10 repetitions, two symbols): all retained, revision equals the
  number of mutations; with a stale optional precondition they are refused atomically.
- 15 repetitions × 6 simultaneous identical create retries, and × 5 identical edit retries: exactly one
  mutation; also through the cross-script boundary (10 repetitions).
- Capacity races: 14 concurrent appends with a cap of 5 admit exactly 5; 10 concurrent first appends with
  a symbol cap of 3 admit exactly 3; 40 concurrent appends against a size budget never exceed it.
- Rollback of every affected row: exact boundary rejection restores all four tables and the physical
  size; an exception raised by a trigger **after** the review and summary writes (append) and after the
  review update (edit) leaves every table identical to the snapshot; the thrown error message is exactly
  the generic text.
- **Negative controls.** Permanent: returning a rejection inside `transactionSync` after a write commits,
  throwing rolls back. Deliberate source mutations of `mutations.ts`, each run against the suite and then
  restored (SHA-256 identical afterwards): (A) edit symbol-revision precondition removed → 4 failures;
  (B) sentinel swallowed inside the transaction (commit-on-return) → many failures including every
  rollback and capacity test; (C) generation check removed → 5 failures; (D) capacity checked before the
  retry lookup → 3 failures.
- Model-based test: 4 seeds × 30 random appends and edits equal the shared pure lifecycle exactly
  (summary, current review, correction context, full history order), including backdated entries,
  resolved frequency, plan snapshots and original period labels.
- Recovery simulation (restored metadata): **without** renewal a revision is reused for different content
  and a stale edit is accepted (the hazard, demonstrated); **with** `renewGeneration` old-generation
  edits, appends, retries and cursors are rejected and write nothing.

### 16.7 Capacity and size measurements

Synthetic data, real SQLite, SQL cursor counters (`rowsRead`, `rowsWritten`) and `databaseSize`. These
are **not** verified billing figures. Statements are counted per operation; replays and reads write
nothing.

| Scenario | Operation | Statements | Rows read | Rows written |
| --- | --- | ---: | ---: | ---: |
| 11 reviews, 1 symbol | append | 12 | 27 | 5 |
| | edit current | 13 | 30 | 5 |
| | replay create / replay edit | 7 / 7 | 7 / 7 | 0 / 0 |
| | detail | 5 | 5 | 0 |
| | history page (20) | 3 | 13 | 0 |
| 200 reviews of maximal text (append from 199) | append | 12 | 216 | 5 |
| | edit current | 13 | 219 | 5 |
| | replay create / replay edit | 7 / 7 | 7 / 7 | 0 / 0 |
| | detail | 5 | 5 | 0 |
| | history page (20) / next page (25) | 3 / 3 | 23 / 29 | 0 / 0 |
| | append refused at the cap | 3 | 2 | 0 |
| 100 symbols × 20 reviews | append / edit | 12 / 13 | 38 / 41 | 5 / 5 |
| | summaries of 100 symbols | 101 | 101 | 0 |
| 999 symbols (1,000th symbol) | append of a new symbol | 10 | 13 | 5 |
| | summaries of 1,000 / 1 symbol(s) | 1,001 / 2 | 1,001 / 2 | 0 / 0 |
| | detail of an unassessed symbol | 2 | 1 | 0 |

Physical size: append at 199 → 200 maximal reviews grew the database by one 4 KiB page
(987,136 → 991,232 bytes); corrections and replays did not change it. **Overhead:** about 4,956 physical
bytes per maximally sized review against 3,415 logical bytes (1.45×); 1.7× to 2.1× for representative
reviews (about 360 logical bytes); tiny databases are dominated by page granularity. At that rate the
500,000,000-byte budget binds after roughly 100,000 maximal reviews, before the 200,000 the caps allow.

**Efficiency findings.** (1) A mutation reads the symbol's scheduling fields, at most 200 rows (216 at the
cap), because the shared lifecycle needs the complete history and scheduling is deliberately not
expressed in SQL; it is bounded and mutations are rare, so this was kept. Free text is not loaded for it.
(2) Without the maintained correction context a detail read would have had to scan up to 200 scheduling
rows; keeping the context in the summary row reduced it to 5 rows. (3) Overview fan-out was measured before choosing the query: one primary-key lookup per symbol
reads 1 row per symbol, `IN (...)` 2 and `json_each` 3 (and a statement accepts at most 100 bound
parameters), so lookups were chosen; 1,000 symbols cost 1,001 rows and no history. (4) A history page reads `limit + 1` review rows plus two state rows (23 for a page of 20).

### 16.8 Pagination behaviour

Order `(reviewedAt DESC, createdAt DESC, id DESC)`; default 20, maximum 25; cursor
`1~<generation>~<symbol>~<symbolRevision>~<reviewedAt>~<createdAt>~<id>`, at most 205 characters (bound
256), strictly parsed, bound as parameters only. Tested: all pages for six page sizes visit every review
once in order; ties on date, creation instant and ID; limits 0, 26, −1, 1.5, NaN, a string; empty history;
malformed, over-long, wrong-version, wrong-symbol, injected and old-generation cursors; another user's
cursor; `HISTORY_CHANGED` after a backdated append and a working reload, and no invalidation by an
unrelated symbol. Pagination is not a snapshot (documented).

### 16.9 Local and production configuration separation

The application declares the binding and the committed variable `RESEARCH_STORE_JURISDICTION = "eu"`;
the factory accepts only that value. Local runs use the default namespace through the SvelteKit `dev` flag
and, for the built preview only, the visibly named value `LOCAL_DEVELOPMENT_ONLY_DEFAULT_NAMESPACE`
passed by the preview script. Unit tests prove the value is absent from committed Wrangler configuration,
`package.json` and the deploy scripts, and appears in source only where handled. The built bundle was run
with the local value under `workerd`; the EU path under real `workerd` fails instead of falling back
(`Jurisdiction restrictions are not implemented in workerd`, asserted).

### 16.10 Commands and dependency changes

| Command | Change |
| --- | --- |
| `npm run dev` | Now supervises storage Worker + Vite (`scripts/dev.mjs`). `npm run dev:valuation` is the previous behaviour |
| `npm run preview` | Now supervises storage Worker + built app. `npm run preview:valuation` is the previous behaviour |
| `npm run test:integration` | New (`pretest:integration` bundles the storage Worker with `wrangler deploy --dry-run`) |
| `npm run gen` | Both configurations; `pregen` cleans `.svelte-kit` first (its output depends on `.svelte-kit/cloudflare`) |
| `npm run deploy` | Now `scripts/deploy-ordered.mjs`: build, storage Worker, application; `-- --dry-run` prints the plan |
| `npm run test:e2e` | Unchanged; Playwright now starts `npm run dev:valuation` |

Dependency: `@cloudflare/vitest-plugin` **1.10.2** (exact, dev). No production dependency was added;
`vitest-pool-workers` is not used. Lockfile side effects of the installation: the root `version` metadata
synchronized from `0.0.1` to `3.2.1`, and the hoisted transitive `zod` moved from 4.5.4 to 4.6.6. `npm ci`
in a clean copy succeeded with an unchanged lockfile, and unit tests (1,454), integration tests (85) and
the type check passed there.

### 16.11 Verification results

| Check | Result |
| --- | --- |
| `npm run test` | 62 files, **1,454 tests passed** (baseline before the task: 51 files, 1,325 tests) |
| `npm run test:integration` | 13 files, **85 tests passed** (storage project and cross-script project) |
| `npm run check` | `wrangler types --check` up to date; svelte-check 758 files, **0 errors, 0 warnings** |
| `npm run lint` | Prettier and ESLint clean |
| `npm run build` | Succeeded (includes `wrangler types --check`) |
| `npm run test:e2e` | Three full runs. **First run: 325 passed, 1 failed, 102 skipped** (a mobile stock-management test; the "Add stock" button stayed disabled until the 30 s timeout). The test passed 3 of 3 in isolation on both projects, and two further full runs were clean (**326 passed, 102 skipped** each). The change does not touch that code path; this is recorded as an observed timing flake, not proven pre-existing |
| Local dev and built `workerd` RPC | A **temporary** route (removed; its absence confirmed) drove append, replay, rejection, edit, history and summaries through `npm run dev` (Vite proxy) and through the built Worker; Valuation stayed `200`, the production auth path stayed `401` |
| Supervisor | Killing the storage Worker stopped everything with exit 1; `SIGINT` gave exit 130; a busy port was refused and a foreign process was left alone; no orphaned processes in any case. With no storage Worker, Valuation worked and Research failed with the generic error |

**Skips and limits of the tooling:** the 102 Playwright skips are the existing desktop-only and mobile-only `test.skip` guards in specs this task did not touch. The
Mermaid diagram added to `ARCHITECTURE.md` was **not rendered** (no local renderer; roadmap TASK-058 owns
the visual diagram review). The integration plugin carries its own beta Miniflare and `workerd`; clean-runner
CI is untested (accepted, O14). Test-file `console` output is not forwarded by the pool, so the measurement
report is published as a test annotation.

### 16.12 Tested behaviour versus documented platform guarantees

**Tested here (real `workerd` + SQLite):** transaction atomicity and rollback, uniqueness and constraints,
retry and revision semantics under concurrency, counters and budget arithmetic, pagination, isolation by
object, schema evolution, `databaseSize` reflecting and rolling back pending writes, typed RPC across a
script boundary. **Documented platform properties, not tested or not testable locally:** EU residency and
the jurisdiction namespace behaviour, private reachability of a *deployed* Worker, billing of SQL rows and
storage, point-in-time recovery semantics, the 1 GB per-object limit, remote behaviour of the ordered
deployment and of a binding to a not-yet-deployed script.

### 16.13 Assumptions, deviations and unresolved items

1. **Mechanism choices not fixed by the specification:** the committed `RESEARCH_STORE_JURISDICTION`
   variable and its local-only alternatives (§16.9); `--var` for the preview; the storage Worker has
   Workers Logs enabled so allowlisted failure diagnostics are captured (volume and billing unverified).
2. `npm run dev`, `preview` and `deploy` changed meaning; the previous behaviours remain as `dev:valuation`
   and `preview:valuation` (and `deploy` includes the same build step first). Playwright was pointed at
   `dev:valuation`.
3. A new diagnostic event name (`research_persistence_failure`) was added to the logger's union.
4. **Not implemented, deliberately:** a check inside the storage Worker that the object reports the `eu`
   jurisdiction (observed remotely in TASK-048b, not testable locally); a recovery or administrative
   operation (none may exist); wiring into the composition root.
5. **Not done (out of scope):** any remote verification, the Research API and UI, the recovery procedure
   (TASK-056), billing and dashboard checks, exposure confirmation of the deployed storage Worker.
6. **Still open elsewhere:** O10b (TASK-050). The keyed-hash object name remains an unapproved alternative
   that this task did not pursue.
7. The physical-size exception for storage-neutral and reducing corrections is deliberate; **no hard
   ceiling is claimed for them**. A same-size edit may allocate pages transiently; this was not provoked
   at scale.
8. **Carry-forward** (recorded in the roadmap): TASK-050 (DTOs, status mapping, O10b, 8 KiB limits and
   measured payloads, preview-context shape, generation and revision transport, composition wiring, user
   scoping); TASK-051 (generation-aware cache invalidation, independent request lifecycles, retry intent);
   TASK-056 (recovery quiescence and generation renewal, authenticated local preview, migration and
   rollout compatibility, billing, dashboard and exposure checks); TASK-058 (production release gates).
9. TASK-054/O13 acceptance by the Product Owner and its limits (493 UTF-8 bytes; removal 1,024 raw and
   256 trimmed) are recorded in the decision register and roadmap, as the specification required. No
   production inspection or migration was performed.

