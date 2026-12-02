# TASK-047: Stock Research — Domain Model and Architecture Design

## Status: Done

> **Follow-up.** The design deliverable of this task was subsequently revised by
> `docs/tasks/047-followup-architecture-decision-resolution.md`, which resolved
> this task's open decisions O1-O11 and replaced the KV persistence
> recommendation. The deliverable
> (`docs/architecture/stock-research-architecture-design.md`) now contains both
> revisions: Part I is this task's record, Part II is the revised proposal and
> is authoritative on conflict. This task's status remains `Done`.

## Goal

Design the Stock Research capability for Watchlist V4 before implementing production code. Extend the existing quantitative valuation and savings-allocation workspace with independent qualitative investment monitoring, historical fundamental reviews and deterministic fiscal-period scheduling.

The primary product functionality remains Target Price, Distance to Target and Savings Amount. Research must complement, not replace or complicate, these workflows. Optimize the architecture for human readability, small cohesive responsibilities, explicit state ownership, testability and long-term maintenance.

This is an analysis and design task only. Do not implement the feature, change production behavior or deploy.

## Required context

Read CLAUDE.md, ARCHITECTURE.md, README.md, the actual repository, the frontend architecture audit, TASK-008/026/028 (authentication), TASK-029/030 (symbol identity), TASK-031/046 (financial semantics), TASK-037–040 (input boundaries and diagnostics), and TASK-041–044 (frontend responsibilities). Inspect current domain models, repository interfaces, KV keys, composition root, API handlers, client shell/API, Workspace, components and tests. Historical descriptions are not substitutes for current code.

## 1. Binding product decisions

- Research identity is authenticated user + canonical Stock Symbol, independent of Watchlist membership. Reuse existing symbol normalization and validation; do not introduce a second identity scheme.
- The same symbol in multiple Watchlists shares one Research History and current summary for that user. Different users remain isolated.
- Removing a stock or deleting a Watchlist must not delete its Research History. Re-adding a stock restores access to its existing research.
- Existing stocks without research appear as Not assessed. No migration or fabricated initial reviews is required.
- Research and Valuation are independent. Research changes must not alter Target Price, Investment Factor, Savings Amount or invalidate an existing allocation. Research status is informational, not an allocation multiplier or exclusion rule.
- Price, currency, Target Price and Distance are read from existing valuation data when needed; never duplicate them in persisted research records.
- All UI labels and technical documentation are in English.

## 2. Research domain concepts

Evaluate a model with three explicit concepts:

- ResearchReview: one documented fundamental assessment, with stable identity.
- ResearchHistory: the chronological collection of reviews for one user and symbol.
- ResearchSummary: current thesis, frequency, latest fundamental review date, last reviewed earnings period and next planned review. Prefer a derived read model; justify any persisted projection.

A review should conceptually contain:

| Field | Proposed type / meaning |
|---|---|
| id | Stable server-controlled review identifier |
| reviewedAt | Date-only value representing the actual review date |
| reviewType | EARNINGS or EVENT_DRIVEN |
| reportingPeriod | Structured fiscal period; required for EARNINGS, optional for EVENT_DRIVEN |
| thesisStatus | INTACT, UNDER_OBSERVATION, AT_RISK; NOT_ASSESSED semantics to be clarified |
| reviewFrequency | ANNUALLY, SEMI_ANNUALLY, QUARTERLY; optional where appropriate |
| nextReviewPeriodOverride | Optional structured fiscal period |
| monitoringFocus | Optional bounded short free text |
| comment | Optional bounded multiline summary |
| sourceUrl | Optional bounded reference link |

These are conceptual fields, not a mandated storage schema. Propose exact types, invariants, optionality, identifiers and timestamps. Distinguish review date from creation/update timestamps. Define date-only semantics without timezone-induced date shifts.

Not assessed is the default for absent research, not an implicit positive assessment. Decide whether it should also be an explicitly persistable review status and explain the consequences; request PO approval if needed.

## 3. Thesis status and frequency

| UI label | Suggested default frequency |
|---|---|
| Intact | Annually |
| Under observation | Semi-annually |
| At risk | Quarterly |
| Not assessed | None |

Use Under observation consistently, not Monitor. Defaults are input assistance, not mandatory business constraints. A user can choose another frequency. Do not silently overwrite a deliberately selected frequency when the thesis changes. Propose a clear UI rule distinguishing a suggested default from an explicit user choice.

## 4. Fiscal reporting periods — binding rules

Store fiscal year and period separately, not as free text. Support Q1, Q2, Q3, Q4, H1, H2 and FY for the actual reviewed reporting period. Preserve the actual period in history; do not rewrite Q4 to FY or Q2 to H1 in stored reviews.

Scheduling uses fixed fiscal reporting checkpoints, not elapsed calendar time or the review date.

- Annually: FY.
- Semi-annually: H1 and FY.
- Quarterly: Q1, Q2, Q3 and FY.
- Q2 and H1 share a scheduling checkpoint but are not analytically identical.
- Q4, H2 and FY share the year-end checkpoint but are not analytically identical.
- Automatic year-end output is FY, not Q4 or H2.
- An off-cycle earnings review does not permanently shift the regular schedule.
- A manual override can account for unusual reporting rhythms, including a Q4-only review that still requires a full FY assessment at the same checkpoint.

### Authoritative calculation matrix

| Last reviewed period | Annually | Semi-annually | Quarterly |
|---|---|---|---|
| Q1 FY2026 | FY2026 | H1 FY2026 | Q2 FY2026 |
| Q2 FY2026 | FY2026 | FY2026 | Q3 FY2026 |
| H1 FY2026 | FY2026 | FY2026 | Q3 FY2026 |
| Q3 FY2026 | FY2026 | FY2026 | FY2026 |
| Q4 FY2026 | FY2027 | H1 FY2027 | Q1 FY2027 |
| H2 FY2026 | FY2027 | H1 FY2027 | Q1 FY2027 |
| FY2026 | FY2027 | H1 FY2027 | Q1 FY2027 |

Conceptual algorithm: map actual periods to checkpoints 1–4, find the next strictly later allowed checkpoint, or roll over to the first checkpoint of the next fiscal year. Map checkpoint 4 to FY and checkpoint 2 to H1 for semi-annual scheduling, Q2 for quarterly scheduling.

The future implementation must use a deterministic pure TypeScript function, independent of Svelte, HTTP, KV, current time and external providers. Server calculation is authoritative; a client-safe shared implementation may provide immediate preview. Do not implement it in this task.

Specify fiscal-year bounds and rollover behavior. Fiscal year labels are company-specific and must not be inferred from calendar dates. Include all 21 matrix cases in the proposed test plan, plus boundary and override cases.

## 5. Earnings versus event-driven reviews

EARNINGS documents an actual assessment of financial results. EVENT_DRIVEN documents an assessment triggered by a company event, e.g. governance, investigation, acquisition or management change, without necessarily reviewing new financial results.

Binding rules:

- Last fundamental review and last reviewed earnings period are distinct concepts.
- An EVENT_DRIVEN review can update current thesis, frequency and notes but does not advance the last reviewed earnings period, even if a reporting period is supplied for context.
- An EVENT_DRIVEN review without a frequency change preserves the existing regular review plan by default.
- An EVENT_DRIVEN review with a frequency change recalculates the automatic schedule from the last reviewed earnings period, not from the event date or contextual reporting period.
- Without any earnings review, no automatic next period can be inferred. A manual plan may still be useful; define its semantics.

Example: EARNINGS Q3 FY2027 followed by two EVENT_DRIVEN reviews still has Q3 FY2027 as its last reviewed earnings period. The current thesis comes from the current review, not necessarily the last earnings review.

### Decisions requiring explicit PO review

Propose and document a transition matrix covering automatic and manual planning, including:

- New EARNINGS review: proposed default is to clear the previous override and calculate a new schedule.
- EVENT_DRIVEN with unchanged frequency: proposed default is to retain an existing override.
- EVENT_DRIVEN with changed frequency: decide whether an existing override survives or requires explicit confirmation/reset; distinguish automatic recalculation from the effective overridden result.
- Reset override: return to automatic scheduling, or no schedule if no earnings anchor exists.
- First event-driven review, absent frequency, and changes to frequency or thesis while editing an existing review.
- Manual override at the same checkpoint (e.g. Q4 to FY), earlier periods, and years outside the automatic horizon.

Do not silently treat these proposed override lifecycle rules as approved. Identify unresolved decisions in the completion report.

## 6. History semantics

Research History is a first-class requirement, not a technical audit log.

Provide two distinct user intents:

- New fundamental review: append a new review, preserving previous reviews.
- Edit current review: correct or supplement the current review without generating a new fundamental review for every typo or edit.

Propose rules for chronological ordering, equal review dates, backdated entries, correction of reviewedAt/reportingPeriod/reviewType, and determining the current review and latest earnings anchor. Explain whether historical reviews are immutable and whether historical correction/deletion is deferred. Do not introduce silent data loss, automatic truncation or retention expiry. Define how a correction affects the derived summary and schedule. Consider whether effective planned periods must be captured in historical records to preserve what the user decided at that time, rather than recalculating all history using future rules.

## 7. Persistence and consistency investigation

Inspect the current Cloudflare KV repository design and user-scoped keys. Compare at least:

1. One bounded history document per user and symbol.
2. Separate review records with an index or current-summary projection.
3. An alternative storage approach only if justified by actual consistency or scalability requirements (e.g. Durable Objects or D1).

Evaluate long-term growth over 5–10 years, current-summary read efficiency for up to 1,000 stocks, history pagination, KV operation counts, write amplification, platform limits, free-plan implications, eventual consistency, concurrent writes from multiple tabs/devices, lost updates, partial failures and retry/idempotency behavior. Verify current platform claims against official Cloudflare documentation and record sources and date. Do not assume KV provides transactions or atomic compare-and-swap. Distinguish guarantees from best-effort protections.

Recommend one concrete persistence design with key/schema examples, read/write sequences, isolation boundaries, capacity policy, consistency guarantees and failure recovery. Explain how current summaries can be loaded without reading every historical review or performing unbounded fan-out. If a new storage service is recommended, explain cost/operational tradeoffs and request approval; do not provision it.

## 8. Validation, resource limits and security

Reuse the established server-authoritative input boundary philosophy. Client constraints are UX only. Propose shared validation rules for enum values, structured periods, date validity, symbol identity, review IDs, field lengths and history/page limits.

Initial candidate limits (not yet approved): Monitoring Focus 250 characters, Short Comment 1,000 characters, Source URL 2,048 characters. Free text is sufficient for V4; structured monitoring tags are deferred. Source URL is optional; full Quartr reports and attachments are out of scope.

Explicitly calculate worst-case serialized UTF-8 JSON sizes including escaping, Unicode and all fields. The existing 4 KiB JSON-body boundary may conflict with these candidate limits. Recommend compatible field limits or a narrowly justified endpoint-specific body policy; do not weaken existing API limits silently. Consider total research records per user, history per symbol, bulk summary request size and response size. Propose explicit capacity errors and non-destructive behavior at limits.

Treat notes as plain text, never executable HTML. Validate source URL scheme (HTTP/HTTPS only), safe link rendering and no server-side fetching of user-provided URLs. Preserve authentication and user-scoped authorization; never accept a client-supplied user identity. Do not log research notes, source URLs, user identifiers, tokens or full payloads. Define safe diagnostic metadata and error envelopes consistent with current conventions.

## 9. Application services and REST API design

Propose concrete routes, methods, request/response DTOs and error/status semantics for:

- Current Research Summary for the active Watchlist (bounded batch/read strategy).
- Current review/detail for a symbol.
- Paginated Research History for a symbol.
- Creating a new review.
- Editing the current review.

Explain whether research access requires current Watchlist membership, especially for retained history of removed symbols; propose an authorization policy consistent with user ownership and resource protection. Define stale-edit/conflict handling and retry semantics. Keep provider calls out of research writes unless a concrete requirement justifies them. Do not duplicate market-data loading or introduce provider-dependent research availability. Existing Valuation API contracts and behavior should remain unchanged wherever practical.

Define domain, repository, application-service, API and composition-root responsibilities, using the existing project conventions. Keep scheduling pure and independent of persistence. Provide example payloads and representative success/failure sequences.

## 10. Frontend architecture and UX

Preserve the architecture established by TASK-041–044. Evaluate a separate per-page-instance ResearchWorkspace versus a simpler cohesive alternative. Do not turn WatchlistWorkspace into a second monolithic controller. Define how active Watchlist/symbol identity is shared explicitly, how research state is loaded and invalidated, and how stale asynchronous responses are prevented from updating the wrong Watchlist or symbol. No mutable module singleton, hidden global store or new state-management framework.

### Valuation (default)

Keep the existing financial table/cards, Target Price and Savings Amount prominent. Add a compact research action/status indicator near existing Actions (or another justified location). Thesis status is independent of distance colors. Use accessible names and non-color status cues. Avoid additional wide research columns and horizontal scrolling. Preserve existing responsive behavior; measure any breakpoint changes rather than assuming them.

### Research detail drawer

Propose a responsive side panel on wide screens and full-screen detail on narrow screens. Show company/symbol and read-only Price, Target Price and Distance context from existing data. Group fields into Investment Thesis, Review Schedule and Research Notes. Provide explicit New fundamental review and Edit current review actions, save/cancel, error/busy states and unsaved-change handling. Include review type, date picker, structured fiscal period/year controls, frequency, automatic next-period preview and manual override. A compact fiscal timeline is a desirable visual aid, not a second scheduling engine. Ensure keyboard/focus management, accessible labels and predictable close behavior.

### Research Overview

Provide Valuation | Research view switching for the same active Watchlist; Valuation remains default. Research Overview shows company/symbol, last fundamental review, last reviewed earnings period, thesis, frequency and next review period. Status counts act as filters; use Under observation consistently. Keep long notes in the drawer. Propose sorting/filtering, empty/missing states, responsive Table/Card behavior, state preservation across view changes and efficient summary loading. Do not introduce watchlist-wide or cross-user research aggregation beyond the active Watchlist in V4.

### History presentation

Propose a chronological, paginated history view within the research detail experience, distinguishing EARNINGS and EVENT_DRIVEN and showing the current review clearly. Do not confuse review date with fiscal period. Preserve historical notes and decisions.

### No calendar-based due indicator yet

Fiscal periods do not establish actual earnings publication dates. Defer Review due, notifications, earnings-calendar integration and automatic report retrieval. Do not infer due/overdue from calendar quarters. No new market-data/FX provider changes.

## 11. Test strategy and invariants

Map proposed tests to layers, including:

- Pure scheduling: all 21 matrix cases, equivalent checkpoints, fiscal-year rollover, no anchor, manual override and event-driven transitions.
- Domain/history: append vs correction, chronology, equal dates, backdating, current summary, latest earnings anchor and historical preservation.
- Repository: user isolation, canonical symbol, cross-Watchlist sharing, removal/re-add retention, bounded reads, pagination, capacity, concurrency/failure guarantees.
- API: authentication, malformed input, size limits, conflicts, no unintended provider calls, stable error envelope.
- Workspace: independent instances, stale responses, view switching, draft preservation, successful/failed saves, no allocation invalidation.
- E2E: accessible drawer, keyboard/focus, responsive overview, history, status filtering, preview/override and unchanged Valuation workflows.

Identify existing tests protecting current behavior and any characterization gaps before implementation. Each future phase must leave test, test:e2e, check, lint and build green.

## 12. Deliverables

Create docs/architecture/stock-research-architecture-design.md containing:

1. Existing architecture and integration points with concrete file references.
2. Binding product decisions and explicit proposed/unresolved decisions.
3. Domain types, invariants and lifecycle/transition tables.
4. Full scheduling matrix and proposed pure-function contract.
5. History semantics and current-summary derivation.
6. Persistence alternatives, cost/scale estimates, consistency analysis and recommendation.
7. Proposed key/schema examples and API contracts.
8. Validation/security/resource-boundary matrix and byte-budget calculation.
9. Frontend responsibility diagram, state ownership and UX workflows.
10. Test plan, risks, non-goals and incremental implementation sequence.
11. PO decision register with recommended defaults and consequences.

Use clear Markdown tables and diagrams. Keep accepted architecture distinct from proposals. ARCHITECTURE.md may receive a concise link to the design document, but must not describe unimplemented architecture as already present.

## 13. Proposed implementation sequence

Evaluate and refine the following sequence without implementing any phase:

| Task | Scope |
|---|---|
| 048 | Research Domain and Fiscal Review Scheduling |
| 049 | Research Repository and Historical Persistence |
| 050 | Research Application Services, Validation and REST API |
| 051 | Research Workspace and Detail Drawer |
| 052 | Responsive Research Overview |
| 053 | Research History Presentation |

For each phase specify dependencies, responsibilities, acceptance boundaries, tests and why it can be reviewed independently. Avoid unnecessary task fragmentation. Flag any dependency that requires reordering.

## Non-goals

No production code, schema migration, storage provisioning, new dependencies, API implementation, UI implementation, allocation formula changes, provider changes, automatic earnings-calendar integration, due notifications, full report storage, structured monitoring tags, numeric quality scores, cross-Watchlist overview, unrelated refactoring or production deployment.

## Acceptance criteria

- Actual repository architecture inspected and integration points documented.
- User + canonical symbol identity and retention independent of Watchlists explicitly preserved.
- Research/Valuation independence and no allocation side effects documented.
- All seven actual reporting periods and all 21 scheduling combinations preserved exactly.
- Event-driven reviews do not advance the earnings anchor.
- Override lifecycle and unresolved edge cases explicitly identified for PO approval.
- Append vs correction semantics and historical ordering defined or flagged for approval.
- Persistence alternatives compared with realistic operation counts, growth and consistency limitations.
- Concrete recommended persistence and API designs provided without implementation.
- Worst-case JSON byte budget and resource limits addressed.
- Security, user isolation and plain-text/source-link rules documented.
- Frontend state ownership, responsive UI and existing behavior preservation addressed.
- Test strategy and independently reviewable TASK-048+ plan provided.
- No production code or behavior changed.
- Documentation distinguishes approved requirements from recommendations.
- Existing checks pass; no production deployment.

## Verification

Run npm run test, npm run check, npm run lint and npm run build. E2E is not mandatory if only documentation changes; explain any omission. Verify the design against actual source files and official platform documentation. Do not claim checks were run unless executed.

## Completion report

Report files changed, current architecture findings, proposed domain model, scheduling contract, event-driven/override rules, history semantics, persistence alternatives and recommendation, quantified read/write/storage implications, consistency limitations, API design, validation and byte-budget findings, frontend responsibility recommendation, test strategy, revised task sequence, all unresolved PO decisions, documentation changes, verification results and any deviations.

Mark TASK-047 Done when the design deliverable and verification are complete. Done means the analysis is complete, not that unresolved design decisions are approved. Do not start TASK-048 until the Product Owner has reviewed the design and resolved blocking decisions.

Do not stage, commit, push or deploy. Git operations are performed manually by the Product Owner.
