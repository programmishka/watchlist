# ADR-015: Research transactional revision and idempotency control

- **Status:** Proposed. The underlying no-silent-lost-update requirement is binding, and maintained counters were approved on 2026-12-11. The mechanism below has not been explicitly approved.
- **Origin:** TASK-047 follow-up (Revision 2, §R8), TASK-048a carry-forward, TASK-048b PITR findings
- **Implementation:** Not implemented. To be finalized in TASK-049; recovery procedure in TASK-056.
- **Recorded:** by TASK-059

## Context

The binding requirement in [ADR-013](ADR-013-research-durable-object-storage.md) needs conflict
detection and safe retries. The TASK-048b point-in-time-recovery experiment showed that restoring an
object moves its revision counter backwards and forgets retry keys issued after the bookmark.

## Proposed decision

- A monotonic per-user revision, incremented once per accepted mutation, plus per-row revisions,
  exposed on all responses.
- `expectedRevision` is **mandatory on edit** (mismatch → `409` with `currentRevision`) and optional
  on create, so concurrent appends both succeed. "Only the current review is editable" is checked
  inside the transaction.
- Client retry keys, with the **create key and hash kept separate from the last-edit key and hash**.
  The hash is SHA-256 of the canonical validated fields, computed before the transaction. A replay
  returns the current state; reusing a key with different content returns `409`. Edit-retry
  semantics must be defined explicitly. Idempotency is never claimed from the HTTP method.
- All authoritative checks (revision precondition, current-review check, retry-key lookup) run
  inside the mutation's `transactionSync`. Asynchronous RPC requests can interleave at `await`
  points, so whole-request serialization is not relied on.
- **Generation-aware revision identity.** Distinguish the storage generation (changed only by
  recovery), the per-object mutation revision, the per-review revision, cursors and retry
  identities. Clients would see `(generation, revision)`, and cursors would embed the generation,
  so pre-restore revisions, cursors and retry expectations fail as stale instead of matching by
  accident. Renewing the generation must be an **explicit step of the recovery procedure**:
  storing it only in the object's SQLite database is insufficient, because a restore rolls it
  back too. Storage location, renewal procedure, transport representation and client handling of
  forgotten retry keys are **undecided**.

## Rationale

Revision numbers checked and bumped inside a single transaction close the stale-edit window.
Separate create and edit keys keep retries of different intents from interfering. After a restore,
a bare revision number can denote different content (the experiment produced revision 4 twice), so
it is not a sufficient identity.

## Alternatives considered

Revision 1 used `{reviewCount, currentReviewId}` as the revision. It was rejected because it cannot
detect an in-place edit.

## Consequences

Requires explicit Product Owner approval in TASK-049. Until then, these are design inputs, not
requirements.

## Related

[Target design §7](../architecture/research-target-architecture.md#7-revisions-retries-and-recovery-proposed--adr-015);
[ADR-013](ADR-013-research-durable-object-storage.md); [roadmap](../ROADMAP.md).
