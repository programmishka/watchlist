# ADR-002: Cloudflare Workers runtime under a zero-cost constraint

- **Status:** Accepted
- **Origin:** initial architecture; TASK-001 (adapter), TASK-002 (runtime compatibility spike)
- **Implementation:** Implemented
- **Recorded:** retrospectively by TASK-059 from the pre-TASK-059 `ARCHITECTURE.md` (§4.1, §5) and `README.md`

## Context

Target infrastructure cost is **0 EUR per month under normal expected usage**. Initially there is
one user, possibly a few more later. Services with free plans and hard limits are preferred over
services that silently create usage-based charges. The application is request-oriented and does
not need a permanently running server.

## Decision

Deploy the SvelteKit application as **one Cloudflare Worker** using
`@sveltejs/adapter-cloudflare`, with Static Assets, on the Workers Free plan, using Cloudflare
platform services (Access, KV, Workers Logs) where possible.

## Rationale

- Serverless, request-driven execution matches the workload and needs no always-on server.
- Free-tier limits cover the expected usage, and exceeding them fails operations rather than
  billing.
- Authentication (Access), persistence (KV) and logging (Workers Logs) are available on the same
  platform without extra accounts.

## Alternatives considered

The original architecture excluded a separate backend server. No recorded comparison with other
hosting providers exists.

## Consequences and limitations

- Code runs on the Workers runtime (`workerd`), not full Node.js. Every external library must be
  verified there. `yahoo-finance2`'s `quote` module was verified with only the `nodejs_als` flag
  ([spike](../spikes/002-yahoo-finance.md)).
- With Static Assets, Cloudflare's router does not forward `ctx.access` to the Worker, which shaped
  authentication ([ADR-003](ADR-003-cloudflare-access-jwt-identity.md)).
- Free-plan daily quotas are account-wide.
- Deployment is manual (`npm run deploy`) and human-controlled.

## Related

[ADR-001](ADR-001-full-stack-sveltekit.md), [ADR-003](ADR-003-cloudflare-access-jwt-identity.md),
[ADR-004](ADR-004-kv-per-user-documents.md); `docs/operations/deployment.md`.
