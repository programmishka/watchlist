# Architecture decisions

This directory holds the Architecture Decision Records (ADRs) and the decision register. It is the
authoritative home for **why** the system is built the way it is, and for the approval state of
each decision.

- [`ARCHITECTURE.md`](../../ARCHITECTURE.md) describes the implemented system and summarizes the
  rationale. ADRs add context, alternatives and consequences.
- [`research-target-architecture.md`](../architecture/research-target-architecture.md) describes the
  accepted Research target design. Its decisions are recorded here.

## ADR conventions

- One file per decision: `ADR-NNN-short-title.md`. IDs are stable and never reused.
- Status is one of **Proposed**, **Accepted**, **Superseded** (with a link to the successor) or
  **Rejected**.
- Implementation status is stated separately, because accepted decisions may not be implemented
  yet.
- Sections: context, decision, rationale, alternatives actually considered, consequences and
  limitations, related evidence.
- Missing historical evidence is stated explicitly, never invented. ADR-001 to ADR-011 were written
  retrospectively by TASK-059 from existing records.
- Change a decision by updating the ADR's status and adding a new ADR. Do not rewrite history.
- **Product Owner approval is never inferred** from a recommendation, a completed task or a
  successful experiment.

## Index

| ADR | Title | Status | Implementation |
| --- | --- | --- | --- |
| [ADR-001](ADR-001-full-stack-sveltekit.md) | Full-stack SvelteKit, Svelte 5 and TypeScript in one codebase | Accepted | Implemented |
| [ADR-002](ADR-002-cloudflare-workers-runtime.md) | Cloudflare Workers runtime under a zero-cost constraint | Accepted | Implemented |
| [ADR-003](ADR-003-cloudflare-access-jwt-identity.md) | Cloudflare Access with server-verified JWT identity | Accepted (supersedes TASK-008 `ctx.access`) | Implemented |
| [ADR-004](ADR-004-kv-per-user-documents.md) | Workers KV per-user documents for Valuation data | Accepted (scope limited by ADR-013) | Implemented |
| [ADR-005](ADR-005-provider-abstractions.md) | Application-owned market-data and exchange-rate abstractions | Accepted | Implemented |
| [ADR-006](ADR-006-server-owned-business-logic.md) | Server-owned business logic with client-safe shared rules | Accepted | Implemented |
| [ADR-007](ADR-007-equity-only-symbol-admission.md) | Equity-only admission with one canonical symbol grammar | Accepted (supersedes TASK-012 admission) | Implemented |
| [ADR-008](ADR-008-server-side-resource-boundaries.md) | Explicit server-side input and request-body bounds | Accepted | Implemented |
| [ADR-009](ADR-009-anomaly-only-diagnostics.md) | Anomaly-only structured diagnostics in Workers Logs | Accepted | Implemented |
| [ADR-010](ADR-010-per-instance-watchlist-workspace.md) | Per-instance reactive `WatchlistWorkspace` | Accepted | Implemented |
| [ADR-011](ADR-011-test-strategy.md) | Layered test strategy | Accepted | Partly (Research integration layer pending) |
| [ADR-012](ADR-012-research-domain-model.md) | Research domain: identity and fiscal checkpoint scheduling | Accepted | Pure domain implemented, not wired |
| [ADR-013](ADR-013-research-durable-object-storage.md) | Research storage: SQLite-backed Durable Object per user, separate Worker | Accepted | Not implemented |
| [ADR-014](ADR-014-research-eu-jurisdiction.md) | EU jurisdiction for Research Durable Objects | Accepted | Not implemented |
| [ADR-015](ADR-015-research-revision-and-idempotency.md) | Research transactional revision and idempotency control | **Proposed** | Not implemented |
| [ADR-016](ADR-016-research-resource-boundaries.md) | Research capacity, storage budget and request-size boundaries | Accepted | Limits implemented in the pure domain; enforcement pending |

## Research decision register

Decision IDs come from the Stock Research design process (TASK-047, its follow-up, TASK-048,
TASK-048a and TASK-048b). States are taken from explicit Product Owner decisions recorded in the
evidence column. They are not inferred.

| ID | Decision | State | Evidence |
| --- | --- | --- | --- |
| B1–B8 | Product rules: user + canonical symbol identity; no second grammar; one history per user and symbol; retention after removal; Not assessed default; independence from Valuation; no duplicated Valuation data; English labels | **Accepted** (binding) | TASK-047 §1–§6; design record §2.1 |
| O1 | `NOT_ASSESSED` is derived only after a successful authoritative read; only three thesis values are stored | **Accepted** | TASK-047 follow-up; design §R1 |
| O2 | Earnings anchor = highest `(fiscalYear, checkpoint)` among earnings reviews | **Accepted** | TASK-047 follow-up; design §R3 |
| O3–O5 | Override lifecycle, scoped to the *current* review | **Accepted**; refined by TASK-048 resolved frequency | Design §R4, §R16.5 |
| O6 | One SQLite-backed Durable Object per authenticated user | **Approved** 2026-12-11 | TASK-048b report §22, §25 |
| O6b | Projection repair for KV design | **Resolved by removal** (no projection exists in the Durable Object design) | Design §R7.6 |
| O6c | Embedded SQLite allowed for Research; Watchlists and Target Prices stay in KV; no migration | **Approved** 2026-12-11 | TASK-048b report §22 |
| O7 | Append plus edit-current only; immutable history; no deletion; snapshots never rewritten | **Accepted** | Design §R5 |
| O8 | One client-safe pure implementation; domain types separate from storage and transport metadata; summary takes `symbol` | **Accepted**; implemented by TASK-048 | Design §R2, §R16.2 |
| O9 | 200 reviews per symbol, 1,000 symbols per user, page 20 (max 25), enforced atomically | **Accepted** | Design §R9 |
| O9b | Keep the O9 caps | **Kept**, together with the byte budget | TASK-048b report §22 |
| O10 | Date-only `YYYY-MM-DD`, backdating allowed, future dates rejected | **Accepted** except the tolerance (O10b) | Design §R6 |
| **O10b** | Future-date tolerance (`todayUTC + 1 day`) versus an explicit user time zone | **Open**, for TASK-050 | Design §R6.2; TASK-048b §25 |
| O11 | Monitoring Focus 250, Comment 1,000, Source URL 2,048; Research bodies 8 KiB; others 4 KiB | **Accepted, conditional** on rejecting malformed Unicode and control characters (implemented by TASK-048) | Design §R10, §R16.4 |
| O12 | Durable Object jurisdiction | **Approved: EU**, exclusive, no fallback (final) | TASK-048b report §25 |
| **O13** | Byte-safe authenticated user ID validation at the authentication boundary | **Implemented by TASK-054** (technically Done; Product Owner acceptance pending). The policy is derived from the KV key limit (493 UTF-8 bytes, no truncation or normalization) instead of the design's proposed 256 maximum | Design §R10.6; TASK-048a §14; TASK-048b §25; TASK-054 |
| O14 | `@cloudflare/vitest-plugin@1.10.2` for isolated storage integration tests; `vitest-pool-workers` not used | **Approved** 2026-12-11 | TASK-048b report §22 |
| O15 | Second Worker; unified local dev command; fail-fast ordered deployment | **Approved** 2026-12-11 | TASK-048b report §22 |
| O16 | Reject a normalized Source URL containing `\` or `"`; URL length measured after normalization | **Approved** 2026-12-11 | TASK-048b report §22; design §R16.3 |
| O17 | Explicit intent: `null` clears frequency or override; edits must state both fields | **Approved** 2026-12-11 | TASK-048b report §22; design §R16.1 |
| — | 500,000,000-byte storage budget per user object, atomic, no automatic deletion; storage-neutral and reducing corrections must stay possible | **Approved** 2026-12-11 | TASK-048b report §22, §25, §26 |
| — | Maintained counters updated atomically, no independent mutable projection | **Approved** 2026-12-11 | TASK-048b report §22, §25 |
| — | 1 GB per-object planning ceiling (1 GB vs 10 GB discrepancy accepted as unresolved) | **Approved** | TASK-048b report §25 |
| — | TASK-049 release | **Not released**; requires explicit Product Owner authorization | TASK-048b report §28 |

### Proposals awaiting decision (not requirements)

These come from the design and spike records. They are inputs for the named tasks and must not be
treated as approved:

| Proposal | Target task |
| --- | --- |
| Revision model, edit and create preconditions, retry-key format and replay semantics ([ADR-015](ADR-015-research-revision-and-idempotency.md)) | TASK-049 |
| Generation-aware revision identity after point-in-time restore | TASK-049 (identity), TASK-056 (renewal procedure) |
| Keyed-hash Durable Object names as an **alternative** to the baseline `idFromName(userId)` (needs a secret, rotation and identity-migration plan) | TASK-049 (only if pursued) |
| Storage-budget enforcement by an actual post-mutation `databaseSize` check inside `transactionSync` (appends and logically growing edits; sentinel rollback), and a typed `STORAGE_BUDGET_EXCEEDED` result | TASK-049 |
| Keyset cursor format (`v`, last key, revision), `historyChanged` signal | TASK-049 / TASK-050 |
| REST routes, DTOs and Research error codes | TASK-050 |
| `ResearchWorkspace` structure, request generations, drawer and overview design | TASK-051 to TASK-053 |

### Executed operational approvals (historical)

Remote spike deployment (TASK-048b steps 1–4), the point-in-time-recovery experiment and the deletion
of both temporary Workers were each separately approved and executed. See the TASK-048b report
Parts B and C. They do not authorize any production deployment.
