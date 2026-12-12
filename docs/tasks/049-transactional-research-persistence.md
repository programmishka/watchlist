# TASK-049 — Transactional Research Persistence

**Status:** Ready  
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
