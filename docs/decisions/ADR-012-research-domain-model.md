# ADR-012: Research domain — user + canonical symbol identity and fiscal checkpoint scheduling

- **Status:** Accepted
- **Origin:** TASK-047 (binding product decisions), TASK-047 follow-up (O1–O11), TASK-048 (implementation and corrections), O17 (approved 2026-12-11)
- **Implementation:** Pure domain implemented in `src/lib/shared/` (TASK-048); used by the storage layer (TASK-049) and exposed through the Research API (TASK-050) and used by the client for validation and previews (TASK-051)
- **Recorded:** by TASK-059 from `docs/architecture/stock-research-architecture-design.md` and the TASK-048b report

## Context

Investors want to record qualitative fundamental reviews and plan follow-up reviews around company
reporting periods, alongside Valuation and independent of it.

## Decision

- Research identity is **authenticated user + canonical stock symbol**, independent of Watchlists.
  It survives removal and contains no Valuation data.
- Reviews are **appended**, or the **current review is edited**. History is immutable and nothing is
  deleted. `NOT_ASSESSED` is derived from confirmed absence and never stored.
- Scheduling uses **fixed fiscal checkpoints** (Q1 = 1; Q2/H1 = 2; Q3 = 3; Q4/H2/FY = 4), never
  elapsed time. The year-end output is always `FY`. The 21-case matrix is authoritative.
- The **current review** is selected by `(reviewedAt, createdAt, id)` descending. The **earnings
  anchor** is the highest `(fiscalYear, checkpoint)` among earnings reviews (O2).
- **Resolved frequency** is stored on each review. Explicit `null` clears it; omission inherits on
  append. Edits must state frequency and override explicitly (O17).
- Plan snapshots are records, never inputs.
- One pure, client-safe implementation is used by server, browser and the future storage Worker.
  Storage metadata stays out of domain types (O8).

## Rationale

The highest-checkpoint anchor prevents a late-recorded older analysis from regressing the plan.
Resolved frequency removes a contradiction in Revision 2, where a backdated review could flip the
live frequency. A single pure implementation prevents divergence between preview and authority.

## Alternatives considered

Recorded in the historical design: the anchor chosen by review order (Revision 1, rejected by the
PO); a dynamic "latest declared frequency" lookup with `null` meaning absent (Revision 2, superseded
by TASK-048); a persistable `NOT_ASSESSED` status (rejected in favour of derivation).

## Consequences and limitations

- The future-date policy for `reviewedAt` (**O10b**: not later than the UTC date plus one day, inclusive) is implemented by TASK-050 in `researchDatePolicy.ts` and applied by the application service with an injected clock; the pure validators stay clock-free.
- Callers must supply the complete history to derive a summary.

## Related

[Target design §2–§5](../architecture/research-target-architecture.md#2-domain-model-implemented);
[ADR-006](ADR-006-server-owned-business-logic.md), [ADR-013](ADR-013-research-durable-object-storage.md).
