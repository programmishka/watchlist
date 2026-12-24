# ADR-006: Server-owned business logic with client-safe shared rules

- **Status:** Accepted
- **Origin:** initial architecture (thin client); shared-module pattern introduced by TASK-029 and extended by TASK-038 and TASK-048
- **Implementation:** Implemented
- **Recorded:** by TASK-059 from the pre-TASK-059 `ARCHITECTURE.md` §4.3, §7, §12.1, §35 and the task records

## Context

Financial formulas (distance, dividend yield, market-cap conversion, factors, allocation) define
the meaning of the product. Duplicating them in the browser risks divergence. The browser still
benefits from immediate feedback on simple input rules.

## Decision

- Business rules are **server-authoritative**: the server independently validates input and
  computes every authoritative result.
- Each rule has **exactly one implementation**. Rules are never duplicated across environments.
- The existing **investment calculations** (distance, dividend yield, market-cap conversion,
  factors, allocation, invested total) are **server-only**. The client never derives these values;
  for example it never computes `price / targetPrice - 1`. This decision does not permit moving
  them into the browser.
- Small **pure, dependency-free modules in `src/lib/shared/`** hold rules that both sides need:
  the symbol grammar, Watchlist-name length, the numeric bounds, and the Research domain. The
  browser may use them for early validation and **non-authoritative previews**; the server applies
  the same modules independently, and its result always wins.
- `src/lib/shared/` never imports server modules, Svelte or SvelteKit.
- Filtering, sorting and formatting of already-loaded data are client-side presentation concerns.

## Rationale

One source of truth per rule prevents client and server from drifting apart, while keeping the UI
responsive.

## Alternatives considered

Maintaining separate client and server copies of the symbol grammar was explicitly rejected when
the shared module was introduced (TASK-029). No other alternative is recorded.

## Consequences and limitations

- Derived values are always fetched from the server.
- A shared module must stay free of server-only dependencies to remain bundle-safe.

## Related

[ADR-007](ADR-007-equity-only-symbol-admission.md), [ADR-012](ADR-012-research-domain-model.md);
`ARCHITECTURE.md` §5.8.
