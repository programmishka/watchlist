# TASK-076 — Explicit Document Cache Policy

**Status:** Done; accepted by the Product Owner on 2026-12-24, GitHub CI passed (PR #34 and post-merge `develop`); authenticated deployed verification accepted in TASK-056 B5-4 on 2026-12-24 (§5.10). Released as `Ready` by the Product Owner on 2026-12-23  
**Source:** [TASK-056 B2 HTML caching assessment](056-phase-b-remote-operational-verification.md#165-authenticated-html-caching-assessment-code-and-documentation-2026-12-23)  
**Release:** 4.0.0. Schedule before the production release; it does not block TASK-056 B3.

## 1. Objective

Give every application-rendered HTML response an explicit `Cache-Control` policy. Today documents carry
none (verified on the deployed candidate, 2026-12-23), while every `/api` response is `no-store`. The
assessment found **no user-data exposure**: the HTML shell contains no user data. This task is
defence in depth and deployment consistency, not a vulnerability fix.

## 2. Requirements

1. Documents and framework-generated HTML error pages produced by the SvelteKit server get an explicit
   `Cache-Control`. Apply it once in the existing response policy (`src/lib/server/api/responseSecurity.ts`,
   applied by `src/hooks.server.ts`), next to the baseline security headers. Do not add per-route
   copies.
2. **Value (Product Owner decision, 2026-12-23): `Cache-Control: no-store`**, consistent with the API.
   Record its back-forward-cache effect in the task record. No `public` caching of documents.
3. Versioned static assets keep the adapter's `_headers` policy (`/_app/immutable/*`:
   `public, immutable, max-age=31536000`; other `/_app/*`: `no-cache`). Asset-router responses do not
   pass through the hook and must stay unchanged.
4. API headers, CSP and the other security headers are unchanged. No new dependency.

## 3. Verification and acceptance

- Unit tests for the response policy: a document gets `no-store`, an API response keeps `no-store`
  and its CSP, and existing headers are preserved.
- Extend the existing `tests/e2e/security-headers.spec.ts` (or equivalent) where it already observes
  document headers.
- `npm run check`, `npm run lint` and `npm run build` pass; the complete suite runs in GitHub CI.
- Deployed confirmation, in a later approved TASK-056 step or at release verification: the document
  carries `Cache-Control: no-store`, and `/_app/immutable/*` is still `immutable`.

## 4. Out of scope

HSTS, COOP, Trusted Types and other optional headers; Cloudflare cache rules; any CSP change.

## 5. Implementation record (2026-12-24)

Implemented on `feature/076-Document-Cache-Policy` (clean tree at `11ec1e1`, the TASK-075 merge) against
the detailed implementation specification the Product Owner supplied on 2026-12-24 (phases A–D, test
requirements, acceptance criteria). Origin: the [B2 finding](056-phase-b-remote-operational-verification.md#165-authenticated-html-caching-assessment-code-and-documentation-2026-12-23)
that the authenticated document carried no `Cache-Control`. The assessment found no user data in the
HTML and no cross-user exposure; this is not a data-exposure incident. The Product Owner decided on
`no-store` (2026-12-23). This section records local technical completion only. GitHub CI, Product Owner
acceptance and the deployed verification are separate, later steps.

### 5.1 Baseline (unmodified code, built Worker)

`npm run build`, then `npm run preview:valuation` (local `workerd`, empty temporary persistence directory
under `/tmp`, no Access configuration, so authentication fails closed while pages are still served).
Headers were read with `curl` (nonces redacted):

| Request | Status | `Cache-Control` before | After |
| --- | --- | --- | --- |
| `GET /`, `HEAD /` | `200` `text/html` | absent | `no-store` |
| `GET /does-not-exist`, `GET /API/watchlists` (page pipeline) | `404` `text/html` | absent | `no-store` |
| `GET /%E0%A4%A` (malformed URI) | `400` `text/html` | absent | `no-store` |
| `GET` and `HEAD /api/watchlists`, `GET /api/route-that-does-not-exist` (unauthenticated) | `401` JSON | `no-store`, API CSP | unchanged |
| `GET /api/watchlists/` | `308`, `Location: ../watchlists` | absent (before the hook) | unchanged |
| `/_app/immutable/entry/app.*.js`, `/_app/immutable/assets/0.*.css` | `200` | `public, immutable, max-age=31536000` | unchanged |
| `/_app/immutable/missing.js` | `404` | `no-store` (adapter) | unchanged |
| `/_app/version.json` | `200` | `no-cache` | unchanged |
| `/robots.txt` | `200` | `public, max-age=0, must-revalidate` | unchanged |
| `/_app/not-a-file` (SvelteKit internal) | `404` | `public, max-age=0, must-revalidate` | unchanged |

Diffing the complete before/after header capture shows exactly five added `Cache-Control: no-store`
lines, one per HTML document above. Every other line is identical: CSP directives, security headers,
redirect location and the hashed asset filenames. The generated `_headers` file is identical too. The
only Worker log errors were the expected fail-closed messages for the missing Access configuration.

### 5.2 Changes and rationale

| File | Change |
| --- | --- |
| `src/lib/server/api/responseSecurity.ts` | New `DOCUMENT_RESPONSE_HEADERS` (`cache-control: no-store`) and a private `isHtmlDocument(response)` check: the media type of the response's own `Content-Type`, lower-cased, parameters ignored, equal to `text/html`. `withSecurityHeaders` picks the API headers for an API request (precedence unchanged), else the document headers for an HTML response, else the baseline headers only. Headers are set in place; the existing copy path for immutable headers is reused; no body is read. |
| `src/hooks.server.spec.ts` | 23 new tests, 2 existing tests updated (below). |
| `tests/e2e/security-headers.spec.ts` | `no-store` asserted on the document; a new test for an HTML 404 page and `HEAD /`. |
| `ARCHITECTURE.md` | Updated in place: the flow line in "Request pipeline" and "Authentication boundary and HTTP response policy" (response-header table, a cache policy table by response category, the last-resort error page limitation). |
| `docs/operations/deployment.md` | The post-deployment smoke test's header step names document `no-store` and the immutable assets. |
| `docs/ROADMAP.md`, this record | Status. |

`src/hooks.server.ts` is unchanged: it already passes every response it returns through
`withSecurityHeaders`. Classifying by the response rather than the URL covers pages, HTML error pages and
`HEAD` alike. SvelteKit renders all three with `text/html` (pages and rendered error pages without a
charset, its static error template with `; charset=utf-8`). Redirects, which carry no `Content-Type`,
stay outside the rule. Only `text/html` is recognised, because SvelteKit emits no other HTML media type.
No dependency, CSP, authentication, API contract, asset, CI or configuration change.

### 5.3 Resulting policy

As documented in `ARCHITECTURE.md`, "Authentication boundary and HTTP response policy":

- **Server-rendered HTML** (pages and framework HTML error pages outside `/api`, `GET` and `HEAD`):
  `no-store`, replacing any other value.
- **API responses**, success and error: `no-store` and the API CSP, unchanged. This includes an HTML
  error page under `/api`.
- **Long-lived static assets**: `/_app/immutable/*` keeps `public, immutable, max-age=31536000` from the
  adapter's `_headers`; other `/_app/*` keep `no-cache`; `static/` files keep the asset router default.
  None of them passes through the hook.
- Other responses through the hook (non-HTML outside `/api`, redirects, bodiless responses): unchanged.

**Back-forward cache effect (§2, item 2).** Browsers commonly keep documents served with `no-store` out
of the back-forward cache. The exact rule is browser- and version-specific, and it was not measured
here. When a browser does so, returning to the application with Back or Forward loads the document
afresh, exactly like a reload:
- the page hydrates again and fetches its data from `/api`;
- client-only UI state is not restored (for example filters, sorting, an open drawer or an unsaved
  Research draft);
- nothing stale from before the navigation is shown.

The application registers no `unload` or `beforeunload` handler, so before this change it was eligible
for the back-forward cache. Ordinary use within the single page is unaffected.

### 5.4 Regression coverage

`src/hooks.server.spec.ts` runs the real `handle` hook with a stubbed authentication factory, as the
TASK-072 tests do. It now has 67 tests (44 before).

| Scenario | Tests | Result asserted |
| --- | --- | --- |
| Document `text/html`, `text/html; charset=utf-8`, `Text/HTML;Charset=UTF-8` | 3 | `no-store`; same response object (body not read or rebuilt), status, body, content type, document CSP and a `Link` header unchanged |
| Document with a conflicting `public, max-age=3600` | 1 | replaced by `no-store`; `ETag`, `Vary` kept |
| HTML error documents `404`, `400`, `500` (static template) | 3 | `no-store`; status, body and document CSP kept |
| `HEAD` document | 1 | `no-store`; null body |
| Authenticated, unauthenticated, invalid identity | 3 | same document policy |
| Document with immutable headers (`fetch` of a `data:` URL, no network) | 1 | copied, status and body kept, `no-store` |
| Non-HTML outside `/api`: JavaScript and CSS with immutable caching, JSON `no-cache`, plain text, SVG, a font, `text/plain; profile="text/html"` | 7 | `Cache-Control` exactly as before, no CSP added |
| No `Content-Type` (`204`) | 1 | nothing added |
| Page redirects (SvelteKit-style `303`; `302` with immutable headers) | 2 | status and `Location` kept; no `Cache-Control` |
| HTML error page under `/api` (authenticated) | 1 | API headers including the API CSP, not the document policy |
| Updated: the 5 non-API path cases now resolve an explicit HTML document | 5 | document policy, no API CSP |
| Updated: document CSP kept | 1 | now also `no-store` |

**Negative control.** Run against the unmodified implementation, the suite failed 18 tests: the 12 new
document tests and the 6 updated cases. Every failure was a `Cache-Control` assertion (`null`, or the
conflicting value, instead of `no-store`). The 11 tests that pin preserved behaviour passed before and
after the change. The existing TASK-072 tests (default-deny, API `no-store` for 9 status classes, a
weaker handler value replaced, the immutable-redirect copy) and `apiAuthenticationBoundary.spec.ts` are
unchanged and pass.

Static assets never reach the hook (the adapter's worker sends them to the asset binding before
`server.respond`). Their caching was therefore verified on the built Worker (5.1), not through
artificial route behaviour.

`tests/e2e/security-headers.spec.ts` now has 3 tests per project (2 before), with mocked `/api` data:
- the document test also asserts `no-store`;
- a new test asserts `no-store`, `nosniff` and the document CSP on a real HTML `404` navigation, and
  `no-store` with the CSP on `HEAD /`;
- the hydration test (Valuation and Research workflows without CSP violations or console errors) is
  unchanged.

### 5.5 Local verification

| Check | Result |
| --- | --- |
| `npx vitest run src/hooks.server.spec.ts src/lib/server/api src/lib/server/auth src/routes` | 15 files, 543 tests passed (hook spec re-run once after formatting: 67 passed) |
| Playwright `security-headers.spec.ts`, dev server (standard configuration) | 6 passed (3 tests × 2 projects) |
| Playwright `security-headers.spec.ts` against the built Worker (temporary configuration, deleted afterwards) | 6 passed: production `style-src 'self'` CSP enforced, hydration without violations or console errors, `no-store` on page, error page and `HEAD` |
| Built-Worker header probe | 5.1 |
| `npm run check` | 0 errors, 0 warnings |
| `npm run lint` | passed (after `prettier --write` of the new tests and removing one unused parameter) |
| `npm run build` | passed, before and after the change |
| `npm audit --audit-level=high` | `found 0 vulnerabilities` |

Not run locally, by policy: the complete unit, integration and E2E suites and coverage. Integration tests
were not run because no persistence, service or handler changed. **Pending in GitHub CI:** the complete
suite (Static Analysis, Unit Tests, Storage Integration, Browser Tests, Build Verification, Dependency
Audit), Dependency Review, CodeQL and the CI Gate.

### 5.6 Limitations and deviations

1. **Responses that bypass the hook get no document policy.** Like every other header of this policy,
   it does not reach:
   - SvelteKit's last-resort error page, rendered when the hook itself, route matching or page-module
     loading throws;
   - the CSRF `403` and trailing-slash `308`;
   - Cloudflare-generated responses.

   Documented in `ARCHITECTURE.md`; no framework workaround added. Error pages from rendering inside
   `resolve`, the normal path, are covered.
2. **No authenticated local production-build run.**
   - The built Worker served documents without Access configuration, because page requests are
     authenticated but never denied. The document path is therefore the one used in production, and
     the unit tests show the policy is independent of the authentication result.
   - Authenticated API `no-store` is covered by `apiAuthenticationBoundary.spec.ts` and the TASK-072
     round trip.
   - No authentication bypass or new setup was created. The authenticated deployed check is carried
     forward to B5-4.
3. **Back-forward cache effect** is described (5.3) but was not measured in a browser.
4. **No deviation** from the specification.

### 5.7 Carried forward to TASK-056 B5-4 (not performed here)

After TASK-075 and TASK-076 are merged and the candidate is redeployed, through the authenticated
candidate application, together with the TASK-075 Lighthouse recheck and the smoke test:
1. the document returns `200`;
2. it carries `Cache-Control: no-store`;
3. the document CSP and security headers are still present;
4. authenticated API responses keep `no-store`;
5. versioned `/_app/immutable/*` JavaScript and CSS keep `public, immutable, max-age=31536000`;
6. the application loads and hydrates without unexpected errors;
7. Valuation and Research stay available.

No separate deployment and no cross-user cache experiment are planned (no exposure risk was found).

### 5.8 Acceptance criteria (local)

All local criteria are met:
- HTML documents, including content types with parameters, HTML error pages and `HEAD`, carry
  `no-store`.
- The following are unchanged: API `no-store`, immutable and other asset caching, other non-HTML
  responses, redirects, CSPs and security headers, and status codes, bodies and unrelated headers.
- The focused tests, static checks, build and audit pass. No dependency was added and there is no
  unrelated change.
- The documentation and ROADMAP are updated, and the limitations are recorded (5.6).

Still open:
- GitHub CI and the CI Gate;
- Product Owner acceptance;
- the deployed verification (5.7).

### 5.9 Product Owner acceptance (2026-12-24)

**Decision (Product Owner, 2026-12-24).** TASK-076 is accepted, subject to successful GitHub CI.

**Accepted limitations.**
- The documented framework response limitations (5.6, item 1). Responses that do not pass through the
  hook carry no document cache policy:
  - SvelteKit's last-resort error page;
  - the CSRF `403` and the trailing-slash `308`;
  - Cloudflare-generated responses.
- The possible back-forward cache implications (5.3): browsers may keep `no-store` documents out of
  the back-forward cache, so Back and Forward reload the page and do not restore client-only UI state.

No further implementation change or local investigation is requested.

**Still pending.**
- GitHub CI for the Product Owner's pull request; the acceptance is conditional on it.
- The authenticated deployed verification (5.7) within TASK-056 Phase B5-4.

### 5.10 Deployed verification (TASK-056 B5-4, accepted 2026-12-24)

GitHub CI passed: PR #34 run `51580881370` and post-merge `develop` run `51582326563`. The Product Owner
confirmed the §5.7 checks on the redeployed candidate:
- HTML `no-store`;
- immutable JavaScript and CSS caching;
- CSP and security headers;
- the application loads and hydrates;
- Watchlist and Research available.

Accepted on 2026-12-24 ([TASK-056 Phase B record §22.9](056-phase-b-remote-operational-verification.md#229-b5-4-and-b6-acceptance-product-owner-2026-12-24)). The documented framework response limitations are unchanged.
