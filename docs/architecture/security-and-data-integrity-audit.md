# Security and Data Integrity Audit (TASK-055)

> **Evidence record.** This report documents what was inspected, reproduced and left unverified on
> 2026-12-17. It changes no behaviour and is not the current rule set: the implemented architecture is
> [`ARCHITECTURE.md`](../../ARCHITECTURE.md), decisions are in [`decisions/`](../decisions/README.md),
> and planning is in [`ROADMAP.md`](../ROADMAP.md). The verdict below is an **audit verdict, not a
> release approval**; nothing here records Product Owner risk acceptance.

**Verdict: CONDITIONAL.** No Critical or High finding. One Medium finding that can destroy a user's
confirmed-and-different Watchlist (SDI-01) and one Medium, already documented but newly quantified,
persistence limitation (SDI-02) need a Product Owner decision before 4.0.0. The Research storage and
API showed no defect. Several operational and remote properties are unverified and belong to TASK-056.

| Severity | Findings |
| --- | --- |
| Critical / High | none |
| Medium | SDI-01 (implicit-target Watchlist deletion), SDI-02 (KV lost updates, widened by add-stock) |
| Low | SDI-03 (legacy symbols), SDI-04 (headers and cache), SDI-05 (JWT claims), SDI-06 (opt-in authentication), SDI-07 (provider bounds) |
| Informational | SDI-08 to SDI-13 |

## 1. Scope, baseline and method

**Audited baseline.** Branch `feature/055-Security-and-Data-Integrity-Audit`, commit `a15a727`: the
`develop` tip `9b15a36` (merge of PR #24, TASK-068; `develop` equals `origin/develop` locally) plus one
documentation-only commit (the TASK-055 specification). TASK-060, 061 and 068 are merged into `develop`
(PRs #22 to #24). The working tree was clean. **Acceptance and CI status were not verified**: the
repository records TASK-060 and TASK-068 as awaiting GitHub CI and Product Owner acceptance, a merge is
not acceptance, no authenticated GitHub access exists in this environment, and an unauthenticated GitHub
API request for the repository's runs returned *Not Found*. All remote CI, ruleset, CodeQL, Dependabot
and secret-scanning statements are therefore **unverified** here.

**Environment.** Darwin 25.6.0; Node.js v26.8.1 and npm 11.19.0 (CI uses Node 24.24.0; the difference is
untested); `@sveltejs/kit` 3.1.1, `@sveltejs/adapter-cloudflare` 8.0.2 (exact pin), `svelte` 5.57.1,
`vite` 8.2.6, `vitest` 4.1.12, `wrangler` 4.172.1 (4.175.0 available), `workerd` 1.20261207.1,
`jose` 6.2.12, `yahoo-finance2` 4.0.2, `@cloudflare/vitest-plugin` 1.11.1, `typescript` 6.0.3.

**Method and evidence classes.** Source inspection of every route, the authentication and persistence
layers, the Research client, application and storage code; existing tests; and bounded experiments with
synthetic data (in-memory KV with deterministic barriers, locally generated RSA keys and JWKS, the real
services and handlers, the local `workerd` build). Findings are labelled **Observed** (reproduced),
**Source-derived**, **Hypothesis** or **Unverified**. Experiment scripts lived outside the repository
(`/tmp`) and were removed; no permanent test was added. Passing tests and clean scanners are not
treated as proof of security. Not done, by instruction: production or remote inspection, live provider
calls, load tests, deployment, any remote change, and any change to code, tests, dependencies, CI,
configuration, schema or API.

## 2. Trust boundaries and route inventory

Trust boundaries: browser to Worker (Cloudflare Access in front; the Worker re-verifies the JWT);
Worker to KV (user-scoped keys); Worker to Yahoo and Frankfurter (untrusted responses); Worker to the
private storage Worker through a typed Durable Object binding (identity derived by the application);
storage Worker to SQLite (parameterized SQL). The page route `/` has no load function and renders no
user data.

Every handler first calls `requireUserId(locals)` (`401 UNAUTHENTICATED`, identity policy re-checked),
derives identity only from `locals.user`, and builds services after structural validation.

| Method and path | Body / parameters validated before services | Service and storage |
| --- | --- | --- |
| `GET /api/watchlists` | none | `WatchlistService`, KV |
| `POST /api/watchlists` | JSON ≤ 4 KiB; name 1 to 50 UTF-16 units | create; KV read-modify-write |
| `PUT /api/watchlists/active` | JSON ≤ 4 KiB; ID ≤ 64 chars | select; KV read-modify-write |
| `DELETE /api/watchlists/active` | **no ID**: targets the stored active Watchlist (SDI-01) | delete; KV read-modify-write |
| `GET /api/watchlists/{id}` | ID ≤ 64 chars | query service: 2 KV reads, Yahoo batch, Frankfurter |
| `POST /api/watchlists/{id}/stocks` | JSON ≤ 4 KiB; canonical symbol ≤ 20 | read, Yahoo `resolveSymbol`, write |
| `DELETE /api/watchlists/{id}/stocks/{symbol}` | removal bound 1,024 / 256 UTF-8 bytes, exact match | remove; KV read-modify-write |
| `POST /api/watchlists/{id}/investment-allocation` | JSON ≤ 4 KiB; safe integer 0 to 10,000,000 | query service, pure formulas |
| `PUT /api/target-prices/{symbol}` | JSON ≤ 4 KiB; canonical symbol; `0 < value ≤ 1,000,000`, finite | KV read-modify-write, then quote |
| `DELETE /api/target-prices/{symbol}` | canonical symbol; no body read | KV read-modify-write, no provider |
| `GET /api/watchlists/{id}/research-summaries` | ID ≤ 64 chars | KV membership read, DO summaries |
| `GET /api/research/{symbol}` | canonical symbol | DO read |
| `GET /api/research/{symbol}/reviews` | `limit` 1 to 25, `cursor` ≤ 256, no other parameter | DO keyset read |
| `POST /api/research/{symbol}/reviews` | JSON ≤ 8 KiB; shared validators; retry key, preconditions | DO transaction |
| `PUT /api/research/{symbol}/reviews/{reviewId}` | JSON ≤ 8 KiB; review ID; shared validators | DO transaction |

Fifteen handlers in eleven route files; no other `+server.ts`, `+page.server`, `+layout.server` or
remote-function endpoint exists. No cookie is set by the application. `OPTIONS` answers `405` without
CORS headers.

## 3. Findings

Release status uses: **Decision** (Product Owner must correct or explicitly accept before 4.0.0),
**Recommended** (not blocking), **Defer**, **Gate** (owned by a later task). Proposed task IDs are
suggestions for the Product Owner to allocate; none is authorized.

### SDI-01 (Medium): Watchlist deletion targets the server-side active Watchlist, not the confirmed one

- **Component:** `DELETE /api/watchlists/active`, `WatchlistService.deleteActiveWatchlist`, page confirmation.
- **Preconditions:** two open pages (tabs or devices) of the same user; the persisted active Watchlist
  was changed from another page after the first page loaded.
- **Impact:** the native confirmation names the Watchlist shown in the stale page ("A"); the request
  carries no ID, so the server deletes whichever is active ("B") and its stock memberships. Target Prices
  are retained, so the loss is recoverable by re-adding stocks. All other destructive and mutating routes
  address their target explicitly (path ID or symbol); this is the only implicit-target one.
- **Likelihood / exposure:** deterministic once the preconditions hold, no race needed; preconditions need
  multi-page use. Authenticated user only; no cross-user path.
- **Evidence (Observed, C14):** sequential create A, create B, select A, select B, delete: remaining
  `['A']`. Source: `watchlistApi.ts` sends no ID; `deleteActiveWatchlist` reads `activeWatchlistId`.
- **Confidence:** high. ARCHITECTURE §5.2 states the design ("deletes only the active Watchlist"), so
  the behaviour is as designed; the defect is the missing check that the confirmed Watchlist is the one
  deleted.
- **Remediation options:** (a) address deletion by ID and reject a mismatch (`404`/`409`), updating UI,
  §5.2 and §7.3; (b) send the confirmed ID as a precondition on the existing endpoint; (c) accept and
  document. (a) or (b) change the API contract and need Product Owner approval.
- **Release status:** **Decision.** Proposed owner: a narrow task (proposed TASK-069), with regression
  tests (stale-tab E2E and service test).
- **Remediation status (added after the audit; the evidence above is unchanged):** **Implemented in
  [TASK-069](../tasks/069-explicit-watchlist-deletion-target.md); acceptance pending** GitHub CI and
  Product Owner acceptance. Option (a) was applied: deletion is `DELETE /api/watchlists/{id}`, the client
  sends the ID captured at confirmation, and `DELETE /api/watchlists/active` was removed. SDI-02 (KV lost
  updates) is not addressed by this change and stays open.

### SDI-02 (Medium for one user with several pages; High for a future multi-user service): KV lost updates and stale admission

- **Component:** every Watchlist and Target Price mutation (whole-document read-modify-write, no
  compare-and-swap), including the 50, 1,000 and 5,000 limits. Documented in ARCHITECTURE §8.2, §12.3,
  §15.4 and ADR-004.
- **Preconditions:** two writers on one document (two pages, devices, or a retry racing the original).
  The UI's `managementBusy` serialization is per page instance, so it protects one workspace only.
- **Impact:** an acknowledged change disappears or an acknowledged deletion is undone. No partial write,
  no corruption, no cross-user effect, no limit overflow.
- **Likelihood / exposure:** low for one user. **New:** `addStock` reads the document, then waits for the
  Yahoo `resolveSymbol` call, then writes that stale snapshot, so its window is the provider latency, not
  one KV round trip. Any change committed in between is overwritten.
- **Evidence (Observed, deterministic barriers):**

  | Case | Outcome |
  | --- | --- |
  | C0 sequential control; C1 Target Price vs Watchlist (different documents) | nothing lost |
  | C2 two creates | one Watchlist lost, both acknowledged |
  | C3 add stock to two Watchlists | one stock lost, both acknowledged |
  | C4 add vs remove | the later writer wins (the removal was lost) |
  | C5 create vs delete | deleted Watchlist resurrected, or new one lost |
  | C6 set vs clear, same symbol | the later writer wins in both orders |
  | C7 set X vs set Y | one price lost, both acknowledged |
  | C8 create during the provider call of an add | the created Watchlist is lost |
  | C9, C11 concurrent creates at 49 and new prices at 4,999 | never above the limit (one write is lost) |
  | C10 stale read at 50 while a delete frees room | spurious `WATCHLIST_LIMIT_REACHED` |
  | C12 failed write after a read | stored document unchanged |
  | C13 composed view | reads two documents without a shared snapshot |

  No mutation spans two documents, so no partial cross-document success exists. A response composed after
  a lost write can omit the acknowledged change (stale response).
- **Confidence:** high (Observed). Real KV propagation (eventual consistency across locations) is
  **Unverified**; the experiments model the ideal case, so reality can only be worse.
- **Alternatives (not implemented):** A. keep KV with the documented limitation (no cost, no change);
  B. narrow mitigation, for example re-reading the document immediately before the add-stock commit to
  shrink the window from provider latency to a KV round trip (still not atomic and must not be described as
  such), optionally with a user-visible note; C. move Valuation documents to transactional storage (a
  superseding ADR and a data migration; the right answer before collaborative or multi-user use).
- **Release status:** **Decision.** The roadmap lists *Valuation Persistence Consistency* as not a 4.0.0
  blocker; no explicit Product Owner acceptance of the widened add-stock window was found, so none is
  assumed. Proposed owner: Product Owner decision; optional task for B (proposed TASK-070).
- **Remediation status (added after the audit; the evidence above is unchanged):** **Alternative B
  mitigated in [TASK-070](../tasks/070-valuation-concurrency-mitigation.md); not resolved, acceptance
  pending** GitHub CI and Product Owner acceptance. `addStock` no longer writes the snapshot it read before
  `resolveSymbol`: after the provider answers it reads the document again, re-resolves the same Watchlist
  ID and rechecks existence, capacity and duplicates. With deterministic deferred provider responses, C8
  and the add-stock variants of C3, C4 and C5 failed on the previous code (14 of 22 new tests) and pass
  now; a target deleted, filled or given the symbol meanwhile is rejected without a write. Cost: one extra
  KV read per successful addition; provider calls unchanged. **Residual risk (unchanged in kind):** a write
  committed after the final read, or not yet visible to it under KV eventual consistency, is still lost
  (a test records this window as a limitation), and C2, C4 to C7, C9 to C11 between mutations without a
  provider call keep their one-round-trip window. Release status remains **Decision** (accept the residual
  risk or plan transactional storage, alternative C) before 4.0.0.
- **Release decision (Product Owner, 2026-12-23; the finding above is unchanged):** the documented
  residual KV lost-update risk is **accepted temporarily** for the current single-user operating context.
  Concurrent mutations across tabs or devices are to be avoided. The risk is **not resolved**;
  reassess it before expanding the user base.

### SDI-03 (Low; Medium if legacy data exists): non-canonical legacy symbols make Target Price save and clear appear successful without effect

- **Component:** `TargetPriceService`, `targetPriceHandlers`, `watchlistShell` row merge,
  `WatchlistQueryService` exact-key lookup. **Preconditions:** a stored Watchlist symbol or Target Price
  key that is not canonical (for example lowercase, stored before TASK-029). **Prevalence is unknown;
  production KV was not and must not be inspected here.**
- **Impact (Observed, L1, L2):** for a legacy row `aapl` with stored `{aapl: 90}`, `DELETE …/aapl`
  returns `200 {symbol:"AAPL"}`, writes nothing, the value remains and the row still shows it (a success
  with no effect). `PUT` writes a **second** key `AAPL` (consuming another retained slot), the response
  carries the new distance, but the row keeps displaying 90 on reload and in the client (the row merge
  compares `stock.symbol === response.symbol`). With keys `{aapl, AAPL}` the canonical clear removes only
  `AAPL` (L3); nothing is merged or discarded silently. A legacy invalid key (`bad key`, `sap..de`) is
  unreachable by clear (L5). Over-limit legacy documents: new entry rejected, update and clear allowed,
  nothing truncated (L6).
- **Likelihood:** unknown, possibly none. **Confidence:** high for behaviour, none for prevalence.
- **Remedy comparison:** exact-key removal when the canonical key is absent (ambiguous with collisions);
  canonical lookup and merge in query service and shell (never rewrites data; a collision still needs a
  rule); an explicit, Product-Owner-run migration with a collision report (the only way to also free
  retained slots; never a silent merge). **Release status:** **Decision**, after the owner's own
  read-only check for non-canonical keys. If none exist, **Defer** and keep the documented limitation.
  Proposed owner: TASK-057 assessment or a narrow task (proposed TASK-071).
- **Assessment note (added by [TASK-071](../tasks/071-legacy-symbol-compatibility.md) Phase A; the evidence above
  is unchanged):** the finding is **reproduced with synthetic data and qualified**: save and clear report success
  without changing the intended row or key only when a non-canonical Watchlist symbol or price key exists; with
  canonical data the behaviour is correct. Invalid-grammar keys fail visibly (`400`), no operation merges or discards
  a key, and user isolation held. Additional: `AAPL` can be added next to a stored `aapl`, and a stored untrimmed
  symbol cannot be removed. Prevalence remains **unknown**; the Product Owner's read-only inventory procedure and the
  three options are in the task record. **Not resolved**; release decision still open.
- **Inventory and decision (TASK-071 closure; the evidence above is unchanged):** the Product Owner's read-only
  inventory of the exported production KV documents of **their own account only** found 3 Watchlists, 88 unique
  symbols, 388 stored Target Prices (300 retained outside current Watchlists, which is by design), and no lowercase
  symbols or keys, no leading or trailing whitespace, no suspicious formats and no normalization collisions. The
  Product Owner selected **Option 1 (no change)** for the inspected data. This does not show that other users hold no
  non-canonical data and does not fix the behaviour: SDI-03 **remains a documented legacy-data limitation**, not
  resolved. The residual-risk acceptance is recorded separately, on explicit Product Owner confirmation, and is not
  recorded yet.
- **Release decision (Product Owner, 2026-12-23; the finding above is unchanged):** a read-only legacy-symbol
  inventory is combined with the planned production backup (TASK-058). If no non-canonical data exists, no migration
  is required. Any actual collision is reported before any change.

### SDI-04 (Low): no security response headers; Valuation and error responses lack `Cache-Control`

- **Evidence (Observed, built Worker under local `workerd`, and H1):** the page and API answers carry no
  `Content-Security-Policy`, `X-Content-Type-Options`, `Referrer-Policy` or frame restriction; `_headers`
  covers `/_app/*` only. Research success responses set `no-store`, but every mapped error response
  (including `409 RESEARCH_CONFLICT`, which carries the user's own version) and all Valuation JSON do not.
  `docs/development/research-api.md` states "Every Research response carries `Cache-Control: no-store`",
  which is inaccurate for error responses (the architecture and ADR text is unaffected, so it was not
  edited).
- **Impact:** defence in depth only. Cloudflare does not cache dynamic Worker JSON by default, and the
  Access cookie's `SameSite` value (framing, cross-site requests) is **Unverified**.
- **Remediation:** one `handle` hook (or `_headers`) adding `nosniff`, a `Referrer-Policy`,
  `frame-ancestors 'none'`, and `no-store` for `/api/*` including errors; correct or satisfy the API doc.
  **Release status:** **Recommended**; proposed owner: hardening task (proposed TASK-072) with SDI-05, SDI-06.
- **Remediation status (added after the audit; the evidence above is unchanged):** **Implemented in
  [TASK-072](../tasks/072-authentication-and-http-security-hardening.md) for application-controlled
  responses; acceptance pending** GitHub CI and Product Owner acceptance. The server hook sets
  `Cache-Control: no-store` and `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'` on every
  `/api` response, success or error (including the authentication `401` and `409 RESEARCH_CONFLICT`), and
  `nosniff`, `Referrer-Policy: strict-origin-when-cross-origin` and `X-Frame-Options: DENY` on every
  application response. Documents carry an enforced, nonce-based SvelteKit CSP without `'unsafe-inline'`,
  `'unsafe-eval'` or wildcards (one SvelteKit announcer style attribute admitted by hash). Observed on the
  built Worker under local `workerd`; static-asset caching unchanged. The `research-api.md` statement is now
  accurate and was reworded to name the exceptions. **Not covered (outside the Worker's control):** the CSRF
  `403` and trailing-slash `308` that SvelteKit returns before the hook, static assets, and every
  Cloudflare-generated response; HSTS is an edge/TLD property and was not changed; the Access cookie's
  `SameSite` value and edge script injection on the deployed hostname remain **Unverified** (TASK-056).

### SDI-05 (Low): JWT verification has no algorithm allowlist and does not require `exp` or `sub` claims

- **Evidence:** `jwtVerify` is called with issuer and audience only. **Observed (A1 to A7):** `alg:none`,
  HS256 keyed with the public key, ES256 against an RSA key, unknown `kid`, future `nbf` and garbage
  headers are all rejected (jose checks key type and algorithm); **a correctly signed token without
  `exp` is accepted (A4).** JWKS caching and rotation use `createRemoteJWKSet` defaults (cooldown,
  cache age); rotation behaviour against the real endpoint is **Unverified**.
- **Exposure:** needs a token signed by the team's Access keys, which Access always issues with `exp`;
  no exploit path is known. **Remediation:** `algorithms: ['RS256']` and
  `requiredClaims: ['exp', 'sub']` with the A-series tests as permanent regressions. **Release status:**
  **Recommended** (bundle with SDI-04).
- **Remediation status (added after the audit; the evidence above is unchanged):** **Implemented in
  [TASK-072](../tasks/072-authentication-and-http-security-hardening.md); acceptance pending** GitHub CI and
  Product Owner acceptance. RS256 was confirmed as the documented Access signing algorithm. `jwtVerify` now
  receives `algorithms: ['RS256']` and `requiredClaims: ['exp']`, and a non-finite `exp` is rejected after
  verification: a JSON `1e400` parses to `Infinity`, which `jose` accepts as numeric but which never expires.
  `sub` stays under the TASK-054 policy (a verified token without it remains *invalid identity*, still `401`)
  rather than a required claim, and clock tolerance is unchanged. A4 and the A-series are permanent regressions,
  each rejection paired with a negative control showing the bare library accepts the same token. The
  configuration-failure log no longer includes the error object (the SDI-10 exception). Real JWKS rotation
  remains **Unverified**.

### SDI-06 (Low): authentication is opt-in per handler

Every one of the fifteen handlers calls `requireUserId`, verified by reading, and `routeWiring.spec.ts`
asserts the 401 matrix from a hand-written list; nothing enumerates route files or denies `/api/*` by
default in `hooks.server.ts`, so a future route that forgets the call would be public. Source-derived;
no current defect. **Remediation:** default-deny for `/api/*` in the hook, or a glob-based test.
**Release status:** **Recommended** (bundle with SDI-04).

**Remediation status (added after the audit; the evidence above is unchanged):** **Implemented in
[TASK-072](../tasks/072-authentication-and-http-security-hardening.md); acceptance pending** GitHub CI and
Product Owner acceptance. The `handle` hook denies every unauthenticated request to `/api` or a descendant
(raw path, percent-decoded path or matched route ID; `/api-example` excluded) with the standard `401` before
routing, so unknown paths and methods no longer reveal `404`/`405` to unauthenticated callers. The handlers'
own `requireUserId` calls remain as defense in depth without a second verification. A test discovers the
route modules from the file system, pins the fifteen-handler inventory, proves that no handler, KV,
Durable Object or `fetch` is reached unauthenticated, and protects a stand-in future handler that has no
authentication call. No public API exception exists.

### SDI-07 (Low, Unverified): provider and request-rate bounds were never measured

A composed Watchlist sends all symbols (up to 1,000, more for legacy lists) as one Yahoo batch, with no
chunking; whether Yahoo accepts that size is unknown (a failure would appear as
`503 MARKET_DATA_UNAVAILABLE` for a full Watchlist). Nothing is cached and no per-user rate limit exists;
each add-stock and each Watchlist load calls Yahoo. Research summaries cost one statement and one row read
per symbol (up to 1,000 per load); billing equivalence is a known unverified limitation. Only an
allow-listed set of authenticated users can reach these paths, so exposure is low. No live provider call
was made. **Remediation:** a post-deployment measurement with a synthetic 1,000-symbol Watchlist
(Product Owner action under TASK-056/058); chunking only if it fails. **Release status:** **Gate.**

*Later note (TASK-074, added after the audit; the finding above is unchanged).* Bounded retrieval is
implemented locally: at most 200 symbols and 8,000 encoded URL bytes per Yahoo request (1,000 symbols:
5 requests; measured maximum 4,678 bytes at the 20-character grammar maximum, previously 23,076 bytes in
one URL), the first request alone and then at most 2 in flight, at most 10 requests per composition, a
5 s cancelling timeout per request and a 10 s deadline, a 5 s timeout for Frankfurter, no retries
(verified for `yahoo-finance2` 4.0.2). A failed later request keeps the other results, marks the
Watchlist with the existing `MARKET_DATA_UNAVAILABLE` warning and refuses an allocation; a failed first
request still yields `503`. Evidence and measurements: [TASK-074 record](../tasks/074-market-data-provider-resilience.md#12-completion-record).
**Not resolved:** Yahoo's acceptance of these batches and request rates, the CPU time of a 1,000-stock
composition against the Free plan's 10 ms (locally about 25–35 ms, almost all inside the library) and
consent-flow amplification remain unverified on Cloudflare; the gate stays open for TASK-056 Phase B.

*Remediation status (TASK-056 B4, 2026-12-23; the finding above is unchanged).* On the Cloudflare
candidate, compositions of 50, 200 and 1,000 real symbols in 8 currencies returned all rows. W1000 was
997 priced. Yahoo requests matched the bounds exactly (1, 1 and 5 quote requests, plus cookie and
crumb), with no consent flow and no throttling in one run per size. CPU was 40, 156 and 463 ms, without
`exceededCpu`.

**Release status: accepted for the demonstrated functional scope** (Product Owner). Residual risks are
accepted temporarily for the single-user 4.0.0 context:
- Free CPU-limit enforcement;
- request volume and consent amplification;
- sustained usage, repetition and maximum-size allocation (unverified).

Evidence: [TASK-056 §19.6–19.8](../tasks/056-phase-b-remote-operational-verification.md#198-b4-disposition-product-owner-2026-12-23).

### Informational findings

| ID | Finding and evidence | Release status |
| --- | --- | --- |
| SDI-08 | `WatchlistQueryService` reads `targetPrices[symbol]` on a plain object. Observed (L7): a stored Watchlist symbol `__proto__` yields `targetPrice: {}` in the DTO; `constructor`, `toString` serialize to nothing. Unreachable through admission (grammar plus equity resolution); `__proto__` as an own key in the stored Target Price document is read, written and cleared without pollution (L8). Fix: `Object.hasOwn`. | Defer (fold into SDI-03 or TASK-057) |
| SDI-09 | Unicode: request bodies are decoded leniently (invalid UTF-8 becomes U+FFFD, I3); Watchlist names are checked for length only (lone surrogates, control and bidi characters pass; Svelte escapes output, so no injection); `toUpperCase()` maps some non-ASCII input onto canonical ASCII symbols (`ſap`→`SAP`, `straße`→`STRASSE`, I5), harmless because only the canonical symbol is stored and resolved. | Defer |
| SDI-10 | Logs: diagnostics use an allowlist and the Research store logs only an operation and a closed category. One exception: a failure to construct the JWKS logs the raw error object, which can include the configured team URL. With missing secrets an error is logged on every request (observed locally). Both fail closed. | Defer |
| SDI-11 | Secret history. No scanner is installed; a masked pattern scan of all commits found no PEM key, JWT, bearer or provider token. The UUID-like value reported earlier remains in two unit-test fixtures and one task document; **its origin was not inferred** and it is not a credential (verification needs a valid signature). The second earlier finding is confirmed as a placeholder (`"aud": "local-…"`) in an early `wrangler.jsonc`. The KV namespace ID in `wrangler.jsonc` is a resource identifier. No history was rewritten, nothing suppressed. | Defer; Product Owner confirms provenance |
| SDI-12 | Verification gaps: an authenticated request against the **built** Worker (KV and Durable Object access after JWT verification) is still not demonstrated; remote Access, ruleset, CodeQL, Dependabot, secret scanning, workers.dev coverage, cookie attributes, HSTS, EU placement and exposure of the deployed storage Worker are unverified. | Gate (TASK-056, TASK-058) |
| SDI-10, SDI-12 (later notes) | *Added after the audit; the rows above are unchanged.* SDI-10: the JWKS-construction error is no longer logged (TASK-072); the per-request missing-secret log remains. SDI-12: TASK-072 exercised an authenticated request against the built Worker under local `workerd` with temporary synthetic RS256 tokens and a temporary local JWKS (KV reads and writes, Durable Object append, conflict and isolation), recorded in its task record but not scripted; every remote item stays unverified. | Unchanged (Defer; Gate TASK-056) |
| SDI-13 | Research data cannot be deleted by the user or the application (a deliberate deferred idea), and the DO RPC surface trusts the bound Worker to pick the object ID, which is inherent to a Cloudflare account-level trust boundary. Awareness for the Product Owner. | Defer |

## 4. Existing mitigations verified

| Area | Evidence |
| --- | --- |
| Access JWT | Signature (remote JWKS), issuer, audience, expiry enforced; missing or malformed configuration fails closed with `401` (built Worker without secrets, observed); every failure collapses to unauthenticated; forged header rejected. |
| Dev bypass | `dev` is a build-time constant; the production Worker bundle contains no development authentication context (`local-development-user` is absent). The Research local-namespace value is not in committed configuration (tested). |
| Identity (TASK-054) | Distinct identities by case and Unicode form give distinct keys; 493 bytes accepted (key exactly 512 bytes), 494, lone surrogates, blank and non-strings rejected at the request guard, key builders, repositories and the Research object resolver (A8 to A10). |
| CSRF and CORS | SvelteKit 3.1.1 origin check is compiled in with no trusted origins: cross-origin POST with `text/plain` or no content type returns `403` (observed); JSON POST needs a preflight and `OPTIONS` returns `405` without CORS headers. The application never reads the content type. |
| Request size | 4 KiB and 8 KiB limits hold with no, lying, malformed or chunked `Content-Length`: exact limit accepted, limit+1 rejected; a declared oversize body is refused before reading (I1, I2, existing tests). |
| Validation | Validation precedes provider and storage work; unknown fields ignored; `NaN`, infinities, `1e999`, zero, negatives and over-bound numbers rejected (I7); the smallest positive double is admitted but cannot overflow a distance. |
| Output safety | No `{@html}`, `innerHTML` or `eval` in the source; links render only `http(s)` with `rel="noopener noreferrer nofollow"`; `javascript:`, `data:`, `vbscript:` and credential URLs are rejected server-side (I6). |
| SQL and objects | All storage SQL is parameterized (identifiers are constants); `__proto__` JSON keys do not pollute (I4, L8). |
| State and exposure | The only module-level mutable server state is the JWKS cache; no server-only string occurs in the client bundle; the bundle contains `@sveltejs/kit`, `yahoo-finance2`, `tough-cookie`, `svelte`, `jose`, `tldts`, `devalue`, `esm-env`, `clsx` and `cookie` and none of express, the MCP SDK, vite, vitest or wrangler. |
| Errors | One mapping function; infrastructure text never reaches a client (L10). |
| Dependencies | `npm audit --audit-level=high`: 0 vulnerabilities at every severity, also `--omit=dev`; adapter pinned exactly; lockfile unchanged by the audit. |
| CI (by reading) | `contents: read`, `persist-credentials: false`, SHA-pinned actions, `pull_request` only, no secrets or deployment, PR text never interpolated into shell, artifacts synthetic and 7-day, aggregate `CI Gate` fails on any non-success. |
| Financial rules | Missing and confirmed zero stay distinct for yield, distance and allocation; fuzz of 20,000 allocations (up to 1,000 stocks, three distribution families) never exceeded the total, produced a non-integer or negative amount, or lost more than one unit per participating stock (F2). No formula was changed. |

## 5. Research transactional integrity

Assessed from source and the real-`workerd` integration suite (14 files, 95 tests, all passed):

- **Identity and isolation:** one SQLite Durable Object per validated user through
  `jurisdiction('eu').idFromName(userId)`; the identity is passed exactly as issued; a missing binding or a
  jurisdiction other than `eu` fails before any object is addressed; commands carry no user ID, so no path
  inside an object can cross users. The default handler of the storage Worker answers an empty `404`; its
  committed configuration has `workers_dev: false`, `preview_urls: false`, no routes (tested). Physical
  residency and deployed exposure are unverified.
- **Atomicity:** validation and the intent hash run first, then one synchronous `transactionSync` reads
  state, checks generation, retry identity, revision, capacity and budget, writes review, summary, revision,
  retry identity and counters, and every rejection leaves through a sentinel thrown inside and caught outside
  (a negative control proves that returning after a write would commit). Unexpected errors roll back and
  surface as one generic error.
- **Concurrency and retries:** one of many simultaneous conflicting edits wins; independent appends are
  all kept; simultaneous identical retries make one mutation; a different intent under a used key is a typed
  conflict with no write; the latest edit key only is retained (a superseded older edit fails its original
  precondition, as ADR-015 states); replays write nothing and are answered at capacity.
- **Limits:** 200 reviews and 1,000 symbols are exact under concurrency; the 500,000,000-byte budget is
  checked on the actual `databaseSize` after every append and growing edit, with exact boundary tests, full
  rollback and neutral or reducing corrections still admitted; it is a logical-growth admission rule, not a
  strict physical ceiling (documented in ADR-016).
- **History and anchors:** cursors are strictly validated, bound to generation, symbol and symbol revision,
  at most 256 characters and used only as SQL parameters; a change returns `HISTORY_CHANGED`; current-review
  and earnings-anchor selection are maintained by the shared pure lifecycle in the same transaction and
  re-derived by the integrity checker used in tests.
- **Schema:** forward-only additive migration in one transaction; a newer version is rejected and leaves the
  object broken (fail closed, observed in the suite's log).
- **Independence:** nothing in the allocation or provider code imports Research, and Research imports no
  provider or allocation module.
- **Recovery:** revisions and retry records can roll back after a point-in-time restore; the generation
  must be renewed explicitly, nothing does so automatically, and `renewGeneration` is not reachable over
  RPC. The recovery simulation proves the hazard without renewal and its removal with it. Time-based
  bookmarks, undo and retention remain unverified. **Carried to TASK-056; no remote object was touched.**

No defect was found in the Research storage, API or client handling.

## 6. Disposition of carry-forward items (task sections 3 to 7)

| Item | Disposition |
| --- | --- |
| Route and method inventory incl. Target Price `DELETE` and Research | Complete (§2). Authentication opt-in: SDI-06. |
| JWT: signature, algorithms, issuer, audience, expiry, key rotation, malformed, missing configuration | Verified except the points in SDI-05; real JWKS rotation unverified. |
| Local bypass reaching a deployed build | Not reproducible: absent from the bundle (§4). |
| Client-supplied identity; Unicode and case identities; 493-byte limit; direct internal calls | Verified (A8 to A10). |
| SvelteKit 3 `cloudflare:workers` migration, missing bindings | Missing KV binding fails closed as `500 INTERNAL_ERROR`, missing Research binding or jurisdiction as `500 PERSISTENCE_ERROR` (tests). **Authenticated built-Worker round trip not demonstrated: carried to TASK-056** (SDI-12). |
| CSRF, cookies, headers, direct Worker URL | CSRF verified; no cookies set; headers SDI-04; the API stays fail-closed on any hostname, whether Access also covers `workers.dev` is unverified. |
| Body limits without trustworthy `Content-Length` | Verified (§4). |
| XSS, URL schemes, credentials in URLs, external links | Verified (§4). |
| SQL, object keys, SSR isolation, client exposure | Verified; object keys SDI-08. |
| Cache behaviour, log redaction, security headers | SDI-04, SDI-10. |
| Concurrent KV mutations (TASK-061, TASK-068 input) | Reproduced: SDI-02. |
| Capacity limits, over-limit legacy data, document sizes | Verified: 50, 1,000, 5,000 enforced as documented, never exceeded by a concurrent write, spurious rejection reproduced (C10), legacy over-limit documents readable with only growth rejected (L6), worst-case sizes re-measured by `valuationDocumentSize.spec.ts` (passed). Aggregate workload and provider bounds: SDI-07. |
| Legacy lowercase, colliding and invalid keys; retained prices for removed stocks | Reproduced: SDI-03. A retained price of a removed stock is clearable only after re-adding the stock (no management view), as documented. Prevalence unknown. |
| Financial correctness | No defect (§4). Yahoo's `0` dividend is reported unavailable by an accepted decision, not by a defect. |
| Research items of task §6 | Verified (§5), except recovery and physical residency (TASK-056). |
| `npm audit`, Vite fix, adapter pin, bundled versus installed code | Verified (§4); no forced update, override or exception. Local `node_modules` holds four extraneous directories not in the lockfile (a local artifact; CI uses `npm ci`). |
| CI workflow, CodeQL, Dependabot, native scanning | Workflow read (§4); everything remote unverified (SDI-12). |
| Secret history, Access UUID, prose finding | SDI-11. |
| Deployment ordering, version compatibility | Read only: ordered, fail-fast script tested with mocks and never run remotely; additive-only schema and RPC. Procedure: TASK-056; automation: TASK-065. |

## 7. Residual risks and unverified areas

All of §3 SDI-12; real KV propagation timing; Yahoo batch size limits and rate limits; Access cookie
attributes and application coverage; remote GitHub settings; Durable Object billing equivalence, dashboard
usage, EU placement and exposure of a deployed storage Worker; point-in-time recovery details; a Node.js
24 versus 26 difference; the prevalence of legacy symbols and keys. None was inferred.

## 8. Release implications and next actions

- **Correct before 4.0.0 or accept explicitly (Product Owner):** SDI-01, SDI-02, and SDI-03 if the owner's
  read-only check finds non-canonical keys.
- **Recommended before 4.0.0, not blocking:** one small hardening task for SDI-04, SDI-05, SDI-06 (and the
  SDI-08 guard), each with permanent regression tests.
- **Gates already owned:** the authenticated built-Worker test, recovery and exposure checks (TASK-056); the
  provider measurement and release checks (TASK-056, TASK-058); continuous deployment (TASK-065, not
  authorized).
- **Defer:** SDI-09, SDI-10, SDI-11, SDI-13.
- **Decisions required:** (1) SDI-01 correction approach or acceptance; (2) SDI-02 alternative A, B or C;
  (3) whether TASK-069 to TASK-072 (proposed, unnumbered by the Product Owner) precede TASK-056;
  (4) UUID provenance (SDI-11); (5) production-data prevalence check for SDI-03, run by the owner.

## 9. Verification evidence

| Check | Result |
| --- | --- |
| `npm audit --audit-level=high` and `npm audit --omit=dev` | 0 vulnerabilities, exit 0 |
| `npx vitest run src/lib/server src/routes src/hooks.server.spec.ts src/research-store src/lib/shared scripts` | 57 files, 1,586 tests passed |
| `npm run test:integration` (real `workerd`, SQLite) | 14 files, 95 tests passed |
| `npm run build`; `wrangler deploy --dry-run --outdir` (local bundle, no network) | passed; 1.79 MB Worker |
| Built Worker under local `wrangler dev` (no secrets) | 401 fail-closed; CSRF 403; `OPTIONS` 405; headers inspected |
| Temporary experiments (outside the repository, removed) | C0 to C14, L1 to L10, A1 to A10, I1 to I7, F1, F2, H1; negative controls C0, C1, L4, A1, A8, I1 |
| `npm run check`, `npm run lint` | see the completion record in the task file |
| Playwright | not run: no UI or API contract changed; the complete E2E suite stays in GitHub CI |
| GitHub CI | **pending**; not triggered, not claimed |

Scripted secret and history scanning used only masked output; no secret value is reproduced here.
