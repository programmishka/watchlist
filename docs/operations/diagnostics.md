# Production diagnostics

The application logs structured **anomaly diagnostics**, never every successful request, for cases
where an optional Watchlist value (market cap, price, currency, FX conversion) becomes unavailable.
A reported `—` in the UI can then be traced to its cause. The event design and the sensitive-data
rules are in [`ARCHITECTURE.md` §13.2](../../ARCHITECTURE.md#132-diagnostics).

No external logging service is used. Cloudflare Workers captures `console.warn`/`console.error`
output in **Workers Logs**, enabled by `observability.enabled: true` in `wrangler.jsonc`.

## Inspecting logs

**Cloudflare dashboard:** Workers & Pages → select the Worker → **Observability** tab (Workers Logs
and Live Logs).

**`wrangler tail`** (real-time, from the project directory):

```sh
npx wrangler tail
```

This streams structured events as JSON. You can filter with `jq`, for example:

```sh
npx wrangler tail | jq 'select(.logs[]?.message[]? | tostring | contains("2330.TW"))'
```

## Reproducing a reported symbol issue

1. Open Workers Logs or start `npx wrangler tail`.
2. Load the affected Watchlist in the application (or ask the reporting user to do so).
3. Filter the log stream for the symbol, for example `2330.TW`.
4. Inspect the event:

| Event | Cause |
| --- | --- |
| `market_data_incomplete` | The provider returned no quote (`provider_quote_missing`) or omitted `price`, `marketCap` or `currency` (`provider_field_missing`, see `missingFields`) |
| `market_cap_conversion_unavailable` | No FX rate (`fx_rate_missing`) or an invalid rate (`invalid_exchange_rate`) |
| `market_data_composition_anomaly` | All inputs were present but the result was non-finite (application issue) |
| `market_data_provider_failure` | The Yahoo client failed (outage, network, unexpected response) |
| `fx_provider_failure` | The Frankfurter request or response failed |

## Retention

On the Cloudflare Free plan, Workers Logs are kept for a limited period with a daily event cap.
These are plan details that Cloudflare can change, so check the current limits in the dashboard or
documentation when you need them. Retention is enough to reproduce a recently reported issue. It
is not long-term archival, which this project does not attempt.
