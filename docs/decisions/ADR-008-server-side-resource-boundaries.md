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

- Every externally controlled value has an explicit server-side bound, enforced before repository
  or provider work: Watchlist name 1–50 UTF-16 code units; symbol ≤ 20 characters; Target Price
  finite, `> 0`, `≤ 1,000,000`; Total Savings a safe integer in `0..10,000,000`; Watchlist ID
  ≤ 64 characters; ≤ 1,000 stocks per Watchlist.
- Every JSON mutation body is limited to **4,096 bytes** (`MAX_JSON_REQUEST_BODY_BYTES`).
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

- The user ID is not yet bounded by bytes (O13, TASK-054).
- Research write endpoints are planned to use their own 8 KiB limit
  ([ADR-016](ADR-016-research-resource-boundaries.md)). All other endpoints stay at 4 KiB.

## Related

`ARCHITECTURE.md` §12; `docs/security/input-boundary-audit.md`; `docs/tasks/037-*`, `038-*`, `039-*`.
