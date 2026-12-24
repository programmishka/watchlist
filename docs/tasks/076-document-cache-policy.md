# TASK-076 — Explicit Document Cache Policy

**Status:** Ready (Product Owner, 2026-12-23; not yet implemented)  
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
