# ADR-015: Research transactional revision and idempotency control

- **Status:** Accepted. The binding no-silent-lost-update requirement and maintained counters were
  approved on 2026-12-11. The mechanism below was decided in the Product-Owner-authored, `Ready`
  specification of TASK-049 ([§6 revision identity](../tasks/049-transactional-research-persistence.md),
  §7 idempotency), whose delivery explicitly authorizes "the design decisions explicitly stated" in it.
  That specification is the recorded authorization source; no other approval is inferred.
- **Refined by:** [ADR-017](ADR-017-research-recovery-gate.md) (how the recovery procedure renews the
  generation; the revision model is unchanged)
- **Origin:** TASK-047 follow-up (Revision 2, §R8), TASK-048a carry-forward, TASK-048b point-in-time
  recovery findings, TASK-049
- **Implementation:** Implemented in the storage layer by TASK-049 (`src/research-store/`) and tested
  against real SQLite. Transported by the Research REST API (TASK-050): every response carries the
  generation and revisions, and the typed outcomes map to stable status and error codes
  ([`docs/development/research-api.md`](../development/research-api.md)). Client handling
  (generation-aware invalidation, request ownership, stable retry identities) is implemented by TASK-051
  in the Research drawer, verified with mocked responses only; the recovery procedure is TASK-056.
- **Recorded:** by TASK-059; finalized by TASK-049

## Context

The binding requirement in [ADR-013](ADR-013-research-durable-object-storage.md) needs conflict
detection and safe retries. The TASK-048b point-in-time-recovery experiment showed that restoring an
object moves its revision counter backwards, lets later writes reuse revision numbers for different
content, and forgets retry keys issued after the bookmark.

## Decision

### Identities

| Identifier | Scope | Rule |
| --- | --- | --- |
| **Storage generation** | One per user object | A randomly generated, **opaque** recovery epoch (16 random bytes, base64url, 22 characters), persisted in the object's metadata. Compared for equality only; never ordered. Changes only through the explicit recovery step below. |
| **Mutation revision** | One per user object | A safe-integer counter that increases **exactly once per accepted content mutation** and never on rejection, read or replay. At `Number.MAX_SAFE_INTEGER` mutations are rejected (`REVISION_EXHAUSTED`); it never wraps. |
| **Review revision** (`lastModifiedRevision`) | Per review | The mutation revision of the review's last change. Informational, not a precondition. |
| **Symbol state revision** | Per symbol | The mutation revision of the last accepted change to that symbol's state (any review change, including a backdated append that moves the anchor or the summary). `0` while the symbol is unassessed. |

Clients see `(generation, revision)` on every versioned read and write. These are distinct from domain
review IDs and timestamps, which are never reused as versions.

### Preconditions

- **Edit** requires the expected **generation** and the expected **symbol state revision**, checked
  atomically with the current-review identity. This deliberately rejects an edit based on stale
  scheduling context (for example after a backdated append moved the earnings anchor) even though the
  edited review's own row did not change. Unrelated symbols never cause an edit conflict. A conflict
  returns the current version, never data of another user.
- **Append** requires the expected **generation** (taken from an authoritative detail or summary read,
  including a confirmed empty state). An expected symbol revision is **optional**: two independent
  appends with distinct retry keys and no symbol precondition both succeed, and a supplied precondition
  is enforced atomically. Domain results are recomputed against the authoritative current history, never
  against a client draft.
- Check order: **generation, recognized retry identity, then** symbol revision, current-review
  identity, capacity (200 reviews per symbol, 1,000 symbols), counter overflow, the pure lifecycle, the
  writes and finally the actual storage-size check.

### Idempotency

- A bounded, validated, **client-generated retry key**: 1–64 ASCII letters, digits, underscore or hyphen.
- **Scope:** the user (the object itself), the generation, the symbol and the operation (create versus
  edit). The same key string may be used for different symbols or for a create and an edit without
  interference. Keys of an earlier generation are inert.
- **Intent hash:** SHA-256 over the canonical, validated, normalized intent, computed **before** the
  transaction. It preserves the difference between omitted, `null` and an explicit value, includes the
  symbol, the operation and every applicable precondition (the optional symbol revision on create; the
  target review ID and the symbol revision on edit), and excludes property order and the
  server-generated review ID and creation instant.
- **Create retry identity** (key and hash) is immutable and kept **separate** from the **latest accepted
  edit retry identity** of the review. A create retry stays recognizable after any number of edits and
  returns the **current authoritative state**, not the obsolete response of the original request.
- The same recognized key with a different intent is a typed conflict (`RETRY_KEY_REUSED`) and writes
  nothing.
- **Edit retries:** only the latest accepted edit key per review is retained. An identical latest retry
  returns the current state without a write, even when the edit's original revision is now stale.
  An older edit whose identity was superseded fails its original stale-revision or current-review
  precondition. **Not promised:** unlimited historical edit replay, or detection of an arbitrary
  forgotten key that is reused for a new intent. Clients must generate a fresh key for every new intent
  and resend the **original preconditions** when retrying.
- **Replays never** increment a revision or counter, consume capacity or write. They are answered even
  when the symbol is at capacity.
- **Accepted no-op edit:** an edit whose resulting content equals the stored content is **accepted as a
  revisioned mutation**: it advances the mutation, symbol and review revisions and replaces the latest
  edit retry identity atomically. Consequently a superseded retry can never mutate later, and clients
  holding earlier contexts must re-read. (Rejecting no-ops was not chosen; it would hide intent.)
- Conflicts are never silently retried with fresh preconditions.

### Recovery

A point-in-time restore rewinds the generation metadata **and** the revisions together, so a stored
generation alone cannot distinguish pre- and post-restore states. The recovery procedure must therefore
**quiesce access, restore, explicitly renew the generation, and only then reopen reads and writes**;
renewal also invalidates every old client expectation, cursor and retry identity. **Nothing renews the
generation automatically.** The renewal primitive (`renewGeneration`) is an internal function over
storage, deliberately not a method of the Durable Object class and therefore not reachable over RPC or
HTTP; no public recovery or administrative operation exists. The operator procedure and the
maintenance gate belong to TASK-056. There is no exactly-once guarantee across an administrative
restore: after renewal a client that reuses an old key makes a new create.

> **Refined by [ADR-017](ADR-017-research-recovery-gate.md)** (2026-12-20): the maintenance gate is a
> configuration-driven recovery gate inside the storage object. It renews the generation when, and
> only when, the operator changes the recovery epoch, atomically and before anything is served; the
> renewal primitive stays unreachable over RPC and HTTP.

History cursors embed the generation, the symbol and the symbol's state revision, so an old-generation
cursor is rejected (`GENERATION_MISMATCH`) and a same-generation change returns `HISTORY_CHANGED`
(see [ARCHITECTURE.md, Research storage](../../ARCHITECTURE.md#83-research-storage-and-api-implemented-not-deployed)).

## Rationale

Revision numbers checked and bumped inside a single transaction close the stale-edit window. A
per-symbol state revision makes the edit precondition precise: it changes whenever anything that can
influence the correction's scheduling context changes, and does not change for unrelated symbols.
Separate create and edit identities keep retries of different intents from interfering. After a
restore a bare revision can denote different content (the TASK-048b experiment produced revision 4
twice, and the TASK-049 recovery simulation reproduces it), so the generation is part of every
expectation. Treating a no-op edit as a revisioned mutation keeps the retry identity coherent without a
special case.

## Alternatives considered

- Revision 1's `{reviewCount, currentReviewId}` revision: it cannot detect an in-place edit.
- A single user-wide revision as the edit precondition: any unrelated change would conflict.
- A review-row revision as the only edit precondition: it misses stale scheduling context.
- Storing the generation outside the object (for example in KV) so a restore cannot rewind it: it adds
  a second store and a second failure mode, and the operator step is needed anyway.
- Unlimited historical edit-key retention: unbounded growth for a guarantee nobody needs.
- Rejecting no-op edits: it would make idempotent client behaviour harder to reason about.

## Consequences and limitations

- Clients need generation-aware cache invalidation and request handling (TASK-051); generations are
  opaque and not numerically ordered.
- Retry safety across an administrative restore is best-effort by design.
- Revision exhaustion is practically unreachable (2^53 − 1 mutations) and is rejected, not wrapped.
- REST representation (TASK-050): `{ generation, revision, symbolRevision }`, with the generation documented as
  opaque and unordered. `GENERATION_MISMATCH` and `REVISION_CONFLICT` are `409 RESEARCH_CONFLICT` (details: the
  current version), `REVIEW_NOT_CURRENT` is `409 RESEARCH_REVIEW_NOT_EDITABLE`, `RETRY_KEY_REUSED` is
  `409 RESEARCH_RETRY_KEY_REUSED`, `HISTORY_CHANGED` is a `200` with `historyChanged: true`, and a revision-counter
  exhaustion is a generic `500 PERSISTENCE_ERROR`. A replay is `200` with `replayed: true` (an append otherwise
  `201`). The API never substitutes a freshly read revision for the client's precondition.

## Related

[ARCHITECTURE.md, Research storage](../../ARCHITECTURE.md#83-research-storage-and-api-implemented-not-deployed);
[Target design §7](../architecture/research-target-architecture.md#7-revisions-retries-and-recovery-accepted--adr-015-implemented-by-task-049);
[ADR-013](ADR-013-research-durable-object-storage.md); [ADR-016](ADR-016-research-resource-boundaries.md);
[TASK-049](../tasks/049-transactional-research-persistence.md); [roadmap](../ROADMAP.md).
