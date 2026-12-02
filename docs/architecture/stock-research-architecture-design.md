# Stock Research — Domain Model and Architecture Design (TASK-047)

Status: **Design proposal.** No production code, schema, storage, API, or UI
described here exists yet.

This document is the deliverable of TASK-047. It is an analysis and design
document only. Nothing in it is implemented, and nothing in it changes an
accepted architectural decision in `ARCHITECTURE.md`.

**How to read this document.** Every statement is labelled:

| Label | Meaning |
| --- | --- |
| **Binding** | Already decided by the Product Owner in TASK-047 §1-§6. Not open for redesign here. |
| **Current** | Verified fact about code that exists today, with a file reference. |
| **Proposed** | This document's recommendation. Not approved. |
| **Open** | A decision this document cannot make. Listed in §11 (PO decision register). |

Verification date for all external-platform claims: **2026-12-02**. Sources
are listed in §6.8.

---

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
