# TASK-056 — Operational Readiness and Recovery

**Status:** Done (2026-12-25; Phase A accepted 2026-12-22, Phase B B0–B7 complete)  
**Release:** 4.0.0  
**Predecessors:** TASK-055, 069–072; confirm acceptance and CI evidence rather than inferring it from merges.  
**Successors:** TASK-057, TASK-065, TASK-058

## 1. Objective

Assess operational readiness of the existing Watchlist application and establish practical, reproducible recovery procedures. Preserve the two-Worker architecture, KV-based Valuation, per-user SQLite-backed Research Durable Objects, EU jurisdiction, existing identity and storage layouts, and ordered deployment. Prefer native platform capabilities and concise existing documentation over custom tooling.

This is an assessment and operational preparation task, not release approval or a general refactoring task. Phase A is authorized locally. Stop for Product Owner approval before Phase B or any remediation outside documentation.

## 2. Baseline and evidence

Read CLAUDE.md, ARCHITECTURE.md, ROADMAP, relevant ADRs, the development and operations guides, Research API contract, TASK-048a/048b reports and TASK-049/050/054/055/067/070/071/072 records. Verify current source and configuration rather than treating historical reports as current implementation. Record branch, commit and relevant runtime versions.

Carry forward the CONDITIONAL remote spike verdict: bookmark restore worked on synthetic data; revisions moved backwards and post-bookmark retry keys were forgotten; time-based bookmark lookup failed on the tested object; undo and retention were not verified. SQL counters were measured but billing equivalence was not established. EU namespace addressing worked; physical residency is a documented platform guarantee, not an experimentally verified fact. Preserve the 1 GB conservative planning ceiling and 500,000,000-byte per-user budget unless separately approved.

TASK-072 already demonstrated authenticated local built-Worker requests using synthetic JWTs, Valuation and Research isolation, append/replay/conflict and no-store. Reuse this evidence; do not repeat broad suites without justification. Deployed Access behavior remains open.

## 3. Phase A — Deployment and runtime assessment

- Inspect both Wrangler configurations, binding names, generated types, jurisdiction, migrations, runtime versions and dev/preview/deploy scripts. Confirm storage-first, fail-fast deployment and private storage Worker configuration. Distinguish configuration evidence from remote exposure evidence.
- Review compatible and incompatible RPC/schema rollout, partial deployment failure, forward-only migration behavior and application rollback. Do not assume Worker rollback reverses stored data or schema migrations.
- Verify reproducible build and local dry-run where useful, with synthetic configuration only. Inspect bundles and logs for secret leakage without printing secrets. No remote deployment, including preview deployment, is authorized.
- Prepare a concise operator checklist for first 4.0.0 deployment and rollback, including stop conditions and verification of both Workers. Leave automated deployment and GitHub integration to TASK-065.

## 4. Authentication and HTTP security

Review TASK-072 evidence and identify missing checks. Use synthetic signed tokens and local fixtures for targeted tests if needed; do not add a production authentication bypass or persist private keys.

Prepare Phase B checks for actual Access-protected hostname: authenticated and unauthenticated API behavior, session expiration and client handling of redirects or HTML instead of JSON, cookie attributes without cookie values, issuer/audience/signature enforcement, key rotation and JWKS cache behavior, spoofed identity headers, user isolation using synthetic accounts where authorized, and CSRF behavior. Simulate rotation locally rather than rotating real Access keys. Distinguish Access-generated responses from application responses.

Verify production CSP including hydration, navigation and accessibility announcer hash; identify potential Cloudflare-injected scripts. Check no-store on API success/error responses and whether personalized HTML also requires no-store; verify HSTS responsibility and other headers. Do not weaken CSP or change Access settings to make tests pass. If current production runs an older release, label observations accordingly; do not claim they verify the candidate.

## 5. Research recovery

Inspect actual schema, revision/generation identity, retry keys, counters and pagination cursors. Design a recovery runbook covering:

- Incident identification, affected user/object, authorization, write quiescence and backup/bookmark selection.
- Supported PITR APIs, actual plan entitlement and retention; distinguish D1 from Durable Object SQLite recovery.
- Restore and restart semantics, integrity checks, summary/counter reconciliation and isolation from other objects.
- Explicit renewal of generation identity after restore before writes resume, using a supported mechanism; do not assume generation stored in the restored database survives rollback. If no safe mechanism exists, report a blocker and propose a minimal separately approved correction. Do not add a public admin endpoint.
- Rejection of stale revisions/cursors and handling of retry keys acknowledged after the recovery point. Do not promise exactly-once behavior across recovery.
- Undo/rollback limitations, recovery point and recovery time objectives (measured or explicitly unknown), operator decision and post-recovery verification.

Use local synthetic experiments for applicable invariants. Remote restore, undo, restart, object deletion or creation of temporary Workers require separate explicit approval with exact scope. Never restore production user data as an experiment.

## 6. Valuation backup and recovery

Review existing user-scoped KV documents for Watchlists and Target Prices. Prepare a minimal backup/export and restore procedure using native tooling where feasible. Preserve exact keys, values, active selection, retained prices and user identity; do not normalize legacy keys or silently truncate over-limit documents. Validate backups using synthetic data, including malformed data, missing documents and partial restore failure. Specify secure storage, access, retention, verification, rollback and deletion of backup copies. Do not commit raw exports or user identifiers.

KV lacks atomic multi-document restore and compare-and-swap. Explain how writes must be quiesced and how partial failure and eventual consistency are handled; do not claim atomic snapshots or restores. No production export, read, write or restore by the agent without explicit approval. A user-operated read-only check may be proposed using aggregate results only. Keep SDI-02 mitigated, not resolved, and SDI-03 documented for uninspected legacy data; neither risk is accepted by this task.

## 7. Capacity, provider bounds and cost (SDI-07)

Review current Cloudflare Free-plan documentation and distinguish account-wide quotas, per-object limits, daily requests/reads/writes, storage and log ingestion. Dashboard evidence is required for account-specific entitlement and billing; do not infer it from public docs. No paid upgrade.

Measure representative and worst permitted workloads locally using synthetic data and mocked providers: empty watchlist, typical watchlist, 1,000-stock watchlist, 50 watchlists, 5,000 retained prices, Research summary/history and mutations. Do not generate maximum-size production objects or issue bulk real Yahoo requests. Quantify KV reads/writes, DO RPC and SQL rows, serialized sizes, provider batch sizes, request counts, concurrency, retries/timeouts and failure behavior. Distinguish measured results, estimates and unknowns. Include the extra KV read from TASK-070. Check that empty and USD-only cases avoid unnecessary provider calls where applicable.

Assess Yahoo batch/rate bounds, provider throttling, partial failures and request amplification. Use bounded local experiments and existing provider documentation; any real-provider load experiment requires explicit approval and a request budget. Do not invent a provider quota or guarantee. Recommend minimal remediation if needed, with a separate approval before implementation.

## 8. Observability and operational procedures

Review existing diagnostics and Cloudflare logging configuration. Identify useful signals for auth failures, persistence failures, provider degradation, conflicts, capacity and deployment failures. Verify that tokens, secrets, raw user identifiers and private financial data are not unnecessarily logged or exported. Distinguish actual log fields from proposed changes. Document how the owner can inspect health and troubleshoot failures without adding monitoring infrastructure, new endpoints or paid services. Record the unresolved historical UUID fixture provenance without exposing its value or assuming it is synthetic.

## 9. Phase A deliverables and approval gate

Update existing operations deployment/diagnostics guides and ROADMAP in place where facts or procedures change. Add a concise operational assessment and recovery plan to the TASK-056 record; create a dedicated recovery guide only if necessary for a usable standalone runbook. Keep ARCHITECTURE.md a current architecture description, not a task log.

Provide a table of checks with PASS, FAIL, PARTIAL, NOT VERIFIED or NOT APPLICABLE, evidence, limitations and release impact. List exact proposed Phase B actions, target environment, resource names to be confirmed, synthetic data, expected cost/request budget, cleanup, and separate approvals for any remote mutation. Prefer an isolated preview or temporary environment for candidate verification; if unavailable, defer deployed-candidate checks to a separately approved release procedure. Existing production observations cannot prove candidate behavior.

Stop after Phase A. TASK-056 stays Ready. Do not start TASK-057 or TASK-065. Product Owner must approve Phase B scope and any residual-risk decisions separately.

## 10. Phase B — Remote verification (executed; record in the Phase B specification)

After explicit approval, execute only the agreed checks. Prefer owner-operated dashboard/browser checks and aggregate evidence. Do not request tokens, cookies, private keys or production exports in chat or commit them. Verify account limits and usage, actual binding and private Worker exposure, Access and security behavior, and approved synthetic recovery tests. Separate read-only checks from remote creation/deployment, restore and deletion approvals. Do not bypass Access, change jurisdiction, alter production data, upgrade plans or enable new public endpoints. If a candidate environment cannot be verified safely, record the remaining release gate rather than claiming success.

Record exact evidence, environment/version, failures, cleanup and unresolved items. A successful local assessment is not remote verification.

## 11. Verification policy

Follow CLAUDE.md: targeted unit/integration/E2E checks only where justified by the investigation. For documentation-only changes, verify links, formatting and consistency; no routine full local suites. Preserve failed logs/traces before reruns. No arbitrary sleeps, increased retries/timeouts, weakened assertions or disabled gates. Use real workerd for relevant storage experiments. Full regression, dependency checks and CodeQL remain GitHub CI responsibilities. Report local versus pending CI separately.

## 12. Acceptance criteria

1. Current deployment topology and operational constraints verified against source/configuration.
2. Practical deployment and rollback procedure with partial-failure handling.
3. Research recovery procedure addresses generation renewal, stale clients, retry loss and isolation, or explicitly identifies blockers.
4. Valuation backup/restore procedure addresses consistency, privacy and partial failure.
5. Resource and Yahoo request bounds assessed with reproducible measurements and clearly labeled unknowns.
6. Authentication/HTTP checks distinguish local built Worker, current deployed version and candidate verification.
7. Free-tier and remote exposure claims supported by appropriate evidence or explicitly unverified.
8. SDI-07 disposition and all outstanding release risks documented; no implicit risk acceptance.
9. Phase B approved scope completed or explicitly deferred by Product Owner with remaining release gates recorded.
10. Documentation concise, consistent and operationally usable; no unnecessary infrastructure code.

Final verdict: READY FOR NEXT REVIEW, CONDITIONAL or BLOCKED. Explain release blockers separately from task completion. Done means technical completion of agreed scope, not CI success, Product Owner acceptance or release approval.

## 13. Non-goals and restrictions

No application refactoring, new dependencies, permanent diagnostic scripts, persistence migration, new admin API, CI/CD changes, paid services or autonomous remote operations. No production data access or mutation, deployment, restore, deletion, settings changes or key rotation without separate explicit approval. No staging, committing, pushing, merging, stash or other Git-state changes. Stop and report if remediation is necessary. Preserve existing Security Gates and architecture decisions.

## 14. Phase A record (2026-12-20)

**State:** Phase A complete locally; **stopped at the approval gate** (§9). The task stays `Ready`. Nothing
remote was read, created, changed or deleted; no production data was accessed; Phase B is not started.
This record is an assessment, not a release approval and not a risk acceptance.

### Baseline

| Item | Value |
| --- | --- |
| Branch, commit | `feature/056-Operational-Readiness-and-Recovery` at `ddc70ba` (the task specification on top of the TASK-072 merge, PR #29); working tree clean at the start |
| Runtime | Node.js 26.8.1 (CI pins 24.24.0), Wrangler 4.172.1 (4.176.0 available, not upgraded), `workerd` 1.20261207.1, Miniflare 5.20261207.1, `@sveltejs/kit` 3.1.1, adapter 8.0.2, `svelte` 5.57.1, `jose` 6.2.12, `yahoo-finance2` 4.0.2, `@cloudflare/vitest-plugin` 1.11.1; compatibility date 2026-09-03 for both Workers |
| Predecessors | TASK-055, 069, 070, 071 and 072 are `Done` **locally**; the repository records their GitHub CI and Product Owner acceptance as **pending**. Their merges (PR #28, #29) are not treated as acceptance, and no CI result was verified here. TASK-071's residual-risk confirmation is still not recorded. |
| Deployed production version | Unknown (not recorded in the repository). Every statement below about the deployed system describes configuration or documentation, not an observation. |

Sources read: CLAUDE.md, ARCHITECTURE.md, ROADMAP, ADR-003/004/013–016, the decision register, the
development, deployment and diagnostics guides, the Research API contract, the TASK-048a/048b reports,
the TASK-049/050/054/055/067/070/071/072 records, the source of both Workers, both Wrangler configurations,
the deploy and dev scripts, the provider adapters, the installed `yahoo-finance2` and Wrangler sources, and
Cloudflare's current documentation (fetched 2026-12-20: Durable Objects SQLite storage API, limits and
pricing; KV limits, pricing and consistency; Workers limits, rollbacks and Workers Logs; Access cookie and
JWT validation pages). Documentation is labelled **documented**; nothing account-specific is inferred
from it.

### Check table

Status: PASS, FAIL, PARTIAL, NOT VERIFIED, NOT APPLICABLE. "Release impact" names the 4.0.0 consequence,
not a decision.

| # | Check | Status | Evidence | Limitations | Release impact |
| --- | --- | --- | --- | --- | --- |
| C1 | Topology and bindings match the documentation | PASS | Both `wrangler.jsonc` read; `wrangler deploy --dry-run` of both lists `RESEARCH_STORE (ResearchStore, defined in watchlist-research-store)`, `WATCHLIST_KV`, `ASSETS`, `RESEARCH_STORE_JURISDICTION ("eu")`; storage Worker: own class, migration `v1`, `workers_dev`/`preview_urls` false, no routes, observability on | Configuration only | — |
| C2 | Generated types | PASS | `npm run build` and `npm run check` run `wrangler types --check` against both configurations | — | — |
| C3 | Ordered, fail-fast deploy | PARTIAL | `npm run deploy -- --dry-run` prints build → research-store → app; `scripts/deploy-ordered.spec.ts` covers stop-on-failure (TASK-049); Wrangler source: missing required Secrets reject the deploy | Never run against Cloudflare; no pre-flight checks in the script (supplied by the checklist) | Gate: first real run is the release itself or Phase B |
| C4 | Storage Worker private | PARTIAL | Configuration; `surface.test.ts` (default handler `404` for every method, path, body) passed on local `workerd`; TASK-048b spike: `error code: 1042` on workers.dev and short preview URL | Deployed exposure **NOT VERIFIED** (residual limitation 3); version-URL pattern still inferred | Gate (deployment checklist step 8, Phase B) |
| C5 | Reproducible build, bundle hygiene | PASS | `npm run build` passed; app bundle 1,755.63 KiB / 282.18 KiB gzip; scans of the dry-run bundles of both Workers and `.svelte-kit/cloudflare` (source maps excluded): no PEM key, JWT, bearer token, `*.cloudflareaccess.com` host, JWK private parameter or `local-development-user`; `LOCAL_DEVELOPMENT_ONLY_DEFAULT_NAMESPACE` present only as the factory's comparison constant (expected) | Pattern scan, not a full secret scanner (CI and native scanning cover the repository) | — |
| C6 | Schema forward-only, newer schema refused, migration rollback | PASS | `schema.test.ts` (11 tests, including the five-method RPC surface and generation renewal) on real `workerd` | Local only | — |
| C7 | RPC compatibility during rollout | PARTIAL | Additive RPC rule in code and docs; TASK-048b exercised old-app/new-store remotely with spike Workers | Breaking RPC rollout and binding to a not-yet-deployed script untested (residual limitation 7) | Documented as unsupported |
| C8 | Application rollback | PARTIAL | Cloudflare rollback documentation: code only, no data or bindings; blocked across a Durable Object class lifecycle change | Never exercised for these Workers | Documented in the deployment guide |
| C9 | Authenticated built-Worker round trip | PASS (local, reused) | TASK-072 record: synthetic RS256 tokens, local JWKS, KV and Durable Object append/replay/conflict, isolation, `no-store` | Not repeated (no change since); not remote | — |
| C10 | JWKS rotation and endpoint failure | PASS (local simulation) | Temporary spec (deleted) against the production factory and a local JWKS server: see *Authentication* below | Real Access rotation not observed | Low finding A1 |
| C11 | Deployed Access coverage, cookies, headers, CSP, session expiry, spoofed headers | NOT VERIFIED | — | Needs Phase B; current production (unknown version) cannot prove the candidate | Gate |
| C12 | Research PITR and generation renewal | **FAIL** | No code path can restore an object or call `renewGeneration` in a deployed Worker (blocker R1) | — | **Blocker** for a Research recovery capability; release decision R1 |
| C13 | Recovery invariants (stale generation, cursor, retry; isolation) | PASS (local simulation) | `recovery.test.ts` (3 tests) on real `workerd` | Simulated restore (table copy), not real PITR | — |
| C14 | PITR entitlement, retention, time-based bookmarks, undo | NOT VERIFIED | Documented 30 days, no plan restriction stated, not in local development; TASK-048b: restore-to-bookmark worked, `getBookmarkForTime` failed | — | Part of R1 |
| C15 | Valuation backup/restore procedure | PASS (local synthetic) | Native Wrangler, local isolated KV: see *Valuation* below | Never run remotely; remote propagation timing unmeasured | — |
| C16 | Valuation resource bounds | PASS (measured locally) | Temporary route-level measurement (deleted): see *Capacity* below | Mocked providers; no CPU measurement | — |
| C17 | Yahoo batch and rate bounds (SDI-07) | NOT VERIFIED | Local: one unchunked batch, URL size measured; no retries, no timeout | Real provider acceptance and throttling unknown | Gate (SDI-07) |
| C18 | Research resource costs | PASS (measured locally, reused) | TASK-049 §16.7 (`measurement.test.ts` passed again) | SQL counters, not billing | Billing NOT VERIFIED (residual limitation 1) |
| C19 | Free-plan entitlements and billing for this account | NOT VERIFIED | Public documentation only (below); TASK-048b owner observations dated 2026-12-11 | Dashboard evidence required | Gate |
| C20 | Logging of secrets, identities, financial data | PARTIAL | Application allowlist (code, ARCHITECTURE §13.2); platform invocation logs documented to contain URLs, headers (heuristically redacted), client IPs | Not inspected on the account | Open decision O-LOG |
| C21 | Workers Free CPU limit (10 ms per request) for a 1,000-stock composition | NOT VERIFIED | — | `workerd` locally does not reproduce production CPU accounting | Gate (Phase B observation) |
| C22 | HSTS | NOT APPLICABLE (application) | `.dev` TLD is HSTS-preloaded; application sets none (TASK-072) | A custom domain would need the edge setting | — |
| C23 | Remote Durable Object EU placement | NOT VERIFIED | Documented guarantee; TASK-048b: `ctx.id.jurisdiction === "eu"` on a spike object | Physical residency not verifiable | Residual limitation 4 (unchanged) |

### Deployment and runtime findings

- **D1 (Info).** The production composition is two Workers on one account: `watchlist` (public
  `workers.dev`, Access-protected, Secrets, KV, Durable Object binding by `script_name`) and
  `watchlist-research-store` (no public surface by configuration, class `ResearchStore`, migration `v1`,
  observability on, no variables or Secrets). The app compiles in the local-only jurisdiction value as a
  comparison constant; only a deployed variable set to that exact value could select the default namespace,
  and committed configuration replaces dashboard variables on every deploy. The checklist verifies `"eu"`.
- **D2 (Low).** `deploy-ordered.mjs` has no pre-flight checks (account, existing Workers, Secrets).
  Wrangler's own required-Secret validation and the checklist cover this; no code change proposed.
- **D3 (Info).** A storage-Worker rollback is impossible across the first migration, and Cloudflare blocks
  rollbacks across class lifecycle changes. A storage rollback past a later schema migration makes the
  affected objects unavailable, never resets them. Both are documented in the deployment guide.
- **D4 (Info).** During a switch between 3.x and 4.0.0, a page of one version may call the other; the
  known incompatible case (`DELETE /api/watchlists/active`) fails as `405` without effect.
- **D5 (Info).** No outbound request has a timeout or retry: Yahoo (`yahoo-finance2` 4.0.2: timeout
  commented out, queue concurrency 4, no retry), Frankfurter and the Durable Object RPC. A hanging provider
  holds the request until the platform ends it. Not a 4.0.0 change; recorded for SDI-07.

Delivered: [deployment guide](../operations/deployment.md) with the first 4.0.0 deployment checklist,
stop conditions, verification of both Workers, partial-failure table, compatibility and migration rules and
the rollback procedure.

### Authentication and HTTP security

Three environments are kept apart:

| Environment | What is known | Status |
| --- | --- | --- |
| Local built Worker (`workerd`) | TASK-072: default-deny `401` before routing, RS256-only, mandatory finite `exp`, issuer/audience/signature, subject policy, spoofed `?userId=`/`X-User-Id`/Access email header ignored, `no-store` on every API status class, security headers, nonce CSP with the announcer hash, static asset caching unchanged, CSRF `403` and `308` first | PASS (reused, not repeated) |
| Current deployed production | Version unknown; if it predates TASK-072 it has none of the hardened headers or the default-deny hook. Access behaviour last observed in TASK-028 (login, allowlist) | NOT VERIFIED; any observation must be labelled with its version and cannot prove the candidate |
| 4.0.0 candidate on Cloudflare | Nothing observed | NOT VERIFIED (Phase B) |

Additional local evidence (TASK-056): a temporary spec drove `createCloudflareAccessJwtAuthenticationContext`
against a local HTTP JWKS with synthetic in-memory keys (deleted afterwards). Results: first token: 1 JWKS
fetch; cached: 0; **token with a new `kid` 5 s after the last fetch: unauthenticated** (`jose`'s 30 s
cooldown); after 30 s: refetch and authenticated; old key during overlap: authenticated; old key removed and
cache expired: unauthenticated; endpoint failing with a fresh cache: authenticated; failing after the 10-minute
cache: unauthenticated (fail closed); endpoint recovered: authenticated.

- **A1 (Low).** Access rotates its signing key every 6 weeks by default and publishes the current and the
  previous key (documented). If the new key is not in an isolate's cached set and that isolate fetched the
  set less than 30 s earlier, requests signed with the new key get `401` for up to 30 s. Self-healing;
  no change proposed. Phase B cannot trigger a real rotation (not authorized); it is observed only if it
  happens.
- **A2 (Low, code inspection).** On an expired Access session, `fetch` follows the redirect to the
  cross-origin team domain, which `connect-src 'self'` and CORS block: both clients report `NETWORK_ERROR`
  ("Unable to reach the server"), which is misleading but safe. Research treats it as an unknown outcome and
  keeps the frozen retry, which is correct because Access stops the request before the application. If
  Access instead answers `200` with HTML at the same origin, the Valuation client's `response.json()` throws
  a parse error that is not mapped to `WatchlistApiError` (the Research client maps it to
  `INVALID_RESPONSE`). Which Access actually does is a Phase B observation; remediation only if observed.
- **Cookie, headers, CSP on the hostname**: documented Access defaults (`CF_Authorization`, HttpOnly
  required on the team domain, SameSite admin-configurable on the application domain) are not evidence for
  this account. Edge-injected scripts would be blocked by `script-src 'self'`; whether any is active is
  unverified.

### Research recovery blocker (R1)

**Finding.** Cloudflare's point-in-time recovery for SQLite-backed Durable Objects is an in-object API
(`getCurrentBookmark`, `getBookmarkForTime`, `onNextSessionRestoreBookmark`, then `ctx.abort()`); no
dashboard, Wrangler or REST restore is documented (D1 Time Travel does not apply). The deployed storage
Worker exposes only the five data operations, `renewGeneration` is unreachable by design, and no
maintenance gate exists. Therefore **no supported mechanism exists today to quiesce one object, restore it,
renew its generation or verify it in production**. ADR-015 requires renewal before reopening; restoring
without it reproduces the stale-edit hazard (`recovery.test.ts`). This is a blocker for a Research recovery
capability, not for the rest of the system. Additional gaps: time-based bookmarks failed in TASK-048b,
undo and retention untested, no bookmark of any production object is recorded, and
`src/research-store/integrity.ts` is test-only, so post-recovery integrity cannot be checked remotely.

Schema facts checked for the runbook: `store_state` (one row: `generation`, `revision`, `symbol_count`),
`review` (create identity `create_generation`/`create_key`/`create_hash`; latest edit identity), unique
retry indexes scoped by generation, `symbol_summary` (maintained `review_count`, `state_revision`,
correction context), cursors bound to generation, symbol and state revision. Every retry lookup and every
cursor is generation-scoped, so renewal makes all pre-restore expectations inert (verified locally).

**Options (none implemented; a separate Product Owner decision and task are required):**

1. **Configuration-driven maintenance plan inside the storage Worker** (recommended for evaluation). A
   storage-Worker-only Secret (for example `RESEARCH_RECOVERY_PLAN`: plan ID, target object ID, phase,
   bookmark) is read in the `ResearchStore` constructor under `blockConcurrencyWhile`, only for the
   targeted object: phase `quiesce` fails every RPC to it (the user sees *Research unavailable*; other
   objects and Valuation are unaffected); `restore` arms the bookmark and aborts (re-arming the same
   bookmark is harmless while writes are refused); `renew` calls `renewGeneration` once, writing the plan ID
   to `meta` in the same transaction so it is not repeated; removing the Secret reopens the object. It adds
   no RPC method and no HTTP route, and logs only a closed event (plan ID, phase). Open questions: how the
   operator derives the object ID from the user's `sub` without exposing it, how the object is woken (the
   user's next request), where a bookmark comes from (time-based lookup is unverified), and the cost of a
   new storage-Worker version per phase. Needs unit and `workerd` tests (PITR itself is untestable locally)
   and a remote synthetic rehearsal.
2. **Guarded RPC method** on `ResearchStore`. Simpler to call, but every public method is reachable by any
   bound Worker; it contradicts the current ARCHITECTURE rule and ADR-013/ADR-015 wording and would need
   an ADR change.
3. **No Research point-in-time recovery for 4.0.0**, as an explicit residual-risk decision. Cloudflare's
   own durability applies; the documented `cf durable-objects export` (untested) could serve as a
   forensic copy, without any restore path.

**Proposed minimal correction:** decide between option 1 and option 3 before 4.0.0. Option 2 is not
recommended. Runbook (target procedure, blocked parts marked): [backup and recovery](../operations/recovery.md#research).
RPO and RTO: **unknown**.

### Valuation backup and restore

Validated locally with native Wrangler (`kv key list --prefix`, `kv key get`, `kv bulk get`, `kv key put
--path`, against an isolated `--local --persist-to /tmp/...` store; synthetic users; temporary files deleted):

| Case | Result |
| --- | --- |
| Over-limit legacy-shaped Watchlists document (51 lists, lowercase symbol, non-ASCII names, unusual whitespace and key order), 4,215 bytes | Backup and restore byte-identical (SHA-256) |
| Target Prices with 5,002 entries including a lowercase key, 131,064 bytes | Byte-identical |
| Malformed stored value | Backed up byte-identically (validation must flag it, not repair it) |
| **Missing key** | `kv key get` exits `0` and writes `Value not found` to stdout (16 bytes). **Finding V1:** a naive backup would turn an absent document into a corrupt one. `kv key list --prefix` lists only existing keys; `kv bulk get` returns `value: null` |
| Partial restore (second `put` fails) | Mixed state observed (Watchlists restored, Target Prices absent); repeating the failed `put` restored both byte-exactly |
| Isolation | Second synthetic user unchanged |

KV offers no snapshot, no atomic multi-key restore and no compare-and-swap; propagation can take 60 s or
more (documented). The runbook therefore requires quiescing writes, a pre-restore backup as the rollback, a
manifest, per-key verification after propagation and an explicit absent-key record. The application has no
write freeze; the platform-native one is an Access policy change, which needs its own approval.
**SDI-02** stays mitigated, not resolved; **SDI-03** stays a documented limitation for uninspected legacy
data; neither is accepted here. A user-operated read-only check is possible with the backup procedure's
first two steps, reporting only aggregate counts.

### Capacity, provider bounds and cost (SDI-07)

**Measured locally** (temporary route-level spec, deleted: real handlers, services, KV repositories,
`yahoo-finance2` and the Frankfurter adapter; counting in-memory KV; a fake `fetch` imitating Yahoo's
cookie, crumb and quote endpoints and Frankfurter):

| Operation | KV reads / writes | Provider requests | Notes |
| --- | --- | --- | --- |
| Compose, empty Watchlist | 2 / 0 | none | — |
| Compose, 25 stocks, cold isolate | 2 / 0 | 4: Yahoo cookie page, crumb, one 25-symbol batch; Frankfurter 1 | Response 5,288 B |
| Same, warm isolate | 2 / 0 | 2 | Cookie and crumb cached per isolate (module-level cookie jar) |
| Compose, USD-only | 2 / 0 | Yahoo 1, **Frankfurter 0** | — |
| Compose, 1,000 stocks (≤ 7-character symbols) | 2 / 0 | One batch of 1,000; URL 8,966 B; Frankfurter 1 | Response 213,103 B; Watchlists document 8,973 B, Target Prices 22,727 B |
| Compose, 1,000 stocks of 20 characters (grammar maximum) | 2 / 0 | One batch; **URL 23,076 B** | Above the documented 16 KB Workers URL size; whether it applies to outbound URLs, and Yahoo's own limit, are unknown |
| Allocation, 1,000 stocks | 2 / 0 | as compose | Response 68,758 B |
| Metadata, 50 × 1,000 stocks + 5,000 prices | 1 / 0 | none | Documents 448,565 B and 118,365 B; response 3,465 B |
| Create at 50 / new price at 5,000 | 1 / 0 | none | `409`, no write, no quote |
| Select active (max document) | 1 / 1 | none | Rewrites the whole 448,567 B document |
| Price update / clear at the limit | 1 / 1 | 1 quote / none | — |
| Add stock (TASK-070) | 4 / 1 | resolve 1 + batch 1 (+ FX) | 2 reads before the write (TASK-070's extra read), 2 for the composed response |
| Add stock, duplicate | 1 / 0 | none | `409` before the provider |
| Remove stock | 3 / 1 | compose | — |
| Yahoo `429` or network error on compose | 2 / 0 | 1 attempt, no retry | `503 MARKET_DATA_UNAVAILABLE`; a price save still succeeds with a warning |

Research (reused from TASK-049 §16.7, re-run: `measurement.test.ts` passed): summaries of 1,000 symbols
read 1,001 rows, an append writes 5 rows and reads up to 216, replays write 0; every Research request is one
RPC (one Durable Object request) plus one KV read for summaries only. Subrequests per invocation stay below
10 in every measured case (Free: 50; KV calls count). Yahoo consent redirects for EU-located requests
(possible inside `getCrumb`) were not simulated.

**Documented Free-plan limits (public docs, 2026-12-20; account entitlement NOT VERIFIED):** Workers
100,000 requests/day, 10 ms CPU per request, 50 subrequests, 6 simultaneous connections, 128 MB; KV
100,000 reads, 1,000 writes, 1,000 deletes, 1,000 lists per day, 1 GB storage, 1,000 operations per
invocation; Durable Objects 100,000 requests (each RPC call is one), 13,000 GB-s, 5 M rows read, 100,000
rows written per day, 5 GB total storage, per-object 10 GB in the limits table but 1 GB in the FAQ for Free
(the 1 GB planning ceiling and the 500,000,000-byte budget are unchanged); storage billing was announced
for 2026-01-07 and its current state is not stated; Workers Logs 0.5 GB/day, 7 days, Observability pricing
from 2026-12-01.

**Estimates** (from the measurements; not billing): a typical session of page, metadata, composition and
summaries is about 4 Worker requests, 4 KV reads, 1 Durable Object request and N+1 rows. The binding Free
quota for an active user is **KV writes**: every Valuation mutation is one write, so for example setting
1,000 Target Prices in one day exhausts the account's allowance and later writes fail with
`PERSISTENCE_ERROR` until 00:00 UTC. Research rows written allow about 20,000 appends per day.

**Unknowns:** Yahoo's accepted batch size, URL limit and throttling (no official documentation; no quota is
invented); CPU time of a 1,000-stock composition against the 10 ms Free limit; consent-flow amplification;
billing of SQL counters.

**SDI-07 disposition (proposed, not decided):** still **Gate**. Proposed Phase B measurement: one
synthetic 1,000-symbol batch through the candidate (budget below), reading status, CPU time and wall time
from the invocation log. Remediation only if it fails: chunking inside `YahooFinanceAdapter.getQuotes`
(for example 200 symbols per request, sequential), a separately approved change; no remediation started.

### Observability

Actual application fields: ARCHITECTURE §13.2 (allowlist; symbols included; no tokens, user IDs, emails,
Target Prices, review text). Storage Worker: `research_store_failure` with operation and closed category.
Platform invocation logs (documented, not inspected): URL and path (Watchlist IDs, symbols), headers with
heuristic redaction, client IPs, `cf` properties; no bodies. **O-LOG (open, Product Owner):** keep invocation
logs as they are, or reduce them (`invocation_logs: false` or sampling), trading per-request status
evidence for less personal data. No change made. Owner health inspection without new infrastructure:
[diagnostics guide](../operations/diagnostics.md), *Health signals*.

**Historical UUID fixture provenance (SDI-11):** still unresolved; the value appears in two unit-test
fixtures and one task document. It is not reproduced here and is not assumed to be synthetic; the Product
Owner confirms its origin.

### Outstanding release risks (none accepted by this task)

| Risk | State | Owner |
| --- | --- | --- |
| R1 Research recovery mechanism | Blocker for recovery; option decision open | Product Owner |
| SDI-02 KV lost updates | Mitigated by TASK-070, residual open | Product Owner |
| SDI-03 legacy symbols | Documented limitation; residual-risk confirmation open | Product Owner |
| SDI-07 Yahoo bounds, CPU of large compositions | Gate; Phase B measurement proposed | Phase B / TASK-058 |
| SDI-11 UUID provenance | Open | Product Owner |
| Deployed Access, headers, CSP, cookie, session expiry (SDI-12) | NOT VERIFIED | Phase B |
| Storage Worker exposure, EU placement | NOT VERIFIED / documented only | Phase B, deployment checklist |
| Free-plan entitlement, DO storage billing, billing equivalence | NOT VERIFIED | Phase B (dashboard) |
| Ordered deployment never run | Gate | Phase B or release |
| O-LOG platform log content | Open decision | Product Owner |
| A1, A2, D2, D5, V1 | Low or Info; documented; no change proposed except as noted | — |

### Proposed Phase B (not authorized; each line needs its own approval)

Target environment: preferably an **isolated temporary candidate** on the existing Free account, so no
production resource or data is touched. Resource names are proposals to be confirmed: Workers
`watchlist-candidate` and `watchlist-candidate-research-store`, a temporary KV namespace
`watchlist-candidate-kv`, and an Access application for the candidate's `workers.dev` hostname. The
candidate needs temporary configuration files outside the repository (other names, the temporary KV ID,
the store's `script_name`); nothing is committed. If the Product Owner does not want a candidate
environment, B3–B5 are deferred to the separately approved release procedure (TASK-058) and remain gates.

| Step | Kind | Actions | Data and budget | Cleanup |
| --- | --- | --- | --- | --- |
| B1 | Owner, read-only, dashboard | Plan (Free), Workers inventory (expect no `watchlist-research-store`), usage for Workers, KV, Durable Objects and logs, Billing (DO storage billing, Observability pricing), any per-object storage statement | Aggregates only; no IDs or values in chat | — |
| B2 | Owner, read-only, **current production** (label with its version) | Access application covers the whole `workers.dev` hostname; unauthenticated `curl -sI` of `/` and `/api/watchlists` returns an Access response (redirect or `403`), not the application's `401`; in the browser: `CF_Authorization` attributes (HttpOnly, Secure, SameSite, Domain, Path; never the value), document and API response headers, CSP console, `/cdn-cgi/` scripts; after deleting the cookie in one tab: what an API action returns and what the UI shows | No data change | — |
| B3 | Remote creation (approval 1) | Create the temporary KV namespace and the Access application; deploy the candidate storage Worker, then the app, with the ordered script against the temporary configuration; set the two Secrets on the candidate app | Synthetic only. Expected cost 0 on Free | Approval 4 |
| B4 | Candidate verification (approval 2) | Checklist steps 8–10 on the candidate (exposure, `1042`, headers, CSP, `no-store`, session expiry, spoofed headers from the browser console, Research append and reload, conflict from two tabs); dashboard: Durable Object namespace and jurisdiction | ≤ 500 Worker requests, ≤ 50 KV writes, ≤ 500 Durable Object requests, ≤ 2,000 rows written; a second allowlisted synthetic account only if the owner has one | Approval 4 |
| B5 | Real-provider measurement (approval 3) | Seed one 1,000-symbol Watchlist of real equity symbols into the **temporary** KV with one `kv key put` (not 1,000 additions), compose it at most 3 times and read status, CPU and wall time from the invocation log | ≤ 3 Yahoo batches + crumb requests, ≤ 3 Frankfurter requests | Approval 4 |
| B6 | Deletion (approval 4) | Delete the candidate app, then the candidate storage Worker (deletes only its synthetic objects), the temporary KV namespace and the Access application; verify `10007` / `1042` | — | — |
| — | Not proposed | Research PITR rehearsal (needs R1 first), JWKS rotation, production restore, any production data access | — | — |

Stop conditions for every step: a paid prompt, an unexpected resource, a public URL on a storage Worker,
any production resource affected, or a result that contradicts this record.

### Local verification (TASK-056)

| Check | Result |
| --- | --- |
| `npm run test:integration -- tests/integration/measurement.test.ts tests/integration/recovery.test.ts tests/integration/schema.test.ts tests/integration/surface.test.ts` (real `workerd`) | 4 files, 20 tests passed; the logged `UnsupportedSchemaVersionError` comes from the deliberate newer-schema negative control |
| Temporary capacity measurement (route level) and JWKS rotation simulation (Vitest, Node) | Ran once each, results above; both spec files deleted; `git status` clean afterwards |
| Local KV backup/restore experiment (Wrangler `--local`, `/tmp`) | Results above; temporary data deleted |
| `npm run deploy -- --dry-run`, `wrangler deploy --dry-run` (both Workers) | Plan and bindings as expected; nothing uploaded |
| `npm run build` | Passed |
| `npm run check`, `npm run lint` | See the completion report |

Not run, by policy: the complete unit, integration and E2E suites (documentation-only change; no
user-visible behaviour changed), coverage, Dependency Audit and Review, CodeQL, CI Gate. **Pending in CI.**

### Acceptance criteria (Phase A)

1. Met (configuration and dry-run evidence; remote exposure NOT VERIFIED).
2. Met: deployment checklist, partial-failure table, rollback procedure.
3. Met by **identifying blocker R1**, with the procedure's target steps, stale-client and retry-loss handling
   and isolation documented and verified locally.
4. Met: Valuation procedure validated locally, including consistency, privacy and partial failure.
5. Met for local measurements; unknowns labelled.
6. Met: the three environments are kept apart; deployed and candidate states NOT VERIFIED.
7. Met: every Free-tier and exposure claim is labelled documented or NOT VERIFIED.
8. Met: SDI-07 disposition proposed (Gate) and all risks listed; nothing accepted.
9. **Not met yet:** Phase B awaits Product Owner approval or explicit deferral.
10. Met: no infrastructure code or permanent script added.

**Verdict: CONDITIONAL.** Phase A is complete. The task cannot be `Done` until the Product Owner approves
or defers Phase B (criterion 9). Release blockers, kept apart from task completion: R1 (decision), the
deployed and candidate verifications, and SDI-07.


## 15. Completion (2026-12-25)

Phase B was approved and executed in steps B0–B7 under its own specification and record:
[TASK-056 Phase B](056-phase-b-remote-operational-verification.md), gate summary in
[§23.6](056-phase-b-remote-operational-verification.md#236-phase-b-gate-summary-and-verdict).

- **Criterion 9: met.**
  - The approved Phase B scope is complete.
  - B4 was stopped by a Product Owner decision, and its remaining checks were deferred after 4.0.0.
  - The candidate was removed in B7 (Approval D, 2026-12-25).
- **Criteria 1, 6 and 7:** now also backed by remote evidence (candidate and production); EU physical
  placement and billing are still NOT VERIFIED.
- **Release:** 4.0.0 is in production and accepted
  ([TASK-058](058-production-deployment.md#23-product-owner-acceptance-and-release-completion-approval-c-2026-12-25)).
- **Final verdict: CONDITIONAL.** Explicit, temporarily accepted limitations remain: R1 at maximum
  capacity (TASK-077), SDI-07 beyond the demonstrated scope and Workers Free CPU (TASK-078), billing
  and EU placement. None is resolved. Status `Done` records technical completion. It is not a
  resolution of these risks.
