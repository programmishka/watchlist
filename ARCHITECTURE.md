# Watchlist — Architecture

This document describes the **currently implemented** architecture of Watchlist: what the
system does, how it is structured, why it is structured that way, and where its limits are.
It is written to be read on its own. Architecture Decision Records under
[`docs/decisions/`](docs/decisions/README.md) give more depth on individual decisions, but
they are not required to follow this text.

Accepted designs that are not yet implemented are kept out of this document. The only
exception is a short, clearly labelled pointer in [§16](#16-stock-research-status) to the
Stock Research target design. Research is implemented and runs in production since release 4.0.0
(2026-12-24): its storage and REST API are described in [§8.3](#83-research-storage-and-api-implemented-not-deployed) and
[§7.5](#75-research-api), and its user interface (status indicators, the detail drawer and the Research
Overview) in [§10.6](#106-research-workspace-indicators-and-detail-drawer).

Contents:

1. [Introduction and goals](#1-introduction-and-goals)
2. [Constraints and quality priorities](#2-constraints-and-quality-priorities)
3. [System context](#3-system-context)
4. [Solution strategy and technology choices](#4-solution-strategy-and-technology-choices)
5. [Domain model and business rules](#5-domain-model-and-business-rules)
6. [Building blocks and dependency direction](#6-building-blocks-and-dependency-direction)
7. [Backend: request processing, authentication and API](#7-backend-request-processing-authentication-and-api)
8. [Persistence and data ownership](#8-persistence-and-data-ownership)
9. [Market data and exchange-rate integration](#9-market-data-and-exchange-rate-integration)
10. [Frontend architecture](#10-frontend-architecture)
11. [Representative runtime flows](#11-representative-runtime-flows)
12. [Security and resource boundaries](#12-security-and-resource-boundaries)
13. [Error handling and observability](#13-error-handling-and-observability)
14. [Runtime and deployment topology](#14-runtime-and-deployment-topology)
15. [Quality attributes, trade-offs and known limitations](#15-quality-attributes-trade-offs-and-known-limitations)
16. [Stock Research status](#16-stock-research-status)
17. [Key decisions](#17-key-decisions)

---

## 1. Introduction and goals

### 1.1 Product context

Watchlist supports an investor who already holds, or closely follows, a portfolio of
individual stocks and invests new money into it regularly. The central question it answers
is: **given my own valuation of each stock, where should the next savings amount go?**

The user records a **Target Price** for each stock: the price against which they judge the
current market price. The application loads current market data, computes each stock's
**Distance to Target** and, when asked, distributes a savings amount across the active
Watchlist so that stocks trading closer to or below their Target Price receive a larger
share. The same view also works as a decision aid for individual investments, without
running an allocation.

The application is advisory. It never places orders, keeps no transaction history and does
not persist allocation results.

### 1.2 Implemented capabilities

- Multiple named Watchlists per user (up to 50), with a persisted active Watchlist.
- Adding stocks by symbol, restricted to equities the market-data provider recognizes;
  removing stocks.
- One Target Price per user and symbol, shared by every Watchlist and kept when a stock is
  removed until the user explicitly clears it (up to 5,000 retained entries per user).
- A composed Watchlist view with company name, price, trading currency, dividend yield,
  market capitalization in billions of USD, Target Price and Distance to Target.
- An on-demand Investment Allocation of a whole-Euro savings amount across the active
  Watchlist.
- Client-side filtering by company name and sorting by the eight market and valuation
  columns (Savings Amount and row actions are not sortable).
- A responsive interface: a comparison table on wide screens and stock cards on narrower
  screens.
- Per-user isolation, using identities verified from Cloudflare Access.

Stock Research (in production since release 4.0.0): a compact Research status per stock in the Valuation
Table and Cards, a detail drawer to read, append and correct documented reviews with fiscal review
scheduling, and a responsive Research Overview of the active Watchlist (a Valuation / Research view switch,
a status dashboard, filtering and sorting) and a read-only, lazily loaded review history in the same drawer
([§10.6](#106-research-workspace-indicators-and-detail-drawer)). Its operational limits are listed in
[§16](#16-stock-research-status).

### 1.3 Architectural goals

| Goal | How it shows up in the architecture |
| --- | --- |
| Correct, explainable financial rules | Formulas live in small pure server-side functions with explicit edge cases ([§5](#5-domain-model-and-business-rules)). |
| Strict per-user isolation | Identity comes only from a verified Access token; every repository call is scoped by it ([§7.2](#72-authentication-and-user-identity)). |
| Resilience to unreliable providers | Partial market data and FX outages degrade single values rather than the whole view ([§9](#9-market-data-and-exchange-rate-integration)). |
| Small, understandable system | One SvelteKit codebase, one Worker, one KV namespace, no separate backend service ([§4](#4-solution-strategy-and-technology-choices)). |
| Zero running cost at expected usage | Only platform services with free tiers ([§2](#2-constraints-and-quality-priorities)). |
| Replaceable external dependencies | Yahoo Finance and Frankfurter sit behind application-owned interfaces ([§9](#9-market-data-and-exchange-rate-integration)). |

### 1.4 Non-goals

Real-time or tick-level data, brokerage integration or order execution, portfolio
accounting, sharing or collaboration between users, automatic recalculation of allocations,
persisted allocation results, persistent market-data caching, application-managed accounts
or passwords, and automated end-to-end testing against production infrastructure.

---

## 2. Constraints and quality priorities

### 2.1 Constraints

| Constraint | Consequence |
| --- | --- |
| **Cost:** 0 EUR per month under normal expected usage (one user initially, a small number later). | Services with free tiers and hard limits are preferred over usage-billed services. |
| **Simplicity:** a personal and learning project maintained by one person. | No separate backend application, no microservices, no relational database service, no application-managed identity store. The one deliberate exception is the Research storage: a second, private Worker hosting embedded SQLite in a Durable Object ([§8.3](#83-research-storage-and-api-implemented-not-deployed), [ADR-013](docs/decisions/ADR-013-research-durable-object-storage.md)). |
| **Server-authoritative business logic.** | The server validates input and computes every authoritative result. Svelte components and client state hold no investment calculations, persistence, authentication or provider integration. Small pure, dependency-free rules (symbol grammar, input bounds, the Research domain) may be shared with the browser for early validation and non-authoritative previews; the server still applies them independently ([ADR-006](docs/decisions/ADR-006-server-owned-business-logic.md)). |
| **Unofficial market-data source.** | Yahoo Finance may change without notice, so it is isolated and its failures are treated as expected. |
| **Secrets never in the repository.** | Access configuration lives only in Cloudflare Worker Secrets. |

### 2.2 Quality priorities

In order of precedence when they conflict:

1. **Correctness of financial results.** A wrong allocation is worse than an unavailable one.
   Missing price, market cap, Target Price, Distance to Target and dividend yield are
   represented as unavailable (`undefined`, shown as `—`) rather than as a number
   ([§5.5](#55-dividend-yield)).
2. **Security and isolation.** No request can read or change another user's data.
3. **Maintainability.** Clear boundaries, small modules, pure functions and extensive tests.
4. **Availability under partial failure.** The Watchlist stays usable when individual quotes
   or exchange rates are missing.
5. **Performance.** Request volume is very low; the design favours simplicity over caching
   or precomputation.

---

## 3. System context

```mermaid
flowchart LR
    user(["Investor (browser)"])
    access["Cloudflare Access<br/>email allowlist + One-Time PIN"]
    subgraph cloudflare["Cloudflare account"]
        worker["Watchlist Worker<br/>SvelteKit UI + JSON API"]
        kv[("Workers KV<br/>WATCHLIST_KV")]
        logs["Workers Logs"]
    end
    yahoo["Yahoo Finance<br/>(unofficial API via yahoo-finance2)"]
    frankfurter["Frankfurter<br/>exchange-rate API"]

    user -->|HTTPS| access
    access -->|"request + Cf-Access-Jwt-Assertion"| worker
    worker -->|"per-user documents"| kv
    worker -->|"quotes, equity resolution"| yahoo
    worker -->|"rates to USD"| frankfurter
    worker -.->|"anomaly diagnostics"| logs
```

| External system | Role | Trust and failure model |
| --- | --- | --- |
| Cloudflare Access | Authenticates users before any request reaches the Worker and attaches a signed JWT. | The JWT is verified again in the Worker; nothing is accepted on trust. |
| Workers KV | Stores each user's Watchlists and Target Prices. | Eventually consistent; failures surface as `PERSISTENCE_ERROR`. |
| Yahoo Finance | Supplies current quotes and identifies whether a symbol is an equity. | Unofficial and unstable; a global failure makes market-data operations unavailable, while a missing symbol degrades one row. |
| Frankfurter | Supplies exchange rates for converting market capitalization to USD. | Optional input; an outage only hides non-USD market caps. |
| Workers Logs | Receives structured anomaly diagnostics. | Operational aid only. Application diagnostics use an allowlist that excludes user identity, Target Prices and savings amounts, but they do contain stock symbols ([§13.2](#132-diagnostics)). |

---

## 4. Solution strategy and technology choices

The system is a **single full-stack SvelteKit application deployed as one Cloudflare
Worker**. The same codebase serves the browser UI and a small JSON API. Business rules are
implemented once as pure functions and are authoritative on the server. Infrastructure and external providers
sit behind narrow interfaces chosen by the application.

| Concern | Choice | Rationale | Trade-off | ADR |
| --- | --- | --- | --- | --- |
| UI and API framework | Svelte 5 (runes), SvelteKit 3, TypeScript | One codebase for UI and API; fine-grained reactivity suits filtering and sorting already-loaded data; no global state library needed. | Coupled to SvelteKit's adapter model, which limits Worker exports (relevant to Research, [§16](#16-stock-research-status)). | [ADR-001](docs/decisions/ADR-001-full-stack-sveltekit.md) |
| Runtime and hosting | Cloudflare Workers via `@sveltejs/adapter-cloudflare` | Request-driven, serverless, no always-on server, free tier fits the usage. | Workers runtime rather than full Node.js; dependencies must be verified under `workerd`. | [ADR-002](docs/decisions/ADR-002-cloudflare-workers-runtime.md) |
| Authentication | Cloudflare Access (email One-Time PIN) plus server-side JWT verification with `jose` | No passwords or account management in the application; identity is cryptographically verified in the Worker. Normal local preview has no Access token and is therefore unauthenticated; an authenticated local run needs temporary synthetic test setup. | [ADR-003](docs/decisions/ADR-003-cloudflare-access-jwt-identity.md) |
| Persistence (Valuation) | Workers KV, two JSON documents per user | Tiny per-user datasets, no joins, no multi-user transactions. | Eventual consistency and no compare-and-swap (last writer wins). | [ADR-004](docs/decisions/ADR-004-kv-per-user-documents.md) |
| Persistence (Research; used by the Research UI through the REST API, in production) | One SQLite-backed Durable Object per user in a separate private Worker, reached by typed RPC | A history that must never silently lose an acknowledged review needs an atomic read-check-write, which KV cannot provide. | A second Worker, a two-process local workflow, ordered deployment, additive-only schema and RPC evolution. | [ADR-013](docs/decisions/ADR-013-research-durable-object-storage.md), [ADR-015](docs/decisions/ADR-015-research-revision-and-idempotency.md) |
| Market data and FX | `MarketDataProvider` (Yahoo via `yahoo-finance2`) and `ExchangeRateProvider` (Frankfurter) | Providers can be replaced; provider quirks stay in adapters. | An extra mapping layer. | [ADR-005](docs/decisions/ADR-005-provider-abstractions.md) |
| Business logic placement | Pure server-side functions; small client-safe shared modules for input grammar and bounds | One implementation of each rule; the browser can pre-validate without duplicating logic. | The browser always waits for the server for derived values. | [ADR-006](docs/decisions/ADR-006-server-owned-business-logic.md) |
| Frontend state | One `WatchlistWorkspace` rune class per page instance | Workflow and reset rules in one unit-testable place; no state leaks between SSR requests. | One more client layer. | [ADR-010](docs/decisions/ADR-010-per-instance-watchlist-workspace.md) |
| Styling | Native CSS (Grid, Flexbox, media queries, custom properties) | No framework is needed at this size. | Visual conventions are maintained by hand in `src/app.css`. | — |
| Testing | Vitest for unit and application tests; Vitest with `@cloudflare/vitest-plugin` on real `workerd` and SQLite for the Research storage; Playwright with intercepted `/api/*` | Fast, deterministic tests with no network or cloud dependency; storage guarantees are platform properties that fakes cannot prove. | Real provider and Cloudflare behaviour is verified manually after deployment. | [ADR-011](docs/decisions/ADR-011-test-strategy.md) |

Runtime production dependencies are deliberately few: `jose` (JWT verification) and
`yahoo-finance2` (Yahoo access, including its cookie and crumb handling).

---

## 5. Domain model and business rules

### 5.1 Concepts

```mermaid
classDiagram
    class User {
      id: verified Access subject
    }
    class Watchlist {
      id: opaque server-generated ID
      name: 1 to 50 characters
      symbols: ordered unique list up to 1000
    }
    class TargetPrice {
      symbol: canonical symbol
      value: positive up to 1000000
    }
    class WatchlistStock {
      <<derived>>
      name
      price
      currency
      dividendYield
      marketCapBillionsUsd
      distanceToTarget
    }
    User "1" --> "0..50" Watchlist : owns
    User "1" --> "0..5000" TargetPrice : owns
    Watchlist ..> WatchlistStock : composed per request
    TargetPrice ..> WatchlistStock : joined by symbol
```

- **User.** Identified by the verified Cloudflare Access subject (`sub`), an opaque string that
  must satisfy the user-identity policy ([§7.2](#72-authentication-and-user-identity)). The
  application has no stored user entity. Email is optional display metadata and is never used as
  a key.
- **Watchlist.** `id` (opaque, server-generated; currently `crypto.randomUUID()`, not a committed format), `name` and an ordered list of `symbols`.
  Names may repeat. A symbol occurs at most once per Watchlist but may appear in several
  Watchlists. The user's most recently active Watchlist is persisted alongside the list.
- **Target Price.** Belongs to **user + symbol**, not to a Watchlist. It is expressed in the
  stock's trading currency, may have any number of decimals and has no history: setting it
  replaces the previous value. **Clearing** removes the stored entry entirely (no zero, null or
  tombstone is stored), for every Watchlist that contains the symbol; afterwards the Target Price
  and its Distance to Target are unavailable (`undefined`, `—`). Clearing an absent entry is an
  idempotent success without a write. Removing a stock or deleting a Watchlist never clears a
  price. A user can retain at most `MAX_TARGET_PRICES_PER_USER = 5,000` entries, counted as stored
  keys: a price shared by several Watchlists counts once, and a price kept for a removed stock
  still counts. At the limit, saving a price for a symbol without a stored entry is rejected
  (`409 TARGET_PRICE_LIMIT_REACHED`) before any write or quote lookup; changing an existing entry
  stays possible, also above the limit. Clearing is never limited and frees one slot; for a legacy
  document above the limit, a new entry is admitted only once the count is below 5,000 again. Only
  canonical symbols can be cleared ([§15.4](#154-known-limitations)).
- **Market data.** External and transient: name, price, currency, trailing annual dividend
  and market capitalization. It is never persisted.
- **Derived Watchlist stock.** Composed per request from membership, Target Price, market
  data and exchange rates.

### 5.2 Watchlist invariants and behaviour

| Rule | Detail |
| --- | --- |
| Creation | The name is trimmed and must be 1–50 UTF-16 code units. The new Watchlist becomes active even when others exist. |
| Active Watchlist | Persisted on every selection; the server is the source of truth for which Watchlist is active. |
| Deletion | Deletes only the Watchlist **named by the request** (`DELETE /api/watchlists/{id}`) and its memberships; the stored active selection never chooses the target, and an unknown or foreign ID deletes nothing. Target Prices are unaffected. Deleting the active Watchlist selects the previous one in order, or the new first one if the first was deleted, and deleting the last Watchlist leaves none active; deleting any other Watchlist keeps the stored active selection. |
| Stock removal | Removes only that membership; other Watchlists and the Target Price are unaffected. |
| Capacity | At most `MAX_STOCKS_PER_WATCHLIST = 1,000` stocks. A full Watchlist rejects additions before any provider call; an over-full legacy Watchlist stays readable and its stocks stay removable. |
| Watchlists per user | At most `MAX_WATCHLISTS_PER_USER = 50`, counting every stored Watchlist. At or above the limit, creation is rejected (`409 WATCHLIST_LIMIT_REACHED`) after name validation and before any write; selection, stock changes and deletion stay possible, and a legacy document above the limit is returned in full. |
| Order | Symbol order is insertion order. Composition preserves it; sorting in the UI is presentation only. |

### 5.3 Equity symbol admission

A symbol entered by the user passes three steps, in this order:

1. **Normalization.** Trim, then uppercase.
2. **Syntax.** At most `MAX_STOCK_SYMBOL_LENGTH = 20` characters, matching
   `^[A-Z0-9]+(?:[.-][A-Z0-9]+)*$`. Dot and hyphen are separators between non-empty
   alphanumeric parts, so `0700.HK`, `BRK-B` and `SAP.DE` are valid; `SAP..DE`, `.SAP` and
   `SAP.` are not.
3. **Equity resolution.** `MarketDataProvider.resolveSymbol()` must confirm that this exact
   symbol is a supported equity. Unknown symbols and recognized non-equities (ETFs, funds,
   options, indices, cryptocurrencies, …) are both rejected with the same outcome.

The **normalized input** is what gets stored, never a provider-returned alias. Syntax failure
never reaches the provider. A provider outage is reported as a distinct failure, not as an
unknown symbol.

The same normalization and grammar apply to **stock addition** and to the **Target Price
path parameter**, so `aapl` and `AAPL` can never become separate stocks or Target Price
identities. The rule lives once in `src/lib/shared/stockSymbol.ts`. The browser uses it only
to give earlier feedback.

**Exception: stock removal.** `DELETE /api/watchlists/{id}/stocks/{symbol}` keeps legacy
semantics: the path symbol is only **trimmed** and then removed by **exact** match against the
stored list, or `404 SYMBOL_NOT_FOUND` is returned. It applies no uppercase normalization, no
canonical grammar, no equity resolution and makes no provider call. As a consequence, symbols
stored before canonicalization (for example lowercase ones) remain removable, and `AAPL` never
removes a stored `aapl`. The only additions are explicit size and well-formedness bounds
(`src/lib/server/watchlist/removalSymbolBoundary.ts`), enforced in the route before services
are built: the decoded parameter must be well-formed Unicode and at most **1,024 UTF-8 bytes**
before trimming (so surrounding whitespace cannot bypass the bound), and the trimmed symbol must
be non-empty and at most **256 UTF-8 bytes**. Violations return `400 INVALID_STOCK_SYMBOL`, the
code removal already used for an empty symbol. Values are never truncated or rewritten.

The limits are conservative guidance, not measurements of production data. Every symbol persisted
through the API passed provider resolution at admission (TASK-012 onward; the canonical grammar
and 20-character bound followed in TASK-029/TASK-038), and real provider symbols are far shorter
than 256 bytes. The documents of the single production user were inspected in aggregate during the 4.0.0
deployment (TASK-058): every stored symbol and Target Price key was canonical. For any other user the
absence of a stored over-limit symbol would remain an inference.

**Why equities only:** the product values companies individually against a Target Price.
Instruments without a comparable per-company valuation are out of scope. Symbols stored
before canonicalization existed may still be non-canonical; they are not migrated. Equity
resolution runs only at admission, not every time a Watchlist loads.
See [ADR-007](docs/decisions/ADR-007-equity-only-symbol-admission.md).

### 5.4 Distance to Target

```text
distanceToTarget = currentPrice / targetPrice − 1
```

| Price | Target | Distance |
| ----: | -----: | -------: |
|    80 |    100 |   −20 % |
|   100 |    100 |     0 % |
|   120 |    100 |   +20 % |

A negative distance means the stock trades below the user's Target Price.

**Availability is explicit.** A distance exists only when price and Target Price are both
present, finite and strictly positive, and the result is finite. Otherwise it is
`undefined`, shown as `—`. The value is never replaced by `0`.

**Zero is a real value.** `distanceToTarget = 0` means the price exactly equals the Target
Price. It is never used as a "missing" marker. Every layer (domain function, composition,
JSON, client model, formatting) keeps `undefined` and `0` distinct.

Implementation: `calculateTargetPriceDistance` in `src/lib/server/domain/investmentAllocation.ts`.

### 5.5 Dividend yield

```text
dividendYield = normalizedAnnualDividend / currentPrice
normalizedAnnualDividend = annualDividend × 100   if currency = "GBp"
                         = annualDividend         otherwise
```

Yahoo quotes London-listed stocks in pence (`GBp`) while the trailing annual dividend is
treated as pounds for this calculation, so the dividend is scaled into pence first. This is
a fixed unit relationship, not an exchange-rate conversion, and it is the **only**
dividend-normalization rule. Symbol-specific and other currency corrections from the
previous application were intentionally not carried over without current evidence.

**Availability is explicit.** A yield exists only when the dividend is present, finite and not
negative, the price is present, finite and strictly positive, and the result is finite and not
negative. Otherwise `calculateDividendYield` returns `undefined`: the API omits the field, the
client model leaves it `undefined`, and the UI shows `—` without a tooltip. Invalid inputs are
rejected, never clamped. The value is never replaced by `0`.

**Zero is a real value.** An explicit zero dividend with a valid price gives a numeric `0`,
which is kept through composition, JSON and the client model, is sorted as a number and is
displayed as `0.00%` (`0,00 %` in de-DE). Unavailable yields sort after available ones in both
directions.

**Provider ambiguity.** Yahoo documents `trailingAnnualDividendRate` only as the "Trailing
12-month annual dividend rate" and does not say whether `0` means "no dividend" or "no data".
The TASK-002 spike observed `0` for `RELIANCE.NS` (together with a missing `marketCap`), which
conflicts with that company's real dividend history ([spike](docs/spikes/002-yahoo-finance.md)).
`YahooFinanceAdapter` therefore reports an explicit `0` as an unavailable dividend
(`annualDividend: undefined`), and only there; no further request, heuristic or fallback
calculation is used. As a consequence a Yahoo-sourced yield is never a confirmed zero today,
and stocks that genuinely pay no dividend also show `—`. The domain, API, sorting and UI still
distinguish a confirmed zero, should a reliable source provide one. A missing dividend is a
normal availability state and is not diagnosed ([ADR-009](docs/decisions/ADR-009-anomaly-only-diagnostics.md)).
No persisted or cached representation contains the dividend yield, so no migration applies.

### 5.6 Market capitalization in billions of USD

```text
marketCapBillionsUsd = marketCap × rateToUsd(fxCurrency(currency)) / 1,000,000,000
fxCurrency("GBp") = "GBP"; fxCurrency(c) = c otherwise
```

Yahoo already reports market capitalization in major currency units, even for `GBp` stocks.
Only the currency **code** is mapped; the value is **not** divided by 100. Keep the two
`GBp` rules apart: dividend yield scales the value, market cap only maps the code.

The result is unavailable (`undefined`) when the market cap or currency is missing, no valid
rate exists, or the arithmetic is non-finite. USD needs no external rate. The original
trading currency and price are always kept for display.

### 5.7 Investment Allocation

Allocation is an explicit, user-triggered use case over **all** stocks of one Watchlist. It
does not depend on the current filter or sort.

```text
factor_i        = 1 / (1 + distanceToTarget_i)       (equivalently targetPrice / price)
                = 0   if distanceToTarget_i is undefined or non-finite
factorSum       = Σ factor_i                          (non-finite or non-positive factors count as 0)
savingsAmount_i = floor(factor_i / factorSum × totalSavings)   (0 if factorSum ≤ 0)
invested        = Σ savingsAmount_i ≤ totalSavings
```

- A stock **exactly at its Target Price** (distance `0`, including `-0`) has factor `1` and
  takes part normally.
- A stock **without a usable distance** has factor `0`, receives nothing and does not block
  the others.
- Amounts are whole Euros and are rounded **down**. The remainder is deliberately left
  unallocated. Each participating stock loses less than 1 € to rounding, so the remainder is
  less than the number of stocks with a positive factor (up to 999 € for a full Watchlist of
  1,000 stocks), apart from floating-point effects. If **no** stock has a usable factor,
  nothing is allocated and the remainder is the whole `totalSavings`.
- `totalSavings` must be a safe integer in `0..10,000,000`. `0` is valid and allocates
  nothing. Invalid input is rejected, never coerced.
- Allocation reuses the `distanceToTarget` computed by Watchlist composition and does not
  recompute it. It depends neither on market cap nor on FX, so an FX outage does not affect
  it. A global market-data failure, or market data that could only partly be retrieved
  ([§9.3](#93-partial-failure-semantics)), makes allocation fail rather than return a partial
  result. A symbol the provider simply does not return gets factor `0`, as before.
- Results (`totalSavings`, per-stock `factor` and `savingsAmount`, `invested`) are never
  persisted and never recalculated automatically. The UI labels `invested` as
  **"Allocated savings"**, because nothing has actually been invested.

Implementation: `src/lib/server/domain/investmentAllocation.ts` (pure formulas) and
`InvestmentAllocationService` (use case).

### 5.8 Where each rule is enforced

| Rule | Authoritative implementation | Client use |
| --- | --- | --- |
| Distance, factor, allocation, invested | `server/domain/investmentAllocation.ts` | Display only |
| Dividend yield | `server/domain/dividendYield.ts` | Display only |
| Market-cap conversion | `server/exchange-rates/marketCapConversion.ts` | Display only |
| Symbol grammar and length | `shared/stockSymbol.ts` | Pre-validation for faster feedback |
| Removal-symbol size bound | `server/watchlist/removalSymbolBoundary.ts` | None (server only) |
| User identity (non-blank, well-formed, ≤ 493 UTF-8 bytes) | `server/persistence/UserId.ts` | None (server only) |
| Watchlist name length | `shared/watchlistName.ts` | Pre-validation and `maxlength` |
| Target Price bound | `shared/targetPrice.ts` (bound); `TargetPriceService` (validation) | Pre-validation and `maxlength` |
| Total Savings bound | `shared/investmentSavings.ts` (bound); `assertValidTotalSavings` | Pre-validation and `maxlength` |

---

## 6. Building blocks and dependency direction

### 6.1 Overview

```mermaid
flowchart TB
    subgraph browser["Browser"]
        page["+page.svelte<br/>composition"]
        components["Presentation components"]
        workspace["WatchlistWorkspace<br/>per page instance"]
        shell["watchlistShell<br/>async orchestration"]
        clientApi["watchlistApi<br/>HTTP client"]
        helpers["Pure client helpers<br/>filter, sort, format, input parsing"]
    end
    shared["src/lib/shared<br/>client-safe pure rules"]
    subgraph worker["Worker (server)"]
        hook["hooks.server.ts<br/>authentication"]
        routes["src/routes/api<br/>+ api handlers"]
        root["createApplicationServices<br/>per-request composition root"]
        services["Application services"]
        domain["Pure domain functions"]
        ports["Repository and provider interfaces"]
        adapters["KV repositories<br/>YahooFinanceAdapter<br/>FrankfurterAdapter"]
    end

    page --> components
    page --> workspace
    workspace --> shell --> clientApi
    workspace --> helpers
    components --> helpers
    helpers --> shared
    clientApi -->|"JSON over HTTPS"| routes
    hook --> routes
    routes --> root --> services
    services --> domain
    services --> ports
    services --> shared
    adapters -.->|implement| ports
    root --> adapters
```

### 6.2 Server modules

```text
src/hooks.server.ts                 authentication (once per request) → event.locals.user;
                                    default-deny for /api; response security headers
src/routes/api/**/+server.ts        HTTP entry points (thin; delegate to handlers)
src/lib/server/api/                 auth guard, bounded JSON body reading, DTO mapping,
                                    error/warning mapping, handlers, response header and
                                    document CSP policy (see §12.3)
src/lib/server/composition/         createApplicationServices (composition root)
src/lib/server/watchlist/           WatchlistService, AddStockToWatchlistService,
                                    WatchlistQueryService, ID boundary
src/lib/server/target-price/        TargetPriceService
src/lib/server/investment-allocation/ InvestmentAllocationService
src/lib/server/domain/              pure financial formulas
src/lib/server/persistence/         repository interfaces, KV implementations, key layout
src/lib/server/research/            Research repository contract, Durable Object adapter,
                                    jurisdiction/identity factory, query and mutation services,
                                    error, outcome and diagnostic helpers (see §7.5, §8.3)
src/research-store/                 the separate storage Worker: Durable Object class, schema,
                                    SQL access, transactions (see §8.3)
src/lib/server/market-data/         MarketDataProvider + YahooFinanceAdapter
src/lib/server/exchange-rates/      ExchangeRateProvider + FrankfurterAdapter, market-cap conversion
src/lib/server/auth/                AuthenticationContext implementations
src/lib/server/diagnostics/         DiagnosticLogger
src/lib/shared/                     client-safe pure modules (symbol grammar, bounds,
                                    Research domain — see §16)
```

### 6.3 Dependency rules

- Routes deal with HTTP only: authentication guard, body and path parsing, mapping results
  and errors to responses. They contain no business rules.
- Services coordinate use cases and depend on **interfaces**
  (`WatchlistRepository`, `TargetPriceRepository`, `MarketDataProvider`,
  `ExchangeRateProvider`, `DiagnosticLogger`), never on KV, Yahoo or Frankfurter types.
- Pure domain functions depend on nothing but their arguments.
- `src/lib/shared/` never imports from `src/lib/server/`, Svelte or SvelteKit, so it is safe
  to bundle for the browser.
- Provider-specific field names (`regularMarketPrice`, `quoteType`, Frankfurter's `base`, …)
  never leave their adapter.
- The storage Worker (`src/research-store/`) depends only on the pure shared Research modules and on
  the application-owned store contract. Only `DurableObjectResearchRepository` knows that a Durable
  Object exists; Cloudflare bindings, RPC and SQL appear nowhere else.
- Interfaces exist where they mark a real boundary (persistence, providers, authentication,
  diagnostics). Layers are not added for the sake of a pattern.

### 6.4 Application services

| Service | Responsibility |
| --- | --- |
| `WatchlistService` | Create, select and delete Watchlists; add and remove symbols in the stored document; enforce name, duplicate and capacity rules. |
| `AddStockToWatchlistService` | Normalize and validate the symbol, check capacity and duplicates, call `resolveSymbol`, then persist through `WatchlistService`, which reads the document again and rechecks before writing ([§8.2](#82-consistency-and-concurrency)). |
| `TargetPriceService` | Validate symbol and value; read-modify-write the user's Target Price document to set or clear one entry; enforce the retained-entry capacity for new entries. |
| `WatchlistQueryService` | Read-only composition of one Watchlist: loads both documents in parallel, batches quotes, batches FX rates for the required currencies only, derives values and emits anomaly diagnostics. |
| `InvestmentAllocationService` | Uses `WatchlistQueryService` and the pure allocation formulas; associates results with symbols. |
| `ResearchQueryService` | Research reads: batch summaries for a stored Watchlist membership, authoritative detail, one history page. Depends on `ResearchRepository` and, for membership lookup only, `WatchlistRepository`. |
| `ResearchMutationService` | Research writes: append and correct the current review. Adds the injected server clock (O10b future-date policy, creation instant) and the server-generated review ID; scheduling, retry and capacity rules stay in the shared lifecycle and the storage transaction. |

### 6.5 Repository and provider contracts

```ts
interface WatchlistRepository {
  get(userId: string): Promise<WatchlistsDocument>;      // { activeWatchlistId?, watchlists[] }
  save(userId: string, document: WatchlistsDocument): Promise<void>;
}
interface TargetPriceRepository {                         // { [symbol]: number }
  get(userId: string): Promise<TargetPrices>;
  save(userId: string, targetPrices: TargetPrices): Promise<void>;
}
interface MarketDataProvider {
  getQuote(symbol: string): Promise<StockMarketData | undefined>;  // undefined = unknown
  // failed ⊆ missing: not retrieved (request failed or out of time), unknown rather than absent
  getQuotes(symbols: string[]): Promise<{ found: StockMarketData[]; missing: string[]; failed?: string[] }>;
  resolveSymbol(symbol: string): Promise<{ symbol: string } | undefined>; // admission only
}
interface ExchangeRateProvider {
  getRatesToUsd(currencies: string[]): Promise<{ ratesToUsd: Record<string, number>; missing: string[] }>;
}
```

The contracts share some conventions:

- Repositories reject any user ID that violates the user-identity policy
  ([§7.2](#72-authentication-and-user-identity)) before touching KV.
- On read, repositories validate the shape of the stored document. A corrupt document raises
  `PersistenceError` rather than being repaired silently.
- Providers return "unknown" or "missing" as normal values and throw a provider-specific
  error (`MarketDataProviderError`, `ExchangeRateProviderError`) only when the provider
  itself fails. A batch provider that retrieved part of its data reports the rest as `failed`
  instead of throwing.

### 6.6 Composition root

`createApplicationServices(env)` builds a fresh object graph for each request from the Worker's
Cloudflare bindings, which routes import as `env` from `cloudflare:workers` (`@sveltejs/adapter-cloudflare` 8
provides no `event.platform`): the KV repositories, both adapters, one `ConsoleDiagnosticLogger`
and all Valuation services. Research has its **own** composition function, `createResearchServices`
(see [§7.5](#75-research-api)): it builds the Research repository (`createResearchRepository`), the query service
and the mutation service, and never a market-data or exchange-rate provider. The two are separate on purpose, so
Valuation routes never need a Research binding and a Research misconfiguration cannot break them. There is no
mutable global service state. If the `WATCHLIST_KV` binding is
missing, construction fails instead of falling back to an in-memory substitute. Routes that
can reject a request early (oversized or malformed body, over-long Watchlist ID, invalid
`totalSavings`, invalid removal symbol) do so before building services. Field validation inside the services (name,
symbol, Target Price) also runs before any repository access. Checks that depend on stored
state (Watchlist existence, duplicates, capacity) necessarily run after reading the user's
document, but before any provider call or write.

---

## 7. Backend: request processing, authentication and API

### 7.1 Request pipeline

```text
HTTPS request (already admitted by Cloudflare Access)
→ SvelteKit: CSRF origin check (403), trailing-slash redirect (308)   (before the hook)
→ hooks.server.ts: verify the Access JWT once, set event.locals.user (or leave it unset)
→ hooks.server.ts, /api only: requireUserId(locals)    → 401 before routing, 404 or 405
→ route: requireUserId(locals) again (defense in depth; reads locals only)
→ route: bounded body read + JSON parse (JSON-body requests only) → 413 / 400
→ route: field and path validation                     → 400
→ createApplicationServices(env)   (env: the Worker's bindings from cloudflare:workers)
→ application service(s) → domain functions, repositories, providers
→ DTO mapping → JSON response
   (any thrown error → mapErrorToResponse → stable { error: { code, message } })
→ hooks.server.ts: security headers on every response; Cache-Control: no-store on /api and HTML documents (§12.3)
```

### 7.2 Authentication and user identity

**Production.** The Worker is deployed with Static Assets. In that topology Cloudflare's asset
router does not forward the native `ctx.access` identity to the application Worker. The
application therefore verifies the `Cf-Access-Jwt-Assertion` header itself
(`CloudflareAccessJwtAuthenticationContext`):

- the signature is checked against the team's JWKS (`<ACCESS_TEAM_DOMAIN>/cdn-cgi/access/certs`,
  loaded with `jose`'s `createRemoteJWKSet` and cached per isolate);
- only **RS256**, the algorithm Cloudflare Access documents for its tokens, is accepted. The
  allowlist is fixed in code (`ACCESS_JWT_ALGORITHMS`) and never derived from the token header;
- the issuer must equal `ACCESS_TEAM_DOMAIN` (a full `https://…` URL) and the audience must
  equal `ACCESS_AUD`;
- an `exp` claim is **required** and must be a finite number in the future; `nbf`, when present,
  must not be in the future. `jose`'s default clock tolerance (none) applies;
- the verified `sub` becomes the user ID, and `email` is optional display metadata.

Every failure (missing or malformed header, bad signature, another algorithm including `none`,
wrong issuer or audience, a missing, non-numeric, non-finite or past expiration, JWKS failure,
missing or unacceptable `sub`) results in **unauthenticated**, without telling the client why. The
token, the subject and claim values are never logged.
Missing or unusable configuration also fails closed and logs a fixed server-side message that does
not contain the configured values. There is no fallback identity. The hook verifies a request at
most once ([§12.3](#123-authentication-boundary-and-http-response-policy)); an unexpected error during
verification is treated as unauthenticated.

**User-identity policy.** The verified `sub` is an opaque identifier, used exactly as issued:
never trimmed, case-folded, Unicode-normalized, truncated, hashed or replaced. It is accepted only
if it is a string that is not empty or whitespace-only, is well-formed Unicode and is at most
**493 UTF-8 bytes**. Lone surrogates are rejected because UTF-8 encoding would replace each with
U+FFFD and so merge distinct identities. No other format is required (for example no UUID shape).

The limit is derived, not chosen: Workers KV keys are limited to 512 bytes
([Cloudflare KV limits](https://developers.cloudflare.com/kv/platform/limits/)), and the longest
user-scoped key layout (`user:<id>:target-prices`) adds 19 fixed bytes, giving 512 − 19 = 493.
`src/lib/server/persistence/kvKeyLayout.ts` holds the layout constants and the derived limit; a
new user-scoped key layout must be added there. The policy itself is implemented once, in
`src/lib/server/persistence/UserId.ts`, and applied at three points:

1. **Authentication.** After the JWT signature, algorithm, issuer, audience and expiry are verified, a
   subject outside the policy yields no identity. The hook then leaves the user unset and the
   protected API answers `401 UNAUTHENTICATED`, indistinguishable from any other authentication
   failure. Nothing reaches services, KV or providers.
2. **Request guard.** `requireUserId` re-checks the identity and treats a violation as
   unauthenticated, so an invalid ID can never be passed to application services.
3. **Key construction and repositories.** `watchlistsKey` and `targetPricesKey` (and therefore both
   KV repositories) throw `InvalidUserIdError` before any KV call. This is an internal invariant
   violation, not an authentication outcome: it maps to `500 INTERNAL_ERROR`, never to a provider
   or persistence error, and its message carries only a bounded reason code
   (`blank`, `malformed-unicode`, `too-long`, `not-a-string`), never the identity.

Accepted identities produce exactly the same key bytes as before; no data was migrated. The Research
object factory applies the same policy before deriving an object identity and then uses the identity
exactly as issued ([§8.3](#83-research-storage-and-api-implemented-not-deployed)); any further
user-scoped storage must do the same.

**Local development.** `npm run dev` authenticates every request as the fixed synthetic user
`local-development-user`. This context is selected only by SvelteKit's build-time `dev`
flag, which no header, cookie or query parameter can influence, and which is never true in
a deployed Worker.

**Local verification of the production path.** The production verifier is unit-tested with
genuinely signed JWTs checked against a locally generated JWKS (valid RS256 tokens, wrong
issuer or audience, expiry, missing and malformed `exp`, other algorithms, bad signature, missing
`sub`, key-resolution failure). Under
`npm run preview`, the built Worker uses the production path; with no Access token, every API
request is unauthenticated (`401`), which verifies the fail-closed behaviour. An authenticated
local `workerd` round trip is possible only with temporary test setup: synthetic signed JWTs
and a temporary JWKS mock that the local configuration points to. Such runs were reported
during earlier work but are not recorded or scripted in the repository. This mechanism is a
test technique only. Production verifies tokens solely against the Cloudflare Access JWKS
named by the configured Secrets, so synthetic tokens cannot authenticate there. Real Access
behaviour (login, allowlist, token issuance) can only be observed after deployment.

**Authorization.** All user-owned data is addressed implicitly through the authenticated
user (`GET /api/watchlists`), never through a client-supplied user ID
(`/api/users/{id}/…` does not exist). Every repository call receives the verified ID.
A Watchlist ID that does not belong to the user returns `404 WATCHLIST_NOT_FOUND`.

See [ADR-003](docs/decisions/ADR-003-cloudflare-access-jwt-identity.md).

### 7.3 REST API

All endpoints require authentication and exchange JSON. Authentication is enforced centrally for
`/api` and every path below it, so an unauthenticated request is answered `401 UNAUTHENTICATED`
before routing, method dispatch or any handler, including for paths and methods that do not exist;
an authenticated request receives the framework's `404` or `405` as before
([§12.3](#123-authentication-boundary-and-http-response-policy)). Every API response the
application produces carries `Cache-Control: no-store`. Numbers are plain JSON numbers; locale formatting happens in the client.

| Method and path | Purpose | Response |
| --- | --- | --- |
| `GET /api/watchlists` | Watchlist metadata | `{ activeWatchlistId?, watchlists: [{ id, name }] }` |
| `POST /api/watchlists` `{ name }` | Create and activate a Watchlist | metadata |
| `PUT /api/watchlists/active` `{ watchlistId }` | Select the active Watchlist | metadata |
| `DELETE /api/watchlists/{id}` | Delete the named Watchlist (never the active one implicitly) | metadata (with the resulting active ID) |
| `GET /api/watchlists/{id}` | Composed Watchlist | `{ id, name, stocks[], warnings[] }` |
| `POST /api/watchlists/{id}/stocks` `{ symbol }` | Add a stock | composed Watchlist |
| `DELETE /api/watchlists/{id}/stocks/{symbol}` | Remove a stock | composed Watchlist |
| `PUT /api/target-prices/{symbol}` `{ targetPrice }` | Set a Target Price | `{ symbol, targetPrice, distanceToTarget?, warnings[] }` |
| `DELETE /api/target-prices/{symbol}` | Clear a Target Price | `{ symbol, warnings: [] }` |
| `POST /api/watchlists/{id}/investment-allocation` `{ totalSavings }` | Calculate an allocation | `{ totalSavings, invested, allocations: [{ symbol, factor, savingsAmount }] }` |

Design choices:

- Mutations return the state the UI needs next (metadata or the composed Watchlist), so no
  follow-up `GET` is required.
- There is no `GET` for Target Prices. They are only ever observed inside a composed Watchlist.
- Watchlist metadata and the composed Watchlist are separate requests, so navigation renders
  without waiting for provider-backed composition.
- `PUT /api/target-prices/{symbol}` saves first and then tries a quote lookup to return a
  fresh distance. If the lookup fails, the save is **not** rolled back: the response carries
  the saved value, omits the distance and includes a `MARKET_DATA_UNAVAILABLE` warning.
- `DELETE /api/watchlists/{id}` makes no provider call. The ID is length-bounded like every Watchlist ID
  (`400 INVALID_REQUEST` above 64 characters, before any persistence access) and resolved only inside the
  authenticated user's document; an unknown or another user's ID is `404 WATCHLIST_NOT_FOUND` without a
  write, and the ID is never replaced by the active selection. The former `DELETE /api/watchlists/active`
  no longer exists: that route answers only `PUT`, so the old request is a `405` when authenticated
  (`401` otherwise) and deletes nothing.
  A failed KV write is `500 PERSISTENCE_ERROR`, never a success. Like every mutation it is a whole-document
  read-modify-write without compare-and-swap ([§8.2](#82-consistency-and-concurrency)): addressing the
  target removes the wrong-target defect, not a concurrent-write loss.
- `DELETE /api/target-prices/{symbol}` has no request body. It applies the same canonical symbol
  rule as `PUT` (`400 INVALID_SYMBOL`), removes the entry and returns the PUT shape with
  `targetPrice` and `distanceToTarget` omitted, both now unavailable; `symbol` is the canonical
  key, which the client uses to update the row. It makes no provider call, so it succeeds while
  quotes are unavailable and for a symbol in no Watchlist. An absent entry gives the same `200`
  without a write. A failed KV write is `500 PERSISTENCE_ERROR`, never a success.

### 7.4 Errors and warnings

Errors use one stable shape that does not depend on internal class names:

```json
{ "error": { "code": "DUPLICATE_SYMBOL", "message": "The symbol already exists in this watchlist." } }
```

| Status | Codes |
| --- | --- |
| 400 | `INVALID_REQUEST`, `INVALID_WATCHLIST_NAME`, `INVALID_STOCK_SYMBOL` (stock addition and removal), `INVALID_SYMBOL` (Target Price and Research path), `INVALID_TARGET_PRICE`, `INVALID_TOTAL_SAVINGS`, `INVALID_RESEARCH_REVIEW` (with field reasons), `INVALID_CURSOR` |
| 401 | `UNAUTHENTICATED` |
| 404 | `WATCHLIST_NOT_FOUND`, `SYMBOL_NOT_FOUND`, `RESEARCH_REVIEW_NOT_FOUND` |
| 409 | `DUPLICATE_SYMBOL`, `WATCHLIST_STOCK_LIMIT_REACHED`, `WATCHLIST_LIMIT_REACHED`, `TARGET_PRICE_LIMIT_REACHED`, `RESEARCH_CONFLICT` (with the current version), `RESEARCH_REVIEW_NOT_EDITABLE`, `RESEARCH_RETRY_KEY_REUSED`, `RESEARCH_HISTORY_LIMIT_REACHED`, `RESEARCH_SYMBOL_LIMIT_REACHED`, `STORAGE_BUDGET_EXCEEDED` |
| 413 | `PAYLOAD_TOO_LARGE` |
| 422 | `UNKNOWN_STOCK_SYMBOL` (unknown or not an equity) |
| 500 | `PERSISTENCE_ERROR`, `INTERNAL_ERROR` |
| 503 | `MARKET_DATA_UNAVAILABLE` |

The capacity codes carry fixed messages that name the limit, which the UI shows unchanged:
`WATCHLIST_LIMIT_REACHED` says that existing Watchlists can still be edited or deleted, and
`TARGET_PRICE_LIMIT_REACHED` says that the count includes stocks removed from Watchlists and that
existing Target Prices can still be changed, or cleared to free up space.

The error body may carry a narrowly typed `details` object, only for Research: field reasons
(`INVALID_RESEARCH_REVIEW`) or the requesting user's current version (conflicts). The Research codes are
specified in [`docs/development/research-api.md`](docs/development/research-api.md).

Domain, provider and persistence errors know nothing about HTTP. One function,
`mapErrorToResponse`, translates them, so raw Yahoo, Frankfurter or Cloudflare error text
never reaches the client.

Non-fatal degradations appear as `warnings` on successful responses:
`FX_PROVIDER_UNAVAILABLE` (composed Watchlist), and `MARKET_DATA_UNAVAILABLE` (Target Price
refresh, and a composed Watchlist whose market data could only partly be retrieved,
[§9.3](#93-partial-failure-semantics)).

### 7.5 Research API

Five authenticated JSON endpoints expose Research. The exact request and response shapes, examples, status
codes, retry and version semantics, absence semantics and preview context are specified in
[`docs/development/research-api.md`](docs/development/research-api.md); this section records the architecture.

| Method and path | Purpose | Success |
| --- | --- | --- |
| `GET /api/watchlists/{watchlistId}/research-summaries` | Summaries for the stored membership of an owned Watchlist | `200` |
| `GET /api/research/{symbol}` | Authoritative detail and preview context; confirmed absence is `200 assessed:false` | `200` |
| `GET /api/research/{symbol}/reviews` | Keyset history page | `200` |
| `POST /api/research/{symbol}/reviews` | Append a review | `201`; `200` on replay |
| `PUT /api/research/{symbol}/reviews/{reviewId}` | Correct the current review | `200`, including replay |

- **Request flow.** Authenticate → canonicalize the path symbol with `parseStockSymbol` → parse path, query and
  body (`researchRequests.ts`, using the shared validators) → build `createResearchServices` → service →
  repository. Everything structural is rejected before a service or storage is touched; capacity, concurrency and
  retry checks remain authoritative inside the storage transaction. Handlers are thin: they map a result to a
  status and a DTO.
- **Composition.** `createResearchServices(env, { developmentBuild })` is separate from
  `createApplicationServices`. Missing binding or wrong jurisdiction fails closed as `500 PERSISTENCE_ERROR`
  before any object is addressed ([ADR-014](docs/decisions/ADR-014-research-eu-jurisdiction.md)). It needs
  `WATCHLIST_KV` only for the summaries membership lookup.
- **Server-owned values.** The review ID (`crypto.randomUUID()`) and the creation instant come from the server;
  the clock is injected and read once per operation. A client cannot set identity, instants, snapshots, counters
  or revisions, and unknown fields are ignored.
- **Future-date policy (O10b).** A review date may not be later than the current UTC date plus one day,
  inclusive (`shared/researchDatePolicy.ts`, applied by `ResearchMutationService` to append and correction after
  the structural validator). An unusable server clock fails the operation instead of skipping the check.
- **Versions.** Responses carry the opaque storage generation, the user-wide revision and the per-symbol
  revision ([ADR-015](docs/decisions/ADR-015-research-revision-and-idempotency.md)). The generation is compared
  for equality only; a changed generation invalidates every cached result, cursor and retry intent. A write
  returns the transaction's own result (no combination of unrelated reads), and a stale precondition is never
  replaced by a freshly read revision.
- **Preview context.** The detail response carries the store's correction context
  (`alternativeCurrent`, `alternativeAnchor`, scheduling fields only). With the current review and the review
  count it is sufficient for an exact, non-authoritative preview, computed by `shared/researchPreview.ts` over the
  real shared lifecycle, without loading history. The repository contract did not change.
- **Request bodies.** Research `POST` and `PUT` are limited to **8,192 bytes** through the same bounded streaming
  reader (explicit limit parameter); all other JSON endpoints keep 4,096 bytes ([§12.2](#122-input-and-resource-boundaries)).
- **Errors.** Typed store outcomes (never thrown errors, never message text) map through `mapErrorToResponse` to
  stable codes ([§7.4](#74-errors-and-warnings)). Thrown storage errors stay a generic `PERSISTENCE_ERROR`.
- **Independence.** Research requests make no market-data or exchange-rate call and never write Valuation data;
  Valuation routes work without any Research binding.

---

## 8. Persistence and data ownership

### 8.1 Model

Each user owns exactly two KV values. Key construction is centralized in
`src/lib/server/persistence/kvKeys.ts`:

```text
user:<userId>:watchlists      { "activeWatchlistId": "…", "watchlists": [ { "id", "name", "symbols": [] } ] }
user:<userId>:target-prices   { "AAPL": 180, "MSFT": 410.5 }
```

- Every key is at most 512 bytes (the Workers KV limit) because the user ID is bounded to 493
  UTF-8 bytes ([§7.2](#72-authentication-and-user-identity)). Key builders reject an identity
  outside that policy.
- A missing value reads as an empty document.
- Target Prices are independent of Watchlist membership. Removing a stock or deleting a
  Watchlist never deletes a Target Price, so re-adding a stock restores the user's earlier
  valuation. Unused Target Prices are never cleaned up automatically, and they count toward the
  retained-entry limit ([§5.1](#51-concepts)). Only an explicit clear removes one: it rewrites the
  same key without that symbol, keeping every other entry; clearing the last entry stores `{}`,
  which reads like a missing value. No key is deleted, and no migration, counter or new key exists.
- Both documents are bounded by count, not by bytes: at most 50 Watchlists (each with at most
  1,000 symbols) and 5,000 Target Price entries per user. The largest documents the current
  admission rules can produce (maximum-length names of six-byte JSON escapes, 20-character
  symbols, Target Prices with the longest 24-character JSON number) serialize to 1,168,475 bytes
  (about 1.11 MiB) and 240,001 bytes (about 0.23 MiB). Both stay far below the 25 MiB Workers KV
  value limit ([Cloudflare KV limits](https://developers.cloudflare.com/kv/platform/limits/));
  `valuationDocumentSize.spec.ts` measures them through the real repositories. Documents written
  before the current field bounds were not inspected and are not covered by these figures. The
  limits need no counter and no extra key.
- Market data, exchange rates and allocation results are never stored.
- Repositories are the only code that knows about KV. Callers never build keys.

### 8.2 Consistency and concurrency

Every mutation is a **read-modify-write of a whole document** with no compare-and-swap.
Workers KV is also eventually consistent across locations. This is accepted because:

- datasets are tiny and owned by a single user;
- concurrent editing by several people is not a use case;
- the UI serializes mutations within a page ([§10.4](#104-workflows-and-state-transitions));
- brief propagation delays are acceptable.

The consequence is that two simultaneous writes to the same document, for example from two
open browser tabs, can lose one of the updates (the last writer wins). For the same reason the
per-user Watchlist and Target Price limits are **best-effort admission checks, not atomic quotas**:
the decision uses whatever snapshot the read returned. A stale read can reject a creation although
a deletion elsewhere already freed room, or admit one whose write then overwrites newer changes,
so that a concurrently admitted Watchlist or Target Price is silently lost. Because every write
stores the snapshot it read plus at most one new entry (a clear stores it minus one), the
application never writes a document above a limit unless that document was already above it
(legacy data). A Target Price save and a clear racing on the same document, for example from two
tabs, can likewise lose one of the changes; a clear is not atomic. Nothing repairs or
truncates such a document.

**Mutation windows.** No Valuation mutation awaits a provider between its read and its write except
stock addition, which must confirm the symbol with `resolveSymbol` first. Its earlier read only
admits the request (no provider call for a missing target, a full Watchlist or a duplicate). After the
provider answers, `WatchlistService.commitAddSymbol` reads the document again, resolves the **same
Watchlist ID** (never the active selection), rechecks existence, capacity and duplicates, and writes
the addition into that newer snapshot with nothing asynchronous in between. A change that this final
read observes is therefore kept: another Watchlist, the active selection, a concurrent stock change in
the same Watchlist or a deletion. A target deleted meanwhile is `404 WATCHLIST_NOT_FOUND`, a symbol
added meanwhile `409 DUPLICATE_SYMBOL` and a Watchlist filled meanwhile
`409 WATCHLIST_STOCK_LIMIT_REACHED`, each without a write. A successful addition costs one extra KV
read (two reads and one write before the composed response); rejections keep their earlier cost.
The Target Price save writes before its quote lookup, and the other mutations make no provider call,
so their window is one KV read-and-write round trip.

This is a **mitigation, not a compare-and-swap**. A write committed between the final read and the
write, or one the read does not yet observe because KV propagates eventually across locations, is
still lost; the same holds for every other mutation. No mutation is atomic and lost updates are not
eliminated. This trade-off must be
revisited before adding collaborative or strongly consistent workflows. It is also the
reason the Research feature uses transactional storage instead
([§8.3](#83-research-storage-and-api-implemented-not-deployed)). See
[ADR-004](docs/decisions/ADR-004-kv-per-user-documents.md).

There is no point-in-time recovery or backup for KV data in this application.

<a id="83-research-storage-and-api-implemented-not-deployed"></a>

### 8.3 Research storage and API

> **Status.** Implemented and verified locally on real `workerd` and SQLite (TASK-049), and reachable through
> the REST API ([§7.5](#75-research-api), TASK-050). The detail drawer and status indicators use it
> ([§10.6](#106-research-workspace-indicators-and-detail-drawer)), as do the Overview and the read-only review
> history. **In production since release 4.0.0** (deployed 2026-12-24 and verified, TASK-058): the private
> storage Worker `watchlist-research-store` and the application `watchlist` with the `"eu"` jurisdiction.
> Watchlists and Target Prices stay in KV and are untouched. This section describes the code; the decisions and their
> rationale are [ADR-013](docs/decisions/ADR-013-research-durable-object-storage.md) to
> [ADR-017](docs/decisions/ADR-017-research-recovery-gate.md).

```mermaid
flowchart LR
    subgraph app["Worker 'watchlist' (SvelteKit)"]
        future["Research services and routes<br/>(§7.5)"]
        repo["ResearchRepository (interface)"]
        adapter["DurableObjectResearchRepository<br/>+ jurisdiction / identity factory"]
        future -.-> repo
        adapter -.->|implements| repo
    end
    subgraph store["Worker 'watchlist-research-store' (private)"]
        dobj["ResearchStore<br/>one SQLite Durable Object per user"]
    end
    shared["src/lib/shared<br/>pure Research lifecycle"]
    adapter -->|"typed RPC, script_name binding,<br/>jurisdiction('eu').idFromName(userId)"| dobj
    dobj --> shared
```

**Storage Worker** (`src/research-store/`). `worker.ts` exports the `ResearchStore` class, a default
`fetch` handler that answers every request with an empty `404`, and a `scheduled` handler used only to
wake a recovery target (below; no schedule is configured, `triggers.crons: []`). Configuration declares
`workers_dev: false`, `preview_urls: false`, no routes and no custom domains; tests verify this
configuration, but whether a *deployed* Worker is actually unreachable is not verified. The class
exposes exactly five RPC methods (`getSummaries`, `getDetail`, `getHistory`, `appendReview`,
`editCurrentReview`); no recovery, repair, export or administrative method exists, because every public
method is reachable by any bound Worker. Modules: `ResearchStore.ts` (RPC methods, generic failure
mapping), `prepare.ts` (strict validation of untrusted input and the intent hash), `mutations.ts` and
`reads.ts` (transactions and consistent reads), `reviewRows.ts` (row mapping and SQL), `schema.ts`
(tables and migrations), `sqlRunner.ts`, `requestHash.ts`, `cursor.ts`, `logicalSize.ts`, `limits.ts`,
`generation.ts` (internal renewal primitive), `integrity.ts` (a consistency checker for tests and the
recovery gate), and `recovery.ts` with `recoveryConfig.ts` (the recovery gate); none of these is an RPC
method.

**Application side** (`src/lib/server/research/`). `researchStoreContract.ts` holds the plain-data
contract: commands, versions, typed outcomes and the five operations. `ResearchRepository` is the
interface callers will depend on; `DurableObjectResearchRepository` implements it;
`createResearchRepository` builds it from the Worker bindings; `createResearchServices` ([§6.6](#66-composition-root)) is
the only caller.

**Identity and jurisdiction** ([ADR-014](docs/decisions/ADR-014-research-eu-jurisdiction.md)). The verified
user ID passes the shared identity policy ([§7.2](#72-authentication-and-user-identity)) and is then
used exactly as issued: `env.RESEARCH_STORE.jurisdiction('eu').idFromName(userId)`. No keyed hash, no
global fallback. The committed variable `RESEARCH_STORE_JURISDICTION` must be exactly `eu`; anything else
(or a missing binding) throws a configuration error before any object is addressed. Local `workerd`
cannot emulate jurisdictions, so local runs use the default namespace through two explicit paths no
request can select: SvelteKit's build-time `dev` flag, and a visibly named value that only the local
`npm run preview` script passes. Committed configuration never contains that value (tested).

**Schema** (`schema.ts`; forward-only, additive migrations in one transaction; a newer schema version is
rejected, never reset; code rollback does not undo a migration):

| Table | Holds |
| --- | --- |
| `meta` | The schema version, the recovery epoch the object last saw, and the recovery markers while a recovery runs. |
| `store_state` | One row: the opaque **generation**, the user-wide **mutation revision** and the maintained **symbol count**. |
| `review` | One row per review, key `(symbol, id)`. Domain fields as columns (original period labels, resolved frequency, plan snapshot, `reassessment_triggers` added by migration 2), `logical_size`, `last_modified_revision`, the immutable **create** retry identity (generation, key, hash) and the latest accepted **edit** retry identity. The retired `source_url` column is kept: legacy values are never read into the domain, never written and never returned, but still count towards the row's logical size, so stored sizes stay equal to their recomputation. |
| `symbol_summary` | One row per researched symbol, **maintained in the mutation transaction** from the shared pure functions and never repaired separately: review counter, symbol state revision, the derived summary and the IDs of the review that would become current and the anchor that would remain if the current review were set aside (the correction context). |

Indexes: `review_history (symbol, reviewed_at DESC, created_at DESC, id DESC)` (the domain order; all
ASCII, so binary collation equals the comparator), unique `review_create_key (create_generation,
symbol, create_key)` and unique partial `review_edit_key (edit_generation, symbol, edit_key) WHERE
edit_key IS NOT NULL`. `CHECK` constraints fix the enumerations, the paired nullable columns and the
single `store_state` row. Scheduling rules are never expressed in SQL.

**Transactions.** Validation and the SHA-256 of the canonical intent happen first. Then each mutation is
**one synchronous `transactionSync`** with no `await`: it reads the authoritative state, checks
preconditions and capacity, calls the shared pure lifecycle over the symbol's complete scheduling
history, writes review, summary, revision, retry identity and counters, and checks the actual database
size. Every failure leaves through a private sentinel thrown inside and caught outside the transaction
(returning a rejection after a write would commit it). Unexpected exceptions roll back and surface as one
generic error; the adapter maps every thrown error to `PersistenceError` (`PERSISTENCE_ERROR`) without a
cause and never classifies errors by text. Asynchronous requests of one user can interleave; correctness
comes from the atomic read-check-write.

**Revisions and retries** ([ADR-015](docs/decisions/ADR-015-research-revision-and-idempotency.md)). Every
read and write carries `(generation, revision)`. An edit needs the expected generation and the
expected symbol state revision (so a stale scheduling context is rejected and unrelated symbols never
conflict); an append needs the generation and may add a symbol revision. Retry keys are bounded, scoped by
generation, symbol and operation, and compared by intent hash; an identical retry returns the current
state without writing. After a restore the generation must be renewed before access reopens; the
recovery gate below does this when the operator changes the recovery epoch, never otherwise.

**Recovery gate** ([ADR-017](docs/decisions/ADR-017-research-recovery-gate.md)). Evaluated in the
constructor after `ensureSchema`, under `blockConcurrencyWhile`, at every object start; while it is closed
every RPC method fails generically before touching storage. It reads three storage-Worker Secrets:
`RESEARCH_STORE_RECOVERY_EPOCH` and `RESEARCH_STORE_HOLD` (required; missing or malformed closes every
object) and, during a recovery only, `RESEARCH_STORE_RECOVERY_PLAN` (one target, one phase). Order: (1)
configuration; (2) epoch: if the stored epoch differs, `renewGeneration` and the new epoch are written in
one transaction (an older configured epoch closes the object instead; a new object only records it); (3)
plan: only the object whose `ctx.id.name` is the plan's target in the `eu` jurisdiction acts on the phase
(`quiesce`, `restore`, `open`, `cancel`) using Cloudflare's in-object point-in-time recovery, and any
other object holding an unfinished recovery marker stays closed; (4) hold: `on` closes every object. A
restored database carries an older epoch, so it renews before serving even if the plan was removed; the
hold keeps it closed until the operator has validated (`open` runs `checkIntegrity`) and released it.
Each epoch change renews every object once, so every Research client reloads once. Outcomes are logged as
`research_store_recovery` ([§13.2](#132-diagnostics)); the procedure is in the
[recovery runbook](docs/operations/recovery.md#research).

**Capacity and budget** ([ADR-016](docs/decisions/ADR-016-research-resource-boundaries.md)). 200 reviews per
symbol and 1,000 symbols per user from maintained counters; 500,000,000 bytes of **actual** database size
checked after the writes of every append and every logically growing edit (rolled back and rejected if
exceeded); neutral and reducing corrections stay possible. These checks are exact at the application
budget but are not a strict physical ceiling for exempt edits.

**Reads and history.** Multi-query reads run in one synchronous `transactionSync` and therefore describe
one state. Summaries cost one primary-key lookup per requested symbol (at most 1,000) and load no
history. Detail reads the summary row, the current review and the two correction-context reviews.
History is keyset-paginated in the domain order, default 20, maximum 25, with a cursor of at most 256
characters bound to generation, symbol and the symbol's state revision; it is strictly validated and only
ever bound as a SQL parameter. Pagination is **not** a snapshot: a request after a change returns
`HISTORY_CHANGED` so the client can reload. A mutation reads the symbol's scheduling fields (at most 200
rows), which the shared lifecycle needs; measured costs are in the TASK-049 task record.

**Local workflow and tests.** `npm run dev` and `npm run preview` supervise the storage Worker and the
app together; `npm run test:integration` runs the real-`workerd` suite; `npm run gen` types the binding
from both Wrangler configurations; `npm run deploy` is an ordered, fail-fast script, tested with mocks
and used for the 4.0.0 production deployment ([development guide](docs/development/development-guide.md),
[deployment](docs/operations/deployment.md)).

---

## 9. Market data and exchange-rate integration

### 9.1 Yahoo Finance adapter

`YahooFinanceAdapter` wraps `yahoo-finance2`'s `quote()` module only. The library handles
Yahoo's cookie and crumb mechanism; no user-supplied Yahoo credentials exist. The
integration was verified with international symbols and inside `workerd` before adoption
([spike record](docs/spikes/002-yahoo-finance.md)).

| Application field | Yahoo field |
| --- | --- |
| `symbol` | `symbol` |
| `name` | `longName` |
| `price` | `regularMarketPrice` |
| `currency` | `currency` (e.g. `GBp` preserved) |
| `annualDividend` | `trailingAnnualDividendRate` |
| `marketCap` | `marketCap` |

- `getQuotes` partitions the Watchlist's symbols into **bounded batch requests** and reports
  requested symbols that are absent from the result as `missing`; those it could not retrieve at
  all are also listed as `failed` (see the bounds below and
  [§9.3](#93-partial-failure-semantics)).
- `resolveSymbol` accepts a quote only if its `symbol` exactly equals the request and its
  `quoteType` is `EQUITY`. Neither `quoteType` nor the exact-match rule leaves the adapter.
- Any exception from the client becomes `MarketDataProviderError`, plus a
  `market_data_provider_failure` diagnostic.
- Adding further `yahoo-finance2` modules requires re-verifying them under `workerd` first.

**Request bounds** (`YAHOO_REQUEST_BOUNDS` in `YahooFinanceAdapter.ts`). Yahoo documents no batch,
URL or rate limit, so the values are conservative assumptions, not provider guarantees:

| Bound | Value | Rationale |
| --- | --- | --- |
| Symbols per request | 200 | A Watchlist of up to 200 stocks keeps the previous single request; 1,000 stocks need 5. |
| Encoded quote URL | ≤ 8,000 bytes, including the fixed part and a 71-byte reserve for `&crumb=` | Below the common 8 KiB request-line default of HTTP servers (an assumption about Yahoo) and half of Cloudflare's documented 16 KB URL size, whose direction (inbound or outbound) is not documented. Measured with the library's own `URLSearchParams` encoding (`,` is `%2C`); at most 4,678 bytes for 200 symbols of the 20-character grammar maximum. |
| Requests in flight | 1 for the first request, then ≤ 2 | Below the Free plan's 6 connections waiting for headers per invocation and the library's own per-instance queue of 4. |
| Requests per `getQuotes` | ≤ 10 (2,000 distinct symbols) | Covers every Watchlist the 1,000-stock limit admits and legacy lists up to 2,000; bounds subrequests. |
| Timeout per client call | 5 s | Covers the quote request and any cookie, crumb or consent request the same call makes. |
| Deadline per `getQuotes` | 10 s | No request starts after it; requests in flight are cancelled. |

- **Partitioning** is deterministic: symbols are deduplicated in first-occurrence order and cut
  by count and by actual encoded size. A symbol that cannot fit even alone (possible only for
  legacy data) is never sent; it is reported as `missing`, not `failed`, with a
  `market_data_request_skipped` diagnostic. Symbols are never dropped silently.
- **The first request runs alone.** If it fails or times out, nothing was retrieved and
  `getQuotes` throws `MarketDataProviderError`, exactly as a failed single batch did before, and no
  further request is made; it also establishes the cookie and crumb once for the remaining
  requests.
- **Cancellation.** The adapter passes an `AbortSignal` per call through `yahoo-finance2`'s
  `fetchOptions`, which the library spreads into every `fetch` it makes, so a timeout cancels the
  transport (verified against the installed 4.0.2 with a fake `fetch`). Independently, the
  adapter stops waiting at the timeout even for library work the signal does not reach: the
  library shares one in-flight crumb request between concurrent calls in an isolate.
- **Identity.** Results are merged by request order and attributed by `symbol` only: a quote is
  kept only if its `symbol` was requested in that same request; unexpected, malformed or
  foreign entries are ignored; a response that is not a list counts as a failed request.
- **No retries.** Neither the adapter nor `yahoo-finance2` retries (verified: one fetch per
  failed request). There is no backoff, circuit breaker or cache.
- **Library behaviour outside the application's control:** the cookie and crumb live in a
  module-level cookie jar per isolate (cold isolate: 2 extra requests, more in an EU consent
  redirect chain, which the library caps at 5 levels); on a non-OK response the library writes
  the full request URL, including symbols and the crumb, with `console.error`, outside the
  diagnostics allowlist ([§13.2](#132-diagnostics)); a quote that fails the library's schema
  validation fails its whole request.

### 9.2 Frankfurter adapter

`FrankfurterAdapter` calls `https://api.frankfurter.dev/v1/latest` once for all non-USD
currencies a Watchlist needs and converts the response into rates *to* USD. `USD` always
resolves to `1` without a request, and an empty or USD-only request makes no call.
Currencies without a rate are reported as `missing`. The request has a 5 s timeout
(`FRANKFURTER_REQUEST_TIMEOUT_MS`) covering headers and body; its `AbortSignal` cancels the `fetch`.
Network errors, timeouts, non-OK statuses and malformed responses become
`ExchangeRateProviderError`, plus an `fx_provider_failure` diagnostic. There is no retry.

### 9.3 Partial-failure semantics

| Situation | Effect |
| --- | --- |
| A symbol has no quote | The row stays, with `—` for name, price, currency, market cap, distance and dividend yield ([§5.5](#55-dividend-yield)); other rows are unaffected. |
| A later Yahoo batch request fails, times out or is not started before the deadline | The successful requests are kept. The affected rows stay, with values as for a symbol without a quote; Target Prices are unchanged. The composed Watchlist carries `MARKET_DATA_UNAVAILABLE`. An allocation is refused with `503 MARKET_DATA_UNAVAILABLE`, because the allocation response has no warning and would otherwise redistribute the savings over the stocks that happened to load. |
| A quote lacks price, currency or market cap | The affected values (and distance or market cap derived from them) are `undefined`; a missing, zero (see [§5.5](#55-dividend-yield)) or invalid dividend, or a missing price, makes the dividend yield `undefined`. |
| FX provider fails globally or times out | The Watchlist still loads; USD market caps are still computed; non-USD market caps become `undefined`; the response carries `FX_PROVIDER_UNAVAILABLE`; price, dividend yield, distance and allocation are unaffected. |
| A single currency has no rate | Only those market caps become `undefined` (no warning). |
| Yahoo fails globally (the first or only batch request fails or times out) | Composition, stock admission and allocation fail with `503 MARKET_DATA_UNAVAILABLE`; a Target Price save still succeeds with a warning. |

There is no caching. Provider calls per composed Watchlist request:

- an **empty** Watchlist makes no provider call;
- otherwise `⌈distinct symbols / 200⌉` Yahoo batch requests (fewer symbols per request only for
  unusually long legacy symbols), at most 10, plus the library's cookie and crumb requests in a
  cold isolate;
- plus one Frankfurter request **only if** at least one *retrieved* quote has a market cap and a
  non-USD currency. USD-only Watchlists, quotes without market cap or currency, and symbols whose
  request failed need no FX call.

Worst case per composition (1,000 stocks): 5 quote requests, 1 FX request, 2 KV reads and 2
cookie/crumb requests in a cold isolate, about 10 subrequests (Free plan: 50 per invocation). A
legacy list of 2,000 or more stocks: 10 quote requests. The library's consent flow could add up to
about 30 requests in the pathological case; this was not observed. Provider waiting time is
bounded by the Yahoo deadline (10 s) plus the FX timeout (5 s); waiting on I/O does not count as
CPU time.

Stock admission makes one `resolveSymbol` call, and a Target Price save makes one `getQuote`
call for its distance refresh.
See [ADR-005](docs/decisions/ADR-005-provider-abstractions.md).

---

## 10. Frontend architecture

### 10.1 Composition

The application is a single SvelteKit page (`src/routes/+page.svelte`). Responsibilities are
layered as follows:

```text
+page.svelte                 composition only: creates the workspace, triggers the initial load,
                             wires components to workspace methods, owns the destructive
                             confirmations (ConfirmDialog) for Watchlist deletion and draft discard
WatchlistWorkspace           reactive page state, derived values and workflow lifecycle
  (.svelte.ts)               (one instance per page instance)
watchlistShell.ts            stateless async orchestration of API sequences
watchlistApi.ts              HTTP transport: URLs, methods, JSON, mapping to WatchlistApiError
pure client helpers          filtering, sorting, formatting, locale input parsing, navigation
                             partitioning, presentation-mode selection, allocation lookup,
                             deferred confirmation of synchronous questions
presentation components      WatchlistTabs, StockAddForm, InvestmentAllocationControls,
                             StockPresentation → WatchlistTable | WatchlistCards, TargetPriceCell,
                             ConfirmDialog
ResearchWorkspace            independent Research state and request lifecycles (§10.6);
  (.svelte.ts)               a second per-page-instance class that knows nothing of Valuation
researchApi.ts               Research HTTP transport (typed errors, response-shape guards)
researchState / Draft /      pure Research helpers: confirmed-state merges, form model and validation
  PlanPreview / Presentation  through the shared validators, preview adapter, labels and wording
Research components          ResearchStatusIndicator, ResearchDetailDrawer, ResearchReviewDetails,
                             ResearchReviewForm, ResearchPlanPreview
Research Overview            WorkspaceViewSwitch, ResearchDashboard, ResearchOverviewControls,
                             ResearchOverviewPresentation → ResearchOverviewTable | ResearchOverviewCards;
                             pure model in researchOverview.ts
```

Presentation components receive props and emit intent callbacks. None of them imports the
workspace, the shell or the API module, which keeps `+page.svelte` the only composition point.

### 10.2 WatchlistWorkspace

`WatchlistWorkspace` (`src/lib/client/watchlistWorkspace.svelte.ts`) is a Svelte 5 class using
`$state` and `$derived` fields. It owns:

- **server-derived state:** Watchlist metadata, the active ID and the composed active view,
  each with load status and error;
- **workspace UI state:** the company-name filter and the sort;
- **the transient allocation result;**
- **form drafts** whose lifecycle depends on workflow outcome: new Watchlist name, new symbol,
  Total Savings input;
- **one status/error pair per workflow** (create, delete, stock mutation, Target Price save,
  allocation), plus local validation messages;
- **derived values:** `managementBusy`, `filteredStocks`, `visibleStocks`, counts and
  `allocationBySymbol`.

Workflow methods (`load`, `selectWatchlist`, `createWatchlist`, `deleteWatchlist`, `addStock`,
`removeStock`, `saveTargetPrice`, `calculateAllocation`, `changeSort`) call the shell and apply
its result. They never call `fetch` directly.

**Per-instance invariant.** The workspace is constructed inside the component
(`new WatchlistWorkspace()`) and must never be exported as a module-level singleton. Every SSR
request and every client page instance owns separate reactive state.

The API dependency is injected through the constructor, so all reset and invalidation rules
are unit-tested against a fake API without a DOM. See
[ADR-010](docs/decisions/ADR-010-per-instance-watchlist-workspace.md).

State that is deliberately **not** in the workspace: per-row Target Price draft, save and
warning state (`TargetPriceCell`); navigation capacity and overflow-menu state
(`WatchlistTabs`); Table/Card mode (`StockPresentation`).

### 10.3 Data pipeline and presentation

```text
activeView.stocks → filterStocksByCompanyName → sortWatchlistStocks → visibleStocks → Table | Cards
```

- **Filtering** is a case-insensitive substring match on the company name. It applies on
  every keystroke without server requests and is limited to 100 characters (a UX limit, not
  a security control). It never affects allocation.
- **Sorting** works on eight columns: symbol, name, market cap, price, currency, dividend
  yield, Target Price and distance (`SORTABLE_STOCK_COLUMNS`). Savings Amount and row actions
  are not sortable. Strings compare locale-aware and
  case-insensitively. Numbers compare raw values, never formatted strings. Missing values
  sort last in both directions; `0` counts as a value. Sorting is stable. The default is
  **Name ascending**, a real active sort state: clicking Name toggles it to descending.
  Clicking a different column starts ascending.
- **Counts** read `Total: N stock(s)`, followed by `· Filtered: M stock(s)` while a filter is
  active.

**Formatting** (`src/lib/client/format.ts`) uses `Intl.NumberFormat`:

| Value | Presentation |
| --- | --- |
| Market cap, price, dividend yield | exactly two decimals; dividend yield as a percentage |
| Distance to Target | signed percentage (`+12.30%`, `−4.10%`, zero as `0.00%`) |
| Savings amount, allocated savings | whole Euro |
| Missing or non-finite value | `—` (never `0`) |
| Editable Target Price | locale decimal separator, **at least** two decimals, full stored precision, no grouping separators, empty when unset |

Distance cells are classed **favorable** (below target), **unfavorable** (above target) or
neutral (zero or unavailable). Only that cell is coloured, and the explicit sign carries the
same information for users who cannot rely on colour. Labels never say "buy", "sell", "good"
or "bad". Numeric table cells carry a native `title` with the identical formatted string,
present only for displayable values, so CSS truncation never hides digits.

### 10.4 Workflows and state transitions

- **Server-authoritative selection.** Switching Watchlists first persists the selection
  (`PUT /api/watchlists/active`) and loads the composed view only after that succeeds. After
  a create or delete, the client follows the `activeWatchlistId` returned by the server; it
  never chooses a replacement itself. Deletion names the Watchlist the user confirmed: its ID is
  captured when the confirmation opens and sent unchanged, not re-read from the mutable active
  selection.
- **Active-Watchlist transition reset.** A *successful* switch, create or delete that changes the
  active Watchlist resets the filter, resets the sort to Name ascending and discards any allocation
  result; a deletion whose response leaves the active Watchlist unchanged keeps the loaded view and
  these states. This is
  implemented once, in `applyActiveWatchlistTransitionReset()`.
- **Allocation invalidation.** A successful stock addition, stock removal, Target Price save
  (including a save that comes back with a market-data warning) or Target Price clear discards the
  displayed allocation, because its inputs have changed. Failed mutations, filtering and sorting do not.
  Nothing is recalculated automatically; the user presses **Calculate** again.
- **Serialization.** While any load or mutation is in flight, a single derived
  `managementBusy` flag disables conflicting controls. This avoids out-of-order responses
  without a request queue.
- **Target Price editing.** Inline `<input type="text" inputmode="decimal">`. It commits on
  blur, and Enter triggers blur; Escape restores the committed value without a request. `.` or
  `,` is accepted as the decimal separator, but not both. An unchanged or still-empty input sends
  nothing. Emptying a committed value (whitespace-only counts as empty, as in input parsing) and
  committing it sends `DELETE /api/target-prices/{symbol}`; an empty draft deletes nothing before
  the commit, and invalid non-empty text, including `0`, stays a validation error. While a value
  is committed, a visually hidden description tells assistive technology how to clear it. Save and
  clear share one lifecycle: the cell sends one mutation at a time (Enter followed by blur sends
  once), and the workspace's busy flag disables every other control until it settles. On success
  the row's Target Price and distance become unavailable; on failure the committed value, the
  distance and the allocation stay, the empty draft and the server message remain, and leaving the
  field again retries.
- **Total Savings.** Accepts only a non-negative whole-number string. Form submission
  (button or Enter) follows one code path, so one action can never send two requests.
- **Watchlist deletion** asks for confirmation in the application's `ConfirmDialog` (below), naming
  the Watchlist. The ID and name are captured when the dialog opens, and only that ID is deleted, and
  only after the explicit *Delete watchlist* button. Afterwards focus moves to the now active tab (or
  the Watchlist name input when none remains); after a failure it returns to the delete control.
  **Stock removal** asks for no confirmation, because it is easily reversible and never touches
  Target Prices.
- **Destructive confirmations (`ConfirmDialog`).** Watchlist deletion and discarding an unsaved
  Research review are confirmed in one application-owned modal `<dialog role="alertdialog">`, named by
  its title and described by its text. It is mounted only while a confirmation is pending; the page
  never uses `window.confirm` (whose keys follow the platform: on macOS, Return activates the default
  *OK* even while *Cancel* is focused). The safe button has the initial focus; Enter and Space
  activate the focused button; auto-repeated Enter or Space never activates a button, so a held key
  that opened the dialog cannot confirm it; the dialog handles every Tab and Shift+Tab itself and
  alternates between its two buttons, so focus stays inside even where the platform does not tab to
  buttons (macOS without full keyboard access). Escape,
  the backdrop, the safe button and any other close cancel; only the destructive button confirms, and
  a confirmation settles once. Focus returns to the control that asked. The Research workspace asks
  synchronously (`confirmDiscard`): `deferredConfirmation` declines, opens the dialog, and on explicit
  confirmation re-runs the same user action once with approval, so the action re-checks its own
  guards.
- The stock-symbol input uppercases as the user types. Trimming and full validation happen on
  submit with the shared grammar.

### 10.5 Responsive presentation

The stock table is the main working surface; controls stay compact so the table gets the
layout space.

| Viewport width | Stock presentation | Direct Watchlist tabs |
| --- | --- | --- |
| < 768 px | Cards | 1 (active only; others under "Watchlists") |
| 768–1119 px | Cards | 5 (others under "More") |
| 1120–1279 px | Table | 5 |
| ≥ 1280 px | Table | 8 |

- **Table/Card breakpoint, 1120 px.** The table uses `table-layout: fixed` with a minimum width
  of `68rem`, and the page reserves `2rem` of inset, so below `70rem` (1120 px) the table would
  need horizontal scrolling. This value was measured, not borrowed from a framework. Cards
  avoid horizontal data scrolling on narrower screens. They flow in one column, or two
  columns from `56rem`, and offer an explicit sort control (column select plus direction
  toggle) that drives the same sort state as the table headers. The table keeps an internal
  horizontal-scroll container only as a fallback for unusually long content.
- **Exactly one presentation is mounted.** `StockPresentation` renders Table or Cards in a
  mutually exclusive `{#if}`, so per-stock controls (Target Price inputs, remove buttons) are
  never duplicated in the accessibility tree. Mode and navigation capacity are computed
  behind the `browser` flag (the table is the SSR default) and recomputed only on
  `matchMedia` changes at the breakpoints. Crossing a breakpoint makes no request and keeps
  everything owned by `WatchlistWorkspace`: the active Watchlist and its data, persisted
  Target Prices, filter, sort, the allocation result and the form drafts for Watchlist name,
  symbol and Total Savings (filter, sort, allocation and no-request behaviour are covered by
  E2E tests). State local to the unmounted presentation is **not** kept: because Table and
  Cards each mount their own `TargetPriceCell`s, an uncommitted Target Price edit and any
  per-row validation error or save warning are discarded on remount, and the new cell starts
  from the persisted value. This follows from the component code and is not covered by a
  test; it is recorded as a limitation ([§15.4](#154-known-limitations)).
- **Research marker.** The status marker follows the company name directly (Table: inside the Name cell,
  immediately after the name; Cards: at the end of the card header, with the status written out and wrapping
  when the header is narrow), so it adds no column and the Valuation columns keep their measured widths: at
  1120, 1280 and 1600 px the Name cell stays 168, 328 and 648 px, the Target Price input 96 px, and neither the
  table container nor the page overflows. A long name truncates with an ellipsis and keeps its full text as a
  tooltip; the 32 px marker never shrinks and cannot overlap the next cell. The marker's native tooltip states
  the complete status (thesis, last review, next review period and its schedule), its accessible name contains
  the symbol and the status, and keyboard focus draws an outline. The Research drawer is owned by the page,
  not by Table or Cards, so it survives a breakpoint change ([§10.6](#106-research-workspace-indicators-and-detail-drawer)).
- **Navigation.** `partitionWatchlistsForNavigation` (pure) always shows the active Watchlist
  directly. It fills the remaining slots with the earliest inactive Watchlists and moves the
  rest into a native `<details>` disclosure. Server order is preserved and identity is by
  `id`, because names may repeat. The active tab has a compact remove control
  (`Remove watchlist "<name>"`). It is neither nested inside the tab button nor a descendant of the
  tablist, which owns only `role="tab"` elements: it follows the tablist in the DOM, the tablist
  generates no box (`display: contents`), and CSS `order` renders the control directly after the
  active tab. Its place in the Tab sequence is therefore after the last directly visible tab.
- **Accessibility.** Native elements are used wherever possible: `<details>`,
  `<dialog>`, `role="tablist"`, `aria-sort` on sortable headers, and visually hidden
  but present labels. Errors use `role="alert"`; non-fatal warnings use `role="status"`. The
  document has one stable title, `Watchlist`, set in the root layout (server-rendered, never user
  data). The page header is the banner; everything below it, in every loading, empty, populated and
  error state, is inside the single native `<main>` landmark (the modal Research dialog stays outside).
  The application version is a plain-text `<footer>` (the contentinfo landmark) after `<main>`: always
  rendered with the page shell, an ordinary in-flow block with no fixed or sticky region, no tab stop and
  a visually hidden *Application version* label ([§14](#14-runtime-and-deployment-topology)).

### 10.6 Research workspace, indicators and detail drawer

`ResearchWorkspace` (`src/lib/client/researchWorkspace.svelte.ts`) is the Research counterpart of
`WatchlistWorkspace`: one instance per page instance, API injected for tests, never a module singleton. The
two workspaces do not know each other. The page only passes the active Watchlist's **authoritative
membership** (its identity and stock list, not the filtered or sorted rows) and wires components to
workspace methods. Research state never enters Valuation's `managementBusy` and never touches the
allocation.

**What it owns.** Summary state for the shown Watchlist (status, coverage, truncation); the confirmed
Research state per canonical symbol; the single detail drawer; one draft per symbol with its save
operation; and transient notices. Pure, immutable merge rules live in `researchState.ts`, the form model and
its translation to the shared draft types in `researchDraft.ts` (validation is the shared validators, nothing
is duplicated), the preview adapter in `researchPlanPreview.ts` and labels in `researchPresentation.ts`.

**Indicator states.** *Loading*, *Research unavailable* (a failed request or an `UNAVAILABLE` entry, with a
Retry), *Research not loaded* (a symbol the authoritative response does not cover, such as beyond a
truncated membership), *Not assessed* (confirmed absence only) and the three thesis statuses *Intact*,
*Under observation* and *At risk*. Each has its own glyph and an accessible name such as `Research for AAPL:
Intact. Open details`, so colour is never the only cue, and the thesis colours belong to a different hue
family than the Distance to Target colours. Statuses are looked up for the Watchlist the summaries were
loaded for; another Watchlist is *Loading*, never the previous one's status.

**Loading policy.** Summaries use the one batch endpoint and load when the active Watchlist's rows become
available. A request is made only when the Watchlist changes or a stock is not yet covered (a removal needs
none); filtering, sorting, allocation and Target Price saves cause no request. A failed membership is retried
only by the user. Research failure never blocks Valuation.

**Requests, versions and retries** ([ADR-015](docs/decisions/ADR-015-research-revision-and-idempotency.md)).
Summary and detail reads have independent sequence numbers (only the latest applies) and each request
captures an *epoch*. The storage generation is compared for equality only: a response of another generation
is discarded, every cached summary, detail and in-flight read is invalidated and everything is reloaded
(bounded to three automatic reloads); a delayed pre-recovery response belongs to an older epoch and cannot
switch the generation back. Within one generation a response replaces a symbol's confirmed state only if its
symbol revision is not older, so a stale read cannot overwrite a newer confirmed save. A save is a server
mutation and is never cancelled by closing the drawer, switching symbol or Watchlist: its result is merged
into the originating symbol and draft, and a notice reports it when the drawer is gone. Each logical
mutation has one frozen payload with its retry key and preconditions (`expectedGeneration`,
`expectedSymbolRevision`, sent on every append and correction). An unknown outcome is retried with exactly
that payload, or abandoned explicitly (the draft is read-only until then, with a warning that the attempt may
have succeeded); a definitive rejection keeps the draft and the next attempt uses a new key; a conflict
blocks saving until the user reloads and explicitly continues from the current data (no auto-rebase, no
force-save). A correction whose target is no longer current becomes a visibly labelled new review on
continuing. Only one save per symbol can be unresolved; saves for different symbols are not serialized.

**Drawer.** One native modal `<dialog>` owned by the page: a right-hand panel from 768 px, full width
below. Escape, backdrop and Cancel share one close policy (a dirty draft needs the discard confirmation; a
draft with an unresolved save is kept for its symbol). The application closes the dialog only by unmounting
it, so a native `close` while it is mounted is browser-initiated (Chrome stops honouring `preventDefault()`
on `cancel` after repeated Escape without other input). That is never a discard: without a pending
confirmation it goes through the same close policy; while the discard confirmation is open the dialog stays
closed beneath it, and after *Keep editing* it is shown again as a modal with focus where it was. Focus moves to the heading on open and returns to the
opening control, or to the same stock's control if a Table/Card switch replaced it. The dialog is named
*Research · SYMBOL*. A compact header holds the symbol, the company name, the **one** status of the stock
(glyph and words) and Close. Below it a read-only strip shows Price, Target Price and Distance, copied from the
loaded row. The drawer shows loading, *Research unavailable* with Retry (never a blank editable form),
confirmed *Not assessed* with *Add first review*, or the current review as plain text: a prominent **next
review period** with its schedule (*Automatic schedule*, *Manual schedule* or *Not scheduled* with the missing
input named; a fiscal period is never presented as a calendar due date), the last review, review type, the
current review's reporting period, the effective frequency, the **latest reviewed earnings period** (the
user-facing name of the earnings anchor, kept apart from the current review's own period) and the review count;
then monitoring focus, comment and *Event-driven reassessment triggers* (both with line breaks kept, plain text
only, each shown only when populated). Actions are *Add review* and *Edit current review*;
historical reviews are not editable. A compact *Current review* / *History (N)* navigation sits below the
Valuation strip (see *Review history* below). A save is confirmed by a compact
`role="status"` line (and by the notification region when the drawer was closed meanwhile), not a dismissible
banner.

**Form and preview.** The form has three sections. *Review details*: date and type, then period and fiscal
year, then the thesis as three labelled radio options with the status glyphs (none preselected on a first
review). *Review schedule*: frequency radios, the calculated **next review period** with its schedule, and the
schedule source. *Research notes*: monitoring focus, comment and, directly below it, the optional multiline
*Event-driven reassessment triggers*: the company-specific developments that would warrant an unscheduled
review. They are informational only: no rule reads them, so they never change the thesis, the frequency, the
schedule or any notification. The drawer's own width decides
between one and two columns. Fiscal years are a bounded native `<select>` for both the reporting period and the
manual next-review period: every year the shared domain accepts (1900–2100, `fiscalPeriod.ts`) stays reachable,
with a window of nearby years first (`researchFiscalYears.ts`). A new review starts with the reporting year
**preselected**: the current calendar year for a first review, the last reviewed fiscal year (the latest reviewed
earnings period, else the current review's own reporting period, else the calendar year) for a later one; a
correction keeps its stored year. The preselected year is part of the draft's starting values (an untouched form
is not dirty), is never re-applied over the user's choice, and "Choose…" remains available. Because a year alone is
not a period, an event-driven review whose period is left unchosen records no reporting period (the optional
period stays unset); an earnings review still needs one. When the user switches the schedule source to
*Set period manually* and no manual period is stored, the fiscal year of the automatically calculated next
period is preselected if one can be calculated (the period itself stays the user's choice); a stored manual
period is offered instead and an already chosen year is kept.

Frequency and the manual next-review period keep three states (omitted, `null`, value) end to end, and the
radio wording follows what is stored (`frequencyChoices`, `overrideChoices` in `researchDraft.ts`): on an append
*Not set* / *Keep existing (Quarterly)* omit the field and *No scheduled review* sends `null`; *Use automatic
schedule* / *Apply standard handling* omit the override, *Keep existing manual period* sends that period
explicitly, *Reset to automatic schedule* sends `null` and *Set period manually* sends the chosen period; a
correction always sends both explicitly and echoes the stored values. A correction also always states the
reassessment triggers (the text, or `null` when emptied), because an omitted value keeps the stored text: that
protects the triggers from clients that predate the field. Reset and keep choices exist only where a
manual period is stored. The thesis-based frequency suggestion is offered, never applied. A correction identical
to the stored review (compared semantically) is not sent. The date defaults to the local calendar date; the
browser's future-date check is advisory and the server's O10b rule (UTC today + 1 day) decides. An error is
attached to the one control that is wrong (a bad fiscal year does not mark the period) and the first invalid
control, or the first option of an invalid radio group, receives focus.

The pre-save *Review outcome preview* runs the shared lifecycle over the detail's correction context through
`researchPreview.ts` and is labelled non-authoritative. It appears only for a valid draft based on the displayed
detail. The calculated next period is shown in the schedule section (with a warning, never a block, for an
override at or before the automatic checkpoint); the preview lists the resulting thesis and, only where they
change, the frequency, the latest reviewed earnings period and the manual period. Its explanations are derived
from the compared results, so *Current thesis remains unchanged* appears only for a non-current backdated
review and *Regular review schedule remains unchanged* only when an event-driven review actually leaves
frequency, period and source as they were.

**Presentation formats.** Review dates are date-only values formatted in the browser locale and in UTC
(`13.12.2026` in de-DE, `12/13/2026` in en-US), so no timezone changes the calendar day; drafts, the API and
storage keep `YYYY-MM-DD`. Fiscal periods read `FY2027`, `Q3 FY2026`, `H1 FY2026` with the reported label kept
(`Q4` and `H2` are not shown as `FY`); a missing value is `—`. Both live in `researchPresentation.ts`.

#### Review history

**Navigation and loading.** The drawer holds two sections, *Current review* (the default of every opened
drawer) and *History (N)*, an ARIA tab list of native buttons with manual activation (arrow keys, Home and End
move focus, Enter or Space selects; only the selected tab is in the tab order). *N* is the authoritative review
count of the loaded detail (`0` for a confirmed absence); the tabs appear once a detail exists. Nothing about
history is requested by the summaries, by opening the drawer or by Current review. Selecting History for the first
time requests the first page of `GET /api/research/{symbol}/reviews` (server default page size 20, maximum 25; no
`limit` is sent). Further pages load only on an explicit *Load more*, with the server's opaque `nextCursor`
forwarded unchanged (only URL-encoded). Completion is the absence of `nextCursor`, never the page length. Pages are
appended in server order (the browser never reorders), a review identity already shown is skipped, and a request
for the same cursor cannot be sent while one is in flight. A failed later page keeps the loaded entries and the
cursor, and *Retry* sends the same cursor.

**Ownership and session.** `ResearchWorkspace` owns the history (`history`, `historyView`, `selectPanel`,
`loadMoreHistory`, `reloadHistory`); components fetch nothing. The history belongs to one **drawer instance**: it
is reused while the drawer stays open (switching between the sections, resizing, Table/Card changes make no
request) and discarded when the drawer closes or another symbol is opened, so reopening starts a fresh session and
another symbol's reviews are never shown. This bounded, in-memory lifetime holds at most one symbol's reviews
(the server caps a symbol at 200). History has its own request sequence beside the summary and detail ones, and
each request also captures the epoch, so a late response of a closed drawer, an earlier symbol, a superseded
request or an earlier storage generation is ignored; cancellation is not relied on. Reads from a history never
touch Valuation state or the summaries.

**Consistency.** Pagination is not a snapshot, and the UI makes no such claim. The loaded history remembers the
generation and symbol revision of its first page and is marked **changed** (pagination stops, the loaded entries
stay with a notice and *Reload history*) when the server reports `historyChanged`, when a later page describes
another symbol revision (that page is discarded, never combined), when the cursor is refused (`INVALID_CURSOR`,
never retried), when a successful append or correction of *this* symbol completes (including a backdated one and
a replay), or when the displayed detail turns out to describe another revision than the pages. A history that is
not on screen at that moment is simply dropped and loads afresh the next time. A cursor of another generation
(`RESEARCH_CONFLICT`) or any response of another generation takes the existing recovery path: everything,
including the history, is discarded and the data reloaded (a history on screen reloads from the first page), within
the same bounded number of automatic reloads. *Reload history* loads the first page again and, after a change,
refreshes the detail with it, because the current review is identified from the detail. Nothing re-requests
automatically after a change, so there is no retry loop.

**Entries.** Each review is a read-only record in a list, newest first: the date (the existing date-only
formatter), the thesis status with its glyph, the review type, the reported period (existing fiscal-period
formatter), monitoring focus, comment and event-driven reassessment triggers (line breaks kept, notes never
interpreted as HTML), the review frequency
(*Not set* when none was stored) and **Plan after this review**. The plan is the stored snapshot
(`effectivePlannedPeriod`) shown as recorded: it is never recalculated, compared with today's schedule or turned
into a calendar date, and a missing snapshot reads *Not scheduled* (with *No review frequency was set* when the
review has no frequency). *Automatic* or *Manual* is stated only where the review itself proves it (a stored manual
period equal to the snapshot is manual, a snapshot without a stored manual period is automatic); a manual period
that differs from the snapshot (a backdated review keeps its own) is named as such and no source is claimed
(`researchHistory.ts`). The contract does not distinguish an explicitly cleared frequency from one that was never
set, so both read *Not set*. The current review carries a **Current** badge and `aria-current`, chosen by the
detail's authoritative `currentReviewId`, only while the detail and the pages describe the same version and the
history is not marked changed (otherwise no entry is marked).

**States, drafts and accessibility.** The panel has distinct states: loading, confirmed empty history, *History
unavailable* with Retry (never shown as empty), loaded, loading more, a failed page and changed. Errors use
`role="alert"`, progress and the changed notice `role="status"`; after Load more, Retry or Reload focus moves to
the first new entry, the retry control or the panel heading. Leaving the form for History follows the drawer's
discard policy: a dirty draft needs the discard confirmation (declining stays), a clean one is dropped, and a draft
with a save in flight is kept and its save carries on, never cancelled or misreported; a save that fails while
History is showing is reported in the notification region because its form is not on screen. Add and Edit exist
only in Current review mode, and historical reviews have no edit or delete action.

#### Research Overview

**Views.** A segmented **Valuation / Research** switch (native radio inputs in a labelled group, so the selected
state, arrow-key navigation and the focus ring are native) sits directly below the Watchlist navigation.
Valuation is the default on every page load. The selected view is page-level UI state: both views show the same
active Watchlist, switching makes no request and mutates nothing, the selected view survives a Watchlist
change, and only one view is mounted (Valuation's toolbar, stock management and allocation appear only in
Valuation). Valuation filter, sort, allocation and drafts live in `WatchlistWorkspace` and survive a switch;
Research filter and sort live in `ResearchWorkspace` and survive a switch within the same Watchlist. The
drawer is page-owned and unaffected. A view switch is not a Watchlist transition.

**Ownership and derivation.** `WatchlistWorkspace` stays independent of Research. The page hands the
`ResearchWorkspace` the authoritative membership with company names (`ResearchOverviewSource`) and calls
`overviewFor()`, which derives the rows, counts, filters and sort from that membership and the summaries
already held (`indicatorFor` per stock): no request, no per-row detail or history read. Pure rules live in
`researchOverview.ts` (classification, counts, filtering, sorting, cell wording, breakpoint), the
state in per-instance rune fields of `ResearchWorkspace`.

**Reset policy.** A successful change of the active Watchlist (the membership sync sees another Watchlist ID)
resets the company filter, the status filter and the sort to their defaults (Name ascending) and keeps the
selected view. Filters are scoped to the Watchlist they were set for, so another Watchlist is never rendered
with the previous one's filter, even before the sync. A failed switch never reaches the sync and keeps
everything. Valuation's reset rules are unchanged.

**Dashboard and counting.** Four tiles in the order Intact, Under observation, At risk, Not assessed show the
count, the existing glyph and the label. Counts always describe the complete membership, never the filtered
rows. Each stock is counted once in exactly one of **seven** states: the four confirmed ones and three technical
ones (*Loading research*, *Research unavailable*, *Research not loaded*, the last also for symbols beyond a
truncated membership). Technical states are never Not assessed, so *confirmed + technical = membership*,
including uncovered symbols. When any technical state exists a separate coverage line states the counts, says
that the tiles include only confirmed statuses, and offers **Retry** after a failed summary load (the
existing `retrySummaries`, no second fetch path); while no stock is confirmed the tiles show a dash, not `0`. An empty
Watchlist has zero counts and makes no request. A tile is a toggle button (`aria-pressed`, a check mark and a
thicker border as the non-colour cue); selecting the selected tile restores *All statuses*. Tiles and the
status dropdown share one state; the dropdown also offers the technical states present, so those rows stay
discoverable. A successful save updates status and counts through the existing revision-safe merge.

**Filtering and sorting.** Company-name filtering reuses the Valuation semantics (case-insensitive substring on
the name, 100-character bound) and combines with the status filter by AND; it is client-side only and never
touches Valuation or allocation. *Clear filters* restores every row. The footer reads `Total: N stocks ·
Filtered: M stocks` as in Valuation. Sorting works on semantic values, defaults to Name ascending, keeps ties in
membership order in both directions and sorts missing values last in both directions. Fiscal periods compare by
fiscal year, then the shared checkpoint, so Q2/H1 and Q4/H2/FY tie; the reported labels are displayed
unchanged. Last review sorts by the canonical `YYYY-MM-DD`. Thesis status ascends At risk, Under observation,
Intact, Not assessed, with the technical states after every confirmed state in both directions. Review
frequency ascends by cadence: Quarterly, Semi-annually, Annually, an unset frequency last. A date or period is
never turned into a due date, an overdue status or a cross-company urgency.

**Presentation.** The summary DTO supplies every field: thesis status, last review date, latest reviewed
earnings period (`lastReviewedEarningsPeriod`, not the current review's own period), review frequency, next
review period and its automatic or manual source. Only confirmed absences are worded (*Not scheduled*,
*Not set*); everything unknown is the dash placeholder with an explanatory tooltip. The Table has seven
sortable columns and uses the existing `ResearchStatusIndicator` (glyph, text and the accessible drawer entry)
for the status; Cards show symbol, name and status in the header, the next review period prominently and the
other three fields in a compact grid, with a labelled sort selector and a direction button. Exactly one of
Table and Cards is mounted. The Research table has its **own measured breakpoint, 1104 px**: the table's
`min-width` is 67rem (explicit columns of 56rem plus an 11rem floor for Name) and the page reserves 2rem; from
1104 px it fits with Name at 176 px. The column widths are sized from measured text widths of every value a
column can show (status labels including *Research unavailable*, review dates in common locale formats,
periods, frequencies, schedule labels) in the widest font the generic `system-ui … sans-serif` stack resolves
to on the supported platforms: DejaVu Sans on Linux, which is noticeably wider than the macOS system font.
Each value keeps at least 4 px of spare room there. The Table never relies on one platform's font metrics;
only Name is ellipsised (full name as tooltip). The Valuation breakpoint (1120 px) and its column sizes are
unchanged. Cards flow in one column and in two from 48rem; the tiles are four across, two from
40rem and one below 18rem. Crossing a breakpoint makes no request and keeps the page-owned drawer and its
draft; the drawer returns focus to the same stock's control if the original one was unmounted.

---

## 11. Representative runtime flows


### 11.1 Loading the active Watchlist

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser (Workspace)
    participant W as Worker route
    participant Q as WatchlistQueryService
    participant KV as Workers KV
    participant Y as Yahoo Finance
    participant F as Frankfurter
    B->>W: GET /api/watchlists
    W->>KV: get watchlists document
    W-->>B: metadata (tabs render)
    B->>W: GET /api/watchlists/{activeId}
    W->>Q: getWatchlist(userId, id)
    par
        Q->>KV: get watchlists document
    and
        Q->>KV: get target-prices document
    end
    Q->>Y: quote(batch 1) alone, then batches 2..n (≤ 2 in flight, 10 s deadline)
    Q->>F: latest rates for non-USD currencies (one call)
    Q->>Q: distance, dividend yield, market cap (pure functions)
    Q-->>W: WatchlistView (+ warnings)
    W-->>B: composed Watchlist
```

### 11.2 Adding a stock

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant W as Worker route
    participant A as AddStockToWatchlistService
    participant KV as Workers KV
    participant Y as Yahoo Finance
    B->>B: parseStockSymbol (early feedback only)
    B->>W: POST /api/watchlists/{id}/stocks {symbol}
    W->>W: authenticate, bounded body read, ID length check
    W->>A: add(userId, id, symbol)
    A->>A: normalize + grammar (400 INVALID_STOCK_SYMBOL)
    A->>KV: get watchlists document
    A->>A: exists? capacity? duplicate? (404 / 409)
    A->>Y: resolveSymbol(normalized)
    alt not an equity or unknown
        A-->>W: 422 UNKNOWN_STOCK_SYMBOL
    else equity confirmed
        A->>KV: get watchlists document again (latest available)
        A->>A: same ID: exists? capacity? duplicate? (404 / 409, no write)
        A->>KV: put updated document
        W->>W: compose updated Watchlist (as in 11.1)
        W-->>B: composed Watchlist
    end
```

### 11.3 Saving a Target Price

```mermaid
sequenceDiagram
    autonumber
    participant B as TargetPriceCell / Workspace
    participant W as Worker route
    participant T as TargetPriceService
    participant KV as Workers KV
    participant Y as Yahoo Finance
    B->>W: PUT /api/target-prices/{symbol} {targetPrice}
    W->>T: setTargetPrice (normalize symbol, validate bound)
    T->>KV: get target-prices document
    T->>T: new entry at the 5,000 limit? (409, no write, no quote)
    T->>KV: put updated document
    W->>Y: getQuote(symbol)
    alt quote available
        W-->>B: {symbol, targetPrice, distanceToTarget, warnings: []}
    else provider failed or no quote
        W-->>B: {symbol, targetPrice, warnings: [MARKET_DATA_UNAVAILABLE]}
    end
    B->>B: merge this row only, invalidate allocation
```

Clearing (`DELETE /api/target-prices/{symbol}`) follows the same path up to the write: the
service validates the symbol, reads the document, writes it without the entry (no write if absent)
and returns `{symbol, warnings: []}`, with no quote lookup and no capacity check. The client makes
that row's Target Price and distance unavailable and invalidates the allocation.

### 11.4 Calculating an allocation

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant W as Worker route
    participant I as InvestmentAllocationService
    participant Q as WatchlistQueryService
    B->>W: POST /api/watchlists/{id}/investment-allocation {totalSavings}
    W->>W: validate totalSavings before building services (400)
    W->>I: calculateAllocation(userId, id, totalSavings)
    I->>Q: getWatchlist (composition as in 11.1)
    I->>I: refuse if market data is incomplete (503)
    I->>I: factors → floor allocation → invested (pure)
    I-->>W: {totalSavings, invested, allocations[]}
    W-->>B: result (not persisted)
    B->>B: map results by symbol, never by row position
```

### 11.5 Research status and saving a review

```mermaid
sequenceDiagram
    autonumber
    participant P as Page
    participant R as ResearchWorkspace
    participant W as Worker route
    P->>R: syncMembership(active Watchlist id + stock symbols)
    R->>W: GET /api/watchlists/{id}/research-summaries (one batch)
    W-->>R: version + entries (ASSESSED / NOT_ASSESSED / UNAVAILABLE)
    R->>R: merge by symbol revision; indicators read the coverage
    P->>R: openDrawer(symbol)
    R->>W: GET /api/research/{symbol}
    W-->>R: detail (assessed or confirmed absence) + version
    P->>R: selectPanel('history'), first time only
    R->>W: GET /api/research/{symbol}/reviews (then ?cursor=… on Load more)
    W-->>R: page + version + historyChanged, nextCursor only while more follow
    P->>R: saveDraft (validated; frozen payload, new retry key)
    R->>W: POST or PUT with expectedGeneration + expectedSymbolRevision
    alt committed, or a recognized replay
        W-->>R: review + authoritative detail
        R->>R: merge into the symbol, update the indicator, show the result
    else outcome unknown
        R->>R: keep the draft read-only; retry the same payload or abandon
    else rejected or conflict
        R->>R: keep the draft; field errors, or reload then continue
    end
```

---

## 12. Security and resource boundaries


### 12.1 Security rules

1. Cloudflare Access authenticates, and the Worker re-verifies the Access JWT. There are no
   application passwords.
2. User identity is derived only on the server. A client-supplied user ID is never accepted.
3. Every persisted value is scoped by the verified user ID through the repositories.
4. KV, provider adapters and secrets are reachable only from server code.
5. Access configuration (`ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`) is held only in Worker Secrets.
   `wrangler.jsonc` declares their names, never their values.
6. All mutation input is validated on the server. Browser constraints are UX only. Not every
   input has a length bound yet ([§12.4](#124-known-security-gaps)).
7. Clients see stable error codes and generic messages, never provider, infrastructure or
   stack details.
8. Application diagnostics use an allowlist of fields that excludes authentication
   material, user identity, complete Watchlists, Target Prices, savings amounts and raw
   provider responses, but includes stock symbols ([§13.2](#132-diagnostics)).
9. The Research storage Worker has no public surface by configuration, exposes no administrative or
   recovery method, and is reached only through a typed binding with an object identity derived from
   the verified user ID ([§8.3](#83-research-storage-and-api-implemented-not-deployed)). Recovery is
   driven only by the storage Worker's own Secrets, which the application Worker can neither read nor
   change. Error text from storage never reaches a client.
10. The API is default-deny: authentication is enforced once, centrally, for `/api` and every path
    below it, independent of whether a handler remembers its own check
    ([§12.3](#123-authentication-boundary-and-http-response-policy)).
11. Cloudflare deployment and read credentials exist only as secrets of the GitHub environment
    `production`, which only `main` may use. Only the *Production Delivery* workflow's deliver job
    receives them, never pull-request, fork or CI verification runs
    ([ADR-018](docs/decisions/ADR-018-automated-production-delivery.md)). The smoke tests' Access
    service token carries no user identity (`sub` is empty), so the application treats it as
    unauthenticated.

### 12.2 Input and resource boundaries

Bounds are enforced on the server and fall into five kinds. They are not all applied at the
same point: field and transport bounds run before any repository or provider work, while
capacity and duplicate checks need the authoritative stored document and therefore run after
it has been read (but before any provider call or write).

| Kind | Input | Bound | Enforced |
| --- | --- | --- | --- |
| Transport | JSON request body of `POST /api/watchlists`, `PUT /api/watchlists/active`, `POST …/stocks`, `PUT /api/target-prices/{symbol}`, `POST …/investment-allocation` | ≤ 4,096 bytes (`MAX_JSON_REQUEST_BODY_BYTES`) | After authentication, before parsing |
| Transport | JSON request body of `POST /api/research/{symbol}/reviews` and `PUT …/reviews/{reviewId}` only | ≤ 8,192 bytes (`MAX_RESEARCH_REQUEST_BODY_BYTES`); the largest legal canonical body measures 6,288 bytes | After authentication, before parsing |
| Field | Research review fields, retry key, version preconditions, review date | Shared validators (monitoring focus 250, comment and reassessment triggers 1,000 each after normalization, no malformed Unicode or control characters; a legacy `sourceUrl` is ignored); retry key 1–64 of `[A-Za-z0-9_-]`; safe-integer revisions; review date not after UTC today + 1 day (O10b) | Before services are built (the date check in the service, before storage) |
| Field | Research history query | `limit` 1–25 plain digits, `cursor` 1–256 characters, no repeated or unsupported parameter | Before services are built |
| Field | Watchlist name | 1–50 UTF-16 code units after trimming | Before repository access |
| Field | Stock symbol for **addition** and the **Target Price** path | ≤ 20 characters after normalization, canonical grammar | Before repository access |
| Field | Stock symbol for **removal** (path) | Well-formed Unicode; ≤ 1,024 UTF-8 bytes decoded, non-empty and ≤ 256 UTF-8 bytes after trimming; exact match against stored symbols, no canonical grammar ([§5.3](#53-equity-symbol-admission)) | Before services are built (match after read) |
| Field | Target Price | finite, `> 0`, `≤ 1,000,000`, no decimal-place limit | Before repository access |
| Field | Total Savings | safe integer, `0..10,000,000` | Before services are built |
| Field | Watchlist ID (path or body) | ≤ 64 characters (`400 INVALID_REQUEST`); otherwise unknown IDs return `404` | Before repository access |
| Identity | Authenticated user ID (`sub`) | Not blank, well-formed Unicode, ≤ 493 UTF-8 bytes ([§7.2](#72-authentication-and-user-identity)) | Authentication, request guard and key construction |
| Resource | Stocks per Watchlist | ≤ 1,000 | After reading the stored document, before the provider call |
| Resource | Watchlists per user | ≤ 50 (`MAX_WATCHLISTS_PER_USER`); only creation is rejected; best-effort, not atomic ([§8.2](#82-consistency-and-concurrency)) | After name validation and reading the stored document, before any write |
| Resource | Retained Target Price entries per user | ≤ 5,000 (`MAX_TARGET_PRICES_PER_USER`); only a new entry is rejected, updates and clears stay possible; best-effort, not atomic | After field validation and reading the stored document, before any write or quote lookup |
| Resource (Research storage) | Reviews per symbol; researched symbols per user; physical size | ≤ 200; ≤ 1,000; ≤ 500,000,000 bytes after a growing mutation (neutral and reducing corrections exempt) | Inside the mutation transaction ([§8.3](#83-research-storage-and-api-implemented-not-deployed)) |
| Field (Research storage) | Retry key; history page; history cursor; summary batch | 1–64 characters of `[A-Za-z0-9_-]`; 20 default, 25 maximum; ≤ 256 characters; ≤ 1,000 symbols | Before any storage work |
| Client-only UX | Company-name filter | ≤ 100 characters; never sent to the server | Browser only; not a security control |

Requests without a body (`GET`, `DELETE /api/watchlists/{id}`,
`DELETE …/stocks/{symbol}`, `DELETE /api/target-prices/{symbol}`) do not read a request body at all; the 4 KiB limit does not apply
to them. Path parameters are bounded as listed above, and otherwise only by the platform's
URL limits.

**Bounded body reading** (`readBoundedRequestBytes`) runs after authentication, so an
unauthenticated oversized request still receives `401`:

- A `Content-Length` above the limit is rejected immediately.
- Otherwise the body stream is read chunk by chunk, counting bytes, and is cancelled as soon
  as the limit is exceeded. `Content-Length` is only a fast path; the streamed count is
  authoritative.
- Only an accepted body is decoded and passed to `JSON.parse`.

The 4 KiB limit was chosen from measured maximum legitimate payloads (a few hundred bytes), not
from Cloudflare's much larger platform limit; the Research limit is the same reader with an explicit 8 KiB
parameter. See
[ADR-008](docs/decisions/ADR-008-server-side-resource-boundaries.md) and the
[input-boundary audit](docs/security/input-boundary-audit.md).

### 12.3 Authentication boundary and HTTP response policy

**Default-deny API.** The `handle` hook in `src/hooks.server.ts` verifies the Access JWT once per
request and stores the result in `event.locals.user`. A request is an API request when its raw path,
its percent-decoded path (the one SvelteKit routes on, so `/%61pi/…` counts) or its matched route ID
is `/api` or starts with `/api/`; `/api-example` is not one. For an API request without an identity
that passes `requireUserId`, the hook returns the standard `401 UNAUTHENTICATED` itself and never calls
`resolve`, so no route, method dispatch, handler, service, KV, Durable Object or provider is reached.
This covers paths that match no route and every future `+server.ts` under `src/routes/api`, whether
or not it calls `requireUserId`. Handlers keep their own `requireUserId` call as defense in depth; it
reads `locals` only, so there is no second verification. Page requests are authenticated the same way
but are not denied; the page `/` renders no user data. There is no public API exception.

**Status precedence.** For `/api` requests: SvelteKit's CSRF origin check (`403`, cross-origin form-like
`POST`, `PUT`, `PATCH` and `DELETE`, including body-less ones without a matching `Origin`) and its
trailing-slash redirect (`308`, for example `/api/watchlists/` to `/api/watchlists`) run before the hook
and still come first. Then the unauthenticated `401`. Only an authenticated request sees the
framework's `404` (unknown path, rendered as the HTML error page) and `405` (unknown method, also for
`OPTIONS`), and the handlers' own validation (`400`, `413`) and later results. No CORS headers are sent
on any response, and no trusted origins are configured.

**Response headers.** The hook adds, on every response the SvelteKit server produces (documents,
API, framework error pages):

| Header | Value | Applies to |
| --- | --- | --- |
| `X-Content-Type-Options` | `nosniff` | all |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | all |
| `X-Frame-Options` | `DENY` (legacy counterpart of `frame-ancestors`) | all |
| `Cache-Control` | `no-store`, replacing any value a handler set | `/api`, success and error alike, including the hook's own `401`; every HTML document outside `/api` (pages and framework HTML error pages, `GET` and `HEAD`) |
| `Content-Security-Policy` | `default-src 'none'; frame-ancestors 'none'` | `/api` |

The policy lives in `src/lib/server/api/responseSecurity.ts`. Status codes, bodies and unrelated
headers are unchanged. The hook only sets headers; it never reads or rebuilds a body (a response
with immutable headers is copied around its unread body stream).

**Cache policy by response category.**

| Category | `Cache-Control` | Set by |
| --- | --- | --- |
| Server-rendered HTML documents and framework HTML error pages | `no-store` | the hook |
| API responses, success and error | `no-store` | the hook |
| Versioned static assets, `/_app/immutable/*` | `public, immutable, max-age=31536000` | adapter `_headers`, asset router |
| Other `/_app/*` files (such as `version.json`) | `no-cache` | adapter `_headers`, asset router |
| Files from `static/` (such as `robots.txt`) | `public, max-age=0, must-revalidate` (the asset router's default) | asset router |
| Other responses through the hook (non-HTML outside `/api`, redirects, bodiless responses) | unchanged; nothing added | — |

A document is recognised by its response's media type, `text/html` with any parameters such as
`charset` ignored, not by the requested URL. Redirects carry no `Content-Type` and so get no cache
policy. An `/api` request keeps the API policy whatever its response type (an authenticated
framework `404` under `/api` is an HTML page with the API headers). The document holds no user data:
the page `/` renders a loading shell, and all user data comes from `/api`. Still, every document
carries a per-response CSP nonce and names the current deployment's hashed assets, so no stored copy
is valid for reuse, and `no-store` keeps a stale shell from referencing an earlier deployment's
assets. Because of `no-store`, browsers may keep the page out of the back-forward cache; Back and
Forward then load it afresh, as a reload would.

**Document Content-Security-Policy.** Enforced through SvelteKit's native `csp` option (`mode: 'auto'`,
`src/lib/server/api/contentSecurityPolicy.ts`): `default-src`, `script-src`, `style-src`, `font-src`
and `connect-src` `'self'`; `img-src 'self' data:` (Vite inlines the favicon as a `data:` URL);
`object-src 'none'`; `base-uri` and `form-action` `'self'`; `frame-ancestors 'none'`. SvelteKit adds a
fresh nonce per response to the inline scripts it generates. The only inline style attribute is the one
of SvelteKit's own route announcer, admitted by its exact hash
(`style-src-attr 'unsafe-hashes' 'sha256-…'`); a unit test compares that hash with the installed
SvelteKit, so an upgrade that changes the attribute fails the tests. The production policy contains no
`'unsafe-inline'`, `'unsafe-eval'` or wildcard. Under `vite dev` only, SvelteKit adds `'unsafe-inline'`
to the style directives for Vite's injected styles. The wrapper element in `src/app.html` uses a class
rather than an inline style for the same reason.

**Outside the application's control.** Static assets are served by the Workers asset router without
reaching SvelteKit: `/_app/immutable/*` keeps `Cache-Control: public, immutable, max-age=31536000` and
`/_app/*` `no-cache` from the adapter-generated `_headers`, and assets receive none of the headers above.
The CSRF `403`, the trailing-slash `308`, SvelteKit's internal `/_app` `404`, and any response Cloudflare
generates itself (Access login and denial pages, edge errors) do not pass through the hook either. The
same applies to SvelteKit's last-resort error page: if the hook itself or SvelteKit's routing setup
throws, SvelteKit renders that page outside the hook, so it carries none of these headers. Rendering
errors inside `resolve` produce error pages that do pass through the hook.
**HSTS** is not set by the application: it is an edge or browser property. Production is served from the
`workers.dev` hostname ([deployment](docs/operations/deployment.md)), and the `.dev` top-level domain is
on the browsers' HSTS preload list. No `Permissions-Policy` is sent, because the application uses no
browser feature it would govern.

### 12.4 Known security gaps

- **Aggregate per-user limits are not atomic.** The Watchlist and Target Price limits rely on a KV
  read-check-write without compare-and-swap. Concurrent or stale requests from the same user can be
  admitted or rejected on outdated state and can lose each other's updates
  ([§8.2](#82-consistency-and-concurrency)); they are admission checks, not strict quotas.
- **Diagnostics contain stock symbols** ([§13.2](#132-diagnostics)). Together with other
  context, such as request metadata recorded by the platform, symbols can indicate a user's
  investment interests.

---

## 13. Error handling and observability

### 13.1 Failure handling

| Failure | User-visible behaviour |
| --- | --- |
| No Watchlists | Explanatory empty state; no delete control. |
| Empty Watchlist | Empty-state message instead of a header-only table; the add-stock form stays available. |
| Filter matches nothing | A distinct "No stocks match the current filter." message, styled differently from "empty". |
| Missing individual market values | `—` placeholders; the row and other rows stay usable. |
| FX outage | Non-USD market caps show `—`, plus a non-blocking warning (`role="status"`). |
| Yahoo outage | An understandable error (`role="alert"`); previous content is kept where possible. |
| Mutation failure | The previous state is kept, the input is kept for correction, and an inline error appears. |
| Corrupt stored document | `500 PERSISTENCE_ERROR`; the document is not repaired automatically. |

### 13.2 Diagnostics

The application logs **anomalies only**, never successful operations, through a small
`DiagnosticLogger` interface (`warn` and `error` with structured context). The production
implementation writes structured objects with `console.warn`/`console.error`. Cloudflare
captures these in **Workers Logs** (`observability.enabled: true`, no sampling). No external
logging service is used.

| Event | Source | Level | Meaning |
| --- | --- | --- | --- |
| `market_data_incomplete` | `WatchlistQueryService` | warn | No quote (`provider_quote_missing`), its batch request failed (`provider_request_failed`), or a quote missing `price`/`marketCap`/`currency` (`provider_field_missing`, `missingFields`) |
| `market_cap_conversion_unavailable` | `WatchlistQueryService` | warn | No rate (`fx_rate_missing`) or an invalid rate (`invalid_exchange_rate`) for a present market cap |
| `market_data_composition_anomaly` | `WatchlistQueryService` | error | All inputs present, but the result was still non-finite |
| `market_data_provider_failure` | `YahooFinanceAdapter` | error | The Yahoo client threw or timed out (`errorCategory: TimeoutError`); operation, error category, bounded message, and for `getQuotes` the request's `symbolCount` |
| `market_data_request_skipped` | `YahooFinanceAdapter` | warn | Symbols not requested: `symbol_exceeds_url_budget`, `request_budget_exhausted` or `deadline_exceeded`, with `symbolCount` only |
| `fx_provider_failure` | `FrankfurterAdapter` | error | The Frankfurter request or response failed technically |
| `research_persistence_failure` | `DurableObjectResearchRepository` | error | A Research storage call threw; context is only the operation name and a fixed reason |
| `research_application_anomaly` | `ResearchQueryService`, `ResearchMutationService` | warn / error | A closed `reason` (`store_rejected_input`, `revision_exhausted`, `unexpected_store_outcome`, `invalid_server_clock`, `membership_truncated`, `invalid_stored_symbol`) and the operation name only; never review text, user, key, cursor or exception text |

**Fields actually logged** (allowlist by construction): stock `symbol`, `reason`,
`missingFields`, currency codes (`fromCurrency`, `toCurrency`), and for provider failures
`provider`, `operation`, the requested `symbol` or `currencies`, an `errorCategory` and an
`errorMessage` truncated to 200 characters; batch events carry a `symbolCount` instead of symbols. Composition events carry no `provider` field,
because composition must not know which adapter is wired. The storage Worker itself logs
`research_store_failure` with only the operation name and a closed `errorCategory`
(`unsupported_schema`, `corrupt_data`, `unexpected`, or a closed recovery gate: `not_started`,
`configuration_invalid`, `epoch_reverted`, `recovery_closed`, `global_hold`), and
`research_store_recovery` (warn) with a closed `outcome`, the plan label, phase, bookmarks, epoch and
aggregate counts, never the target identity or an object ID; error messages and names are never logged because
storage errors can embed SQL text or review content. The logger never receives the full
error object or stack, JWT or cookie material, user ID or email, Watchlist IDs or names,
Target Prices, prices, savings amounts or raw provider responses.

Limitations:

- A truncated provider error message is upstream text; its content is not controlled by the
  application beyond the length bound.
- Stock symbols are logged. In combination with other context (for example timing, or request
  metadata such as URLs that Cloudflare records at the platform level, outside this
  allowlist), they can indicate the investment interests of a user. Platform invocation logs are
  outside the allowlist: Cloudflare documents that they record the request URL and path, request
  headers (with heuristic redaction of authentication, token and cookie headers) and client IP
  addresses, but no bodies; this was not inspected on the account
  ([diagnostics](docs/operations/diagnostics.md#what-the-platform-logs-by-itself)).
- Retention and access to Workers Logs are governed by the Cloudflare account and plan.

Operational procedures (dashboard, `wrangler tail`, tracing a reported symbol) are in
[docs/operations/diagnostics.md](docs/operations/diagnostics.md). See
[ADR-009](docs/decisions/ADR-009-anomaly-only-diagnostics.md).

---

## 14. Runtime and deployment topology

```mermaid
flowchart LR
    dev["Developer machine<br/>npm run deploy (manual)"] -->|"wrangler deploy"| worker
    gha["GitHub Actions<br/>Production Delivery (main)"] -->|"wrangler deploy"| worker
    subgraph cloudflare["Cloudflare (Workers Free plan)"]
        access["Access application<br/>allowlist + One-Time PIN"]
        worker["Worker 'watchlist'<br/>SvelteKit build + static assets"]
        secrets[["Secrets:<br/>ACCESS_TEAM_DOMAIN, ACCESS_AUD"]]
        kv[("KV namespace<br/>binding WATCHLIST_KV")]
        logs["Workers Logs"]
    end
    access --> worker
    secrets -.-> worker
    worker --> kv
    worker -.-> logs
```

| Aspect | Configuration (`wrangler.jsonc`) |
| --- | --- |
| Worker name | `watchlist`, entry `.svelte-kit/cloudflare/_worker.js` (generated by the build) |
| Compatibility | `compatibility_date: 2026-09-03`, flag `nodejs_als` |
| Assets | binding `ASSETS`, directory `.svelte-kit/cloudflare` |
| Public surface | `workers_dev: true` (protected by Access), `preview_urls: false` |
| Data | KV binding `WATCHLIST_KV` |
| Secrets | `secrets.required: ["ACCESS_TEAM_DOMAIN", "ACCESS_AUD"]` (names only) |
| Observability | `observability.enabled: true` |
| Research binding | Durable Object binding `RESEARCH_STORE` with `script_name: watchlist-research-store`; no migration in this Worker |
| Research variable | `RESEARCH_STORE_JURISDICTION = "eu"` (committed, non-secret) |

The private storage Worker `watchlist-research-store` (`src/research-store/wrangler.jsonc`) owns the
Durable Object class and its `new_sqlite_classes` migration `v1`, with `workers_dev: false`,
`preview_urls: false`, no routes, `triggers.crons: []`, the required recovery Secrets
`RESEARCH_STORE_RECOVERY_EPOCH` and `RESEARCH_STORE_HOLD` (names only; [§8.3](#83-research-storage-and-api-implemented-not-deployed))
and observability enabled. It is deployed in production (release 4.0.0). Wrangler generates `Env` types from the first
configuration's Secrets only, so the store reads its recovery values through its own validated
`RecoveryEnvironment`.

`worker-configuration.d.ts` is generated by `wrangler types` (`npm run gen`). The `check` and
`build` scripts verify it with `wrangler types --check`. A generated `string` type for a
Secret only declares it; whether it is actually configured is checked at runtime, which is
why the code still fails closed.

**Environments.** `npm run dev` supervises the storage Worker and Vite with the synthetic user and
Miniflare-backed local KV under `.wrangler/` (Research state under `.wrangler/research-store-state`);
`npm run dev:valuation` runs Vite alone. `npm run preview` supervises the storage Worker and the built
Worker under local `workerd` with the production authentication path; without an Access token every API
request is correctly unauthenticated ([§7.2](#72-authentication-and-user-identity)).
`npm run preview:valuation` runs the built Worker alone. **Production runs two Workers** (release
4.0.0): the application `watchlist` behind Cloudflare Access, and the private storage Worker
`watchlist-research-store`, which has no `workers.dev` hostname, preview URL, route, custom domain or
Cron Trigger. The storage Worker's first deployment supplied its recovery Secrets once
([deployment](docs/operations/deployment.md)); no deployment path supplies them again.

**Deployment paths.** Both use the same ordered, fail-fast sequence: storage Worker first, then the
application, and nothing after a failed step.

- *Manual:* `npm run deploy` (build, storage Worker, application), used for 4.0.0 and kept for
  emergencies and for changes excluded from automation.
- *Automated* ([ADR-018](docs/decisions/ADR-018-automated-production-delivery.md), enabled
  2026-12-27; no automated deployment has run yet): the GitHub Actions workflow *Production Delivery*
  (`.github/workflows/delivery.yml`, `scripts/delivery/`). It runs for a push to `main` and does the
  following:
  - waits for the post-merge *CI Gate* of that exact commit;
  - classifies the changed paths since the last verified delivery (a release with a delivery
    record, or the 4.0.0 baseline), with the reviewed release notes declaring the risk class;
  - builds the commit once, then checks production read-only immediately before writing (versions,
    bindings, committed configuration, exposure, Cron Triggers, recovery interlock);
  - deploys both Workers with the same steps and runner as `npm run deploy`;
  - verifies each Worker at 100 % of traffic, runs bounded smoke tests through an Access service
    token, which Access admits but the application never treats as a user;
  - finally publishes the tag and release with a delivery record.

  Documentation-only changes, critical changes, changes that need a backup, and any run during a
  Research recovery do not deploy. It never supplies or reads a Secret value, rolls back, retries or
  touches data.

The verification workflow *CI* ([§15.1](#151-testability)) never deploys. There is no separate
staging environment.

**Application version.** The page footer shows the root `package.json` version as `v<version>`
(`v4.0.0-rc.1` keeps its suffix). `vite.config.ts` reads only that one field and Vite's `define` replaces
the constant `__APP_VERSION__` with a string literal in the client and the Worker bundle, in `vite dev`,
`vite build` and the Vitest projects; `src/lib/client/appVersion.ts` is its only consumer. There is no
second version constant, no environment variable, no endpoint and no request, so the displayed value
always belongs to the running build and CSP and the document cache policy are unchanged
([§12.3](#123-authentication-boundary-and-http-response-policy)). It identifies the **package version, not
a unique build**: two builds with the same `package.json` version show the same text, and the value says
nothing about the Git revision, build time or environment.

This document describes the repository. Which commit is deployed in production is recorded
outside it: by the Product Owner for manual deployments, and by the delivery record of the GitHub
release for automated ones. Procedures are in
[docs/operations/deployment.md](docs/operations/deployment.md).

---

## 15. Quality attributes, trade-offs and known limitations

### 15.1 Testability

- **Unit and application tests (Vitest):** pure formulas with edge-case tables; services
  against fake repositories and providers; adapters against fake clients and `fetch`;
  authentication against locally generated keys; the hook's default-deny boundary and response
  headers, with the real route modules discovered from the file system; bounded body reading; error
  mapping; route wiring; client helpers; and `WatchlistWorkspace` and `ResearchWorkspace` against fake APIs, with
  deferred promises for the race and retry scenarios. No test needs the
  network, Cloudflare, KV, Yahoo or Frankfurter: the unit-test project runs without the Cloudflare
  adapter and resolves `cloudflare:workers` to a test double whose `withEnv` scopes fake bindings
  to one handler call.
- **Research storage integration tests (Vitest on real `workerd` and SQLite, `tests/integration/`,
  `tests/integration-cross/`):** run with `npm run test:integration`. They cover schema and
  migrations, the shared lifecycle through persistence, revisions and real concurrency, retries,
  capacity, the storage budget, rollback, pagination, isolation, a recovery simulation, the adapter,
  typed cross-Worker RPC and measured SQL costs, with negative controls. They need no network or
  Cloudflare account.
- **Browser tests (Playwright, `tests/e2e/`):** organized by user concern. Desktop
  (1280 × 900) and mobile (375 × 812) projects run against `npm run dev:valuation`, which Playwright
  starts with HMR disabled so that no file-system event during a run can reload a page under test
  ([E2E reliability investigation](docs/development/e2e-reliability-investigation.md)), with every `/api/*`
  call intercepted in the browser, Research endpoints included (an automatic default fixture in
  `tests/e2e/support/test.ts` mocks them for the Valuation specs; a second automatic fixture fails any
  test in which the application opens a native browser dialog). `accessibility.spec.ts` adds axe checks
  (`@axe-core/playwright`, development-only) for the document title, the main landmark, the tablist's
  owned children and the confirmation dialogs, next to role and structure assertions;
  `destructive-confirmation.spec.ts` drives the confirmation dialogs with real keyboard and mouse
  input. Workers are pinned to 4, following
  evidence of flaky failures at higher parallelism. The dev server relaxes the style directives of the
  document CSP, so these tests see the development policy; the production policy is covered by unit
  tests of the policy and by manual runs against the built Worker, not by CI
  ([§12.3](#123-authentication-boundary-and-http-response-policy)).
- **Continuous integration (GitHub Actions, `.github/workflows/ci.yml`):** every pull request into,
  and push to, `develop` and `main` runs isolated jobs (*Static Analysis*, *Unit Tests* with unit
  coverage, *Storage Integration*, *Browser Tests*, *Build Verification*, *Dependency Audit*, and
  *Dependency Review* for pull requests) on standard Ubuntu runners with Node.js 24. An aggregate
  *CI Gate* job succeeds only when every applicable job succeeds. Under CI a browser test that
  passes only on a retry fails the run. CI is verification only: read-only token, no secrets, no
  Cloudflare credentials or remote resources, no deployment. It is operational (commissioned with
  TASK-063). Native GitHub security features (Dependabot, secret scanning, push protection, CodeQL
  default setup) are repository settings that run outside this workflow
  ([development guide](docs/development/development-guide.md#quality-and-security-gates)).
- **Branch protection:** an active GitHub ruleset without bypass actors protects `develop` and
  `main`. Changes reach them only through a pull request, which needs a successful `CI Gate` check
  and CodeQL code-scanning results
  ([development guide](docs/development/development-guide.md#branch-protection)).
- **Coverage:** unit coverage is measured for the Vitest unit and application suite only; the
  workerd integration and browser suites are not part of it. There is no coverage threshold.
- **Verification responsibilities:** the implementation agent runs targeted local tests plus
  `check`, `lint` and `build`. CI runs the complete regression suite on every pull request into,
  and push to, `develop` and `main`. All CI jobs must pass before the Product Owner merges; the
  branch ruleset enforces this through the required `CI Gate` check. Rules:
  [`CLAUDE.md`](CLAUDE.md#verification-policy); workflow:
  [development guide](docs/development/development-guide.md#development-and-pull-request-workflow).
- **Not automated:** real Cloudflare Access, KV, Yahoo and Frankfurter behaviour, which is
  checked by the post-deployment smoke test.

See [ADR-011](docs/decisions/ADR-011-test-strategy.md) and
[docs/development/development-guide.md](docs/development/development-guide.md).

### 15.2 Reliability and maintainability

- Optional data fails soft: unavailable values are shown as `—` and missing quote fields are
  diagnosed. A missing dividend is a normal availability state and is not diagnosed
  ([§5.5](#55-dividend-yield)).
- Boundaries (repositories, providers, authentication context, diagnostics) let each
  infrastructure piece be replaced or faked independently.
- Shared client-safe modules keep one definition of each grammar and bound.
- Svelte components stay presentational; workflow rules live in one testable class.

### 15.3 Scalability

The design targets a handful of users. Every request is stateless apart from KV.

- **Bounded:** stocks per Watchlist (1,000), Watchlists per user (50), retained Target Prices
  per user (5,000), individual field sizes, request bodies, and the work of one composition or
  allocation, which covers a single Watchlist. For data written under the current rules this caps
  the two Valuation documents at about 1.11 MiB and 0.23 MiB ([§8.1](#81-model)).
- **Limits of the bounds:** the per-user limits are best-effort, not atomic
  ([§8.2](#82-consistency-and-concurrency)); legacy documents above a limit or written before the
  field bounds are kept as they are, so no complete per-user storage cap is claimed for existing
  data. Account-wide service quotas (on the Workers Free plan, 1 GB of KV storage per account and
  a daily write allowance) are independent of the per-user limits and are not enforced by the
  application.
- **Provider load:** up to 5 bounded Yahoo batch requests for a 1,000-stock Watchlist (one for up
  to 200 stocks), at most 2 in flight, each URL at most 8,000 bytes, with a 5 s timeout per request
  and a 10 s deadline, plus at most one Frankfurter request with a 5 s timeout
  ([§9.1](#91-yahoo-finance-adapter), [§9.3](#93-partial-failure-semantics)). Nothing is cached and
  nothing is retried. These are per-request bounds, not an account-wide rate limit. On the Cloudflare candidate Yahoo
  accepted the 200-symbol requests of a 1,000-stock Watchlist (one run per size, TASK-056 B4);
  sustained request rates and the consent flow are unverified (SDI-07 residual risk).
- **CPU:** measured locally (Node, synthetic quotes with about 20 fields), a 1,000-stock composition
  uses about 25–35 ms of CPU, almost all inside `yahoo-finance2`'s response handling and the same as
  with the earlier single request; composition itself is 1–2 ms. The Workers Free plan allows 10 ms
  per request. Local CPU is not Workers CPU time. On the Cloudflare candidate (TASK-056 B4) compositions of 50,
  200 and 1,000 stocks used 40, 156 and 463 ms of CPU and completed without `exceededCpu`; whether
  the documented 10 ms is enforced is unresolved. The risk is accepted temporarily for the
  single-user 4.0.0 context (profiling deferred: TASK-078).

The practical limits are provider rate limits (Yahoo is unofficial, Frankfurter is public),
KV's write and consistency characteristics, and the daily request quota of the Workers Free
plan. None of these matter at the intended usage. Caching or a different provider would be
the first changes if usage grew.

### 15.4 Known limitations

| Limitation | Notes |
| --- | --- |
| Last-writer-wins KV updates | Concurrent writes to one document can lose an update ([§8.2](#82-consistency-and-concurrency)). |
| No KV backup or point-in-time recovery | Recovery relies on Cloudflare's own durability. A manual, operator-run per-user export and restore with Wrangler exists ([recovery runbook](docs/operations/recovery.md)); it is not atomic across the two documents and nothing runs it automatically. |
| Unofficial market data | Yahoo may change or rate-limit without notice; there is no fallback provider. Batch size, URL budget and request rate are conservative assumptions, unverified against Yahoo ([§9.1](#91-yahoo-finance-adapter)). |
| Partial market data | When a later batch request fails, the affected rows show `—` like a stock without a quote, distinguished only by the page-level warning; allocation is refused until a complete load succeeds. Data from the failed request is not substituted from anywhere. |
| CPU of large compositions | About 25–35 ms of local CPU per 1,000 stocks in `yahoo-finance2`, against the Free plan's 10 ms; unverified on Workers ([§15.3](#153-scalability)). |
| Library logging | On a non-OK Yahoo response `yahoo-finance2` writes the request URL, including symbols and the crumb, with `console.error` into Workers Logs; the application cannot suppress it without changing the library. |
| No caching | Each composed load of a non-empty Watchlist calls Yahoo, and Frankfurter when non-USD market caps are present. |
| No confirmed zero dividend from Yahoo | Yahoo's `trailingAnnualDividendRate` of `0` is treated as unavailable because the provider does not distinguish "no dividend" from "no data"; non-dividend stocks show `—` ([§5.5](#55-dividend-yield)). |
| Legacy non-canonical symbols | Symbols stored before canonicalization are not migrated; they stay removable because removal matches trimmed symbols exactly. A stored symbol above the 256-byte removal bound, which is not expected but not verified against production data, would be unreachable ([§5.3](#53-equity-symbol-admission)). |
| Best-effort per-user limits | The 50-Watchlist and 5,000-Target-Price limits are admission checks over a KV read without compare-and-swap: stale or concurrent requests can be admitted or rejected on outdated state and lose updates ([§8.2](#82-consistency-and-concurrency)). |
| Clearing retained Target Prices | A price is cleared from its stock's row, or through the API for a symbol in no Watchlist; there is no management view and no bulk deletion, so a price kept for a removed stock is reachable in the UI only after re-adding the stock. A legacy key that is not canonical (for example lowercase, stored before canonicalization) cannot be addressed, because the path symbol is canonicalized: it stays stored and counted. Clearing from a row whose stored symbol is not canonical removes only the canonical entry, if one exists, and leaves that row's value displayed ([§5.1](#51-concepts)). |
| Target Price drafts across a breakpoint | An uncommitted Target Price edit and per-row messages are discarded when Table and Cards swap ([§10.5](#105-responsive-presentation)). |
| Two symbol error codes | Stock addition reports `INVALID_STOCK_SYMBOL`; the Target Price path reports `INVALID_SYMBOL`. Both apply the same grammar. |
| Editable Target Price representability | A stored value below about `1e-18` cannot be shown as plain decimal text within the 20-character input; it falls back to exponent notation and is treated as unchanged on blur. No such value is known to exist. |
| No built-in authenticated local mode | `npm run preview` is unauthenticated without temporary synthetic test setup; real Access behaviour can only be verified after deployment ([§7.2](#72-authentication-and-user-identity)). |
| Allocation remainder | Rounding down leaves less than 1 € per participating stock unallocated (up to 999 € for 1,000 stocks), and everything when no stock has a usable distance ([§5.7](#57-investment-allocation)). |
| Research production verification is limited | Production ([§8.3](#83-research-storage-and-api-implemented-not-deployed)) was verified by a concise smoke test with one genuine review and the Cloudflare dashboard (TASK-058). Three things are unverified: the physical EU placement of the objects, billing (zero charges not independently confirmed) and behaviour at maximum capacity. The release is accepted for the single-user context only. |
| Research drafts are in memory | An unsaved review draft lives only in the page instance: a reload loses it. A draft with an unresolved save is kept while the page stays open, not across a reload; the retry key and payload are not persisted either, so a reload during an unknown save outcome ends the ability to retry that exact attempt (the user checks the current data instead). |
| Research history is not a snapshot | Pages are keyset-paginated and each carries the symbol's revision, but nothing isolates them from a concurrent write: a change stops pagination and the user reloads from the first page. The history lives in the open drawer only and is requested again when the drawer is reopened. The plan provenance (*Automatic* or *Manual*) of a historical review is derived only where the stored review proves it, and an explicitly cleared frequency cannot be told from one never set. |
| Research status loads per Watchlist view | Summaries are requested for the shown Watchlist only; a stock added in another browser tab appears after the next membership change or reload. Beyond 1,000 stocks (legacy documents) a stock is *Research not loaded*. |
| Local jurisdiction | `workerd` cannot emulate Durable Object jurisdictions, so local runs use the default namespace; EU placement is a documented platform guarantee, not something the tests prove. |
| Research budget exception | Storage-neutral and reducing corrections are admitted above the budget, and physical size does not shrink with logical content, so no hard physical ceiling is claimed for them ([ADR-016](docs/decisions/ADR-016-research-resource-boundaries.md)). |
| Research recovery not demonstrated at maximum capacity | The recovery gate ([ADR-017](docs/decisions/ADR-017-research-recovery-gate.md)) was demonstrated on the Cloudflare candidate only with a small synthetic dataset (TASK-056 B3: real time-based restore, restart and `ctx.id.name` in an EU object). Recovery at maximum Research capacity is unverified, including the effective Durable Object CPU ceiling on Free (TASK-077, deferred after 4.0.0 as a temporary risk acceptance for the single-user context). A recovery closes Research for every user (hold), and each epoch change makes every Research client reload once. A storage-Worker rollback or an epoch reversion during a recovery could skip the renewal of the restored object; the runbook forbids both ([recovery runbook](docs/operations/recovery.md#mandatory-safeguards)). |
| Safari keyboard activation | Manual verification in Safari on macOS showed intermittent button activation problems with an unknown cause (possibly an outdated Safari version; unverified). Firefox passed manually, and Playwright WebKit and Firefox passed the confirmation tests, but Playwright WebKit is not Safari. CI tests Chromium only. Investigation is deferred to TASK-057. |

---

## 16. Stock Research status

> **Status: in production since release 4.0.0** (deployed 2026-12-24, accepted 2026-12-25, TASK-058). The pure
> domain, the persistence infrastructure, the application services, the REST API and the user interface
> (status indicators, the detail drawer and the Research Overview) are implemented, tested locally and
> deployed.

**Implemented — pure domain** (`src/lib/shared/`, client-safe, with unit tests):

| Module | Responsibility |
| --- | --- |
| `fiscalPeriod.ts` | Fiscal period labels (`Q1`–`Q4`, `H1`, `H2`, `FY`), fiscal years 1900–2100, guards |
| `research.ts` | Domain types, field limits, capacity and pagination policy constants, typed results |
| `researchSchedule.ts` | Fiscal checkpoint scheduling (`nextAutomaticReviewPeriod`), override comparison, thesis-based frequency suggestion |
| `researchSummary.ts` | Review order, current-review and earnings-anchor selection, `deriveResearchSummary` |
| `researchLifecycle.ts` | `appendReview` and `editCurrentReview`: resolved frequency, explicit intent, override and snapshot rules |
| `researchValidation.ts` | Date, free-text, identity and draft validation |
| `researchDatePolicy.ts` | The O10b future-date rule (UTC today + 1 day), with an injected instant |
| `researchApi.ts` | Client-safe transport types of the Research REST API |
| `researchPreview.ts` | Non-authoritative previews that run the shared lifecycle over the detail's preview context |

These modules import no Svelte, SvelteKit, server module, storage, provider or clock. Review
identity and creation time are injected by the caller.

**Implemented — persistence infrastructure** (TASK-049): the private storage Worker, the SQLite schema,
the application-owned repository and its Durable Object adapter, the jurisdiction factory, the supervised
local workflow, the ordered deployment script and the integration tests, all described in
[§8.3](#83-research-storage-and-api-implemented-not-deployed). The storage Worker imports the pure
modules above, which are the only implementation of the lifecycle rules.

**Implemented — application services and REST API** (TASK-050): `ResearchQueryService`,
`ResearchMutationService`, `createResearchServices`, request parsing, DTO mapping, error mapping and the five
endpoints, described in [§7.5](#75-research-api) and specified in
[`docs/development/research-api.md`](docs/development/research-api.md). The future-date policy (O10b) is
implemented and accepted.

**Implemented — user interface, first part** (TASK-051): the per-stock status indicator and the detail
drawer to read, append and correct reviews, with the independent `ResearchWorkspace`, described in
[§10.6](#106-research-workspace-indicators-and-detail-drawer) and [§11.5](#115-research-status-and-saving-a-review).

**Implemented — Research Overview** (TASK-052): the Valuation / Research view switch, the status dashboard,
filtering and sorting, and the responsive Research Table and Cards, described in
[§10.6](#106-research-workspace-indicators-and-detail-drawer).

**Implemented — review history** (TASK-053): a read-only, lazily loaded and keyset-paginated history in the detail
drawer with explicit change handling, described in
[§10.6](#106-research-workspace-indicators-and-detail-drawer) (*Review history*).

**Demonstrated only on the candidate with a small dataset:** the Research recovery gate ([§8.3](#83-research-storage-and-api-implemented-not-deployed), [§15.4](#154-known-limitations)). The operational
procedures (deployment checklist with the private-exposure check, diagnostics, backup and recovery) are
written in [docs/operations/](docs/operations/deployment.md). The deployment procedure and the Valuation
backup were run in production for 4.0.0 (TASK-058). Research recovery and every restore were run only on
the temporary candidate environment (TASK-056 Phase B), never against production.
The accepted target design is in
[docs/architecture/research-target-architecture.md](docs/architecture/research-target-architecture.md);
its realized parts are described here and in the ADRs. Parts of it that are not described here are not
implemented. The running production system is the KV-based Valuation application described in §1–§15,
plus Research storage, the API, the drawer-based Research UI and the Research Overview.

---

## 17. Key decisions

| ADR | Decision | Status |
| --- | --- | --- |
| [ADR-001](docs/decisions/ADR-001-full-stack-sveltekit.md) | Full-stack SvelteKit, Svelte 5 and TypeScript in one codebase | Accepted |
| [ADR-002](docs/decisions/ADR-002-cloudflare-workers-runtime.md) | Cloudflare Workers runtime under a zero-cost constraint | Accepted |
| [ADR-003](docs/decisions/ADR-003-cloudflare-access-jwt-identity.md) | Cloudflare Access with server-verified JWT identity | Accepted |
| [ADR-004](docs/decisions/ADR-004-kv-per-user-documents.md) | Workers KV per-user documents for Valuation data | Accepted |
| [ADR-005](docs/decisions/ADR-005-provider-abstractions.md) | Application-owned market-data and exchange-rate abstractions | Accepted |
| [ADR-006](docs/decisions/ADR-006-server-owned-business-logic.md) | Server-owned business logic with client-safe shared rules | Accepted |
| [ADR-007](docs/decisions/ADR-007-equity-only-symbol-admission.md) | Equity-only admission with one canonical symbol grammar | Accepted |
| [ADR-008](docs/decisions/ADR-008-server-side-resource-boundaries.md) | Explicit server-side input and request-body bounds | Accepted |
| [ADR-009](docs/decisions/ADR-009-anomaly-only-diagnostics.md) | Anomaly-only structured diagnostics in Workers Logs | Accepted |
| [ADR-010](docs/decisions/ADR-010-per-instance-watchlist-workspace.md) | Per-instance reactive `WatchlistWorkspace` | Accepted |
| [ADR-011](docs/decisions/ADR-011-test-strategy.md) | Layered test strategy | Accepted |
| [ADR-012](docs/decisions/ADR-012-research-domain-model.md) | Research domain: user + canonical symbol identity and fiscal checkpoint scheduling | Accepted (pure domain implemented; used by the storage layer) |
| [ADR-013](docs/decisions/ADR-013-research-durable-object-storage.md) | Research storage: one SQLite-backed Durable Object per user in a separate Worker | Accepted (implemented; in production since 4.0.0) |
| [ADR-014](docs/decisions/ADR-014-research-eu-jurisdiction.md) | EU jurisdiction for Research Durable Objects | Accepted (in production with `"eu"`; physical placement unverified) |
| [ADR-015](docs/decisions/ADR-015-research-revision-and-idempotency.md) | Research transactional revision and idempotency control | Accepted (implemented in the storage layer; transported by the REST API; handled by the Research client) |
| [ADR-016](docs/decisions/ADR-016-research-resource-boundaries.md) | Research capacity, storage budget and request-size boundaries | Accepted (capacity and budget enforced in the storage layer; 8 KiB request limit implemented) |
| [ADR-017](docs/decisions/ADR-017-research-recovery-gate.md) | Research recovery gate: configuration-driven, inside the storage object | Accepted (in production since 4.0.0; recovery demonstrated only on the Cloudflare candidate with a small dataset) |
| [ADR-018](docs/decisions/ADR-018-automated-production-delivery.md) | Automated production delivery through GitHub Actions after a merge into `main` | Accepted (implemented and enabled) |

The full index, decision statuses and the Research decision register (O1–O17) are in
[docs/decisions/README.md](docs/decisions/README.md).
