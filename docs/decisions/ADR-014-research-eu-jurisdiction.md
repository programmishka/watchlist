# ADR-014: EU jurisdiction for Research Durable Objects

- **Status:** Accepted (O12, final Product Owner decision 2026-12-11)
- **Origin:** TASK-047 follow-up (O12 raised), TASK-048b (remote demonstration and decision)
- **Implementation:** Not implemented (TASK-049)
- **Recorded:** by TASK-059 from `docs/architecture/durable-object-remote-operational-verification.md` §18, §25

## Context

A Durable Object's jurisdiction is fixed through its ID. Changing it later addresses a different,
empty object, so the choice must be made before the first production write.

## Decision

- Production Research objects use `jurisdiction("eu")` **exclusively**, with **no fallback** to the
  default namespace.
- Deployed configuration must name the jurisdiction and fail closed otherwise.
- Only local development, where `workerd` cannot emulate jurisdictions, may use the default
  namespace, through an explicit, visibly named switch that a deployed Worker cannot enable. A test
  must prove that the production factory refuses the default namespace.
- Any future change of jurisdiction requires an explicit migration strategy.
- Object identity baseline (from the design and spikes, not a separate decision):
  `jurisdiction("eu").idFromName(userId)` with the verified user ID. A keyed-hash name derivation
  was suggested in TASK-048b but is an unapproved alternative with key-lifecycle and migration
  costs ([target design §6.3](../architecture/research-target-architecture.md#63-jurisdiction-and-object-identity-accepted-o12)).

## Rationale

The EU namespace worked on the Free plan with no upgrade (stable, distinct IDs; runtime-reported
jurisdiction `eu`), and it matches the Product Owner's residency preference.

## Alternatives considered

No jurisdiction constraint, which was the proposed default if O12 stayed unanswered; or `us`/`fedramp`.

## Consequences and limitations

- Residency covers where the object runs and stores data. It does not cover request termination,
  Cloudflare Access or the application Worker, and object IDs are logged outside the jurisdiction.
- Physical residency is a documented platform guarantee only. No Data Localization Suite is
  available on the Free plan.

## Related

[ADR-013](ADR-013-research-durable-object-storage.md);
[target design §6.3](../architecture/research-target-architecture.md#63-jurisdiction-and-object-identity-accepted-o12).
