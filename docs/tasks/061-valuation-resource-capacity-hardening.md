# TASK-061 — Valuation Resource Capacity Hardening

**Status:** Done (local technical completion; GitHub CI and Product Owner acceptance pending)  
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

## 11. Completion record

**Feasibility (§2).** No conflict was found, so no Product Owner stop was needed and the proposed
policy was implemented unchanged: 50 Watchlists and 5,000 retained Target Price entries per user.
Sources: the [Cloudflare KV limits](https://developers.cloudflare.com/kv/platform/limits/) page,
read 2026-12-16: value 25 MiB, key 512 bytes, 1 write per second to the same key; on the Free plan
1 GB of storage per account and a daily write allowance (1,000 writes per day to different keys).
Serialization is a plain `JSON.stringify` of the whole document in both KV repositories, and the
key layouts and the 493-byte identity bound (TASK-054) are unchanged. Worst-case sizes under the
current admission rules, measured through the real repositories by `valuationDocumentSize.spec.ts`:

| Document | Worst case | Size |
| --- | --- | ---: |
| `user:<id>:watchlists` | 50 Watchlists × (UUID ID, 50-code-unit name of six-byte `\u00XX` escapes, 1,000 symbols of 20 ASCII characters); 23,367 bytes per Watchlist + 49 commas + 76 bytes of document overhead | 1,168,475 bytes (≈ 1.11 MiB, 4.5 % of 25 MiB) |
| `user:<id>:target-prices` | 5,000 entries × (20-character key, 24-character JSON number such as `0.0000012345678901234567`, the longest an admissible value can produce); 47 bytes per entry + 4,999 commas + 2 braces | 240,001 bytes (≈ 0.23 MiB, 0.9 %) |

Six bytes per UTF-16 code unit is the maximum JSON/UTF-8 expansion (control characters and lone
surrogates are escaped as `\uXXXX`; other characters need at most three bytes per code unit). The
count limits are therefore product and resource bounds, not byte limits; no separate byte limit
or migration is needed. Account-wide quotas are independent: at the limits one user's two documents
total about 1.4 MB, so the Free-plan 1 GB would hold several hundred fully saturated users. Legacy
documents written before the current field bounds (non-canonical or longer symbols, earlier names
or over-full Watchlists) were not inspected and are outside these figures; nothing about their
reading or removal changes. Production KV was not inspected, and no claim is made that existing
users are below the limits.

**Enforcement points.** `MAX_WATCHLISTS_PER_USER = 50` (`WatchlistService.ts`, next to
`MAX_STOCKS_PER_WATCHLIST`) is checked in `WatchlistService.createWatchlist` after name validation
and the document read, before an ID is generated or anything is written.
`MAX_TARGET_PRICES_PER_USER = 5_000` (`TargetPriceService.ts`) is checked in
`TargetPriceService.setTargetPrice` after symbol and value validation and the document read, and
only when the canonical symbol has no stored key (`Object.hasOwn`). The route therefore never
reaches the quote lookup. Both use the document the operation already loads: no extra read,
counter or key. The count is every stored key or Watchlist, including legacy non-canonical keys
and prices of removed stocks; symbol normalization and identity are unchanged. Selection, stock
addition and removal, Watchlist deletion and Target Price updates are not checked, so they stay
possible at or above the limits. Reads, composition, allocation and dividend-yield availability are
unchanged and process legacy over-limit documents in full.

**Error contract (additive).** `409 WATCHLIST_LIMIT_REACHED`, message *"You can have up to 50
watchlists. Existing watchlists can still be edited or deleted."*; `409 TARGET_PRICE_LIMIT_REACHED`,
message *"You can store target prices for up to 5,000 stocks, including stocks removed from
watchlists. Existing target prices can still be changed."* The existing
`WATCHLIST_STOCK_LIMIT_REACHED` names a per-Watchlist limit and could not express either case.
Precedence: authentication (401), body (413/400) and field validation (400) come first, then
capacity (409). Successful response contracts are unchanged.

**Frontend.** No component change was needed. `WatchlistApiError` carries the server message,
which Watchlist management shows as *"Couldn't create watchlist: …"* and the Target Price cell
shows inline (Table and Cards). A rejected save merges nothing into the view: the distance, sort
value and allocation are unchanged, and the cell keeps the typed draft marked `aria-invalid` for
correction, which is the existing mutation-failure convention (`ARCHITECTURE.md`, *Failure
handling*). It is not treated as committed: leaving the field again retries the save (E2E-verified).
The message does not suggest that removing a stock frees a slot.

**Concurrency.** The limits are best-effort admission checks, not atomic quotas. A stale read can
reject a creation after a deletion elsewhere, or admit one whose write overwrites newer changes
(the existing lost-update limitation, ADR-004). Every write stores the snapshot it read plus at most
one new entry, so the application never writes a document above a limit unless it already was.
Two tests demonstrate this: concurrent creations from the same snapshot both succeed, one is lost,
and the count stays at the limit. Carried forward in `docs/ROADMAP.md` (*Valuation Persistence
Consistency*; input to TASK-055). Not resolved here.

**Limitation and proposed decision.** Target Prices have no delete or clear operation (the UI
rejects an empty value locally; the server rejects zero or negative values as before). A user at
5,000 retained entries can change existing prices but never add a new one, and removing a stock
frees nothing. No management feature was added. Recorded as an open decision in
`docs/ROADMAP.md` (*Open decisions*): a separately specified clear operation, or acceptance of the
limitation.

**Changed files.** Source: `WatchlistService.ts`, `WatchlistServiceErrors.ts`,
`TargetPriceService.ts`, `TargetPriceServiceErrors.ts`, `errorMapping.ts`, `ApiError.ts`. Tests:
`WatchlistService.spec.ts`, `TargetPriceService.spec.ts`, `targetPriceRoute.spec.ts`,
`errorMapping.spec.ts`, `routeWiring.spec.ts`, new `valuationCapacity.spec.ts` (cross-service
retention, legacy over-limit composition and allocation, concurrency) and new
`valuationDocumentSize.spec.ts` (size evidence, legacy reads); E2E `target-price.spec.ts`,
`watchlist-management.spec.ts`. Documentation: `ARCHITECTURE.md` (§1.2, §5.1, §5.2, §6.4, §7.4,
§8.1, §8.2, §11.3, §12.2, §12.3, §15.3, §15.4), ADR-008 and its index row, `README.md` (feature
list), `docs/ROADMAP.md`, this record.

**Tests (§6 coverage).** Below, exact and above-limit stored states and the step from limit − 1 to
the limit followed by a rejected next creation with no write (both resources, real production
constants; the largest fixture is a 5,010-entry in-memory object). Updates and same-value saves at
and above the limit; no clear operation exists (zero/negative stay `INVALID_TARGET_PRICE`).
Selection, stock addition and removal and deletion at and above the limit; re-admission after a
deletion. Duplicate names (a creation, never a no-op) and validation precedence at the service and
real-route level. A price shared by two Watchlists counts once and survives removal and re-addition.
Legacy over-limit reads through the real repositories and `GET /api/watchlists` without truncation.
Per-user isolation (service and route); invalid identities stay `401` before any KV access on both
routes (existing O13 route tests). Error mapping and messages; the real route rejects a new Target
Price at the limit with no KV write and no `fetch`. E2E (mocked `/api/*`, synchronized with
`waitForResponse` and `expect.poll`): limit message, unchanged tabs and preserved draft, deletion
and then a successful creation; a rejected new Target Price is not committed and retries; an
existing price is still saved. Formatting, distance, dividend-yield availability and allocation for
over-limit documents are asserted in `valuationCapacity.spec.ts`.

**Local verification.** Targeted unit tests: `npx vitest run --project server src/lib/server
src/routes/api/routeWiring.spec.ts` (38 files, 880 tests, all passed). Playwright
`target-price.spec.ts` and `watchlist-management.spec.ts`, desktop and mobile (83 passed, 7
project-specific skips that existed before; all 6 new test runs executed). `npm run check` (0
errors, 0 warnings), `npm run lint`, `npm run build`: passed. Not run locally (no storage or
Research change): storage integration. **Pending in GitHub CI:** complete unit suite with
coverage, storage integration, complete browser suite, build verification, dependency audit and
review, CodeQL.

**Assumptions and deviations.** "Rollback of rejected edits" is read as *nothing committed*: the
draft text stays visible with an error under the existing convention instead of being reset. The
Watchlist message says Watchlists "can still be edited or deleted" (renaming does not exist;
"edited" covers selecting and changing their stocks). No injected limits were needed, because
in-memory fixtures at the production limits are fast. No deviation from accepted decisions.
