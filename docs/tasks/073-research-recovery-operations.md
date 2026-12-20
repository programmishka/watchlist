# TASK-073 – Research Recovery Operations

**Status:** Done (Phase B implemented and verified locally; remote verification pending under TASK-056 Phase B; R1 open)  
**Release:** 4.0.0  
**Related:** TASK-048b, TASK-049, TASK-055, TASK-056 (R1), ADR-013–016

## 1. Objective

Provide a safe, practical operator-controlled recovery procedure for a single user's Research Durable Object. Close R1 only when recovery is demonstrably usable, including protection against stale client mutations after restoration. Prefer native Cloudflare capabilities and the smallest maintainable solution.

TASK-056 reports that PITR must be invoked inside the object, that renewGeneration is not operationally reachable, and that restoring an old database can resurrect revisions and retry keys. Verify these statements against the current source and official platform documentation. Preserve the existing two-Worker architecture, EU jurisdiction, object identities, user isolation and normal application contracts.

## 2. Scope and approval boundary

Phase A is authorized for local analysis and synthetic experiments only. Phase B requires explicit Product Owner approval of the concrete design. No remote resource creation, deployment, secret changes, production reads or restores are authorized. Do not start TASK-074 or TASK-056 Phase B.

## 3. Phase A – Current-state assessment

- Inspect the existing ResearchStore RPC surface, transaction implementation, generation-aware revisions, retry identities, history cursors and client recovery behaviour.
- Reuse evidence from TASK-048b and TASK-056, including recovery.test.ts; do not repeat already established experiments without a specific reason.
- Verify current Cloudflare PITR APIs, bookmark semantics, retention, restart requirements, Free-plan availability and jurisdiction constraints. Distinguish documented, locally demonstrated and remotely demonstrated capabilities. Time-based bookmarks and undo were not established by earlier experiments.
- Determine how an operator can identify the exact affected object without exposing user identities or changing its jurisdiction or naming scheme.

## 4. Evaluate minimal recovery mechanisms

Compare a temporary operator-only maintenance deployment or invocation, a Secret-driven internal maintenance path, and a narrowly guarded RPC alternative if necessary. A Secret is authorization/configuration, not an execution trigger: explain precisely how each candidate is invoked, how the object is addressed, and how the operation is terminated.

Prefer no public HTTP endpoint, no normal application RPC expansion, no additional permanent Worker, no new dependency and no custom management framework. A temporary maintenance Worker or a change to the existing RPC surface is not pre-approved; explain its necessity, access controls, deployment implications and removal procedure. Verify whether the proposed mechanism is actually supported by the platform. Do not invent a dashboard or CLI restore capability.

Compare complexity, operational safety, failure modes, permissions, cost and reversibility. Recommend one concrete design, including any ADR changes, or report a blocker if no safe minimal design exists.

## 5. Required recovery lifecycle

The proposed design must specify:

1. Explicit operator approval of the target, recovery point and expected data loss. Confirm the exact EU object identity and reject ambiguous or missing targets.
2. Quiesce access to the affected object before recovery; prevent new reads and mutations from observing or modifying an inconsistent recovery state. Account for in-flight requests and async interleaving. Other users must remain unaffected.
3. Capture a pre-restore recovery point and verify that the requested bookmark is usable. Describe a fallback if the pre-restore point cannot be used; do not promise undo unless proven.
4. Arm the restore and perform any required restart according to documented platform semantics.
5. Keep the object unavailable until a fresh, never-reused generation identity has been durably established and restored state validated.
6. Validate schema, review history, summaries, counters, revisions, retry records and capacity invariants. Do not silently repair or truncate inconsistent data.
7. Resume access only after explicit successful completion. Record a minimal operational outcome without tokens, user IDs, financial values or research content in logs.

The recovery lock, operation identity and completion state must not be silently rolled back with the database. Explain where they live, how they survive restart and restoration, and how their absence or corruption fails closed. Do not assume that a flag or generation stored in the restored SQLite database survives PITR. Do not rely on in-memory flags alone. If a separate durable control mechanism is necessary, obtain approval before implementation.

## 6. Concurrency, retries and failure handling

- Old generations must not authorize writes, including retries of acknowledged pre-restore operations whose records disappeared after restoration.
- Check generation before replaying a retry result or accepting a mutation; inspect the actual existing contract and identify any necessary changes.
- Reject or invalidate old history cursors and stale client responses. Confirm that a client refresh cannot silently replay an obsolete edit against restored content.
- Define safe behaviour for duplicate operator commands, interrupted restore, failed restart, failed generation renewal, failed validation and partial deployment.
- A repeated command must not unintentionally restore twice or reopen access prematurely. An ambiguous outcome must remain blocked pending operator investigation.
- Verify that ordinary users, the application Worker and unrelated objects cannot invoke recovery without the approved operator boundary.

## 7. Phase A experiments and evidence

Use synthetic data only. Reuse the existing workerd integration infrastructure. Temporary fixtures are acceptable; remove them after collecting evidence. Where PITR cannot be exercised locally, explicitly identify the remote verification requirement rather than simulating it as proof of platform behaviour.

Cover baseline state, later edits/appends, restored state, generation renewal, stale revision rejection, old retry-key handling, stale cursor handling, concurrent access, isolation of a second user, interrupted recovery and safe resumption. Include negative controls for any newly proposed protection. Distinguish deterministic local tests from remote-only checks. Keep experiment scope proportionate; no repeated full regression suites.

## 8. Phase A deliverables and stop condition

Add a concise design and evidence section to this task record. Update ROADMAP.md with the open decision and R1 status. Use existing recovery documentation for operational implications; avoid duplicating the design across documents. Provide:

- Recommended mechanism and alternatives with reasons for rejection.
- Exact proposed files, interfaces, configuration and operator invocation.
- Recovery state machine, including the location of non-restored control state.
- Failure and rollback matrix, security boundary and expected resource costs.
- Local evidence and explicit remote verification plan for TASK-056 Phase B.
- Decisions requiring Product Owner approval, including any permanent control storage, RPC changes or temporary deployment.

Stop after Phase A. Keep TASK-073 Ready and R1 open. Do not implement the production mechanism before approval.

## 9. Phase B – Implementation (not yet authorized)

Implement only the approved design. Preserve existing Research and Valuation semantics, storage schemas unless an explicitly approved migration is necessary, and ordered deployment. Use the existing test infrastructure. Add targeted permanent regression tests for the approved recovery boundary and failure cases. Keep operator procedures in docs/operations/recovery.md and deployment.md where applicable. No unrelated refactoring or new management UI.

Verify the approved mechanism with synthetic data. If actual PITR is remote-only, prepare a bounded candidate-environment experiment with explicit separate approvals for deployment, restore, rollback and cleanup. Never restore production data as part of this task.

## 10. Verification and acceptance

Follow CLAUDE.md: targeted local tests, relevant real-workerd integration tests, check, lint and build for implementation changes; full regression and security checks through GitHub CI. Preserve failed diagnostic evidence before rerunning tests. Documentation-only Phase A needs only relevant experiment checks and documentation consistency checks.

Technical completion, CI verification and Product Owner acceptance are separate. A local implementation may be Done while remote verification remains pending, but R1 must not be marked resolved or the release gate passed until the approved recovery procedure has been demonstrated in the isolated candidate environment under TASK-056 Phase B, including stale-client rejection and user isolation.

## 11. Non-goals and Git rules

No production recovery, production data access, autonomous deployment, paid services, generic backup platform, Valuation persistence migration or changes to financial logic. No staging, committing, pushing, merging, stashing or other Git-state changes by the agent. Do not modify GitHub or Cloudflare settings. Report deviations and unresolved risks explicitly.

## 12. Phase A record (2026-12-20)

**State:** Phase A complete locally; stopped at the approval gate (§8). The task stays `Ready`, **R1 stays
open**, nothing production-side was implemented, and nothing remote was touched. TASK-074 and TASK-056
Phase B were not started.

**Baseline.** Branch `feature/056-Operational-Readiness-and-Recovery` at `dc12e8b` (TASK-056 Phase A on top
of the TASK-073 specification), working tree clean; Wrangler 4.172.1, `workerd` 1.20261207.1,
`@cloudflare/vitest-plugin` 1.11.1, Node.js 26.8.1. TASK-056 is `Ready` (Phase A complete); its Phase B is
not approved.

### 12.1 Current state, verified

**Source.** `ResearchStore` exposes exactly five RPC methods (`schema.test.ts` pins them); the constructor
runs `ensureSchema` under `blockConcurrencyWhile`; every method runs through `#guard`, which maps any throw
to one generic error. Mutations are one `transactionSync` each and check, in this order, the **generation**,
then the generation-scoped retry identity (replay or `RETRY_KEY_REUSED`), then the symbol revision
(`mutations.ts`), so an old generation can neither write nor obtain a replayed result. History cursors embed
the generation and are refused with `GENERATION_MISMATCH` before any other comparison (`reads.ts`).
`renewGeneration` (`generation.ts`) and `checkIntegrity` (`integrity.ts`) are plain functions over storage,
unreachable from outside. The client discards everything on a generation change, bounds automatic reloads
and refuses to retry an intent captured under another generation (`researchWorkspace.spec.ts`, *refuses to
retry an intent captured under another storage generation*; `researchHistoryWorkspace.spec.ts` for
cursors); drafts and retry intents are in memory only, so a page refresh cannot replay an obsolete edit.
**No contract change is needed for stale-client protection; what is missing is the operational
mechanism.** The TASK-056 statements are confirmed: PITR must be invoked inside the object,
`renewGeneration` is not operationally reachable, and a restore rewinds revisions and forgets later retry
keys (TASK-048b §27.1; `recovery.test.ts`).

**Platform capabilities** (Cloudflare documentation fetched 2026-12-20; *local* = this task on `workerd`;
*remote* = TASK-048b on a synthetic object):

| Capability | Documented | Local | Remote |
| --- | --- | --- | --- |
| `getCurrentBookmark()` | Yes | Works: 59-character strings, lexically increasing across a write | Worked |
| Bookmarks lexically ordered (earlier < later) | Yes | Consistent | Not checked |
| `getBookmarkForTime(t)`, within 30 days, "approximately" | Yes | **Not implemented** ("storage back-end does not implement point-in-time recovery") | **Failed** ("This database has no history", seconds after writes) |
| `onNextSessionRestoreBookmark(b)` returns an undo bookmark; restore on next restart; `ctx.abort()` to restart | Yes | **Not implemented** (same error) | Restore-to-bookmark worked once, default namespace |
| Undo by restoring to the returned bookmark | Yes | — | Not tested |
| Restore covers the whole database, including the KV API's `__cf_kv` table | Yes | — | — |
| 30-day retention; plan restriction | 30 days; none stated | — | Free account restored once |
| Restore of an EU-jurisdiction object | Not addressed | — | **Not tested** |
| `ctx.abort()` inside `blockConcurrencyWhile` | Not addressed | Resets the object; the in-flight call fails with the abort reason, uncatchable | — |
| New Worker version: in-flight requests that touch storage are stopped with an error; the constructor runs on every start | Yes | — | — |
| `wrangler secret put` / `delete` create and deploy a new version; values unreadable afterwards | Yes | — | — |
| `ctx.id.name` (for `idFromName` callers) and `ctx.id.jurisdiction` inside the object; `idFromString` works across jurisdictions | Yes | — | — |
| Cron Triggers: 5 per account on Free, 10 ms CPU per invocation; an omitted `triggers` block **keeps** existing crons, `crons: []` removes them | Yes | Not exercised | — |
| `cf durable-objects export` (read-only copy by name and jurisdiction) | Yes | — | Not tested |

There is no dashboard, Wrangler or REST restore for Durable Object SQLite; none is assumed.

**Identifying the object.** The object identity is `RESEARCH_STORE.jurisdiction("eu").idFromName(sub)`, and
the hash cannot be computed outside Cloudflare. The operator therefore names the target by the user's
verified Access `sub`, which is placed **only** in a write-only Worker Secret and never in logs, records or
chat; inside the object the match is `ctx.id.equals(env.RESEARCH_STORE.jurisdiction("eu").idFromName(sub))`
plus `ctx.id.jurisdiction === "eu"`, so naming and jurisdiction stay unchanged. Where the operator reads a
user's `sub` in the Zero Trust dashboard is **unverified** (Phase B check).

### 12.2 Mechanisms compared

| Candidate | Invocation, addressing, termination | Verdict |
| --- | --- | --- |
| **A. Secret-driven maintenance gate inside `ResearchStore`** (recommended) | The plan is a storage-Worker Secret; each phase change is a `wrangler secret put`, which deploys a new version and restarts objects. The **trigger** is the next start of the target object, caused by a temporary Cron Trigger whose `scheduled` handler calls an existing read method on the target stub, or by the user's own Research request. Addressing as above. Terminated by the `open` (or `cancel`) phase, then deleting the Secret and the cron | No new RPC method, no HTTP route, no extra Worker, no dependency, no external store |
| B. Temporary maintenance deployment (special build with recovery code) | Deployed only during an incident; still needs a trigger and a lock | Rejected: untested code deployed to the production storage Worker under pressure, and any added method is reachable by the bound application while deployed |
| C. Guarded RPC method (token compared with a storage-Worker Secret) | Needs a caller (cron or a temporary Worker) | Rejected: permanent RPC expansion against ADR-013's rule, guarded by a string comparison, with the same lock problem as A |
| D. Temporary operator Worker bound by `script_name` | Can only call RPC, so needs C plus its own trigger (public URL behind Access, or cron) and its own lifecycle | Rejected: strictly more moving parts than A |
| E. External control store (KV binding or a control Durable Object) | Read at every object start | Rejected as unnecessary: the Secret already lives outside the restored database; E adds a read per object start and the same "deleted too early" risk |
| F. No Research point-in-time recovery for 4.0.0 | — | Fallback if A is rejected or the remote checks below fail |

### 12.3 Recommended design (A), as proposed for Phase B

**Control state and where it lives.**

| State | Location | Survives a restore? |
| --- | --- | --- |
| Recovery lock, operation identity (plan ID), target, phase, restore point | Storage-Worker Secret `RESEARCH_MAINTENANCE_PLAN` (JSON, a few hundred bytes; Workers variable limit 5 KB) | Yes (Worker configuration, not the database) |
| Quiesce marker `{plan, bookmark}` | `meta` row `recovery_quiesced`, written **after** the restore point | **No, by design:** its disappearance is the proof that the restore took effect |
| Renewal marker `{plan, previous}` | `meta` row `recovery_renewed`, written in the same transaction as `renewGeneration`, after the restore | Yes (written after the last restore) |
| Completion `{plan}` | `meta` row `recovery_completed` | Yes |
| Per-instance gate | In memory, derived at every start from the two durable sources above | Not needed: every phase change restarts the object |

No schema migration: `meta` is already a key/value table. Absence and corruption: an unparsable plan closes
**every** Research object (Valuation unaffected); a quiesce or renewal marker without a matching plan keeps
the object closed; a missing plan with no marker is normal operation.

**State machine** (evaluated in the constructor under `blockConcurrencyWhile`, after `ensureSchema`; the
target object only, all others behave normally; every non-serving outcome makes each RPC fail generically
before storage is touched, so users see *Research unavailable*):

| Phase in the plan | Condition in the database | Action | Outcome logged |
| --- | --- | --- | --- |
| `quiesce` | object has no `store_state` (missing target) | nothing written | `target_missing` |
| `quiesce` | no marker of this plan | write `recovery_quiesced` with `getCurrentBookmark()` | `quiesced` with the quiesce bookmark and aggregate counts (revision, symbols, reviews) for target confirmation |
| `restore` (+ `restoreAt` time or bookmark) | quiesce marker of this plan present | resolve the bookmark, require it to be **lexically before** the quiesce bookmark, arm it, `ctx.abort()` | `restore_armed` with the target and undo bookmarks, or `bookmark_not_before_quiesce` |
| `restore` | quiesce marker gone, no renewal marker | restore took effect: `renewGeneration` + `recovery_renewed` in one transaction, then `checkIntegrity` | `restored_and_renewed` with problem **count** only |
| `restore` | renewal marker of this plan present | nothing (no second restore, no second renewal) | `restored_and_renewed` |
| `open` | renewal marker present, integrity clean | delete the quiesce and renewal markers, write `recovery_completed`; serve | `completed` |
| `open` | integrity problems | nothing repaired; stay closed | `validation_failed` with a count |
| `open` | quiesce marker present (never restored) / no recovery state | stay closed | `not_restored` / `no_recovery_state` |
| `cancel` | quiesce marker present, not restored | delete the marker; serve | `cancelled` |
| `cancel` | already restored | refused; stay closed | `cancel_after_restore` |
| any but `open` | plan ID already completed | refused; stay closed | `plan_already_completed` |

Logs: one event `research_store_maintenance` with plan ID, outcome, bookmarks and counts only; never the
`sub`, object ID, review content or values.

**Proposed files and interfaces (not written).**

- `src/research-store/maintenance.ts` (new): `parseMaintenancePlan(raw)`, `evaluateMaintenance(storage,
  plan, isTarget, pitr)` returning `{ serve, outcome, abort? }`, with `pitr` an injected interface
  (`currentBookmark`, `bookmarkForTime`, `arm`) so `workerd` tests can substitute PITR, which `workerd`
  does not implement.
- `ResearchStore.ts`: typed `env`, the gate evaluated after `ensureSchema`, checked first in `#guard`;
  `ctx.abort()` after an armed restore.
- `worker.ts`: a `scheduled` handler that, only when a valid plan exists, calls
  `getSummaries([])` on the target stub and ignores its (expected) failure. It is not an RPC method and is
  invoked only by a Cron Trigger.
- `src/research-store/wrangler.jsonc`: `triggers: { crons: [] }`, so every normal deploy removes a leftover
  maintenance cron.
- Tests: unit tests for plan parsing; `workerd` tests for every row of the state machine, the gate in front
  of all five methods, the `scheduled` wake, isolation, and negative controls; permanent regression tests
  replacing this task's prototype.
- Documentation: ADR-017 *Research recovery maintenance gate* (new, superseding nothing; it narrows ADR-013's
  "no administrative surface" to "no administrative RPC or HTTP surface; a configuration-driven gate"),
  ADR-015's recovery section linked to it; ARCHITECTURE §8.3 and §15.4 after implementation; the operator
  steps in `docs/operations/recovery.md`.

**Operator invocation (target).** One plan at a time, so one user at a time. Each step writes the plan from
a protected file through standard input (`npx wrangler secret put RESEARCH_MAINTENANCE_PLAN -c
src/research-store/wrangler.jsonc < plan.json`) and waits for the logged outcome before the next one:
`quiesce` → confirm the counts → `restore` with `restoreAt` → `restored_and_renewed` with zero problems →
`open` → `completed` → delete the Secret and the cron. The case record keeps a label, the plan's SHA-256,
the bookmarks and the outcomes. The temporary Cron Trigger (`* * * * *`, dashboard → the storage Worker →
Triggers) is optional for the owner's own account, whose own request also wakes the object.

### 12.4 Failure and rollback matrix

| Event | Result | Operator action |
| --- | --- | --- |
| Duplicate `secret put` of the same phase | New version, object restarts, step is idempotent | None |
| Wrong or missing target | `target_missing` (nothing written), or unexpected counts at `quiesce` | `cancel`, fix the plan |
| Corrupt plan | Every Research object closed; Valuation unaffected | Fix or delete the Secret |
| In-flight request at a phase change | Stopped by the platform if it touches storage; mutations are atomic transactions | None; the client retries or reloads |
| Restore armed but not applied (failed restart) | Quiesce marker still present: re-armed with the same bookmark on each start, still closed, generation unchanged | Investigate; `cancel` returns to the unrestored state |
| Restore applied to an unintended point (time lookup is approximate) | Counts after `restored_and_renewed` differ from expectation | New plan restoring to the logged **undo** bookmark (undo untested) |
| Renewal transaction fails | Rolled back; retried on the next start; closed meanwhile | None, or investigate |
| Validation fails | Closed; nothing repaired | Undo with a new plan, or keep closed and investigate (export) |
| Secret deleted during `quiesce`, or after renewal but before `open` | Marker without plan: closed | Restore the Secret with the same plan |
| **Secret deleted after `restore_armed` but before the first post-restore start** | The restored database carries no marker, so the object **opens with the restored generation**: the stale-edit hazard (demonstrated, see 12.5) | **Never delete the Secret before `completed` or `cancelled`.** Residual risk; superseded by the recovery epoch proposed in §13 |
| Normal release deploy during a recovery | Secrets persist; the cron is removed by `crons: []`; the state machine continues on the next start | Re-add the cron |
| Storage-Worker rollback to a version without the gate during a recovery | No gate: the object serves whatever state it is in | Forbidden by the procedure during a recovery |
| Platform: `getBookmarkForTime` unusable | No restore point can be chosen except bookmarks recorded earlier | Blocker for A; see decision D4 |

**Security boundary.** Changing the plan requires Cloudflare permission to edit the storage Worker, the same
privilege that can already deploy its code. The application Worker cannot read the storage Worker's Secret
and cannot change a phase; it can only wake objects, as it already does. Users can wake only their own
object. Other objects are unaffected unless the plan is unparsable.

**Expected cost.** Per recovery: about 5 Secret updates (versions); with a cron, one Worker invocation and one
Durable Object request per minute while the plan exists; a few rows written (markers, renewal). The
`scheduled` handler stays far below the 10 ms cron CPU limit (one RPC call); the integrity check runs inside
the object under the 30-second `blockConcurrencyWhile` limit and must be measured at the maximum object size
in Phase B (unmeasured; an oversized check would keep the object closed, not open it).

### 12.5 Local evidence (synthetic, real `workerd`)

A temporary prototype test (`tests/integration/task073-prototype.test.ts`, deleted after the run) implemented
the state machine above as a plain function over the real store's SQLite, with recorded fake arming
(`workerd` has no PITR) and a simulated platform restore that replaces **every** table, `meta` included.
Result: 2 behaviour tests passed and the probe run produced the platform table above. One additional run was
a deliberate failure used only to print the probe evidence.

- **Happy path:** quiesce (repeated: idempotent) → a bookmark not before the quiesce point refused, nothing
  armed → armed once → simulated restore → `restored_and_renewed` with a new generation → repeated start
  neither re-armed nor renewed again → plan removed too early: closed (`marker_without_plan`) → `cancel`
  refused after a restore → `open`: `completed`; the same plan ID cannot start again. Afterwards a stale
  edit, the late append's frozen retry (`LATE-CREATE`) and a pre-restore cursor were all
  `GENERATION_MISMATCH`; a fresh append on the new generation succeeded; `checkIntegrity` was clean; the
  second user's tables were identical before and after.
- **Failure paths:** a corrupt plan closed both users' objects; a plan removed during quiescence kept the
  object closed; `open` without a restore was refused; an armed restore that did not apply was re-armed with
  the same bookmark while the generation stayed unchanged; `cancel` before a restore reopened it without data
  change; a deliberately corrupted counter after a restore gave `validation_failed:2` and was not repaired.
- **Negative control for the residual hazard:** deleting the plan between arming and the first post-restore
  start reopened the object with the **restored, pre-recovery generation**, the hazard that renewal exists
  to prevent.
- Reused, not repeated: `recovery.test.ts` (restore without renewal lets a stale edit match different
  content; renewal refuses old generations, cursors and retries).

**Remote-only, not proven locally:** real restore and restart, time-based bookmarks after a realistic delay,
undo, EU-jurisdiction restore, `ctx.abort()` inside the constructor on Cloudflare, object restart on a
Secret change, the Cron Trigger wake, and the integrity-check duration at large sizes.

### 12.6 Remote verification plan (for TASK-056 Phase B, after implementation; each step separately approved)

In the isolated candidate environment proposed by TASK-056 (never production), with two synthetic users:
seed reviews for both; wait at least one hour; confirm `getBookmarkForTime` for a point at least 30 minutes
back; run the full plan sequence against user A with the cron wake; verify restored content, a new
generation, stale-edit and stale-cursor rejection from a second browser tab, and that user B was untouched
and reachable throughout; measure RTO; optionally (separate approval) undo; delete the candidate Workers
afterwards. Budget: well under 1,000 Worker and Durable Object requests and 100 rows written; expected cost
0 on Free.

### 12.7 Decisions requiring Product Owner approval

- **D1** Adopt design A (Secret-driven gate with a Cron Trigger wake), or choose F.
- **D2** The permanent additions: the Secret name, the `scheduled` handler, `triggers: { crons: [] }` in the
  committed storage configuration, three `meta` marker keys, and ADR-017.
- **D3** *Not accepted* by the Product Owner (follow-up instruction, 2026-12-20). Replaced by D3a and D3b in §13.
- **D4** *Deferred* by the Product Owner until time-based bookmarks have been tested remotely; no bookmark
  logging is designed or implemented.
- **D5** Implementation in this task's Phase B and the candidate experiments under TASK-056 Phase B, each
  with its own approval.

### 12.8 Verification and acceptance (Phase A)

| Check | Result |
| --- | --- |
| Temporary prototype on real `workerd` (`npx vitest run --config vitest.integration.config.ts …task073-prototype.test.ts`) | Behaviour tests passed; probe evidence recorded; file deleted, `git status` clean afterwards |
| Documentation consistency (links and anchors of the changed files, `prettier --check`) | See the completion report |

No production code changed, so `check`, `build` and the suites were not required; the complete suites run
in GitHub CI. R1 is **not** resolved: it stays open until the approved mechanism is demonstrated in the
candidate environment (§10).

## 13. D3 follow-up: accidental removal of the plan Secret (2026-12-20)

**Instruction.** The Product Owner accepted the architecture in principle (no public recovery API, no
additional RPC method, no additional permanent Worker, no new dependency, the existing generation model
preserved), did not accept D3, and deferred D4. Question: can recovery stay fail-closed if the plan Secret
is removed after the restore is armed but before generation renewal completes?

**Why the database cannot help.** After a restore the database is exactly the restore point, which predates
the incident, so nothing written during the recovery survives in it. Any decision at the first post-restore
start must therefore come from state outside the database. The only existing, zero-cost place for such
state is the storage Worker's configuration; with a single item (the plan), one deletion removes all of it.

### 13.1 Options

| # | Control state | Covers plan removal? | Implementation / operation | Cost, security | Verdict |
| --- | --- | --- | --- | --- | --- |
| 1 | Plan Secret only, plus procedure | No (the hazard) | None / strict checklist | — | Not accepted (D3) |
| 2 | Plan Secret; the `scheduled` handler wakes the target again in the same invocation right after `restore_armed` | Shrinks the window from up to a minute to one invocation; still procedural | Small / none | — | Cheap complement only |
| 3 | **Recovery epoch**: a second, plan-independent configuration value | **Yes** for the stale-client hazard (below) | Small: one comparison and one `meta` key at object start, an arming guard / one extra step per recovery | One read per start inside the existing start transaction, two rows per object per bump; no new privilege | **Recommended** |
| 4 | Epoch from the Worker version (`version_metadata` binding) | Yes, automatically | Small / none | Every deployment and Secret change would renew every generation, contradicting ADR-015 ("changes only through recovery") and reloading all clients after each release | Rejected |
| 5 | Global hold flag in configuration (all Research closed while set) | Yes, including explicit reopening | Small / one more step | Research unavailable for **every** user during a recovery | Optional add-on (D3b) |
| 6 | Existing `WATCHLIST_KV` namespace bound to the storage Worker | Yes | Medium; KV propagates in up to about 60 s / extra cleanup | Grants the storage Worker read and write access to every user's Valuation data; one KV read per object start | Rejected (security) |
| 7 | Dedicated KV namespace or a control Durable Object | Yes | Medium | New permanent persistence; a control object needs an RPC method or a new class migration | Rejected (constraints, proportionality) |
| 8 | Maintenance deployment with explicit reopening (closed mode in code or in maintenance-only `vars`) | Only until the next ordinary `npm run deploy` or rollback, which reopens it; more likely than a Secret deletion | Medium / high | Untested special build | Rejected as the primary guard; its useful part is option 3 |
| 9 | Durable Object alarm | Unknown | — | Alarms live in the object's storage, their restore semantics are undocumented and they can only be set from inside | Rejected |

### 13.2 Recommended guard: recovery epoch (option 3)

- **Configuration.** `RESEARCH_STORE_RECOVERY_EPOCH`, a storage-Worker Secret declared in `secrets.required`
  (Wrangler then refuses a deploy without it). Values are never reused: a UTC timestamp such as
  `E-20261220T1345Z`. Changing it is one `wrangler secret put`, which deploys a new version and restarts the
  objects. *Alternative for D3a:* a committed `vars` value, which no dashboard action can delete and every
  deploy reapplies, but each bump then needs a repository change or a `--var` override that the next ordinary
  deploy reverts (a revert causes one more renewal, the safe direction).
- **Object start** (constructor, under `blockConcurrencyWhile`, after `ensureSchema`, before the plan step):
  a missing or malformed epoch closes every Research object (Valuation unaffected); if `meta.recovery_epoch`
  differs from the configured value, including when absent, `renewGeneration` and the new value are written in
  **one** transaction before anything is served; otherwise nothing happens.
- **Arming guard.** The quiesce marker records the epoch in force at quiescence; `restore` arms only when the
  configured epoch differs from it. Because the restore bookmark must also precede the quiesce bookmark, the
  restored database's epoch is always an earlier, different value, so **its first start renews the
  generation whether or not the plan still exists**. Restarts and interruptions are covered because the
  renewal is atomic and repeated until recorded.
- **Model.** The generation stays opaque, compared for equality and renewed only by `renewGeneration` as
  part of a recovery; ADR-015 is unchanged. ADR-017 would record the epoch together with the gate.
- **Side effect.** Each bump renews every object once: every user's Research client discards its cache and
  reloads once, and an unknown-outcome save in flight at that moment is refused and needs a reload.
  Acknowledged data is never affected. Recoveries are rare, so this is the accepted price.
- **First deployment.** The epoch Secret must exist before the storage Worker's first deployment (for a
  Worker that does not exist yet, Wrangler requires `--secrets-file`); the deployment checklist would gain
  this step.

**What it does not cover (residual, proposed for D3b).**

1. **Explicit reopening and validation are skipped** when the plan is removed after arming: the restored
   object reopens by itself, with a fresh generation and the approved restore point, but without the
   integrity check and without the operator's explicit `open`. It fails *safe*, not *closed*. Safeguard:
   run a new plan (`quiesce` → `open`) to validate it; or adopt option 5 if a fully closed state is required.
2. **Epoch reuse or revert inside the window**: reusing the restored database's epoch value, or rolling the
   storage Worker back, before the first post-restore start (negative control 2). Whether a rollback restores
   an earlier version's Secret values is undocumented. Safeguards: timestamp values only; no storage-Worker
   deployment or rollback during a recovery.

### 13.3 Targeted evidence (synthetic, real `workerd`)

A temporary prototype (`tests/integration/task073-epoch.test.ts`, deleted after the run) added the epoch step
to the Phase A model with the same simulated restore of every table. Both tests passed:

- Arming was refused before the bump (`epoch_not_bumped`) and allowed after it. The bump renewed both users'
  objects once, and a second start did nothing. With the plan removed after arming and the restore applied,
  the first start (no plan at all) renewed the generation; the stale edit, the late append's frozen retry and
  the pre-restore cursor were `GENERATION_MISMATCH`; the detail showed the restored revision under the new
  generation.
- A crash injected inside the renewal transaction left the generation and the recorded epoch unchanged, and
  the next start renewed. A missing or malformed epoch kept the object closed.
- **Negative controls:** without a bump, the restored object kept its pre-recovery generation (the D3
  hazard); with the epoch reverted to the restored value before the first start, likewise.

Remote-only additions to the §12.6 plan: object restart on an epoch Secret change, rollback behaviour of
Secret values, and the one-time client reload observed in a second tab.

### 13.4 Operational safeguards (required in every variant)

1. One recovery at a time, run from the checklist; plan and epoch values kept in the secure case location.
2. Wake the object immediately after `restore_armed` (option 2, or the user's own request) and wait for
   `restored_and_renewed` before any other action.
3. Freeze storage-Worker deployments and rollbacks for the duration of a recovery.
4. Delete the plan Secret only as the last step, after `completed` or `cancelled` is logged.
5. Check afterwards that every expected outcome was logged; a missing `completed` triggers the validation
   run from 13.2, item 1.

### 13.5 Decisions requiring Product Owner approval

- **D3a** Adopt the recovery epoch (option 3), held as a Secret (recommended) or as a committed variable.
- **D3b** Accept residuals 1 and 2 with the safeguards above, or additionally require the global hold
  (option 5).
- **D4** Deferred (unchanged): decided after the remote test of time-based bookmarks.

No production code, dependency, remote operation, deployment or Git state was changed. Phase B remains
unauthorized; R1 stays open.

## 14. Phase B record (2026-12-20)

**Authorization.** The Product Owner approved D1 (adopt the mechanism), D2 (configuration values,
`scheduled` handler, recovery markers, ADR-017), D3a (recovery epoch as a Worker Secret), D3b (an
independent global hold, required during recovery) and D5 (local Phase B implementation and
verification only); D4 (bookmark logging) is deferred until time-based bookmarks are verified remotely.
Constraints kept: no public recovery API, no additional RPC method, Worker, storage or dependency, no
Valuation change, the generation model unchanged. No remote operation was performed.

**State:** `Done` locally (technical completion). **R1 stays open** until the remote demonstration
(§14.6) under TASK-056 Phase B. GitHub CI and Product Owner acceptance are pending. TASK-074 and
TASK-056 Phase B were not started.

### 14.1 Implementation

| File | Change |
| --- | --- |
| `src/research-store/recoveryConfig.ts` (new) | Strict parsing of the three Secrets (epoch `E-YYYYMMDDTHHMMZ`; hold exactly `off`/`on`; plan JSON with closed keys, the target validated by the shared user-ID policy and kept exactly as issued); target matching |
| `src/research-store/recovery.ts` (new) | `startRecoveryGate` (configuration → epoch → plan → hold), `applyRecoveryEpoch` (renewal and epoch in one transaction; revert detection), the four phases, `platformRecovery` (Cloudflare PITR and `ctx.abort()`), `wakeRecoveryTarget` |
| `src/research-store/ResearchStore.ts` | Typed `env`; the gate is evaluated after `ensureSchema` under `blockConcurrencyWhile`; the gate starts closed (`not_started`) and `#guard` refuses every call while it is closed; test seam `options.recovery` |
| `src/research-store/worker.ts` | `scheduled` handler calling `wakeRecoveryTarget` |
| `src/research-store/wrangler.jsonc` | `secrets.required: [RESEARCH_STORE_RECOVERY_EPOCH, RESEARCH_STORE_HOLD]`, `triggers.crons: []` |
| `src/research-store/generation.ts` | Comment only (its caller) |
| `scripts/dev.mjs` | Synthetic local values for the two required Secrets in the storage Worker's environment |
| Tests | `src/research-store/recoveryConfig.spec.ts` (new), `tests/integration/recovery-gate.test.ts` (new), `RecoverableResearchStore` in `tests/integration/worker.ts`, test bindings in `tests/integration/wrangler.jsonc` and `vitest.integration.config.ts`, `scripts/dev.spec.ts`, `deploymentConfiguration.spec.ts` (pins the Secrets and the empty crons; `triggers` moved from the forbidden keys to an exact match) |

`Cloudflare.Env` is unchanged: Wrangler's two-configuration type generation takes Secrets from the first
configuration only, so the store reads its values through `RecoveryEnvironment` (`unknown` fields,
validated at runtime).

**Deviations from the Phase A design, and why.**

- **Names.** The plan Secret is `RESEARCH_STORE_RECOVERY_PLAN` (was `RESEARCH_MAINTENANCE_PLAN`) so the
  three values share one prefix; the event is `research_store_recovery` (was `research_store_maintenance`);
  `restored_and_renewed` is `restored`; `target_missing` is `target_empty` (the constructor creates the
  schema for any addressed object, so a wrong identity shows as an empty object; nothing is written).
- **One renewal path.** The epoch step is the only place that renews; the `restore` phase records that
  the restore took effect and runs the integrity check. A restored database always differs in epoch, so
  its renewal already happened in the same start.
- **Finished marker.** `recovery_finished` records `completed` or `cancelled`, so a repeated `cancel` is
  idempotent instead of re-closing the object.
- **Target matching** uses `ctx.id.name` and `ctx.id.jurisdiction` instead of comparing IDs: `workerd`
  throws `Jurisdiction restrictions are not implemented in workerd.` on `jurisdiction('eu')` and does
  populate `ctx.id.name` (probe). Remote confirmation is in §14.6.
- **Added:** an epoch older than the stored one closes the object without writing (`epoch_reverted`), so
  a revert is visible in every object that saw the newer value; a newly created object records the
  epoch without renewing (its generation was never handed out); refusals for a restore point outside
  the 30-day window, a failed time lookup and a failed arming.
- **Not added:** the immediate re-wake after arming (§13.1 option 2); the mandatory hold covers the window.
- **First deployment.** Wrangler rejects a new Worker whose required Secrets are not supplied, and
  `wrangler secret put` would first create a placeholder Worker, so the first storage deployment uses
  `wrangler deploy --secrets-file` ([deployment](../operations/deployment.md#first-400-deployment-checklist-prepared-not-executed)).

### 14.2 Gate outcomes (target object)

| Phase | Database | Outcome | Serves (if hold `off`) |
| --- | --- | --- | --- |
| `quiesce` | no marker of this plan, data present | `quiesced` (bookmark taken before the marker is written; epoch; counts) | No |
| `quiesce` | empty object | `target_empty`, nothing written | No |
| `restore` | quiesce marker, epoch not newer | `epoch_not_bumped` | No |
| `restore` | quiesce marker, point invalid | `restore_point_out_of_range`, `restore_point_unavailable`, `restore_point_not_before_quiesce`, `arm_failed` | No |
| `restore` | quiesce marker, checks pass | `restore_armed` (target and undo bookmarks), then `ctx.abort()` | No |
| `restore` | quiesce marker gone | `restored` (integrity problem count, counts); repeated: `restored`, nothing else | No |
| `open` | `restored` recorded, integrity clean | `completed` | **Yes** |
| `open` | integrity problems / not restored / nothing | `validation_failed` / `not_restored` / `no_recovery_state` | No |
| `cancel` | quiesce marker | `cancelled` | **Yes** |
| `cancel` | otherwise (possibly restored) | `cancel_refused` | No |
| any | plan finished, other phase | `plan_already_finished` | No |

Every other object: an unfinished marker without a matching plan gives `marker_without_plan` (closed).

### 14.3 Safety requirements and evidence

| Requirement | Mechanism | Evidence (`recovery-gate.test.ts` unless stated) |
| --- | --- | --- |
| Hold independent of the plan | Separate required Secret, checked last for every object | Procedure test step 5: plan deleted after arming, restore applied, object still closed |
| Missing or malformed configuration fails closed | Validation first; nothing written | Five configuration cases (both users closed, tables unchanged, corrected configuration serves); `recoveryConfig.spec.ts` |
| Plan removal does not reopen during recovery | Hold; epoch renews the restored object anyway | Procedure test step 5; negative control "without the hold" reopens it (renewed) |
| Valuation unaffected | No Valuation code changed; gate inside the storage object | Valuation test: watchlist route `200` while Research returns `PERSISTENCE_ERROR` under the hold |
| Renewal atomic before access | Epoch and generation in one transaction, before any request | Interruption test (rollback leaves every table unchanged; next start renews) |
| Stale edits, retries, cursors rejected | Generation checked first (unchanged contract) | Procedure test: stale edit, the late append's frozen retry and the pre-restore cursor are `GENERATION_MISMATCH`; a fresh append succeeds |
| Reopen only after integrity and explicit authorization | `open` + clean `checkIntegrity`, then hold `off` | Procedure test steps 7–8; validation-failure test (closed, not repaired, stays closed without the plan) |
| Interrupted or failed operations recoverable | Idempotent phases; re-arm while the marker exists; refusals write nothing | Refusal test; cancel-after-arming test; restored plan after accidental removal (step 6) |
| Repeated commands | Idempotent per phase; finished label cannot restart | Repeated `quiesce`, `restore`, `open`, `cancel`; `plan_already_finished` |
| User isolation | Only the target acts on the plan | Bystander tables unchanged except its one renewal; non-target users serve while another object is in recovery (hold `off`) |
| Never reuse or revert the epoch | Revert closes objects that saw the newer epoch | Negative control: revert reproduces the hazard in the restored object and closes the bystander with `epoch_reverted` |
| Logs free of identities | Closed vocabulary; no target or object ID | Procedure test asserts the target name never appears in any log call |
| Wake | `scheduled` → `getSummaries([])` on the target, only with a valid plan | Wake test (one call to `eu`; none for absent, malformed or incomplete plans) |

**Simulated, not Cloudflare PITR.** `RecoverableResearchStore` records arming and restarts; the test
replaces every table (`meta` included) with a snapshot whose bookmark is a real `getCurrentBookmark()`
value, then restarts the object with `evictDurableObject`. Nothing here proves the platform's restore,
restart or time lookup.

### 14.4 Verification (local)

| Check | Result |
| --- | --- |
| `npx vitest run src/research-store/recoveryConfig.spec.ts scripts/dev.spec.ts src/lib/server/research/deploymentConfiguration.spec.ts` | 23, 7 and 15 tests passed |
| `npm run test:integration` (complete suite, justified: the constructor of every object changed) | 15 files, 112 tests passed, including the 17 new gate tests and the cross-script project |
| `npm run check`, `npm run lint`, `npm run build` | Passed (0 errors, 0 warnings) |
| `wrangler dev` of the storage Worker with the local values (temporary state in `/tmp`) | Both values bound as Secrets, no warning; removed afterwards |
| Integrity-check duration, temporary test (deleted): 1,000 symbols × 200 reviews, 200,000 rows, 158 MB | Clean; 1.40–1.48 s per run locally, far below the 30-second `blockConcurrencyWhile` limit. Run once as a deliberate failure to print the figures. Remote duration unmeasured |
| Probe (deleted): `jurisdiction('eu')` and `ctx.id.name` on `workerd` | Throws / populated; run once as a deliberate failure to print the result |

`workerd` prints `uncaught exception` lines for calls refused by a closed gate; the runs exit 0 with no
unhandled error. The unit, E2E and audit suites are left to GitHub CI (no UI or contract change).

### 14.5 Limitations and residual risks

- **Global effects.** Each epoch change, and the first deployment of the gate, renews every object once
  (every Research client reloads once; an unknown-outcome save must be checked). The hold closes
  Research for every user during a recovery.
- **Administrative rollback and configuration reversion.** A storage-Worker rollback to a version
  without the gate, or an epoch set back to the restored database's value, skips the renewal in the
  restored object. Objects that saw the newer epoch close (`epoch_reverted`), so a revert is visible but
  not prevented in the target. Whether a rollback restores earlier Secret values is undocumented.
  Safeguards: deployment and rollback freeze for the whole recovery; timestamp epochs only, never reused
  or reverted.
- **Early hold release.** Releasing the hold before `completed` opens a restored target without
  validation (its generation is renewed). Safeguard: release only after `completed`/`cancelled`.
- **Unverifiable "was it restored?" case.** A `restore` phase without a prior `quiesced` outcome for the
  same plan is read as an applied restore (the marker is absent either way). Nothing is lost; the logged
  counts show it. Safeguard: never skip `quiesce`.
- **Remote unknowns:** real restore and restart, `ctx.abort()` in the constructor, time-based bookmarks
  (failed in TASK-048b), undo, EU-object restore, `ctx.id.name` in an EU object (if absent, no phase is
  ever applied and the object stays held), restarts on Secret changes, the cron wake.

### 14.6 Proposed remote verification (TASK-056 Phase B; each step needs its own approval)

In the isolated candidate proposed by TASK-056 (`watchlist-candidate`, `watchlist-candidate-research-store`,
temporary KV namespace and Access application; never production), with two synthetic users A and B:

1. **Deploy** the candidate (storage Worker first, `--secrets-file` with a fresh epoch and hold `off`),
   then the application; check that no `generation_renewed` appears for new objects.
2. **Seed** reviews for A and B through the UI; note counts; open a second tab for A. Wait at least one
   hour, then add one more review for A (the expected loss after the restore).
3. **Hold on**; add the Cron Trigger. Both users see *Research unavailable*; Valuation works.
4. **Quiesce A**: expect `quiesced` with the expected counts (this also proves `ctx.id.name` in an EU
   object).
5. **Bump the epoch**: expect one `generation_renewed` per object as it starts.
6. **Restore** with `restoreAt` between the seeding and the last review: expect `restore_armed` (proves `getBookmarkForTime`),
   then, after the next cron wake, `restored` with `problems: 0` and the earlier counts (proves the
   restore, `ctx.abort()` and the restart). `restore_point_unavailable` is a finding: stop; D4 is then
   decided.
7. Optional, separately approved: repeat steps 4–6 for a second plan and **delete the plan** right after
   `restore_armed`; expect `generation_renewed` with the object still closed; put the plan back and
   continue.
8. **Open** → `completed`; **hold off**. Verify A's restored content, that A's old tab is refused and
   reloads once, and that B is unchanged and reloads once. Measure RTO from step 3.
9. Optional, separately approved: set a new epoch, then `wrangler rollback` the candidate storage Worker
   to the previous version and observe whether objects report `epoch_reverted` (answers whether a
   rollback restores Secret values); optionally test undo with the logged undo bookmark.
10. **Delete** the plan, the cron and, finally, the candidate Workers and resources (separate approval).

Budget: well under 1,000 Worker and Durable Object requests and 200 rows written; expected cost 0 on
Free. Stop on a paid prompt, a public URL on a storage Worker, any production resource affected, or a
result that contradicts this record. R1 is resolved only when steps 1–8 succeed.
