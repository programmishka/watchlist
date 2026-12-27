# Research REST API

The authoritative contract of the five Research endpoints (implemented by TASK-050). The architecture
and its rationale are in [`ARCHITECTURE.md`](../../ARCHITECTURE.md) (§7.3 and §8.3) and
[ADR-015](../decisions/ADR-015-research-revision-and-idempotency.md); this page is for implementers of
the Research UI (TASK-051 onward; the drawer, the indicators, the Overview and the read-only history are implemented) and for anyone calling the API.

Transport types live in [`src/lib/shared/researchApi.ts`](../../src/lib/shared/researchApi.ts) (client-safe,
no server imports). The server maps storage results to them explicitly in
`src/lib/server/api/researchDto.ts`.

> **Status.** Implemented and verified locally (unit tests, real-`workerd` integration tests). Nothing is
> deployed and the remote behaviour of the storage Worker is unverified. The status indicators and the
> detail drawer (TASK-051) use the summaries, detail, append and correction endpoints; the history endpoint is
> used by the drawer's History section (TASK-053, `loadResearchHistory`: no `limit` is sent, so the default
> page size of 20 applies, and the cursor is forwarded unchanged).

## 1. General rules

- All endpoints require authentication (Cloudflare Access). The user is derived on the server; **no user ID,
  object ID or Watchlist-independent identity is ever accepted from the client**. A user ID in a query string
  is rejected as an unsupported parameter.
- JSON in, JSON out. Every Research response the application produces carries `Cache-Control: no-store`:
  successes, validation and conflict errors (including `409 RESEARCH_CONFLICT` with the current version),
  persistence errors and the `401`. The server hook sets it for every `/api` response; only responses
  generated before the hook (SvelteKit's CSRF `403`, a trailing-slash `308`) or by Cloudflare itself lack it
  ([ARCHITECTURE.md §12.3](../../ARCHITECTURE.md#123-authentication-boundary-and-http-response-policy)).
- Research is scoped to **user + canonical symbol**. It does not depend on Watchlist membership, never calls a
  market-data or exchange-rate provider and never reads or writes Valuation data (except reading the stored
  Watchlist membership for the summaries endpoint).
- **Symbols** are canonicalized exactly like the rest of the application (`parseStockSymbol`: trim, uppercase,
  ≤ 20 characters, `^[A-Z0-9]+(?:[.-][A-Z0-9]+)*$`). `aapl` and ` AAPL ` address the same Research. An invalid
  path symbol is `400 INVALID_SYMBOL`.
- **Unknown request fields are ignored** and never persisted. A client can never set a review ID, creation
  instant, snapshot, counter, revision or user.
- Order of checks for every endpoint: authentication (`401`) → path and query (`400`) → body size (`413`) →
  JSON and field validation (`400`) → application and storage (`4xx`/`500`).

### Error envelope

```json
{ "error": { "code": "RESEARCH_CONFLICT", "message": "…", "details": { "…": "…" } } }
```

`details` is present only for `INVALID_RESEARCH_REVIEW` (field reasons) and the two conflict codes
(`RESEARCH_CONFLICT`, `RESEARCH_REVIEW_NOT_EDITABLE`, the current version). Messages are fixed, generic and
never echo request values.

| Condition | HTTP | Code | `details` |
| --- | --- | --- | --- |
| No or invalid authenticated identity | 401 | `UNAUTHENTICATED` | — |
| Malformed or empty JSON, non-object body, bad `reviewId` path, bad or repeated or unsupported query parameter, over-long cursor, over-long Watchlist ID | 400 | `INVALID_REQUEST` | — |
| Invalid path symbol | 400 | `INVALID_SYMBOL` | — |
| Invalid review fields, retry key or version preconditions, or a date after the O10b tolerance | 400 | `INVALID_RESEARCH_REVIEW` | `{ fields: [{ field, reason }] }` |
| Malformed or foreign history cursor | 400 | `INVALID_CURSOR` | — |
| Unknown or foreign Watchlist | 404 | `WATCHLIST_NOT_FOUND` | — |
| The review to correct does not exist for the symbol | 404 | `RESEARCH_REVIEW_NOT_FOUND` | — |
| Stale `expectedGeneration` or `expectedSymbolRevision`; a history cursor of another generation | 409 | `RESEARCH_CONFLICT` | `{ current: { generation, revision, symbolRevision? } }` |
| The review exists but is not the current review | 409 | `RESEARCH_REVIEW_NOT_EDITABLE` | `{ current: { generation, revision, symbolRevision } }` |
| The retry key was already used for a different intent | 409 | `RESEARCH_RETRY_KEY_REUSED` | — |
| 200 reviews for the symbol | 409 | `RESEARCH_HISTORY_LIMIT_REACHED` | — |
| 1,000 researched symbols for the user | 409 | `RESEARCH_SYMBOL_LIMIT_REACHED` | — |
| 500,000,000-byte storage budget would be exceeded | 409 | `STORAGE_BUDGET_EXCEEDED` | — |
| Body larger than 8,192 bytes | 413 | `PAYLOAD_TOO_LARGE` | — |
| Storage failure, missing or misconfigured Research binding, store contract failure, exhausted revision counter | 500 | `PERSISTENCE_ERROR` | — |
| Unusable server clock, any other unexpected failure | 500 | `INTERNAL_ERROR` | — |

`PERSISTENCE_ERROR` must be shown as **Research unavailable**, never as Not assessed. `RESEARCH_CONFLICT`
means *reload, then decide again*; the API never retries a conflict with fresh preconditions on the client's
behalf.

**Field reasons** (`details.fields[].reason`, a closed vocabulary): `REQUIRED`, `INVALID_TYPE`,
`INVALID_ENUM`, `INVALID_FISCAL_YEAR`, `INVALID_FISCAL_PERIOD`, `REPORTING_PERIOD_REQUIRED`, `INVALID_DATE`,
`TOO_LONG`, `MALFORMED_UNICODE`, `CONTROL_CHARACTER`, `INVALID_URL`, `URL_SCHEME_NOT_ALLOWED`,
`URL_CREDENTIALS_NOT_ALLOWED`, `URL_UNSAFE_CHARACTER`, `INVALID_GENERATION`, `INVALID_REVISION`,
`INVALID_RETRY_KEY`, `DATE_IN_FUTURE`. `field` is a dotted path such as `reviewedAt` or
`reportingPeriod.fiscalYear`.

## 2. Versions: generation, revision, symbol revision

Every read and write carries a version.

| Value | Meaning | How to use it |
| --- | --- | --- |
| `generation` | An **opaque recovery epoch** (a base64url string, 16–64 characters). It changes only when an operator renews it after a restore. | Compare for **equality only**. It has **no order**: never decide that one response is "newer" because of its generation. |
| `revision` | A per-user counter that grows by one per accepted mutation. | Meaningful only **within one generation**. |
| `symbolRevision` | The user-wide revision at which this symbol last changed; `0` while the symbol is unassessed. | The precondition of an edit (and the optional precondition of an append). Unrelated symbols never change it. |

**Stale-response protection.** A client that issues overlapping requests must keep, per resource, the version of
the last response it accepted and discard a response that is *not newer within the same generation*:

- same generation and a **lower** `revision` (or, for a symbol, a lower `symbolRevision`) than already accepted
  → discard;
- a **different generation** → do not compare numbers. Treat it as an invalidation: drop every cached summary,
  detail, history page, cursor and pending retry intent, and reload. Whichever response the client received
  *last* from the new generation is not necessarily newer; reload to be sure.

## 3. Endpoints

### 3.1 `GET /api/watchlists/{watchlistId}/research-summaries` → `200`

Summaries for the **stored membership** of an owned Watchlist (it does not have to be the active one, because the
UI may switch while a request is in flight). Unknown or foreign IDs are `404 WATCHLIST_NOT_FOUND`; an ID over 64
characters is `400 INVALID_REQUEST`.

```json
{
  "watchlistId": "9b0c…",
  "version": { "generation": "Q8rY3k0pLwq1mZc9aB2xKg", "revision": 7 },
  "membershipTruncated": false,
  "entries": [
    { "status": "ASSESSED", "symbol": "AAPL", "researchSymbol": "AAPL", "symbolRevision": 5,
      "summary": { "symbol": "AAPL", "thesisStatus": "INTACT", "reviewFrequency": "QUARTERLY",
                   "lastFundamentalReviewDate": "2026-12-01",
                   "lastReviewedEarningsPeriod": { "fiscalYear": 2026, "period": "Q3" },
                   "nextReviewPeriod": { "fiscalYear": 2026, "period": "Q4" },
                   "nextReviewPeriodSource": "automatic", "currentReviewId": "…", "reviewCount": 3 } },
    { "status": "NOT_ASSESSED", "symbol": "MSFT", "researchSymbol": "MSFT" },
    { "status": "UNAVAILABLE", "symbol": "bad symbol", "reason": "INVALID_SYMBOL" }
  ]
}
```

Mapping to the stored membership:

- `entries` has **one entry per stored symbol, in stored order**, using the symbol exactly as stored (it may be a
  legacy, non-canonical form such as `aapl`). `researchSymbol` is the canonical identity that was looked up.
- Lookup identities are canonicalized and **deduplicated**: `aapl` and `AAPL` in one Watchlist are two entries that
  share one lookup and one summary. The whole request is **one** batched storage call.
- `NOT_ASSESSED` is only ever produced by an authoritative read that found no Research (**confirmed absence**).
- `UNAVAILABLE` means the stored symbol is not a valid symbol even after normalization and was **not looked up**.
  Treat it like *Research unavailable*, not Not assessed.
- An **empty Watchlist** succeeds with `entries: []` and still carries the version.
- A storage failure is `500 PERSISTENCE_ERROR`, never an empty `200`.
- `membershipTruncated: true` marks a legacy Watchlist stored beyond the 1,000-stock capacity policy. Only the
  first 1,000 stored symbols have entries; **a symbol without an entry is unknown, never Not assessed.**
- `version` identifies the store state this answer describes, including for empty and all-`NOT_ASSESSED` results.

### 3.2 `GET /api/research/{symbol}` → `200`

Authoritative detail. **Confirmed absence is `200`, never `404`**, and carries the version a first append needs:

```json
{ "assessed": false, "symbol": "AAPL",
  "version": { "generation": "Q8rY3k0pLwq1mZc9aB2xKg", "revision": 7, "symbolRevision": 0 } }
```

An assessed symbol:

```json
{
  "assessed": true,
  "symbol": "AAPL",
  "version": { "generation": "Q8rY3k0pLwq1mZc9aB2xKg", "revision": 7, "symbolRevision": 5 },
  "summary": { "…": "as in 3.1" },
  "currentReview": {
    "id": "5f1e…", "createdAt": "2026-12-02T09:15:00.000Z", "reviewedAt": "2026-12-01",
    "reviewType": "EARNINGS", "reportingPeriod": { "fiscalYear": 2026, "period": "Q3" },
    "thesisStatus": "INTACT", "reviewFrequency": "QUARTERLY",
    "monitoringFocus": "Margins", "comment": "…", "reassessmentTriggers": "Guidance cut\nCEO departure",
    "effectivePlannedPeriod": { "fiscalYear": 2026, "period": "Q4" },
    "lastModifiedRevision": 7
  },
  "previewContext": {
    "alternativeCurrent": { "id": "…", "createdAt": "…", "reviewedAt": "2026-09-01", "reviewType": "EARNINGS",
                            "reportingPeriod": { "fiscalYear": 2026, "period": "Q2" }, "thesisStatus": "INTACT",
                            "reviewFrequency": "QUARTERLY" },
    "alternativeAnchor": { "…": "same shape" }
  }
}
```

Optional properties are **omitted**, never `null`. No storage key, object ID, row, hash or retry data is exposed.
`lastModifiedRevision` is informational and never a precondition. `effectivePlannedPeriod` is a **record** of the
plan at write time, not a live value.

### 3.3 `GET /api/research/{symbol}/reviews?limit=&cursor=` → `200`

Keyset history, newest first by `(reviewedAt, createdAt, id)` descending. There is no offset pagination.

- `limit`: plain decimal `1`–`25` (default `20`). `cursor`: opaque, 1–256 characters, taken from the previous
  response's `nextCursor`. **Anything else is `400 INVALID_REQUEST`** (leading zeros, signs, fractions, empty
  values, repeated parameters, `offset`, `page`, unknown names) — nothing is coerced.
- A malformed cursor or a cursor of another symbol is `400 INVALID_CURSOR`.

```json
{ "symbol": "AAPL",
  "version": { "generation": "Q8rY3k0pLwq1mZc9aB2xKg", "revision": 7, "symbolRevision": 5 },
  "historyChanged": false,
  "reviews": [ { "…": "review as in 3.2" } ],
  "nextCursor": "1~Q8rY…" }
```

- `nextCursor` is present only when more reviews follow. An **empty history is a successful empty page**
  (`reviews: []`, no cursor). Historical snapshots and stored period labels are returned as stored.
- **Pagination is not a snapshot.** A cursor is bound to the generation, the symbol and the symbol's revision.
  - Same generation, the symbol changed since the page was produced → `200` with `historyChanged: true`,
    `reviews: []`, no `nextCursor` and the **current** version. Discard the loaded pages and reload from the first
    page.
  - A cursor from **another generation** → `409 RESEARCH_CONFLICT` with the current store version. Invalidate and
    reload as in section 2.

### 3.4 `POST /api/research/{symbol}/reviews` → `201` (`200` on replay)

Append a review. Body (all fields flat):

```json
{
  "retryKey": "0b6f3a4e-…",
  "expectedGeneration": "Q8rY3k0pLwq1mZc9aB2xKg",
  "expectedSymbolRevision": 5,
  "reviewedAt": "2026-12-01",
  "reviewType": "EARNINGS",
  "reportingPeriod": { "fiscalYear": 2026, "period": "Q3" },
  "thesisStatus": "INTACT",
  "reviewFrequency": "QUARTERLY",
  "nextReviewPeriodOverride": null,
  "monitoringFocus": "Margins",
  "comment": "…",
  "reassessmentTriggers": "Guidance cut\nCEO departure"
}
```

| Field | Rule |
| --- | --- |
| `retryKey` | Required. 1–64 characters of `[A-Za-z0-9_-]` (a UUID qualifies). **Generate a fresh key for every new intent.** |
| `expectedGeneration` | Required. The `version.generation` of the detail or summaries read the user acted on — **including a confirmed absence**. |
| `expectedSymbolRevision` | **Optional.** Omit it so independent appends both succeed; when present it is enforced atomically (`409` if the symbol changed). `null` is **not** omission and is rejected. |
| `reviewedAt` | `YYYY-MM-DD`, a real date, years 1900–2100, **and not after UTC today + 1 day** (O10b, below). |
| `reviewType` | `EARNINGS` (requires `reportingPeriod`) or `EVENT_DRIVEN`. |
| `thesisStatus` | `INTACT`, `UNDER_OBSERVATION`, `AT_RISK`. |
| `reviewFrequency` | **Omit** = inherit the chronological predecessor's frequency; **`null`** = explicitly none; or `ANNUALLY`, `SEMI_ANNUALLY`, `QUARTERLY`. |
| `nextReviewPeriodOverride` | **Omit** = lifecycle default; **`null`** = clear; or a fiscal period. |
| `monitoringFocus` | ≤ 250 UTF-16 code units after trimming, single line. |
| `comment` | ≤ 1,000 code units after CR/CRLF → LF and trimming; LF is the only control character. |
| `reassessmentTriggers` | Optional event-driven reassessment triggers, the same rules as `comment`. Informational only: no thesis, schedule or notification rule reads them. |

Free text rejects malformed Unicode (lone surrogates) and control characters (including TAB). Empty text after
trimming means absent. Unknown fields are ignored; this includes `sourceUrl` (the retired Source link), which a
page loaded before its retirement may still send and which is never stored or returned.

Response (`201`, or `200` when `replayed` is `true`):

```json
{ "replayed": false,
  "review": { "…": "the stored review, as in 3.2" },
  "detail": { "assessed": true, "…": "the authoritative detail after the mutation, as in 3.2" } }
```

`detail` is the transaction's own result: the UI can update without a follow-up read, and a committed write is
never reported as failed because an optional read failed.

### 3.5 `PUT /api/research/{symbol}/reviews/{reviewId}` → `200` (including replay)

A full-representation correction of the **current** review (history is immutable; there is no delete). The body is
the append body with these differences:

- `expectedSymbolRevision` is **required** (a safe integer ≥ 0);
- `reviewFrequency` and `nextReviewPeriodOverride` are **required**: send `null` or a value. To preserve the
  existing value, send it back unchanged; omission is `REQUIRED`, so a form can never clear a value by forgetting a
  field;
- `reassessmentTriggers` keeps three states: **omit** = keep the stored text (a page or application that predates
  the field omits it, so its correction cannot erase it), **`null`** or blank text = clear, or the new text. The UI
  always sends the text or `null`.

The response has the same shape as 3.4 (always `200`). `reviewId` is 1–64 characters of `[A-Za-z0-9_-]`. A
review that does not exist for the symbol is `404 RESEARCH_REVIEW_NOT_FOUND`; one that is not current is
`409 RESEARCH_REVIEW_NOT_EDITABLE`.

An **accepted no-op correction is a revisioned mutation**: it advances the revisions and replaces the latest edit
retry identity. A client should not send an unchanged draft (TASK-051 must avoid unchanged-draft saves).

## 4. Retry behaviour

- Send the **same `retryKey` and the same preconditions** when retrying after a lost response. An identical
  retry returns `200` with `replayed: true`, the **current** state, and writes nothing (no revision or counter
  increases). Replays are answered even when the symbol is at capacity.
- A **create** retry stays recognizable after any number of later edits.
- For edits, only the **latest accepted** edit key of a review is retained. An identical retry of that edit
  succeeds as a replay even though its original revision is now stale. A retry of an *older, superseded* edit fails
  its original stale-revision or non-current check. Unlimited historical edit replay is **not** promised.
- The same key with a **different intent** is `409 RESEARCH_RETRY_KEY_REUSED` and writes nothing. Keys are scoped by
  user, generation, symbol and operation (create versus edit).
- After a generation change, old keys are inert: reusing one makes a new create.
- Never reuse a key for a new intent, and never silently retry a `409` conflict with fresh preconditions; reload,
  show the user the changed state and let them decide.

## 5. Date policy (O10b)

A review date is accepted when it is **no later than the current UTC calendar date plus one calendar day,
inclusive**; historical dates remain allowed. The server captures its clock once per operation and uses UTC
calendar arithmetic only. It never uses browser time, locale parsing or a local server time zone. The structural
check (real date, `YYYY-MM-DD`, 1900–2100) runs first and independently.

Example: on UTC date 2026-12-31, `2027-01-01` is accepted and `2027-01-02` is rejected with
`400 INVALID_RESEARCH_REVIEW` and `{ "fields": [{ "field": "reviewedAt", "reason": "DATE_IN_FUTURE" }] }`. The
rule is also exported as pure code (`src/lib/shared/researchDatePolicy.ts`) so a form may give early feedback with
the **browser's** clock, but only the server decision is authoritative. If the server clock is unusable (not a
valid instant, or a year outside 1900–2100) the operation fails with `500 INTERNAL_ERROR` instead of skipping the
check.

## 6. Request body limit

`POST` and `PUT` Research bodies are limited to **8,192 raw bytes**, counted on the stream before parsing
(`Content-Length` is only a fast path and is never trusted). Exactly 8,192 bytes is accepted, 8,193 is
`413 PAYLOAD_TOO_LARGE`, and an authenticated oversized body is rejected *before* JSON parsing. Unauthenticated
requests always get `401` first. Every other JSON endpoint keeps its **4,096-byte** limit.

The largest legal canonical body, with a 64-character retry key, a 64-character generation, a 16-digit revision,
a 1,000-unit comment, 1,000-unit reassessment triggers and a 250-unit focus of 3-byte characters, both fiscal
periods and both intents, serializes to **7,251 bytes** (`JSON.stringify`), leaving 941 bytes of headroom.

## 7. Previews (for TASK-051)

The detail response is enough to preview an append or a correction **without loading history**.

`previewContext` holds `alternativeCurrent` (the review that would become current if the current review were set
aside) and `alternativeAnchor` (the earnings anchor that would remain if the current review stopped contributing),
both as scheduling-only projections (no text, no URL, no snapshot). With `currentReview` and
`summary.reviewCount` they are **exact** for every supported draft, because the live summary depends only on the
current review, the earnings anchor and the review count, and a maximum over a union equals the maximum of the
maxima.

Use the shared pure helpers (`src/lib/shared/researchPreview.ts`):

```ts
previewFirstReview(symbol, draft);                    // confirmed-unassessed symbol
previewAppendReview(detail, draft);                   // detail: an assessed detail response
previewCurrentReviewCorrection(detail, draft);        // draft: a full-representation correction
```

They run the **real shared lifecycle** over `{currentReview, alternativeCurrent, alternativeAnchor}`; they add no
scheduling rule. Equivalence with the full-history functions is proven by a seeded randomized test over complete
histories and by integration tests against the real store (demotion, changed period or type, removal of the highest
anchor, tied checkpoints, backdated appends, inherited and cleared frequency, override reset and preservation, empty
history, no-op correction).

Limitations:

- A preview is **non-authoritative**. The server recomputes against current storage; the version preconditions
  detect a changed symbol.
- When the previewed review becomes current, its `currentReviewId` is the placeholder `preview-candidate`.
- A candidate append is assumed to be created **after** every existing review (on an equal review date the new
  review becomes current). The server clock makes that true in practice.
- A *backdated* append's own stored frequency is not previewed (its predecessor may not be in the context); it never
  affects the live summary.
- The helpers need an assessed detail. Do not call them with a stale detail: reload after a conflict.

## 8. What the UI must do (carry-forward to TASK-051 to TASK-053; all implemented)

- Treat a changed `generation` as invalidation of summaries, details, cursors and pending retry intents.
- Give every read an independent request generation; never let an older response overwrite a newer confirmed
  version.
- Scope save results and errors to the originating drawer and symbol.
- Keep the three read states distinct: loading/unknown, **Research unavailable** (`500`, or `UNAVAILABLE`), and
  confirmed **Not assessed**.
- Preserve explicit frequency clearing end to end (`null`, not omission) and avoid saving unchanged drafts.
- Use `previewContext`; never page the history just to preview.
