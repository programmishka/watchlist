# TASK-061 — Valuation Resource Capacity Hardening

**Status:** Ready  
**Prerequisites:** TASK-060 accepted after PR and post-merge CI; TASK-054 identity and removal boundaries retained.  
**Next task:** TASK-055 — Security and Data Integrity Audit.

## 1. Context and objective

TASK-059 identified unbounded numbers of Watchlists and retained Target Prices per authenticated user. Existing per-watchlist membership limits do not bound these resources. Introduce proportionate admission limits in the existing KV-based Valuation architecture, preserving all existing data and normal investment workflows. This is a resource-hardening task, not a persistence redesign.

Read CLAUDE.md, ARCHITECTURE.md, docs/ROADMAP.md, relevant ADRs, the TASK-059 findings and TASK-054 completion record before implementation. Verify actual code and storage layouts rather than relying on historical descriptions.

## 2. Capacity policy

Use the following proposed policy, subject to the feasibility checks below:

| Resource | Limit |
|---|---:|
| Watchlists per authenticated user | 50 |
| Retained Target Price entries per authenticated user | 5,000 |
| Stocks per Watchlist | Existing limit, unchanged |
| Research resources | Existing limits, unchanged |

Count actual stored entries, not only visible stocks or the active Watchlist. Target Prices shared across Watchlists count once per stored symbol. Do not change symbol normalization or identity semantics. Centralize the two new limits using existing domain conventions; do not introduce a generic quota framework.

Before implementing, inspect actual KV serialization, key layouts, field limits, maximum UTF-8/JSON sizes, and current Cloudflare KV value-size limits using official documentation. Estimate conservative worst-case document sizes, including legacy data and JSON escaping. Distinguish count limits from byte limits and account-wide service quotas. If the proposed limits are incompatible with existing constraints, or another independent limit or migration is necessary, stop and request Product Owner approval. Do not inspect production KV or claim existing users are below the limits.

## 3. Admission semantics

- Create Watchlist: reject a new entry when the stored count is at or above the limit. Preserve existing duplicate-name and validation semantics; do not turn an existing no-op into a capacity failure.
- Target Price: reject only creation of a new retained entry when at or above the limit. Updating an existing entry remains possible even above the limit. Clearing an entry follows existing deletion semantics and must remain possible.
- Deleting Watchlists and removing stocks remain possible at or above the limits. Preserve the existing retention policy for Target Prices when stocks or Watchlists are removed. Do not implicitly purge retained prices.
- Reads, filtering, sorting, valuation and allocation remain functional for legacy over-limit data. Do not truncate responses or silently discard data.
- Reject before any persistence write or unnecessary provider call wherever the existing architecture permits. Preserve authentication and input validation precedence and existing error semantics.
- A rejected mutation must not change stored data. Do not create additional KV keys or counters merely to implement these limits.

## 4. Architecture and concurrency

Enforce admission on the server in the existing mutation/service and persistence boundaries, using the authoritative stored state already needed for the mutation. Do not trust browser counts. Avoid extra KV reads when the current operation already loads the document.

KV does not provide transactional compare-and-swap for this read/check/write sequence. Concurrent requests can observe stale state or lose updates. Document the limits as best-effort admission checks, not strict atomic quotas. Do not introduce locks, Durable Objects, D1, or distributed counters. Carry forward the existing concurrent-KV-write limitation to the roadmap/audit; do not claim to resolve it here.

Preserve user isolation and TASK-054's exact identity validation and key byte limits. Research storage and its transactional limits are out of scope.

## 5. API and frontend behaviour

Reuse existing capacity-error conventions where suitable. Inspect the existing per-watchlist capacity response and error mapping; use a stable, machine-readable distinction for the two new limits if existing codes cannot express it. Document any necessary additive error-contract change, including HTTP status and message. Do not change successful response contracts.

Use existing error presentation in Table/Cards and Watchlist management. Provide actionable messages explaining which limit was reached and that existing entries can still be edited or removed. Do not add a dashboard, quota meter, modal or new settings page. Ensure a rejected Target Price creation does not leave a falsely committed value in the UI. Do not imply that removing a stock frees a retained Target Price slot unless existing semantics actually do so. If there is no existing way to clear a retained price for an absent symbol, document that limitation and propose a separate decision rather than silently adding a new management feature.

## 6. Tests and acceptance criteria

Use small injected limits or existing fixtures where appropriate, plus direct assertions of production constants. Do not create thousands of browser rows just to test a boundary.

Cover:
- below-limit, exact-limit and above-limit stored states for both resources;
- successful creation reaching the limit, rejection of the next creation, and no persistence write on rejection;
- existing Target Price updates and clears at and above capacity;
- Watchlist deletion and stock removal at and above capacity;
- existing duplicate/no-op behaviour and validation precedence;
- retained prices across multiple Watchlists and removal/re-addition;
- legacy over-limit reads without truncation or data loss;
- authenticated user isolation and invalid identity rejection;
- API error mapping and existing frontend error handling, including rollback of rejected edits;
- unaffected Target Price formatting, allocation and dividend-yield availability semantics;
- realistic serialization-size measurements and documented concurrency limitations.

Do not weaken existing assertions, increase retries/timeouts, or disable failOnFlakyTests. Use deterministic request synchronization for E2E assertions. No tests may depend on live Yahoo Finance or production storage.

## 7. Verification policy

Follow CLAUDE.md: run targeted unit tests and affected E2E specs once, plus npm run check, npm run lint and npm run build. Run additional targeted integration checks only if relevant. Full regression, coverage, storage integration, dependency audit/review and CodeQL are delegated to GitHub CI. Report local versus pending CI evidence separately. Do not repeatedly run full suites to obtain a green result.

## 8. Documentation

Update existing ARCHITECTURE.md sections describing Valuation persistence, capacity/security boundaries and known limitations in place. Update the relevant ADR only if its documented implementation or decision changes. Update docs/ROADMAP.md and this task record. Keep README/development guide changes limited to actual user-facing or operational changes. No new architecture report or duplicate documentation.

Record the accepted limits, their rationale, actual storage-size evidence, API errors, legacy-data behaviour, and non-atomic KV limitation. Preserve the distinction between implemented behaviour and proposed future work.

## 9. Non-goals

No persistence migration, atomic KV concurrency redesign, new dependencies, additional provider requests, Research changes, allocation changes, unrelated refactoring, CI changes, deployment or remote resource operations. No production data inspection or cleanup.

## 10. Completion and handoff

Report changed files, actual limits and enforcement points, size calculations and sources, error contracts, test results, assumptions, deviations and unresolved risks. Mark Done only for local technical completion when acceptance criteria are satisfied; Product Owner acceptance and successful PR/post-merge CI remain separate. If an essential policy or compatibility issue remains unresolved, keep Ready and request a decision.

Do not stage, commit, push, merge, deploy or change GitHub settings. Stop before TASK-055.
