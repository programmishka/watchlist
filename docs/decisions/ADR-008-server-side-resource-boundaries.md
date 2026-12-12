# ADR-008: Explicit server-side input and request-body bounds

- **Status:** Accepted
- **Origin:** TASK-037 (audit), TASK-038 (field and resource bounds), TASK-039 (request-body size)
- **Implementation:** Implemented
- **Recorded:** by TASK-059 from the pre-TASK-059 `ARCHITECTURE.md` §29 and `docs/security/input-boundary-audit.md`

## Context

Browser constraints such as `maxlength` can be bypassed by calling the API directly. Before
TASK-038 several inputs were unbounded. Before TASK-039 `request.json()` would buffer and parse an
arbitrarily large body before any field check ran.

## Decision

- Field bounds, enforced before repository or provider work: Watchlist name 1–50 UTF-16 code
  units; symbol ≤ 20 characters for stock addition and the Target Price path; Target Price
  finite, `> 0`, `≤ 1,000,000`; Total Savings a safe integer in `0..10,000,000`; Watchlist ID
  ≤ 64 characters.
- Resource bound: ≤ 1,000 stocks per Watchlist. It needs the stored document, so it is checked
  after reading it but before the provider call or write.
- Every JSON request body (the five endpoints that accept one) is limited to **4,096 bytes** (`MAX_JSON_REQUEST_BODY_BYTES`).
  `Content-Length` acts as a fast-path rejection, and a streamed byte count is authoritative; the
  stream is cancelled at the limit and the body is parsed only if accepted. Authentication runs
  first, so unauthenticated requests receive `401`, not `413`.
- Client-side limits mirror the server limits for UX only.

## Rationale

The limits come from measured legitimate payloads (a few hundred bytes) and domain plausibility,
not from platform limits. Cloudflare's much larger platform body limit says what the platform will
forward, not what this API needs.

## Alternatives considered

- Relying on Cloudflare's platform body limit was rejected (TASK-039).
- A decimal-place limit for Target Prices was deliberately not introduced (TASK-038).
- Grapheme-based name length was not adopted; UTF-16 code units are used (see the audit).

## Consequences and limitations

- The authenticated user ID is bounded to 493 UTF-8 bytes (O13, TASK-054), derived from the KV key
  limit. The stock-removal path symbol keeps its trim-only, exact-match semantics but is bounded
  to 1,024 decoded UTF-8 bytes before trimming and 256 after trimming (TASK-054); these removal
  limits are conservative guidance, not measurements of production data. The number of
  Watchlists and retained Target Prices per user remains unbounded (proposed TASK-061).
- Bodyless requests (`GET`, `DELETE`) read no body, so the 4 KiB limit does not apply to them.
- Research write endpoints are planned to use their own 8 KiB limit
  ([ADR-016](ADR-016-research-resource-boundaries.md)). All other endpoints stay at 4 KiB.

## Related

`ARCHITECTURE.md` §12; `docs/security/input-boundary-audit.md`; `docs/tasks/037-*`, `038-*`, `039-*`.
