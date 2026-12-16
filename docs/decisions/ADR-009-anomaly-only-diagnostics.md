# ADR-009: Anomaly-only structured diagnostics in Workers Logs

- **Status:** Accepted
- **Origin:** TASK-040
- **Implementation:** Implemented
- **Recorded:** by TASK-059 from the pre-TASK-059 `ARCHITECTURE.md` §33 and the task record

## Context

In production, some stocks showed a missing market cap (`—`) with no way to tell whether the cause
was the market-data provider, FX conversion or an application defect. User-facing behaviour
(fail soft, show `—` for unavailable values) had to stay unchanged.

## Decision

- A small `DiagnosticLogger` interface (`warn` and `error` with structured context) is the only
  path for diagnostics. `ConsoleDiagnosticLogger` writes structured objects to `console.*`, which
  Cloudflare captures in **Workers Logs** (`observability.enabled: true`, full sampling).
- **Only anomalies** are logged: `market_data_incomplete`, `market_cap_conversion_unavailable`,
  `market_data_composition_anomaly`, `market_data_provider_failure`, `fx_provider_failure`.
- Context is bounded and uses an allowlist (symbol, reason, missing fields, currency codes,
  provider, operation, error category and truncated message). It must not contain authentication
  material, user identity, complete Watchlists, Target Prices, savings amounts or raw provider
  responses. Provider errors are
  reduced to a category plus a message of at most 200 characters.

## Rationale

The smallest event set that separates the causes the Product Owner needs to distinguish. Structured
objects keep Workers Logs queryable. Composition events carry no provider identity, so composition
logic stays provider-neutral.

## Alternatives considered

External logging services (for example Datadog or Sentry) were excluded by the task. A
general-purpose logging framework (levels, transports, runtime configuration) was deliberately not
built.

## Consequences and limitations

- Workers Logs retention and daily volume are limited by the plan; this is not long-term archival.
- Successful operations leave no trace by design.
- Logged stock symbols can, in context, indicate a user's investment interests. Platform-level
  request metadata recorded by Cloudflare is outside this allowlist.
- A missing dividend is not diagnosed: it is a normal availability state, shown as `—` (TASK-060; [ARCHITECTURE.md §5.5](../../ARCHITECTURE.md#55-dividend-yield)).
- Research will use an even stricter allowlist with no exception messages
  ([target design §11](../architecture/research-target-architecture.md#11-security-and-diagnostics-target)).

## Related

`ARCHITECTURE.md` §13.2; `docs/operations/diagnostics.md`; `docs/tasks/040-*`.
