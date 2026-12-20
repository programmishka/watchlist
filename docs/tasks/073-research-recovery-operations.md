# TASK-073 – Research Recovery Operations

**Status:** Ready (Phase A only)  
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
