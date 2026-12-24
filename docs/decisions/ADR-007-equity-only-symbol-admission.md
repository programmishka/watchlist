# ADR-007: Equity-only stock admission with one canonical symbol grammar

- **Status:** Accepted. Supersedes TASK-012's existence-only, case-preserving admission.
- **Origin:** TASK-012, TASK-029 (normalization and grammar), TASK-030 (equity resolution), TASK-038 (length bound, Target Price path)
- **Implementation:** Implemented
- **Recorded:** by TASK-059 from the pre-TASK-059 `ARCHITECTURE.md` §12.1 and the task records

## Context

In use, the Product Owner noticed that a lowercase `aapl` was sent to the provider unchanged and
could be stored separately from `AAPL`. Separately, a syntactically valid symbol that merely
*existed* could be an ETF, fund or other instrument outside the product's purpose: valuing
individual companies against a Target Price.

## Decision

A new symbol is **trimmed, uppercased, length-checked (≤ 20) and grammar-checked**
(`^[A-Z0-9]+(?:[.-][A-Z0-9]+)*$`) before any provider call. It is then admitted only if
`MarketDataProvider.resolveSymbol()` confirms **this exact symbol as a supported equity**. The
normalized input, not a provider alias, is stored. The same normalization and grammar apply to
every symbol boundary, including the Target Price path.

## Rationale

- Case variants can no longer create duplicate stocks or separate Target Price identities.
- Invalid input never costs a provider call.
- Product scope (equities) is enforced at admission, through a provider-neutral contract.
  `quoteType` stays inside the Yahoo adapter.

## Alternatives considered

- **Existence-only admission via `getQuote()` (TASK-012).** Superseded, because it accepted
  non-equities.
- **Case-preserving storage (TASK-012).** Superseded by canonical uppercase (TASK-029).
- Distinguishing "unknown" from "not an equity" for the user was deliberately not done; both
  receive the same outcome.

## Consequences and limitations

- Previously stored non-canonical symbols are not migrated.
- Equity status is checked only at admission, never on every load.
- Stock addition reports `INVALID_STOCK_SYMBOL`, while the Target Price path reports
  `INVALID_SYMBOL`, for the same grammar failure.

## Related

[ADR-005](ADR-005-provider-abstractions.md), [ADR-006](ADR-006-server-owned-business-logic.md);
`ARCHITECTURE.md` §5.3; `docs/tasks/029-*`, `030-*`.
