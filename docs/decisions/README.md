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
| [ADR-008](ADR-008-server-side-resource-boundaries.md) | Explicit server-side input and request-body bounds | Accepted | Implemented (per-user Watchlist and Target Price limits added locally by TASK-061) |
| [ADR-009](ADR-009-anomaly-only-diagnostics.md) | Anomaly-only structured diagnostics in Workers Logs | Accepted | Implemented |
| [ADR-010](ADR-010-per-instance-watchlist-workspace.md) | Per-instance reactive `WatchlistWorkspace` | Accepted | Implemented |
| [ADR-011](ADR-011-test-strategy.md) | Layered test strategy | Accepted | Implemented (Research integration layer added by TASK-049) |
| [ADR-012](ADR-012-research-domain-model.md) | Research domain: identity and fiscal checkpoint scheduling | Accepted | Pure domain implemented; used by the storage layer and the Research API; no UI |
| [ADR-013](ADR-013-research-durable-object-storage.md) | Research storage: SQLite-backed Durable Object per user, separate Worker | Accepted | Implemented (TASK-049); reachable through the Research API (TASK-050); in production since release 4.0.0 (TASK-058, 2026-12-24) |
| [ADR-014](ADR-014-research-eu-jurisdiction.md) | EU jurisdiction for Research Durable Objects | Accepted | Factory and configuration implemented (TASK-049); in production with `"eu"` since 4.0.0, Research operations successful (TASK-058); physical placement unverified |
| [ADR-015](ADR-015-research-revision-and-idempotency.md) | Research transactional revision and idempotency control | Accepted (decided in the PO-authored TASK-049 specification) | Implemented in the storage layer (TASK-049) and transported by the REST API (TASK-050); recovery renewal implemented locally by the ADR-017 gate (TASK-073), not demonstrated remotely |
| [ADR-016](ADR-016-research-resource-boundaries.md) | Research capacity, storage budget and request-size boundaries | Accepted | Limits in the pure domain; capacity and budget enforced in the storage layer (TASK-049); 8 KiB request limit implemented (TASK-050) |
| [ADR-017](ADR-017-research-recovery-gate.md) | Research recovery gate: configuration-driven, inside the storage object (refines ADR-015's recovery) | Accepted (TASK-073 D1, D2, D3a, D3b, D5, 2026-12-20) | Implemented locally with a simulated restore (TASK-073 Phase B); demonstrated on the Cloudflare candidate with a small synthetic dataset (TASK-056 B3, 2026-12-23); gate in production since 4.0.0 (epoch and hold provisioned once, no plan; TASK-058); no production recovery run; R1 closed for the demonstrated size; maximum-capacity recovery unverified, deferred after 4.0.0 (TASK-077; temporary risk acceptance, 2026-12-23) |
| [ADR-018](ADR-018-automated-production-delivery.md) | Automated production delivery through GitHub Actions after a merge into `main` (supersedes the TASK-063 Workers Builds planning note) | Accepted (Product Owner, 2026-12-26) | Implemented and enabled (TASK-065; Phase C accepted 2026-12-27); first automated delivery succeeded (4.1.0, accepted 2026-12-28) |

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
| O6 | One SQLite-backed Durable Object per authenticated user | **Approved** 2026-12-11; implemented locally by TASK-049 | TASK-048b report §22, §25 |
| O6b | Projection repair for KV design | **Resolved by removal** (no projection exists in the Durable Object design) | Design §R7.6 |
| O6c | Embedded SQLite allowed for Research; Watchlists and Target Prices stay in KV; no migration | **Approved** 2026-12-11 | TASK-048b report §22 |
| O7 | Append plus edit-current only; immutable history; no deletion; snapshots never rewritten | **Accepted** | Design §R5 |
| O8 | One client-safe pure implementation; domain types separate from storage and transport metadata; summary takes `symbol` | **Accepted**; implemented by TASK-048 | Design §R2, §R16.2 |
| O9 | 200 reviews per symbol, 1,000 symbols per user, page 20 (max 25), enforced atomically | **Accepted** | Design §R9 |
| O9b | Keep the O9 caps | **Kept**, together with the byte budget | TASK-048b report §22 |
| O10 | Date-only `YYYY-MM-DD`, backdating allowed, future dates rejected | **Accepted** except the tolerance (O10b) | Design §R6 |
| **O10b** | Future-date tolerance: a review date may not be later than the current UTC date plus one calendar day, inclusive (no user time-zone setting) | **Accepted and implemented** by TASK-050. The decision was stated in the Product-Owner-authored `Ready` TASK-050 specification (§4), whose delivery accepts it; verified locally with an injected UTC clock (`researchDatePolicy.ts`, `ResearchMutationService`). **TASK-051 policy as implemented in the UI:** the form shows the browser-clock check as an advisory warning only and never blocks a save; the server decision is authoritative and a `DATE_IN_FUTURE` rejection is shown on the date field with the draft kept. The delivery of the `Ready` TASK-051 specification (§1) also records the Product Owner's acceptance of TASK-050. An unusable server clock fails the operation | [TASK-050 §4](../tasks/050-research-application-services-validation-rest-api.md); design §R6.2; TASK-048b §25 |
| O11 | Monitoring Focus 250, Comment 1,000, Source URL 2,048; Research bodies 8 KiB; others 4 KiB | **Accepted, conditional** on rejecting malformed Unicode and control characters (implemented by TASK-048). **Amended by TASK-080:** Source URL retired; event-driven reassessment triggers 1,000 with the comment rules | Design §R10, §R16.4; [ADR-016 amendment](ADR-016-research-resource-boundaries.md#amendment-source-link-retired-reassessment-triggers-added) |
| O12 | Durable Object jurisdiction | **Approved: EU**, exclusive, no fallback (final); factory implemented locally by TASK-049 | TASK-048b report §25 |
| **O13** | Byte-safe authenticated user ID validation at the authentication boundary | **Accepted**: implemented by TASK-054; the Product Owner's acceptance of TASK-054/O13 and its implemented limits (user identity 493 UTF-8 bytes; stock removal 1,024 raw and 256 trimmed UTF-8 bytes) is recorded in the `Ready` TASK-049 specification (§2). The policy is derived from the KV key limit instead of the design's proposed 256 maximum. No production inspection or migration | Design §R10.6; TASK-048a §14; TASK-048b §25; TASK-054; TASK-049 §2 |
| O14 | `@cloudflare/vitest-plugin@1.10.2` for isolated storage integration tests; `vitest-pool-workers` not used | **Approved** 2026-12-11; adopted by TASK-049 (`npm run test:integration`). The exact pin was raised to 1.11.1 by TASK-066 (advisory remediation within the task's scope; accepted by the Product Owner with TASK-066) | TASK-048b report §22; [TASK-066](../tasks/066-dependency-security-remediation.md) |
| O15 | Second Worker; unified local dev command; fail-fast ordered deployment | **Approved** 2026-12-11; implemented by TASK-049 (deployment scripts tested with mocks only, never run remotely) | TASK-048b report §22 |
| O16 | Reject a normalized Source URL containing `\` or `"`; URL length measured after normalization | **Approved** 2026-12-11; **obsolete since TASK-080**, which removed Source link from the domain | TASK-048b report §22; design §R16.3 |
| O17 | Explicit intent: `null` clears frequency or override; edits must state both fields | **Approved** 2026-12-11 | TASK-048b report §22; design §R16.1 |
| — | 500,000,000-byte storage budget per user object, atomic, no automatic deletion; storage-neutral and reducing corrections must stay possible | **Approved** 2026-12-11; enforced in the storage layer by TASK-049 | TASK-048b report §22, §25, §26 |
| — | Maintained counters updated atomically, no independent mutable projection | **Approved** 2026-12-11; implemented by TASK-049 | TASK-048b report §22, §25 |
| — | 1 GB per-object planning ceiling (1 GB vs 10 GB discrepancy accepted as unresolved) | **Approved** | TASK-048b report §25 |
| — | TASK-049 release | **Released for local implementation** by the Product Owner's `Ready` specification (authorizes local implementation and the design decisions stated in it; **not** deployment, remote resources, production data, recovery or the next task) | [TASK-049 §1](../tasks/049-transactional-research-persistence.md); TASK-048b report §28 |
| — | TASK-049 (transactional Research persistence) and TASK-054 (O13) acceptance | **Accepted** by the Product Owner: the delivery of the `Ready` TASK-050 specification constitutes acceptance of TASK-054 and TASK-049 and the API decisions stated in it (TASK-050 §1). The conditional verdict and residual limitations of TASK-048b are preserved | [TASK-050 §1](../tasks/050-research-application-services-validation-rest-api.md) |
| — | TASK-050 release | **Released for local implementation** by the Product Owner's `Ready` specification (authorizes local implementation and the API decisions stated in it; **not** deployment, remote resources, production data, recovery, the Research UI or TASK-051) | [TASK-050](../tasks/050-research-application-services-validation-rest-api.md) |
| — | TASK-050 (Research application services, validation and REST API; O10b) acceptance | **Accepted** by the Product Owner: the delivery of the `Ready` TASK-051 specification constitutes acceptance of TASK-050 (TASK-051 §1). O10b was already accepted and implemented; TASK-051 records its UI policy (advisory browser check only; the server decides) | [TASK-051 §1](../tasks/051-research-workspace-and-detail-drawer.md) |
| — | TASK-051 release | **Released for local implementation** by the Product Owner's `Ready` specification (authorizes local implementation only; **not** production deployment, remote resource access, the Research Overview, history or TASK-052) | [TASK-051](../tasks/051-research-workspace-and-detail-drawer.md) |
| — | TASK-051 (Research workspace and detail drawer) acceptance | **Accepted** by the Product Owner: the `Ready` TASK-051 follow-up specification states the prerequisite TASK-051 as accepted ([follow-up §1, header](../tasks/051-followup-research-usability-and-visual-refinement.md)) | [TASK-051 follow-up](../tasks/051-followup-research-usability-and-visual-refinement.md) |
| — | TASK-051 follow-up release and UX scope | **Released for local implementation** by the Product Owner's `Ready` specification: the UX refinements it specifies are approved (indicator placement, drawer read mode, review form sections, bounded fiscal-year selector, intent-worded schedule choices, *Review outcome preview*, locale date and `FY2027` / `Q3 FY2026` formatting). It authorizes **no** change to domain rules or transport contracts, **no** deployment or remote action and **not** TASK-052; the TASK-052 concept (Valuation/Research switch, status distribution and filters, sorting by last review and next fiscal period) is recorded as approved planning input only | [TASK-051 follow-up](../tasks/051-followup-research-usability-and-visual-refinement.md) |

### Proposals awaiting decision (not requirements)

These come from the design and spike records. They are inputs for the named tasks and must not be
treated as approved. Items decided by TASK-049 moved to the register above and to the ADRs.

| Proposal | Target task |
| --- | --- |
| Keyed-hash Durable Object names as an **alternative** to the baseline `idFromName(userId)` (needs a secret, rotation and identity-migration plan). TASK-049 did not pursue it | Only if a future task pursues it |
| Research **Overview** design and its own measured Table/Card breakpoint; history presentation (implemented by TASK-052 and TASK-053; both accepted by the Product Owner). (`ResearchWorkspace` structure, request generations, generation-aware cache invalidation and the drawer were implemented by TASK-051 following its Product-Owner-authored `Ready` specification; see [ARCHITECTURE.md §10.6](../../ARCHITECTURE.md#106-research-workspace-indicators-and-detail-drawer).) | TASK-052, TASK-053 |
| Monitoring and private-exposure checks, and the remote demonstration of the Research recovery gate (R1 stays open until it succeeds). The recovery mechanism itself was decided: see TASK-073 below | TASK-056 Phase B |

**Decided by TASK-049** (recorded in the ADRs, with the PO-authored `Ready` specification as the
authorization source): the revision model, edit and create preconditions, retry-key format and replay
semantics ([ADR-015](ADR-015-research-revision-and-idempotency.md)); generation-aware revision identity
and the internal renewal primitive (ADR-015; the operational procedure remains TASK-056);
storage-budget enforcement by the actual post-mutation `databaseSize` check with the typed
`STORAGE_BUDGET_EXCEEDED` outcome ([ADR-016](ADR-016-research-resource-boundaries.md)); the keyset
cursor format (generation, symbol, symbol state revision, last ordering key) with the
`HISTORY_CHANGED` outcome. Their HTTP exposure was implemented by TASK-050 ([API contract](../development/research-api.md)).

**Decided for TASK-073** (Product Owner, 2026-12-20, Phase B authorization; [record](../tasks/073-research-recovery-operations.md#14-phase-b-record-2026-12-20)):
D1 adopt the configuration-driven recovery gate; D2 its configuration values, `scheduled` handler,
recovery markers and [ADR-017](ADR-017-research-recovery-gate.md); D3a the recovery epoch as a Worker
Secret; D3b the independent global hold, required for every recovery; D5 local Phase B implementation
and verification only (each remote experiment needs its own approval). **D4** (bookmark logging) was
deferred until time-based bookmarks had been verified remotely. It is **resolved** (Product Owner,
2026-12-23, after TASK-056 B3 demonstrated time-based recovery on Cloudflare): no additional bookmark
logging or persistence; recovery uses the existing time-based PITR.

### Executed operational approvals (historical)

Remote spike deployment (TASK-048b steps 1–4), the point-in-time-recovery experiment and the deletion
of both temporary Workers were each separately approved and executed. See the TASK-048b report
Parts B and C. They do not authorize any production deployment.
