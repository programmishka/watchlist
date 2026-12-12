# ADR-003: Cloudflare Access with server-verified JWT identity

- **Status:** Accepted. Supersedes the `ctx.access` identity mechanism of TASK-008.
- **Origin:** TASK-008 (Access, `ctx.access`), TASK-026 (JWT verification), TASK-027/TASK-028 (configuration ownership)
- **Implementation:** Implemented
- **Recorded:** by TASK-059 from the task records and the pre-TASK-059 `ARCHITECTURE.md` §8

## Context

The application must support several users with strictly isolated data, without storing
passwords or building account management. Users should be able to sign in with any email
address.

## Decision

- **Cloudflare Access** (email allowlist, Email One-Time PIN) authenticates every request before
  it reaches the Worker.
- The Worker **verifies the `Cf-Access-Jwt-Assertion` JWT itself** using `jose`: signature
  against the team JWKS, issuer equal to `ACCESS_TEAM_DOMAIN` (full `https://` URL), audience
  equal to `ACCESS_AUD`, and expiry.
- The verified `sub` is the application user ID. Email is display metadata only.
- Any verification or configuration failure is treated as unauthenticated (fail closed). There is
  never a fallback identity.
- `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` are **Worker Secrets**. `wrangler.jsonc` declares only
  their names (`secrets.required`).
- Local development uses a fixed synthetic user, selected only by SvelteKit's build-time `dev`
  flag.

## Rationale

- Authentication stays outside the product, with no credentials stored by the application.
- Verifying the token cryptographically in the Worker does not rely on platform context that is
  unavailable in this topology.
- The `sub` is stable, whereas email is not a safe persistent key.

## Alternatives considered

- **Native `ctx.access` identity (TASK-008).** This was the original design. The first production
  deployment showed that Workers with Static Assets run behind an internal router that does not
  forward `ctx.access`, so the design was superseded by TASK-026 rather than worked around.
- **Ordinary dashboard Text variables for the Access configuration (TASK-027).** These caused
  Wrangler remote-variable override conflicts on deploy and were replaced by Secrets (TASK-028).
  Secrets were chosen for deployment ownership, not because the values are high-value
  credentials.
- Application-managed passwords and accounts were excluded from the start.

## Consequences and limitations

- `npm run preview` cannot perform an authenticated round trip locally; full verification needs a
  real deployment.
- The user ID is only checked for being non-empty. Byte-safe validation against the KV key layout
  is open decision **O13** (TASK-054).
- A request-controlled input can never select the development identity.

## Related

[ADR-002](ADR-002-cloudflare-workers-runtime.md); `ARCHITECTURE.md` §7.2;
`docs/tasks/008-*`, `026-*`, `027-*`, `028-*`; `docs/operations/deployment.md`.
