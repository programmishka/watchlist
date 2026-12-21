# TASK-074 — Market Data Provider Resilience

**Status:** Done  
**Related finding:** SDI-07 (TASK-055); TASK-056 Phase A  
**Prerequisites:** TASK-073 local implementation; current develop baseline. Verify and report outstanding CI/acceptance rather than assuming it.  
**Next:** TASK-056 Phase B (separate authorization).

## 1. Objective

Make market-data retrieval bounded and predictable for large Watchlists and provider failures while preserving the existing Valuation and Research architecture. Prefer native capabilities and minimal changes. Do not claim production readiness from local measurements alone.

## 2. Baseline and evidence

Read CLAUDE.md, ARCHITECTURE.md, the security audit, TASK-056, relevant ADRs, provider adapters and tests. Verify the actual installed yahoo-finance2 version and its supported request options. TASK-056 reported a single quote request for up to 1,000 symbols, approximately 9 KB for typical symbols and 23 KB for maximum-length symbols, no explicit timeouts or retries, and an unverified 10 ms Free-plan CPU budget. Treat these as reported observations, not verified platform guarantees. Confirm the exact current call graph, including symbol resolution, FX and any library-internal retries or authentication requests.

## 3. Analysis and implementation gate

Check official Cloudflare limits and provider/library documentation. Distinguish inbound URL limits from outbound fetch limits, CPU time from elapsed time, and logical provider calls from actual network subrequests. Measure encoded request sizes using synthetic symbols, including separators and escaping. Establish the baseline for empty, small and maximum-size Watchlists. Do not make live Yahoo requests without separate approval.

Propose and justify a batch-size limit, encoded URL budget, concurrency limit, per-request timeout and overall composition deadline. Use conservative bounds where documentation is absent and label assumptions. If the existing architecture cannot support these bounds without material contract changes, additional infrastructure, a paid plan or reduced supported capacity, stop and request approval. Otherwise implement the narrow solution below and report the chosen values and rationale.

## 4. Bounded market-data retrieval

- Keep the existing provider interface where practical; place Yahoo-specific batching and transport handling at the provider boundary.
- Preserve the existing maximum of 1,000 stocks per Watchlist and legacy-data handling; never silently truncate symbols.
- Partition requests deterministically using both symbol count and actual encoded URL size, accounting for fixed overhead. Preserve existing deduplication and symbol identity semantics. Handle a single symbol that cannot fit safely without looping or issuing an oversized request.
- Keep small Watchlists on the existing single-batch path when possible; empty Watchlists must not trigger provider requests.
- Bound parallel requests and total request fan-out, including FX and library-internal requests where controllable. Do not use unbounded Promise.all over batches. Quantify worst-case calls and compare with applicable Free-plan limits. Do not introduce global rate-limit infrastructure or claim an account-wide rate guarantee from per-request bounds.
- Use supported cancellation/timeout mechanisms (e.g. AbortSignal where supported). Verify that timeouts cancel actual transport work rather than merely abandoning a promise. Apply a bounded overall deadline so sequential batches cannot multiply latency without limit. Stop launching work after the deadline; preserve completed results.
- No automatic retries, backoff framework, circuit breaker, new cache or additional provider. Verify whether the library itself retries; report any uncontrollable behaviour.

## 5. Partial failure and financial integrity

Preserve successful batches when another batch fails, times out or returns incomplete data. Merge results by the existing symbol identity, never by response position. Handle missing, duplicate, unexpected and out-of-order results according to existing contracts; never attribute data to the wrong symbol. Preserve the existing distinction between unavailable values and confirmed zero (TASK-060), existing FX semantics, Target Prices, Distance and Savings Amount rules. Do not fabricate financial values, substitute stale values silently, or modify allocation formulas. Use existing warnings and diagnostics; if current contracts cannot express a failure honestly, stop for a decision before changing them. Preserve current behaviour for total provider failure and symbol admission unless an identified defect requires explicit approval.

## 6. Resource and operational assessment

Measure representative and worst-case synthetic compositions, including mixed currencies, maximum-length symbols, partial failures and legacy over-limit data. Record request counts, encoded sizes, maximum concurrent calls, elapsed time and local CPU measurements where available. Do not equate local CPU measurements with Cloudflare billing or the Free-plan CPU limit. Identify what must be measured remotely under TASK-056 Phase B. Provide a bounded remote experiment proposal with request budget, stop conditions and expected cost; no remote execution in this task.

## 7. Regression tests

Use existing test conventions and deterministic fake transport, deferred promises or controlled clocks. Cover:

- Empty/single/small Watchlists, exact batch boundaries and 1,000 symbols; maximum encoded URL length and oversized single-symbol handling.
- No dropped or duplicated symbols, response ordering and identity, mixed currencies, and no unnecessary FX calls.
- Concurrency and total-call bounds, timeout cancellation, overall deadline and no new work after expiry.
- Partial and total failures, missing or malformed quotes, out-of-order completion, and preservation of successful data.
- Existing unavailable/zero semantics, Target Prices, allocation, symbol admission and user isolation.
- Negative controls demonstrating that the new tests detect an unbounded or incorrectly merged implementation where practical.

No arbitrary sleeps, increased test retries/timeouts or weakened assertions. Do not add a generic test framework.

## 8. Verification policy

Run targeted provider, application, domain and affected route/client tests; run targeted E2E only where observable behaviour changes. Run npm run check, npm run lint, npm run build and npm audit --audit-level=high. Run storage integration only if an affected contract warrants it. Preserve failure logs/traces before reruns. Delegate complete regression, coverage, CodeQL and CI Gate to GitHub CI. Report local checks separately from pending CI; no repeated full local suites.

## 9. Documentation

Update existing ARCHITECTURE.md provider and resource-limit sections, relevant operational diagnostics/development guidance, the SDI-07 audit entry (append remediation evidence without rewriting original findings), ROADMAP.md and this task record. Record actual bounds, timeout semantics, partial-failure behaviour, costs and limitations. Keep documentation concise and avoid a new standalone guide or ADR unless a genuinely new architectural decision requires approval.

Carry forward TASK-056 Phase B remote resource measurements and all TASK-073 recovery/deployment requirements unchanged. Do not mark SDI-07 fully resolved if platform compatibility remains unverified.

## 10. Acceptance criteria

1. Provider requests are bounded by justified size, concurrency and deadline rules; no silent truncation.
2. Existing small-Watchlist behaviour and financial semantics remain intact.
3. Successful results survive partial failures; no fabricated data or symbol misattribution.
4. No unnecessary provider calls, uncontrolled new retries or new infrastructure.
5. Deterministic regression tests and required local checks pass.
6. Worst-case resource estimates and remote verification gaps are explicitly documented.
7. Any unresolved capacity or contract issue is escalated to the Product Owner rather than silently accepted.

## 11. Scope and completion

No new dependencies, paid services, storage schemas, Research changes, CI weakening, Cloudflare/GitHub settings changes, production data access, deployments or live provider load testing. No Git-state changes (including stash, staging, commits, pushes or merges). Work on the Product Owner's existing TASK-074 branch. Mark Done only for actual local technical completion; acceptance and CI are separate. If blocked, retain Ready and report decisions needed. Include changed files, selected limits, measurements, tests, deviations, residual risks and proposed remote verification in the completion record. Stop before TASK-056 Phase B, TASK-057 and TASK-065.

## 12. Completion record

**State (2026-12-21):** local technical completion. Implementation and the required local checks
passed; GitHub CI and Product Owner acceptance are pending. Nothing remote was read, created or changed;
no live Yahoo or Frankfurter request was made; no production data was accessed. SDI-07 is **not**
resolved: platform and provider compatibility remain unverified (TASK-056 Phase B).

### Prerequisites checked

- TASK-073: `Done` locally per its record; its GitHub CI and Product Owner acceptance are still pending
  (ROADMAP). Not re-verified here; every TASK-073 recovery and deployment requirement is unchanged.
- Branch `feature/074-Market-Data-Provider-Resilience`, clean at start (head `213bd76`).

### Baseline (before the change)

- Call graph: `WatchlistQueryService.getWatchlist` → `YahooFinanceAdapter.getQuotes` (one
  `yahoo-finance2` `quote(symbols[])` call for the whole Watchlist) → optionally
  `FrankfurterAdapter.getRatesToUsd` (one `fetch`). `InvestmentAllocationService`, add-stock and
  remove-stock compose through the same path; add-stock calls `resolveSymbol` first, a Target Price save
  calls `getQuote`. No timeout or retry anywhere.
- `yahoo-finance2` **4.0.2** (installed, `node_modules/yahoo-finance2/package.json`), read from source:
  - `quote(query, queryOptions, moduleOptions)` joins symbols with `,` and encodes the query with
    `URLSearchParams` (`,` → `%2C`); URL `https://query2.finance.yahoo.com/v7/finance/quote?symbols=…&crumb=…`.
  - `moduleOptions.fetchOptions` is spread into the `RequestInit` of every `fetch` of the call, including
    the cookie page (`finance.yahoo.com/quote/AAPL`), `query1…/v1/test/getcrumb` and the EU consent chain
    (capped at 5 redirect levels). This is the supported cancellation path.
  - A per-instance queue (concurrency 4, interval 0; its `timeout` option is unused) and a module-level
    cookie jar shared by all instances in an isolate; the crumb promise is shared between concurrent calls.
  - **No retry** anywhere in the library. Schema validation runs on the whole response, so one invalid
    quote fails its request. On a non-OK status it calls `console.error(url)`.
- Encoded URL of one batch (measured with the library's encoding and an 11-character synthetic crumb): 1
  symbol 80 B, 25 typical 273 B, 200 typical 1,837 B, 1,000 typical 9,037 B, 1,000 × 20 characters
  23,073 B (TASK-056 measured 8,966 B and 23,076 B with its symbols and crumb).

### Platform and library documentation (checked 2026-12-21)

[Workers limits](https://developers.cloudflare.com/workers/platform/limits/): Free plan 50 subrequests
per invocation (every request in a redirect chain counts; KV calls count), 10 ms CPU per HTTP request,
waiting on network I/O does not count as CPU, no hard duration limit for HTTP requests and no set limit on
an individual subrequest, 6 connections simultaneously waiting for response headers (a seventh is queued,
not failed). URL size 16 KB in the request/response table, **without** stating whether it applies to
outbound requests. [Request](https://developers.cloudflare.com/workers/runtime-apis/request/): the
`signal` option cancels the request when its `AbortController` aborts. Yahoo documents nothing (unofficial
endpoint): no batch size, URL limit or rate limit; none is invented here.

### Selected bounds and rationale

| Bound | Value | Rationale (assumptions labelled) |
| --- | --- | --- |
| Symbols per request | 200 | Keeps lists up to 200 on the single-request path; 1,000 stocks → 5 requests (the TASK-056 proposal). |
| Encoded URL | 8,000 B incl. fixed part (59 B) and crumb reserve (`&crumb=` + 64) | *Assumption:* Yahoo's front end accepts at least the common 8 KiB request-line default; half of Cloudflare's 16 KB. Max measured 4,678 B. |
| Concurrency | first request alone, then 2 | Below 6 waiting connections and the library's queue of 4; the first request establishes the cookie and crumb and detects a total outage with one attempt. |
| Requests per call | 10 | 1,000-stock limit needs 5; legacy lists up to 2,000 distinct symbols; beyond that `failed`. |
| Per-call timeout | 5 s | *Assumption:* far above typical quote latency; covers that call's cookie/crumb requests. |
| `getQuotes` deadline | 10 s | Bounds the sequential waves; no start after expiry; in-flight requests cancelled. |
| Frankfurter timeout | 5 s | Same reasoning; total provider wait ≤ 15 s per composition. |

The bounds fit the existing architecture: no contract break, infrastructure, paid plan or reduced
capacity was needed (§3 gate passed). The existing 1,000-stock limit and legacy-data handling are
unchanged.

### Implementation

- `MarketDataProvider.ts`: optional `failed?: string[]` on `MarketDataBatchResult` (subset of `missing`,
  data unknown rather than absent). Other methods unchanged.
- `YahooFinanceAdapter.ts`: `YAHOO_REQUEST_BOUNDS`; pure `partitionSymbols` (dedup in first-occurrence
  order, count and exact encoded-size budget, oversized symbols never sent); `getQuotes` runs the first
  request alone (failure → `MarketDataProviderError`, as before), then a bounded worker pool (no
  `Promise.all` over batches) until the deadline; merge by request index, attribution by requested symbol
  only; non-list response = failed request. `getQuote` and `resolveSymbol` get the per-call timeout.
  `toYahooQuoteClient` adapts the library instance (TypeScript overload assignability only).
- `provider-timeout/providerTimeout.ts` (new, provider-neutral, shared by both adapters):
  `runWithTimeout`, `startDeadline`, `untilAborted`, `ProviderTimeoutError` (`name: 'TimeoutError'`).
- `FrankfurterAdapter.ts`: signal passed to `fetch`, 5 s timeout over headers and body.
- `WatchlistQueryService.ts` / `WatchlistView.ts` / `apiWarnings.ts`: internal warning
  `market-data-incomplete` when `failed` is non-empty, mapped to the **existing**
  `MARKET_DATA_UNAVAILABLE` code and message; per-symbol diagnostic reason `provider_request_failed`.
- `InvestmentAllocationService.ts`: refuses (`MarketDataProviderError` → existing `503`) when the view
  is marked incomplete.
- `DiagnosticLogger.ts`: event `market_data_request_skipped` (warn) and numeric field `symbolCount`.
- No new dependency, storage schema, Research change, client change or CI change.

### Partial-failure and financial semantics

| Case | Result |
| --- | --- |
| Empty Watchlist | No provider call (unchanged). |
| ≤ 200 symbols | One request, as before; its failure or timeout → `503`. |
| First of several requests fails/times out | `503 MARKET_DATA_UNAVAILABLE`, no further request (total-failure behaviour unchanged). |
| A later request fails, times out or is not started | Successful requests kept; failed symbols' rows stay with unavailable values (no fabricated, stale or substituted value), Target Prices unchanged; warning `MARKET_DATA_UNAVAILABLE`; allocation refused with `503`. |
| Provider omits a symbol / oversized legacy symbol | `missing` only, no warning, factor 0 in allocation (unchanged semantics). |
| Duplicate, unexpected, foreign-request, malformed entries | Ignored unless the symbol was requested in that request; duplicates of a requested symbol pass through as before (composition keeps the last). |
| FX | Only currencies of retrieved quotes; USD-only and failed-only need no FX call; FX timeout → existing `FX_PROVIDER_UNAVAILABLE`. |

TASK-060 (unavailable vs. confirmed zero), distance, savings, allocation formulas, symbol admission and
user isolation are unchanged and covered by the tests below.

### Measurements (local, synthetic, not Cloudflare billing)

Temporary spec (deleted): real `yahoo-finance2`, adapters and composition; a fake `fetch` imitating
cookie, crumb, quote and Frankfurter endpoints with 1 ms latency; synthetic quotes with about 20 fields;
Node 26.8.1 on the development machine. Cold = new cookie jar.

| Case | Yahoo fetches (cold) | Quote requests | Max in flight | Max URL B | FX | Warm Yahoo | Outcome | Allocation | CPU ms (cold/warm) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- | --- |
| Empty | 0 | 0 | 0 | 0 | 0 | 0 | ok | ok | 0 / 0 |
| 1 symbol | 3 | 1 | 1 | 83 | 1 | 1 | ok | ok | 1.6 / 0.8 |
| 25 typical | 3 | 1 | 1 | 256 | 1 | 1 | ok | ok | 3.6 / 1.6 |
| 200 typical | 3 | 1 | 1 | 1,670 | 1 | 1 | ok | ok | 18.5 / 13.3 |
| 201 typical | 4 | 2 | 1 | 1,670 | 1 | 2 | ok | ok | 7.8 / 7.3 |
| 1,000 typical, 5 currencies | 7 | 5 | 2 | 1,708 | 1 | 5 | ok | ok | 33.7 / 33.2 |
| 1,000 × 20 characters | 7 | 5 | 2 | 4,678 | 1 | 5 | ok | ok | 35.8 / 30.6 |
| 1,000, third request fails | 7 | 5 | 2 | 1,708 | 1 | 5 | ok + warning | `503` | 25.1 / 25.3 |
| 1,000, first request fails | 3 | 1 | 1 | 1,670 | 0 | 1 | `503` | `503` | 1.7 / 0.6 |
| Legacy 2,050 | 12 | 10 | 2 | 1,908 | 1 | 10 | ok + warning (50 failed) | `503` | 62.2 / 62.0 |

CPU comparison for 1,000 symbols (three alternating runs): bounded 31.6–37 ms, previous single-request
shape 30.1–35.9 ms, composition without the library 0.9–3.4 ms; the fake server and JSON parsing account
for about 2 ms in steady state; disabling the library's result validation did not change the cost
(≈ 27 ms both). **Batching adds no material CPU; the ~25–30 ms are `yahoo-finance2`'s own response
handling.** Elapsed time with the fake 1 ms latency was 1–62 ms; real latency is unknown. Subrequests
stay at 3–12 Yahoo plus ≤ 1 FX plus 2 KV per composition (≤ 50). Deadline behaviour was measured with fake
timers in the tests (requests answering at 4.9 s and 9.7 s, deadline at 10 s: completed kept, 2 cancelled,
2 never started).

### Tests

New or extended (all deterministic: fake clients, deferred promises, fake timers; no network):

- `market-data/YahooFinanceAdapter.batching.spec.ts` (28): partitioning (single, 200/201 boundary, 1,000,
  1,000 × 20 characters, escaping and separators, exact byte fill, oversized symbol, determinism); empty,
  single, small; duplicates; 1,000 symbols with the concurrency profile and out-of-order completion;
  request cap 2,050; oversized-only; first-request failure; later failure; malformed response; foreign,
  unexpected and malformed entries; result order; timeouts (signal aborted, transport ignoring the signal,
  `getQuote`, `resolveSymbol`); deadline (completed kept, in-flight cancelled, nothing started later, no
  timers left); **negative controls** (an unbounded `Promise.all` and a positional-merge implementation are
  detected).
- `market-data/yahooFinanceTransport.spec.ts` (6): the real `yahoo-finance2` 4.0.2 with a fake `fetch`:
  5 quote requests within the budget plus cookie and crumb, warm reuse, the signal reaches cookie, crumb
  and quote fetches, a timeout aborts the actual fetch, no library retry (and the `console.error` URL
  leak), partial failure.
- `provider-timeout/providerTimeout.spec.ts` (5), `FrankfurterAdapter.spec.ts` (+4 timeout),
  `WatchlistQueryService.spec.ts` (+3), `InvestmentAllocationService.spec.ts` (+1), `watchlistDto.spec.ts`
  (+1), `watchlist/marketDataResilience.spec.ts` (5: 1,000 mixed currencies attributed by symbol with
  distance and TASK-060 yield, partial failure through the DTO, allocation refusal mapped to `503`, total
  failure, user isolation).
- Updated (signature only, not weakened): three assertions in `YahooFinanceAdapter.spec.ts` (options
  argument, `failed: []`, `symbolCount`).
- Mutation check (temporary, reverted from a backup copy): removing the concurrency bound failed 3 tests;
  removing the per-request identity filter failed 1.
- E2E `tests/e2e/ui-polish.spec.ts` (+1, both projects): warning shown as `role="status"`, rows kept with
  `—`, allocation `503` shown as an alert.

### Local verification

| Check | Result |
| --- | --- |
| Affected unit/application tests (`src/lib/server/{market-data,exchange-rates,watchlist,investment-allocation,api,target-price,diagnostics,composition,provider-timeout}`) | 27 files, 601 tests passed (all of `src/lib/server` earlier: 43 files, 928 passed) |
| Targeted E2E (`ui-polish.spec.ts -g "partially retrieved"`) | 2 passed (desktop, mobile). The first run failed 2/2 because the new test used a fixture without a Distance (`AAPL_STOCK`); classified as a defect in the new test, fixed by using `SAP_DE_STOCK`; no product change |
| `npm run check` | 0 errors, 0 warnings |
| `npm run lint` | exit 0 |
| `npm run build` | exit 0 |
| `npm audit --audit-level=high` | exit 0, 0 vulnerabilities |
| Storage integration | Not run: no persistence, Durable Object or storage contract changed |

**Pending in GitHub CI:** full unit suite with coverage, storage integration, full browser suite, build
verification, dependency audit and review, CodeQL and the CI Gate.

### Escalations and decisions for the Product Owner

1. **Partial-failure contract (decision requested; approved 2026-12-21, see below).** The composed Watchlist
   reuses the existing `MARKET_DATA_UNAVAILABLE` warning; the allocation response has no warning field,
   so allocation is refused (`503`) when data is incomplete rather than silently redistributing savings.
   Alternatives needing a contract change: allow allocation with a new warning, or a distinct warning code
   for partial data.
2. **CPU of large compositions (capacity risk, pre-existing).** Locally 25–35 ms per 1,000 stocks inside
   `yahoo-finance2`, against the documented 10 ms Free limit; real quotes have more fields. Not caused or
   solvable by batching. Needs the Phase B measurement; options afterwards: accept (if Workers CPU is
   lower), reduce the supported Watchlist size, or a separate task evaluating the library's `fields` query
   option or a smaller response path. Nothing changed here.
3. **Library log leak (pre-existing).** On a non-OK Yahoo status `yahoo-finance2` prints the full URL,
   including symbols and the crumb, with `console.error` into Workers Logs. The crumb is session material
   per CLAUDE.md; not controllable without changing the library. Consider with O-LOG.
4. **Shared crumb request.** Concurrent requests in one isolate share the library's in-flight crumb
   request, which carries the first caller's signal: if that caller times out, the others' first request
   fails too (bounded by their own timeout; no hang). Accepted as library behaviour, reported only.
5. **Rate.** The bounds are per request; there is no account-wide rate limit or guarantee, and none is
   claimed.

### Product Owner decisions (2026-12-21)

- **Allocation over partial data: approved as implemented.** Investment allocation fails with the
  existing `503` when market-data retrieval is partially unsuccessful (failed requests or the deadline);
  savings are never redistributed over incomplete provider results. The existing financial eligibility
  rules for individual missing values are unchanged.
- **Watchlist size:** the 1,000-stock limit stays, pending the Cloudflare CPU measurement in TASK-056
  Phase B.
- **Crumb logging (item 3):** carried forward. Native `yahoo-finance2` logger configuration and Cloudflare
  logging options are to be investigated during operational verification (TASK-056 Phase B). Note: the
  transport test configures a silent library `logger` and the URL with the crumb is still printed, so the
  print appears to bypass that option; this is not yet investigated further.
- **SDI-07** stays open until the remote verification succeeds.
- Items 4 and 5 remain reported only. No further application changes were made after these decisions.

### Proposed remote verification (TASK-056 Phase B; not executed, each step separately approved)

- **Environment:** the isolated candidate environment of TASK-056 Phase B, synthetic user, a synthetic
  Watchlists document of public, real exchange-listed tickers (1,000, 200 and 25 symbols, mixed
  currencies) written with **one** `wrangler kv key put` (1 KV write; adding 1,000 stocks through the API
  would cost 1,000 writes, the whole Free daily allowance, and 1,000 admission calls).
- **Runs:** each Watchlist composed once cold (first request after deployment) and once warm, then one
  allocation for the 1,000 list: about 7 Worker requests.
- **Request budget:** ≤ 40 Yahoo requests in total (≤ 5 quote + ≤ 2 bootstrap per composition; consent
  chain stops the run if observed), ≤ 7 Frankfurter requests, ≤ 20 KV reads, 1–3 KV writes. Expected cost
  within Free-plan quotas; no paid feature.
- **Read from invocation logs:** status, outcome (especially `exceededCpu`), CPU time, wall time,
  subrequest count; application events `market_data_provider_failure`/`market_data_request_skipped`.
- **Stop conditions:** any `429`/`403` or other non-OK Yahoo response, any CPU-limit outcome, any
  consent redirect, any unexpected cost: stop, do not repeat, report.
- **Cleanup:** delete the synthetic document (separate approval) after recording the evidence.

### Changed files

`src/lib/server/market-data/{MarketDataProvider,YahooFinanceAdapter}.ts`,
`src/lib/server/provider-timeout/providerTimeout.ts` (new),
`src/lib/server/exchange-rates/FrankfurterAdapter.ts`, `src/lib/server/watchlist/{WatchlistQueryService,WatchlistView}.ts`,
`src/lib/server/investment-allocation/InvestmentAllocationService.ts`, `src/lib/server/api/apiWarnings.ts`,
`src/lib/server/diagnostics/DiagnosticLogger.ts`; tests as listed above; documentation:
`ARCHITECTURE.md` (§6.5, §7.4, §5.7, §9.1–§9.3, §11.1, §11.4, §13.2, §15.3, §15.4),
`docs/operations/diagnostics.md`, the SDI-07 entry of
`docs/architecture/security-and-data-integrity-audit.md` (later note appended), `docs/ROADMAP.md`, this
record. No development-guide change was needed.

### Deviations and residual risks

- The diagnostic vocabulary grew by one event and one field (allowlisted counts, no symbols in batch
  events).
- `failed` is optional on the provider contract so existing fakes stay valid; a future multi-request
  provider must set it to report partial failure.
- Residual: Yahoo acceptance of the bounds, Free-plan CPU, consent amplification and `workerd` timer and
  abort behaviour on Cloudflare are unverified; SDI-07 stays a gate.
