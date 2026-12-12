# ADR-016: Research capacity, storage budget and request-size boundaries

- **Status:** Accepted (O9, O9b, O11 accepted in the TASK-047 follow-up; storage budget, maintained counters and the 1 GB planning ceiling approved on 2026-12-11)
- **Origin:** TASK-047 follow-up, TASK-048 (measurements, O16), TASK-048b (budget)
- **Implementation:** Field limits and policy constants implemented in `src/lib/shared/research.ts` and `researchValidation.ts`. Enforcement in storage and the API is not implemented (TASK-049, TASK-050).
- **Recorded:** by TASK-059

## Context

Research stores user-written text. Worst-case serialized sizes were measured: JSON escaping and
UTF-8 expansion, malformed Unicode, and URL normalization all increase size. Free-plan storage is
account-wide, and the per-object limit is documented inconsistently (1 GB or 10 GB).

## Decision

- **Field limits:** Monitoring Focus 250, Comment 1,000 and Source URL 2,048 (measured after
  normalization) UTF-16 code units. Lone surrogates and control characters are rejected (LF is
  allowed in comments only). A normalized URL containing `\` or `"` is rejected (O16).
- **Capacity:** 200 reviews per symbol and 1,000 researched symbols per user, enforced atomically.
  History pages default to 20 and are capped at 25.
- **Storage budget:** 500,000,000 bytes per user object, enforced atomically in the mutation
  transaction, with no automatic deletion, against a conservative 1 GB planning ceiling.
  Storage-neutral and storage-reducing corrections must remain possible.
- **Request size:** Research write bodies are capped at 8 KiB as a raw transport limit. All other
  endpoints stay at 4 KiB.

## Rationale

With the rejection rules in place, the worst legal canonical create body is 6,164 bytes, inside
8 KiB. Without them, valid input could exceed the cap. The business caps alone allow about 1.27 GB
per user in pathological use, so a byte budget is the real ceiling.

## Alternatives considered

For O16: raising the transport cap by a few hundred bytes, or counting the URL limit in canonical
JSON bytes. For capacity: recounting with `COUNT(*)`, which is O(history) rows read, replaced by
maintained counters.

## Consequences and limitations

The enforcement mechanism is a proposal for TASK-049: for appends and logically growing edits,
measure the actual post-mutation `databaseSize` inside `transactionSync` before commit and roll
back via a private sentinel if it exceeds the budget; logically neutral or reducing corrections
are admitted. The typed rejection code is also proposed. Measured row costs from the spikes
describe the spike schemas only; TASK-049 must measure the real repository operations. Billing equivalence of the SQL row counters is unverified.

## Related

[ADR-008](ADR-008-server-side-resource-boundaries.md), [ADR-013](ADR-013-research-durable-object-storage.md);
[target design §5, §8, §9](../architecture/research-target-architecture.md#8-capacity-storage-budget-and-pagination).
