# TASK-077 — Research Recovery Capacity Verification

**Status:** Draft (Product Owner, 2026-12-23; not ready for implementation); **post-release backlog**  
**Source:** [TASK-056 B3 record, R1 disposition](056-phase-b-remote-operational-verification.md#188-r1-disposition-for-product-owner-acceptance-r1-stays-open-until-then)  
**Release:** after 4.0.0. The Product Owner deferred it on 2026-12-23: the maximum-capacity
recovery risk is **accepted temporarily** for the single-user context, which is not evidence that it is
resolved. Reassess before expanding the user base or materially increasing data volumes.

## 1. Objective

Establish whether a Research object at the **maximum supported capacity** can be recovered with the
recovery gate ([ADR-017](../decisions/ADR-017-research-recovery-gate.md)) on the account's Cloudflare
plan, or decide a remediation.

TASK-056 B3 demonstrated functional time-based recovery only for a small synthetic dataset (2 symbols,
11 reviews). The Product Owner closed R1 for that size only. Maximum-capacity recovery is an
**unresolved residual risk**. It is accepted temporarily for the single-user 4.0.0 context, and this
task is deferred after release.

## 2. Evidence so far (kept separate; nothing is extrapolated)

| Kind | Evidence | Source |
| --- | --- | --- |
| Local CPU | Integrity check: 1.40–1.48 s for 200,000 rows (158 MB) on `workerd` | [TASK-073 §14.4](073-research-recovery-operations.md) |
| Remote CPU | Highest Durable Object invocation in the B3 recovery: 5.848 ms. Scheduled handler: 0–1 ms. No `exceededCpu` | [TASK-056 §18.7](056-phase-b-remote-operational-verification.md#187-measurements-and-budget) |
| Remote wall time | Durable Object 17–391 ms per invocation; scheduled handler up to 450 ms (includes waiting for the RPC); active recovery 5 min 43 s, about one scheduled run per step | TASK-056 §18.7 |
| Documented limits | Workers Free: 10 ms CPU per HTTP request and per Cron Trigger. Durable Objects (SQLite): 30 s CPU per request by default, configurable to 5 minutes, with no plan split stated. Free daily: 100,000 requests, 13,000 GB-s, 5 M rows read, 100,000 rows written; 1 GB per object on Free | [TASK-056 §13.5 and §17.1](056-phase-b-remote-operational-verification.md#171-preflight-evidence-documented-limits-and-unresolved-interpretations) |
| Related observation (stateless Worker, not a Durable Object) | TASK-056 B4 Stage A: a W50 composition in the app Worker used 40 ms CPU, above the documented Free 10 ms per HTTP request, and completed without `exceededCpu`. This is an unresolved observation about platform enforcement. It does not show compliance, and it says nothing about the Durable Object limit | [TASK-056 §19.5](056-phase-b-remote-operational-verification.md#195-stage-a-execution-2026-12-23-authorized-b4-0-b4-0c-b4-1-stage-a) |
| Unresolved interpretation | Cloudflare AI reads the effective Durable Object ceiling on Free as 10 ms. The limits page states 30 s. Successful small invocations prove neither | TASK-056 §17.1 |

**Maximum supported capacity:** 1,000 researched symbols per user × 200 reviews per symbol
(`MAX_RESEARCHED_SYMBOLS_PER_USER`, `MAX_REVIEWS_PER_SYMBOL` in `src/lib/shared/research.ts`), that is
200,000 reviews per object, within the other application limits.

## 3. Questions to evaluate

1. **Effective Durable Object CPU constraint on Workers Free.**
   - Which ceiling applies to a Durable Object request on this account?
   - Evidence comes from documentation, Cloudflare support or a bounded measurement, never from an
     assumption.
   - Distinguish the per-request CPU limit from daily quotas and from wall time.
2. **Integrity-check CPU scaling.** Measure locally at staged sizes (for example 1 %, 10 %, 50 % and
   100 % of maximum):
   - CPU and wall time separately;
   - the object start with the gate, generation renewal, `restored` and `open`.
3. **Staged remote verification strategy.**
   - A bounded synthetic-data plan on the candidate, escalating only while the previous stage stays
     within limits.
   - Explicit stop conditions: `exceededCpu`, any exception other than the expected restart at
     `restore_armed`, or the budget.
4. **Safe, resource-efficient dataset preparation.**
   - 200,000 reviews exceed the Free daily 100,000 rows written, so preparation needs a multi-day,
     staged or otherwise approved approach.
   - The approach uses the existing public API or existing code paths only.
   - No production data, no recovery endpoint and no new administrative RPC.
   - Respect the account's shared daily quotas (production shares them).
5. **Recovery feasibility at maximum capacity.**
   - The full gate sequence (quiesce, renewal, time-based restore, restart, integrity check at
     `restored` and `open`), then the first served read and a stale-client refusal, on a maximum-size
     object.
   - Content verified as in TASK-056 §17.2, at least by aggregate and sampled digests.
6. **Remediation if infeasible.** Choose among, and document:
   - an integrity-check optimization (for example bounded or incremental checks, preserving the ADR-017
     guarantees);
   - revised capacity limits;
   - a Cloudflare plan decision.

   Any architectural change needs its own ADR or decision.

## 4. Constraints

- Follow CLAUDE.md and the TASK-056 approval model:
  - every remote action needs separate Product Owner approval;
  - candidate environment only, with synthetic identities and data;
  - no production access, no paid service without an explicit decision, no tracing unless approved;
  - no deliberate overload beyond the approved stages.
- No change to accepted decisions (ADR-013, ADR-015, ADR-017) without a new decision.
- No new production dependency.
- Record local CPU, remote CPU, wall time and documented limits separately, as in §2.

## 5. Expected deliverables (to be detailed when this task becomes Ready)

1. A local analysis with staged measurements and a proposed remote plan, with budget and stop
   conditions, for approval.
2. After approval, the remote results and a recommendation: feasible as is, a remediation option, or a
   plan decision.
3. Updates to the [recovery procedure](../operations/recovery.md), the ROADMAP and the decision
   register.

## 6. Acceptance (draft)

The capacity risk is resolved only if one of these holds:
- a maximum-capacity recovery completes on the candidate without `exceededCpu` and with verified
  content; or
- the Product Owner approves a remediation, and that remediation is verified.

A small-dataset success or a local measurement alone does not close it.

## 7. Out of scope

- Undo, rollback, Secret-rollback semantics and accidental plan removal (unverified in TASK-056;
  separate decisions).
- Market-data capacity (SDI-07, TASK-056 B4).
- Production recovery.
