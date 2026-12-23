# ADR-017: Research recovery gate — configuration-driven, inside the storage object

- **Status:** Accepted (TASK-073 decisions D1, D2, D3a, D3b and D5 approved by the Product Owner on
  2026-12-20; D4 resolved on 2026-12-23: no bookmark logging, time-based PITR)
- **Origin:** TASK-056 Phase A (blocker R1), TASK-073 Phase A design and its D3 follow-up
- **Implementation:** Implemented locally by TASK-073 Phase B (`src/research-store/recovery.ts`,
  `recoveryConfig.ts`, the `scheduled` handler in `worker.ts`) and verified on real `workerd` with a
  **simulated** restore.
  - Demonstrated on the Cloudflare candidate with a small synthetic dataset (TASK-056 B3,
    2026-12-23): the platform restore, restart, time lookup and `ctx.id.name` in an EU object.
  - R1 is closed for that size. Maximum-capacity recovery is unverified. It is deferred after 4.0.0
    as a temporary risk acceptance for the single-user context (TASK-077, Product Owner,
    2026-12-23).
  - Not deployed to production.
- **Refines:** the *Recovery* section of [ADR-015](ADR-015-research-revision-and-idempotency.md) (how
  the generation is renewed). It changes no part of ADR-013's private storage Worker.

## Context

A point-in-time restore rewinds a Research object's generation, revisions and retry identities
together (ADR-015). The generation must therefore be renewed before access reopens, but the restore API
runs only inside the object, `renewGeneration` is not reachable, and no RPC or HTTP surface may be
added. A state flag in the object's own database cannot protect the restore window, because the restore
replaces that database. Constraints: no public recovery API, no additional RPC method, no additional
permanent Worker, no new storage infrastructure or dependency, no Valuation change.

## Decision

The `ResearchStore` constructor evaluates a **recovery gate** after `ensureSchema`, under
`blockConcurrencyWhile`, at every object start. While the gate is closed every RPC method fails
generically before touching storage (users see *Research unavailable*; Valuation is unaffected).

**Configuration** (storage-Worker Secrets, never read by the application Worker):

| Secret | Values | Missing or malformed |
| --- | --- | --- |
| `RESEARCH_STORE_RECOVERY_EPOCH` (required) | `E-YYYYMMDDTHHMMZ`, only ever moved forward | Every object closed |
| `RESEARCH_STORE_HOLD` (required) | `off` serves; `on` closes every object | Every object closed |
| `RESEARCH_STORE_RECOVERY_PLAN` (during a recovery only) | JSON `{plan, target, phase[, restoreAt \| restoreBookmark]}` | Every object closed |

Both required names are declared in `secrets.required`, so Wrangler refuses a deployment without them.

**Order at start:** (1) configuration validity; (2) **epoch**: if the stored epoch differs from the
configured one, `renewGeneration` and the new epoch are written in one transaction; a configured epoch
*older* than the stored one closes the object without writing (a revert); a newly created object only
records the epoch; (3) **plan**: only the target acts on it, the target being the object whose
`ctx.id.name` equals the plan's `target` (the user's Access `sub`) in the `eu` jurisdiction; any other
object holding an unfinished recovery marker stays closed; (4) **hold**.

**Target phases.** `quiesce` records the current bookmark and epoch in a `meta` marker written *after*
that bookmark. `restore` arms only when the configured epoch is newer than the quiesce epoch and the
resolved restore point precedes the quiesce bookmark; it logs the target and undo bookmarks and calls
`ctx.abort()`. When the quiesce marker is gone, the restore has taken effect: the epoch step has already
renewed the generation; the gate records `restored` and runs `checkIntegrity`. `open` requires that
record and a clean integrity check, then records `completed`. `cancel` is possible only before a
restore. Every command is idempotent; a finished plan label cannot run again. Nothing is repaired.

**Wake.** A `scheduled` handler wakes the target by calling an existing read method with no symbols,
only while a valid plan exists. The operator adds a temporary Cron Trigger for a recovery; the committed
configuration has `triggers.crons: []`, so every deployment removes it.

**Procedure.** The hold is **mandatory** for every recovery: `hold on` → `quiesce` → bump the epoch →
`restore` → `restored` → `open` → `completed` → `hold off` → delete the plan. Storage-Worker deployments
and rollbacks are frozen for the duration. Epoch values are never reused or reverted.

**Logging.** One event, `research_store_recovery`, with the outcome, plan label, phase, bookmarks,
epoch and aggregate counts only; never the target identity, an object ID or content.

## Rationale

- Worker configuration is the only existing, zero-cost state outside the restored database. Splitting
  it into three independent values means no single deletion opens anything: a removed plan leaves the
  hold closed and the restored object renews its generation because of the epoch; a removed hold or
  epoch closes everything.
- The epoch renews the generation exactly when the operator changes it, so the generation still changes
  only as part of a recovery (ADR-015), and the renewal is atomic and repeated until recorded.
- The restore API exists only inside the object, so the gate must be there too. Configuration changes
  deploy a new version, which restarts objects and makes each phase take effect.
- The marker written after the restore point turns "did the restore happen?" into a database fact.

## Alternatives considered

From the TASK-073 record (§12.2 and §13.1): a temporary maintenance deployment (untested code under
pressure; undone by the next deployment); a guarded RPC method (permanent RPC expansion); a temporary
operator Worker (needs RPC and a trigger); an epoch derived from the Worker version (renews every
generation on every deployment); binding the Valuation KV namespace to the storage Worker (grants
access to all Valuation data); a dedicated KV namespace or control Durable Object (new persistence);
alarms (undocumented restore semantics); the plan Secret alone (one deletion reopens the restored
object with its pre-recovery generation; D3 not accepted); no Research point-in-time recovery for
4.0.0 (the fallback).

## Consequences and limitations

- **Global effect of the epoch.** Each change renews every object at its next start: every Research
  client reloads once, and a save whose outcome is unknown at that moment must be checked by the user.
  Acknowledged data is unaffected. The first deployment with the gate has the same one-time effect
  (existing objects have no stored epoch).
- **Global effect of the hold.** Research is unavailable for every user during a recovery.
- **Residual administrative risks.** Releasing the hold before `completed` opens a restored target
  without validation (its generation is renewed). A storage-Worker rollback to a version without the
  gate, or a configuration reversion that restores the restored database's epoch value, skips the
  renewal in the target; other objects that saw the newer epoch close with `epoch_reverted`, which makes
  a revert visible. Whether a rollback restores earlier Secret values is undocumented. Hence the
  deployment and rollback freeze and the never-revert rule.
- The integrity check runs inside `blockConcurrencyWhile` (30-second limit); its duration at the
  maximum object size is unmeasured remotely. An oversized check keeps the object closed, never open.
- Target matching depends on `ctx.id.name` inside an EU object, documented but not yet observed
  remotely. If it is absent, no phase is ever applied and the object stays held (fail closed).
- Local tests cannot prove platform behaviour (`workerd` has no PITR and no jurisdictions). Remote
  checks are listed in the TASK-073 record.

## Related

[ADR-013](ADR-013-research-durable-object-storage.md), [ADR-014](ADR-014-research-eu-jurisdiction.md),
[ADR-015](ADR-015-research-revision-and-idempotency.md),
[TASK-073 record](../tasks/073-research-recovery-operations.md),
[recovery runbook](../operations/recovery.md#research).
