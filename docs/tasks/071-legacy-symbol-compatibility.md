# TASK-071 – Legacy Symbol Compatibility

**Status:** Done (technical completion; Phase A only, Option 1 selected)  
**Related finding:** SDI-03 (TASK-055)  
**Prerequisites:** TASK-068, TASK-069 and TASK-070; verify their actual acceptance status without inferring approval.  
**Next task:** TASK-072, subject to Product Owner release.

## 1. Objective

Determine whether historical non-canonical stock symbols can cause Target Price mutations to report success without changing the intended stored value or displayed row. Establish the smallest justified remediation before release 4.0.0. This task starts as an analysis; implementation requires explicit Product Owner approval after Phase A.

TASK-054 deliberately preserved exact-match removal of legacy Watchlist symbols. TASK-068 introduced Target Price deletion using the canonical save-symbol grammar. TASK-055 reported that historical lowercase keys may therefore be inaccessible through the current Target Price mutation path. Production occurrence is unknown.

## 2. Phase A – Repository analysis

Inspect the current source, audit evidence and relevant task records. Trace symbol identity from Watchlist membership through provider resolution, Target Price lookup, save and clear, DTO composition, workspace updates and allocation. Identify exactly where trimming, uppercasing and grammar validation occur. Verify whether stored symbols and Target Price keys use identical identity semantics. Check whether Research uses independent canonical identities; do not modify Research.

Distinguish confirmed defects from hypothetical legacy data. Do not infer the existence or absence of production records from fixtures or provider behaviour.

## 3. Controlled synthetic experiments

Use existing in-memory repositories and test patterns. Reproduce the audit finding with synthetic data and record response, persisted state and composed view before and after each operation. Cover:

- Canonical symbol and canonical Target Price key.
- Lowercase Watchlist symbol and lowercase Target Price key.
- Canonical membership with lowercase price key, and the reverse.
- Both lowercase and uppercase keys with equal and different prices.
- Historical symbols outside the current grammar, including whitespace or length issues where relevant to actual storage rules.
- Retained prices for symbols no longer in any Watchlist.
- Multiple Watchlists sharing a symbol and separate authenticated users.
- Save, clear, stock removal, read/composition, distance and allocation behaviour.
- Capacity accounting at 5,000 entries and legacy over-limit documents, if affected.

Do not invent a canonical mapping for ambiguous symbols. Demonstrate whether a successful response can target the wrong key or leave the intended value unchanged. Keep temporary experiments outside the repository or remove them after verification. No permanent test infrastructure is required in Phase A.

## 4. Production inventory – Product Owner only

Provide a short read-only inspection procedure using the existing Cloudflare dashboard. Identify the relevant document layouts from the repository, without requesting actual user IDs, prices, credentials or full document contents. The Product Owner may report only aggregate counts: non-canonical membership symbols, non-canonical price keys, canonicalization collisions, and unmatched or retained keys. Distinguish retained prices (legitimate by design) from inconsistent keys.

Do not access production KV, run remote Wrangler commands, export data, or create a production inventory script. Do not claim that a single user's inspection proves absence across all users. If inventory is unavailable, record that uncertainty and present options rather than blocking analysis indefinitely.

## 5. Decision gate

Report the following options with evidence, scope, risks and expected maintenance cost:

| Option | Conditions |
|---|---|
| No code or data change | No relevant legacy data identified within the inspected scope; residual compatibility risk explicitly accepted by the Product Owner |
| Narrow compatibility correction | A reproducible defect warrants a small correction without ambiguous identity mapping or weakening admission rules |
| Controlled data repair | Actual legacy records require correction; mapping, collisions, backup, rollback and concurrency risks must be addressed in a separately approved plan |

Prefer no migration or a narrow correction where justified. Never silently merge keys, overwrite conflicting prices, discard data, or normalize all stored keys on read. Do not treat equal values as automatic authorization to merge identities. Preserve existing removal compatibility. If a collision cannot be resolved safely, report it for explicit user decision.

Stop after Phase A and request approval. Keep TASK-071 Ready. No production code, permanent tests, dependencies, storage schemas, API contracts or runtime configuration may change during Phase A.

## 6. Phase B – Conditional implementation

Only after explicit approval, implement the selected narrow solution or document the accepted no-change decision. If a data migration is selected, prepare a separate migration specification and stop before execution. Any remote operation requires separate approval.

For an approved code correction:

- Preserve canonical admission rules for new symbols and existing authentication/user isolation.
- Ensure a successful mutation accurately describes the intended resource and persisted outcome; never silently target a different key.
- Preserve valid zero/missing-value semantics, existing allocation rules, Target Price capacity and retained-price semantics.
- Do not introduce extra Yahoo requests, new dependencies, storage keys, generic compatibility frameworks or unrelated refactoring.
- Do not change Research identity, history or storage.
- Do not claim transactional safety: SDI-02 remains mitigated, not resolved. Any data repair must account for concurrent KV writes and eventual consistency.
- Add focused regression tests for the approved behaviour, including ambiguous keys and cross-user isolation.

## 7. Verification

Follow CLAUDE.md and the CI-backed verification policy. In Phase A run only targeted tests or controlled experiments needed to substantiate findings, plus documentation checks. In Phase B run affected unit/route/client tests and targeted E2E tests if visible behaviour changes; run check, lint and build for code changes. Delegate full regression, dependency checks and CodeQL to GitHub CI. Do not weaken assertions, timeouts, retries or security gates.

## 8. Documentation

Keep documentation concise. Record Phase A evidence and decision options in this task record. Update the existing SDI-03 audit entry with a remediation/assessment note, preserving original evidence. Update ROADMAP.md with the actual decision status and any deferred work. Update ARCHITECTURE.md only if implemented behaviour changes. No separate architecture document is needed.

## 9. Acceptance criteria

- Actual identity and normalization paths are documented and the audit finding is reproduced or explicitly qualified with evidence.
- Canonical and ambiguous legacy cases are evaluated without exposing production data.
- Production inventory scope and limitations are recorded; no unsupported claim of absence is made.
- The Product Owner explicitly chooses a remediation or accepts the remaining risk.
- Any approved implementation preserves existing canonical behaviour and user isolation, with targeted regression evidence.
- SDI-03 is marked resolved only if justified; otherwise record the residual risk and release decision explicitly.
- Local technical completion, GitHub CI verification and Product Owner acceptance remain separate.

## 10. Scope and completion

Use the Product Owner's existing task branch. Do not stage, commit, push, merge, stash, deploy, modify remote settings or access production data. No autonomous risk acceptance. Report files changed, experiments, results, unknowns, deviations and recommended next action. Stop before TASK-072.

## 11. Phase A report (analysis; no production code, test, contract or configuration changed)

**State.** Phase A complete; Phase B not started and not authorized. Status stays `Ready`. Prerequisites TASK-068,
TASK-069 and TASK-070 are *Done locally* with GitHub CI and Product Owner acceptance recorded as **pending** in
`docs/ROADMAP.md`; no acceptance is inferred.

### 11.1 Identity and normalization paths (source-verified)

| Path | Symbol handling | Where |
|---|---|---|
| Stock addition | trim → uppercase → length ≤ 20 → grammar → provider `resolveSymbol`; the **normalized** input is stored. Duplicate check is an exact string comparison against the stored list. | `AddStockToWatchlistService`, `shared/stockSymbol.ts` |
| Stock removal | path symbol only **trimmed**, exact match against stored list; byte bounds only. | `WatchlistService.removeSymbol`, `removalSymbolBoundary.ts` |
| Target Price save / clear | path symbol → `parseStockSymbol` (trim, uppercase, ≤ 20, grammar) or `400 INVALID_SYMBOL`; the **canonical** symbol is the key read, written, removed and returned. | `TargetPriceService`, `targetPriceHandlers.ts` |
| Composition | stored Watchlist symbol used **verbatim** for the provider call, for `marketDataBySymbol.get(symbol)` and for `targetPrices[symbol]` (exact key). | `WatchlistQueryService.getWatchlist` |
| Allocation | consumes the composed `distanceToTarget`; a row without a Target Price has factor 0. | `InvestmentAllocationService` |
| Client row merge (save and clear) | `stock.symbol === response.symbol` (exact; the response carries the canonical key). | `watchlistShell.ts` |
| Research | independent: canonicalizes path symbols and each stored membership symbol with `parseStockSymbol`; client matches with `parseStockSymbol(candidate.symbol).symbol`. Not modified; not affected by this finding. | `ResearchQueryService`, `researchPresentation.ts` |

So stored Watchlist symbols and Target Price keys have **identical identity semantics only for canonical values**:
admission and mutation canonicalize, but reads and removal use the stored string exactly. The two sides diverge only
for data written before canonicalization (TASK-029 stock addition, TASK-038 Target Price path), which is hypothetical
until inventoried. The repository validates only the value shape of the price document (finite number > 0), not its keys.

### 11.2 Synthetic experiments (existing services with in-memory repositories; temporary spec, removed)

Real `TargetPriceService`, route handlers, `WatchlistService`, `AddStockToWatchlistService`, `WatchlistQueryService`
and `InvestmentAllocationService`; one stock (market price 80), allocation of 100. Two provider models, because the
real Yahoo behaviour for a lowercase request was **not** verified (no network used): *echo* (returns the requested
string as `symbol`) and *canonical* (returns the uppercase symbol). Rows are `symbol:tp=<price>` as composed.

| # | Stored state (members / price keys) | Operation | Response | Persisted after | Composed row after |
|---|---|---|---|---|---|
| E1 | `AAPL` / `{AAPL:90}` | save 95; clear | 200 canonical | `{AAPL:95}`; `{}` | matches; price then `—` |
| E2 | `aapl` / `{aapl:90}` | **save 95** | **200**, symbol `AAPL`, distance −15.8 % | `{aapl:90, AAPL:95}` (second key, extra slot) | `aapl` still **90** |
| E2 | same | **clear** | **200** | `{aapl:90}` **unchanged** | `aapl` still **90** |
| E2 | same | remove `aapl` / remove `AAPL` | ok / `404 SYMBOL_NOT_FOUND` | membership emptied / unchanged; price `aapl:90` retained | removal compatibility preserved |
| E3 | `AAPL` / `{aapl:90}` | save 95 | 200 | `{aapl:90, AAPL:95}` | `AAPL` 95 (correct); orphan `aapl` retained |
| E3 | same | clear | 200, no write | `{aapl:90}` unchanged | row had no price before and after (honest) |
| E4 | `aapl` / `{AAPL:90}` | **save 95** | **200** | `{AAPL:95}` | `aapl` row **no price** before and after; success invisible |
| E4 | same | clear | 200 | `{}` | row unchanged (no price) |
| E5a | `aapl` / `{aapl:90, AAPL:90}` | save 95 / clear | 200 | `{aapl:90, AAPL:95}` / `{aapl:90}` | `aapl` row stays **90** |
| E5b | `aapl` / `{aapl:90, AAPL:70}` | clear | 200 | `{aapl:90}` (the `AAPL:70` value is deleted; nothing merged) | `aapl` row stays 90 |
| E5c | `aapl, AAPL` / `{aapl:90, AAPL:70}` | save 95 via `AAPL` | 200 | `{aapl:90, AAPL:95}` | only the `AAPL` row changes; allocation 56/43 → 48/51 |
| E6 | `aapl` / `{}` | **add `AAPL`** | accepted | membership `[aapl, AAPL]` | two rows for one company; duplicate not detected (exact comparison) |
| E7 | members and keys `" aapl "`, `sap..de`, 300-char symbol; keys `bad key`, 25-char key | save/clear `bad key`, clear `sap..de` | `400 INVALID_SYMBOL` (never a false success) | unchanged | those keys are unreachable by save and clear; `sap..de` is removable (exact match), **`" aapl "` is not** (trimmed path never matches the untrimmed stored string); a stored symbol above 256 bytes is rejected by the route's removal bound before the service (already recorded in `§5.3`) |
| E8 | `AAPL` / `{AAPL:90, MSFT:5}` | clear `msft` | 200 | `{AAPL:90}` | retained canonical price clearable by API (as documented) |
| E8b | `aapl` / `{aapl:90, msft:5}` | clear `msft` | **200**, symbol `MSFT` | `{aapl:90, msft:5}` **unchanged** | success without effect |
| E9 | user u: lists `[aapl]`, `[aapl, AAPL]`; user v: `[aapl]` / `{aapl:50}` | u saves 95 | 200 | u: `{aapl:90, AAPL:95}`; **v unchanged** | the shared Target Price follows the exact key per list; user isolation holds |
| E10 | 5,000 keys incl. `aapl`; stock `aapl` | save | `TARGET_PRICE_LIMIT_REACHED` (visible, honest failure; the legacy key does not count as "existing" for `AAPL`) | unchanged | clear of `aapl` at an over-limit document (5,001 keys incl. `aapl` and `AAPL`) removes only `AAPL`, keeping `aapl` |

Provider model *canonical* changes only the market-data columns (a lowercase row then has **no price** at all because
`marketDataBySymbol.get('aapl')` misses; distance and allocation are `—`/0 independent of any Target Price). It leaves
every save/clear/persisted-state result above identical.

**Findings (confirmed vs. hypothetical).**
- **Confirmed defect, conditional on legacy data:** with a non-canonical stored symbol or key (E2, E5, E8b), save and
  clear return a success that describes the canonical key while the intended row or key is unchanged; save also writes a
  second key and consumes a retained slot. The audit finding SDI-03 is **reproduced and qualified**: all behaviour is
  reproducible with synthetic data and **none of it is reachable with canonical data** (E1, E3 clear, E8).
- **No silent merge or overwrite occurs today**: no operation deletes or rewrites a non-canonical key, and E5b deletes
  only the canonical key the user addressed. Invalid-grammar keys fail visibly (`400`), they never report success (E7).
- **Additional observation (not in SDI-03):** E6 allows `AAPL` next to a stored `aapl`; and a stored untrimmed symbol is
  unremovable (E7). Both need non-canonical stored data and are covered by the same inventory.
- **Hypothetical until inventoried:** that such data exists. Admission guarantees canonical **new** data; the canonical
  grammar and Target Price path canonicalization were introduced in TASK-029 and TASK-038, so earlier writes may be
  non-canonical. Nothing in fixtures or provider behaviour shows production contents.

### 11.3 Production inventory – Product Owner only (read-only, dashboard, aggregate counts)

No production KV, remote Wrangler command, export or script was used or is requested.

*Layout (from `src/lib/server/persistence/kvKeys.ts`, binding `WATCHLIST_KV`):* per user two JSON values,
`user:<userId>:watchlists` (`{ activeWatchlistId, watchlists: [{ id, name, symbols: [] }] }`) and
`user:<userId>:target-prices` (`{ "<SYMBOL>": number }`).

*Procedure (suggested, not verified against the current dashboard UI):* Cloudflare dashboard → Storage & databases →
KV → the namespace bound as `WATCHLIST_KV` → *KV Pairs*. For each user key pair, open the value **read-only** (do not
save or edit). Do not copy user IDs, prices or documents into any report.

*Per user, count:*
1. **A – non-canonical membership symbols:** symbols in any Watchlist that differ from `trim().toUpperCase()`, exceed
   20 characters or break `^[A-Z0-9]+(?:[.-][A-Z0-9]+)*$`; also count symbols that repeat within a list after
   uppercasing.
2. **B – non-canonical price keys:** the same test on the keys of the target-prices document.
3. **C – collisions:** (i) two keys of the price document that become equal after uppercasing; (ii) a non-canonical
   member whose canonical form also exists as a price key, or two members equal after uppercasing; for (i) note only
   whether the values are equal or different.
4. **D – unmatched keys:** price keys that no Watchlist member equals *exactly*, split into canonical ones (retained
   prices, legitimate by design) and non-canonical ones (inconsistent).
5. Total price keys (to see whether any document is near 5,000) and total stocks per list (near 1,000).

*Limits.* A single user's inspection does not show absence for other users; the repository cannot enumerate users
without access to production. If the inventory is unavailable, the uncertainty is recorded as such and the options
below apply on the existing evidence; this task does not block on it.

### 11.4 Decision gate

| Option | Evidence and scope | Risks | Maintenance cost |
|---|---|---|---|
| **1. No code or data change** | Valid if the inventory finds A–D = 0 for the inspected scope. Documentation stays as is (`§5.1`, `§15.4`). | Residual risk for uninspected users; must be explicitly accepted by the Product Owner. | None. |
| **2. Narrow compatibility correction** | Defects E2/E5/E8b are reproducible. The only identity-neutral part is making the *response* and *row* honest (for example matching the client row by canonical symbol, or refusing save/clear for a stored legacy key with an explicit error). Making a save *take effect* on a legacy row requires choosing which key wins on read. | Any read-side mapping (`canonical key, else exact key`) is an identity decision: after a clear of `AAPL`, the legacy `aapl` value would reappear; for collisions (E5b) it cannot be resolved without a rule that merges or discards. Per task rules this cannot be decided silently. A read-side fix also leaves orphan keys and consumed slots. | Small code, but permanent compatibility behaviour and tests; risk of drift from `ARCHITECTURE.md §5.3`. |
| **3. Controlled data repair** | Only if A or B > 0. A one-off, Product-Owner-run rewrite that canonicalizes keys (and membership) after a collision report; the only option that also frees slots and removes the cause. | Collisions with different values need an explicit user decision; backup, rollback and concurrent KV writes (SDI-02, eventual consistency) must be handled in a separately approved plan; any remote operation needs separate approval. | No permanent code; one-off effort and operational risk. |

**Recommendation (analysis only; the decision is the Product Owner's).** Run the inventory first. If it finds no
non-canonical data, choose option 1 and record the accepted residual risk. If it finds only unambiguous legacy keys
(no collisions), prefer option 3 over a permanent read-path compatibility layer. Choose option 2 only for a defect that
is actually reproduced on real data, and only without a silent mapping. If collisions with different values exist,
report them for an explicit decision. Release 4.0.0 gate: SDI-03 stays an open **Decision** until then; it is **not**
marked resolved.

### 11.5 Phase A execution record

- **Files changed:** this task record; the SDI-03 entry of `docs/architecture/security-and-data-integrity-audit.md`
  (assessment note appended, original evidence unchanged); `docs/ROADMAP.md` (TASK-071 row, release-gate wording).
  No source, test, dependency, storage schema, API contract, configuration or `ARCHITECTURE.md` change.
- **Experiment:** one temporary Vitest spec under `src/lib/server/watchlist/` (about 20 operations, two provider models),
  executed once and **deleted**; `git status` shows no stray file. Its output held only synthetic data. (Vitest's
  "no assertions" setting reports the file as failed because it asserts nothing; the experiment itself completed.)
- **Not run:** `npm run check`, lint, build and E2E (no code changed); GitHub CI is pending and untouched.
- **Unknowns:** production prevalence; real Yahoo behaviour for a lowercase `getQuotes`; whether any pre-TASK-029 UI path
  could store lowercase symbols.
- **Next action:** Product Owner runs the inventory (or declines), then chooses option 1, 2 or 3. Stop before TASK-072.

## 12. Phase A acceptance and closure

**Product Owner inventory (reported aggregates; not verified by the agent).** The Product Owner performed a
read-only inventory of the exported production KV documents of **their own account only**:

| Measure | Result |
|---|---|
| Watchlists | 3 |
| Unique Watchlist symbols | 88 |
| Stored Target Prices | 388 |
| Retained Target Prices outside current Watchlists | 300 (canonical; retained by design, see `ARCHITECTURE.md` §5.1) |
| Lowercase symbols or keys | none |
| Leading or trailing whitespace | none |
| Suspicious symbol formats | none |
| Normalization collisions | none |

No user ID, individual Target Price or raw document is recorded in the repository.

**Decision (Product Owner): Option 1, no code or data change, for the inspected data.** No compatibility layer,
data repair or migration is required, and none was implemented. Phase B consists only of this documentation.

**Scope limits.** The inventory covers one account. It does not show that other users, now or in the future, hold no
non-canonical data, and it does not change the reproduced behaviour of §11.2. SDI-03 is **not fixed and not marked
resolved**: it remains a documented legacy-data limitation (`ARCHITECTURE.md` §15.4, unchanged), reachable only when
non-canonical stored symbols or keys exist. New data is canonical by admission.

**Residual risk acceptance: not yet recorded.** It is recorded separately, upon explicit Product Owner
confirmation. This record does not infer it from the Option 1 selection.

**Acceptance criteria.** Identity paths documented and the audit finding reproduced and qualified (§11.1, §11.2);
canonical and ambiguous legacy cases evaluated without production data (§11.2); inventory scope and limitations
recorded, with no claim of absence beyond the inspected account (§11.3, above); the Product Owner chose a
remediation option (Option 1); no implementation was approved or needed, so there is no regression evidence to
provide; SDI-03 is not marked resolved and the residual risk is recorded as open for explicit acceptance; local
technical completion, GitHub CI and Product Owner acceptance stay separate.

**Files changed in this step.** This record, the SDI-03 entry of
`docs/architecture/security-and-data-integrity-audit.md` and `docs/ROADMAP.md`. No application, test, API,
persistence, configuration or `ARCHITECTURE.md` change and no new document.

**Verification.** Documentation consistency only (statuses, cross-references and anchors checked by inspection).
Not run: unit, integration, E2E, `npm run check`, lint and build (no code changed; none required for this step).
**Pending:** GitHub CI on the Product Owner's pull request, the Product Owner's acceptance, and the separate residual
risk confirmation. TASK-072 is not started and needs its own release.
