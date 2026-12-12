# ADR-004: Workers KV per-user documents for Valuation data

- **Status:** Accepted. Scope limited to Watchlists and Target Prices by [ADR-013](ADR-013-research-durable-object-storage.md) (O6c).
- **Origin:** initial architecture; TASK-007
- **Implementation:** Implemented
- **Recorded:** retrospectively by TASK-059 from the pre-TASK-059 `ARCHITECTURE.md` §4.2, §10 and `README.md`

## Context

Each user has a few Watchlists and Target Prices: a small amount of data, edited only by its
owner, with no joins, no cross-user transactions and a low write rate. The zero-cost constraint
([ADR-002](ADR-002-cloudflare-workers-runtime.md)) applies.

## Decision

Store each user's data as **two JSON documents in Cloudflare Workers KV**:
`user:<userId>:watchlists` (`activeWatchlistId` plus an ordered list of Watchlists) and
`user:<userId>:target-prices` (symbol → value). Access goes only through repository interfaces.
Target Prices are independent of Watchlist membership.

## Rationale

- Whole-document persistence matches the data shape and keeps infrastructure minimal.
- A per-user key prefix makes ownership structural.
- Keeping Target Prices separate from Watchlists means removing and re-adding a stock restores
  the user's valuation.

## Alternatives considered

The original architecture explicitly excluded a relational database service. No other storage
comparison for Valuation data is recorded.

## Consequences and limitations

- **Eventual consistency and no compare-and-swap.** Mutations are read-modify-write of whole
  documents, so two concurrent writes can lose one update (last writer wins). This is accepted
  for single-user editing and must be revisited before collaborative or strongly consistent
  workflows. It is the reason Research uses transactional storage instead.
- There is no point-in-time recovery or backup for this data.
- Repositories validate the document shape on read and fail with `PERSISTENCE_ERROR` instead of
  repairing silently.
- Unused Target Prices are never cleaned up automatically.

## Related

[ADR-013](ADR-013-research-durable-object-storage.md); `ARCHITECTURE.md` §8;
`docs/tasks/007-cloudflare-kv-persistence.md`.
