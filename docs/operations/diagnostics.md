# Production diagnostics

The application logs structured **anomaly diagnostics**, never every successful request, for cases
where an optional Watchlist value (market cap, price, currency, FX conversion) becomes unavailable,
a provider fails, or Research storage fails. A reported `—` in the UI can then be traced to its
cause. The event design and the sensitive-data rules are in
[`ARCHITECTURE.md` §13.2](../../ARCHITECTURE.md#132-diagnostics).

No external logging service, monitoring service or health endpoint is used. Cloudflare Workers
captures `console.warn`/`console.error` output in **Workers Logs**, enabled by
`observability.enabled: true` in both `wrangler.jsonc` files (application and storage Worker).

## Inspecting logs

**Cloudflare dashboard:** Workers & Pages → select the Worker → **Observability** tab (Workers Logs
and Live Logs). Research storage failures are logged by the **storage Worker**
(`watchlist-research-store`), the application's view of them by `watchlist`.

**`wrangler tail`** (real-time, from the project directory):

```sh
npx wrangler tail                                          # application
npx wrangler tail -c src/research-store/wrangler.jsonc     # storage Worker
```

This streams structured events as JSON. You can filter with `jq`, for example:

```sh
npx wrangler tail | jq 'select(.logs[]?.message[]? | tostring | contains("2330.TW"))'
```

**Automated delivery evidence.** Each *Production Delivery* run (GitHub Actions) writes its result
to the run's job summary: decision and risk class, the preflight table, deployed version IDs and
times, smoke-test results, and the checks that were skipped or unavailable. A failed run notifies by
GitHub's normal workflow notification. The summary contains no hostname, token, Secret value, user
identifier or production data. After every delivery (each one deploys the storage Worker), check this
Worker's logs for gate failures (below), because the smoke tests cannot reach Research
([deployment](deployment.md#smoke-tests)).

## Reproducing a reported symbol issue

1. Open Workers Logs or start `npx wrangler tail`.
2. Load the affected Watchlist in the application (or ask the reporting user to do so).
3. Filter the log stream for the symbol, for example `2330.TW`.
4. Inspect the event:

| Event | Cause |
| --- | --- |
| `market_data_incomplete` | The provider returned no quote (`provider_quote_missing`), the stock's batch request failed or ran out of time (`provider_request_failed`), or the quote omitted `price`, `marketCap` or `currency` (`provider_field_missing`, see `missingFields`) |
| `market_cap_conversion_unavailable` | No FX rate (`fx_rate_missing`) or an invalid rate (`invalid_exchange_rate`) |
| `market_data_composition_anomaly` | All inputs were present but the result was non-finite (application issue) |
| `market_data_provider_failure` | The Yahoo client failed (outage, network, rate limiting, unexpected response) or timed out (`errorCategory: TimeoutError`, message names the 5 s request timeout or the 10 s batch deadline); `getQuotes` events carry the request's `symbolCount` |
| `market_data_request_skipped` | Symbols were not requested: `symbol_exceeds_url_budget` (a legacy symbol too long for any request), `request_budget_exhausted` (more than 2,000 distinct symbols) or `deadline_exceeded`; `symbolCount` only |
| `fx_provider_failure` | The Frankfurter request or response failed |

## Health signals and troubleshooting

What to look for, and where. "Application event" means a field the application logs (allowlisted);
"invocation log" means the platform's per-request record (below).

| Symptom | Signal | Likely cause and next step |
| --- | --- | --- |
| Everyone sees "Authentication is required." | Application `console.error` `Cloudflare Access authentication is not configured…` on every request | A Secret is missing or empty: check both Secrets on `watchlist`. |
| One user gets `401` although logged in | Invocation logs: `401` on `/api/…`; no application event (failures are deliberately silent) | Expired or foreign Access session (a reload re-authenticates), or a JWT key rotation in the last ~30 seconds on that isolate (transient, see the TASK-056 record). |
| Login page loops or the API returns HTML | Browser developer tools: redirect to `<team>.cloudflareaccess.com` | Access session expired; the application never produces these responses. |
| `503 MARKET_DATA_UNAVAILABLE` for whole Watchlists | `market_data_provider_failure` (`operation: getQuotes`) with `errorCategory` and a bounded message | The first batch request failed: Yahoo outage, throttling or a timeout (`TimeoutError`). Nothing is retried or cached; wait and retry. If it occurs only for very large Watchlists, see SDI-07 in the TASK-074 record. |
| Warning *Current market data is temporarily unavailable.* on a loaded Watchlist; some rows `—`; allocation answers `503` | `market_data_provider_failure` per failed request (`symbolCount`), `market_data_request_skipped` (`deadline_exceeded`), `market_data_incomplete` with `provider_request_failed` per affected symbol | A later batch request of a large Watchlist failed or ran out of time; the other rows are current. Reload later. Repeated occurrences only on large Watchlists suggest Yahoo rejects or throttles the batch size or rate (SDI-07). On a non-OK Yahoo status the library also prints the request URL (symbols and crumb) with `console.error`. |
| Non-USD market caps show `—`, warning `FX_PROVIDER_UNAVAILABLE` | `fx_provider_failure` | Frankfurter unavailable or slower than the 5 s timeout (`TimeoutError`); nothing else is affected. |
| `500 PERSISTENCE_ERROR` on Valuation | Invocation logs only | KV read/write failure or a corrupt stored document (not repaired automatically): [recovery](recovery.md). KV daily quota exhaustion also fails writes (Free plan: 1,000 writes/day). |
| *Research unavailable* | Application: `research_persistence_failure` (operation, fixed reason); storage Worker: `research_store_failure` with `errorCategory` `unsupported_schema`, `corrupt_data`, `unexpected`, or a closed recovery gate (`global_hold`, `recovery_closed`, `configuration_invalid`, `epoch_reverted`) | `unsupported_schema`: the storage Worker runs older code than the object's schema (rollback past a migration). `corrupt_data`: stop and follow [recovery](recovery.md). `unexpected` together with daily-quota messages: Durable Object Free limits. Missing binding or wrong jurisdiction also yields `PERSISTENCE_ERROR` before any object is reached. Gate categories: see the next row. |
| Research closed for everyone or one user | Storage Worker: `research_store_recovery` with an `outcome` (plan label, phase, bookmarks, epoch and counts only; never the identity) | `global_hold`: `RESEARCH_STORE_HOLD` is `on` (a recovery is running, or it was not released). `configuration_invalid` (`invalid` lists `epoch`, `hold`, `plan`): a recovery Secret is missing or malformed; every object is closed. `epoch_reverted`: the epoch was set to an older value; set a new, later one. `recovery_closed` with `marker_without_plan`: an object holds an unfinished recovery but no plan names it. Other outcomes belong to the [recovery procedure](recovery.md#research). `generation_renewed` after an epoch change is expected once per object. |
| `research_application_anomaly` | Closed `reason` and operation | `store_rejected_input`, `unexpected_store_outcome`, `invalid_server_clock`: application defect, report it. `membership_truncated`: a legacy Watchlist above 1,000 stocks. |
| Frequent `RESEARCH_CONFLICT` | Invocation logs: `409` on Research writes | Concurrent edits from two tabs, or a generation change after a recovery epoch change (expected once per user). |
| Deployment failed | Wrangler output of `npm run deploy` | See [partial failure](deployment.md#partial-failure). |

**Capacity and quotas** are not logged by the application. Check them in the dashboard: account
home and Workers & Pages (Workers requests per day), Storage & databases → KV (reads, writes,
storage), the Durable Objects metrics of `watchlist-research-store` (requests, rows read and written,
storage), Observability (log ingestion), and Billing. Free-plan limits reset at 00:00 UTC.

## What the platform logs by itself

Besides the application's events, Workers Logs records one **invocation log** per request
(`invocation_logs` defaults to on; `head_sampling_rate` defaults to 1, every request). According to
Cloudflare's Workers Logs documentation (checked 2026-12-20; not inspected on this account) a `fetch`
invocation log contains the request URL and path (here including Watchlist IDs and stock symbols),
method, **request headers**, selected `cf` properties (for example location data), status, timing,
and the Worker version. Header values whose names contain `auth`, `jwt`, `key`, `secret` or `token`,
and `cookie` / `set-cookie`, are redacted heuristically. By that name rule `Cf-Access-Jwt-Assertion`,
the `CF_Authorization` cookie and `Cf-Access-Authenticated-User-Email` are redacted (inferred from
the documented rule, not observed). Client IP addresses (for example
`cf-connecting-ip`) are **not** redacted. Request and response bodies, and therefore Target Prices
and review text, are not logged.

These records are outside the application's allowlist. **O-LOG (Product Owner decision,
2026-12-23):** the existing logging is **retained for now** (invocation logs on, default sampling) and
tracing stays **disabled**. Reducing them (for example `observability.logs.invocation_logs: false` or a
lower sampling rate, at the cost of losing per-request status information) remains possible later.
`yahoo-finance2` writes the request URL, including the crumb, to `console.error` on non-OK provider
responses; that is a **deferred hardening item** after 4.0.0 ([ROADMAP](../ROADMAP.md#valuation)).

## Retention and cost

Workers Logs keeps events for up to 7 days. The Workers Free plan includes 0.5 GB of log ingestion
per day, and log data per request is capped at 256 KB. Cloudflare's documentation states that Workers
Logs follows Cloudflare Observability pricing from 2026-12-01; whether anything changes for this Free
account is visible only in the dashboard (Billing). These are plan details that Cloudflare can
change, so check the current limits there. Retention is enough to reproduce a recently reported
issue. It is not long-term archival, which this project does not attempt.
