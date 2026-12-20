# TASK-072 — Authentication and HTTP Security Hardening

**Status:** Ready  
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
