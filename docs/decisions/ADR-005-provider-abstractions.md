# ADR-005: Application-owned market-data and exchange-rate abstractions

- **Status:** Accepted
- **Origin:** initial architecture; TASK-002 (Yahoo spike), TASK-004, TASK-005, TASK-030
- **Implementation:** Implemented
- **Recorded:** by TASK-059 from the pre-TASK-059 `ARCHITECTURE.md` §15–§18, §28, §32 and the spike record

## Context

Current quotes come from Yahoo Finance, an **unofficial** API that can change or rate-limit
without notice. Exchange rates come from Frankfurter. Both have provider-specific response models
and quirks (for example Yahoo's `GBp` pence quotes, and `quoteType`).

## Decision

- Domain and application code depend only on application-owned interfaces:
  `MarketDataProvider` (`getQuote`, `getQuotes`, `resolveSymbol`) and `ExchangeRateProvider`
  (`getRatesToUsd`).
- `YahooFinanceAdapter` (using `yahoo-finance2`'s `quote` module) and `FrankfurterAdapter` are the
  only places that know provider field names and behaviour.
- "Unknown symbol" and "missing rate" are normal results. Only a failure of the provider itself
  raises a provider error.

## Rationale

- A provider can be replaced without redesigning business logic.
- Provider quirks stay at the infrastructure boundary.
- Tests use fakes, without network access.
- `yahoo-finance2` handles Yahoo's cookie and crumb flow without user-supplied credentials, and
  its `quote` module was verified with real international symbols and inside `workerd`.

## Alternatives considered

The spike evaluated `yahoo-finance2` v4 (a major rewrite from the API the previous application
assumed) and found that only the `quote` module needed runtime verification. No alternative
market-data or FX provider comparison is recorded.

## Consequences and limitations

- Yahoo remains the highest-risk dependency, and there is no fallback provider.
- Any additional `yahoo-finance2` module must be re-verified under `workerd`.
- There is no caching: every composed load of a non-empty Watchlist calls Yahoo once, plus
  Frankfurter once when non-USD market caps are present.
- Partial data degrades individual values (`—`), an FX outage hides only non-USD market caps, and
  a Yahoo outage makes market-data operations return `503`.

## Related

[ADR-007](ADR-007-equity-only-symbol-admission.md), [ADR-009](ADR-009-anomaly-only-diagnostics.md);
`ARCHITECTURE.md` §9; `docs/spikes/002-yahoo-finance.md`.
