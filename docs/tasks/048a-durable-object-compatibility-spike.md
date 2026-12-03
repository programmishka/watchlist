# TASK-048a — Durable Object Compatibility Spike

## Status

Ready

## Objective

Prove or disprove the feasibility of the proposed SQLite-backed Durable Object per authenticated user, hosted in a separate Worker and accessed through a cross-script RPC binding from the existing SvelteKit application. This is a time-boxed technical investigation, not production Research persistence implementation.

## Required reading

- `CLAUDE.md`, `ARCHITECTURE.md`
- `docs/architecture/stock-research-architecture-design.md`, especially Revision 2 §§R7–R10, R13–R15 and subsequent supersession notes
- TASK-047, its follow-up, and TASK-048 completion notes
- Existing Wrangler configurations, Vite/SvelteKit adapter configuration, generated environment types, package scripts and test configuration

Inspect the installed versions and current official platform documentation. Distinguish documented capabilities, experimentally verified behavior and unresolved assumptions. Do not rely on outdated examples.

## 1. Scope and decision boundaries

The proposed architecture is one SQLite-backed Durable Object per authenticated user. Existing Watchlists and Target Prices remain in KV without migration. Research remains independent of Valuation, providers and allocation.

Evaluate the separate Worker approach described in §R7.7. SQLite and the second Worker are authorized for experimentation only; final production adoption remains subject to Product Owner approval. Prefer EU jurisdiction if supported by the current plan; do not silently select a permanent production jurisdiction.

Record O16 (normalized source URLs containing literal backslashes or double quotes are rejected; percent-encoded equivalents remain allowed) and O17 (explicit null clears frequency; PUT requires explicit frequency and override fields) as recommended decisions awaiting explicit PO confirmation if not already confirmed. Do not change TASK-048 domain behavior.

Time-box the investigation to approximately four hours of active work. Report blockers rather than expanding into an unrelated framework migration.

## 2. Isolated experimental setup

Create a minimal experimental Worker exporting a SQLite-backed Durable Object class and a default fetch handler that rejects public HTTP requests. Use a separate Wrangler configuration with `new_sqlite_classes`, and a temporary application-side cross-script binding using `script_name`.

- Use synthetic user identities and synthetic records only.
- Keep all experimental configuration, state and routes isolated from production. Never use production KV, secrets, Access credentials or existing user data.
- No production provisioning or deployment. Any remote preview experiment requires separate explicit PO approval of its exact scope, resources and potential costs; local experiments are the default.
- Ensure the eventual storage Worker would have no public route, workers.dev hostname or preview URL; investigate applicable configuration settings.
- Record exact commands and configuration fragments so the experiment is reproducible.

## 3. SvelteKit, Wrangler and RPC compatibility

Resolve U1 and U2 from §R7.7 using the actual installed toolchain:

1. Demonstrate a typed RPC call from the existing SvelteKit integration to the experimental DO through a cross-script binding, not merely a direct DO test or HTTP fetch.
2. Run Wrangler type generation and record the exact generated namespace type. If necessary, demonstrate a minimal typed interface/import without `any` or unchecked casts. Explain how generated types remain reproducible.
3. Exercise the actual adapter `getPlatformProxy` development path used by `npm run dev`. Record whether separate processes are required and whether RPC works.
4. Exercise the built application under local workerd (`npm run preview` or an equivalent documented Wrangler invocation). Verify the adapter does not overwrite the second Worker entry point.
5. Verify `String.prototype.isWellFormed()` under the installed workerd runtime (U3); record the existing dependency-free fallback if unavailable. Do not redesign domain validation.

A successful isolated DO invocation alone is not sufficient evidence of application integration.

## 4. Real SQLite storage and transactional correctness

Use a deliberately minimal experimental schema with a revision counter, records, a unique create request key and a summary row. Do not implement the final Research schema or repository.

Run the following experiments against actual workerd and SQLite storage, not mocks. Use concurrent requests with controlled initial revisions and deterministic assertions; repeat concurrency cases sufficiently to detect intermittent failures and report repetition counts.

| Experiment | Required outcome |
| --- | --- |
| Persistence across restart | Previously committed synthetic records survive a complete local runtime restart using the same isolated persistence directory. |
| Concurrent conflicting edits | Two edits with the same expected revision: exactly one succeeds, exactly one reports conflict; final content matches the winner and revision advances once. |
| Concurrent independent appends | Both records survive; revision advances twice; summary count is correct. |
| Transaction rollback | Inject a failure after revision/record writes and before completion; revision, records and summary all remain unchanged. |
| Unique retry key | Concurrent identical creates produce one record and a replay result; different payload with the same key is rejected. |
| Atomic capacity | At a small synthetic capacity boundary, concurrent appends cannot exceed the limit. |
| User isolation | Two distinct synthetic user IDs resolve to separate objects; neither can read or mutate the other's records. |
| Read-after-write | A successful RPC mutation is immediately observable by a subsequent RPC read. |

Use `transactionSync` with synchronous SQL only. Do not await inside the transaction. Expected domain failures must not accidentally commit partial changes; test both thrown rollback and rejected-result paths as applicable. Report platform errors separately from expected conflicts.

The spike proves mechanisms, not the complete TASK-049 business contract. Preserve the existing pure lifecycle functions as the future source of business rules.

## 5. Integration testing strategy (U4 / O14)

Investigate `@cloudflare/vitest-pool-workers` compatibility with the installed Vitest, Wrangler, Node and workerd versions. Prefer an isolated experimental configuration; do not silently upgrade the project's toolchain or alter the lockfile permanently.

Demonstrate a reproducible automated real-storage test if compatible. Determine whether cross-script RPC requires a separate integration harness. If the pool is incompatible, demonstrate a scripted local Wrangler/workerd alternative suitable for CI, with reliable startup, readiness, cleanup and nonzero failure exit codes.

Recommend the smallest maintainable solution. A fake SQL adapter is not proof of atomicity or isolation.

## 6. Local development and deployment (U5 / O15)

Design and demonstrate a convenient local workflow, ideally a single developer command supervising both processes. Document startup order, readiness, ports, isolated persistence paths, signal forwarding, shutdown and failure propagation. Avoid orphan processes. Preserve the existing valuation-only development behavior and synthetic local authentication.

Document the proposed production deployment order (storage Worker and migration before application binding), independent Worker configurations, type generation, rollback considerations, and how the existing manual deployment convention would evolve. Do not deploy or permanently modify package scripts during this spike.

## 7. Jurisdiction, quotas and operational constraints (O12)

Consult current official Cloudflare documentation and record source URLs and verification dates:

- SQLite-backed DO availability on the Free plan, account-wide request, duration, row-read/write and storage quotas, per-object limits and behavior when quotas are exhausted.
- EU jurisdiction availability and plan requirements, exact namespace API, guarantees and limitations. Distinguish jurisdiction from location hints; local emulation does not prove actual residency.
- Identity implications of changing jurisdiction or Worker namespace after data exists, and the migration implications.
- Recovery/PITR availability and limitations.
- Two-Worker operational implications, including whether both fit the intended free-tier deployment.

Do not infer account-specific entitlements from public documentation. If dashboard or remote verification is necessary, list it as a PO action. No permanent jurisdiction selection or remote write is authorized.

Measure representative SQL cursor row counts and database size where supported, including index overhead and COUNT queries. Clearly distinguish local measurements from billing estimates; do not claim that a COUNT query costs one billed row without evidence. Full workload sizing belongs to TASK-049.

## 8. Carry-forward architecture issues

Record the following requirements for later tasks, without implementing them in the spike:

- TASK-049: preserve immutable create request ID/hash separately from last edit request ID/hash; define bounded edit-retry semantics, including retries after subsequent edits. Keep revisions outside pure domain summaries. Ensure SQL ordering and lifecycle derivation agree with TASK-048, including resolved frequency and deterministic tie-breaks.
- TASK-050: finalize date tolerance O10b, enforce endpoint-specific 8 KiB raw body limit while preserving 4 KiB elsewhere, and test actual serialized legal maximal payloads. Define a minimal authoritative detail/preview context sufficient to compute consequences without a fully loaded history.
- TASK-051: reject stale read responses that would overwrite newer confirmed revisions; scope save results/errors to the originating drawer instance and symbol; preserve explicit frequency clearing and independent valuation state.
- Separate security task: bound authenticated user IDs by UTF-8 bytes including KV key overhead, without changing existing identities.

## 9. Deliverables and cleanup

Write `docs/architecture/durable-object-compatibility-spike.md` with the experimental setup, versions, commands, observed outputs, evidence matrix, limitations, cost/jurisdiction findings and a recommended implementation approach.

Update the Research architecture design with a concise spike verdict and references, preserving historical revisions. Update ARCHITECTURE.md only to distinguish proven feasibility from proposed production architecture. Record remaining PO decisions explicitly.

Remove temporary routes, bindings, experimental dependencies, scripts and isolated runtime state after verification, unless a small reproducibility fixture is explicitly proposed for PO review. Do not remove pre-existing user files or local KV state. Preserve all pre-existing working-tree changes. Document what was removed and how to reproduce the experiment.

## 10. Verification and acceptance gate

Run `npm run test`, `npm run test:e2e`, `npm run check`, `npm run lint`, and `npm run build` after cleanup. Report actual results and any flakes or failures. Verify that no production application path, existing KV repository, authentication behavior or Valuation functionality has changed.

The spike verdict must be one of:

- **PASS (local feasibility):** cross-script RPC works in the actual dev and built application runtime, real SQLite transaction/concurrency/isolation experiments pass, and a reproducible testing and operational approach exists. Any unverified remote/plan-specific conditions remain explicit deployment gates.
- **CONDITIONAL:** core feasibility is promising but one or more required experiments or operational constraints remain unresolved. Identify exact blockers and next evidence needed.
- **FAIL:** core integration or correctness requirement cannot be demonstrated. Recommend alternatives (including D1 if appropriate) for PO review; never silently revert to KV or relax the no-lost-update requirement.

Do not claim remote deployment feasibility as empirically verified if only local tests were performed. Mark the investigation Done when its evidence and verdict are complete, even if the verdict is negative. TASK-049 must not start until a positive feasibility verdict and explicit PO approval of storage, SQLite exception, jurisdiction, testing strategy and two-Worker operations are recorded.

## Completion report

Report files changed, installed versions, exact commands, U1–U5 outcomes, generated types, development process count, each real-storage experiment and repetition count, rollback evidence, test harness compatibility, jurisdiction and plan findings, operational recommendation, quota assumptions, cleanup, final verification results, remaining PO decisions and PASS/CONDITIONAL/FAIL verdict. Identify deviations and unverified claims explicitly.

Do not implement TASK-049. Do not stage, commit, push or deploy. Git and production operations remain with the Product Owner.
