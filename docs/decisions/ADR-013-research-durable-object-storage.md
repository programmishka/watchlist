# ADR-013: Research storage — one SQLite-backed Durable Object per user in a separate Worker

- **Status:** Accepted (O6, O6c, O15 approved by the Product Owner on 2026-12-11)
- **Origin:** TASK-047 follow-up (Revision 2), TASK-048a (local spike), TASK-048b (remote verification)
- **Implementation:** Implemented locally by TASK-049 as infrastructure (storage Worker, schema, repository adapter, supervised local development, ordered deployment scripts); verified on real `workerd` and SQLite. Reachable through the Research REST API since TASK-050 (`createResearchServices`); the Research drawer (TASK-051) uses it, and **nothing is deployed**.
- **Recorded:** by TASK-059 from the design record and the TASK-048a/048b reports

## Context

A binding requirement states that an acknowledged Research review must never be silently lost to a
concurrent write, and that a stale edit must never overwrite a newer correction undetected. Workers
KV has no compare-and-swap, so read-check-write on KV cannot meet this. The SvelteKit Cloudflare
adapter cannot export Durable Object classes.

## Decision

- Store each user's Research in **one SQLite-backed Durable Object**, using `transactionSync` for
  atomic mutations and maintained counters updated in the same transaction.
- Host the Durable Object class in a **separate, hand-written storage Worker** with no public
  surface. The application reaches it through a `script_name` binding using **typed RPC**.
- Expected failures are returned as result objects. Thrown errors map to `PERSISTENCE_ERROR`.
- **Watchlists and Target Prices stay in KV**; there is no migration (O6c).
- Embedded SQLite inside a Durable Object is accepted as compatible with the constraint "no
  relational database service" (O6c).

## Rationale

One object per user gives a single place where that user's data can be read, checked and written
atomically in one `transactionSync`, which allows exact per-user capacity checks. (Asynchronous
requests can interleave; correctness comes from the transaction, not from request serialization.)
Overviews and summaries come from one object request. Point-in-time recovery exists for the object.
The separate Worker is the only shape that both the adapter and `getPlatformProxy` support.

## Alternatives considered

1. **KV history plus projection** (Revision 1). Rejected: it cannot prevent lost updates and needed
   repair machinery.
2. **One Durable Object per symbol.** Rejected: an overview would need up to 1,000 requests, and no
   object could enforce the user-wide cap.
3. **D1.** Technically capable. Not chosen, because it adds a relational database service and schema
   migrations as a deployment artifact.

## Implementation (TASK-049)

- Storage Worker `watchlist-research-store` (`src/research-store/`): `ResearchStore` exposes exactly five
  RPC methods; schema and forward-only migrations, SQL access, transaction orchestration, cursor,
  request hashing and logical size are separate small modules. The application side has the
  `ResearchRepository` contract, a Durable Object adapter and a factory
  (`src/lib/server/research/`). Details: [ARCHITECTURE.md, Research storage](../../ARCHITECTURE.md#83-research-storage-and-api-implemented-not-deployed).
- The Worker is private **by configuration** (`workers_dev` and `preview_urls` off, no routes, default
  `fetch` answers `404`). Tests verify the configuration; deployed exposure is not verified.
- Scheduling is never expressed in SQL: the shared pure lifecycle and summary functions run inside the
  mutation transaction, and summary rows are maintained transactionally.

## Consequences and limitations

- SQL enters the project, along with a second Worker, a two-process local development setup, a
  two-configuration `npm run gen`, ordered deployment, and additive-only schema and RPC evolution.
- Evidence: TASK-048a **PASS (local feasibility)**; TASK-048b **Done, CONDITIONAL**. Residual
  limitations (billing equivalence, dashboard exposure confirmation, PITR details) are listed in the
  [target design §13](../architecture/research-target-architecture.md#13-verified-evidence-and-residual-limitations).

## Related

[ADR-004](ADR-004-kv-per-user-documents.md), [ADR-014](ADR-014-research-eu-jurisdiction.md),
[ADR-015](ADR-015-research-revision-and-idempotency.md), [ADR-016](ADR-016-research-resource-boundaries.md),
[ADR-017](ADR-017-research-recovery-gate.md) (recovery gate; adds no public surface or RPC method),
[ADR-011](ADR-011-test-strategy.md).
