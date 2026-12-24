# Stock Research — Domain Model and Architecture Design

> **Historical design record (marked by TASK-059).** The accepted Research target design is
> now consolidated in [`research-target-architecture.md`](research-target-architecture.md),
> which is authoritative and incorporates the decisions recorded in Parts III–VI below. This
> document is preserved unchanged as the record of the original analysis, the alternatives
> considered, the measurements and the supersession chain. References to `ARCHITECTURE.md §N`
> in this document point to the pre-TASK-059 snapshot preserved at
> [`history/architecture-before-task-059.md`](history/architecture-before-task-059.md).

Status: **Design proposal, with one implemented slice.** The shared pure
domain (fiscal scheduling, current-review/anchor selection, lifecycle,
validation) was implemented by TASK-048 and is described in Part III. No
storage, schema, Worker configuration, API, or UI described here exists yet.

## Document revisions

| Revision | Task | Date | Summary |
| --- | --- | --- | --- |
| **1** | TASK-047 | 2026-12-02 | Original design proposal. Recommended Cloudflare KV (per-symbol history + per-user summary projection) and raised 12 open decisions (O1-O11, O6b). |
| **2** | TASK-047 follow-up | 2026-12-02 | Resolves O1-O11 against the Product Owner's baseline directions; **replaces the KV recommendation with a SQLite-backed per-user Durable Object** after applying the no-silent-lost-update requirement; corrects the earnings-anchor rule, the byte budget (measured, not estimated), pagination, and the frontend request-lifecycle model. |
| **2a** | TASK-048 | 2026-12-03 | Implementation notes (§R16). The shared pure domain is **implemented**. Supersedes Revision 2 on three points: resolved-frequency semantics (with explicit-`null` clearing), the pure/versioned summary separation, and the Source URL canonical-byte rule. Persistence, API and UI remain unimplemented and unapproved. |
| **2b** | TASK-048a | 2026-12-03 | Spike verdict (§R17): **PASS (local feasibility)** for the per-user SQLite Durable Object in a separate Worker. Resolves U1-U5 locally; changes the O14 recommendation; records remote deployment gates. Nothing is approved or deployed. |

**Authority rule.** This document has two parts:

* **Part I (§1-§12)** is the Revision 1 record, preserved unmodified except for
  supersession markers. It remains the source of the original analysis,
  alternatives, and reasoning.
* **Part II (§R0-§R14)** is the Revision 2 revised proposal. **Where Part II
  conflicts with Part I, Part II is authoritative.**

Implementers should read Part II and consult Part I only for the discarded
alternatives and their rationale.

### Supersession map

| Part I section | Status after Revision 2 | See |
| --- | --- | --- |
| §1 Existing architecture | Unchanged, still accurate | — |
| §2 Binding decisions | Unchanged, re-confirmed | §R1 |
| §3.1 Domain types | **Superseded** (type split, `revision`) | §R2 |
| §3.4 `NOT_ASSESSED` | **Resolved** (O1 confirmed) + read-state distinction added | §R1, §R12.2 |
| §3.5 Review lifecycle | Confirmed; snapshot semantics completed | §R5 |
| §4 Fiscal scheduling | Unchanged. The 21-case matrix is preserved verbatim | §R3 |
| §5.2 Ordering / earnings anchor | **Superseded** — anchor is now highest `(fiscalYear, checkpoint)`, not review order | §R3 |
| §5.4-§5.5 Derivation and override matrix | **Revised** (T1-T10 rescoped to the *current* review; backdated-append rule added) | §R4 |
| §5.6-§5.7 Snapshots and corrections | **Revised** (snapshot semantics defined precisely) | §R5 |
| §6 Persistence (all of it) | **Superseded** — KV + projection is no longer the recommendation | §R7, §R8 |
| §6.4 Capacity | **Revised** — enforced atomically; limits unchanged | §R9 |
| §6.6-§6.7 Projection repair, partial-success warning, idempotency | **Removed/replaced** — the failure mode no longer exists | §R7.6, §R8 |
| §7 API contracts | **Superseded** | §R11 |
| §8.2 Validation matrix | **Revised** (malformed Unicode, URL normalization, timezone) | §R10 |
| §8.3-§8.4 Byte budget | **Superseded** — estimates replaced by measured values; the 3-byte-per-code-unit argument was insufficient | §R10 |
| §8.5-§8.6 Security | Unchanged + extended (diagnostic reason codes, key bounds) | §R10.5 |
| §9 Frontend | **Revised** (loading strategy, three request generations, no inert control) | §R12 |
| §10 Tests, risks, sequence | **Superseded** | §R13 |
| §11 Decision register | **Superseded** | §R14 |
| §12 Acceptance trace | Superseded by §R15 | §R15 |
| §R2 `ResearchSummary` with `revision` | **Superseded by TASK-048** — pure summary has no revision | §R16.2 |
| §5.3, §R4.2 T7, §R4.3 `reviewFrequency` rows | **Superseded by TASK-048** — resolved frequency stored per review; explicit `null` clears | §R16.1 |
| §R10.3 worst-legal payload, §R10.5 "1 byte per code unit" | **Corrected by TASK-048** — a literal `\` in a normalized URL costs 2 bytes | §R16.3 |

**How to read this document.** Every statement is labelled:

| Label | Meaning |
| --- | --- |
| **Binding** | Decided by the Product Owner (TASK-047 §1-§6, or the follow-up's baseline directions). Not open for redesign here. |
| **Current** | Verified fact about code that exists today, with a file reference. |
| **Verified** | Fact confirmed against official platform documentation or by direct measurement, with a source/date. |
| **Proposed** | This document's recommendation. Not approved. |
| **Open** | A decision this document cannot make. Listed in §R14. |

Verification date for all external-platform claims: **2026-12-02**. Sources
are listed in §6.8 and §R7.8.

---

# Part I — Revision 1 record (TASK-047)

> Preserved as the original analysis. Read the supersession map above before
> treating any part of this as current. Part II (§R0 onward) wins on conflict.

## 1. Existing architecture and integration points

### 1.1 Server-side structure that Research must fit into

**Current.** The server is a thin SvelteKit route layer over per-request
application services, constructed by one composition root:

```text
src/routes/api/**/+server.ts          HTTP concerns only
  -> requireUserId(locals)            src/lib/server/api/auth.ts
  -> requireValidWatchlistId(...)      src/lib/server/watchlist/watchlistIdBoundary.ts
  -> parseJsonBody(request)            src/lib/server/api/requestBody.ts
  -> createApplicationServices(platform)
                                       src/lib/server/composition/createApplicationServices.ts
  -> <handler>(userId, ...)            src/lib/server/api/*Handlers.ts
  -> mapErrorToResponse(error)         src/lib/server/api/errorMapping.ts
```

Every route follows this exact shape; `src/routes/api/watchlists/[watchlistId]/stocks/+server.ts`
is the canonical 27-line example. Research routes must reuse it verbatim.

| Integration point | File | What Research needs from it |
| --- | --- | --- |
| Authenticated identity | `src/lib/server/api/auth.ts:4` (`requireUserId`) | The only source of `userId`. Never a client-supplied value. |
| Composition root | `src/lib/server/composition/createApplicationServices.ts:40` | Add `researchService` + `researchRepository`; keep per-request construction, keep `PlatformUnavailableError` fail-fast. |
| KV key construction | `src/lib/server/persistence/kvKeys.ts` | Add research key builders here, not inline in a repository. |
| User-ID guard | `src/lib/server/persistence/UserId.ts:18` (`assertValidUserId`) | Must be called by the research repository exactly as the two existing repositories do. |
| Symbol identity | `src/lib/shared/stockSymbol.ts` (`parseStockSymbol`, `MAX_STOCK_SYMBOL_LENGTH = 20`) | The *only* symbol normalization/validation rule. Research introduces no second scheme. |
| Body-size boundary | `src/lib/server/api/requestBody.ts:14` (`MAX_JSON_REQUEST_BODY_BYTES = 4096`) | Conflicts with the candidate free-text limits — see §8.3. |
| Error mapping | `src/lib/server/api/errorMapping.ts:33` | Add research error classes to the single `instanceof` chain. |
| Error codes | `src/lib/server/api/ApiError.ts:1` (`ApiErrorCode` union) | Extend the union; keep the `{ error: { code, message } }` envelope. |
| Warnings | `src/lib/server/api/apiWarnings.ts:3` (`ApiWarning`) | Extend for a non-fatal projection-refresh warning (§6.6). |
| Diagnostics | `src/lib/server/diagnostics/DiagnosticLogger.ts` | Research must not `console.*` directly; and must never log note text (§8.6). |

### 1.2 Persistence that exists today

**Current.** Two user-scoped documents, both whole-document read-modify-write:

| Key | Shape | Repository |
| --- | --- | --- |
| `user:<userId>:watchlists` | `{ activeWatchlistId?, watchlists: [{ id, name, symbols[] }] }` | `CloudflareKvWatchlistRepository` |
| `user:<userId>:target-prices` | `Record<symbol, number>` | `CloudflareKvTargetPriceRepository` |

Both repositories validate the parsed document's shape and throw
`PersistenceError` on corruption rather than silently repairing it
(`CloudflareKvWatchlistRepository.ts:85`, `CloudflareKvTargetPriceRepository.ts:44`).
There is one KV namespace binding, `WATCHLIST_KV` (`wrangler.jsonc`).

**Current.** Target Price is the exact precedent Research should follow for
identity and retention: it belongs to `User + Symbol`, is never scoped to a
Watchlist, and survives stock removal and Watchlist deletion
(`ARCHITECTURE.md` §9.3, §20).

### 1.3 Read composition and provider boundaries

**Current.** `WatchlistQueryService.getWatchlist()`
(`src/lib/server/watchlist/WatchlistQueryService.ts:91`) is the single read
composition: 2 KV reads (watchlists + target prices), one batched
`getQuotes()`, one `getRatesToUsd()`, then per-symbol pure calculations. It
never mutates anything.

**Proposed.** Research reads do **not** join this composition. Research
carries no price, currency, Target Price, or distance, so it needs no provider
and no FX. A research write performs **zero** provider calls. This satisfies
TASK-047 §9 ("keep provider calls out of research writes") by construction
rather than by discipline.

### 1.4 Frontend responsibility layering

**Current** (`ARCHITECTURE.md` §26.17, `docs/architecture/frontend-architecture-audit.md` §30):

```text
+page.svelte                     composition only; owns the delete-confirm dialog
  WatchlistWorkspace             per-page-instance $state/$derived + workflow lifecycle
    watchlistShell.ts            stateless async orchestration
      watchlistApi.ts            HTTP transport + WatchlistApiError
  pure helpers                   watchlistFilter/Sort, investmentAllocation, format, ...
  presentation components        WatchlistTabs, StockPresentation -> WatchlistTable|WatchlistCards,
                                 StockAddForm, InvestmentAllocationControls, TargetPriceCell
```

Hard invariants Research must not break:

* `WatchlistWorkspace` is constructed with `new WatchlistWorkspace()` inside
  `+page.svelte` (`src/routes/+page.svelte:15`) and **must never** become a
  module-level singleton.
* Component-local state stays local: `TargetPriceCell` owns its per-row draft;
  `WatchlistTabs` owns `capacity`; `StockPresentation` owns `presentationMode`
  and the 1120px `matchMedia` switch (`src/lib/components/StockPresentation.svelte:51`).
* `managementBusy` (`watchlistWorkspace.svelte.ts:97`) serializes every
  valuation mutation. Research must **not** join this flag — see §9.4.

### 1.5 Existing test protection

**Current.** 33 Vitest spec files and 11 Playwright specs. The ones Research
can regress:

| Existing test | Protects | Research risk |
| --- | --- | --- |
| `src/lib/client/watchlistWorkspace.spec.ts` | reset/invalidation rules, busy guards | A research save must not invalidate `investmentAllocation`. |
| `src/lib/server/api/watchlistHandlers.spec.ts`, `routeWiring.spec.ts` | route wiring, status codes | New routes must not shadow existing paths. |
| `tests/e2e/watchlist-table.spec.ts`, `stock-cards.spec.ts` | column set, Actions column, Card content | Adding a research control to Actions changes the DOM these assert on. |
| `tests/e2e/responsive-layout.spec.ts`, `ui-polish.spec.ts` | 375/768/1280 behavior, no horizontal page scroll | A wider Actions column can move the 1120px breakpoint. |
| `tests/e2e/investment-allocation.spec.ts` | allocation lifecycle | Research must not touch it. |

**Characterization gap (Proposed finding).** No existing test asserts that the
table's `col-actions` width keeps the table under the 1120px threshold; that
relationship is documented (`watchlistPresentation.ts`) but only
measured manually. Before TASK-051 adds a control to the Actions column, add a
characterization test that measures the table container's
`scrollWidth`/`clientWidth` at 1120px, so the breakpoint change (if any) is
observed rather than assumed.

---

## 2. Binding decisions and scope

### 2.1 Binding (restated for implementers)

| # | Decision | Consequence for the design |
| --- | --- | --- |
| B1 | Research identity is authenticated user + canonical Stock Symbol, independent of Watchlist membership. | Keys are `user:<userId>:research:<symbol>`; routes are `/api/research/{symbol}`, not nested under a Watchlist. |
| B2 | Reuse existing symbol normalization/validation. | `parseStockSymbol` only. No second grammar, no second length rule. |
| B3 | One Research History per user+symbol, shared across Watchlists; users isolated. | No Watchlist ID anywhere in a persisted research record. |
| B4 | Removing a stock or deleting a Watchlist never deletes research; re-adding restores access. | No cascade delete. No cleanup job. Matches Target Price (§1.2). |
| B5 | Stocks without research are **Not assessed**. No migration, no fabricated reviews. | Absence of a document *is* the Not-assessed state. |
| B6 | Research and Valuation are independent; research never changes Target Price, Investment Factor, Savings Amount, or invalidates an allocation. | Research writes never touch `investmentAllocation`; research status is never an allocation input. |
| B7 | Price/currency/Target Price/Distance are read from existing valuation data, never duplicated in research records. | The drawer's read-only context comes from the already-loaded `WatchlistView`, not from a research payload. |
| B8 | All UI labels and documentation in English. | "Under observation", never "Monitor". |

### 2.2 Non-goals (unchanged from the task)

No calendar/due indicator, notifications, earnings-calendar integration,
report retrieval or storage, structured monitoring tags, numeric quality
scores, cross-Watchlist or cross-user aggregation, allocation changes,
provider changes, new dependencies, or unrelated refactoring.

---

## 3. Domain model

### 3.1 Types

**Proposed.** Three pure, dependency-free modules under `src/lib/shared/`
(client-safe, the `stockSymbol.ts` precedent) plus server-only service types:

```ts
// src/lib/shared/fiscalPeriod.ts
export type FiscalPeriodLabel = 'Q1' | 'Q2' | 'Q3' | 'Q4' | 'H1' | 'H2' | 'FY';

export interface FiscalPeriod {
  /** Company-reported fiscal year label. Never inferred from a calendar date. */
  readonly fiscalYear: number;
  readonly period: FiscalPeriodLabel;
}

export const MIN_FISCAL_YEAR = 1900;
export const MAX_FISCAL_YEAR = 2100;
```

```ts
// src/lib/shared/research.ts
export type ReviewType = 'EARNINGS' | 'EVENT_DRIVEN';
export type ThesisStatus = 'INTACT' | 'UNDER_OBSERVATION' | 'AT_RISK';
export type ReviewFrequency = 'ANNUALLY' | 'SEMI_ANNUALLY' | 'QUARTERLY';

/** Date-only, `YYYY-MM-DD`, no timezone, never a `Date` or epoch number. */
export type ReviewDate = string;
```

```ts
// src/lib/server/research/ResearchReview.ts  (persisted shape)
export interface ResearchReview {
  readonly id: string;                              // server-generated UUID
  readonly reviewedAt: ReviewDate;                  // the real review date
  readonly reviewType: ReviewType;
  readonly reportingPeriod?: FiscalPeriod;          // required iff EARNINGS
  readonly thesisStatus: ThesisStatus;
  readonly reviewFrequency?: ReviewFrequency;
  readonly nextReviewPeriodOverride?: FiscalPeriod;
  /** Snapshot of the plan that was effective when this review was written (§5.5). Record-only. */
  readonly effectivePlannedPeriod?: FiscalPeriod;
  readonly monitoringFocus?: string;
  readonly comment?: string;
  readonly sourceUrl?: string;
  /** Optional client-supplied retry key for write idempotency (§6.7). */
  readonly clientRequestId?: string;
  readonly createdAt: string;                       // ISO-8601 UTC instant
  readonly updatedAt: string;                       // ISO-8601 UTC instant
}

export interface ResearchHistory {
  readonly schemaVersion: 1;
  readonly symbol: string;                          // canonical, redundant but self-describing
  /** Append order. Never pre-sorted; presentation order is derived (§5.2). */
  readonly reviews: readonly ResearchReview[];
}
```

### 3.2 Invariants

| # | Invariant | Enforced where |
| --- | --- | --- |
| I1 | `id` is server-generated (`crypto.randomUUID()`); a client-supplied `id` is ignored on create and must match the path on edit. | Application service |
| I2 | `reviewedAt` is a real calendar date in `YYYY-MM-DD` form (leap years checked), `1900-01-01 .. 2100-12-31`. | Shared pure validator |
| I3 | `reviewType === 'EARNINGS'` ⇒ `reportingPeriod` present. `EVENT_DRIVEN` ⇒ `reportingPeriod` optional and **contextual only** (never advances the earnings anchor). | Shared pure validator + §5.4 |
| I4 | `fiscalYear` is an integer in `MIN_FISCAL_YEAR..MAX_FISCAL_YEAR`; `period` is one of the seven labels. | Shared pure validator |
| I5 | `thesisStatus` is always one of the three assessed values. `NOT_ASSESSED` is never persisted (§3.4). | Type + validator |
| I6 | `reviewFrequency` is optional per review; the *effective* frequency is derived (§5.3). | Derivation |
| I7 | `createdAt` is immutable after creation; `updatedAt` changes on every edit; neither is ever used as the review date. | Application service |
| I8 | Free text is plain text. No HTML is stored, interpreted, or rendered as markup. | §8.5 |
| I9 | `sourceUrl` is `http`/`https` only, and is never fetched server-side. | §8.5 |
| I10 | The stored `reportingPeriod` is preserved exactly as entered — `Q4` is never rewritten to `FY`, `Q2` never to `H1`. | Repository stores verbatim; scheduling maps only on read (§4) |
| I11 | A history document contains no Watchlist ID and no price/currency/Target Price/distance (B6/B7). | Shape validator rejects unknown-but-forbidden keys? **No** — see §6.5 on forward compatibility. |

### 3.3 Date-only semantics without timezone shift

**Proposed.** `reviewedAt` is stored and transported as the literal string
`YYYY-MM-DD` and is never converted through `Date`, `getTimezoneOffset()`,
`toISOString()`, or an epoch number at any layer. Rationale: `new Date('2026-11-03')`
parses as UTC midnight, and `new Date(2026, 10, 3).toISOString()` in UTC+13
yields `2026-11-02` — the classic one-day shift. Rules:

* Validation is string/arithmetic only (regex + integer range + leap-year check).
* Ordering uses lexicographic string comparison, which is identical to
  chronological order for zero-padded `YYYY-MM-DD`.
* The date picker uses `<input type="date">`, whose `value` is already
  `YYYY-MM-DD` in every browser, so no parsing occurs on the client either.
* `createdAt`/`updatedAt` are genuine instants and *do* use ISO-8601 UTC
  (`new Date().toISOString()`), produced only on the server. They are
  audit metadata, never shown as "the review date".

### 3.4 `NOT_ASSESSED` — recommendation and consequences

**Proposed: `NOT_ASSESSED` is a derived UI state, not a persistable review status.**

| | Persistable `NOT_ASSESSED` | Derived-only (recommended) |
| --- | --- | --- |
| Meaning of "no reviews" | Ambiguous: no research vs. a review asserting non-assessment | Unambiguous: no research |
| Status counts in the Overview | Two sources must be merged, and a symbol can be counted twice | One rule: `summary ? summary.thesisStatus : 'Not assessed'` |
| Scheduling | A `NOT_ASSESSED` review with a frequency is self-contradictory | No special case |
| User need it would serve | "I deliberately decided not to assess this yet" | Covered by `UNDER_OBSERVATION` + a `monitoringFocus` note, or by simply not creating a review |
| Cost | Extra enum value in every validator, matrix, and filter | None |

Consequence of the recommendation: a user **cannot** record "I looked at this
and chose not to assess it" as a thesis status. If the PO considers that a real
workflow, the cleanest alternative is *not* a fourth status but a dedicated
`reviewType`, which keeps thesis semantics clean. **Open decision O1 (§11).**

### 3.5 Review lifecycle

```text
(no document)  --- first review --->  assessed
     |                                   |  |
     | "Not assessed" in all UI          |  +-- New fundamental review --> append (history grows)
     |                                   |
     +<-- never (no delete in V4) -------+  +-- Edit current review ----> replace in place
                                                  (updatedAt bumped, createdAt kept)
```

**Proposed.** V4 has exactly two write intents and no delete:

| Intent | Effect | Identity |
| --- | --- | --- |
| New fundamental review | Appends a new `ResearchReview`; all previous reviews preserved | New `id` |
| Edit current review | Replaces the **current** review's mutable fields in place | Same `id` |

Historical (non-current) reviews are **immutable** in V4, and there is no
review deletion. Rationale: history is a first-class product record (TASK-047
§6), the only observed need is "fix the thing I just wrote", and immutability
removes every question about retroactively changing a derived summary. Deferred
historical correction/deletion is **Open decision O7 (§11)**.

---

## 4. Fiscal scheduling

### 4.1 Checkpoint model

**Binding.** Scheduling uses fixed fiscal reporting checkpoints, not elapsed
calendar time and not the review date.

**Proposed** — two pure mappings:

```text
actual period  ->  checkpoint        frequency        -> allowed checkpoints
  Q1           ->  1                 ANNUALLY         -> { 4 }
  Q2, H1       ->  2                 SEMI_ANNUALLY    -> { 2, 4 }
  Q3           ->  3                 QUARTERLY        -> { 1, 2, 3, 4 }
  Q4, H2, FY   ->  4
```

Output label for a scheduled checkpoint:

| Checkpoint | ANNUALLY | SEMI_ANNUALLY | QUARTERLY |
| --- | --- | --- | --- |
| 1 | — | — | `Q1` |
| 2 | — | `H1` | `Q2` |
| 3 | — | — | `Q3` |
| 4 | `FY` | `FY` | `FY` |

Checkpoint 4 always produces `FY`, never `Q4` or `H2` — **binding**
("automatic year-end output is FY"). Q2/H1 and Q4/H2/FY share checkpoints for
*scheduling* but remain analytically distinct values in history (I10).

Algorithm:

```text
1. cp        := checkpointOf(lastReviewedEarningsPeriod.period)
2. allowed   := allowedCheckpoints(frequency)
3. next      := min { c in allowed : c > cp }
4. if next exists  -> { fiscalYear: anchor.fiscalYear,     period: label(next, frequency) }
   else            -> { fiscalYear: anchor.fiscalYear + 1, period: label(min(allowed), frequency) }
5. if result.fiscalYear > MAX_FISCAL_YEAR -> undefined   (§4.4)
```

### 4.2 Authoritative calculation matrix (all 21 cases)

**Binding.** Reproduced exactly from TASK-047 §4, with the derivation shown.
Every cell below was hand-verified against the algorithm in §4.1.

| Last reviewed period | cp | ANNUALLY | SEMI_ANNUALLY | QUARTERLY |
| --- | --- | --- | --- | --- |
| Q1 FY2026 | 1 | FY2026 | H1 FY2026 | Q2 FY2026 |
| Q2 FY2026 | 2 | FY2026 | FY2026 | Q3 FY2026 |
| H1 FY2026 | 2 | FY2026 | FY2026 | Q3 FY2026 |
| Q3 FY2026 | 3 | FY2026 | FY2026 | FY2026 |
| Q4 FY2026 | 4 | FY2027 | H1 FY2027 | Q1 FY2027 |
| H2 FY2026 | 4 | FY2027 | H1 FY2027 | Q1 FY2027 |
| FY2026 | 4 | FY2027 | H1 FY2027 | Q1 FY2027 |

Equivalence properties implied by the matrix (each becomes a test, §10.1):

* `Q2` and `H1` produce identical schedules for all three frequencies.
* `Q4`, `H2`, and `FY` produce identical schedules for all three frequencies.
* `Q3` + `QUARTERLY` produces `FY`, not `Q4` — checkpoint 4 is always `FY`.
* Rollover increments the fiscal year by exactly 1 and resets to the lowest
  allowed checkpoint of that frequency.

### 4.3 Proposed pure-function contract

```ts
// src/lib/shared/researchSchedule.ts  — pure; no Svelte, HTTP, KV, Date.now(), provider
export function nextAutomaticReviewPeriod(
  lastReviewedEarningsPeriod: FiscalPeriod | undefined,
  frequency: ReviewFrequency | undefined
): FiscalPeriod | undefined;
```

Contract:

| Input | Result |
| --- | --- |
| Valid anchor + frequency | The matrix cell (§4.2) |
| `lastReviewedEarningsPeriod === undefined` (no earnings anchor) | `undefined` — no automatic period can be inferred (**binding**) |
| `frequency === undefined` | `undefined` |
| Anchor year `MAX_FISCAL_YEAR` requiring rollover | `undefined` (§4.4) |
| Out-of-range/invalid input | `undefined`; the function never throws and never clamps silently |

Determinism rules: no `Date.now()`, no locale, no mutation of inputs, returns a
fresh object. **Server calculation is authoritative**; the client imports the
same module for immediate preview, which satisfies `ARCHITECTURE.md` §7.3
("a single implementation") the same way `stockSymbol.ts`, `targetPrice.ts`,
and `investmentSavings.ts` already do. See **Open decision O8 (§11)** for the
explicit confirmation that a shared preview is acceptable here.

### 4.4 Fiscal-year bounds and rollover

**Proposed.**

* Stored fiscal years: `1900 ≤ fiscalYear ≤ 2100` (I4). 1900 is below any
  plausible historical review; 2100 is far beyond any plausible plan while
  keeping every year a 4-digit label.
* Fiscal-year labels are **company-specific** and never inferred from a
  calendar date, so e.g. a company whose FY2026 ends in March 2026 is recorded
  as `FY2026` because the company calls it that (**binding**).
* Rollover is `fiscalYear + 1` only. There is no multi-year skip: an
  off-cycle earnings review does not permanently shift the schedule, because
  the schedule is always recomputed from the *current* anchor.
* Boundary: an anchor at `FY2100` under any frequency would roll to 2101,
  outside the validated domain. The function returns `undefined` ("no
  automatic schedule") rather than producing an unvalidatable period or
  throwing. A manual override is likewise bounded to 2100.

---

## 5. Earnings vs. event-driven, history, and summary derivation

### 5.1 Two distinct concepts

**Binding.**

| Concept | Source | Advanced by |
| --- | --- | --- |
| Last fundamental review | `reviewedAt` of the **current** review (any type) | Every review |
| Last reviewed earnings period | `reportingPeriod` of the latest **EARNINGS** review | EARNINGS reviews only |

Worked example (**binding**, TASK-047 §5): `EARNINGS Q3 FY2027` on 2027-11-02,
then `EVENT_DRIVEN` on 2027-11-20, then `EVENT_DRIVEN` on 2027-12-05 →

* Last fundamental review: **2027-12-05**
* Last reviewed earnings period: **Q3 FY2027**
* Current thesis: from the **2027-12-05** review, not from the earnings review

### 5.2 Ordering, current review, and the earnings anchor

> **Superseded by §R3.** The *current review* rule below is retained unchanged.
> The *earnings anchor* rule below (maximal under review order) was **rejected**
> by the Product Owner in favour of the highest `(fiscalYear, checkpoint)` among
> EARNINGS reviews, regardless of review date.

**Proposed.** One deterministic total order over a symbol's reviews:

```text
reviewOrder = (reviewedAt DESC, createdAt DESC, id DESC)
```

| Question | Rule |
| --- | --- |
| Current review | The maximum under `reviewOrder` |
| Latest earnings anchor | The maximum under `reviewOrder` among reviews with `reviewType === 'EARNINGS'` |
| Equal `reviewedAt` | Later `createdAt` is more current — "the thing I wrote second today supersedes the first" |
| Equal `reviewedAt` and `createdAt` | `id` breaks the tie, so ordering is total and stable across machines |
| History presentation | Descending `reviewOrder` (newest first), the current review first |
| Backdated entry | Does **not** become current, and does **not** become the anchor, because `reviewedAt` dominates the order |

Why `reviewOrder` and not "highest fiscal period" for the anchor: a user who
retroactively records a *missed older* period (e.g. adds `Q1 FY2027` in
December, dated May) must not have their schedule regress from `Q3 FY2027` to
`Q2 FY2027`. Ordering by `reviewedAt` gives that for free. The divergent case
is a review *dated today* for an *older* period, which legitimately does
regress the anchor — that is a deliberate statement by the user, and the UI
should confirm it rather than hide it. **Open decision O2 (§11)** covers both
the anchor rule and whether that confirmation is required.

### 5.3 Effective frequency

**Proposed.** `reviewFrequency` is optional per review (an event-driven note
need not restate the plan). The **effective** frequency is the frequency of the
most recent review (under `reviewOrder`) that declares one; `undefined` if none
ever did. Consequence: omitting a frequency preserves the existing plan — which
is exactly the binding rule "an EVENT_DRIVEN review without a frequency change
preserves the existing regular review plan by default".

### 5.4 Next-review derivation

**Proposed.** One pure function over a symbol's history:

```ts
// src/lib/shared/researchSummary.ts
export function deriveResearchSummary(reviews: readonly ResearchReview[]): ResearchSummary | undefined;

export interface ResearchSummary {
  readonly symbol: string;
  readonly thesisStatus: ThesisStatus;
  readonly reviewFrequency?: ReviewFrequency;
  readonly lastFundamentalReviewDate: ReviewDate;
  readonly lastReviewedEarningsPeriod?: FiscalPeriod;
  readonly nextReviewPeriod?: FiscalPeriod;
  readonly nextReviewPeriodSource?: 'automatic' | 'override';
  readonly currentReviewId: string;
  readonly reviewCount: number;
}
```

Derivation:

```text
current        := max(reviews, reviewOrder)                       // undefined => Not assessed
anchor         := max(reviews where EARNINGS, reviewOrder)
frequency      := effectiveFrequency(reviews)                     // §5.3
override       := current.nextReviewPeriodOverride
automatic      := nextAutomaticReviewPeriod(anchor?.reportingPeriod, frequency)   // §4.3

nextReviewPeriod       := override ?? automatic
nextReviewPeriodSource := override ? 'override' : (automatic ? 'automatic' : undefined)
```

Key property: **the override lives on a review, and only the current review's
override is consulted.** This makes the entire override lifecycle fall out of
the append/edit semantics instead of needing separate mutable state.

An EVENT_DRIVEN review's contextual `reportingPeriod` never enters this
derivation — it is display-only context (**binding**).

### 5.5 Override lifecycle — transition matrix

**Proposed defaults. Not approved — Open decisions O3-O5 (§11).**

The write API field is `nextReviewPeriodOverride?: FiscalPeriod | null`, where
*absent* means "apply the default rule in this table", an *object* means
"explicit override", and `null` means "explicit reset to automatic".

| # | Situation | Proposed default | Resulting `nextReviewPeriod` | Rationale |
| --- | --- | --- | --- | --- |
| T1 | New **EARNINGS** review, no override sent | Previous override is **not** inherited | `automatic` from the new anchor | A fresh earnings assessment is the moment the regular plan is legitimately re-derived (**binding default proposal** in TASK-047 §5) |
| T2 | New **EVENT_DRIVEN** review, frequency unchanged, no override sent | Previous effective override **is** inherited (copied onto the new review at write time) | the inherited override | Binding: an event-driven review without a frequency change preserves the existing plan |
| T3 | New **EVENT_DRIVEN** review, frequency **changed**, no override sent | Override **not** inherited; recalculate from the earnings anchor | `automatic` from the unchanged anchor | A frequency change is a deliberate change to the plan; silently keeping a stale override would make the new frequency invisible. The UI shows both the surviving override and the new automatic result and requires an explicit choice. **O4** |
| T4 | Any review with `nextReviewPeriodOverride: null` | Explicit reset | `automatic`, or **none** if no earnings anchor exists | Binding: "Reset override: return to automatic scheduling, or no schedule if no earnings anchor exists" |
| T5 | First review is EVENT_DRIVEN (no earnings anchor ever) | No automatic schedule; a manual override is permitted and becomes the entire plan | the override, or nothing | Binding: "Without any earnings review, no automatic next period can be inferred. A manual plan may still be useful" |
| T6 | Frequency absent on a review | Effective frequency unchanged (§5.3) | unchanged | Avoids forcing the user to restate the plan on every note |
| T7 | **Edit current review** changes frequency and/or thesis | Override **survives** unless explicitly cleared; summary and schedule recompute from the edited review | recomputed | An edit is a correction of the same decision, not a new decision |
| T8 | Override at the same checkpoint as automatic (e.g. automatic `FY2026`, override `Q4 FY2026`) | Allowed, stored verbatim, reported as `source: 'override'` | the override | Binding: "A manual override can account for unusual reporting rhythms, including a Q4-only review that still requires a full FY assessment at the same checkpoint" |
| T9 | Override earlier than the anchor period | Allowed by the server; the UI warns ("earlier than your last reviewed period") | the override | Server is a validator, not a planner; the user may genuinely want an earlier re-check. **O5** |
| T10 | Override outside `1900..2100` | Rejected `400 INVALID_REQUEST` | unchanged | I4 |

Thesis defaults (**binding**: input assistance, never a constraint):

| Thesis (UI label) | Suggested frequency |
| --- | --- |
| Intact | Annually |
| Under observation | Semi-annually |
| At risk | Quarterly |
| Not assessed | None |

**Proposed UI rule distinguishing suggestion from choice.** The drawer tracks
one boolean, `frequencyTouched`, in its own draft state:

```text
user changes thesis
  -> if !frequencyTouched: frequency field updates to the suggested default,
                           and renders a "Suggested" hint next to it
  -> if  frequencyTouched: frequency field is left exactly as the user set it
user changes frequency directly
  -> frequencyTouched = true; the "Suggested" hint disappears
```

`frequencyTouched` is pure draft state: never persisted, never sent to the
server, reset when the drawer opens a new review form. This satisfies "do not
silently overwrite a deliberately selected frequency when the thesis changes"
without a server-side concept of "suggested".

### 5.6 Historical preservation of what was planned

**Proposed.** Persist `effectivePlannedPeriod` on each review: a snapshot of
`nextReviewPeriod` as derived at write time. It is **record-only**:

* It is never an input to the current summary or to scheduling — the current
  plan is always recomputed from current rules, so a future rule change does
  not silently rewrite the live plan.
* It is shown in the history list ("Planned next: H1 FY2027") so the user can
  see what they decided *then*, even if today's rules would compute something
  else.
* It costs ~59 bytes per review (§8.4) and removes the need to "recalculate all
  history using future rules" (TASK-047 §6).

### 5.7 Effect of a correction on summary and schedule

**Proposed.** Because the summary is derived (§5.4), an edit to the current
review recomputes it immediately and completely:

| Edited field | Effect |
| --- | --- |
| `thesisStatus` | New current thesis. No schedule change unless frequency also changed. |
| `reviewFrequency` | Effective frequency changes → `automatic` recomputed; override still wins if present (T7). |
| `reviewedAt` | May change which review is current (if moved before another review) → the whole summary re-derives. The UI must warn before saving a date that would demote this review from current. |
| `reviewType` EARNINGS→EVENT_DRIVEN | The anchor may fall back to an older EARNINGS review, or disappear → `automatic` may become `undefined`. |
| `reviewType` EVENT_DRIVEN→EARNINGS | Requires `reportingPeriod`; this review may become the anchor. |
| `reportingPeriod` | If this review is the anchor, the whole automatic schedule shifts. |
| `monitoringFocus`/`comment`/`sourceUrl` | No schedule effect. |

Explicitly **no** silent data loss, truncation, or retention expiry anywhere:
reviews are only ever appended or edited in place, and the capacity limits
(§6.4) reject new writes instead of dropping old reviews.

---

## 6. Persistence

> **Superseded by §R7/§R8.** The platform facts in §6.1 remain verified and
> correct. The *recommendation* (Option 2: per-symbol KV history plus a per-user
> summary projection) was rejected once the follow-up applied an explicit
> no-silent-lost-update requirement, which KV cannot satisfy because it offers
> no compare-and-swap. §6.2's option comparison is retained as the original
> analysis; §R7.2 re-runs it against the new requirement and adds the Durable
> Object options. The projection-repair machinery and the partial-success
> warning in §6.6 are **removed** from the revised design, not merely revised.

### 6.1 Verified platform facts (2026-12-02)

| Fact | Value | Plan | Source |
| --- | --- | --- | --- |
| KV key size | 512 bytes | both | KV limits |
| KV value size | 25 MiB | both | KV limits |
| KV metadata size | 1,024 bytes | both | KV limits |
| Writes to the **same key** | 1 per second | both | KV limits |
| Keys per namespace | unlimited | both | KV limits |
| Reads/day | 100,000 | Free | KV pricing |
| Writes/day | 1,000 | Free | KV pricing |
| Deletes/day | 1,000 | Free | KV pricing |
| List requests/day | 1,000 | Free | KV pricing |
| Stored data | 1 GB | Free | KV pricing |
| Consistency | **Eventually consistent**; default cache TTL 60s; changes take "up to 60 seconds or more" to propagate | both | How KV works |
| Transactions / atomic ops | **Not supported.** "KV is not ideal for applications where you need support for atomic operations or where values must be read and written in a single transaction." | both | How KV works |
| Compare-and-swap | Not offered. Cloudflare's own recommendation for write-after-write consistency is Durable Objects. | both | How KV works |

**Therefore:** every read-modify-write in this design is **best-effort**, not a
guarantee. Nothing in §6.6/§6.7 should be read as atomicity.

### 6.2 Alternatives compared

Sizing inputs (worst case, derived in §8.4): a maximal review serializes to
**~6.3 KiB**; a realistic review (short comment, no URL) is **~400 bytes**; a
summary entry is **~200 bytes** worst case.

#### Option 1 — one bounded history document per user+symbol (no projection)

```text
user:<userId>:research:<symbol>  ->  ResearchHistory
```

| Dimension | Assessment |
| --- | --- |
| Current-summary read for a Watchlist of N stocks | **N KV reads** (unbounded fan-out). At N = 1,000: 1,000 reads per Overview load ⇒ only ~100 loads/day on the free 100,000-read allowance. **Disqualifying.** |
| Detail/history read | 1 read. Excellent. |
| Write | 1 read + 1 write. Minimal amplification. |
| Isolation | Per-symbol keys; concurrent writes to *different* symbols never collide. Excellent. |
| Value-limit risk | 200 reviews × 6.3 KiB = 1.26 MiB ≪ 25 MiB. Safe. |

#### Option 2 — per-symbol history documents **plus** a per-user summary projection (recommended)

```text
user:<userId>:research:<symbol>   ->  ResearchHistory          (source of truth)
user:<userId>:research-summaries  ->  ResearchSummaryDocument  (derived projection)
```

| Dimension | Assessment |
| --- | --- |
| Current-summary read for any N | **1 KV read**, constant. 2 including the Watchlist document. |
| Detail/history read | 1 read for the opened symbol. |
| Write | 2 reads + 2 writes (history, then projection). 2× write amplification. |
| Isolation | History: per symbol, excellent. Projection: one shared document ⇒ read-modify-write contention (§6.6). |
| Value-limit risk | Projection: 1,000 symbols × 200 B = 200 KB ≪ 25 MiB. Safe. |
| Consistency | Projection can lag or lose an entry; history cannot be lost by a *different* symbol's write. Lazy repair available (§6.6). |

#### Option 3 — everything in one per-user document

```text
user:<userId>:research  ->  { summaries, histories }
```

| Dimension | Assessment |
| --- | --- |
| Reads | 1 for everything. Best possible. |
| Writes | 1 write, but of the **whole corpus** every time. |
| Value-limit risk | Worst case 1,000 symbols × 200 reviews × 6.3 KiB ≈ **1.26 GB**, and even a modest realistic corpus (1,000 × 40 × 400 B = 16 MB) is within a factor of ~1.6 of the **25 MiB hard value limit**. **Disqualifying on a hard platform limit.** |
| Contention | Every research write is a read-modify-write of one key, colliding with the 1 write/sec/key limit and losing concurrent updates across *all* symbols. |

#### Option 4 — Durable Objects or D1

| | Durable Objects (SQLite) | D1 |
| --- | --- | --- |
| Free plan | Yes, SQLite backend only: 100,000 requests/day, 13,000 GB-s/day, 5M rows read/day, 100,000 rows written/day, 5 GB storage | Yes: 5M rows read/day, 100,000 rows written/day, 5 GB storage, 10 databases |
| Consistency | **Real** serialization per object ⇒ genuine atomic append, no lost updates | Transactional per statement/batch |
| Cost | €0 at this usage on both | €0 at this usage |
| What it buys | Eliminates the lost-update and projection-divergence risks entirely | Eliminates them, plus cheap aggregate queries |
| What it costs | A new storage primitive, a new binding, a migration/coexistence story with KV, DO lifecycle/`blockConcurrencyWhile` semantics to learn, local-dev parity work | A relational DBMS, which `ARCHITECTURE.md` §4.2 explicitly excludes ("no relational DBMS"), plus schema migrations |
| Verdict | **Not recommended for V4.** Research is single-user, low-frequency, append-mostly data; the consistency gap is real but small and mitigable (§6.6). Revisit if multi-device concurrent research editing becomes an actual workflow. | **Not recommended.** Conflicts with an accepted constraint and brings schema-migration overhead this project has deliberately avoided. |

Neither is provisioned by this task. Adopting either requires PO approval
(**Open decision O6, §11**).

### 6.3 Recommendation: Option 2

**Proposed keys and schemas.**

```text
user:<userId>:research:<CANONICAL_SYMBOL>     e.g.  user:3f0c…:research:AAPL
user:<userId>:research-summaries
```

Key-length check: `user:` (5) + Cloudflare Access `sub` (≤ 64 in practice) +
`:research:` (10) + symbol (≤ 20, `MAX_STOCK_SYMBOL_LENGTH`) = ≤ 99 bytes,
far below the 512-byte key limit. The symbol segment is the **canonical**
(trim → uppercase) symbol, so `aapl` and `AAPL` can never produce two
histories (B2). The symbol grammar `^[A-Z0-9]+(?:[.-][A-Z0-9]+)*$` contains no
`:`, so the key cannot be ambiguous.

History document:

```json
{
  "schemaVersion": 1,
  "symbol": "AAPL",
  "reviews": [
    {
      "id": "0b7a2f66-5f3e-4c2a-9b0d-1a2b3c4d5e6f",
      "reviewedAt": "2026-08-04",
      "reviewType": "EARNINGS",
      "reportingPeriod": { "fiscalYear": 2026, "period": "Q3" },
      "thesisStatus": "INTACT",
      "reviewFrequency": "SEMI_ANNUALLY",
      "effectivePlannedPeriod": { "fiscalYear": 2026, "period": "FY" },
      "comment": "Services margin held; buyback unchanged.",
      "sourceUrl": "https://example.com/q3-2026-release",
      "createdAt": "2026-08-04T18:22:09.411Z",
      "updatedAt": "2026-08-04T18:22:09.411Z"
    },
    {
      "id": "7c1d9a04-2b55-4f11-8a77-93de0c4451aa",
      "reviewedAt": "2026-09-19",
      "reviewType": "EVENT_DRIVEN",
      "thesisStatus": "UNDER_OBSERVATION",
      "monitoringFocus": "Regulatory probe in the App Store business",
      "effectivePlannedPeriod": { "fiscalYear": 2026, "period": "FY" },
      "createdAt": "2026-09-19T07:05:44.002Z",
      "updatedAt": "2026-09-19T07:05:44.002Z"
    }
  ]
}
```

Summary projection document:

```json
{
  "schemaVersion": 1,
  "summaries": {
    "AAPL": {
      "thesisStatus": "UNDER_OBSERVATION",
      "reviewFrequency": "SEMI_ANNUALLY",
      "lastFundamentalReviewDate": "2026-09-19",
      "lastReviewedEarningsPeriod": { "fiscalYear": 2026, "period": "Q3" },
      "nextReviewPeriod": { "fiscalYear": 2026, "period": "FY" },
      "nextReviewPeriodSource": "automatic",
      "currentReviewId": "7c1d9a04-2b55-4f11-8a77-93de0c4451aa",
      "reviewCount": 2
    }
  }
}
```

A symbol absent from `summaries` is **Not assessed** (B5). The projection
stores `currentReviewId` + `reviewCount` precisely so divergence from the
history document is *detectable* (§6.6).

### 6.4 Capacity policy

**Proposed** (all enforced server-side, all non-destructive):

| Limit | Value | Why | Error |
| --- | --- | --- | --- |
| `MAX_REVIEWS_PER_SYMBOL` | 200 | 50 years of quarterly reviews. Worst-case document 200 × 6.3 KiB = 1.26 MiB, ~20× below the 25 MiB value limit. | `409 RESEARCH_HISTORY_LIMIT_REACHED` |
| `MAX_RESEARCHED_SYMBOLS_PER_USER` | 1,000 | Aligns with `MAX_STOCKS_PER_WATCHLIST`. Bounds the projection document at ~200 KB. | `409 RESEARCH_SYMBOL_LIMIT_REACHED` |
| History page size | default 20, max 25 | Bounds the worst-case response at 25 × 6.3 KiB ≈ 158 KB (§8.4). | `400 INVALID_REQUEST` for a larger `limit` |

At a limit, the **existing data stays fully readable and the current review
stays editable**; only *new* reviews are refused. This mirrors the established
`WATCHLIST_STOCK_LIMIT_REACHED` behavior (`ARCHITECTURE.md` §12.1.3), including
the defensive rule that a document that somehow already exceeds a limit is
never auto-truncated or migrated.

### 6.5 Corruption and forward compatibility

**Proposed.** The repository validates the parsed document's shape and throws
`PersistenceError` on corruption, exactly like the two existing repositories.
But unlike them it **ignores unknown object keys** rather than rejecting them,
and rejects a document whose `schemaVersion` it does not understand. Rationale:
a research review will plausibly gain fields (I11), and a strict
reject-unknown-keys rule would turn a forward-compatible addition into a
hard read failure for any client that rolled back. Known fields are still
strictly type-checked.

### 6.6 Read/write sequences and consistency

**Read — Research Overview for the active Watchlist** (2 KV reads, 0 writes):

```text
1. watchlistRepository.get(userId)            -> symbols of the active Watchlist
2. researchRepository.getSummaries(userId)    -> projection document
3. intersect: emit a summary only for symbols in the Watchlist that have one
```

**Read — research detail + history page for one symbol** (1 KV read):

```text
1. researchRepository.getHistory(userId, symbol)   -> ResearchHistory | undefined
2. deriveResearchSummary(reviews)                  -> pure (§5.4)
3. order by reviewOrder DESC, slice the requested page
```

**Write — new review** (2 reads, 2 writes):

```text
1. validate (symbol, payload, enums, periods, dates, lengths)        no I/O
2. history := getHistory(userId, symbol) ?? empty
3. idempotency: if clientRequestId already present in history -> return that review, no write
4. capacity: reviews.length >= MAX_REVIEWS_PER_SYMBOL        -> 409
5. optimistic check: if request carries expectedRevision and it
   !== { reviewCount, currentReviewId } of the loaded history -> 409 RESEARCH_CONFLICT
6. apply the override lifecycle rule (T1-T5) and compute effectivePlannedPeriod
7. putHistory(userId, symbol, { ...history, reviews: [...reviews, newReview] })   WRITE 1
8. summary := deriveResearchSummary(newReviews)
9. summaries := getSummaries(userId); merge this symbol; putSummaries(...)        WRITE 2
10. respond 201 with { review, summary }
```

Failure/consistency behavior:

| Situation | Behavior | Guarantee level |
| --- | --- | --- |
| Step 7 fails | `500 PERSISTENCE_ERROR`; nothing was written | Guaranteed (single key, single put) |
| Step 9 fails | **`201` with warning `RESEARCH_SUMMARY_REFRESH_FAILED`.** The review is durably stored; only the Overview projection is stale. | Deliberate. Mirrors the accepted precedent in `ARCHITECTURE.md` §24.5 (Target Price saved, distance refresh failed → warning on success) |
| Two tabs write **different** symbols concurrently | Both histories are safe (different keys). The projection is a shared read-modify-write: one symbol's entry can be lost (last write wins). | Best-effort. Detected and repaired by §6.6 lazy repair |
| Two tabs write the **same** symbol concurrently | Either the `expectedRevision` check rejects the second (`409`), or — if both read before either wrote — one review is lost. | **Best-effort only. Not a guarantee.** KV has no CAS (§6.1) |
| Same key written twice within one second | KV's 1 write/sec/key limit applies; the second write may be rejected by the platform and surfaces as `PERSISTENCE_ERROR`. | Platform behavior; the UI's single-flight guard (§9.4) makes this unreachable through normal use |
| Read-after-write from another location | May be stale for up to ~60s | Platform behavior; mitigated by never re-GETting after a write (below) |

**Projection lazy repair (Proposed).** When a symbol's detail is read, the
service compares the derived `{ reviewCount, currentReviewId }` against the
projection entry. On divergence it rewrites that one entry (1 extra write,
bounded to one symbol, only when actually divergent). This makes projection
loss self-healing on next use without a background job. **Open decision O6b
(§11)**: accept lazy repair (recommended) vs. accept a possibly-stale Overview
until the next write.

**Read-after-write staleness is sidestepped, not fought.** Write endpoints
return the saved review *and* the recomputed summary, and the client applies
that response directly rather than issuing a follow-up `GET` — exactly the
pattern already established for Watchlist mutations (`ARCHITECTURE.md` §24.1,
§26.3). The ~60s propagation window therefore never shows the user their own
write as missing.

### 6.7 Retry and idempotency

**Proposed.** `clientRequestId` (optional, ≤ 36 characters, client-generated
UUID) is stored on the review and checked in step 3 above. A retried create
after a timeout therefore returns the already-stored review instead of
silently creating a duplicate. This is a *best-effort* dedupe bounded to one
history document, not a distributed idempotency key store — two retries
racing before either write lands can still both append. An edit is naturally
idempotent (it replaces a specific `reviewId` with a complete representation).

### 6.8 Operation-count and growth budget

Per-user daily budget on the **Free** plan (100,000 reads, 1,000 writes):

| User action | KV reads | KV writes |
| --- | --- | --- |
| Load page: Watchlist metadata + composed Watchlist (existing) | 2 | 0 |
| …plus research indicators in the Valuation view | +1 | 0 |
| Switch to Research Overview (already-loaded summaries) | 0 | 0 |
| Open the research drawer for a symbol | 1 | 0 (+1 only on projection repair) |
| Next history page | 1 | 0 |
| Save a new review | 2 | 2 |
| Edit the current review | 2 | 2 |

Headroom: ~33,000 page loads/day, or ~500 review writes/day, per user — against
an expected handful of reviews per week. Research adds **one** KV read to a
normal page load and **zero** provider calls.

Storage over 5-10 years:

| Scenario | Calculation | Result | % of 1 GB free |
| --- | --- | --- | --- |
| Realistic (300 researched symbols, semi-annual, 10 years, 400 B/review) | 300 × 20 × 400 B | **2.4 MB** | 0.24% |
| Heavy (1,000 symbols, quarterly, 10 years, 1 KB/review) | 1,000 × 40 × 1 KB | **40 MB** | 4% |
| Absolute worst case permitted by the caps | 1,000 × 200 × 6.3 KiB | **1.26 GB** | **126%** |

The absolute worst case exceeds the free storage allowance, but requires all
200,000 permitted reviews to carry maximal non-ASCII free text in every field.
It is recorded for completeness; the practical protections are the per-symbol
and per-user caps (§6.4) plus the fact that the *enforceable* platform limit —
25 MiB per value — has ~20× headroom. Tightening the caps further is **Open
decision O9 (§11)**.

**Sources** (all retrieved 2026-12-02):

* Workers KV limits — https://developers.cloudflare.com/kv/platform/limits/
* Workers KV pricing — https://developers.cloudflare.com/kv/platform/pricing/
* How KV works (consistency, cache TTL, no transactions) — https://developers.cloudflare.com/kv/concepts/how-kv-works/
* Durable Objects pricing/free-plan limits — https://developers.cloudflare.com/durable-objects/platform/pricing/
* D1 pricing/free-plan limits — https://developers.cloudflare.com/d1/platform/pricing/

---

## 7. Application services and REST API

> **Superseded by §R11.** The layer responsibilities in §7.1 survive with the
> repository implementation changed; the routes, DTOs, status codes, cursor
> contract, and warning set are all revised.

### 7.1 Layer responsibilities

| Layer | New files (Proposed) | Responsibility | Must not |
| --- | --- | --- | --- |
| Shared pure | `src/lib/shared/fiscalPeriod.ts`, `research.ts`, `researchSchedule.ts`, `researchSummary.ts`, `researchValidation.ts` | Types, period/date validation, scheduling, summary derivation | Import Svelte, HTTP, KV, providers, or `Date.now()` |
| Repository | `src/lib/server/persistence/ResearchRepository.ts`, `CloudflareKvResearchRepository.ts`, keys in `kvKeys.ts` | KV I/O, shape validation, `PersistenceError` | Contain scheduling, ordering, or lifecycle rules |
| Application service | `src/lib/server/research/ResearchService.ts`, `ResearchServiceErrors.ts` | Use cases, validation orchestration, override lifecycle, capacity, idempotency, projection maintenance | Know about HTTP status codes or Svelte |
| API handlers | `src/lib/server/api/researchHandlers.ts`, `researchDto.ts` | DTO mapping, `json()` responses | Contain business rules |
| Routes | `src/routes/api/research/**/+server.ts`, `src/routes/api/watchlists/[watchlistId]/research-summaries/+server.ts` | The §1.1 five-step shape | Instantiate infrastructure directly |
| Composition root | `createApplicationServices.ts` | Wire `researchRepository` + `researchService` per request | Become a singleton or fall back to an in-memory substitute |

Scheduling stays pure and persistence-independent (**binding**, TASK-047 §9).

### 7.2 Routes

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/watchlists/{watchlistId}/research-summaries` | Current summaries for the active Watchlist (bounded, one projection read) |
| `GET` | `/api/research/{symbol}` | Current review + derived summary for one symbol |
| `GET` | `/api/research/{symbol}/reviews?limit=&cursor=` | Paginated history, newest first |
| `POST` | `/api/research/{symbol}/reviews` | New fundamental review |
| `PUT` | `/api/research/{symbol}/reviews/{reviewId}` | Edit the current review (full representation) |

Design notes:

* `/api/research/{symbol}` mirrors `/api/target-prices/{symbol}` because the
  resource identity is the same (user + symbol, B1). No `userId` appears in any
  path, body, or query (`ARCHITECTURE.md` §8.3).
* `PUT` with a **complete** review representation, not `PATCH`: the drawer holds
  the whole form anyway, and `PUT` avoids the absent-vs-null ambiguity for
  optional fields. The one field that still needs three-state semantics is
  `nextReviewPeriodOverride` (absent = apply the default rule, object =
  override, `null` = reset), which is explicitly documented in §5.5.
* Existing Valuation contracts are unchanged. `GET /api/watchlists/{id}`
  returns exactly what it returns today — research is a **separate** request,
  so the Valuation path acquires no new failure mode and no new latency.

### 7.3 Example payloads

`GET /api/watchlists/wl-1/research-summaries` → `200`:

```json
{
  "summaries": [
    {
      "symbol": "AAPL",
      "thesisStatus": "UNDER_OBSERVATION",
      "reviewFrequency": "SEMI_ANNUALLY",
      "lastFundamentalReviewDate": "2026-09-19",
      "lastReviewedEarningsPeriod": { "fiscalYear": 2026, "period": "Q3" },
      "nextReviewPeriod": { "fiscalYear": 2026, "period": "FY" },
      "nextReviewPeriodSource": "automatic",
      "currentReviewId": "7c1d9a04-2b55-4f11-8a77-93de0c4451aa",
      "reviewCount": 2
    }
  ],
  "warnings": []
}
```

Symbols in the Watchlist with no research are **omitted**; the client renders
an absent entry as Not assessed (B5). This keeps the response proportional to
researched symbols rather than to Watchlist size.

`POST /api/research/AAPL/reviews` →

```json
{
  "reviewedAt": "2026-11-03",
  "reviewType": "EARNINGS",
  "reportingPeriod": { "fiscalYear": 2026, "period": "FY" },
  "thesisStatus": "INTACT",
  "reviewFrequency": "SEMI_ANNUALLY",
  "monitoringFocus": "Watch gross margin trend",
  "comment": "FY2026 met guidance. Thesis unchanged.",
  "sourceUrl": "https://example.com/fy2026",
  "clientRequestId": "b9a1c7d2-77f0-4de4-8f4d-2b6b6b6b6b6b",
  "expectedRevision": { "reviewCount": 2, "currentReviewId": "7c1d9a04-2b55-4f11-8a77-93de0c4451aa" }
}
```

→ `201`:

```json
{
  "review": {
    "id": "e1f2a3b4-0000-4aaa-9bbb-ccccdddd0001",
    "reviewedAt": "2026-11-03",
    "reviewType": "EARNINGS",
    "reportingPeriod": { "fiscalYear": 2026, "period": "FY" },
    "thesisStatus": "INTACT",
    "reviewFrequency": "SEMI_ANNUALLY",
    "effectivePlannedPeriod": { "fiscalYear": 2027, "period": "H1" },
    "monitoringFocus": "Watch gross margin trend",
    "comment": "FY2026 met guidance. Thesis unchanged.",
    "sourceUrl": "https://example.com/fy2026",
    "createdAt": "2026-11-03T09:41:12.000Z",
    "updatedAt": "2026-11-03T09:41:12.000Z"
  },
  "summary": {
    "symbol": "AAPL",
    "thesisStatus": "INTACT",
    "reviewFrequency": "SEMI_ANNUALLY",
    "lastFundamentalReviewDate": "2026-11-03",
    "lastReviewedEarningsPeriod": { "fiscalYear": 2026, "period": "FY" },
    "nextReviewPeriod": { "fiscalYear": 2027, "period": "H1" },
    "nextReviewPeriodSource": "automatic",
    "currentReviewId": "e1f2a3b4-0000-4aaa-9bbb-ccccdddd0001",
    "reviewCount": 3
  },
  "warnings": []
}
```

`GET /api/research/AAPL/reviews?limit=20` → `200`:

```json
{
  "symbol": "AAPL",
  "reviews": [ "…newest first…" ],
  "nextCursor": "20",
  "totalCount": 43
}
```

**Proposed cursor.** An opaque string that the server currently implements as
the offset into the derived ordering. It is opaque in the contract so the
implementation can change without an API break, and it is validated as a
non-negative integer ≤ `totalCount`.

### 7.4 Representative sequences

Successful "new fundamental review":

```text
drawer "Save new review"
  -> POST /api/research/AAPL/reviews           (0 provider calls, 2 KV reads, 2 KV writes)
  <- 201 { review, summary }
  -> ResearchWorkspace: replace detail + current review, merge summary into
     the summaries map, prepend to the loaded history page, close the drawer
  -> Valuation view's research indicator updates from the same summaries map
  -> investmentAllocation untouched (B6)
```

Projection write failed:

```text
  <- 201 { review, summary, warnings: [{ code: "RESEARCH_SUMMARY_REFRESH_FAILED", … }] }
  -> the review is applied to local state; a role="status" (polite) warning is
     shown, per the warning-vs-error convention in ARCHITECTURE.md §26.8
```

Stale edit:

```text
tab A and tab B both have the same current review loaded
tab A saves      -> 201
tab B saves      -> expectedRevision no longer matches
                 -> 409 RESEARCH_CONFLICT
                 -> drawer keeps the user's draft, shows "This review changed
                    elsewhere. Reload to see the latest version."
                    (no automatic overwrite, no silent merge)
```

### 7.5 Authorization policy

**Proposed.** Research access requires **authentication plus a valid canonical
symbol — not current Watchlist membership.**

| Reason | Detail |
| --- | --- |
| Identity | Research belongs to user + symbol (B1), like Target Price. Membership is not part of the resource identity. |
| Retention | B4 requires retained history for removed symbols to stay reachable. A membership check would make the retention rule unobservable. |
| Cost | A membership check would add a Watchlist-document read to every research request. |
| Safety | The keyspace is `user:<userId>:…` with a server-derived `userId`, so a symbol a user never researched simply yields "not found"/Not assessed. There is no cross-user exposure and no enumeration of other users' data. |

The single membership-scoped endpoint is `GET /api/watchlists/{watchlistId}/research-summaries`,
which must read the Watchlist to determine its symbol set and therefore
returns `404 WATCHLIST_NOT_FOUND` for a Watchlist the user does not own —
reusing the existing semantics exactly.

### 7.6 Error and warning codes

**Proposed additions to `ApiErrorCode`:**

| Code | Status | When |
| --- | --- | --- |
| `RESEARCH_REVIEW_NOT_FOUND` | 404 | `reviewId` not present in this user+symbol history |
| `RESEARCH_REVIEW_NOT_EDITABLE` | 409 | The addressed review exists but is not the current review (V4 immutability, §3.5) |
| `RESEARCH_CONFLICT` | 409 | `expectedRevision` mismatch (§6.6) |
| `RESEARCH_HISTORY_LIMIT_REACHED` | 409 | `MAX_REVIEWS_PER_SYMBOL` reached |
| `RESEARCH_SYMBOL_LIMIT_REACHED` | 409 | `MAX_RESEARCHED_SYMBOLS_PER_USER` reached |

Reused unchanged: `UNAUTHENTICATED` (401), `INVALID_REQUEST` (400, for every
malformed field, enum, period, date, and length violation),
`INVALID_STOCK_SYMBOL` (400, from `parseStockSymbol`), `WATCHLIST_NOT_FOUND`
(404), `PAYLOAD_TOO_LARGE` (413), `PERSISTENCE_ERROR` (500), `INTERNAL_ERROR`
(500). No `MARKET_DATA_UNAVAILABLE` can ever be returned by a research
endpoint — there is no provider in the path.

**Proposed addition to `ApiWarning`:** `RESEARCH_SUMMARY_REFRESH_FAILED` with a
generic message ("Research overview data may be briefly out of date.").

---

## 8. Validation, resource limits, and security

### 8.1 Philosophy (unchanged)

**Binding** (`ARCHITECTURE.md` §29.1): browser constraints are UX only; every
externally controlled value has an explicit server-side bound. Research adds no
exception.

### 8.2 Validation matrix

| Input | Rule | Where | Error |
| --- | --- | --- | --- |
| `symbol` (path) | `parseStockSymbol`: trim → uppercase, ≤ 20 chars, `^[A-Z0-9]+(?:[.-][A-Z0-9]+)*$` | shared + service | `400 INVALID_STOCK_SYMBOL` |
| `reviewId` (path) | ≤ 64 chars, length-only (same reasoning as `MAX_WATCHLIST_ID_LENGTH`) | route | `400 INVALID_REQUEST` |
| `reviewedAt` | `^\d{4}-\d{2}-\d{2}$`, real calendar date, `1900-01-01 .. 2100-12-31` | shared validator | `400 INVALID_REQUEST` |
| `reviewedAt` in the future | **Proposed:** rejected when later than the server's current UTC date. Backdating is allowed; forward-dating has no workflow. Implemented in the service (needs the clock), never in the pure validator. **Open O10** | service | `400 INVALID_REQUEST` |
| `reviewType` | exactly `EARNINGS` \| `EVENT_DRIVEN` | shared | `400 INVALID_REQUEST` |
| `thesisStatus` | exactly `INTACT` \| `UNDER_OBSERVATION` \| `AT_RISK` | shared | `400 INVALID_REQUEST` |
| `reviewFrequency` | absent or exactly `ANNUALLY` \| `SEMI_ANNUALLY` \| `QUARTERLY` | shared | `400 INVALID_REQUEST` |
| `reportingPeriod` | object with integer `fiscalYear` in `1900..2100` and `period` in the seven labels; **required** iff `EARNINGS` | shared | `400 INVALID_REQUEST` |
| `nextReviewPeriodOverride` | absent, `null`, or a valid `FiscalPeriod` | shared | `400 INVALID_REQUEST` |
| `monitoringFocus` | ≤ limit (§8.3) UTF-16 code units after trim; no control characters | shared | `400 INVALID_REQUEST` |
| `comment` | ≤ limit UTF-16 code units after trim; LF permitted, CR normalized to LF, all other control characters rejected | shared | `400 INVALID_REQUEST` |
| `sourceUrl` | ≤ limit; parses with `new URL()`; protocol exactly `http:`/`https:`; ASCII-only; no credentials in the URL | shared | `400 INVALID_REQUEST` |
| `clientRequestId` | absent or ≤ 36 chars, `[A-Za-z0-9-]` only | shared | `400 INVALID_REQUEST` |
| `expectedRevision` | absent, or `{ reviewCount: non-negative integer, currentReviewId: ≤64 chars }` | shared | `400 INVALID_REQUEST` |
| `limit` (query) | integer `1..25`, default 20 | route | `400 INVALID_REQUEST` |
| `cursor` (query) | opaque; validated as a non-negative integer ≤ `totalCount` | route | `400 INVALID_REQUEST` |
| Unknown body fields | Ignored (not rejected), consistent with the existing `requireStringField`/`requireNumberField` style, which reads only the fields it needs | handler | — |

Every enum/period/date rule lives in **one** shared pure module so the browser
can apply the identical check for immediate feedback while the server stays
authoritative.

### 8.3 Free-text limits and the 4 KiB body conflict

**Current.** `MAX_JSON_REQUEST_BODY_BYTES = 4096` applies to every JSON body
(`requestBody.ts:14`), chosen when the largest legitimate payload was a few
hundred bytes.

**Finding.** The candidate limits (Monitoring Focus 250, Comment 1,000, Source
URL 2,048) **do conflict** with it. Worst-case create body ≈ **6.0 KiB** (§8.4).
Two compatible resolutions, neither weakening the existing limit silently:

| | **R1 — fit the existing 4 KiB** | **R2 — endpoint-specific 8 KiB (recommended)** |
| --- | --- | --- |
| Monitoring Focus | 200 | **250** (as proposed by the PO) |
| Comment | 500 | **1,000** (as proposed by the PO) |
| Source URL | 1,024 | **2,048** (as proposed by the PO) |
| Worst-case create body | ~3,474 B (622 B headroom under 4,096) | ~6,148 B (2,044 B headroom under 8,192) |
| Global default | Unchanged at 4 KiB | **Unchanged at 4 KiB** |
| Code change | None | `parseJsonBody(request, maxBytes = MAX_JSON_REQUEST_BODY_BYTES)` gains an optional argument; only the two research write routes pass `MAX_RESEARCH_JSON_REQUEST_BODY_BYTES = 8192` |
| Risk | Smaller notes than the PO asked for | One more constant to audit; still ~3 orders of magnitude below Cloudflare's platform body limit |

R2 is recommended because `readBoundedRequestBytes(source, maxBytes)` is
*already* parameterized (`requestBody.ts:25`) — only `parseJsonBody` hardcodes
the constant — so the change is two lines and remains fully auditable, the
global default for every existing endpoint is untouched, and the PO's UX
limits survive. **Open decision O11 (§11).**

### 8.4 Worst-case serialized UTF-8 byte budget

> **Superseded by §R10.** The 3-byte-per-code-unit argument below is **wrong as
> a universal worst case**: measurement shows an escaped lone surrogate or a
> rejected-class control character costs **6** bytes per code unit, which pushes
> a maximal body to 9,917 bytes — over the proposed 8 KiB endpoint limit. The
> budget also applied the Source URL limit to the raw input rather than to the
> normalized `URL.href`, which can expand by up to 7.67×. §R10 replaces every
> number below with a measured value.

Method: budget **3 bytes per UTF-16 code unit** for free text. Justification:
`JSON.stringify` emits non-ASCII characters literally as UTF-8 and escapes only
`"`, `\`, and control characters. The maximum UTF-8 cost per UTF-16 code unit
is 3 bytes (a BMP character such as U+FFFF); an astral character costs 4 bytes
across *two* code units, i.e. 2 bytes per code unit, so it is cheaper per
budgeted unit. `\uXXXX` escaping would cost 6 bytes per code unit, which is why
§8.2 **rejects control characters** — with only LF permitted (2 bytes as
`\n`), 3 bytes/code unit is a true worst case. `sourceUrl` is ASCII-only by
§8.2, so it costs exactly 1 byte per code unit.

Fixed (non-free-text) part of a persisted review, counted field by field:

| Fragment | Bytes |
| --- | --- |
| `"id":"<36-char uuid>",` | 44 |
| `"reviewedAt":"2026-11-03",` | 26 |
| `"reviewType":"EVENT_DRIVEN",` | 28 |
| `"reportingPeriod":{"fiscalYear":2026,"period":"Q3"},` | 52 |
| `"thesisStatus":"UNDER_OBSERVATION",` | 35 |
| `"reviewFrequency":"SEMI_ANNUALLY",` | 34 |
| `"nextReviewPeriodOverride":{…},` | 61 |
| `"effectivePlannedPeriod":{…},` | 59 |
| `"monitoringFocus":"",` (keys/quotes only) | 21 |
| `"comment":"",` | 13 |
| `"sourceUrl":"",` | 15 |
| `"clientRequestId":"<36>",` | 57 |
| `"createdAt":"2026-11-03T09:41:12.000Z",` | 39 |
| `"updatedAt":"2026-11-03T09:41:12.000Z"` | 38 |
| outer `{}` | 2 |
| **Total fixed** | **524** |

Budgets:

| Artifact | Calculation (R2 limits) | Worst case |
| --- | --- | --- |
| One persisted review | 524 + 250×3 + 1,000×3 + 2,048×1 | **6,322 B (6.2 KiB)** |
| One create request body | fixed minus server-only fields (−140) + `expectedRevision` (~90) + free text | **~6,148 B (6.0 KiB)** |
| One edit request body | same as create | **~6.0 KiB** |
| One summary entry (projection) | keys + 2 periods + enums + date + uuid + count | **~200 B** |
| Summary projection document (1,000 symbols) | 1,000 × 200 B + envelope | **~200 KB** |
| History document (200 reviews) | 200 × 6,322 B + envelope | **~1.26 MiB** (≈5% of the 25 MiB value limit) |
| History page response (`limit=25`) | 25 × 6,322 B + envelope | **~158 KB** |
| Summaries response (1,000 researched symbols) | 1,000 × ~220 B + envelope | **~220 KB** |
| Detail response | current review + summary | **~6.6 KiB** |

Under R1 the review becomes 524 + 600 + 1,500 + 1,024 = **3,648 B**, the create
body ~3,474 B, the history document ~730 KB, and a 25-item page ~91 KB.

Resource conclusions: no artifact approaches the 25 MiB value limit or the
512-byte key limit; request bodies are the only place the existing boundary
needs an explicit decision (§8.3); the largest response (a max-size history
page, ~158 KB) is comparable to the existing composed-Watchlist response for a
large Watchlist and needs no new transport policy.

### 8.5 Content safety

**Proposed.**

| Rule | Detail |
| --- | --- |
| Notes are plain text | Stored verbatim; rendered as text nodes via Svelte's default escaping. `{@html}` is **forbidden** for any research field. No Markdown rendering in V4. |
| Newlines | `comment` preserves LF and is rendered with CSS `white-space: pre-wrap`, never by converting `\n` to `<br>`. |
| Source URL scheme | Only `http:`/`https:` accepted (validated with `new URL()`), so `javascript:`, `data:`, `vbscript:`, and `file:` are rejected at the server boundary. |
| Safe link rendering | `<a href={sourceUrl} target="_blank" rel="noopener noreferrer nofollow">`, with the href re-checked client-side before rendering (defense in depth against a pre-existing bad value). |
| No server-side fetching | The server **never** requests a user-supplied URL — no preview, no favicon, no validation fetch, no unfurling. This closes SSRF entirely, including against Cloudflare's own internal endpoints. |
| No credentials in URLs | A URL with `username`/`password` components is rejected. |

### 8.6 Authentication, isolation, and logging

| Rule | Detail |
| --- | --- |
| Identity | `requireUserId(locals)` only. No `userId` in any path, query, or body — research endpoints add no exception to `ARCHITECTURE.md` §8.3. |
| Isolation | Every key is `user:<userId>:…`, via `kvKeys.ts`, with `assertValidUserId` called in the repository exactly as the two existing repositories do. |
| Ordering | `requireUserId` runs **before** the bounded body read, so an unauthenticated oversized request still gets `401`, not `413` (preserving `ARCHITECTURE.md` §29.3). |
| **Never logged** | review note text (`comment`, `monitoringFocus`), `sourceUrl`, user ID, user email, Access JWT/cookie material, full request/response payloads, full history documents. |
| Safe diagnostics | Only via `DiagnosticLogger`, with bounded context: `symbol` (≤ 20 chars), `reviewType`, `thesisStatus`, `reviewCount`, a `reason` enum, and `describeProviderError`-style bounded error category/message. **Proposed events:** `research_summary_projection_write_failed` (error), `research_summary_projection_repaired` (warn), `research_history_document_invalid` (error, no document contents). |
| Error envelopes | The existing `{ error: { code, message } }` shape with generic messages; no KV key, no internal limit value, no stack trace. |

---

## 9. Frontend architecture and UX

### 9.1 Responsibility decision: a separate `ResearchWorkspace`

**Proposed.** Introduce `ResearchWorkspace` (`src/lib/client/researchWorkspace.svelte.ts`),
a per-page-instance rune-based class, alongside `WatchlistWorkspace`.

| Alternative | Assessment |
| --- | --- |
| Extend `WatchlistWorkspace` | **Rejected.** It already owns 20+ reactive fields across 5 workflows. Adding summaries, detail, history pagination, drawer lifecycle, and save workflows would recreate the monolith TASK-041-044 just dismantled, and would couple research invalidation to valuation invalidation — the opposite of B6. |
| Separate `ResearchWorkspace` (recommended) | Two cohesive objects with no shared mutable state. Independently unit-testable against a fake `ResearchApi`, exactly as `WatchlistWorkspace` is tested against a fake `WatchlistShellApi`. |
| Svelte context / module store | **Rejected.** `ARCHITECTURE.md` §26.17 forbids a module-level singleton; context adds indirection for a single consumer. |
| New state-management library | **Rejected** by the task and by §4.2/§5.1 of `ARCHITECTURE.md`. |

**Proposed layering** (two layers, not three):

```text
+page.svelte
  -> new WatchlistWorkspace()      (existing, unchanged)
  -> new ResearchWorkspace()       (new, same per-instance rule)
  -> owns viewMode: 'valuation' | 'research'

ResearchWorkspace (.svelte.ts)
  -> reactive research state + workflow lifecycle
  -> constructor(api: ResearchApi = defaultResearchApi)

researchApi.ts
  -> HTTP transport only; reuses WatchlistApiError's code/message/status mapping

shared pure modules (fiscalPeriod, researchSchedule, researchSummary, researchValidation)
  -> imported by both server and client; single implementation (§4.3)

presentation components
  -> ResearchDrawer, ResearchPresentation -> ResearchTable | ResearchCards,
     ResearchStatusIndicator, ResearchHistoryList
```

No `researchShell.ts`. `watchlistShell.ts` exists for historical reasons and
the TASK-041 audit (§7.2) assessed it as acceptable-but-not-exemplary; research
workflows are plain request→apply, so a third stateless layer would be
ceremony that `ARCHITECTURE.md` §25 explicitly forbids. Testability is
preserved by constructor injection of `ResearchApi`.

### 9.2 State ownership

| State | Owner | Lifecycle |
| --- | --- | --- |
| `viewMode: 'valuation' \| 'research'` | `+page.svelte` | User choice; Valuation is the default; **not** reset by an active-Watchlist transition, and switching it issues no valuation request |
| `summaries: Map<string, ResearchSummary>` | `ResearchWorkspace` | Loaded per active Watchlist; cleared on Watchlist change; merged on save |
| `summariesStatus`/`summariesError` | `ResearchWorkspace` | One status/error pair, matching the existing convention |
| `openSymbol: string \| undefined` | `ResearchWorkspace` | Which symbol's drawer is open |
| `detail`, `detailStatus`/`detailError` | `ResearchWorkspace` | Per-symbol current review + summary |
| `historyPage`, `historyStatus`/`historyError`, `nextCursor` | `ResearchWorkspace` | Paginated history for `openSymbol` |
| `saveStatus`/`saveError`/`saveWarning` | `ResearchWorkspace` | One pair for both write workflows |
| `researchBusy` | `ResearchWorkspace` (`$derived`) | True while any research request is in flight; gates research controls **only** |
| `statusFilter: Set<ThesisStatus \| 'NOT_ASSESSED'>`, `researchSort` | `ResearchWorkspace` | Overview presentation state; reset on Watchlist change |
| Form draft (`reviewedAt`, `reviewType`, period, thesis, frequency, override, notes, `frequencyTouched`, `dirty`) | `ResearchDrawer.svelte` | Component-local, following the `TargetPriceCell` precedent; survives a failed save because the drawer stays open |
| Table/Card mode for the Overview | `ResearchPresentation.svelte` | Reuses `stockPresentationModeForWidth` and the existing 1120px `matchMedia` pattern — no new breakpoint |

### 9.3 Explicit identity sharing

**Proposed.** `ResearchWorkspace` never reads `WatchlistWorkspace`. Identity is
passed explicitly at every call site in `+page.svelte`:

```ts
research.loadSummaries(workspace.activeWatchlistId)
research.openDrawer(symbol)
research.saveNewReview(symbol, draft)
```

This keeps the two objects independent (no import cycle, no hidden coupling)
and makes staleness checkable, because every request carries the identity it
was issued for.

### 9.4 Stale-response and concurrency rules

> **Superseded by §R12.3.** The single global `requestSeq` below is rejected: one
> counter makes an unrelated history read discard a valid summary or save
> result. §R12.3 replaces it with three independent request generations plus a
> separate save lifecycle. The "research does not join `managementBusy`" rule is
> retained.

**Proposed.** Research does **not** join `managementBusy`. Reasons: research is
read-mostly and must not block valuation mutations (B6), and conversely a
valuation mutation must not block reading research. The busy-flag serialization
that protects valuation is therefore replaced, for research, by an explicit
request-token guard:

```text
ResearchWorkspace holds a monotonically increasing requestSeq.

every async load/save:
  const token = ++requestSeq
  const scope = { watchlistId, symbol }     // captured at issue time
  await …
  if (token !== requestSeq) return                       // superseded
  if (scope.watchlistId !== currentWatchlistId) return    // Watchlist changed
  if (scope.symbol !== openSymbol) return                 // drawer moved on
  apply(result)
```

This is strictly stronger than disabling controls: it guarantees that a slow
response for Watchlist A or symbol X can never land on Watchlist B or symbol Y,
even if the user switches during the request. A single-flight guard on the two
write workflows (`if (saveStatus === 'saving') return`) additionally prevents a
duplicate `POST` and keeps the 1 write/sec/key KV limit unreachable in normal
use.

**Invalidation rules:**

| Event | Research state effect |
| --- | --- |
| Active Watchlist changes (tab switch, create, delete) | `summaries` cleared, `statusFilter`/`researchSort` reset, drawer closed, in-flight responses discarded by the token guard. The reset is invoked from `+page.svelte`'s existing success paths — `WatchlistWorkspace.applyActiveWatchlistTransitionReset()` is **not** modified to know about research. |
| Switch to the Research view for a Watchlist whose summaries are not loaded | Lazy load (1 request) |
| Switch back to Valuation | Nothing is discarded or refetched |
| Successful review save | Merge the returned summary; update detail/history; **`investmentAllocation` untouched** (B6) |
| Failed review save | Draft preserved, drawer stays open, nothing else mutated |
| Valuation mutation (Target Price, add/remove stock, allocation) | Research state untouched, except that removing a stock removes its row from the Overview (membership-scoped presentation) while its research is retained server-side (B4) |

### 9.5 Valuation view (default, must stay dominant)

**Proposed.** The financial table/cards, Target Price, and Savings Amount are
unchanged. The only addition is one compact control **inside the existing
`Actions` column** (`WatchlistTable.svelte:84`, `:135`), beside the remove
button:

```text
Actions cell:  [ R ]  [ 🗑 ]
               ^ research status control
```

| Requirement | How it is met |
| --- | --- |
| No new wide column, no horizontal scrolling | The control goes into an existing column. `col-actions` grows by roughly one button width (~2rem). |
| Breakpoint must be measured, not assumed | `col-actions` widening raises the table's `min-width: 68rem`. The 1120px breakpoint in `watchlistPresentation.ts` must be **re-measured** with the same `scrollWidth`/`clientWidth` method TASK-036 used and updated if it moves. A characterization test should land first (§1.5). |
| Accessible name | `Research: Under observation — AAPL` / `Research: Not assessed — AAPL`, so the status is in the accessible name, not only in color |
| Non-color cue | A short glyph/abbreviation plus the accessible name; status colors are **not** reused from `--color-distance-favorable/-unfavorable`, so thesis status can never be confused with Distance coloring |
| Thesis independent of distance colors | Separate CSS custom properties (`--color-thesis-intact/-observation/-risk`), following the §26.8 token convention |
| Cards | The same component renders in the Card action row (`WatchlistCards.svelte`), reusing the one indicator component so the two presentations cannot drift (the `distanceStateFor()`/`TargetPriceCell` precedent) |
| Loading/absent summaries | Renders as Not assessed; a failed summaries load shows a polite `role="status"` warning and never blocks the Valuation table |

### 9.6 Research detail drawer

**Proposed.** One component, `ResearchDrawer.svelte`, built on the native
`<dialog>` element with `showModal()`.

| Concern | Approach |
| --- | --- |
| Why native `<dialog>` | `ARCHITECTURE.md` §14.3 prefers native platform capabilities. It provides focus trapping, `Escape` to close, background inerting, and focus restore without a library or hand-written focus management. |
| Responsive shape | CSS only: at ≥ 1120px it is a right-anchored side panel (`margin-inline-start: auto; height: 100dvh; width: min(34rem, 100%)`); below that it is full-screen (`inset: 0; width: 100%`). **No** JS breakpoint, no second component. |
| Header | Company name + symbol, then read-only Price, Target Price, and Distance taken from the already-loaded `WatchlistView` stock (B7) and rendered with the existing `formatPriceWithCurrency`/`formatNumber`/`formatSignedPercentage` helpers. No research request returns these values. |
| Field groups | **Investment Thesis** (thesis status, monitoring focus) · **Review Schedule** (review type, review date, fiscal period + year, frequency, automatic next-period preview, manual override) · **Research Notes** (comment, source URL) |
| Actions | Two explicit primary intents — `New fundamental review` and `Edit current review` — plus Save and Cancel. Never one ambiguous "Save" that guesses the intent. |
| Fiscal period controls | Two controls: a `<select>` of the seven labels and a numeric year input bounded to `1900..2100`. Never free text (**binding**). |
| Next-period preview | Derived live from the draft via the shared `nextAutomaticReviewPeriod`, labelled `Automatic: H1 FY2027`, plus an override field labelled `Override`. The preview is advisory; the saved value always comes from the server response. |
| Fiscal timeline | A desirable, purely decorative aid that must read from the same derived preview value — **never** a second scheduling implementation. Deferrable without affecting the feature. |
| Unsaved changes | A `dirty` flag; closing a dirty drawer goes through `window.confirm()` (the §26.2 precedent), and `Escape`/backdrop/Cancel all route through the same single close handler, so close behavior is predictable. |
| Error/busy | Inline `role="alert"` for save errors, `role="status"` for the projection warning, `aria-busy` on the Save button; a failed save never closes the drawer and never discards the draft. |
| Keyboard/focus | Focus moves to the drawer heading on open and returns to the triggering Actions control on close. All controls have visible `<label>`s (not placeholder-only, since this is a form rather than the compact toolbar of §26.11). |

### 9.7 Research Overview

**Proposed.**

```text
[ Valuation | Research ]     role="tablist"-style switch, Valuation default

Research view:
  status filter chips:  Intact (4)  Under observation (2)  At risk (1)  Not assessed (9)
  ResearchPresentation -> ResearchTable (>= 1120px) | ResearchCards (< 1120px)
  columns: Symbol · Name · Last fundamental review · Last reviewed earnings period
           · Thesis · Frequency · Next review period
```

| Concern | Approach |
| --- | --- |
| Scope | Only the **active** Watchlist's symbols. No cross-Watchlist or cross-user aggregation in V4 (**binding**). |
| Company name | Taken from the already-loaded `WatchlistView`, joined client-side by symbol. No provider call, no name duplication in research records. |
| Status counts as filters | Each chip is a toggle button with `aria-pressed`; counts derive from the joined rows, so `Not assessed` is just "no summary entry". Consistent label: **Under observation**, never "Monitor". |
| Sorting | A dedicated pure `researchSort.ts` with its own column set and the same activation/missing-last/stability rules as `watchlistSort.ts` — not an overload of `SORTABLE_STOCK_COLUMNS`, whose eight columns are a documented fixed set (§13.1). |
| Empty/missing states | No Watchlist → the existing empty state. Watchlist with no stocks → "This watchlist is empty." No researched stocks → "No research has been recorded for this watchlist yet." Filter matches nothing → the italic `.filtered-empty` treatment (§26.8). Missing values render as the existing `—` placeholder. |
| Long notes | Not in the Overview; the drawer owns them (**binding**). |
| State preservation across view switches | `viewMode` changes nothing else: filter, sort, allocation, Target Price state, and research state all survive, and no request is issued. |
| Efficient loading | One `GET …/research-summaries` per active Watchlist, lazily on first Research-view activation, then served from `summaries` until the Watchlist changes or a save merges an update. |

### 9.8 History presentation

**Proposed.** `ResearchHistoryList.svelte`, rendered inside the drawer:

* Newest first (descending `reviewOrder`, §5.2), with the current review
  explicitly badged `Current`.
* Each entry shows, as clearly distinct fields: **Reviewed** `2026-11-03`
  (a date) and **Period** `FY 2026` (a fiscal period) — never merged into one
  string, so the two concepts cannot be confused.
* `EARNINGS` and `EVENT_DRIVEN` are distinguished by a text badge plus a
  non-color cue, never by color alone.
* Historical notes, monitoring focus, source link, and
  `effectivePlannedPeriod` ("Planned next: H1 FY2027") are preserved and shown
  verbatim (§5.6).
* "Load more" requests the next page via the opaque cursor; already-loaded
  pages stay in memory.
* Historical entries are read-only in V4 (§3.5), with no delete control.

### 9.9 No calendar-based due indicator

**Binding.** Fiscal periods do not establish earnings publication dates.
Therefore V4 ships **no** "Review due"/"Overdue" state, no notifications, no
earnings-calendar integration, and no report retrieval. Nothing in this design
derives a due date from a calendar quarter, and no provider or FX change is
introduced anywhere.

---

## 10. Test plan, risks, and sequencing

### 10.1 Pure scheduling (`researchSchedule.spec.ts`)

| Case group | Count | Assertion |
| --- | --- | --- |
| **The full matrix** | **21** | Table-driven over all 7 periods × 3 frequencies, asserting the exact §4.2 cell |
| Checkpoint equivalence | 6 | `Q2` ≡ `H1`, and `Q4` ≡ `H2` ≡ `FY`, for each frequency |
| Year-end label | 3 | Checkpoint 4 always yields `FY`, never `Q4`/`H2` — including `Q3` + quarterly |
| Rollover | 3 | Year increments by exactly 1 and resets to the lowest allowed checkpoint |
| No anchor | 3 | `undefined` anchor → `undefined`, for each frequency |
| No frequency | 7 | `undefined` frequency → `undefined`, for each period |
| Fiscal-year bounds | 4 | `1900` anchor works; `2100` anchor requiring rollover → `undefined`; out-of-range → `undefined`; non-integer → `undefined` |
| Purity | 2 | Inputs not mutated; a fresh object returned; identical result across repeated calls |

### 10.2 Domain, history, and summary (`researchSummary.spec.ts`, `researchValidation.spec.ts`)

| Area | Cases |
| --- | --- |
| Current review | Single review; multiple dates; equal `reviewedAt` resolved by `createdAt`; equal both resolved by `id`; total-order stability |
| Earnings anchor | EARNINGS then two EVENT_DRIVEN → anchor unchanged (the §5.1 worked example); EVENT_DRIVEN with a contextual period → anchor **not** advanced; backdated EARNINGS → anchor unchanged; no EARNINGS → anchor `undefined` |
| Effective frequency | Latest declaring review wins; omission preserves the previous value; never declared → `undefined` |
| Override lifecycle | All ten rows T1-T10 of §5.5 |
| Not assessed | No reviews → no summary; derived `NOT_ASSESSED` never persisted |
| Append vs. correction | Append preserves all prior reviews; edit replaces in place, keeps `createdAt`, bumps `updatedAt`, does not change `reviewCount` |
| Correction effects | Each row of §5.7, including a `reviewedAt` edit that demotes the review from current |
| `effectivePlannedPeriod` | Snapshot recorded on write; never an input to the current derivation |
| Validation | Every row of §8.2, including leap years (`2028-02-29` valid, `2027-02-29` invalid), control characters, non-`http(s)` schemes, credentials in URLs, EARNINGS without a period, boundary lengths at limit and limit+1 |
| Date-only safety | A `reviewedAt` round-trip never shifts by a day under a non-UTC `TZ` env (run a case with `TZ=Pacific/Kiritimati` and `TZ=Pacific/Niue`) |

### 10.3 Repository (`CloudflareKvResearchRepository.spec.ts`)

Against a fake `KvNamespaceLike`, as the two existing repository specs do:

* Keys are exactly `user:<userId>:research:<SYMBOL>` and `user:<userId>:research-summaries`.
* User isolation: user A's write is invisible to user B.
* Canonical symbol: `aapl` and `AAPL` resolve to the same key.
* `assertValidUserId` rejects empty/whitespace user IDs before any KV call.
* Missing document → `undefined`/empty, not an error.
* Invalid JSON and invalid shape → `PersistenceError`; unknown extra keys are
  tolerated; an unknown `schemaVersion` is rejected (§6.5).
* Capacity: the limits are rejected at the service layer, and an over-limit
  pre-existing document remains readable (no truncation).
* Bounded reads: a summaries read never reads a history key; a history read
  never reads other symbols' keys (asserted on the fake's call log).

### 10.4 Application service (`ResearchService.spec.ts`)

* Cross-Watchlist sharing: the same symbol in two Watchlists yields one history.
* Removal/re-add retention: `removeSymbol` then `addSymbol` leaves research
  intact (composed with the existing `WatchlistService` in a fake-KV test).
* Write sequence: history written before the projection; a projection failure
  still returns success + warning; a history failure writes nothing.
* Idempotency: a repeated `clientRequestId` appends nothing and returns the
  original review.
* Conflict: a mismatched `expectedRevision` → `ResearchConflictError`.
* Lazy repair: a divergent projection entry is repaired on detail read; a
  matching entry triggers **no** write.
* Non-current `reviewId` edit → `ResearchReviewNotEditableError`.
* **No provider calls**: the service graph is constructed with
  `MarketDataProvider`/`ExchangeRateProvider` test doubles that throw if called.

### 10.5 API (`researchHandlers.spec.ts`, route specs)

* `401` for every route with no `locals.user`, asserted with `platform`
  deliberately `undefined` so it also proves authentication precedes service
  construction (the technique TASK-038/039 specs already use).
* `413` for an oversized body, with `platform` undefined, proving the bounded
  read precedes services, repositories, and providers.
* Malformed bodies, bad enums, bad periods, bad dates, over-length text → `400`
  with the stable envelope.
* `404` for an unknown `reviewId`; `409` for each of the three conflict/limit
  codes.
* `GET …/research-summaries` for another user's Watchlist → `404 WATCHLIST_NOT_FOUND`.
* Research access for a symbol **not** in any Watchlist succeeds (§7.5).
* Pagination: `limit` bounds, cursor validity, stable ordering across pages.
* Error envelope never contains a KV key, a limit value, or a stack trace.
* Existing Valuation route specs must pass unchanged.

### 10.6 Workspace (`researchWorkspace.spec.ts`)

Against a fake `ResearchApi`, no DOM, no `matchMedia`, no `window.confirm`:

* Two independent instances share no state (the per-instance invariant).
* Stale responses: a summaries response for Watchlist A arriving after a switch
  to B is discarded; a detail response for symbol X arriving after the drawer
  moved to Y is discarded.
* View switching issues no valuation request and discards no state.
* A successful save merges the summary and leaves every valuation field —
  especially `investmentAllocation` — untouched.
* A failed save preserves local state and surfaces the error.
* Single-flight: a second save while one is in flight is a no-op.
* `researchBusy` never gates valuation controls and `managementBusy` is not
  extended.

### 10.7 E2E (`tests/e2e/research-*.spec.ts`)

New specs organized by user-facing concern, all mocking `/api/*` at the browser
boundary (no Cloudflare/KV/Yahoo/Frankfurter):

| Spec | Covers |
| --- | --- |
| `research-drawer.spec.ts` | Open from Actions, accessible name, focus moves in and restores out, `Escape` closes, dirty-close confirmation, save success/failure, field groups present |
| `research-overview.spec.ts` | Valuation↔Research switching with Valuation default, columns, status-count filters, sorting, empty states, Table at 1280px and Cards at 375px |
| `research-history.spec.ts` | Chronological order, `Current` badge, EARNINGS vs EVENT_DRIVEN distinction, review date vs fiscal period rendered separately, "Load more" |
| `research-schedule.spec.ts` | Automatic preview updates with frequency/period changes; manual override shown as override; the suggested-vs-chosen frequency rule (§5.5) |
| `research-valuation-integrity.spec.ts` | Existing Valuation workflows unchanged: a research save does not clear the allocation; filter/sort survive view switches; the table still fits at 1120px |

### 10.8 Risks

| # | Risk | Severity | Mitigation |
| --- | --- | --- | --- |
| R1 | Lost update on the same symbol from two tabs (no KV CAS) | Medium | `expectedRevision` best-effort check + explicit `409` UX; documented as best-effort, not a guarantee; DO is the escalation path (O6) |
| R2 | Summary projection diverges from history | Medium | `reviewCount`/`currentReviewId` divergence detection + lazy repair; history is always the source of truth |
| R3 | The Actions-column control pushes the table past 1120px | Medium | Characterization test first (§1.5); re-measure and update the constant rather than assuming |
| R4 | Candidate free-text limits exceed the 4 KiB body limit | High if unaddressed | Explicit decision in §8.3 (O11); never silently weaken the global limit |
| R5 | Worst-case storage exceeds the 1 GB free allowance | Low | Only under implausible all-maximal text; caps in §6.4; realistic projection is 0.2-4% (O9) |
| R6 | Scheduling rules drift between client preview and server | Medium | One shared module imported by both (§4.3); the 21-case matrix test is the single guard |
| R7 | Research creeps into allocation or Target Price | High if it happened | B6 asserted directly in workspace and E2E tests (§10.6, §10.7) |
| R8 | `ResearchWorkspace` accidentally exported as a singleton | High | Same invariant and same test as `WatchlistWorkspace` (§10.6) |
| R9 | Scope creep into due dates/notifications | Medium | §9.9; explicit non-goal |

### 10.9 Revised implementation sequence

Each phase must leave `npm run test`, `test:e2e`, `check`, `lint`, and `build`
green, and each is independently reviewable.

| Task | Scope | Depends on | Acceptance boundary | Tests |
| --- | --- | --- | --- | --- |
| **048** | Research domain + fiscal scheduling: `fiscalPeriod.ts`, `research.ts`, `researchSchedule.ts`, `researchSummary.ts`, `researchValidation.ts` | — | Pure modules only. No KV, no routes, no UI, nothing wired into production paths. | §10.1, §10.2 |
| **049** | Repository + persistence: keys, `ResearchRepository`, `CloudflareKvResearchRepository`, capacity constants, projection document | 048 | Repository + composition-root wiring only. No HTTP surface. | §10.3 |
| **050** | `ResearchService`, validation, DTOs, routes, error/warning codes, body-limit decision | 048, 049 | Complete REST API. No UI. Valuation contracts unchanged. | §10.4, §10.5 |
| **051** | `researchApi.ts`, `ResearchWorkspace`, `ResearchDrawer`, `ResearchStatusIndicator` in Valuation Actions, breakpoint re-measurement | 050 | Research is reachable and writable from the Valuation view. No Research Overview yet; the drawer shows the current review plus a "View history" affordance that is inert until 053. | §10.6, `research-drawer.spec.ts`, `research-valuation-integrity.spec.ts`, breakpoint characterization |
| **052** | Valuation\|Research switching, `ResearchPresentation` → `ResearchTable`/`ResearchCards`, `researchSort.ts`, status-count filters | 051 | Responsive Overview complete. | `research-overview.spec.ts` |
| **053** | `ResearchHistoryList`, pagination wiring, `effectivePlannedPeriod` presentation | 051 (052 optional) | History presentation complete; activates 051's affordance. | `research-history.spec.ts` |

**Refinements to the proposed sequence:**

1. The Valuation research indicator is moved **into 051** (the task list left it
   implicit). It shares the status/label component with the drawer trigger, so
   splitting them would mean building the trigger twice.
2. **051 must re-measure the 1120px breakpoint** and land the characterization
   test from §1.5 *before* changing the Actions column. Flagged because it is
   the only phase that can regress existing responsive behavior.
3. **053 does not depend on 052.** Both depend only on 051, so they can be
   reviewed or reordered independently. If the PO wants history earlier, swap
   them without any other change.
4. No further fragmentation is recommended. In particular, do not split 050
   into "service" and "routes" phases — the routes are ~25 lines each and a
   service with no caller is not independently reviewable.
5. **Blocking dependency on this document:** 048 cannot start until O1-O5 and
   O11 (§11) are resolved, because they change the persisted shape, the
   scheduling contract, and the field limits.

---

## 11. PO decision register

> **Superseded by §R14.** The register below is the Revision 1 state. Every
> entry has since received a baseline direction from the Product Owner; §R14
> records which are now resolved and which still require approval.

| # | Decision | Recommended default | Consequence if the alternative is chosen | Blocks |
| --- | --- | --- | --- | --- |
| **O1** | Is `NOT_ASSESSED` a persistable `thesisStatus`? | **No** — derived UI state only (§3.4) | A fourth enum value in every validator, matrix, filter, and count, plus ambiguity between "no research" and "a review saying not assessed". If the underlying need is "I looked and chose not to assess", prefer a third `reviewType` over a fourth status. | 048 |
| **O2** | Earnings anchor rule: latest by `reviewOrder` (`reviewedAt`, `createdAt`) or highest fiscal period? | **Latest by `reviewOrder`** (§5.2) | "Highest period" makes a deliberately regressive correction impossible to express; `reviewOrder` lets a today-dated older-period review regress the schedule, which the UI should confirm rather than hide. | 048 |
| **O3** | New EARNINGS review: clear the previous override? | **Yes, clear** (T1) | Keeping it means a new earnings assessment never re-derives the plan, and a stale override can persist invisibly for years. | 048 |
| **O4** | EVENT_DRIVEN **with** a frequency change: does an existing override survive? | **No — recalculate; require an explicit re-entry of the override** (T3) | Letting it survive makes a deliberate frequency change invisible in the plan. The UI must show both the automatic result and the surviving override either way. | 048, 051 |
| **O5** | Manual override earlier than the anchor period | **Allow; UI warns** (T9) | Rejecting it server-side removes a legitimate "re-check sooner" workflow. | 048, 051 |
| **O6** | Storage: KV Option 2, or Durable Objects? | **KV Option 2** (§6.2, §6.3) | DO removes the lost-update and divergence risks entirely (R1/R2) at the cost of a new storage primitive, a new binding, and local-dev parity work. Both are €0 at this usage. Not provisioned by this task. | 049 |
| **O6b** | Accept lazy projection repair (1 extra write on divergent detail read)? | **Yes** (§6.6) | Without it, a lost projection entry shows a stale Overview until the next write for that symbol. | 049, 050 |
| **O7** | Historical correction/deletion of non-current reviews | **Deferred; history is immutable in V4** (§3.5) | Allowing it requires an audit/supersession model and a rule for what happens when the anchor itself is deleted. | — (scope) |
| **O8** | Confirm that a client-side **preview** of the scheduling function is acceptable under `ARCHITECTURE.md` §7.3 | **Yes — one shared implementation in `$lib/shared/`, server authoritative** (§4.3) | Forbidding it means the drawer cannot show the next period until after a save round-trip. Note TASK-047 §4 already sanctions it; this entry only records the §7.3 tension explicitly. | 048, 051 |
| **O9** | Capacity caps: `MAX_REVIEWS_PER_SYMBOL = 200`, `MAX_RESEARCHED_SYMBOLS_PER_USER = 1,000` | **As proposed** (§6.4) | Lower caps reduce the (implausible) worst-case storage figure; higher caps approach the 25 MiB per-value limit. | 049 |
| **O10** | Reject a future `reviewedAt`? | **Yes, reject later than the server's current UTC date**; backdating stays allowed (§8.2) | Allowing future dates lets a review silently become "current" before it happens, distorting both the current thesis and history ordering. | 050 |
| **O11** | Free-text limits vs. the 4 KiB body limit | **R2** — keep Monitoring Focus 250 / Comment 1,000 / Source URL 2,048 and add an endpoint-specific `MAX_RESEARCH_JSON_REQUEST_BODY_BYTES = 8192` for the two research write routes; the 4 KiB global default is unchanged (§8.3) | R1 keeps one global limit but cuts the notes to 200/500/1,024. Doing nothing leaves legitimate maximal reviews failing with `413`. | 048, 050 |

Nothing in §5.5, §6, §8.3, or §9 should be treated as approved. **"Done" for
TASK-047 means the analysis is complete, not that these decisions are
resolved.** TASK-048 must not start until O1-O5, O8, and O11 are decided.

---

## 12. Acceptance-criteria trace

| TASK-047 acceptance criterion | Where addressed |
| --- | --- |
| Actual repository architecture inspected; integration points documented | §1 (with file/line references) |
| User + canonical symbol identity and Watchlist-independent retention preserved | §2.1 B1-B4, §6.3, §7.5, §10.4 |
| Research/Valuation independence, no allocation side effects | §2.1 B6, §9.4, §10.6, §10.7 |
| All 7 reporting periods and all 21 scheduling combinations preserved exactly | §4.1, §4.2, §10.1 |
| Event-driven reviews do not advance the earnings anchor | §5.1, §5.4, §10.2 |
| Override lifecycle and edge cases identified for PO approval | §5.5 (T1-T10), §11 O3-O5 |
| Append vs. correction semantics and historical ordering | §3.5, §5.2, §5.7, §11 O2/O7 |
| Persistence alternatives with realistic operation counts, growth, consistency limits | §6.1, §6.2, §6.8 |
| Concrete recommended persistence and API designs, no implementation | §6.3, §7 |
| Worst-case JSON byte budget and resource limits | §8.3, §8.4, §6.4 |
| Security, user isolation, plain-text/source-link rules | §8.5, §8.6 |
| Frontend state ownership, responsive UI, behavior preservation | §9 |
| Test strategy and independently reviewable TASK-048+ plan | §10.1-§10.7, §10.9 |
| No production code or behavior changed | Only this file and a link note in `ARCHITECTURE.md` §35 |
| Approved requirements distinguished from recommendations | The Binding/Current/Proposed/Open labelling, applied throughout |
| Existing checks pass | Recorded in the TASK-047 completion report |

---
---

# Part II — Revision 2 revised proposal (TASK-047 follow-up)

## R0. What changed in Revision 2, and why

| # | Change | Trigger |
| --- | --- | --- |
| C1 | **Earnings anchor is the highest `(fiscalYear, checkpoint)` among EARNINGS reviews**, not the latest by review date. | PO direction (O2 revised). Revision 1's rule let a late-recorded analysis of *older* earnings silently regress the regular plan. |
| C2 | **Storage changes from KV to a SQLite-backed per-user Durable Object.** | An explicit new requirement: *a successfully acknowledged review must never be silently lost, and a stale edit must never overwrite a newer correction undetected.* KV offers no compare-and-swap (Verified, §6.1), so no amount of revision pre-checking closes the gap. |
| C3 | **Projection repair, the `RESEARCH_SUMMARY_REFRESH_FAILED` warning, and two-phase write partial success are deleted.** | With an atomic transaction the failure mode they existed to paper over cannot occur. |
| C4 | **Revision becomes a monotonic per-user mutation counter** plus a per-review row revision. | Revision 1's `{reviewCount, currentReviewId}` is blind to an in-place edit: neither value changes. |
| C5 | **Byte budget is measured, not estimated.** Limits now apply to the *normalized* URL and malformed Unicode is rejected. | The 3-byte-per-code-unit heuristic was unsound (escaped lone surrogates cost 6), and the Source URL limit was applied to raw input that can expand 7.67×. |
| C6 | **Offset pagination replaced by keyset pagination with a revision-bound cursor.** | Offsets duplicate and omit rows when a review is appended or backdated between pages. |
| C7 | **One global request sequence replaced by three independent generations** (summaries / detail / history) plus a separate save lifecycle. | A history read must not be able to discard a valid summary or a completed save. |
| C8 | **Summaries load when valuation rows become available**, not lazily on first Research-view activation. | The status indicator is visible in the Valuation view, so lazy-on-Research-view would leave it permanently unknown. |
| C9 | **No inert "View history" control.** | Revision 1's TASK-051 boundary proposed shipping a non-functional button. |

Everything not listed above is carried forward from Part I unchanged — in
particular §1 (integration points), §2 (binding product decisions), §4 (the
checkpoint model and the full 21-case matrix), and §8.5 (content safety).

---

## R1. Resolved baseline directions

**Binding.** The follow-up supplies these directions. They supersede any
conflicting Revision 1 recommendation.

| ID | Direction | Revision 1 recommended | Outcome |
| --- | --- | --- | --- |
| O1 | Persist only `INTACT`, `UNDER_OBSERVATION`, `AT_RISK`. `NOT_ASSESSED` is derived **only after a successful authoritative read confirms no reviews exist**. No fabricated reviews. | Same, minus the read-confirmation clause | **Confirmed + tightened.** The new clause creates a third read state — see §R12.2. |
| O2 | Anchor = highest fiscal year and checkpoint among EARNINGS reviews, regardless of review date. | Latest by review order | **Changed.** §R3. |
| O3-O5 | Override lifecycle as specified in the follow-up §1. | Broadly the same, but scoped to "a new review" rather than "a new *current* review" | **Changed in scope.** §R4. |
| O7 | Append + edit-current only; historical entries immutable; no deletion; snapshots preserved and never rewritten. | Same, snapshot semantics incomplete | **Confirmed + completed.** §R5. |
| O8 | One client-safe pure implementation; separate domain types from storage/transport metadata; shared modules import nothing server-only; summary signature must take the symbol. | Signature took `reviews` only | **Changed.** §R2. |
| O9 | 200 reviews/symbol, 1,000 symbols/user, page default 20 max 25, enforced atomically against authoritative storage. | Same limits, enforced against a possibly-stale projection | **Confirmed + enforcement corrected.** §R9. |
| O10 | Date-only `YYYY-MM-DD`; backdating allowed; future rejected; needs a precise timezone policy. | Rejected `> todayUTC` | **Refined.** §R6. |
| O11 | Monitoring Focus 250, Comment 1,000, Source URL 2,048, research bodies 8 KiB, all other endpoints stay 4 KiB. | Proposed the same as the recommended option | **Confirmed, conditional.** The 8 KiB limit only holds if malformed Unicode and control characters are rejected — §R10. |
| O6/O6b | **Open.** Reassess persistence against the no-silent-lost-update requirement. | KV + projection | **Changed.** §R7. |

---

## R2. Domain, storage, and transport type split (O8)

**Proposed.** Three layers of type, so no shared pure module ever needs a
storage or transport concept:

```ts
// src/lib/shared/research.ts  — pure domain, no storage/transport metadata
export interface ResearchReviewCore {
  readonly reviewedAt: ReviewDate;                   // 'YYYY-MM-DD'
  readonly reviewType: ReviewType;
  readonly reportingPeriod?: FiscalPeriod;           // required iff EARNINGS
  readonly thesisStatus: ThesisStatus;
  readonly reviewFrequency?: ReviewFrequency;
  readonly nextReviewPeriodOverride?: FiscalPeriod;
  readonly monitoringFocus?: string;
  readonly comment?: string;
  readonly sourceUrl?: string;
}

/** The minimum a pure function needs to establish a deterministic total order. */
export interface IdentifiedResearchReview extends ResearchReviewCore {
  readonly id: string;
  readonly createdAt: string;                        // ISO-8601 UTC instant
}
```

```ts
// src/lib/server/research/StoredResearchReview.ts — server only
export interface StoredResearchReview extends IdentifiedResearchReview {
  readonly revision: number;                 // mutation version of this row
  readonly effectivePlannedPeriod?: FiscalPeriod;    // snapshot (§R5)
  readonly clientRequestId?: string;
  readonly lastRequestId?: string;
  readonly lastRequestHash?: string;
  readonly updatedAt: string;
  readonly seq: number;                      // per-object insert order
}
```

Corrected pure signatures (O8):

```ts
// src/lib/shared/researchSchedule.ts
export function checkpointOf(period: FiscalPeriodLabel): 1 | 2 | 3 | 4;
export function nextAutomaticReviewPeriod(
  anchor: FiscalPeriod | undefined,
  frequency: ReviewFrequency | undefined
): FiscalPeriod | undefined;

// src/lib/shared/researchSummary.ts
export function selectCurrentReview<T extends IdentifiedResearchReview>(
  reviews: readonly T[]
): T | undefined;

export function selectEarningsAnchor<T extends IdentifiedResearchReview>(
  reviews: readonly T[]
): T | undefined;

export function effectiveReviewFrequency(
  reviews: readonly IdentifiedResearchReview[]
): ReviewFrequency | undefined;

/** `symbol` is an explicit parameter — it is deliberately absent from the review types. */
export function deriveResearchSummary(
  symbol: string,
  reviews: readonly IdentifiedResearchReview[]
): ResearchSummary | undefined;
```

> **Superseded by TASK-048 (§R16.2).** The sentence below that adds
> `revision: number` to `ResearchSummary` no longer applies: the implemented
> `ResearchSummary` is pure and carries **no** revision. A
> `VersionedResearchSummary` belongs to the later storage/transport boundary.

`ResearchSummary` keeps the Revision 1 shape (§5.4) with `revision: number`
added and `reviewCount` retained. **Rule:** nothing under `src/lib/shared/`
imports from `src/lib/server/`, and the shared modules are importable by the
browser, the SvelteKit Worker, **and** the Durable Object Worker — which is how
one scheduling implementation serves all three.

---

## R3. Earnings anchor, corrected (O2)

### R3.1 The two selections are now independent

| Concept | Selection rule | Changed? |
| --- | --- | --- |
| **Current review** (and therefore current thesis, current override) | Maximal under `(reviewedAt DESC, createdAt DESC, id DESC)` | No — unchanged from §5.2 |
| **Earnings anchor** | Among reviews with `reviewType = 'EARNINGS'` and a `reportingPeriod`: maximal under `(fiscalYear DESC, checkpointOf(period) DESC)`; ties broken by `(reviewedAt DESC, createdAt DESC, id DESC)` purely to decide **which stored label to report** | **Yes** |

**Binding rules preserved:** the stored period label is never rewritten
(`Q4` stays `Q4`), EVENT_DRIVEN contextual periods never enter anchor
selection, and scheduling consumes only the anchor's `(fiscalYear, checkpoint)`
— so the 21-case matrix in §4.2 is untouched and remains authoritative.

### R3.2 Worked examples

**(a) The PO's example — a later analysis of older earnings.**

```text
EARNINGS  Q3 FY2026   reviewedAt 2026-11-24
EARNINGS  Q1 FY2026   reviewedAt 2026-12-02      <- current review

current thesis   = from the 2026-12-02 review
anchor candidates= (2026, cp3) from Q3 ; (2026, cp1) from Q1
anchor           = Q3 FY2026                      (highest year+checkpoint)
next (quarterly) = FY2026                         (matrix row "Q3", quarterly)
```

Under Revision 1's rejected rule the anchor would have regressed to `Q1 FY2026`
and the quarterly plan would have become `Q2 FY2026` — a silent backwards step.

**(b) Equivalent checkpoints, different labels.**

```text
EARNINGS  Q4 FY2026   reviewedAt 2027-02-01
EARNINGS  FY2026      reviewedAt 2027-03-01

both map to (2026, cp4) -> tie broken by review order -> anchor label "FY 2026"
reported anchor  = FY 2026   (the stored label of the winning row, never rewritten)
schedule         = identical either way, because only cp4 feeds the matrix
```

**(c) The anchor can never regress.** Appending an EARNINGS review whose
`(fiscalYear, checkpoint)` is lower than the current anchor changes the current
thesis (if it becomes current) but leaves the anchor and the automatic plan
untouched.

**(d) A backdated append *can* advance the anchor.** This is the case the
follow-up asks to explain explicitly:

```text
existing:  EARNINGS Q1 FY2026  reviewedAt 2026-05-10   <- current, anchor
append:    EARNINGS Q3 FY2026  reviewedAt 2026-02-01   <- backdated; NOT current

current review   : unchanged (2026-05-10 is still the greatest reviewedAt)
current thesis   : unchanged
current override : unchanged  (it lives on the current review — §R4)
anchor           : advances Q1 FY2026 -> Q3 FY2026     (highest year+checkpoint)

=> if the live plan is AUTOMATIC: it recomputes from Q3 FY2026
   (quarterly: Q2 FY2026 -> FY2026)
=> if the live plan is an OVERRIDE: the plan is unchanged, because an override
   on the current review always wins over the automatic result
```

So a backdated append is never able to reset the override or change the thesis,
yet it *is* able to move the automatic plan forward — which is correct, because
the anchor is a statement about which earnings have been assessed, not about
when the assessment was typed in.

**(e) A correction of the current review may legitimately move the anchor.**
Editing the current review's `reviewType` from `EARNINGS` to `EVENT_DRIVEN`, or
changing its `reportingPeriod`, re-derives the anchor from the remaining valid
history — possibly lowering it. This is intended (the user is correcting the
underlying evidence), and the drawer must show the resulting anchor and plan
**before** saving (§R12.5).

---

## R4. Override lifecycle (O3-O5)

### R4.1 Where the override lives

**Proposed, unchanged from Revision 1 and still the key simplification:** the
override is a field **on a review**, and only the **current** review's override
is consulted. Every rule below follows from that plus the append/edit
distinction.

```text
nextReviewPeriod       = currentReview.nextReviewPeriodOverride
                      ?? nextAutomaticReviewPeriod(anchor, effectiveFrequency)
nextReviewPeriodSource = override ? 'override' : (automatic ? 'automatic' : undefined)
```

### R4.2 Transition matrix (rescoped)

The decisive correction over Revision 1: each rule applies to a **new current**
review. A backdated append that does not become current carries no lifecycle
effect at all.

| # | Situation | Behaviour | Resulting plan |
| --- | --- | --- | --- |
| T1 | New **current EARNINGS** review, override field absent | Previous override is **not** inherited | `automatic` from the authoritative anchor (which may be an *older* review — §R3.2a) |
| T2 | New **current EVENT_DRIVEN** review, effective frequency **unchanged**, override field absent | Previous effective override **is** inherited (copied onto the new review inside the write transaction) | the inherited override |
| T3 | New **current EVENT_DRIVEN** review, effective frequency **changed**, override field absent | Override **cleared**. The drawer must display the previous override *and* the newly calculated automatic result, and allow explicit re-entry before saving | `automatic` from the unchanged anchor |
| T4 | **Edit current review**, override field `null` | Explicit reset | `automatic`, or **no plan** if there is no anchor |
| T5 | **Edit current review**, override field present | Replaces the override | the new override |
| T6 | **Edit current review** changing frequency and/or thesis, override field present and unchanged | Override **survives** | the surviving override |
| T7 | **Backdated append that does not become current** (any type) | No lifecycle effect: override, thesis, and effective frequency are all read from the still-unchanged current review. May still advance the anchor (§R3.2d) | unchanged if override; recomputed if automatic |
| T8 | No anchor, or no effective frequency | No automatic plan. A manual override is still permitted and becomes the entire plan | the override, or nothing |
| T9 | Override at the **same** checkpoint as automatic (e.g. automatic `FY2026`, override `Q4 FY2026`) | Permitted, stored verbatim, reported as `source: 'override'`. Explicitly **not** rejected — this is the FY-follow-up-after-Q4-only case | the override |
| T10 | Override at an **earlier** checkpoint than the automatic result | Permitted; the drawer warns before saving | the override |
| T11 | Override outside `1900..2100` | `400 INVALID_REQUEST` | unchanged |

### R4.3 Three-state field semantics

> **`reviewFrequency` rows superseded by TASK-048 (§R16.1).** The "falls back
> to the most recent earlier review that declared one" rule, `null` meaning the
> same as absent, and the dynamic lookup in §5.3 are replaced by *resolved
> frequency stored on each review*; explicit `null` now **clears** the
> frequency. The `nextReviewPeriodOverride` row is unchanged. T7 of §R4.2 as
> originally worded (a frequency lookup) is likewise replaced; see §R16.1.

**Proposed.** Two fields are genuinely three-state. Their encoding differs
between create and edit, deliberately:

| Field | `POST` (create) | `PUT` (edit current) |
| --- | --- | --- |
| `nextReviewPeriodOverride` | absent → apply T1/T2/T3 · `null` → explicit clear · object → explicit set | **must be present**: `null` → clear (T4) · object → set (T5). Absent → `400 INVALID_REQUEST` |
| `reviewFrequency` | absent → this review declares no frequency, so the effective frequency falls back to the most recent earlier review that declared one · `null` → same as absent · value → set | **must be present**: `null` → this review declares no frequency · value → set. Absent → `400 INVALID_REQUEST` |

Rationale for the asymmetry: `POST` legitimately means "I am not stating
anything about the plan, apply the default rule", whereas `PUT` is a
full-representation correction of one specific review, where an absent field
would be indistinguishable from an incompletely-implemented client silently
wiping a deliberate choice. Requiring explicit presence on `PUT` makes
accidental clearing impossible. This is the "do not silently drop" rule of the
follow-up §4 applied at the request boundary.

### R4.4 Frequency suggestion rule

**Binding** (unchanged): Intact → Annually, Under observation → Semi-annually,
At risk → Quarterly; suggestions never silently overwrite a deliberate
selection.

**Proposed, extended for the opening case** the follow-up calls out: the
drawer's `frequencyTouched` flag is initialised to **`true` when opening an
existing review that already declares a frequency**, and to `false` only for a
genuinely new review form with no declared frequency. Consequence: opening an
existing `AT_RISK` review that deliberately declares `ANNUALLY` and changing
the thesis to `INTACT` leaves `ANNUALLY` alone, because the stored frequency is
itself evidence of a deliberate past choice. `frequencyTouched` remains pure
draft state: never persisted, never transmitted.

---

## R5. History and snapshot semantics (O7)

**Binding:** append + edit-current only; historical entries immutable; no
deletion; snapshots preserved; current planning derives from current rules.

**Proposed — the precise snapshot rule** the follow-up asks for:

> `effectivePlannedPeriod` on review *R* records **the plan that was in force
> immediately after the mutation that created or last corrected *R***.

| Event | Effect on snapshots |
| --- | --- |
| Append (becomes current) | The new review's snapshot = the plan derived immediately after the append. No other snapshot changes. |
| **Backdated append (does not become current)** | The new review's snapshot = the plan in force immediately after the append — which is derived from the *current* review, not from the backdated one. It reads as "after I recorded this, the plan was X", which is the honest statement. No other snapshot changes. |
| **Edit current review** | That review's snapshot is **recomputed** to the plan in force after the correction, because the correction replaces the decision that the snapshot documents. No other snapshot changes. |
| Any mutation | **No older snapshot is ever rewritten.** |

Two separations that follow, and that the UI must respect:

* **Snapshots are a record, never an input.** `nextAutomaticReviewPeriod` is
  always evaluated from the current history under current rules. A future
  change to the scheduling rules therefore changes the live plan but rewrites
  no history.
* **The UI labels them as a record**: "Plan after this entry: H1 FY2027" in the
  history list, never "Next review" (which is reserved for the live plan).

---

## R6. Date-only and timezone policy (O10)

**Binding:** `reviewedAt` is a real calendar `YYYY-MM-DD`, stored and
transported as a string with no timezone conversion; backdating allowed; future
reviews rejected; fiscal years 1900-2100; rollover past 2100 produces no
automatic period.

**The problem the follow-up identifies.** Revision 1 rejected
`reviewedAt > todayUTC`. The maximum real UTC offset is **UTC+14**
(Pacific/Kiritimati), so a user there at 10:00 local on the 3rd is at 20:00 UTC
on the **2nd** — their legitimate "today" would be rejected.

### R6.1 Options

| Option | Mechanism | Precision | Trust | Cost |
| --- | --- | --- | --- | --- |
| **A** Explicit user timezone | A persisted per-user IANA zone; validate against that zone's current date | Exact | The zone is still client-supplied at first entry, and can be set to a forward zone | A new user-settings concept, new persistence, new UI, new migration question |
| **B** Documented UTC convention | Reject `> todayUTC` | Exact only for UTC±0 | None needed | Rejects legitimate entries for roughly half the world for part of each day |
| **C** Bounded tolerance (**recommended**) | Reject `> todayUTC + 1 day` | ±1 day | None — server clock only | One constant, one comparison, fully testable |
| **D** Client-declared offset | Client sends its UTC offset; server validates it is within ±14h and derives the local date | Exact if honest | **Trusts client time**, which can be spoofed to permit a future date | Extra field, extra validation, same worst case as C |

### R6.2 Recommended policy

```text
reviewedAt is rejected when  reviewedAt > utcDatePlusOneDay(serverNow)
```

* The server clock is the only clock consulted. No client-supplied time, no
  inference of timezone from IP/location, no `Intl` guess.
* Because no real zone is more than +14:00 from UTC, a local calendar date can
  exceed the UTC date by at most one day. Option C therefore **never rejects a
  legitimate local today**.
* The cost is bounded and documented: a user can deliberately record a date up
  to one day in the future. That is strictly preferable to rejecting real
  entries, and it cannot be escalated — two days ahead is always rejected.
* The clock lives in the application service, never in the pure validator, so
  every pure function stays deterministic and `Date.now()`-free.
* The drawer's `<input type="date">` defaults to the browser's local today,
  which is always inside the tolerance, so the common path never trips it.

**Open (O10b, §R14):** whether the ±1 day tolerance is acceptable, or whether
the PO prefers Option A's exactness at the cost of a user-settings concept.

### R6.3 Boundary cases to test

| Case | Expectation |
| --- | --- |
| `2028-02-29` | Valid (leap year) |
| `2027-02-29`, `2027-04-31`, `2027-13-01`, `2027-00-10` | `400` |
| `2026-1-5`, `26-01-05`, `2026-01-05T00:00:00Z` | `400` (shape) |
| Server at `2026-12-02T23:59:59Z`, `reviewedAt = 2026-12-03` | Accepted (tolerance) |
| Server at `2026-12-02T00:00:01Z`, `reviewedAt = 2026-12-04` | `400` |
| `1899-12-31` / `2101-01-01` | `400` (bounds) |
| Round-trip under `TZ=Pacific/Kiritimati` and `TZ=Pacific/Niue` | Stored string identical; no day shift |

---

## R7. Persistence decision (O6/O6b)

### R7.1 The requirement that changes the answer

**Binding.**

> A successfully acknowledged Research Review must not be silently lost through
> a concurrent create or edit. A stale edit must not overwrite a newer accepted
> correction without detection. UI single-flight guards, eventual consistency,
> revision pre-checks and retry IDs alone do not provide this guarantee.

This is a *correctness* requirement, not a performance one, and Revision 1's
own analysis already concedes KV cannot meet it: **Verified** (Cloudflare,
2026-12-02) — "KV is not ideal for applications where you need support for
atomic operations or where values must be read and written in a single
transaction", and Cloudflare's own recommendation for write-after-write
consistency is Durable Objects.

A revision pre-check on KV is read-then-write with no atomicity between the
two steps, so two writers that both read before either writes both pass the
check and the second silently wins. No KV feature closes that window.

### R7.2 Options re-evaluated against R7.1

| | **1. KV history + projection** (Rev 1) | **2. Per-user SQLite DO** (recommended) | **3. Per-symbol DO** | **4. D1** |
| --- | --- | --- | --- | --- |
| No silent lost update | **Fails.** Read-modify-write with no CAS | **Meets.** Single-threaded object + `transactionSync` | **Meets** per symbol | **Meets** via `UPDATE … WHERE revision = ?` / `batch()` |
| Stale edit detected | Best-effort only | **Guaranteed** (revision checked and bumped in one transaction) | Guaranteed | Guaranteed |
| Authoritative user-wide capacity (1,000 symbols) | Only against a possibly-stale projection | **Exact** (`COUNT(*)` in the transaction) | **Cannot** — no object sees the whole user without a coordinator | Exact |
| Overview read cost | 2 KV reads | **1 DO request, ≤1,000 summary rows** | **Up to 1,000 DO requests** → ~100 page loads/day on the account-wide 100k/day limit. Disqualifying | 1 query |
| History pagination | Whole document per page | Index-backed keyset, ≤25 rows | Index-backed | Index-backed |
| Partial-field rewrite safety | Whole-document rewrite can drop unknown newer fields | **Column-level `UPDATE`** cannot | Same | Same |
| Projection divergence | Real; needs repair machinery | **Impossible** (same transaction) | n/a | Impossible |
| Backup / recovery | **None** for KV | **PITR, 30 days** (Verified) | PITR | Time Travel |
| Architectural fit | Reuses the only existing primitive | New primitive; SQL enters the project | New primitive | New primitive **and** a relational DBMS service, which `ARCHITECTURE.md` §4.2 excludes |
| Free-plan eligible | Yes | Yes (SQLite backend only) | Yes | Yes |
| Operational complexity | Lowest | **Moderate**: a second Worker script, a migration tag, two dev processes | Moderate | Higher: schema migrations as a deployment artifact |

**Recommendation: Option 2 — one SQLite-backed Durable Object per authenticated
user, holding all of that user's research.**

Option 3 is rejected on the same read-fan-out argument that disqualified
Revision 1's KV Option 1, plus its inability to enforce a user-wide symbol cap
authoritatively. Option 4 is technically capable and must not be dismissed as
incapable — it is excluded by an *accepted architectural constraint* (no
relational DBMS) and by schema-migration overhead, which is a PO decision, not
a technical verdict.

**Honest tension to resolve (O6c, §R14).** `ARCHITECTURE.md` §4.2 says "no
relational DBMS". A SQLite database embedded in a Durable Object *is* SQL, so
adopting Option 2 means the project starts running SQL — while still adding no
separate database service to operate, no connection management, and no external
schema deployment. Whether that honours §4.2's intent is the PO's call, and
Option 2 must not be treated as approved until it is answered.

### R7.3 Recommended design — per-user SQLite Durable Object

**Object identity.**

```ts
const id = env.RESEARCH_STORE.idFromName(userId);   // userId from requireUserId() only
const stub = env.RESEARCH_STORE.get(id);
```

* `idFromName` is deterministic, so the same user always reaches the same
  object with no mapping table and no extra storage.
* `userId` is the verified Access `sub` (`ARCHITECTURE.md` §8.2), never a
  client-supplied value; `assertValidUserId` runs first, as in the existing
  repositories.
* Isolation is structural: one user's research lives in a different object from
  every other user's, so a cross-user read is not merely forbidden, it has no
  code path.

**Schema** (created once per object, `CREATE TABLE IF NOT EXISTS` inside
`ctx.blockConcurrencyWhile` in the constructor so no request can observe a
half-migrated database):

```sql
CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);  -- 'schema_version' = '1', 'revision' = monotonic counter, initial '0'

CREATE TABLE IF NOT EXISTS review (
  id                  TEXT PRIMARY KEY,
  symbol              TEXT NOT NULL,
  reviewed_at         TEXT NOT NULL,      -- 'YYYY-MM-DD', compared lexicographically
  review_type         TEXT NOT NULL,      -- 'EARNINGS' | 'EVENT_DRIVEN'
  period_label        TEXT,               -- stored verbatim; never rewritten
  period_fiscal_year  INTEGER,
  period_checkpoint   INTEGER,            -- derived from period_label on write
  thesis_status       TEXT NOT NULL,
  review_frequency    TEXT,
  override_label      TEXT,
  override_year       INTEGER,
  planned_label       TEXT,               -- effectivePlannedPeriod snapshot
  planned_year        INTEGER,
  monitoring_focus    TEXT,
  comment             TEXT,
  source_url          TEXT,
  created_at          TEXT NOT NULL,      -- ISO-8601 UTC, immutable
  updated_at          TEXT NOT NULL,
  seq                 INTEGER NOT NULL,   -- per-object insert order
  revision            INTEGER NOT NULL,   -- mutation version of this row
  client_request_id   TEXT,               -- create idempotency key
  last_request_id     TEXT,               -- most recent accepted mutation key
  last_request_hash   TEXT                -- canonical payload hash of that mutation
);

CREATE UNIQUE INDEX IF NOT EXISTS review_client_request
  ON review (client_request_id) WHERE client_request_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS review_symbol_order
  ON review (symbol, reviewed_at DESC, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS review_symbol_anchor
  ON review (symbol, review_type, period_fiscal_year DESC, period_checkpoint DESC);

CREATE INDEX IF NOT EXISTS review_symbol_frequency
  ON review (symbol, reviewed_at DESC, created_at DESC) WHERE review_frequency IS NOT NULL;

CREATE TABLE IF NOT EXISTS symbol_summary (
  symbol              TEXT PRIMARY KEY,
  revision            INTEGER NOT NULL,
  review_count        INTEGER NOT NULL,
  current_review_id   TEXT NOT NULL,
  thesis_status       TEXT NOT NULL,
  review_frequency    TEXT,
  last_reviewed_at    TEXT NOT NULL,
  anchor_label        TEXT,
  anchor_year         INTEGER,
  next_label          TEXT,
  next_year           INTEGER,
  next_source         TEXT                -- 'automatic' | 'override' | NULL
);
```

Column-count check: `review` has 23 columns, well inside the **Verified** limit
of 100 columns per table. Every free-text value is far inside the 8 MB
string/row limit (§R10).

`period_checkpoint` is stored because it is the anchor's sort key; it is derived
from `period_label` by the shared `checkpointOf()` at write time, so SQL never
reimplements the mapping and the stored label stays authoritative.

### R7.4 Summary: direct query or maintained table?

**Proposed: a transactionally maintained `symbol_summary` table.** The decisive
arguments:

1. **The 100-bound-parameter limit is real** (Verified). A 1,000-symbol
   Watchlist cannot be filtered with `WHERE symbol IN (?, …×1000)`. The design
   therefore reads **all** of the user's summary rows (bounded by the 1,000
   symbol cap) in one unparameterised query and intersects with the Watchlist's
   symbols in the Worker. No chunking, no 10 round-trips.
2. **Rows read stay independent of history depth.** One row per researched
   symbol (≤1,000) regardless of whether each symbol has 1 or 200 reviews.
   Deriving the overview from `review` directly would scan far more rows as
   history grows.
3. **It is not the KV projection problem.** The summary row is written in the
   *same* `transactionSync` as the review row. There is no window in which they
   can disagree, so there is **no divergence, no detection, no repair, and no
   partial-success warning** — all of that machinery is deleted (§R7.6).

Maintenance is a full recompute of the affected symbol's row, inside the
transaction, from four index-backed `LIMIT 1`/`COUNT` queries:

```sql
-- current review (index review_symbol_order)
SELECT * FROM review WHERE symbol = ?
 ORDER BY reviewed_at DESC, created_at DESC, id DESC LIMIT 1;

-- earnings anchor (index review_symbol_anchor) — highest year+checkpoint (§R3)
SELECT period_label, period_fiscal_year FROM review
 WHERE symbol = ? AND review_type = 'EARNINGS' AND period_fiscal_year IS NOT NULL
 ORDER BY period_fiscal_year DESC, period_checkpoint DESC,
          reviewed_at DESC, created_at DESC, id DESC LIMIT 1;

-- effective frequency (index review_symbol_frequency)
SELECT review_frequency FROM review
 WHERE symbol = ? AND review_frequency IS NOT NULL
 ORDER BY reviewed_at DESC, created_at DESC, id DESC LIMIT 1;

-- authoritative count for capacity and reviewCount
SELECT COUNT(*) AS n FROM review WHERE symbol = ?;
```

`nextAutomaticReviewPeriod()` is then applied **in TypeScript inside the
transaction callback**, using the shared pure module. The 21-case matrix is
never expressed in SQL.

### R7.5 RPC boundary, dependency direction, error mapping

```text
researchHandlers / routes            (HTTP)
  -> ResearchService                 (use cases, validation, clock, hashing)
       -> ResearchRepository         (interface, server-side)
            -> DurableObjectResearchRepository   (infrastructure)
                 -> stub.appendReview(...) / editReview(...) / readSummaries(...)
                      ====== RPC boundary ======
                      -> ResearchStore extends DurableObject   (separate Worker)
                           -> src/lib/shared/*  (pure: checkpointOf, schedule, summary)
```

* Dependency direction never inverts: the DO depends only on pure shared
  modules; the application depends on the repository interface; only the
  infrastructure class knows a Durable Object exists.
* RPC is available because `compatibility_date` is `2026-09-03`, comfortably
  past the `2024-04-03` threshold for Durable Object RPC.
* **Errors do not cross the RPC boundary as exceptions.** Error serialization
  across RPC is not something this design should depend on, so every method
  returns a discriminated result and the repository translates it:

```ts
type ResearchStoreResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly code: ResearchStoreErrorCode };

type ResearchStoreErrorCode =
  | 'REVISION_CONFLICT'       -> ResearchConflictError          -> 409 RESEARCH_CONFLICT
  | 'REVIEW_NOT_FOUND'        -> ResearchReviewNotFoundError    -> 404 RESEARCH_REVIEW_NOT_FOUND
  | 'REVIEW_NOT_CURRENT'      -> ResearchReviewNotEditableError -> 409 RESEARCH_REVIEW_NOT_EDITABLE
  | 'HISTORY_LIMIT_REACHED'   -> ResearchHistoryLimitError      -> 409 RESEARCH_HISTORY_LIMIT_REACHED
  | 'SYMBOL_LIMIT_REACHED'    -> ResearchSymbolLimitError       -> 409 RESEARCH_SYMBOL_LIMIT_REACHED
  | 'RETRY_KEY_REUSED'        -> ResearchRetryKeyReuseError     -> 409 RESEARCH_RETRY_KEY_REUSED
  | 'INVALID_CURSOR'          -> InvalidRequestError            -> 400 INVALID_REQUEST
```

A genuine infrastructure failure (object unreachable, storage error) surfaces as
a thrown error from the stub and is mapped to the **existing**
`PERSISTENCE_ERROR` (500) — the research feature introduces no new
infrastructure error code, and no storage detail, key, or SQL text ever reaches
the client (§R10.5).

### R7.6 What Revision 1 machinery is deleted

| Deleted | Why it no longer exists |
| --- | --- |
| `user:<userId>:research:<symbol>` and `user:<userId>:research-summaries` KV keys | Replaced by the DO. **The existing `watchlists` and `target-prices` KV repositories are untouched, and no existing data is migrated.** |
| Two-phase write (history then projection) | One atomic transaction |
| `RESEARCH_SUMMARY_REFRESH_FAILED` warning | The partial-success state it reported cannot occur |
| Lazy projection repair, divergence detection, O6b | No divergence is possible |
| `{reviewCount, currentReviewId}` as the revision | Replaced by a monotonic counter (§R8) |
| "Write returns success with a warning when the projection write fails" | A failed transaction writes nothing and returns an error |

**O6b is therefore resolved by removal, not by decision.**

### R7.7 SvelteKit / Worker integration — verified findings and what remains open

This is the highest-risk part of the recommendation, so the evidence is
separated into what was confirmed by inspection and what was not.

**Verified by code inspection (installed versions):**

| Finding | Evidence |
| --- | --- |
| `@sveltejs/adapter-cloudflare` **7.2.9**, `@sveltejs/kit` **2.70.3**, `wrangler` **4.128.0**, `vite` **8.2.2**, generated runtime types from `workerd@1.20260831.1` | `node_modules/*/package.json`, `worker-configuration.d.ts` header |
| The generated Worker exports **only** `default` | `node_modules/@sveltejs/adapter-cloudflare/files/worker.js` ends with `export { worker_default as default }` |
| The adapter **overwrites** the file at `wrangler.jsonc`'s `main` on every build | `index.js`: `if (wrangler_config.main) { worker_dest = wrangler_config.main; }` then `builder.copy(files/worker.js, worker_dest, …)`. A hand-written entry placed at `main` would be destroyed by `npm run build`. |
| There is no adapter option to add Worker exports | `AdapterOptions` in `index.d.ts` exposes only `config`, `fallback`, `routes`, `platformProxy` |
| The project has no `svelte.config.js`; the adapter is configured inside `vite.config.ts` | `vite.config.ts` |

**Verified against official Cloudflare / SvelteKit documentation (2026-12-02):**

| Finding | Source |
| --- | --- |
| "Durable Objects and Workflows, which require custom classes to be exported from your worker, are **not currently supported**." | SvelteKit `adapter-cloudflare` docs |
| `durable_objects.bindings[].script_name` = "The name of the Worker where the Durable Object is defined, if it is external to this Worker"; usable in local and remote development; local development requires running the external Worker in a separate process | Wrangler configuration docs |
| `getPlatformProxy` supports Durable Object bindings, and "To use a Durable Object binding with `getPlatformProxy`, **always specify a `script_name`**"; the class must be declared in another Worker | Wrangler API docs |
| `migrations: [{ new_sqlite_classes: [...] }]` selects the SQLite backend | Wrangler configuration docs |
| `ctx.storage.transactionSync(callback)` wraps synchronous SQL in a transaction; storage methods are "atomic and isolated from all other storage operations" | Durable Objects Storage API docs |
| PITR restores to any point in the past **30 days** | Durable Objects Storage API docs |

**The two constraints converge rather than conflict.** The adapter *cannot*
export a DO class, and `getPlatformProxy` *requires* the class to live in
another Worker. The only shape either tool supports is therefore also the shape
this design needs:

```text
Worker A: "watchlist"               (unchanged; adapter-generated)
  wrangler.jsonc
    durable_objects.bindings: [
      { name: "RESEARCH_STORE", class_name: "ResearchStore",
        script_name: "watchlist-research-store" }      <- script_name mandatory
    ]

Worker B: "watchlist-research-store"  (new, hand-written, ~1 file + shared imports)
  wrangler.research-store.jsonc
    main: "src/research-store/worker.ts"
    migrations: [{ tag: "v1", new_sqlite_classes: ["ResearchStore"] }]
  exports: ResearchStore (and a default fetch handler that rejects all requests)
```

Worker B is deliberately not reachable from the internet as an application
surface: its `fetch` returns `405` for everything, and it is invoked only
through the DO binding. It must **not** be given a route or `workers_dev`
hostname.

**Not established by inspection — must be proven by a spike before TASK-049:**

| # | Unresolved | Why it matters |
| --- | --- | --- |
| U1 | Whether `wrangler types` emits a usefully-typed `DurableObjectNamespace<ResearchStore>` for a **cross-script** binding, or an untyped `DurableObjectNamespace` requiring a local type import | Decides whether the repository gets compile-time RPC typing or needs a hand-written stub interface |
| U2 | Whether `getPlatformProxy` (used by the adapter's `emulate()`) resolves a cross-script DO binding during `npm run dev`, and whether **RPC** (not just `fetch`) works across that boundary locally | Decides whether local development works at all, and whether `npm run dev` becomes two processes |
| U3 | Whether `String.prototype.isWellFormed()` exists in `workerd@1.20260831.1` (**verified present in Node 24**; the regex fallback in §R10.2 is dependency-free and needs no confirmation) | Only a code-style choice; not a blocker |
| U4 | Whether `@cloudflare/vitest-pool-workers` is acceptable as a new devDependency for real workerd/storage integration tests | A fake `sql` object cannot prove transaction guarantees (§R13.2) |
| U5 | Whether a second Worker script is acceptable operationally (two `wrangler deploy` invocations, two configs, deploy ordering: Worker B before Worker A's first use) | Deployment process change |

**Proposed spike — TASK-048a (narrow, time-boxed, no production provisioning).**

Success criteria, all verifiable locally and on a throwaway preview name:

1. A minimal `ResearchStore` DO class with one `CREATE TABLE` and one RPC method
   deploys as Worker B and is callable from Worker A through a `script_name`
   binding.
2. `wrangler types` on the main config produces a `RESEARCH_STORE` property on
   `Env` (record its exact generated type → resolves U1).
3. `npm run dev` reaches the DO through `getPlatformProxy`, with the exact
   commands and process count documented (resolves U2).
4. `npm run build` still succeeds and the adapter does not clobber Worker B's
   entry (they are different files and different configs).
5. Two concurrent conflicting edits against one object are demonstrated under
   real `workerd`, with exactly one rejected (resolves the central correctness
   claim, not just the plumbing).
6. `npm run test`, `check`, `lint`, `build` stay green; `test:e2e` is unaffected
   because the suite mocks `/api/*` in the browser and never reaches storage.

If criterion 1, 3, or 5 fails, the fallback is **Option 4 (D1)** or a
PO-approved relaxation of the R7.1 requirement — not a silent return to
Revision 1's KV design, which is already known to fail R7.1.

### R7.8 Cost, quotas, capacity, and recovery

**All limits below are account-wide, not per-user** — the distinction the
follow-up explicitly requires. Verified 2026-12-02.

| Resource | Free plan | Paid |
| --- | --- | --- |
| DO requests | 100,000 / day | 1M/month included |
| DO duration | 13,000 GB-s / day | 400,000 GB-s/month included |
| SQLite rows read | 5,000,000 / day | 25B/month included |
| SQLite rows written | 100,000 / day | 50M/month included |
| SQL stored data | 5 GB total | 5 GB included, then $0.20/GB-month |
| Storage per single object | 10 GB | 10 GB |
| DO classes per account | 100 | 500 |
| Key + value / string / row | 8 MB | 8 MB |
| Bound parameters per query | 100 | 100 |
| SQL statement length | 100 KB | 100 KB |
| PITR window | 30 days | 30 days |

**Per-operation accounting** (one DO request each):

| Operation | Rows read | Rows written |
| --- | --- | --- |
| Research Overview / Valuation indicators | ≤ 1,000 (one `symbol_summary` row per researched symbol) | 0 |
| Research detail for one symbol | ~4 (summary + three `LIMIT 1` lookups) | 0 |
| History page (≤ 25) | ≤ 26 | 0 |
| Append a review | ~6 | ~6 (1 review row + 3 index entries + 1 summary row + 1 `meta` row) |
| Edit the current review | ~7 | ~6 |

**Assumption flagged as unverified:** Cloudflare's DO pricing page does not
state whether index updates are billed as additional rows written. The table
above assumes they are (one write per index per row), matching D1's documented
behaviour. This is the conservative direction; if indexes are free the figures
improve.

Daily headroom at the free tier, account-wide:

```text
100,000 DO requests/day       -> ~100,000 page loads or research operations
100,000 rows written/day ÷ 6  -> ~16,600 review appends/day
5,000,000 rows read/day ÷ 1000-> ~5,000 worst-case overview loads/day
```

Against an expected handful of reviews per week and a single-digit user count,
every dimension has three to four orders of magnitude of headroom. **This is
not a promise of zero cost**: the free tier's daily limits are account-wide and
reset at 00:00 UTC, exceeding one causes that operation type to fail for the
rest of the day, and SQLite storage billing became active in January 2026 with
5 GB included.

**Aggregate storage, measured** (row sizes from §R10.1; the 5 GB free allowance
is account-wide, so the final column is the honest capacity statement):

| Scenario | Per user | Users within 5 GB |
| --- | --- | --- |
| Realistic: 300 symbols × 20 reviews × 479 B | **2.9 MB** | ~1,739 |
| Heavy: 1,000 symbols × 40 reviews × 1 KB | **40.0 MB** | ~125 |
| At the caps, realistic text: 1,000 × 200 × 479 B | **95.8 MB** | ~52 |
| At the caps, worst-case text: 1,000 × 200 × 6,340 B | **1,268 MB** | **~3** |

The worst-case row is reachable only if every one of 200,000 reviews carries
maximal non-ASCII text in every field. Per-object headroom is comfortable in
every case (1,268 MB against the 10 GB per-object limit). **No additional
byte-budget control is necessary for the intended single-digit-user operation**;
if the PO ever wants many users on one account, the lever is the per-user
symbol cap, not the text limits (O9b, §R14).

**Backup / export / recovery.** PITR (30 days) is a genuine improvement over
KV, which has none. Two caveats to record: PITR is per object (restoring one
user does not affect others, which is also a benefit), and it is a Cloudflare
platform feature, so this design makes **no durability promise beyond
Cloudflare's own guarantees**. A read-only `exportAll()` RPC method for
user-initiated export is an obvious later addition and is explicitly **out of
scope** for V4.

**Data residency.** DO supports `eu`/`us`/`fedramp` jurisdictions, and a
jurisdiction is chosen when deriving the object ID
(`idFromName` on a jurisdictional subnamespace). **This must be decided before
the first write**, because changing it later changes every object ID and
orphans existing data. Flagged as **O12 (§R14)**; the default if unanswered is
no jurisdiction constraint, matching how KV is used today.

---

## R8. Revision, atomicity, and idempotency

### R8.1 Revision model

| Property | Value |
| --- | --- |
| Scope | **Per user** (= per Durable Object), stored in `meta.revision` |
| Type | Monotonically increasing integer |
| Initial value | `0` for an object with no mutations; the first accepted mutation produces `1` |
| Incremented | Exactly once per **accepted content mutation** (append or edit). Never on a read, never on a rejected or replayed mutation |
| Per-row copy | `review.revision` and `symbol_summary.revision` record the revision at which that row last changed |
| Edit precondition | `expectedRevision` is **mandatory** on `PUT` and must equal the addressed review row's current `revision` |
| Create precondition | `expectedRevision` is **optional** on `POST`; if supplied it must equal the user-level `meta.revision`, otherwise `409`. Appends are not overwrites, so two tabs appending different reviews must both be able to succeed by default |
| Exposed | On every read and write response, so a client can detect "nothing changed" and build a correct reload prompt |

This directly fixes the Revision 1 defect: an in-place edit changes neither
`reviewCount` nor `currentReviewId`, so `{reviewCount, currentReviewId}` could
not detect a stale edit at all.

### R8.2 Transaction boundary

```ts
// inside the Durable Object — the entire mutation is one synchronous transaction
appendReview(input: AppendReviewInput): ResearchStoreResult<AppendReviewOutput> {
  // payloadHash was computed by the caller BEFORE the transaction, because
  // crypto.subtle is async and transactionSync must complete synchronously.
  return this.ctx.storage.transactionSync(() => {
    // 1. idempotent replay?            SELECT … WHERE client_request_id = ?
    // 2. retry-key reuse with different content? -> RETRY_KEY_REUSED
    // 3. capacity (authoritative)      COUNT(*) per symbol; COUNT(*) of symbol_summary
    // 4. optional expectedRevision check against meta.revision
    // 5. revision := meta.revision + 1 ; UPDATE meta
    // 6. resolve the override lifecycle (T1/T2/T3) from the CURRENT review
    // 7. INSERT the review row (seq, revision, hashes)
    // 8. recompute this symbol's summary (4 bounded queries + pure schedule fn)
    // 9. UPDATE the review's planned_* snapshot to the post-mutation plan (§R5)
    // 10. UPSERT symbol_summary
    // -> any throw here rolls the whole thing back: nothing is written
  });
}
```

Two independent mechanisms make this safe, and both are **Verified**:

1. A Durable Object processes requests for one object serially on a single
   thread, so two mutations for the same user are never interleaved.
2. `transactionSync` makes the multi-statement body atomic and isolated, so a
   throw at step 7 cannot leave step 5's revision bump behind.

### R8.3 Sequences

**(1) Two stale concurrent edits — the central requirement.**

```text
meta.revision = 10 ; review R.revision = 10

Tab A  GET  /api/research/AAPL        -> R.revision = 10
Tab B  GET  /api/research/AAPL        -> R.revision = 10

Tab A  PUT  expectedRevision = 10
       [DO txn] R.revision(10) == 10  -> accept
                meta.revision := 11 ; R.revision := 11
       <- 200 { revision: 11 }

Tab B  PUT  expectedRevision = 10
       [DO txn] R.revision(11) != 10  -> reject, write nothing
       <- 409 RESEARCH_CONFLICT { currentRevision: 11 }
            UI keeps B's draft, offers "Reload to see the newer version"
```

Tab B's stale correction can never overwrite Tab A's accepted one, and B is
*told*.

**(2) Concurrent appends for the same symbol — both must succeed.**

```text
Tab A  POST {reviewedAt: 2026-11-03, …}   [DO txn] -> revision 11, review X
Tab B  POST {reviewedAt: 2026-11-04, …}   [DO txn] -> revision 12, review Y

Serialized by the object. Neither is lost. The current review is now Y
(greatest reviewedAt). Summary recomputed in B's transaction.
```

Under Revision 1's KV design both tabs would have read the same history
document and the second `put` would have silently destroyed the first review.
That is precisely the failure R7.1 forbids.

**(3) Append / edit race.**

```text
Tab A  PUT  review X, expectedRevision = 11     (X is currently the current review)
Tab B  POST a newer review Y

If B commits first (revision 12), X is no longer the current review:
  A's txn: X.revision(11) == 11 -> precondition passes
           but X is not current -> REVIEW_NOT_CURRENT -> 409, nothing written
If A commits first (revision 12), B's append proceeds normally (revision 13).
```

The "only the current review is editable" rule is therefore enforced
atomically, not as an advisory check against a stale read.

**(4) Different-symbol writes.**

```text
Tab A  POST /api/research/AAPL/reviews   -> revision 11
Tab B  POST /api/research/MSFT/reviews   -> revision 12
```

Both succeed. They serialize on the same object (one user) but touch disjoint
rows and disjoint summary rows. The only coupling is the shared `meta.revision`
counter, which is intentional: it also serves as a coarse "something changed"
signal for the summaries response.

**(5) Timeout and retry.**

```text
Tab A  POST clientRequestId = K, hash = H
       [DO txn] commits: review X, revision 11
       <- response lost (client timeout). The client does NOT know it succeeded.

Tab A  POST clientRequestId = K, hash = H       (retry, identical payload)
       [DO txn] SELECT … WHERE client_request_id = K -> found X
                hash matches -> no insert, no revision bump
       <- 200 { review: <X AS IT IS NOW>, revision: <current>, idempotentReplay: true }
```

Note the authoritative-result requirement: the replay re-reads row X **at
current state** rather than returning a stored snapshot, so if X was edited
between the original call and the retry, the retry returns the *edited* review
and the current revision. The response status is `200` with
`idempotentReplay: true`, distinct from the original `201`, so the client never
double-counts a creation.

**(6) Retry-key reuse with different content.**

```text
Tab A  POST clientRequestId = K, hash = H1   -> 201, review X
Tab A  POST clientRequestId = K, hash = H2   -> 409 RESEARCH_RETRY_KEY_REUSED
```

Reusing a key for a different logical request is an error, never a silent
second append and never a silent overwrite. The `UNIQUE` partial index on
`client_request_id` makes the detection atomic rather than a check-then-insert
race.

**(7) Rollback.**

```text
POST with a validated body that nevertheless fails an invariant at step 7
  (e.g. a UUID collision on the primary key)
  [DO txn] throws -> SQLite rolls back
           meta.revision is NOT bumped, no review row, no summary change
  <- 500 PERSISTENCE_ERROR (generic message; no SQL text, no key, no stack)
```

### R8.4 Retry identity and payload hashing

| Aspect | Rule |
| --- | --- |
| Scope | Per user (the object) — the `UNIQUE` index is object-wide. Reusing a create key for a *different symbol* is therefore also rejected |
| Required? | Optional. Without it a retry may legitimately create a second review, which is why the client always sends one |
| Format | ≤ 36 characters, `[A-Za-z0-9-]` only |
| Content comparison | SHA-256 of the **canonical** serialization of the validated, normalized request fields (not the raw body), computed with `crypto.subtle.digest` in the service **before** entering `transactionSync` |
| Edits | The same key/hash pair is recorded on the row as `last_request_id`/`last_request_hash`, so an edit retry replays identically |
| "PUT is idempotent" | **Not claimed.** A second `PUT` with the same body but a fresh key would bump `updated_at` and `revision`. Idempotency comes from the recorded key, never from the HTTP method |
| Retention | No pruning table and no expiry: the keys live on the review rows they created (~36 B each, inside the §R10 budget) |

---

## R9. Capacity and pagination (O9)

### R9.1 Capacity, enforced atomically

| Limit | Value | Enforcement |
| --- | --- | --- |
| `MAX_REVIEWS_PER_SYMBOL` | 200 | `SELECT COUNT(*) FROM review WHERE symbol = ?` inside the append transaction |
| `MAX_RESEARCHED_SYMBOLS_PER_USER` | 1,000 | `SELECT COUNT(*) FROM symbol_summary` inside the append transaction, checked only when the symbol is new |
| History page size | default 20, max 25 | Route-level validation |
| Cursor length | ≤ 256 characters | Route-level validation |

Both counts are read from authoritative storage **in the same transaction that
would perform the insert**, so a concurrent append cannot push the user past a
cap. At a cap, existing data stays fully readable and the current review stays
editable; nothing is truncated or deleted. A document that somehow already
exceeds a cap remains readable and editable and simply refuses new appends —
the same defensive rule as `MAX_STOCKS_PER_WATCHLIST`.

### R9.2 Keyset pagination replaces offsets

**Proposed.** Offsets are rejected: with newest-first ordering, an append
shifts every subsequent row by one, so page 2 repeats page 1's last item, and a
deletion-free backdated insert can omit a row entirely.

Ordering is the same deterministic total order used for the current review:
`(reviewed_at DESC, created_at DESC, id DESC)`, served directly by
`review_symbol_order`.

```sql
SELECT … FROM review
 WHERE symbol = ?
   AND ( reviewed_at < :d
      OR (reviewed_at = :d AND created_at <  :c)
      OR (reviewed_at = :d AND created_at = :c AND id < :i) )
 ORDER BY reviewed_at DESC, created_at DESC, id DESC
 LIMIT :n;
```

Cursor contract:

```text
cursor = base64url(JSON.stringify({ v: 1, d: reviewed_at, c: created_at, i: id, r: revision }))
```

* `v` is a cursor format version, so the encoding can change without breaking
  clients mid-session.
* `r` is the user-level `meta.revision` at which the page was produced.
* **Measured size: 143 characters** for a maximal cursor, bounded at 256.
* Validation: base64url charset, decoded length ≤ 512 bytes, exact shape,
  `d` matches the date grammar, `c` matches the ISO-instant grammar, `i` matches
  the UUID charset, `r` is a non-negative integer. Anything else →
  `400 INVALID_REQUEST`. A cursor is never trusted as a row offset and never
  interpolated into SQL — it only supplies three bound parameters.

### R9.3 Mutation-between-pages behaviour

| Event between page *n* and page *n+1* | Offset pagination | Keyset (chosen) |
| --- | --- | --- |
| Newer review appended (sorts before page 1) | Page *n+1* **repeats** page *n*'s last row | No duplicate, no omission. The new row is simply not shown until reload |
| Backdated review inserted **after** the cursor | Row appears on a later page | Appears correctly |
| Backdated review inserted **before** the cursor (already paged past) | Shifts rows, causing a duplicate | **Omitted** until reload — unavoidable without a storage snapshot |
| Current review's `reviewedAt` edited | Duplicate or omission | Possible single omission/reorder; detected by `r` |
| Review content edited, order unchanged | Stale content | Stale content on already-loaded pages only |

Because two of these are genuinely unavoidable without snapshot isolation, the
response carries the detection signal instead of pretending otherwise:

```json
{ "revision": 14, "cursorRevision": 11, "historyChanged": true, "reviews": [], "nextCursor": "…" }
```

`historyChanged` is **not** an error — a reader must not be blocked. The UI
shows a non-blocking "History changed · Reload" affordance and keeps the
already-loaded pages visible. Reload restarts from a null cursor.

---

## R10. Byte budgets (measured) and security (O11)

### R10.1 Measured per-character cost

Measured with Node 24 using `JSON.stringify` plus `TextEncoder`, i.e. exactly
the serializer the client uses:

| Character class | Escaped as | **Bytes per UTF-16 code unit** |
| --- | --- | --- |
| ASCII, and `U+007F` | literal | 1.00 |
| `"` , `\` , LF, TAB | `\"` `\\` `\n` `\t` | 2.00 |
| BMP U+0080-U+07FF (e.g. `ÿ`) | literal UTF-8 | 2.00 |
| Astral / emoji (surrogate **pair**) | literal UTF-8 (4 B over 2 units) | 2.00 |
| **BMP U+0800-U+FFFF** (e.g. `一`, `￿`) | literal UTF-8 | **3.00** |
| **C0 control (e.g. U+0001)** | `` | **6.00** |
| **Lone surrogate (U+D800-U+DFFF unpaired)** | `\ud800` | **6.00** |

**This invalidates Revision 1's 3-byte assumption.** `JSON.stringify` is
well-formed (ES2019+): it escapes unpaired surrogates to a 6-byte sequence
rather than emitting invalid UTF-8.

### R10.2 Decision: reject malformed Unicode and control characters

**Proposed.** Free-text fields reject:

* **lone surrogates** (malformed Unicode) — `400 INVALID_REQUEST`;
* **all C0/C1 control characters except LF** in `comment`; **all** control
  characters in `monitoringFocus` and `sourceUrl`. CR and CRLF are normalized
  to LF before length measurement.

Detection primitive (both measured as correct):

```ts
// Universally available, zero-risk:
const LONE_SURROGATE =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
// Simpler, available in Node 24 (verified); confirm in workerd (U3, §R7.7):
value.isWellFormed();
```

`JSON.parse('"\\ud800"')` really does yield a lone surrogate (measured), so this
check is required on the **parsed** value and cannot be delegated to the JSON
parser.

With these rejections in force, the worst legal cost is **3 bytes per code
unit**, which is what makes the 8 KiB endpoint limit sound.

### R10.3 Measured payload sizes

Baseline limits: Monitoring Focus 250, Comment 1,000, Source URL 2,048 code
units. All values are actual `JSON.stringify` + UTF-8 byte counts of a complete
maximal create body including `clientRequestId` and `expectedRevision`:

| Content of all free-text fields | Create body | vs 4,096 | vs 8,192 |
| --- | --- | --- | --- |
| ASCII | **3,667** | fits | fits |
| `"` / `\` / LF only | **4,917** | over | fits |
| BMP 2-byte (`ÿ`), astral emoji | **4,917** | over | fits |
| **BMP 3-byte (`￿`) — worst legal** | **6,167** | over | **fits (2,025 B headroom)** |
| Lone surrogates (**rejected** by R10.2) | 9,917 | over | **over** |
| C0 controls (**rejected** by R10.2) | 9,917 | over | **over** |

| Artifact | Measured bytes |
| --- | --- |
| Fixed create-body overhead (empty free text) | **369** |
| Fixed stored-row overhead (empty free text) | **542** (Revision 1's hand count said 524; it omitted `revision`) |
| Maximal stored review row, worst legal text | **6,340** |
| Realistic stored review row | **479** |
| Maximal summary entry | **391** |
| 1,000 summary entries (overview response) | **392,015** (~392 KB) |
| Maximal cursor | **143** |
| History page, 25 maximal rows | **158,697** (~159 KB) |
| History page, 25 realistic rows | **12,172** (~12 KB) |

> **Corrected by TASK-048 (§R16.3).** The worst-legal row above assumed the
> normalized Source URL costs one JSON byte per character. A literal `\`
> survives `URL.href` in a query or fragment and costs two bytes, which makes a
> worst-case body **8,197** bytes (over the cap). TASK-048 closes this by
> rejecting a normalized URL that contains `\` or `"`.

**Conclusion: the baseline O11 limits are compatible with an 8 KiB research
endpoint limit — but only because §R10.2 rejects the 6-byte classes.** Without
those rejections the limits would need to drop to roughly
`monitoringFocus 250 / comment 500 / sourceUrl 1,024` to fit even 4 KiB
(measured: 3,643 B), or to ~1,350 code units of comment to fit 8 KiB.

### R10.4 Canonical serialization versus wire encoding

**Measured and important.** The same logical value can be sent in wildly
different numbers of bytes:

```text
{"comment":"aaa…"}            canonical           1,014 bytes
{"comment":"aa…"}   fully escaped       6,014 bytes   (identical parsed value)
```

The 8 KiB limit is a **raw transport byte cap** applied by the existing bounded
streaming reader *before* parsing (`readBoundedRequestBytes`, which already
accepts a `maxBytes` argument). Therefore:

* Every **canonical** maximal payload fits (6,167 ≤ 8,192) — and the
  application's own client always produces canonical JSON via `JSON.stringify`.
* A deliberately inflated but semantically small payload may be rejected with
  `413`. That is correct and must be **documented in the API contract** rather
  than worked around, since the alternative (parse first, then measure) is
  exactly the unbounded-parse weakness TASK-039 closed.
* Boundary tests must therefore assert on **byte counts**, not field lengths:
  a body of exactly 8,192 bytes is accepted; 8,193 bytes is `413`; and the same
  pair is tested for the 4,096-byte default on an existing endpoint to prove it
  is unchanged.

### R10.5 Source URL: normalize first, then measure

**Measured.** `new URL(...).href` is **always ASCII** — IDN hosts become
punycode (`exämple.com` → `xn--exmple-cua.com`), and non-ASCII path, query, and
fragment characters are percent-encoded. But normalization **expands**:

| Input | Raw units | Normalized units | Expansion |
| --- | --- | --- | --- |
| ASCII path | 120 | 120 | 1.00× |
| Latin-1 path | 120 | 620 | 5.17× |
| Emoji path | 120 | 620 | 5.17× |
| **CJK path** | 120 | 920 | **7.67×** |
| 2,048-unit CJK URL | 2,048 | **18,272** | 8.92× |

**Proposed rule, correcting Revision 1:**

```text
1. parse with new URL(value)                     -> reject on throw
2. reject unless protocol is 'http:' or 'https:'
3. reject if url.username !== '' || url.password !== ''
   (measured: 'https://user:pass@example.com/a' does NOT throw and keeps credentials)
4. normalized := url.href
5. reject if normalized.length > MAX_SOURCE_URL_LENGTH   <- the limit applies HERE
6. persist and return `normalized`, not the raw input
```

Applying the limit to the raw input (Revision 1's implicit behaviour) would
have allowed a 2,048-unit CJK URL to become an 18 KB stored value and blow both
the row budget and the body budget. Because step 5 measures the ASCII
normalized form, `sourceUrl` costs exactly 1 byte per code unit — which is what
§R10.3's numbers assume. *(Corrected by TASK-048, §R16.3: ASCII does not imply
one JSON byte per character — a backslash in a query or fragment costs two — so
a normalized URL containing `\` or `"` is now rejected.)* The UI must show the normalized URL, so a user whose
pasted link is rejected for length sees why.

### R10.6 Remaining security rules

Carried forward unchanged from §8.5: plain text only, never `{@html}`,
`white-space: pre-wrap` for newlines, `rel="noopener noreferrer nofollow"`
links, and **no server-side fetching of a user-supplied URL** under any
circumstance.

Added or corrected by Revision 2:

| Rule | Detail |
| --- | --- |
| **Diagnostic reason codes, not messages** | `DiagnosticLogger` context carries only values from a closed allowlist: `symbol`, `reviewType`, `thesisStatus`, `reviewCount`, `revision`, and a `reason` enum (`revision_conflict`, `capacity_symbol`, `capacity_user`, `retry_key_reuse`, `review_not_current`, `invalid_cursor`, `store_unavailable`, `schema_init_failed`). **No raw exception message is logged for research**, because a storage exception can embed row content; this is stricter than the existing `describeProviderError()` (which is bounded but still a message) and is deliberately so |
| **Never logged** | review text, `monitoringFocus`, `sourceUrl`, user ID, email, Access JWT/cookie material, full payloads, cursors, DO IDs, storage keys, SQL text |
| **Error bodies** | Existing `{ error: { code, message } }` with generic messages. A `409` additionally returns `currentRevision` (a plain integer), which leaks nothing |
| **Path/query validation** | `symbol` via `parseStockSymbol`; `reviewId` ≤ 64 chars, charset-checked; `limit` integer 1-25; `cursor` per §R9.2. All validated **before** any storage call |
| **Unknown request fields** | Ignored, matching the existing `requireStringField`/`requireNumberField` style |
| **Unknown persisted fields** | Structurally impossible to drop: an edit issues a column-level `UPDATE` of named columns, so a column added by a newer deployment is untouched by an older one. This is a concrete advantage over Revision 1's whole-document JSON rewrite |
| **Pre-existing gap, reported not silently fixed** | `assertValidUserId` (`src/lib/server/persistence/UserId.ts:18`) bounds the user ID only as non-empty. Access `sub` lengths are *observed*, not *guaranteed*, and an over-long `sub` would produce a KV key beyond the **Verified** 512-byte key limit for the two existing documents. `idFromName` makes the research store itself insensitive to this. **Recommendation:** add an explicit `MAX_USER_ID_LENGTH` (256) at the authentication boundary. This touches existing authentication code, so it is proposed as its own small task rather than folded into research work (**O13, §R14**) |

---

## R11. Revised API contract

### R11.1 Routes

| Method | Path | Success | Notes |
| --- | --- | --- | --- |
| `GET` | `/api/watchlists/{watchlistId}/research-summaries` | `200` | Ownership-verified; `404 WATCHLIST_NOT_FOUND` otherwise |
| `GET` | `/api/research/{symbol}` | `200` | Returns `assessed: false` for **confirmed** absence; never `404` for "no research" |
| `GET` | `/api/research/{symbol}/reviews` | `200` | `?limit=` 1-25 (default 20), `?cursor=` keyset (§R9.2) |
| `POST` | `/api/research/{symbol}/reviews` | `201`, or `200` on idempotent replay | |
| `PUT` | `/api/research/{symbol}/reviews/{reviewId}` | `200` | `expectedRevision` **mandatory** |

Removed from Revision 1: nothing route-wise, but the
`RESEARCH_SUMMARY_REFRESH_FAILED` warning and every projection-related response
field are gone.

**Authorization (unchanged, §7.5):** authentication plus a syntactically valid
canonical symbol. Watchlist membership is **not** required, because research
identity is user + symbol and retained history for removed symbols must stay
reachable. No research endpoint makes a market-data or FX provider call.

### R11.2 Confirmed absence versus unavailable

**Binding (O1).** The distinction the follow-up requires:

| Server state | Response | Client renders |
| --- | --- | --- |
| Read succeeded, no reviews | `200 { symbol, assessed: false, revision }` | **Not assessed** |
| Read succeeded, reviews exist | `200 { symbol, assessed: true, summary, currentReview, revision }` | the thesis |
| Store unreachable / storage error | `500 PERSISTENCE_ERROR` | **Research unavailable** + retry, never "Not assessed" |

### R11.3 Example payloads

`GET /api/research/AAPL` — confirmed absence:

```json
{ "symbol": "AAPL", "assessed": false, "revision": 0 }
```

`POST /api/research/AAPL/reviews`:

```json
{
  "reviewedAt": "2026-11-03",
  "reviewType": "EARNINGS",
  "reportingPeriod": { "fiscalYear": 2026, "period": "FY" },
  "thesisStatus": "INTACT",
  "reviewFrequency": "SEMI_ANNUALLY",
  "monitoringFocus": "Watch gross margin trend",
  "comment": "FY2026 met guidance. Thesis unchanged.",
  "sourceUrl": "https://example.com/fy2026",
  "clientRequestId": "b9a1c7d2-77f0-4de4-8f4d-2b6b6b6b6b6b"
}
```

→ `201`:

```json
{
  "review": {
    "id": "e1f2a3b4-0000-4aaa-9bbb-ccccdddd0001",
    "revision": 11,
    "reviewedAt": "2026-11-03",
    "reviewType": "EARNINGS",
    "reportingPeriod": { "fiscalYear": 2026, "period": "FY" },
    "thesisStatus": "INTACT",
    "reviewFrequency": "SEMI_ANNUALLY",
    "effectivePlannedPeriod": { "fiscalYear": 2027, "period": "H1" },
    "monitoringFocus": "Watch gross margin trend",
    "comment": "FY2026 met guidance. Thesis unchanged.",
    "sourceUrl": "https://example.com/fy2026",
    "createdAt": "2026-11-03T09:41:12.000Z",
    "updatedAt": "2026-11-03T09:41:12.000Z"
  },
  "summary": {
    "symbol": "AAPL",
    "thesisStatus": "INTACT",
    "reviewFrequency": "SEMI_ANNUALLY",
    "lastFundamentalReviewDate": "2026-11-03",
    "lastReviewedEarningsPeriod": { "fiscalYear": 2026, "period": "FY" },
    "nextReviewPeriod": { "fiscalYear": 2027, "period": "H1" },
    "nextReviewPeriodSource": "automatic",
    "currentReviewId": "e1f2a3b4-0000-4aaa-9bbb-ccccdddd0001",
    "reviewCount": 3,
    "revision": 11
  },
  "revision": 11
}
```

`PUT /api/research/AAPL/reviews/e1f2…0001` — note both three-state fields are
explicitly present (§R4.3):

```json
{
  "expectedRevision": 11,
  "reviewedAt": "2026-11-03",
  "reviewType": "EARNINGS",
  "reportingPeriod": { "fiscalYear": 2026, "period": "FY" },
  "thesisStatus": "UNDER_OBSERVATION",
  "reviewFrequency": "QUARTERLY",
  "nextReviewPeriodOverride": null,
  "monitoringFocus": "Margin trend now the main risk",
  "comment": "Correcting thesis after re-reading the segment detail.",
  "sourceUrl": null,
  "clientRequestId": "4d2a0f31-5ac9-4e2e-9f54-8aa1b2c3d4e5"
}
```

Conflict response:

```json
{
  "error": { "code": "RESEARCH_CONFLICT", "message": "This review changed elsewhere." },
  "currentRevision": 12
}
```

`GET /api/research/AAPL/reviews?limit=20`:

```json
{
  "symbol": "AAPL",
  "reviews": [],
  "nextCursor": "eyJ2IjoxLCJkIjoiMjAyNi0wOC0wNCIsImMiOiIyMDI2LTA4LTA0VDE4OjIyOjA5LjQxMVoiLCJpIjoiMGI3YTJmNjYtNWYzZS00YzJhLTliMGQtMWEyYjNjNGQ1ZTZmIiwicjoxMX0",
  "reviewCount": 43,
  "revision": 11,
  "cursorRevision": 11,
  "historyChanged": false
}
```

### R11.4 Error and warning codes

| Code | Status | When |
| --- | --- | --- |
| `RESEARCH_CONFLICT` | 409 | `expectedRevision` mismatch |
| `RESEARCH_REVIEW_NOT_FOUND` | 404 | Unknown `reviewId` for this user+symbol |
| `RESEARCH_REVIEW_NOT_EDITABLE` | 409 | The review exists but is not the current review |
| `RESEARCH_HISTORY_LIMIT_REACHED` | 409 | 200 reviews for this symbol |
| `RESEARCH_SYMBOL_LIMIT_REACHED` | 409 | 1,000 researched symbols |
| `RESEARCH_RETRY_KEY_REUSED` | 409 | Same `clientRequestId`, different content |

Reused unchanged: `UNAUTHENTICATED` 401, `INVALID_REQUEST` 400,
`INVALID_STOCK_SYMBOL` 400, `WATCHLIST_NOT_FOUND` 404, `PAYLOAD_TOO_LARGE` 413,
`PERSISTENCE_ERROR` 500, `INTERNAL_ERROR` 500.
**No new warning codes.** `MARKET_DATA_UNAVAILABLE` can never be returned by a
research endpoint.

---

## R12. Frontend corrections

### R12.1 Loading strategy (C8)

**Proposed, replacing Revision 1's lazy-on-Research-view load.** Summaries are
loaded for the active Watchlist **when its valuation rows become available**,
because the status indicator is visible in the Valuation view (the default).

```text
+page.svelte
  $effect: when workspace.activeWatchlistId is set
           and workspace.activeViewStatus === 'loaded'
    -> research.loadSummariesFor(workspace.activeWatchlistId)
       (no-op if already loaded or loading for that exact id — no duplicate request)
```

* Composition-level observation only. `WatchlistWorkspace` is **not** modified,
  gains no research knowledge, and exposes no new callback; the effect reads
  only the two public fields it already has. There is no
  workspace-to-workspace dependency in either direction.
* Switching Valuation ↔ Research **reuses** the loaded summaries and issues no
  request.
* A research failure never blocks or degrades the Valuation table.

| Event | Research behaviour |
| --- | --- |
| Tab switch / create / delete replacement | Summaries invalidated, drawer closed, filters reset, generations bumped; reload triggered by the same effect once the new valuation view loads |
| Same-Watchlist stock **add** | The new symbol's status is unknown until summaries are refetched. **Proposed:** refetch summaries for the active Watchlist after a successful stock add (1 DO request) rather than leaving one row permanently unknown |
| Same-Watchlist stock **remove** | Row disappears from both views. Research is retained server-side; no research request |
| **Re-add** of a symbol with retained research | The refetch above restores its status, demonstrating retention in the UI |
| Empty Watchlist | No summaries request at all |
| Watchlist with no researched symbols | One request, empty result, all rows render Not assessed |
| Retry | The "Research unavailable" banner carries a Retry action that re-issues the summaries load for the current Watchlist only |

**Stale-Watchlist protection:** every summaries response is scoped to the
`watchlistId` it was issued for and discarded if that is no longer active, so a
status from another Watchlist can never render.

### R12.2 Three read states (O1)

```ts
type ResearchRowState =
  | { kind: 'unknown' }                      // not loaded yet, or load failed
  | { kind: 'not-assessed' }                 // load succeeded, no entry for this symbol
  | { kind: 'assessed'; summary: ResearchSummary };
```

| State | Indicator | Counted in status filters? |
| --- | --- | --- |
| `unknown` | `—` with accessible name `Research status unavailable — AAPL` | **No** |
| `not-assessed` | `Not assessed` cue | Yes |
| `assessed` | thesis cue | Yes |

Status counts are computed **only** from a successfully loaded summaries map, so
an unknown entry is never silently counted as unassessed. When the state is
`unknown`, the Research Overview shows the unavailable banner plus Retry instead
of a misleading "9 Not assessed" chip.

### R12.3 Independent asynchronous lifecycles (C7)

**Proposed, replacing the single `requestSeq` of §9.4.** Three independent
generation counters plus a separate save lifecycle:

```ts
class ResearchWorkspace {
  #summariesGen = 0;   // guards loadSummariesFor
  #detailGen    = 0;   // guards openDrawer / loadDetail
  #historyGen   = 0;   // guards loadHistoryPage
  // saves are NOT generation-gated for correctness — see below
}
```

Each async read captures its own generation **and** its identity scope, and
applies its result only if both still match:

| Operation | Guard |
| --- | --- |
| `loadSummariesFor(watchlistId)` | `gen === #summariesGen && watchlistId === activeWatchlistId` |
| `loadDetail(symbol)` | `gen === #detailGen && symbol === openSymbol` |
| `loadHistoryPage(symbol, cursor)` | `gen === #historyGen && symbol === openSymbol` |

Because the counters are independent, **a history page request can no longer
discard a valid summaries result or a completed save** — the specific defect
the follow-up identifies.

**Save lifecycle (the hard case).** A save's server effect is authoritative and
may already have committed, so it must never be reported as cancelled:

```text
save(symbol, draft):
  if (saveStatus === 'saving') return            // single-flight
  saveStatus = 'saving'; saveError = undefined
  const scope = { watchlistId: activeWatchlistId, symbol }
  try {
    const result = await api.saveReview(symbol, draft)

    // 1. ALWAYS merge the returned summary into the summaries map keyed by
    //    symbol. A summary is Watchlist-independent, so this is correct even
    //    if the user switched Watchlists mid-flight.
    summaries.set(symbol, result.summary)

    // 2. If the Watchlist changed, additionally invalidate so the next
    //    activation refetches rather than trusting a partially-updated map.
    if (scope.watchlistId !== activeWatchlistId) invalidateSummaries()

    // 3. Apply detail/history ONLY if the drawer is still on this symbol.
    if (openSymbol === symbol) { applyDetail(result); bumpHistoryGen() }

    // 4. Report success regardless of 2 and 3 — the mutation DID succeed.
    return { ok: true, review: result.review }
  } catch (e) {
    saveError = toApiError(e)                    // draft preserved; drawer stays open
    return { ok: false, error: saveError }
  } finally {
    saveStatus = 'idle'                          // busy state always cleaned up
  }
}
```

| Scenario | Behaviour |
| --- | --- |
| Save completes after the drawer closed | Summary merged; detail/history not applied; reported as success, never cancelled |
| Save completes after the symbol changed | Same; the other symbol's drawer is untouched |
| Save completes after a Watchlist switch | Summary merged **and** summaries invalidated for a clean reload |
| Save fails | Draft preserved, drawer open, inline error, no state mutated |
| Second save while one is in flight | Ignored (single-flight) |
| Conflict (`409`) | Draft preserved + "Reload to see the newer version", using `currentRevision` from the body |

**Unit tests use deferred promises**, not timers: a fake `ResearchApi` returns
promises the test resolves manually, so every interleaving above
(resolve-after-close, resolve-out-of-order, two generations in flight) is
deterministic with no DOM and no `matchMedia`.

### R12.4 Presentation corrections

| Item | Revision 2 position |
| --- | --- |
| Research indicator in `Actions` | Retained, with separate thesis colour tokens and a non-colour cue |
| **Table fit** | **Measure before widening.** Land the §1.5 characterization test (table container `scrollWidth`/`clientWidth` across 768-1600px) *first*, then re-measure after the indicator is added and update `STOCK_CARD_PRESENTATION_BREAKPOINT_PX` if it actually moved. No horizontal page or table scrolling at the chosen breakpoint |
| **Research Overview breakpoint** | **Measured independently**, not assumed equal to 1120px. The Overview's seven columns are narrower than the Valuation table's ten, so its own Table/Card threshold is likely lower; it gets its own measured constant and its own pure width→mode function |
| **No inert controls (C9)** | The "View history" control is introduced **in the phase that implements history**, never earlier |
| Drawer | Native `<dialog>` + `showModal()`; CSS-only responsive shape; focus to the heading on open and restored to the triggering control on close; `Escape`/backdrop/Cancel all route through one close handler; dirty close confirms via `window.confirm()` |
| Accessible states | `role="alert"` for save/load errors; `role="status"` for "Research unavailable"; `aria-busy` on Save; the unavailable state is announced, not silent |
| Valuation untouched | No change to any existing financial column, formatter, or formula |

### R12.5 Pre-save consequence preview

**Proposed, required by O2/O7.** When an edit to the current review changes
`reviewType` or `reportingPeriod`, the drawer shows, before Save, the resulting
earnings anchor and next review period derived by the shared pure functions
from the draft plus the loaded history — so a correction that moves the anchor
is never a surprise. The server result remains authoritative and replaces the
preview on success.

---

## R13. Test matrix, spike, and revised sequence

### R13.1 Matrix by layer

| # | Area | Cases | Layer |
| --- | --- | --- | --- |
| 1 | **All 21 schedule combinations** | Table-driven, 7 periods × 3 frequencies, exact §4.2 cells | Unit (pure) |
| 2 | Equivalent checkpoints | `Q2`≡`H1`, `Q4`≡`H2`≡`FY` for each frequency; cp4 always emits `FY` | Unit (pure) |
| 3 | Rollover & bounds | +1 year, lowest allowed checkpoint, 1900 anchor, 2100 rollover → `undefined`, invalid input → `undefined` | Unit (pure) |
| 4 | **Anchor = highest (year, checkpoint)** | §R3.2 a-e, including no-regression and the equivalent-checkpoint label tie-break | Unit (pure) |
| 5 | Event-driven | Contextual period never advances the anchor; thesis still from the current review | Unit (pure) |
| 6 | **Override transitions** | T1-T11 of §R4.2 | Unit (pure + service) |
| 7 | **Backdated append** | Not current ⇒ thesis/override unchanged; anchor may advance; automatic plan recomputes, override wins | Unit (pure) |
| 8 | Current corrections | Each row of §5.7 plus anchor-moving edits (§R3.2e) | Unit (pure) |
| 9 | **Snapshots** | Append, backdated append, edit-recompute, older snapshots never rewritten, snapshots never feed live planning | Unit (pure + store) |
| 10 | **Timezone boundaries** | Every row of §R6.3, plus `TZ=Pacific/Kiritimati` / `Pacific/Niue` round-trips | Unit |
| 11 | **Maximal payloads** | Exactly 8,192 B accepted / 8,193 B → `413`; 4,096/4,097 on an existing endpoint unchanged; lone surrogate → `400`; control char → `400`; CJK URL whose normalized href exceeds the limit → `400`; credentials in URL → `400`; non-`http(s)` → `400` | Unit + route |
| 12 | **Authoritative limits** | 200th append succeeds, 201st → `409`; 1,000th symbol succeeds, 1,001st → `409`; at cap, reads and current-review edits still work | **Integration (real storage)** |
| 13 | **Concurrent writes** | All seven sequences of §R8.3 | **Integration (real workerd)** |
| 14 | **Idempotency** | Replay returns `200 idempotentReplay` with current state; key reuse with different content → `409`; replay after a later edit returns the edited review | **Integration** |
| 15 | **Pagination** | Keyset across pages with no duplicate/omission under append; `historyChanged` on mutation; cursor shape/length/charset validation; stale cursor; `limit` bounds | Unit (cursor codec) + Integration |
| 16 | **User isolation** | Two user IDs → two objects; user B cannot observe user A's rows; `idFromName` derived only from the authenticated ID | **Integration** |
| 17 | **Frontend lifecycles** | Deferred-promise tests for all rows of §R12.3; two independent workspace instances; unknown ≠ not-assessed counting | Unit (workspace) |
| 18 | **Unchanged allocation** | A research save leaves `investmentAllocation`, Target Price, filter, and sort untouched | Unit (workspace) + Playwright |
| 19 | Accessibility / responsive | Drawer focus in/out, `Escape`, dirty-close confirm, status cues without colour, measured Table/Card thresholds, no horizontal scrolling | Playwright |
| 20 | Existing suites | Every current Vitest and Playwright spec stays green at every phase | all |

### R13.2 Why a fake is not enough

**Binding-adjacent finding.** Cases 12-16 above are marked *Integration* because
a hand-written fake `ctx.storage.sql` **cannot** prove:

* that `transactionSync` actually rolls back a partially applied mutation;
* that a Durable Object really serializes concurrent requests to one object;
* that a `UNIQUE` partial index really rejects a duplicate atomically;
* that `COUNT(*)` inside the transaction really sees a concurrent insert.

These are platform guarantees, and only real `workerd` plus real DO storage can
demonstrate them. Two routes exist — `@cloudflare/vitest-pool-workers` (a new
devDependency, **O14 §R14**) or a scripted `wrangler dev` check in the spike.
Unit tests against a fake remain valuable for the pure logic *inside* the store
(override lifecycle, summary recomputation, cursor codec) and should still
exist; they must simply not be presented as evidence of atomicity.

### R13.3 Revised implementation sequence

| Task | Scope | Depends on | Independently reviewable because |
| --- | --- | --- | --- |
| **048** | Shared pure domain: `fiscalPeriod`, `research`, `researchSchedule`, `researchSummary`, `researchValidation` (incl. Unicode/URL/date rules) | — (**can start now**, parallel to the spike) | Pure modules, no storage, no routes, no UI, nothing wired into a production path |
| **048a** | **Durable Object compatibility spike** (§R7.7), success criteria 1-6 | — | A throwaway proof with a written verdict; no production provisioning, no committed config |
| **049** | `ResearchStore` DO + Worker B + `ResearchRepository` + `DurableObjectResearchRepository` + composition-root wiring + the real-storage integration tests | 048, **048a verdict**, PO approval of O6/O6c | Storage layer with no HTTP surface; proven by integration tests |
| **050** | `ResearchService`, validation, DTOs, routes, error codes, 8 KiB endpoint limit | 048, 049 | Complete REST API, no UI; existing valuation contracts proven unchanged |
| **051** | `researchApi`, `ResearchWorkspace`, `ResearchDrawer`, Valuation indicator, **table-fit measurement first** | 050 | Research reachable and writable from Valuation; drawer shows the current review only — **no history control yet** |
| **052** | Valuation\|Research switching, Research Overview Table/Cards with its **own measured breakpoint**, status filters, `researchSort` | 051 | Overview complete |
| **053** | History list, keyset pagination wiring, `historyChanged` reload affordance, snapshot presentation, **introduces the history control** | 051 (052 optional) | History complete and functional from the moment its control appears |

**Reordering flags:**

1. **048a is a new blocking gate before 049** and did not exist in Revision 1.
   It must complete before any storage code is written, because a negative
   verdict changes the storage choice.
2. **048 is not blocked by the spike** and can proceed immediately — it is the
   one phase whose output is valid under *every* storage option.
3. **053 does not depend on 052.** Both depend only on 051 and can be swapped.
4. Do not split 050; its routes are ~25 lines each and a service with no caller
   is not independently reviewable.
5. If the PO rejects O6/O6c, re-plan 049 for D1 (Option 4) — 048, 050, 051, 052,
   and 053 are unaffected, because every one of them depends on the repository
   *interface*, not on its implementation.

---

## R14. Decision register (Revision 2)

### Resolved — baseline directions received

| # | Decision | Resolution |
| --- | --- | --- |
| O1 | `NOT_ASSESSED` | **Resolved.** Derived only after a successful authoritative read; never persisted. Third read state added (§R11.2, §R12.2) |
| O2 | Earnings anchor | **Resolved.** Highest `(fiscalYear, checkpoint)` among EARNINGS reviews (§R3) |
| O3-O5 | Override lifecycle | **Resolved**, rescoped to the *current* review; T1-T11 (§R4.2) |
| O6b | Projection repair | **Resolved by removal** — the failure mode no longer exists (§R7.6) |
| O7 | History lifecycle & snapshots | **Resolved** (§R5) |
| O8 | Shared pure scheduling & type split | **Resolved**, summary signature corrected to take `symbol` (§R2) |
| O9 | Capacity & page sizes | **Resolved**; enforcement corrected to atomic (§R9.1) |
| O10 | Date-only | **Resolved** except the tolerance width — see O10b |
| O11 | Input limits | **Resolved, conditional** on rejecting malformed Unicode and control characters; otherwise the 8 KiB limit does not hold (§R10.2, §R10.3) |

### Open — require Product Owner approval before TASK-049

| # | Decision | Recommendation | Consequence of the alternative | Blocks |
| --- | --- | --- | --- | --- |
| **O6** | Storage primitive | **SQLite-backed per-user Durable Object** (§R7.2) | KV cannot meet the no-silent-lost-update requirement; D1 can, but adds a relational DBMS and schema migrations | 049 |
| **O6c** | Does a SQLite database embedded in a Durable Object honour `ARCHITECTURE.md` §4.2 ("no relational DBMS")? | **Yes** — no separate database service, no connections, no external schema deployment; but the project does start running SQL | A "no" forces Option 1 (accepting silent lost updates, needing R7.1 to be relaxed) or a different design entirely | 049 |
| **O10b** | Future-date tolerance | **`todayUTC + 1 day`** (bounded, no client trust, §R6.2) | Exact per-user timezone requires a new user-settings concept and still trusts a client-supplied zone; strict UTC rejects legitimate entries for much of the world | 050 |
| **O9b** | Keep caps at 200/symbol and 1,000 symbols/user | **Keep** — worst case 1,268 MB/user fits the 10 GB per-object limit; only ~3 such users fit the account-wide 5 GB free tier, but realistic usage is 2.9 MB/user (~1,739 users) | Lower caps shrink the implausible worst case; higher caps approach the per-object limit | 049 |
| **O12** | Durable Object **jurisdiction** (`eu` / `us` / none) | **Decide before the first write.** Default if unanswered: none, matching current KV usage | Changing it later changes every object ID and orphans existing research. This is effectively irreversible | 049 |
| **O13** | Add `MAX_USER_ID_LENGTH` (256) at the authentication boundary | **Yes, as a separate small task** — a pre-existing gap (an over-long Access `sub` can exceed KV's 512-byte key limit for the two *existing* documents) | Leaving it means an unbounded `sub` is still a latent failure for watchlists/target-prices; research itself is unaffected via `idFromName` | — (independent) |
| **O14** | Add `@cloudflare/vitest-pool-workers` as a devDependency for real workerd/storage tests | **Yes** — cases 12-16 (§R13.1) are unprovable without it; the alternative is a scripted `wrangler dev` check with weaker CI value | Without it, transaction and isolation guarantees stay untested in CI | 049 |
| **O15** | Accept a **second Worker script** (`watchlist-research-store`) and a two-process `npm run dev` | **Yes** — it is the only shape `adapter-cloudflare` and `getPlatformProxy` support (§R7.7) | Avoiding it means abandoning Durable Objects under this adapter, or migrating the build to a different Cloudflare/SvelteKit integration | 048a, 049 |

**Nothing in Part II is approved.** "Done" for this follow-up means the analysis
and documentation are complete. TASK-048 may begin only for the pure-domain
scope once O1-O11 are confirmed; **TASK-049 must not begin until O6, O6c, O12,
and O15 are decided and the 048a spike has returned a positive verdict.**

---

## R15. Follow-up acceptance trace

| Follow-up completion criterion | Where addressed |
| --- | --- |
| All product rules and the 21-case matrix preserved, with the corrected highest-checkpoint anchor | §R1, §R3, §4.2 (unmodified), §R13.1 cases 1-4 |
| Persistence compared against the no-silent-lost-update requirement, with a concrete transactional design and verified or explicitly unresolved runtime integration | §R7.1, §R7.2, §R7.3, §R7.7 (U1-U5 + spike) |
| Revision, retry, capacity, summary and pagination semantics coherent and testable | §R8, §R9, §R7.4, §R13.1 cases 12-15 |
| Byte budgets empirically checked; security boundaries explicit | §R10.1-§R10.6 (all measured) |
| Date-only timezone policy proposed with trade-offs | §R6 |
| Frontend loading states and independent request lifecycles unambiguous | §R12.1-§R12.3 |
| Shared domain types and API contracts internally consistent | §R2, §R11 |
| Revised task sequence and test strategy documented | §R13.1-§R13.3 |
| Remaining decisions and blockers explicitly presented | §R14 |
| No production code, storage schema, Worker configuration, API or UI changed | Only this file, `ARCHITECTURE.md` §35's reference, and the two task files were touched |

---

# Part III — TASK-048 implementation notes (Revision 2a)

**Status: the pure domain below is implemented. Nothing else is.** There is no
storage, repository, Durable Object, API, UI, or production wiring, and no
unapproved infrastructure decision (O6, O6c, O12, O15) has been acted on.
Where this part conflicts with Part II, **this part is authoritative**; the
original TASK-047 history in Parts I and II is preserved unmodified apart from
the supersession markers.

## R16. What is implemented, and what changed

### R16.0 Module map (`src/lib/shared/`, pure, client-safe)

| Module | Responsibility |
| --- | --- |
| `fiscalPeriod.ts` | `FiscalPeriod`, labels, 1900–2100 bounds, runtime guards, defensive copy |
| `research.ts` | Domain types (`ResearchReviewCore`, `IdentifiedResearchReview`, `ResearchReviewRecord`, drafts, `ResearchSummary`), limits and capacity/pagination *policy constants*, typed result and error codes |
| `researchSchedule.ts` | `checkpointOf`, `nextAutomaticReviewPeriod`, `compareFiscalCheckpoints`, `compareOverrideToAutomatic`, `suggestedReviewFrequency` |
| `researchSummary.ts` | `compareReviewOrder`, `selectCurrentReview`, `selectEarningsAnchor`, `effectiveReviewFrequency`, `deriveResearchSummary(symbol, reviews)` |
| `researchLifecycle.ts` | `appendReview`, `editCurrentReview` — the single implementation of the lifecycle rules |
| `researchValidation.ts` | Date, text, URL, fiscal-period, symbol, id, instant, and draft validation with typed results |

Nothing here imports Svelte, SvelteKit, `$lib/server`, KV, SQL, a provider, or
a clock, and nothing keeps module state. The identity of a review (`id`) and its
creation instant (`createdAt`) are **injected** by the caller. The only
existing code reused is `parseStockSymbol` (no second symbol grammar).

### R16.1 Resolved-frequency semantics (supersedes §5.3, §R4.2 T7, §R4.3)

Revision 2 had two rules that cannot both hold: §R4.2 T7 says a backdated
append must not change the live frequency, while §5.3/§R4.3 define the live
frequency as the newest review *anywhere in history* that declares one. Example:
August annual review, November current event-driven review with the frequency
omitted, then a backdated October quarterly review — the lookup rule would flip
the live frequency to quarterly.

**Replacement rule.** A review's frequency is **resolved when the review is
constructed and stored on it**. The **current review alone** is authoritative
for the live frequency; derivation never searches older reviews.

| Situation | Resolved frequency stored on the new review |
| --- | --- |
| Append, field **omitted** | The chronological predecessor's resolved frequency (the previous current review for a new current review; the immediately preceding review for a backdated one). None if there is no predecessor |
| Append, field **`null`** | None — explicitly cleared |
| Append, a value | That value |
| Edit current | The draft **must** state `null` or a value (the UI echoes the existing value to preserve it). Omission is rejected as `REQUIRED` |
| Edit demotes the current review | The newly current review supplies its own stored frequency; the edited review keeps its own |

**Clarification recorded (proposed in TASK-048 §5, implemented):** explicit
`null` **clears** the frequency and is distinct from omission (which inherits).
This replaces Revision 2's "`null` is the same as absent, falling back to the
last declared frequency". It also applies to `POST`, not only `PUT`. No binding
requirement conflicts with it. Because a stored value is already resolved, no
review ever depends on another review's frequency, so editing one review cannot
silently change another.

Thesis-based frequency suggestions remain input assistance only
(`suggestedReviewFrequency`); no domain function applies them.

### R16.2 Pure summary, versioned summary later (supersedes §R2's `revision` field)

`ResearchSummary` is pure domain information and has **no** `revision`.
`deriveResearchSummary(symbol, reviews)` returns `undefined` for an empty
history and never fabricates a revision. A `VersionedResearchSummary`
(`ResearchSummary` plus the storage revision) is a storage/transport concern for
TASK-049/050. Business plan snapshots (`effectivePlannedPeriod`) are domain data
on `ResearchReviewRecord` and are unrelated to storage revision metadata.

Summary fields: `symbol`, `thesisStatus`, `reviewFrequency?`,
`lastFundamentalReviewDate`, `lastReviewedEarningsPeriod?` (the anchor, original
stored label), `nextReviewPeriod?`, `nextReviewPeriodSource?`
(`'automatic' | 'override'`), `currentReviewId`, `reviewCount`. The caller must
supply the **complete** history; a paginated subset yields a wrong summary.

### R16.3 Source URL canonical byte cost (corrects §R10.3, §R10.5)

Measured with `JSON.stringify` + `TextEncoder` (Node 24): `URL.href` is always
ASCII, **but** a literal `\` survives normalization in a query or fragment
(`https://a.com/#\` stays `…#\`) and costs **two** JSON bytes. A 2,048-character
backslash fragment therefore costs 4,083 bytes, and a maximal create body
(3-byte BMP Monitoring Focus and Comment plus that URL) measures **8,197 bytes —
five over the 8 KiB cap**. §R10.3's "worst legal 6,167 with 2,025 B headroom"
did not hold for that input.

**Implemented rule (needs Product Owner confirmation — see R16.7):** after
normalization, a Source URL containing `\` or `"` is rejected
(`URL_UNSAFE_CHARACTER`). `"` cannot occur in a normalized href; `\` essentially
never occurs in real URLs (the encoded `%5C` is accepted; a backslash in the
*path* is already normalized to `/`). With that rule every accepted URL costs
exactly one byte per character plus the two quotes (asserted over a sweep of
awkward URLs), and the worst legal body is **6,164 bytes** with the
representative create body (2,028 B headroom).

Measured representative create body (all fields, UUID `clientRequestId`,
7-digit `expectedRevision`; the real DTO is TASK-050):

| Content | Bytes | Fits 4,096 | Fits 8,192 |
| --- | --- | --- | --- |
| Empty free text (fixed overhead) | 366 | yes | yes |
| ASCII maximal (250 / 1,000 / 2,048) | 3,664 | yes | yes |
| `"`, `\`, `ÿ`, or astral pairs (2 B per unit) | > 4,096 | no | yes |
| BMP U+0800–U+FFFF text (3 B per unit), ASCII URL | 6,164 | no | yes |
| Same, with a backslash fragment URL (**now rejected**) | 8,197 | no | **no** |
| Lone surrogates or C0 controls (**rejected**) | 9,914 | no | no |

Tests that must await the DTO/route contract (TASK-050): an exactly 8,192-byte
body accepted and 8,193 rejected with `413`; the 4,096/4,097 pair on an existing
endpoint unchanged; and the documented fact that a non-canonical escaped
encoding of a small value is subject to the raw byte cap. No request-body limit
was changed.

### R16.4 Validation behavior (exact)

* **Order for free text:** type check → (URL only) raw-length guard of 8,192 →
  scan the **raw** value for lone surrogates and controls → (comment only) CR and
  CRLF → LF *before* the scan → trim → measure → store. Scanning precedes
  trimming because `trim()` strips `\t \n \v \f \r` and would hide edge controls.
* **Rejected:** lone surrogates; C0 (U+0000–U+001F), DEL, C1 (U+0080–U+009F),
  **including TAB**. LF is allowed only in the comment.
* **Lengths** are UTF-16 code units after normalization and trimming: Monitoring
  Focus 250, Comment 1,000, Source URL 2,048 **after `URL.href`**. No NFC/NFKC
  normalization; no HTML interpretation.
* **Absence:** `undefined`, `null`, or text that is empty after trimming all
  normalize to an absent value.
* **Source URL:** absolute `http`/`https` only, no credentials (`user@`, `:pw@`),
  never fetched; the stored value is the normalized href, never the raw input.
  The 8,192-character raw guard equals the future transport cap and exists only
  to keep this pure validator bounded.
* **Review date:** strict `YYYY-MM-DD`, real calendar date (1900/2100 are not
  leap years, 2000 is), 1900–2100, pure string arithmetic, no `Date`.
* **Caller-supplied identity:** `id` is 1–64 characters of `[A-Za-z0-9_-]`;
  `createdAt` must be the canonical `toISOString()` form so string comparison is
  chronological.
* **Future dates (O10b) are deliberately not checked here.** They depend on a
  clock. The proposed (still **unapproved**) rule is: reject `reviewedAt` after
  `todayUTC + 1 day` using the server clock only; authoritative enforcement is
  deferred to TASK-050, where the clock is injected into the application service.
* **Capacity** (200 reviews/symbol, 1,000 symbols/user, page 20/max 25) exists
  only as policy constants. Atomic enforcement is TASK-049; the pure lifecycle
  does **not** enforce or simulate it.

### R16.5 Lifecycle, overrides and snapshots (as implemented)

* `appendReview` and `editCurrentReview` are the one implementation of §R4.2
  T1–T11 with the frequency correction above. The future transactional store and
  the client preview must call them rather than duplicate the rules.
* **New current review, override omitted:** EARNINGS clears the previous override
  (T1); EVENT_DRIVEN inherits it only if the resolved frequency is unchanged
  (T2), otherwise clears it (T3). Explicit period sets; explicit `null` clears.
* **Non-current append:** never changes the current review's thesis, frequency or
  override; its own explicit override is retained as history only. It may
  advance the anchor and therefore recompute an *automatic* live plan (§R3.2d).
* **Edit current:** only the current review may be edited; `id` and `createdAt`
  are preserved; both `reviewFrequency` and `nextReviewPeriodOverride` must be
  stated explicitly (`null` or a value). Anything else is `REVIEW_NOT_CURRENT` /
  `REVIEW_NOT_FOUND`.
* **Overrides** at the same or an earlier checkpoint than the automatic result
  are valid; `compareOverrideToAutomatic` classifies them for a future warning.
* **Snapshots:** `effectivePlannedPeriod` on the appended or corrected review is
  the live plan immediately after that mutation (for a backdated append: derived
  from the unchanged current review). No other review's snapshot is ever
  rewritten, and snapshots are never read by scheduling or summary derivation.
* Existing reviews are returned by reference; inputs are never mutated; results
  carry no storage metadata.

### R16.6 Information a later detail endpoint needs to preview a correction

A correction of the current review can change which review is current (editing
`reviewedAt`) and the earnings anchor (editing `reviewType` or `reportingPeriod`).
Both are re-derived by running the shared functions over the history with the
draft applied, which needs the **complete** history of the symbol reduced to
`id`, `createdAt`, `reviewedAt`, `reviewType`, `reportingPeriod`, `thesisStatus`,
`reviewFrequency`, `nextReviewPeriodOverride` (free text is not required). A
server may instead return two derived alternatives computed over the history
**without** the current review: the review that becomes current if it is demoted
(`selectCurrentReview(rest)`) and the anchor that remains if it stops
contributing (`selectEarningsAnchor(rest)`). A loaded history *page* is never
sufficient. No endpoint or transport shape is decided here.

### R16.7 Decisions still requiring the Product Owner

| # | Decision | State |
| --- | --- | --- |
| O10b | Future-date tolerance (`todayUTC + 1 day`) | Open; deferred to TASK-050 |
| **O16** | Reject a normalized Source URL containing `\` (implemented to keep every accepted payload within 8 KiB) versus raising the research cap by a few hundred bytes, or counting the URL limit in canonical JSON bytes | **New.** Implemented as the least invasive option; confirm or choose an alternative before TASK-050 |
| **O17** | Explicit `null` clears the frequency; `PUT` must state frequency and override explicitly | Implemented as the task's proposed clarification; confirm |
| O6, O6c, O9b, O12, O13, O14, O15 | Persistence and infrastructure decisions | Unchanged, still open; **not** acted on |

---

# Part IV — TASK-048a spike verdict (Revision 2b)

Full report: [`durable-object-compatibility-spike.md`](./durable-object-compatibility-spike.md)
(verbatim fixtures: [`durable-object-compatibility-spike-fixtures.md`](./durable-object-compatibility-spike-fixtures.md)).
Parts I-III are preserved unchanged. Nothing below approves any decision.

## R17. Spike verdict

**PASS (local feasibility).** On the installed toolchain (wrangler 4.128.0, workerd 1.20260831.1,
adapter-cloudflare 7.2.9, SvelteKit 2.70.3) a SQLite-backed Durable Object in a separate Worker was
called through a `script_name` binding via typed RPC from the real application in `npm run dev`
(`getPlatformProxy`, separate `wrangler dev` process required) and in the built app under local
workerd. Conflict detection, rollback, unique retry key, atomic capacity, user isolation, read-after-write
and persistence all passed on real SQLite (50 repetitions per concurrency case, in each runtime).
Remote deployment is **not** verified.

| §R7.7 item | Outcome |
| --- | --- |
| U1 typed namespace | `wrangler types -c wrangler.jsonc -c <storage-worker config>` emits `DurableObjectNamespace<import(...).ResearchStore>`; a single `-c` yields an untyped namespace. `npm run gen` must pass both; `check`/`build` need no change |
| U2 `getPlatformProxy` | RPC works; second process required; thrown-error text is unreliable in this path (map all thrown errors generically) |
| U3 `isWellFormed()` | Present in workerd 1.20260831.1 |
| U4 test tooling | **O14 recommendation changed:** `@cloudflare/vitest-pool-workers@0.23.0` is deprecated and its workerd rejects the project's compatibility date; `@cloudflare/vitest-plugin@1.10.2` works (single and cross-script), but bundles its own beta miniflare/workerd and was not tried inside the repository's Vitest projects |
| U5 two Workers | Local supervised workflow demonstrated; remote deploy order, migrations and "no public URL" unverified |

**Corrections to Revision 2 figures.** (1) Local cursor metrics show index writes are counted in `rowsWritten` and
`COUNT(*)` reads O(N) rows, so the §R7.8 "~6 rows read per append" holds only for small N; billing equivalence is
unverified. (2) Cloudflare's limits page is internally inconsistent about the Free per-object storage limit (10 GB vs 1 GB);
the §R7.8 worst case (1,268 MB) is above 1 GB. (3) Workerd cannot emulate jurisdictions locally.

**Still open (PO):** O6, O6c, O9b, O10b, O12, O13, O14, O15; **O16** and **O17** are recommended and awaiting explicit
confirmation. TASK-049 must not start before the PO approves storage, the SQLite exception, jurisdiction, test strategy and
two-Worker operations, and acknowledges gates G1-G3 of the spike report.

### Part IV — TASK-048b operational verification (partial; supersession notes)

Report: `docs/architecture/durable-object-remote-operational-verification.md` (verdict **CONDITIONAL**; no remote action was taken).

- **Experimentally established (local, isolated copy of the repository):** `@cloudflare/vitest-plugin@1.10.2` coexists with the project's Vitest 4.1.11 setup, runs single-Worker and cross-script real-SQLite tests repeatably (10/10 each) and leaves existing test discovery unchanged (48 files / 1,187 tests). Local append cost with a maintained counter is 4 rows read / 5 rows written; with `COUNT(*)` it is N+~4 read. `databaseSize` updates inside a transaction and rolls back with it, so an atomic size-budget admission check is feasible.
- **Supersedes** §R7.8's "~6 rows read per append" (use maintained counters) and the unqualified 10 GB per-object assumption (the limits FAQ states 1 GB on Free; keep 1 GB as the planning ceiling). The 1,000 × 200 cap worst case (~1.27 GB) exceeds that ceiling, so a technical storage budget (proposed 500 MB, **not** an approved rule) is needed in addition to the business caps.
- **Still not established:** account entitlements (G1), EU jurisdiction (G2), remote deployment and private-access evidence (G3/G7), remote/billing measurements (G4), PITR (G6). These are **proposed architecture, not facts**, until the PO approves and runs the remote steps.
- O6, O6c, O12, O14-O17 remain recommendations awaiting explicit PO confirmation; TASK-049 must not start.

### Part V — TASK-048b continuation: PO decisions and remote results (2026-12-11)

Authoritative detail: `docs/architecture/durable-object-remote-operational-verification.md` Part B (still **CONDITIONAL**).

- **Decisions recorded as approved:** O6, O6c (Watchlists and Target Prices stay in KV; no migration), O14 (`@cloudflare/vitest-plugin@1.10.2`), O15, O16, O17, a 500,000,000-byte per-user DO storage budget (atomic, never auto-deleting; storage-neutral/reducing corrections must stay possible) and atomically maintained counters (no independent mutable projection). **O12:** EU preferred; condition met on the Free account; final confirmation still required before any production Research write. O10b and O13 remain open.
- **Remote facts (supersede the "unverified" statements in Part III/IV):** two-Worker ordered deployment, cross-script RPC, compatible redeployment, 30/30 correctness repetitions, EU namespace acceptance, remote SQL counters equal to local, and atomic size-budget admission all verified on Free. Worker-level private access shows the platform error 1042 for the storage Worker's workers.dev/short preview URLs.
- **Still not facts:** PITR restoration, billing equivalence of counters, the per-object 1 GB vs 10 GB limit (1 GB remains the planning ceiling), and cleanup.

### Part VI — TASK-048b final phase (2026-12-11)

Authoritative detail: `docs/architecture/durable-object-remote-operational-verification.md` Part C (verdict **CONDITIONAL**).

- **O12 decided:** EU jurisdiction is the final production jurisdiction; production Research Durable Objects use `jurisdiction("eu")` exclusively with no fallback to the default namespace; changing it later needs an explicit migration strategy (a different jurisdiction is a different, empty object). Local development is the only place the default namespace may be used, through an explicit dev-only switch.
- **Storage rules retained:** 500,000,000-byte budget; 1 GB planning ceiling (discrepancy accepted); atomic maintained counters. Storage-neutral and reducing corrections must stay possible: decide by **logical** size delta; use physical `databaseSize` as the budget gate for growth only.
- **PITR verified experimentally** (Free account, synthetic object): restore to a `getCurrentBookmark()` bookmark returned records, revisions and counters to the earlier consistent state, writes resumed, and an unrelated object was unaffected. Post-bookmark retry keys are forgotten and revisions move backwards. Time-based bookmarks failed with "no history" and the undo path and 30-day retention are untested; recovery stays an operator-only procedure.
- **Resources:** temporary Workers deleted and verified unreachable (platform error 1042). Residual limitations (billing equivalence, dashboard usage, residency as documented guarantee only) are listed in report §28. TASK-049 is not released.
