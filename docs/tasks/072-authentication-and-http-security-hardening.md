# TASK-072 — Authentication and HTTP Security Hardening

**Status:** Done  
**Related findings:** SDI-04, SDI-05, SDI-06 (TASK-055)  
**Target release:** 4.0.0

## 1. Objective

Strengthen the existing authentication and HTTP security boundaries using native SvelteKit, Cloudflare and existing JWT-library capabilities. Prefer small, centralized changes over new middleware frameworks. Preserve existing business behaviour and persistence architecture.

## 2. Preconditions and baseline

Read CLAUDE.md, ARCHITECTURE.md, the security audit, relevant ADRs, ROADMAP.md and the current source. Verify the current branch and working tree without modifying Git state. Record actual acceptance status of preceding tasks; do not infer acceptance from technical completion. Identify every API route, authentication path, error response and existing security header. Verify current Cloudflare Access JWT requirements against official documentation and the installed JWT library. Establish baseline tests before changing behaviour. If the proposed policy conflicts with a documented platform requirement, stop and request a decision.

## 3. SDI-05 — JWT verification

- Explicitly restrict accepted algorithms to the documented Cloudflare Access signing algorithm (expected RS256; verify before implementation). Never derive the allowlist from the untrusted token header.
- Require a valid finite numeric expiration claim (`exp`) and reject expired tokens using the existing library's verification facilities. Preserve existing clock tolerance unless a change is justified and approved.
- Preserve signature verification, trusted JWKS configuration, issuer, audience and TASK-054 subject validation. Do not trust client-supplied identity headers or user IDs as substitutes for verified claims.
- Missing, malformed, unsupported or invalid tokens must fail closed with the existing authentication error contract. Missing or invalid production configuration must never enable development authentication.
- Preserve explicitly supported local development and synthetic test paths; verify that none can be enabled in the deployed Worker through request input.
- Do not log tokens, raw subjects, secrets or sensitive claim values.

## 4. SDI-06 — Default-deny API authentication

Use the existing server hook and authentication helpers to establish a centralized default-deny boundary for `/api` and `/api/` descendants, including future handlers. Use framework-supported route/path semantics; avoid accidental prefix matches such as `/api-example`. Check encoded paths and trailing-slash handling. No public API exception is assumed; inventory any actual exception and obtain approval before allowing it.

Authenticate before invoking protected handlers or accessing persistence or market-data providers. Preserve handler-level identity checks where they provide useful defense in depth; do not undertake a broad handler refactor. Avoid duplicate JWT verification. Preserve user isolation, existing authenticated API contracts and framework CSRF protection. Document any deliberate change in precedence between authentication, routing and method errors (401/403/404/405). Do not weaken same-origin protection or add permissive CORS.

Verify the boundary in the actual built Worker as far as existing synthetic fixtures permit. Full authenticated built-Worker verification remains a TASK-056 release requirement if not demonstrated here.

## 5. SDI-04 — HTTP response security

### Cache policy

Apply `Cache-Control: no-store` to all API responses, including Valuation and Research successes, authentication failures, validation errors, persistence failures and framework-generated API errors where the application controls the response. Cover early returns and thrown errors. Assess authenticated HTML/SSR responses for user-specific data and apply no-store where necessary. Preserve caching of public static assets. Do not claim control over Cloudflare-generated responses outside the Worker. Verify the actual response paths, not just individual handler return values.

### Security headers

Use existing framework facilities and a minimal centralized policy. Evaluate and implement the following baseline where compatible:

- `X-Content-Type-Options: nosniff`.
- `Referrer-Policy: strict-origin-when-cross-origin` (or a stricter compatible policy).
- Clickjacking protection for application documents using `frame-ancestors 'none'` and/or `X-Frame-Options: DENY`, consistent with the actual application embedding requirements.

Assess Content Security Policy using SvelteKit's native CSP configuration. Inventory scripts, styles, fonts, images, connections and development HMR requirements. Do not introduce a blanket `unsafe-inline`, `unsafe-eval` or wildcard policy merely to make tests pass. If a safe enforced CSP requires broader changes, document a concrete proposal and stop for approval on that part rather than shipping an untested restrictive policy. Verify that any implemented CSP does not break hydration or normal application workflows.

Assess HSTS ownership at the Cloudflare edge and Permissions-Policy only where relevant. Do not change remote settings, add preload directives or duplicate/conflict with edge policies. Distinguish application-controlled headers from edge-controlled headers. Preserve response bodies, status codes and existing headers unrelated to security. Avoid new dependencies and custom security frameworks.

## 6. Regression and negative controls

Add focused tests using existing test conventions and synthetic identities:

- Valid signed token; missing expiration; expired token; malformed expiration; disallowed algorithm; invalid signature; wrong issuer/audience; invalid subject; unavailable JWKS/configuration. Use safe local fixtures and demonstrate rejection before protected work.
- Inventory all current API routes and methods, including DELETE operations. Unauthenticated requests cannot reach protected handlers or storage/provider calls. Demonstrate that a newly introduced handler without an explicit auth call would still be protected (temporary fixture or existing test mechanism).
- Authenticated requests preserve user isolation and existing success/error contracts. Verify no duplicate verification per request.
- Verify no-store for representative successes and every relevant error class, including early authentication failures and framework-generated errors. Verify security headers on actual application documents and API responses as applicable; static asset caching remains unaffected.
- Verify existing same-origin/CSRF behaviour and no new permissive CORS behaviour.
- Targeted browser checks for page loading, hydration, Watchlist and Research workflows, and console/CSP errors if header changes affect documents.
- Use local built preview/workerd to verify observable response headers and fail-closed behaviour. Never use real credentials or production data. Record any authenticated end-to-end evidence still missing for TASK-056.

Do not weaken assertions, add arbitrary sleeps, increase retries or disable failOnFlakyTests.

## 7. Scope and non-goals

No changes to KV or Durable Object schemas, keys, jurisdiction, allocation, Target Prices, Research scheduling, UI design, CI workflows, dependencies or deployment architecture unless explicitly approved. SDI-02 residual KV risk, SDI-03 legacy compatibility and SDI-07 provider bounds are separate matters. No production data access, remote configuration changes, secret disclosure or deployment. No staging, commits, pushes, merges, stashes or other Git-state mutations by the agent.

## 8. Verification policy

Follow CLAUDE.md: targeted unit tests for authentication, hooks, routes and affected services; targeted integration tests where real runtime boundaries are affected; targeted E2E tests for affected browser workflows. Run npm run check, npm run lint and npm run build. Run npm audit --audit-level=high and report its actual result. Do not routinely repeat successful suites. Full regression, Dependency Review, CodeQL and CI Gate are verified through GitHub CI after Product Owner push. Report checks not run and why.

## 9. Documentation

Update existing ARCHITECTURE.md sections, relevant ADRs only where necessary, the development guide if operational behaviour changes, ROADMAP.md, the audit report and this task record. Describe actual implemented behaviour, not task history, in ARCHITECTURE.md. Append remediation evidence to SDI-04/05/06 without rewriting original findings. Correct the Research API no-store claim to match verified behaviour. Record any deferred CSP/edge policy and authenticated built-Worker checks explicitly. No separate security guide or new infrastructure scripts.

## 10. Acceptance criteria

1. JWT verification enforces the verified algorithm allowlist and mandatory expiration, preserving existing identity checks.
2. All protected API routes are default-deny, including future handlers without explicit authentication calls.
3. Unauthenticated requests cannot access protected storage or provider operations.
4. API no-store policy is consistent across application-controlled success and error paths; public asset caching remains intact.
5. Minimal compatible security headers are verified; CSP and edge policy decisions are explicit, with no silent weakening.
6. Existing authenticated behaviour, user isolation and CSRF protections are preserved.
7. Targeted verification and static checks pass; unresolved findings are disclosed.
8. Audit and architecture documentation accurately distinguish resolved, mitigated and deferred findings.
9. No unapproved changes outside scope.

## 11. Completion report and stop condition

Report changed files, baseline and final behaviour, security policy choices and their rationale, tests and negative controls, actual response header evidence, unresolved risks and any deviations. Mark Done only for local technical completion when the approved scope is satisfied; remote CI and Product Owner acceptance remain separate. If a security requirement cannot be satisfied without a broader architectural change, record the blocker and keep the affected finding open. Do not infer risk acceptance or release approval. Stop before TASK-056.

## 12. Completion record

**State:** local technical completion only. GitHub CI and Product Owner acceptance are pending. Nothing here
records risk acceptance or a release approval; TASK-056 was not started.

**Baseline (2026-12-20).** Branch `feature/072-Authentication-and-HTTP-Security-Hardening` at `7d8cb82`
(the task specification on top of the TASK-071 merge, PR #28), working tree clean. The repository records
TASK-069, TASK-070 and TASK-071 as `Done` locally with GitHub CI and Product Owner acceptance **pending**;
their merges are not treated as acceptance, and CI status was not verified here. Targeted baseline:
`npx vitest run src/hooks.server.spec.ts src/lib/server/auth src/lib/server/api src/routes`, 13 files,
430 tests passed. The built Worker (`npm run build`, then `wrangler dev` of `_worker.js` with an empty
temporary persistence directory, no secrets) was probed with `curl` before any change:

| Request | Before | After |
| --- | --- | --- |
| `GET /api/watchlists`, unauthenticated or with a garbage token | `401`, no `Cache-Control`, no security headers | `401`, `no-store`, API CSP, `nosniff`, `Referrer-Policy`, `X-Frame-Options: DENY` |
| `GET /api`, `/api/`, `/api/unknown-route` | `404` HTML page | `401` JSON, same headers |
| `GET /%61pi/watchlists` | `401` (routed as `/api/watchlists`) | `401`, same headers |
| `GET /API/watchlists`, `/api-example` | `404` page, no headers | `404` page with document CSP and baseline headers (not API) |
| `GET /api/watchlists/` | `308` to `../watchlists` | unchanged (before the hook) |
| `OPTIONS /api/watchlists` | `405` | `401` (no CORS headers either way) |
| `DELETE /api/watchlists/active` without `Origin` / cross-origin `text/plain` `POST` | `403` CSRF | unchanged (before the hook) |
| `DELETE /api/watchlists/active` same-origin, unauthenticated | `405` | `401` |
| `GET /` | `200`, no CSP or security headers | `200`, enforced CSP with nonce, baseline headers |
| `/_app/immutable/…js`, `/_app/version.json`, `/robots.txt`, missing immutable file | `public, immutable, max-age=31536000`; `no-cache`; `public, max-age=0, must-revalidate`; `404 no-store` | unchanged |

**Platform verification.** Cloudflare's *Validate JWTs* page (fetched 2026-12-20) names RS256 as the
algorithm, lists `"alg": "RS256"` in its JWK examples, tells verifiers to check that `exp` is in the future
and `nbf` is not, and its PyJWT example passes `algorithms=['RS256']` and requires `exp`, `iss` and `aud`.
The `jose` examples on that page set neither. Installed `jose` 6.2.12: `requiredClaims` checks presence,
`exp` must be a JSON number, but `Infinity` (a JSON `1e400`) passes and never expires; default clock
tolerance 0. No conflict with the proposed policy was found.

**Changes.**

- `CloudflareAccessJwtAuthenticationContext.ts`: `algorithms: ['RS256']` (exported constant
  `ACCESS_JWT_ALGORITHMS`), `requiredClaims: ['exp']`, and an explicit `Number.isFinite(payload.exp)` check;
  issuer, audience, JWKS, `nbf`, clock tolerance and the TASK-054 subject policy unchanged (a verified token
  without `sub` stays `invalid-identity`, deliberately not a required claim). The configuration-failure log
  no longer carries the error object, which could contain the secret team domain (SDI-10).
- `src/hooks.server.ts`: verifies once (an unexpected throw fails closed with a fixed log message), then
  denies API requests whose identity fails `requireUserId` with `mapErrorToResponse(new
  UnauthenticatedError())` before `resolve`; applies the response policy to every response it returns.
  Handlers are unchanged and keep their `requireUserId` calls.
- `src/lib/server/api/responseSecurity.ts` (new): `isApiRequest` (raw path, decoded path or route ID equal
  to `/api` or below it) and `withSecurityHeaders` (overrides handler values; copies a response whose
  headers are immutable).
- `src/lib/server/api/contentSecurityPolicy.ts` (new) and `vite.config.ts`: the document CSP through
  SvelteKit's native `csp` option, `mode: 'auto'`.
- `src/app.html`, `src/app.css`: the body wrapper's inline `style="display: contents"` became the class
  `.app-root` with the same rule (no visual change), because `style-src 'self'` blocks inline style attributes.
- Tests: see below. Documentation: `ARCHITECTURE.md` §6.2, §7.1, §7.2, §7.3, §12.1, new §12.3 (former
  §12.3 is now §12.4, its one reference updated), §15.1; the audit report (remediation notes under SDI-04,
  SDI-05, SDI-06 and a later-notes row for SDI-10/SDI-12; findings unchanged); `research-api.md` (the
  no-store sentence now accurate and naming its exceptions); the development guide (checking the production
  CSP under `npm run preview`); `ROADMAP.md`. ADR-003 was not changed: its decision ("signature, issuer,
  audience, and expiry") still holds; the change tightens its implementation. No dependency, lockfile, CI,
  storage, key, contract, UI design or deployment change.

**Security policy choices.**

- *Default-deny precedence.* Unauthenticated `/api` requests now get `401` before routing, so `404` and
  `405` (including `OPTIONS`) are no longer disclosed to them; authenticated callers see them as before.
  CSRF `403` and trailing-slash `308` stay first because SvelteKit returns them before `handle`; neither
  reaches a handler. API detection is deliberately broad (any of three path forms) so that a decoded or
  route-ID match cannot bypass it; `/API/…` is not routed by SvelteKit (case-sensitive) and stays a page `404`.
- *Page requests* are still authenticated (unchanged behaviour) but not denied; `/` renders no user data,
  so documents get no `no-store`.
- *API CSP* `default-src 'none'; frame-ancestors 'none'`: JSON needs no sources; an authenticated framework
  `404` under `/api` (an HTML error page) is therefore inert, which is harmless.
- *Document CSP*: same-origin only; `img-src` adds `data:` for the inlined favicon (verified in the built
  HTML). The only inline style attribute at runtime is SvelteKit's own route announcer (`root.svelte`,
  inserted after hydration). The production browser run below first **failed** on exactly that
  (`style-src-attr` violation); rather than add `'unsafe-inline'`, `style-src-attr 'unsafe-hashes'
  'sha256-S8qMpvofolR8Mpjy4kQvEm7m1q8clzU4dfDH0AmvZjo='` admits that one exact value. A unit test re-derives
  the hash from the installed SvelteKit, so an upgrade that changes the attribute fails `npm test` (and a
  Dependabot PR's CI). If the Product Owner prefers no `'unsafe-hashes'` at all, the alternative is to accept
  an unstyled, empty announcer `div` and its console violation, which was not chosen.
- *Not added:* HSTS (edge or TLD property; the `workers.dev` hostname is under the HSTS-preloaded `.dev`
  TLD; any custom domain would need Cloudflare's edge setting), `Permissions-Policy` (no governed feature is
  used), CORS headers, trusted origins, a root `_headers` file.

**Tests and negative controls (all synthetic; no network, Cloudflare or real credentials).**

- `CloudflareAccessJwtAuthenticationContext.spec.ts`: +22 tests with a JWKS that does not pin `alg`: RS384,
  RS512, PS256 with the trusted RSA key and ES256 with a trusted EC key are rejected, each with a negative
  control proving that `jwtVerify` without the application's options accepts the same token; `alg: none`;
  HS256; missing `exp` (negative control: audit A4 accepted); `exp` of `1e400` (negative control: `jose`
  returns `Infinity`); string, `null`, object and boolean `exp`; expired by 5 s; future `nbf`; five malformed
  token shapes; the TASK-054 subject policy still applied. Existing tests (valid token, wrong issuer and
  audience, bad signature, expired, unavailable JWKS, subject policy) unchanged and passing.
- `createCloudflareAccessJwtAuthenticationContext.spec.ts`: +1, malformed configuration fails closed and
  the log contains neither configured value.
- `hooks.server.spec.ts`: +41 for `handle` with a counting stub of the production factory: 11 API path and
  route-ID forms denied with `401`, the exact error body and all API headers, `resolve` never called; 7
  methods denied before dispatch; invalid identity, blank and over-long subjects and a throwing context fail
  closed (the thrown token text is not logged); 5 non-API paths reach the page pipeline with baseline headers
  only; one verification per API and per page request; `no-store` on 9 status classes; a handler's weaker
  `Cache-Control` replaced with other headers kept; an immutable-header response copied with status and
  `Location` preserved; a document CSP kept.
- `src/routes/api/apiAuthenticationBoundary.spec.ts` (new, 22): the real hook in front of the real route
  modules, discovered by `import.meta.glob`; the inventory is pinned to the 15 handlers in 11 files (a new
  `+server.ts` changes it); for each handler, unauthenticated: `401` with `no-store`, no dispatch, no KV
  `get`/`put`, no Durable Object namespace access, no `fetch`, one verification; a stand-in future handler
  without an authentication call is not reached unauthenticated and reached once authenticated; user
  isolation with a spoofed `?userId=`, `X-User-Id` and Access email header ignored, three verifications for
  three requests, only `user:user-a:watchlists` written; `404 WATCHLIST_NOT_FOUND`, `400
  INVALID_WATCHLIST_NAME` and `500 PERSISTENCE_ERROR` (unusable Research binding) keep their contracts with
  `no-store`; a Valuation success gains `no-store`.
- `contentSecurityPolicy.spec.ts` (new, 3): the announcer hash matches the installed SvelteKit; no blanket
  inline, eval or wildcard source; framing, plugins and foreign base URLs denied.
- `tests/e2e/security-headers.spec.ts` (new, 2 per project): document headers and an enforced nonce-based
  CSP without `'unsafe-eval'`, wildcards or `'unsafe-inline'` in `script-src`; hydration, the Research drawer
  and the Valuation/Research view switch with no `securitypolicyviolation` event and no console error.
  `routeWiring.spec.ts` and `researchRoutes.spec.ts` are unchanged and still pass.

**Built-Worker evidence (local `workerd`, temporary setup under `/tmp`, removed afterwards).**

- Response headers: the table above.
- *Authenticated round trip*, which earlier tasks could not show: a temporary local HTTP server served a
  synthetic RSA JWKS at `/cdn-cgi/access/certs`; the built Worker ran with `--var
  ACCESS_TEAM_DOMAIN:http://127.0.0.1:4299 --var ACCESS_AUD:t072-local-aud` (local-only values, never
  committed), an empty temporary KV directory and the local storage Worker (`--var
  RESEARCH_STORE_JURISDICTION:LOCAL_DEVELOPMENT_ONLY_DEFAULT_NAMESPACE`). Results: user A `GET` `200 {
  watchlists: [] }`, same-origin `POST` `200` with the created Watchlist; user B with spoofed `?userId=`,
  `X-User-Id` and Access email headers `200 { watchlists: [] }`; user A again sees its Watchlist; `404
  WATCHLIST_NOT_FOUND`; authenticated unknown path `404`; authenticated `DELETE /api/watchlists/active`
  `405`; malformed JSON `400 INVALID_REQUEST`; Research without the storage Worker `500 PERSISTENCE_ERROR`;
  with it: detail `200 assessed:false`, append `201`, replay `200`, stale precondition `409
  RESEARCH_CONFLICT` with the current version, user A `assessed:true`, user B `assessed:false`,
  unauthenticated append `401`. Every one carried `Cache-Control: no-store`. Tokens without `exp`, expired,
  RS384-signed and with a blank `sub` were all `401`. The JWKS was fetched once per Worker isolate (once for
  13 requests, once more after a restart), so there is no per-request re-verification cost beyond the
  signature check. This proves the local built Worker only; real Access, its JWKS and rotation are not
  covered.
- *Production CSP in a browser:* the E2E specs `security-headers`, `watchlist-tabs`, `research-drawer`,
  `research-overview`, `research-history`, `research-review-form`, `stock-management`, `target-price` and
  `investment-allocation` ran against the built Worker through a temporary Playwright configuration
  (`baseURL` of the built Worker, `/api/*` still intercepted in the browser). First run: the announcer
  violation above (2 failures, both `security-headers`). After the hash: 389 passed, 30 skipped (the specs'
  own project skips), **1 failed**: `research-review-form.spec.ts:460` (*focuses the thesis options…*,
  desktop). It passed 5 of 5 in isolation and in 456 of 456 tests across three repeated loaded runs of
  `research-review-form`, `research-drawer` and `research-overview` (4 workers). The original error output
  was overwritten by the next run, so the failure signature is **not available**; the test asserts focus
  after a client-side validation error, touches no header and its document policy is identical in every run.
  Classified as an **unreproduced intermittent failure** under a non-standard configuration (built Worker,
  no retries), not as a confirmed regression and not as pre-existing; reported for CI observation.

**Local checks.**

| Check | Result |
| --- | --- |
| `npx vitest run src/hooks.server.spec.ts src/lib/server/auth src/lib/server/api src/routes` | 15 files, 519 tests passed (baseline 430) |
| `npm run test:integration -- tests/integration/research-api.test.ts` (real `workerd`; handlers unchanged) | 1 file, 10 tests passed |
| Playwright on the dev server (CI configuration): `security-headers`, `watchlist-tabs`, `research-drawer`, `stock-management`, `target-price`; then `research-review-form`, `research-overview`, `research-history`, `investment-allocation`, `security-headers` | 192 passed, 14 skipped; 202 passed, 16 skipped |
| Playwright against the built Worker (temporary configuration) | see above |
| `npm run check` | 0 errors, 0 warnings (after fixing one type error in the new boundary spec) |
| `npm run lint` | passed |
| `npm run build` | passed; `local-development-user` appears in no executable server output (only in a source map's original-source text, as before) |
| `npm audit --audit-level=high` | `found 0 vulnerabilities`, exit 0 |

Not run locally, by policy: the complete unit, integration and E2E suites, coverage, Dependency Review,
CodeQL and the CI Gate; they run in GitHub CI after the Product Owner's push. **Pending in CI.**

**Acceptance criteria.** 1 to 9 are satisfied locally as described above. For 7, the one unreproduced
intermittent E2E failure under the temporary built-Worker configuration is disclosed. For 5, the CSP is
enforced with one explicit hash-based exception, and HSTS and Permissions-Policy are explicit non-changes.

**Deferred to TASK-056 (not demonstrated here).** On the deployed hostname: response headers and the
document CSP as observed through Access (Cloudflare edge features that inject scripts, such as analytics or
Rocket Loader, would be blocked by `script-src 'self'`; whether any is active is unverified); the behaviour
of an API `fetch` when the Access session has expired (a cross-origin redirect to the login page, now also
blocked by `connect-src 'self'`; it failed as a CORS error before, so the client outcome should be the same
but is unverified); Access cookie attributes; Access coverage of `workers.dev`; real JWKS rotation; HSTS on
any custom domain; an authenticated request against the deployed Worker. A repository script for the
authenticated local `workerd` run still does not exist.
