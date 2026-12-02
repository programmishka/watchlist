# TASK-047 Follow-up: Architecture Decision Resolution and Persistence Review

## Status: Done

## Goal

Revise the Stock Research architecture proposal before implementation of Version 4.0.0. Resolve the product decisions below, investigate transactional persistence, and correct the identified consistency, security, and frontend lifecycle weaknesses. Produce a coherent, implementation-ready design for Product Owner approval. This is an analysis-only task; TASK-048 must not begin.

## Required reading

- CLAUDE.md and ARCHITECTURE.md
- docs/tasks/047-stock-research-domain-architecture-design.md
- docs/architecture/stock-research-architecture-design.md (original TASK-047 deliverable)
- TASK-037 through TASK-044 and TASK-046 where relevant
- Actual persistence repositories, composition root, Worker configuration, authentication boundary, bounded JSON reader, client workspaces and responsive components

Preserve the original proposal's decision history. Clearly distinguish binding requirements, verified findings, recommendations and unresolved decisions. The following directions supersede conflicting recommendations in the original proposal; they are the baseline for the revised design, subject to final PO approval.

## 1. Product and domain decisions

Research identity remains authenticated user + canonical Stock Symbol. Research survives removal from any or all Watchlists. Existing data requires no migration. Research and Valuation remain independent: no changes to Target Price, Investment Factor, Savings Amount, allocation invalidation or provider calls. Valuation remains the default view. All application labels and documentation are English.

### O1 — Not assessed

NOT_ASSESSED is derived only after a successful authoritative read confirms no reviews exist. Persist only INTACT, UNDER_OBSERVATION and AT_RISK. Do not fabricate reviews for existing stocks.

### O2 — Earnings anchor (revised)

Separate current qualitative assessment from the earnings anchor:

- Current review: greatest reviewedAt, then createdAt, then id, using a deterministic total order.
- Current thesis: current review's thesis.
- Earnings anchor: greatest fiscal year and fiscal checkpoint among EARNINGS reviews, regardless of review date. For equivalent checkpoints, use deterministic review ordering to select the original period label. Never rewrite the stored period label.
- EVENT_DRIVEN contextual periods never advance the anchor.
- A newly recorded analysis of older earnings may change the current thesis but must not regress the regular earnings anchor.
- A correction of the current review may legitimately change the anchor if it corrects the underlying evidence; derive from the remaining valid history and explain the consequences before save.

Example: Q3 FY2026 reviewed November 24, then Q1 FY2026 reviewed December 2. Current thesis comes from December 2; anchor remains Q3 FY2026; quarterly next review is FY2026.

Preserve the authoritative 21-case matrix:

| Anchor (FY2026) | Annually | Semi-annually | Quarterly |
|---|---|---|---|
| Q1 | FY2026 | H1 FY2026 | Q2 FY2026 |
| Q2 | FY2026 | FY2026 | Q3 FY2026 |
| H1 | FY2026 | FY2026 | Q3 FY2026 |
| Q3 | FY2026 | FY2026 | FY2026 |
| Q4 | FY2027 | H1 FY2027 | Q1 FY2027 |
| H2 | FY2027 | H1 FY2027 | Q1 FY2027 |
| FY | FY2027 | H1 FY2027 | Q1 FY2027 |

Q2/H1 and Q4/H2/FY are equivalent checkpoints, not identical analytical periods. Automatic year-end output is FY. No calendar-based due dates, earnings calendar or notifications.

### O3–O5 — Override lifecycle

- New current EARNINGS review: clear the previous override by default and calculate from the authoritative anchor.
- New current EVENT_DRIVEN review with unchanged effective frequency: preserve the existing plan, including override.
- New current EVENT_DRIVEN review with changed effective frequency: clear override by default, show the previous override and newly calculated result, allow explicit re-entry before saving.
- Edit current review: preserve override unless explicitly cleared or replaced.
- Explicit null resets to automatic; explicit period replaces override; absent field follows the relevant lifecycle rule.
- No earnings anchor or no effective frequency: no automatic plan; manual override remains possible.
- Earlier or same-checkpoint overrides are permitted; warn for an earlier checkpoint. Do not reject legitimate FY follow-up after a Q4-only analysis.
- Backdated append that does not become current must not accidentally reset the current override or change current thesis. Explain how an older entry that advances the highest earnings anchor affects the live automatic plan.

Retain status-based frequency suggestions (Intact: Annually; Under observation: Semi-annually; At risk: Quarterly). Suggestions must not silently overwrite a previously deliberate selection, including when opening an existing review. Specify inheritance and explicit clearing semantics for optional frequency fields and full-representation PUT.

### O7 — History lifecycle

New fundamental review appends; Edit current review corrects in place, retaining identity and createdAt. Historical entries are immutable in V4; no deletion. Preserve historical effectivePlannedPeriod snapshots. Define snapshot semantics for backdated entries and corrections, including whether the snapshot reflects the corrected decision or the plan at recording time. Do not silently rewrite older snapshots. Clarify that current automatic planning derives from current rules, not snapshots.

### O8 — Shared pure scheduling

One client-safe pure TypeScript implementation for scheduling and preview; server authoritative. Separate domain types from storage/transport metadata. No shared module imports server-only modules. Define a coherent summary function signature including symbol identity; the original reviews-only signature cannot derive symbol from reviews that do not contain it.

### O10 — Date-only boundary

Keep reviewedAt as YYYY-MM-DD, real calendar date, no timezone conversion of stored dates. Backdating allowed; future reviews rejected. Investigate a precise timezone policy that avoids rejecting a legitimate local today near UTC midnight. Compare explicit user timezone, documented UTC convention and bounded tolerance; identify trust implications and propose one deterministic, testable policy. Do not silently trust client time or infer timezone from location. Include leap-year and UTC boundary cases. Fiscal years remain 1900–2100; rollover beyond 2100 produces no automatic period.

## 2. O6/O6b — Persistence decision (open)

The original recommendation is per-symbol KV history plus a per-user summary projection. It correctly acknowledges that KV lacks atomic compare-and-swap. Reassess it against the following requirement:

**A successfully acknowledged Research Review must not be silently lost through a concurrent create or edit.** A stale edit must not overwrite a newer accepted correction without detection. UI single-flight guards, eventual consistency, revision prechecks and retry IDs alone do not provide this guarantee.

Compare at least:

1. Existing KV history + projection proposal, including its fundamental limitations.
2. SQLite-backed Durable Object per authenticated user, holding all that user's research records.
3. Alternative DO granularity (per symbol) and its impact on overview queries and authoritative user-wide limits.
4. D1 as a comparison baseline, explicitly accounting for the existing no-relational-DBMS architecture constraint. Do not assume approval of any new storage primitive.

For the per-user DO option, provide concrete proposed schema, indexes, revision strategy, atomic append/edit transaction boundaries, summary query or transactionally maintained summary, pagination, capacity checks and idempotency. Evaluate whether direct queries or a transactional summary table are simpler; do not recreate KV projection repair unnecessarily. Explain object identity derived exclusively from authenticated user ID, internal RPC boundary, authorization, error mapping and dependency direction. Keep existing Watchlist and Target Price KV repositories unchanged; no migration of existing data.

Investigate actual SvelteKit Cloudflare adapter/Worker entry-point integration: how a named Durable Object class is exported alongside the generated Worker and Static Assets routing, Wrangler bindings and migrations, generated types, local Vite development, preview/workerd and test setup. Inspect installed versions and official current Cloudflare documentation; distinguish verified compatibility from assumptions. No production provisioning, configuration edits or deployment. If runtime compatibility cannot be established through inspection, propose a narrowly scoped subsequent spike and its success criteria; do not implement it here.

Compare free-plan eligibility, account-wide quotas (not per-user allowances), read/write accounting including SQL indexes, storage, request/CPU/duration costs, operational complexity, backup/export/recovery options and long-term growth. Use realistic and worst-case workloads and dated official sources. Do not promise zero cost or absolute durability beyond platform guarantees.

### Revision and atomicity

The original {reviewCount,currentReviewId} revision is insufficient: an in-place edit changes neither. Define a monotonic revision or equivalent unique mutation version that changes on every accepted content mutation. Specify its scope, initial value, mandatory expected revision for edits and appropriate create semantics. Check and update within the same atomic transaction. Demonstrate two stale concurrent edits, concurrent appends, append/edit races, different-symbol writes, timeout/retry and rollback behavior with sequence diagrams or pseudocode.

Define retry identity scope and payload mismatch behavior. Same retry key + same logical request must not append twice; reuse with different content must be rejected. Explain how retries return an authoritative result even after subsequent edits. Avoid claiming an edit is idempotent merely because it uses PUT when metadata or revision changes.

### Projection and read consistency

If KV projection remains a candidate, explain why revision-aware repair still cannot guarantee atomic history or authoritative capacity. A projection repair must not overwrite newer data from stale reads. Identify read-side effects and extra operations honestly. Resolve O6b only after selecting storage; if transactional storage removes the projection failure mode, remove the proposed partial-success warning and repair machinery from the revised design. Distinguish an unavailable read from confirmed absence.

## 3. O9 — Capacity and pagination

Baseline limits: 200 reviews per symbol, 1,000 researched symbols per user, history page default 20 and maximum 25. Enforce counts against authoritative storage atomically with creation; do not rely on a potentially stale projection. At capacity, existing data stays readable and current reviews editable; no truncation or silent deletion. Quantify worst-case aggregate storage across users and identify whether additional byte-budget controls are necessary for the desired free-tier operation. Propose rather than silently impose further limits.

Replace or explicitly justify offset pagination. Specify deterministic ordering and cursor behavior when a new review is appended, a backdated review is inserted or a current review's date changes between pages. Prefer stable keyset pagination or a revision-bound cursor with explicit reload semantics. Bound and validate cursor length and structure; test duplicates, omissions and stale cursors.

## 4. O11 — Input boundaries and security

Baseline: Monitoring Focus 250 UTF-16 code units; Short Comment 1,000; Source URL 2,048; research write bodies 8 KiB; all existing JSON endpoints retain 4 KiB. Reuse bounded streaming reader, authentication before body parsing, server authoritative validation, shared client-safe rules, and stable error envelopes.

Recalculate byte budgets using actual JSON.stringify and UTF-8 byte counts. Include quotes, backslashes, LF, BMP characters, astral characters, isolated UTF-16 surrogates, maximum metadata and revision/cursor fields. The original 3-byte-per-code-unit argument is not sufficient for escaped lone surrogates. Decide whether malformed Unicode is rejected; ensure every accepted maximal canonical client payload fits the endpoint limit. Distinguish canonical serialization from arbitrary equivalent wire encodings, which remain subject to the raw byte cap. Verify URL escaping assumptions, not merely ASCII character count. Report measured payload sizes and planned boundary tests at exact limit and limit+1. If limits conflict, return explicit alternatives for approval.

Retain plain-text rendering, no {@html}, http/https URLs only, no credentials, no server-side fetching, safe external links. Do not log research text, URLs, tokens, user IDs, full payloads or storage keys. Prefer allowlisted diagnostic reason codes over raw exception messages that may contain private content. Review actual user ID and symbol key bounds; do not assume observed Access subject lengths are guaranteed limits. Define path/query validation, strict enum/date/period validation and handling of unknown fields without silently dropping newer persisted fields on rewrite.

## 5. Frontend architecture corrections

Keep separate per-page WatchlistWorkspace and ResearchWorkspace; no singleton, no direct workspace-to-workspace dependency, no unnecessary researchShell. Route owns composition and explicit identity sharing. Research operations do not join valuation managementBusy or invalidate allocation.

### Loading and membership

Define one consistent strategy: recommend loading summaries for the active Watchlist when its valuation rows become available, because status indicators are visible in Valuation. Reuse loaded summaries when switching to Research. No research failure blocks valuation. Distinguish Loading, Research unavailable and confirmed Not assessed; do not count unknown entries as unassessed. Specify retry UX and behavior on same-Watchlist stock add/remove, re-add of retained research, tab change, create/delete replacement and empty watchlists. Ensure the UI does not display stale statuses from another Watchlist. Preserve valuation filter/sort/allocation across view switches.

### Independent asynchronous lifecycles

Replace the proposed single global request sequence with separate summary, detail and history request generations and a distinct save lifecycle. Scope responses by relevant Watchlist/symbol and generation. An unrelated history read must not discard a valid summary or save result. Define behavior if a save completes after drawer close, symbol change or Watchlist switch: the server mutation may already have succeeded; never misreport it as cancelled, apply it only to matching identity or invalidate relevant cached data for later reload. Define single-flight save, dirty draft preservation, stale response handling, retry and busy cleanup. Include deterministic deferred-promise unit-test scenarios. Specify how active identity changes are observed at composition level without modifying valuation workflow internals or creating duplicate requests.

### Presentation

Retain compact Research indicator in Actions, separate thesis colors and non-color status cues, shared Table/Card behavior, accessible native dialog and responsive drawer. Measure actual table fit before widening Actions; preserve no horizontal page/table scrolling at the chosen breakpoint. Do not assume Research Overview must use the same breakpoint without measuring its own content. No inert history button: introduce the control only when functional. No changes to existing valuation financial columns or formulas. Specify accessible error, loading and unavailable states, keyboard/focus restoration and dirty-close behavior.

## 6. API and domain contract review

Revise the proposed REST routes, DTOs and error mapping to match the recommended persistence option. Preserve existing valuation contracts and authentication. Research remains accessible by authenticated user + syntactically valid canonical symbol, independent of membership; no provider call. Watchlist-scoped summary endpoint verifies ownership. Specify no-history response, create/edit status codes, conflict response, authoritative revision returned on reads and writes, and pagination contract. Clarify full PUT versus absent/null override and frequency semantics. Remove projection-specific routes/warnings if not required. Keep server-only storage details out of shared DTOs and pure functions.

## 7. Verification and revised implementation plan

Produce a test matrix covering all 21 schedule combinations, anchor regression, equivalent checkpoints, event-driven reviews, override transitions, backdated entries, current corrections, snapshots, timezone boundaries, maximal payloads, authoritative limits, concurrent writes, idempotency, pagination, user isolation, independent frontend request lifecycles and unchanged allocation behavior. Distinguish unit tests from real workerd/storage integration tests and Playwright coverage. A fake repository alone cannot prove platform transaction guarantees.

Revise TASK-048–053 sequence if needed; identify any required compatibility spike before persistence implementation. Each phase must have independently reviewable boundaries. Do not create implementation code or start subsequent tasks. Run existing npm run test, check, lint and build; E2E may be omitted with explicit justification if only documentation changes. Report only checks actually executed.

## 8. Deliverables and acceptance criteria

Update docs/architecture/stock-research-architecture-design.md with a clearly marked revised proposal and decision history. Include an updated O1–O11/O6b register distinguishing resolved baseline directions from decisions still requiring PO approval. Add a concise follow-up reference to TASK-047 and ARCHITECTURE.md if appropriate; do not present unapproved storage decisions as accepted architecture.

The follow-up is complete when:

- All product rules and the 21-case matrix are preserved, with the corrected highest-checkpoint earnings anchor.
- Persistence alternatives are compared against the no-silent-lost-update requirement, with a concrete transactional design and verified or explicitly unresolved runtime integration.
- Revision, retry, capacity, summary and pagination semantics are coherent and testable.
- Byte budgets are empirically checked and security boundaries remain explicit.
- Date-only timezone policy is proposed with trade-offs.
- Frontend loading states and independent request lifecycles are unambiguous.
- Shared domain types and API contracts are internally consistent.
- Revised task sequence and test strategy are documented.
- Remaining decisions and blockers are explicitly presented for PO approval.
- No production code, storage schema, Worker configuration, API or UI is changed.

## Completion Report

Report files changed; decision register; anchor and override changes; persistence comparison and recommendation; transaction/revision/idempotency design; Cloudflare adapter and local runtime evidence; cost and capacity calculations; measured JSON payload sizes; timezone proposal; pagination and frontend lifecycle corrections; revised API and task sequence; verification results; assumptions, deviations and unresolved blockers.

Keep original TASK-047 Done. Mark this follow-up Done only when the analysis and documentation are complete. Done does not mean the revised architecture is approved. Wait for explicit Product Owner approval before TASK-048 or any implementation spike. Do not provision resources, deploy, stage, commit or push.
