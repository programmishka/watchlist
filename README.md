# Watchlist

[![CI](https://github.com/programmishka/watchlist/actions/workflows/ci.yml/badge.svg?branch=develop)](https://github.com/programmishka/watchlist/actions/workflows/ci.yml)

Watchlist helps an investor manage **savings plans for an existing portfolio of individual
stocks**. You record your own **Target Price** for each stock. The application compares it with
the current market price and distributes your next savings amount across a Watchlist according to
how close each stock trades to, or how far below, your valuation.

The same view also supports **individual investment decisions**: current prices, Target Prices and
the resulting distances show at a glance which stocks currently trade closest to your own
valuation.

Watchlist is advisory. It does not place orders, track transactions or store allocation results.

## How it works

```text
current market price + your Target Price
        → Distance to Target       = price / Target Price − 1
        → Investment Factor        = 1 / (1 + distance)
        → share of savings amount  = floor(factor / Σ factors × savings), in whole euros
```

Stocks trading at or below their Target Price receive a larger share, and stocks far above it a
smaller one. A stock without a usable price or Target Price receives nothing and does not block
the others. A stock exactly at its Target Price takes part normally. Amounts are rounded down to
whole euros, and the remainder stays unallocated. The exact rules are in
[ARCHITECTURE.md §5](ARCHITECTURE.md#5-domain-model-and-business-rules).

## Features

- Multiple Watchlists per user (up to 50), with the last active one remembered.
- Equity-only stock admission: symbols are normalized (`aapl` → `AAPL`), syntax-checked and accepted
  only if the market-data provider recognizes them as equities (no ETFs, funds, options, …).
- Target Prices per user and symbol, shared across Watchlists and kept when a stock is removed,
  until you clear one by emptying its field (up to 5,000 stored Target Prices per user).
- Current price, trading currency, dividend yield and market capitalization in billions of USD.
  Unavailable values are shown as `—`, including a dividend yield that is missing or that the
  provider reports as zero (it cannot tell "no dividend" from "no data").
- On-demand savings allocation over the whole active Watchlist.
- Filtering by company name, and sorting by symbol, name, market cap, price, currency, dividend
  yield, Target Price and distance (Savings Amount is not sortable).
- Responsive layout: a comparison table on wide screens and stock cards on smaller ones.
- Per-user data isolation using identities verified from Cloudflare Access.

**Under development:** _Stock Research_ (documented fundamental reviews, thesis status and fiscal
review scheduling). Implemented locally and **not deployed**: a Research status marker for every stock
in the Table and Cards, and a detail drawer to read, add and correct reviews with a pre-save preview of
the next review period, and a Research Overview of the active Watchlist (a Valuation / Research view
switch, a status dashboard, filtering and sorting), and a read-only, paginated review history in the
same drawer. See the [roadmap](docs/ROADMAP.md).

## Technology

| Technology                            | Why                                                                                                  |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| **SvelteKit 3, Svelte 5, TypeScript** | One codebase for the browser UI and the JSON API; fine-grained reactivity for filtering and sorting. |
| **Cloudflare Workers**                | Serverless, request-driven hosting that fits a zero-cost target.                                     |
| **Cloudflare Access**                 | Email One-Time PIN login with no passwords in the app; the Worker verifies the Access JWT itself.    |
| **Cloudflare Workers KV**             | Two small JSON documents per user (Watchlists, Target Prices); no database service to operate.       |
| **Yahoo Finance** (`yahoo-finance2`)  | Current quotes and equity detection, isolated behind a replaceable `MarketDataProvider`.             |
| **Frankfurter**                       | Exchange rates for USD market-cap conversion, behind an `ExchangeRateProvider`.                      |
| **Vitest** and **Playwright**         | Deterministic unit tests, and browser tests with the API mocked, so tests never need cloud services. |
| Native CSS                            | Grid, Flexbox and custom properties; no UI framework.                                                |

## Architecture at a glance

```text
Browser ──HTTPS──▶ Cloudflare Access ──JWT──▶ Worker (SvelteKit)
                                               ├─ UI: page → WatchlistWorkspace → API client
                                               ├─ API routes → application services → pure domain functions
                                               ├─ repositories ──▶ Workers KV (per-user documents)
                                               └─ provider adapters ──▶ Yahoo Finance, Frankfurter
```

Business rules are authoritative on the server, and all investment calculations run only there.
Small pure validation rules (such as the symbol grammar and input limits) are shared with the
browser for early feedback; the server still checks everything itself. The browser handles
presentation, filtering and sorting. Details are in [ARCHITECTURE.md](ARCHITECTURE.md).

## How this project was built

Watchlist is also an exploration of **agent-assisted software engineering**. A human Product Owner
defined requirements and made every product and architecture decision. An AI architecture agent
helped design the system and wrote narrowly scoped task specifications. An AI implementation agent
(Claude Code) implemented and verified one task at a time and marked it done when its acceptance
criteria and checks passed. The Product Owner then reviewed the completion report and accepted it
or requested a follow-up before the next task started. Git history and production deployments
stayed under human control. The full model,
including what kinds of evidence it produces, is described in
[docs/development/agent-collaboration.md](docs/development/agent-collaboration.md), and every task
specification is kept in [docs/tasks/](docs/tasks/).

## Getting started

Requires Node.js (current LTS or newer) and npm. No Cloudflare account is needed locally.

```sh
npm install
npm run dev
```

`npm run dev` signs every request in as a fixed local development user and uses local, emulated KV
storage. Market data is fetched live from Yahoo Finance and Frankfurter. It also starts the private
Research storage Worker next to the app and stops both together; `npm run dev:valuation` runs the
app alone when Research is not needed.

## Verification

```sh
npm run test              # unit and application tests (Vitest)
npm run test:coverage     # the same unit tests with a coverage report
npm run test:integration  # Research storage tests on real workerd and SQLite (Vitest)
npm run test:e2e          # browser tests (Playwright; first run: npx playwright install chromium)
npm run check             # type and Svelte checks
npm run lint              # Prettier and ESLint
npm run build             # production build
```

More commands and local runtime modes are in the
[development guide](docs/development/development-guide.md).

Changes are verified in two stages. During development, the affected tests run locally together
with `check`, `lint` and `build`. GitHub Actions then runs the complete suite in isolated jobs for
every pull request into, and push to, `develop` and `main`: static analysis, unit tests with
coverage, storage integration, browser tests, the build, a dependency audit, a dependency review for
pull requests, and an aggregate gate. A pull request is merged only when every job passes. CI only
verifies: it never deploys and needs no secrets or Cloudflare credentials. GitHub's native security
features (Dependabot, secret scanning, CodeQL) complement it.
See the [development and pull request workflow](docs/development/development-guide.md#development-and-pull-request-workflow)
and [Continuous integration](docs/development/development-guide.md#continuous-integration).

## Documentation

| Document                                                                    | Contents                                                        |
| --------------------------------------------------------------------------- | --------------------------------------------------------------- |
| [ARCHITECTURE.md](ARCHITECTURE.md)                                          | The implemented architecture, its rationale and its limitations |
| [docs/decisions/](docs/decisions/README.md)                                 | Architecture Decision Records and decision register             |
| [docs/ROADMAP.md](docs/ROADMAP.md)                                          | Completed foundations, planned work, open decisions             |
| [Research target design](docs/architecture/research-target-architecture.md) | Accepted design for Stock Research (partly implemented)         |
| [docs/development/](docs/development/development-guide.md)                  | Development guide                                               |
| [docs/operations/](docs/operations/deployment.md)                           | Deployment, smoke test and diagnostics                          |
| [docs/README.md](docs/README.md)                                            | Full documentation map, including historical evidence           |

## License

See [LICENSE](LICENSE).
