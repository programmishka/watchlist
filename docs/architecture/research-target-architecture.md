# Stock Research — Target Architecture

> **Status: accepted target design; persistence infrastructure, REST API and the first UI part implemented.**
> Implemented: the pure Research domain in `src/lib/shared/` (TASK-048), the Research
> persistence infrastructure (TASK-049) and the application services and REST API (TASK-050): the private storage Worker with its SQLite-backed
> Durable Object, the application-owned repository and adapter, local development and the
> integration tests. It is described in [`ARCHITECTURE.md`](../../ARCHITECTURE.md#83-research-storage-and-api-implemented-not-deployed)
> and [`docs/development/research-api.md`](../development/research-api.md). It is **in production since release
> 4.0.0** (TASK-058, 2026-12-24). TASK-051 added the first UI part (per-stock status indicators and the detail drawer, realized in
> [`ARCHITECTURE.md` §10.6](../../ARCHITECTURE.md#106-research-workspace-indicators-and-detail-drawer)).
> TASK-052 added the Research Overview and TASK-053 the read-only review history in the drawer (both realized in the same section). The running production system is
> described in [`ARCHITECTURE.md`](../../ARCHITECTURE.md); parts of this design that it does not describe are
> not implemented.
>
> This document is the **authoritative** consolidated description of the accepted Research
> target design. It replaces reading the revision chain in
> [`stock-research-architecture-design.md`](stock-research-architecture-design.md), which is
> kept as the historical record of alternatives and reasoning, together with the spike
> reports listed in [§15](#15-evidence-and-history).

Every normative statement carries one of these labels:

| Label | Meaning |
| --- | --- |
| **Accepted** | Approved by the Product Owner, or a binding requirement from a PO-authored task. Source given. |
| **Implemented** | Exists in the repository today (pure domain; persistence infrastructure by TASK-049), with file reference. Realized parts are described in `ARCHITECTURE.md`, not here. |
| **Proposed** | Recommended design detail that has **not** been explicitly approved. Final shape decided in the named task. |
| **Open** | Undecided. Listed in the [decision register](../decisions/README.md#research-decision-register). |

---

## 1. Purpose and scope

Stock Research adds qualitative, documented fundamental reviews to the existing
Valuation workspace:

- a history of reviews per stock (earnings reviews and event-driven reviews);
- a current thesis status (*Intact*, *Under observation*, *At risk*);
- a review plan based on fixed fiscal reporting checkpoints;
- a Research view and overview for the active Watchlist.

**Accepted product requirements** (TASK-047 §1–§6, re-confirmed by the TASK-047 follow-up):

| # | Requirement |
| --- | --- |
| B1 | Research identity is **authenticated user + canonical stock symbol**, independent of Watchlist membership. |
| B2 | Symbols use the existing `parseStockSymbol` normalization and grammar. There is no second grammar. |
| B3 | One Research history per user and symbol, shared by all Watchlists. Users are isolated. |
| B4 | Removing a stock or deleting a Watchlist never deletes Research; re-adding the stock restores access. |
| B5 | Stocks without Research are **Not assessed**. No migration and no fabricated reviews. |
| B6 | Research and Valuation are independent. Research never changes Target Price, Investment Factor or Savings Amount, and never invalidates an allocation. |
| B7 | Price, currency, Target Price and distance are read from Valuation data and never duplicated into Research records. |
| B8 | All UI labels and documentation are in English ("Under observation", never "Monitor"). |

**Non-goals for version 4.0.0:** calendar due-date indicators, notifications, earnings
calendars, report retrieval or storage, monitoring tags, numeric quality scores,
cross-Watchlist or cross-user aggregation, allocation changes, provider changes, Research
export or import, and deletion or editing of historical reviews. Deferred ideas are tracked in
the [roadmap](../ROADMAP.md#deferred-ideas).

---

## 2. Domain model (Implemented)

Source: `src/lib/shared/fiscalPeriod.ts`, `research.ts`.

```ts
type FiscalPeriodLabel = 'Q1' | 'Q2' | 'Q3' | 'Q4' | 'H1' | 'H2' | 'FY';
interface FiscalPeriod { fiscalYear: number /* 1900..2100 */; period: FiscalPeriodLabel }

type ReviewType      = 'EARNINGS' | 'EVENT_DRIVEN';
type ThesisStatus    = 'INTACT' | 'UNDER_OBSERVATION' | 'AT_RISK';
type ReviewFrequency = 'ANNUALLY' | 'SEMI_ANNUALLY' | 'QUARTERLY';
type ReviewDate      = string; // 'YYYY-MM-DD', calendar date, no timezone

interface ResearchReviewCore {
  reviewedAt: ReviewDate;
  reviewType: ReviewType;
  reportingPeriod?: FiscalPeriod;          // required for EARNINGS; context only for EVENT_DRIVEN
  thesisStatus: ThesisStatus;
  reviewFrequency?: ReviewFrequency;       // resolved value stored on the review (§4.3)
  nextReviewPeriodOverride?: FiscalPeriod;
  monitoringFocus?: string;
  comment?: string;
  sourceUrl?: string;
}
interface IdentifiedResearchReview extends ResearchReviewCore {
  id: string;         // injected by the caller
  createdAt: string;  // canonical ISO-8601 UTC instant, injected by the caller
}
// ResearchReviewRecord additionally carries effectivePlannedPeriod (the plan snapshot, §4.5).
```

Invariants:

- `NOT_ASSESSED` is **never stored**. It is derived only when an authoritative read has
  confirmed that no reviews exist (O1, Accepted).
- An `EARNINGS` review requires `reportingPeriod`. An `EVENT_DRIVEN` review may carry one as
  context, but it never contributes to the earnings anchor.
- Stored period labels are kept as entered: `Q4` is never rewritten to `FY`, `Q2` never to
  `H1`.
- `reviewedAt` is compared as a string and never converted through `Date` or a timezone.
  `createdAt` is an audit instant and is never shown as the review date.
- **Storage metadata never enters the domain.** Revision numbers, sequence numbers and retry
  keys/hashes belong to the storage and transport boundary (O8, Accepted). `ResearchSummary`
  has no revision. A `VersionedResearchSummary` is a later storage/transport type.
  `effectivePlannedPeriod` is business data, unrelated to revision metadata.
- The pure modules import no Svelte, SvelteKit, server module, storage, provider or clock,
  and keep no module state.

---

## 3. Fiscal review scheduling (Implemented, Accepted)

Scheduling uses **fixed fiscal reporting checkpoints**, never elapsed calendar time and never
the review date. Fiscal-year labels are company-specific and never inferred from a calendar
date.

```text
period → checkpoint           frequency      → allowed checkpoints
Q1 → 1                        ANNUALLY       → {4}
Q2, H1 → 2                    SEMI_ANNUALLY  → {2, 4}
Q3 → 3                        QUARTERLY      → {1, 2, 3, 4}
Q4, H2, FY → 4

next = smallest allowed checkpoint > anchor checkpoint, same fiscal year;
       otherwise the smallest allowed checkpoint of fiscal year + 1.
Output labels: checkpoint 4 → FY (always); semi-annual 2 → H1; quarterly n → Qn.
Rollover beyond fiscal year 2100 → no automatic period.
```

**Authoritative matrix** (anchor → next automatic review period):

| Anchor | Annually | Semi-annually | Quarterly |
| --- | --- | --- | --- |
| Q1 FY2026 | FY2026 | H1 FY2026 | Q2 FY2026 |
| Q2 FY2026 | FY2026 | FY2026 | Q3 FY2026 |
| H1 FY2026 | FY2026 | FY2026 | Q3 FY2026 |
| Q3 FY2026 | FY2026 | FY2026 | FY2026 |
| Q4 FY2026 | FY2027 | H1 FY2027 | Q1 FY2027 |
| H2 FY2026 | FY2027 | H1 FY2027 | Q1 FY2027 |
| FY2026 | FY2027 | H1 FY2027 | Q1 FY2027 |

No anchor or no frequency means no automatic period. Implementation:
`nextAutomaticReviewPeriod` in `src/lib/shared/researchSchedule.ts`, tested table-driven
over all 21 cases.

Thesis-based frequency **suggestions** are input assistance only (Intact → Annually,
Under observation → Semi-annually, At risk → Quarterly; `suggestedReviewFrequency`). No
domain function applies them, and the UI must not overwrite a deliberate choice with them.

---

## 4. Review history semantics

### 4.1 Current review and earnings anchor (Implemented, Accepted O2)

Two **independent** selections:

| Concept | Rule |
| --- | --- |
| **Current review** (current thesis, current override, current frequency) | Maximum under `(reviewedAt DESC, createdAt DESC, id DESC)` |
| **Earnings anchor** (last reviewed earnings period) | Among `EARNINGS` reviews: the highest `(fiscalYear, checkpoint)`. Ties are broken by review order only to choose which stored label to report |

So a later-recorded analysis of *older* earnings never moves the plan backwards. A backdated
earnings review with a *higher* checkpoint can move the anchor forward without becoming
current.

### 4.2 Write intents (Implemented, Accepted O7)

There are exactly two write intents and no deletion:

- **Append** a new review. All earlier reviews are preserved.
- **Edit the current review** in place. Its `id` and `createdAt` are kept. Non-current
  reviews are immutable.

Implementation: `appendReview` and `editCurrentReview` in `researchLifecycle.ts`. These are
the **only** implementation of the lifecycle rules: the future store and the client preview
must call them rather than reimplement them.

### 4.3 Resolved frequency and explicit intent (Implemented, Accepted O17)

A review's frequency is **resolved when the review is built and stored on it**. Only the
current review determines the live frequency; derivation never searches older reviews.

| Situation | Resolved frequency stored on the review |
| --- | --- |
| Append, field omitted | The chronological predecessor's resolved frequency (none if there is no predecessor) |
| Append, field `null` | None (explicitly cleared) |
| Append, value | That value |
| Edit current | The draft **must** state `null` or a value; omission is rejected (`REQUIRED`) |

`nextReviewPeriodOverride` follows the same explicit-intent rule on edit: it must be stated
as `null` (clear) or a period (set).

### 4.4 Override lifecycle (Implemented, Accepted O3–O5 as refined by TASK-048)

The override is a field **on a review**, and only the current review's override is used:

```text
nextReviewPeriod       = currentReview.nextReviewPeriodOverride ?? nextAutomaticReviewPeriod(anchor, frequency)
nextReviewPeriodSource = 'override' | 'automatic' | none
```

| Situation | Effect |
| --- | --- |
| New current `EARNINGS` review, override omitted | The previous override is not inherited; the plan is automatic. |
| New current `EVENT_DRIVEN` review, override omitted, resolved frequency unchanged | The previous override is inherited. |
| New current `EVENT_DRIVEN` review, override omitted, frequency changed | The override is cleared; the plan is automatic. The UI must show both and allow re-entry. |
| Explicit period / explicit `null` on append or edit | Sets / clears the override. |
| Backdated append (does not become current) | Never changes the current thesis, frequency or override. Its own override is kept as history only. It may advance the anchor and therefore recompute an *automatic* plan. |
| No anchor or no frequency | No automatic plan; a manual override is still allowed. |
| Override at the same or an earlier checkpoint than the automatic result | Allowed and stored verbatim; `compareOverrideToAutomatic` classifies it so the UI can warn. |
| Override outside 1900–2100 | Invalid. |

### 4.5 Plan snapshots (Implemented, Accepted O7)

`effectivePlannedPeriod` on a review records **the live plan immediately after the mutation
that created or last corrected that review**. For a backdated append it is derived from the
unchanged current review. No other review's snapshot is ever rewritten, and snapshots are
never read by scheduling or summary derivation. They are a record, not an input. The UI must
label them as such ("Plan after this entry"), never as "Next review".

### 4.6 Summary (Implemented)

`deriveResearchSummary(symbol, reviews)` returns `undefined` for an empty history, otherwise:
`symbol`, `thesisStatus`, `reviewFrequency?`, `lastFundamentalReviewDate`,
`lastReviewedEarningsPeriod?` (anchor, original label), `nextReviewPeriod?`,
`nextReviewPeriodSource?`, `currentReviewId` and `reviewCount`. The caller must pass the
**complete** history; a paginated subset produces a wrong summary.

To preview the effect of correcting the current review, the client needs either the complete
history reduced to the scheduling fields (`id`, `createdAt`, `reviewedAt`, `reviewType`,
`reportingPeriod`, `thesisStatus`, `reviewFrequency`, `nextReviewPeriodOverride`), or two
server-derived alternatives computed without the current review: the review that would
become current, and the anchor that would remain. A loaded history page is never enough. The
transport shape is implemented by TASK-050 (`previewContext` of the detail response and
`shared/researchPreview.ts`; see the [API contract](../development/research-api.md#7-previews-for-task-051)).

---

## 5. Validation and content rules (Implemented; Accepted O11, O16)

Source: `researchValidation.ts`.

| Field | Rule |
| --- | --- |
| `reviewedAt` | Strict `YYYY-MM-DD`, real calendar date, years 1900–2100, pure string arithmetic |
| `monitoringFocus` | ≤ 250 UTF-16 code units after trimming; no control characters |
| `comment` | ≤ 1,000 code units after CR/CRLF → LF and trimming; LF is the only allowed control character |
| `sourceUrl` | Absolute `http`/`https` only; no credentials; normalized with `URL.href`; ≤ 2,048 characters **after** normalization; rejected if the normalized form contains `\` or `"` (O16); stored as the normalized form; **never fetched by the server** |
| All free text | Lone surrogates and C0/DEL/C1 controls (including TAB) are rejected. The raw value is scanned before trimming. No Unicode normalization; plain text only. Empty after trimming means absent. |
| Caller-supplied identity | `id` is 1–64 characters of `[A-Za-z0-9_-]`; `createdAt` is a canonical `toISOString()` value |

**Future dates (O10b, Accepted and Implemented by TASK-050).** The pure validator does not check for future
dates, because that needs a clock. The rule rejects `reviewedAt` later than *today (UTC) + 1 day*, using only
the injected server clock: real time zones run at most 14 hours ahead of UTC, so this never rejects a legitimate
local "today". A per-user time zone setting was not chosen. The rule is `shared/researchDatePolicy.ts`, applied by
`ResearchMutationService` to append and correction.

Display rules: plain text only (no `{@html}`), `white-space: pre-wrap`, and links rendered
with `rel="noopener noreferrer nofollow"`.

---

## 6. Persistence target (Accepted O6, O6c, O12, O15; implemented by TASK-049)

> **Implementation status:** realized by TASK-049 and now described in
> [`ARCHITECTURE.md`, Research storage](../../ARCHITECTURE.md#83-research-storage-and-api-implemented-not-deployed).
> This section keeps the reasoning and the accepted rules; where the two differ, `ARCHITECTURE.md`
> describes the code. Nothing is deployed.

### 6.1 Storage primitive

| Aspect | Decision |
| --- | --- |
| Storage | **One SQLite-backed Durable Object per authenticated user**, holding all of that user's Research (O6, Accepted 2026-12-11). |
| Why not KV | The binding requirement below needs atomic read-check-write. KV has no compare-and-swap, so a revision pre-check on KV cannot close the lost-update window. |
| Why not one object per symbol | An overview would need up to 1,000 object requests, and no single object could enforce the per-user symbol cap. |
| Why not D1 | Technically capable, but it adds a separate relational database service with schema migrations as a deployment artifact. Embedded SQLite in a Durable Object was accepted as compatible with the "no relational database service" constraint (O6c, Accepted). |
| Valuation data | Watchlists and Target Prices **stay in KV**. No migration (O6c, Accepted). |

**Binding requirement** (TASK-047 follow-up): *A successfully acknowledged Research review must
not be silently lost through a concurrent create or edit. A stale edit must not overwrite a
newer accepted correction without detection.* UI single-flight guards, eventual consistency,
revision pre-checks and retry IDs do not, on their own, satisfy this.

### 6.2 Separate storage Worker and integration

`@sveltejs/adapter-cloudflare` generates a Worker that exports only `default` and cannot
export Durable Object classes, and `getPlatformProxy` requires a Durable Object binding to name
another script. The only supported shape is therefore a **second Worker** (O15, Accepted):

```mermaid
flowchart LR
    subgraph app["Worker 'watchlist' (adapter-generated)"]
        routes["Research routes"] --> service["ResearchService"]
        service --> repoIf["ResearchRepository (interface)"]
        repoImpl["DurableObjectResearchRepository"] -.->|implements| repoIf
    end
    subgraph store["Storage Worker (hand-written, no public surface)"]
        dobj["ResearchStore (Durable Object class)<br/>SQLite + transactionSync"]
    end
    shared["src/lib/shared (pure Research domain)"]
    repoImpl -->|"typed RPC via script_name binding<br/>EU namespace"| dobj
    service --> shared
    dobj --> shared
```

- **Dependency direction:** the store depends only on the pure shared modules. The app depends
  on the repository interface. Only `DurableObjectResearchRepository` knows a Durable Object
  exists.
- **Typed RPC:** `npm run gen` must pass both Wrangler configurations (`-c` twice) so the
  binding is generated as `DurableObjectNamespace<ResearchStore>`. `check` and `build` need no
  change (TASK-048a, verified locally and remotely).
- **Errors across RPC:** expected outcomes (conflict, capacity, not found, key reuse, …) return
  as discriminated result objects. **Every thrown error maps to the generic
  `PERSISTENCE_ERROR`**, because thrown-error text is unreliable across the development proxy
  and must never reach clients.
- **No public surface:** the storage Worker has `workers_dev: false`, `preview_urls: false` and
  no routes, and its default `fetch` rejects everything. Remote evidence: platform error 1042,
  identical to a nonexistent Worker. A dashboard confirmation for the production storage
  Worker is still required (residual limitation 3).

### 6.3 Jurisdiction and object identity (Accepted O12)

- Production Research objects use `jurisdiction("eu")` **exclusively**, with no fallback to the
  default namespace (PO decision 2026-12-11).
- `workerd` cannot emulate jurisdictions. Only local development may use the default namespace,
  through an explicit, visibly named development switch that cannot be enabled in a deployed
  Worker. Deployed configuration must name the jurisdiction and fail closed if it is missing
  or not `eu`. A test must prove the production factory refuses the default namespace
  (TASK-048b §25, requirement for TASK-049).
- Changing jurisdiction later addresses a **different, empty object**. It requires an explicit
  migration strategy and is effectively irreversible without one.
- The guarantee covers where the Durable Object runs and stores data. It does **not** cover
  request termination, Cloudflare Access or the SvelteKit Worker, and object IDs are logged
  outside the jurisdiction. Physical residency is a documented platform guarantee only, not
  independently verified (residual limitation 4).
- **Object identity (implemented by TASK-049):** `env.RESEARCH_STORE.jurisdiction("eu").idFromName(userId)`,
  where `userId` is the verified Access `sub` returned by `requireUserId()`, never client input.
  This is the derivation designed in Revision 2 and exercised by the spikes (with synthetic
  identifiers, in both the default and the EU namespace). `idFromName` is deterministic, so no
  mapping table is needed.
- **Unapproved alternative:** the TASK-048b report suggested deriving the name with a keyed hash
  so that the raw subject never appears as an object name. This is **not** a requirement. If it
  is ever adopted it needs a new server-side secret with a defined lifecycle, and it carries real
  costs: rotating or losing the key changes every object ID, which makes existing data
  unreachable unless an explicit identity migration copies each user's object. No secret is
  introduced and the identity derivation is not changed by this document.

### 6.4 Transactions and data layout (Accepted principles; Proposed schema)

- Each mutation does its asynchronous work first (validation, canonical hashing) and then runs
  **one synchronous `transactionSync`** containing only SQL. A domain rejection after any write
  must throw a private sentinel that is caught outside the transaction. Returning a rejection
  from inside the callback after writing commits the writes (demonstrated by a negative
  control in TASK-048a).
- **Interleaving.** A Durable Object runs one request handler at a time, but an asynchronous RPC
  method yields at every `await`, so whole requests from the same user can interleave. Correctness
  therefore does **not** rely on serializing whole requests. It relies on performing the
  authoritative read-check-write (revision check, capacity counters, current-review check, retry
  key lookup, writes, summary update, storage-budget check) synchronously inside one
  `transactionSync`, which nothing can interleave with. Asynchronous work (validation, canonical
  hashing) happens before the transaction and is never itself authoritative.
- These mechanisms were demonstrated on real SQLite under concurrent requests: 50× per case
  locally (TASK-048a) and 30× per case remotely (TASK-048b), with zero failures. That is
  evidence for the mechanism with a spike schema, not a guarantee for the future implementation.
- **Maintained counters**, updated atomically with the mutation and with **no independent
  mutable projection** (Accepted 2026-12-11). In the TASK-048b counter experiment, with a
  synthetic `MeasureStore` schema, a per-append `COUNT(*)` read N + ~4 rows, while a maintained
  counter cost a constant 4 rows read and 5 rows written, identical locally and remotely. Those
  figures describe that experiment only, **not** a complete production append. TASK-049 measured
  its actual repository operations (review row and indexes, history ordering, summary, counters and
  retry metadata) at representative history sizes: an append writes 5 rows and reads up to 216 at 199
  reviews, a correction writes 5, a replay writes 0 and a detail read reads 5 (figures and method in the
  [task record](../tasks/049-transactional-research-persistence.md)). Billing equivalence of SQL
  cursor counters remains unverified.
- Per-symbol summary rows are recomputed inside the same transaction from the pure functions.
  Scheduling is never expressed in SQL.
- Schema changes are additive and forward-only, with a `schema_version` in a `meta` table.
  RPC changes are additive so an older app version keeps working during a rollout. Code
  rollback does not reverse a migration.
- **Implemented:** the concrete schema (`meta`, `store_state`, `review`, `symbol_summary` with the history,
  create-key and edit-key indexes) revises the Revision 2 starting point
  ([historical design §R7.3](stock-research-architecture-design.md#r73-recommended-design--per-user-sqlite-durable-object))
  for maintained counters, a correction context, the keyset ordering index and separate create and
  edit retry identities. It is documented in `ARCHITECTURE.md`.

---

## 7. Revisions, retries and recovery (Accepted — ADR-015; implemented by TASK-049)

The mechanism was decided in the Product-Owner-authored TASK-049 specification (§6 revision identity,
§7 idempotency) and is recorded, with its rationale and limits, in
[ADR-015](../decisions/ADR-015-research-revision-and-idempotency.md). In short: a random, opaque storage
**generation** plus a per-user **mutation revision** (safe integer, no wrap), a per-review last-modified
revision and a per-symbol **state revision**; mandatory generation and symbol revision on edit; mandatory
generation and optional symbol revision on append; bounded client retry keys scoped by generation, symbol
and operation with a separate immutable create identity and a latest-only edit identity; replays never
write; an accepted no-op edit is a revisioned mutation. The normative rules live in the ADR so that they
are stated once.

**Recovery implications (verified, TASK-048b Part C).** Point-in-time restore of one object to a
bookmark returned records, revisions and counters to a consistent earlier state. It also showed
that:

- revisions move **backwards** (6 → 3) and later writes **reuse** revision numbers for different
  content (the next write produced revision 4 again);
- retry keys issued after the bookmark are forgotten, so retrying an acknowledged-but-rolled-back
  create creates a new review instead of replaying.

A bare revision number therefore does not uniquely identify a state across a restore.

**Accepted (ADR-015): generation-aware revision identity.** The identifiers involved are kept apart:

| Identifier | Scope | Problem after a restore |
| --- | --- | --- |
| **Storage generation** | One per user object; changes only through recovery | Must be renewed, otherwise nothing distinguishes pre- and post-restore states |
| **Mutation revision** | Per user object, incremented per accepted mutation | Moves backwards and is reused for different content |
| **Review revision** | Per review row, the mutation revision of its last change | Same as above, for the affected rows |
| **Cursor** | Per history page: last key plus the revision it was produced at | A pre-restore cursor can silently match a reused revision |
| **Retry identity** | Create key/hash and last-edit key/hash stored on rows | Post-bookmark keys are forgotten; a retried create becomes a new review |

Clients see `(generation, revision)` rather than a bare revision, and cursors embed the generation, so
stale expectations fail as conflicts instead of matching by accident. **Renewing the generation is an
explicit step of the recovery procedure** and nothing renews it automatically: storing it only in the
object's SQLite database does not solve the problem, because a restore rolls that value back together
with everything else. TASK-049 implemented the identity design and an internal renewal primitive that is
not reachable over RPC or HTTP, and proved with a local simulation of restored metadata that old
generations, cursors and retry identities can neither mutate nor match the renewed state. The operator
procedure and the maintenance gate belong to **TASK-056**. Recovery remains an operator-only,
per-object procedure, and no recovery endpoint may be added to the product.

> **Realized locally (TASK-073, [ADR-017](../decisions/ADR-017-research-recovery-gate.md)):** the
> maintenance gate is a configuration-driven recovery gate inside the storage object, described in
> [`ARCHITECTURE.md` §8.3](../../ARCHITECTURE.md#83-research-storage-and-api-implemented-not-deployed).
> Renewal is performed by that gate when the operator changes the recovery epoch. It is in production
> since 4.0.0; no production recovery has been run. It was demonstrated on the Cloudflare candidate with a small synthetic dataset
> (TASK-056 B3); maximum-capacity recovery is open (TASK-077).

---

## 8. Capacity, storage budget and pagination

| Limit | Value | Status |
| --- | --- | --- |
| Reviews per symbol | 200 | Accepted (O9, O9b) |
| Researched symbols per user | 1,000 | Accepted (O9, O9b) |
| Storage budget per user object | **500,000,000 bytes**, enforced atomically, no automatic deletion | Accepted 2026-12-11 |
| Per-object planning ceiling | 1 GB (the documentation's 1 GB vs 10 GB discrepancy is accepted as unresolved) | Accepted |
| History page size | default 20, max 25 | Accepted (O9) |

- Caps and the budget are checked against authoritative storage **inside the mutation's
  transaction**, so interleaved appends cannot exceed them. At a cap, existing data stays readable
  and the current review stays editable.
- The caps alone cannot keep a worst-case user under 1 GB (1,000 × 200 maximal reviews ≈ 1.27 GB).
  The byte budget is the real ceiling in pathological use; realistic use is about 3 MB per user.
- **Storage-neutral and storage-reducing corrections must remain possible** (Accepted). Two sizes
  are distinguished:
  - **logical size**, the application-computed UTF-8 byte length of the stored fields. It is
    deterministic and decides whether an edit is logically neutral or reducing (new ≤ old);
  - **physical size**, `ctx.storage.sql.databaseSize`: whole 4 KiB pages including indexes, free
    pages and overhead. TASK-048b observed that it reflects the open transaction's pending writes
    and rolls back with it.
- **Budget check — implemented by TASK-049** (mechanism as below; details and measured overhead in
  [ADR-016](../decisions/ADR-016-research-resource-boundaries.md)). For an
  **append** or a **logically growing edit**, perform every write of the mutation inside
  `transactionSync` (review row and indexes, counters, summary row, retry metadata) and then read
  the **actual post-mutation** `databaseSize` before the transaction commits. If it exceeds
  500,000,000 bytes, throw a private sentinel that is caught **outside** the transaction, so all
  writes roll back, and return a typed rejection (for example `STORAGE_BUDGET_EXCEEDED`).
  Logically neutral or reducing corrections are admitted without this check, even near the
  budget. A same-size edit may still allocate pages transiently; the headroom between the budget
  and the 1 GB planning ceiling absorbs this; TASK-049 tests the exact boundary at a small synthetic
  budget. An estimate-based pre-check (for example `databaseSize` plus an estimated
  delta) may be added to reject early, but it is optional and never replaces the actual
  measurement. This replaces the estimate-only formula proposed earlier.
- **Keyset pagination with revision-bound cursors** (implemented by TASK-049; the cursor also binds the
  generation and the symbol).
  Order by `(reviewed_at DESC, created_at DESC, id DESC)`. The cursor carries the last key and
  the revision at which the page was produced, at most 256 characters, strictly validated, and
  never interpolated into SQL. A page request after a change of the symbol is answered with the typed
  outcome `HISTORY_CHANGED` (and an old-generation cursor with `GENERATION_MISMATCH`), as a
  non-blocking "reload" signal. Pagination is not a snapshot. Offsets are rejected because they duplicate or skip rows when
  reviews are appended or backdated.

---

## 9. API (Implemented by TASK-050; the contract is in [`docs/development/research-api.md`](../development/research-api.md))

| Method and path | Purpose |
| --- | --- |
| `GET /api/watchlists/{watchlistId}/research-summaries` | Summaries for the stored membership of an owned Watchlist |
| `GET /api/research/{symbol}` | Detail; `assessed: false` for **confirmed** absence, never `404` for "no research" |
| `GET /api/research/{symbol}/reviews?limit=&cursor=` | Keyset history page |
| `POST /api/research/{symbol}/reviews` | Append (`201`, or `200` on idempotent replay) |
| `PUT /api/research/{symbol}/reviews/{reviewId}` | Edit the current review (`expectedGeneration` and `expectedSymbolRevision` required) |

- Authorization is the authenticated user plus a valid canonical symbol. Watchlist membership is
  **not** required (B1, B4). No Research endpoint calls a market-data or FX provider.
- **Confirmed absence vs unavailable (Accepted O1):** a successful read with no reviews returns
  Not assessed. A storage failure returns `500 PERSISTENCE_ERROR` and must be shown as
  *Research unavailable*, never as Not assessed.
- **Request size (Accepted O11):** Research write bodies are capped at **8 KiB** as a raw
  transport limit, read with the existing bounded reader before parsing. All other endpoints stay
  at 4 KiB. The worst legal canonical create body was estimated at 6,164 bytes in the design; TASK-050 measured the actual request body at 6,288 bytes (6,080 for the review fields alone, plus retry key, generation and revision).
  Tests must use real serialized payloads: exactly 8,192 bytes is accepted and 8,193 is rejected,
  and 4,096/4,097 on an existing endpoint is unchanged.
- New error codes (implemented, final mapping in the API contract): `RESEARCH_CONFLICT`, `RESEARCH_REVIEW_NOT_FOUND`,
  `RESEARCH_REVIEW_NOT_EDITABLE`, `RESEARCH_HISTORY_LIMIT_REACHED`,
  `RESEARCH_SYMBOL_LIMIT_REACHED`, `RESEARCH_RETRY_KEY_REUSED`, `INVALID_RESEARCH_REVIEW`, `INVALID_CURSOR` and
  `STORAGE_BUDGET_EXCEEDED`.
  Existing codes are reused otherwise. There are no new warning codes, and no new infrastructure
  error code: infrastructure failures map to `PERSISTENCE_ERROR`.

---

## 10. Frontend target

> **Realized by TASK-051** (and now described in
> [`ARCHITECTURE.md` §10.6](../../ARCHITECTURE.md#106-research-workspace-indicators-and-detail-drawer)):
> the per-page `ResearchWorkspace`, summary loading when the Valuation rows become available, the three read
> states (plus *Research not loaded* for uncovered symbols), independent request generations with
> generation-aware invalidation, the separate save lifecycle with scoped results, explicit frequency
> clearing, the native `<dialog>` drawer with the single close policy and dirty-close confirmation, the
> measured table fit (the marker adds no column), and the pre-save preview. **Realized by TASK-052:** the
> Research Overview with its own measured breakpoint. **Realized by TASK-053:** history pagination with "History changed ·
> Reload history" and snapshots labelled as records (*Plan after this review*; ARCHITECTURE.md §10.6, *Review history*). The list below is kept as the original requirement text.

Requirements carried from the TASK-047 follow-up and TASK-048a (Accepted as task directions);
component structure **Proposed**:

- A separate **`ResearchWorkspace`**, one instance per page like `WatchlistWorkspace`.
  `WatchlistWorkspace` gains no Research knowledge. Valuation stays the default view, and
  switching views keeps the Valuation filter, sort and allocation.
- Summaries load **when the active Watchlist's Valuation rows become available**, because status
  indicators are visible in the Valuation view. Switching to Research reuses them. A Research
  failure never blocks Valuation.
- **Three read states:** *Loading/unknown*, *Research unavailable* (with Retry) and confirmed
  *Not assessed*. Unknown entries are never counted as Not assessed in status filters.
- **Independent request generations** for summaries, detail and history, plus a separate save
  lifecycle. A completed save is never reported as cancelled. Stale read responses must not
  overwrite newer confirmed revisions. Save results and errors are scoped to the originating
  drawer instance and symbol. Statuses from another Watchlist are never shown.
- Explicit frequency clearing is preserved end to end. The edit form echoes the existing values
  so nothing is cleared by omission.
- An accessible native `<dialog>` drawer with focus management, `Escape`/backdrop/Cancel through
  one handler, and dirty-close confirmation. Thesis colours are separate from distance colours,
  with non-colour cues.
- **Measure before widening:** characterize table fit before adding a Research indicator, and
  give the Research Overview its **own measured** Table/Card breakpoint.
- **No inert controls:** the history control appears only in the task that implements history.
- History pagination with a "History changed · Reload" affordance; snapshots labelled as records.
- A pre-save preview of the resulting anchor and next review period when a correction changes
  `reviewType` or `reportingPeriod`, computed with the shared pure functions (§4.6).

---

## 11. Security and diagnostics target

- Research identity comes only from `requireUserId()`, which enforces the shared server-side
  user-identity policy (O13, implemented by TASK-054; see
  [`ARCHITECTURE.md` §7.2](../../ARCHITECTURE.md#72-authentication-and-user-identity)). Research
  applies that policy before deriving a Durable Object identity and does not restate or relax it.
- Diagnostics carry only allowlisted context: symbol, review type, thesis status, review count,
  revision and a closed `reason` enum. **No raw exception message is logged for Research**,
  because storage errors can embed row content.
- Never logged: review text, monitoring focus, Source URL, user ID, email, Access material,
  payloads, cursors, object IDs, storage keys or SQL text.
- Path and query parameters (`symbol`, `reviewId` ≤ 64 characters, `limit`, `cursor`) are
  validated before any storage call. Unknown request fields are ignored. Column-level `UPDATE`s
  cannot drop columns added by a newer deployment.

---

## 12. Operations target (Accepted O14, O15; tooling implemented by TASK-049, procedures Proposed)

| Concern | Target |
| --- | --- |
| Local development | **Implemented:** `npm run dev` and `npm run preview` start the storage Worker and then the app, with shared shutdown and failure propagation; `dev:valuation` and `preview:valuation` run the app alone. |
| Deployment | **Fail-fast ordered deploy** (script implemented and tested with mocks only; never run remotely by TASK-049): build, then the storage Worker (owns the class and the `new_sqlite_classes` migration), then the app only if that succeeded. The order was exercised remotely by TASK-048b; binding to a not-yet-deployed script was not tested. |
| Types | **Implemented:** `npm run gen` with both configurations (after cleaning `.svelte-kit`). |
| Integration tests | **Implemented:** `@cloudflare/vitest-plugin` (exact pin, 1.11.1 since TASK-066) in a separate configuration and `npm run test:integration`, run against real `workerd` and SQLite (O14). `npm run test` is unchanged. A fake `sql` object is not evidence of atomicity. |
| Recovery | Operator-only, per-object point-in-time restore: record the undo bookmark, inform the affected user, never restore in bulk and never from a client request. Optionally a read-only per-user export as an independent backup. |
| Production deployment | Always a human-controlled action. |

The operational runbook was written by **TASK-056** (Phase A): deployment ordering, compatibility,
migration and rollback, and the private-exposure check are in the
[deployment guide](../operations/deployment.md), monitoring in the
[diagnostics guide](../operations/diagnostics.md), recovery in the
[backup and recovery runbook](../operations/recovery.md). The Recovery row above is **not executable**:
the point-in-time-recovery API is callable only from code inside the object, and no deployed code
performs a restore or the generation renewal (blocker R1, awaiting a Product Owner decision).
Billing, dashboard and exposure checks are proposed for TASK-056 Phase B and are unexecuted.

---

## 13. Verified evidence and residual limitations

| Task | Verdict | What it established |
| --- | --- | --- |
| TASK-048a | **PASS (local feasibility)** | Cross-script typed RPC in `npm run dev` and the built app; real-SQLite conflict detection, rollback, retry keys, atomic capacity, isolation, read-after-write and persistence (50× each); test tooling choice; two-process local workflow. Not remote. |
| TASK-048b | **Done, verdict CONDITIONAL** | Remote, on the project's **existing** Cloudflare Free-plan account (the same account that hosts the production Worker, which was only read, never changed), using two **temporary** Workers with synthetic data: ordered deployment with a SQLite migration, cross-script RPC, compatible redeployment, 30/30 correctness repetitions, EU namespace acceptance with stable and distinct IDs, SQL counters identical to local, atomic budget admission, storage-reducing correction, restore-to-bookmark PITR on a synthetic object, and cleanup of both temporary Workers. |
| TASK-049 | **Done (technical completion)**, local only | Implemented the persistence infrastructure described in `ARCHITECTURE.md` and verified it on real `workerd` and SQLite: schema and migrations, transactional atomicity and rollback, generation-aware revisions, bounded retries, capacity and budget admission with measured SQL costs, keyset history, private-by-configuration storage Worker, supervised local workflow. **No remote verification.** |

Not every gate passed. Final TASK-048b gate states: G1 plan entitlements **PARTIAL**; G2
jurisdiction and identity **PASS** (residency documented only); G3 remote deployment **PASS**;
G4 resource accounting **PARTIAL** (billing not verified); G5 test tooling **PASS** (isolated
copy); G6 point-in-time recovery **PASS** for restore-to-bookmark only; G7 private storage Worker
**PARTIAL**. At the time of TASK-048b none of the accepted target components was implemented; the spike code was
temporary and has been removed. TASK-049 later implemented the repository and the storage Worker locally;
the API and the UI remain unimplemented.

Experiments demonstrate mechanisms. They are not guarantees about the future implementation, and
documented platform properties are not upgraded to experimental facts here. **Residual limitations**
(TASK-048b §28):

1. Billing and dashboard equivalence of SQL counters, including rolled-back work, index rows and
   `COUNT(*)`, is unverified.
2. Storage-billing state and Durable Object usage metrics were not observed in the dashboard.
3. Dashboard confirmation that the storage Worker exposes no workers.dev, preview or route URL is
   missing. The version-URL pattern was inferred. This must be re-checked for the production
   storage Worker.
4. EU physical residency and end-to-end processing location are a documented guarantee only.
5. PITR: undo-restore, 30-day retention, plan terms and **time-based bookmarks** (which failed
   with "no history") are untested or unresolved.
6. Per-object limit, 1 GB vs 10 GB: accepted under the 1 GB planning policy.
7. Migration and class-lifecycle rollback, breaking-RPC rollouts and binding to a not-yet-deployed
   store are documentation-only.
8. The test tooling relies on a second (beta) miniflare/workerd copy; CI on a clean runner is
   untested (accepted risk, O14).
9. Undo, retention and migration/rollout procedures are not yet defined (TASK-056).

---

## 14. Open decisions

| ID | Decision | Blocks |
| --- | --- | --- |
| ~~O10b~~ | Future-date policy for `reviewedAt`: **resolved** (`todayUTC + 1 day`, inclusive; accepted and implemented by TASK-050) | — |
| **O13** | Byte-safe user identity validation against actual KV key layouts, without truncating or normalizing existing identities | Implemented by TASK-054; accepted (recorded in the TASK-049 specification); reused by TASK-049 |

All other Research decisions and their approval states are in the
[decision register](../decisions/README.md#research-decision-register). Approval is never inferred
from a recommendation or from a successful experiment.

---

## 15. Evidence and history

| Document | Role |
| --- | --- |
| [`stock-research-architecture-design.md`](stock-research-architecture-design.md) | Historical design record: Revision 1 (KV proposal), Revision 2 (Durable Object proposal and rationale), TASK-048 implementation notes, spike supersession notes. Read it for discarded alternatives, measurements and reasoning. |
| [`durable-object-compatibility-spike.md`](durable-object-compatibility-spike.md) | TASK-048a report (PASS, local feasibility) |
| [`durable-object-compatibility-spike-fixtures.md`](durable-object-compatibility-spike-fixtures.md) | Verbatim, reproducible TASK-048a/048b fixtures |
| [`durable-object-remote-operational-verification.md`](durable-object-remote-operational-verification.md) | TASK-048b report (CONDITIONAL): remote results, PO decisions, PITR, cleanup, residual limitations |
| [`docs/tasks/047-*`, `048*`](../tasks/) | Task specifications and completion records |
| [ADR-012](../decisions/ADR-012-research-domain-model.md) – [ADR-016](../decisions/ADR-016-research-resource-boundaries.md) | Decision records for the accepted parts of this design |
