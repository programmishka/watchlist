# ADR-014: EU jurisdiction for Research Durable Objects

- **Status:** Accepted (O12, final Product Owner decision 2026-12-11)
- **Origin:** TASK-047 follow-up (O12 raised), TASK-048b (remote demonstration and decision)
- **Implementation:** Implemented locally by TASK-049 (factory, configuration, tests). Not deployed; nothing about residency was verified remotely by TASK-049.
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

## Implementation (TASK-049)

- The committed, non-secret variable `RESEARCH_STORE_JURISDICTION = "eu"` names the jurisdiction. The
  production factory (`createResearchObjectResolver`) accepts exactly that value and addresses objects
  only through `jurisdiction("eu").idFromName(userId)`. A missing, empty, differently spelled or
  otherwise different value, or a missing binding, throws a configuration error (a `PersistenceError`)
  **before any object is addressed**. There is no keyed hash and no global fallback.
- The user ID is validated with the TASK-054 identity policy and then used exactly as issued: never
  trimmed, case-folded, normalized, truncated or hashed (unit-tested, including whitespace, case and
  Unicode-form variants).
- **Local only:** local `workerd` throws `Jurisdiction restrictions are not implemented in workerd`.
  Two explicit paths use the default namespace locally: SvelteKit's build-time `dev` flag (never true in a
  deployed bundle), and the visibly named value `LOCAL_DEVELOPMENT_ONLY_DEFAULT_NAMESPACE` that
  `npm run preview` passes with `--var`. No request can select either. Tests prove that committed
  configuration, the deploy scripts and the package manifest never contain the local value, and an
  integration test shows that the EU path fails instead of falling back to the default namespace in a
  real runtime.
- **Not implemented, deliberately:** a check inside the storage Worker that the object reports
  `jurisdiction === "eu"`. The runtime property was observed remotely (TASK-048b) but cannot be tested
  locally, and a wrong check would lock out production.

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
