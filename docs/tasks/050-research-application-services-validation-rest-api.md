# TASK-050 — Research Application Services, Validation and REST API

**Status:** Done  
**Target release:** 4.0.0  
**Prerequisites:** TASK-048, TASK-048a, TASK-048b, TASK-054 and TASK-049 completed; Product Owner release of this task.  
**Next task:** TASK-051 — Research Workspace and Detail Drawer (not authorized by this task).

## 1. Objective

Connect the implemented pure Research domain and transactional Research repository to authenticated application use cases and a stable JSON REST API. Establish the complete backend contract needed by the Research Workspace, Overview and History UI. Preserve all existing Valuation behavior.

Read CLAUDE.md, ARCHITECTURE.md, docs/ROADMAP.md, the current Research target architecture, decision register, relevant ADRs (especially 003, 008, 012–016), and TASK-049 including its completion evidence. Inspect the actual repository contracts, lifecycle functions, revision types and RPC results before designing the HTTP boundary. The current implementation and accepted decisions take precedence over obsolete historical proposals. Report conflicts rather than silently redesigning storage or domain rules.

The Product Owner's delivery of this Ready task constitutes acceptance of TASK-054 and TASK-049 and the API decisions explicitly specified below. Record that acceptance where pending. Preserve the CONDITIONAL verdict and residual limitations of TASK-048b.

## 2. Scope and non-goals

Implement Research application services, composition wiring, validation, DTOs, error mapping, diagnostics and five authenticated endpoints. Reuse existing HTTP infrastructure and TASK-049 persistence. No Research UI, client workspace, history presentation, provider changes, Valuation formula changes, data migration, production deployment, recovery endpoint or remote experiment. Do not implement TASK-051 or later tasks. Do not change accepted ADR-015 semantics to simplify HTTP handling.

## 3. Application architecture

- Introduce cohesive Research application service(s) behind the existing server architecture. Separate query and mutation responsibilities where justified by actual complexity, not by symmetry alone.
- Services depend on ResearchRepository and, for Watchlist membership lookup only, WatchlistRepository. They must not depend on Cloudflare RPC, SQLite, provider-specific types or HTTP responses.
- Use the existing identity policy from TASK-054. Derive identity exclusively from verified authentication; never accept a client user ID or object ID. No identity normalization or second identity scheme.
- Wire the repository factory through the composition boundary. Keep Valuation-only routes functional without a Research binding; Research failures must not break Valuation composition. Do not instantiate or contact providers for Research requests.
- Missing Research infrastructure fails closed as PERSISTENCE_ERROR. Preserve EU-only production addressing and explicitly local-only development behavior from TASK-049.
- Keep route handlers thin. Reuse shared validation and lifecycle rules; no duplicated scheduling logic in services, SQL or DTO mapping.
- Inject a clock for date validation and server-generated audit instants where required. Use server-generated review IDs; do not allow clients to set persisted identity, createdAt, snapshots, counters or revisions.

## 4. O10b — authoritative date-only validation

Decision: accept a review date no later than the current UTC calendar date plus one calendar day, inclusive. This deliberately tolerates one future UTC date to accommodate users in ahead-of-UTC time zones without introducing a user time-zone setting.

- Apply the existing strict date-only validator first (real Gregorian date, YYYY-MM-DD, existing year bounds 1900–2100).
- Obtain the current instant from an injected server clock, capture it once per operation, and compute the maximum date with UTC calendar arithmetic. Never use browser time, locale parsing or local server time zones.
- Apply to both append and correction. Historical dates remain allowed. Do not convert the stored date into a timestamp or infer fiscal periods from it.
- Example: UTC date 2026-12-31 permits 2027-01-01 but rejects 2027-01-02. Existing fiscal/date year limits still apply independently.
- Test today, tomorrow, day after tomorrow, month/year rollover, leap day, UTC midnight, malformed dates and invalid clock behavior. An invalid server clock must fail safely, not bypass validation.
- Return a stable validation error with a field-specific reason for future dates. Record O10b as accepted and implemented after verification.

## 5. REST surface

All endpoints require authentication and use JSON responses. Use the existing route conventions and stable error envelope. Paths below are the public contract; align DTO property names with the implemented TASK-049 types and document exact shapes and examples.

| Method | Path | Purpose | Success |
| --- | --- | --- | --- |
| GET | /api/watchlists/{watchlistId}/research-summaries | Batch summaries for the requested owned Watchlist | 200 |
| GET | /api/research/{symbol} | Authoritative detail and preview context | 200 |
| GET | /api/research/{symbol}/reviews | Keyset history page | 200 |
| POST | /api/research/{symbol}/reviews | Append review | 201; 200 on replay |
| PUT | /api/research/{symbol}/reviews/{reviewId} | Correct current review | 200, including replay |

### 5.1 Batch summaries

Validate Watchlist ID using existing boundary. Resolve membership using the authenticated user's stored Watchlist, not composed market data. Return 404 WATCHLIST_NOT_FOUND for missing or foreign IDs. Do not require the requested Watchlist to still be active: the UI may switch while a request is in flight. Use the stored membership, bounded by the existing capacity policy; explicitly handle any over-capacity legacy document without silently reporting unqueried symbols as unassessed. Use one bounded repository batch operation, not one RPC per symbol. Canonicalize valid legacy symbols using the shared parser; deduplicate lookup identities and document how results map to original membership. Invalid legacy symbols must not become confirmed Not assessed. Empty Watchlists must succeed without provider calls. Distinguish assessed, confirmed absent and unavailable; storage failure is not an empty success. Include authoritative generation/revision information sufficient for stale-response protection, including confirmed absence and empty results.

### 5.2 Detail

Canonicalize symbol using parseStockSymbol. Research is user + symbol scoped, independent of Watchlist membership. No equity/provider lookup. Confirmed absence returns 200 with assessed:false, not 404; include the version/precondition information required for a first append. Assessed detail returns current review, summary, revision identity and preview context. Do not expose internal storage keys, object IDs, SQL rows, hashes or retry ledger contents.

### 5.3 History

Reuse TASK-049 keyset ordering and cursor semantics. Default limit 20, maximum 25; cursor maximum 256 characters. Validate decoded query parameters before repository access; reject malformed, repeated or unsupported pagination values rather than coercing them. Use the existing generation-bound cursor and historyChanged behavior; document stale-generation rejection and reload semantics. Return records, continuation cursor when applicable, version identity and historyChanged. Empty history is a successful empty page. Preserve historical snapshots and stored period labels. No offset pagination.

### 5.4 Append and edit

Accept only the existing Research draft fields plus the bounded retry key and applicable version preconditions defined by ADR-015 and TASK-049. Use the established create/edit distinction: append omission versus explicit null for frequency and override; edit requires explicit values or null for both. Preserve optional append revision semantics and mandatory generation/precondition rules from TASK-049. Never substitute a newly read revision for a client's stale precondition. Do not allow arbitrary historical edits or deletion.

Return the authoritative mutation outcome, including replay indication, resulting summary and version information needed to update the UI without guessing. If the repository already provides detail, map it consistently; otherwise do not invent an atomic post-mutation snapshot by combining unrelated reads. A successful committed write must not be reported as failed merely because a subsequent optional read fails. Prefer the transaction's returned result. Document retry behavior after a lost response, later edits, generation changes and conflict; preserve immutable create retry identity and bounded edit retry semantics. A replay must not increment revisions or counters. Accepted no-op edits are revisioned mutations, as implemented in TASK-049.

## 6. Preview context for TASK-051

The detail contract must support accurate non-authoritative previews of append and current-review correction without fetching the complete paginated history. Inspect the actual shared lifecycle signatures and determine the smallest sufficient context. Prefer server-derived alternatives (current candidate and highest earnings anchor excluding the editable review, plus necessary predecessor/order information) if they are sufficient for all supported drafts. If arbitrary backdating or lifecycle rules require more information, use a bounded, scheduling-only projection of the necessary reviews (maximum 200), not full comments, URLs or history records.

Prove sufficiency by comparing preview outcomes against the authoritative full-history domain functions for current-review demotion, changed reporting period/type, removal of highest anchor, tied checkpoints, backdated append, inherited/cleared frequency, override reset/preservation and empty history. Do not introduce a second implementation of scheduling or lifecycle rules. Any additional repository read shape must be justified and remain consistent with the returned detail revision; avoid multiple independent reads masquerading as one snapshot. If the existing repository contract cannot support this safely, make only the narrowly necessary read-contract extension with integration tests, or report a blocking architectural conflict. No sixth public endpoint without approval. Document the selected DTO and its limitations for TASK-051.

## 7. HTTP input boundaries

- Authenticate first, then validate path/query/body before service or storage work wherever possible. Capacity and concurrency checks remain authoritative inside storage transactions.
- Research POST and PUT only: raw request body limit 8,192 bytes. Existing JSON routes remain at 4,096 bytes. Extend the existing bounded streaming reader with an explicit limit parameter/default; no unbounded request.json(), no reliance on Content-Length alone.
- Preserve 401 precedence for unauthenticated oversized requests; authenticated oversized requests return 413 PAYLOAD_TOO_LARGE before JSON parsing. Malformed/empty JSON within limit returns 400 INVALID_REQUEST.
- Require JSON object bodies, reject wrong types and invalid required fields. Ignore unknown fields as established policy, but never spread raw input into persisted objects. Explicitly map allowed fields. Do not coerce strings to numbers or null to omission.
- Use shared validators for canonical symbols (20 characters), review dates, fiscal years, enum values, text, URL and explicit intent. Review ID maximum 64 characters and existing grammar. Validate retry keys and version identities against actual TASK-049 contracts, including safe integer and generation constraints.
- Preserve 250 UTF-16-unit monitoring focus, 1,000-unit comment, 2,048-character normalized URL, malformed Unicode/control-character rules and O16 URL restrictions. Never fetch source URLs. Do not introduce URL dereferencing or provider calls.
- Test actual serialized maximum legal create AND edit payloads including revision/retry metadata, multibyte text, escaping and normalized URLs. Exact 8,192-byte valid bodies must pass the transport boundary; 8,193 must fail. Use valid padding/unknown fields where necessary to isolate transport from field validation. Existing 4,096/4,097 boundaries must remain unchanged. Test absent, misleading and oversized Content-Length and streamed bodies. If a valid canonical maximum payload exceeds the cap, report the conflict rather than silently raising limits or truncating data.

## 8. DTO and error contracts

Define client-safe transport types in the existing appropriate shared/client-safe location, with no server imports. Keep pure ResearchSummary free of storage metadata; versioned DTOs explicitly carry the implemented generation/revision identity. Map absence explicitly, preserve real values, omit optional fields consistently and never expose internal repository errors. Define a stable response shape for all five endpoints, including version information, conflict metadata and replay status. Do not invent a numeric ordering across generations; document that generation changes require client invalidation/reload and that stale responses cannot overwrite newer confirmed data.

Use existing error envelope { error: { code, message } }, with narrowly typed safe details only where needed for field validation or conflict recovery. Extend the central mapping, not per-route ad hoc responses. Proposed names below may be aligned with existing repository codes; document final mapping and avoid redundant synonyms.

| Condition | HTTP | Code / policy |
| --- | --- | --- |
| Authentication/invalid identity | 401 | UNAUTHENTICATED |
| Malformed request/path/query/draft/date | 400 | Existing INVALID_REQUEST or stable Research validation code with safe field reasons |
| Unknown/foreign Watchlist | 404 | WATCHLIST_NOT_FOUND |
| Missing review for edit | 404 | RESEARCH_REVIEW_NOT_FOUND |
| Non-current edit, stale revision/generation | 409 | RESEARCH_REVIEW_NOT_EDITABLE / RESEARCH_CONFLICT |
| Retry key reused with incompatible intent | 409 | RESEARCH_RETRY_KEY_REUSED |
| Symbol/review/storage capacity | 409 | RESEARCH_SYMBOL_LIMIT_REACHED / RESEARCH_HISTORY_LIMIT_REACHED / STORAGE_BUDGET_EXCEEDED (align actual names) |
| Oversized body | 413 | PAYLOAD_TOO_LARGE |
| Unexpected storage/RPC exception or missing binding | 500 | PERSISTENCE_ERROR |

Define stale cursor behavior consistently with TASK-049 (malformed cursor 400; valid but obsolete generation requires reload, with stable conflict semantics). Expected repository outcomes are discriminated results; never classify thrown errors by message. Conflict details must be user-scoped and contain only necessary version metadata. No raw exception text, SQL, stack traces or request values in client errors.

## 9. Diagnostics and security

Reuse DiagnosticLogger or a narrowly scoped existing abstraction. Log anomalies only, using closed reason enums and allowlisted context. No raw Research exception messages, review text, focus, URL, user ID, email, JWT, cookies, payload, retry key, cursor, object ID, storage key or SQL. Do not log successful normal operations or routine validation failures unnecessarily. Test that thrown errors containing sensitive synthetic strings cannot leak into logs or responses. Research reads and writes must be user-isolated even for identical symbols/review IDs. No public storage Worker endpoints or administrative functionality. Keep existing Access behavior unchanged.

## 10. Verification and regression coverage

Add focused unit/application tests with fake repositories and injected clock, route tests with explicit auth and early-rejection assertions, and real workerd integration coverage for the new HTTP-to-storage boundary where feasible using the established separate integration configuration. Do not replace real transaction tests with mocks. Use synthetic local identities only; no remote calls or production data. If a full authenticated built-worker round trip needs temporary local JWKS fixtures, keep them isolated, remove temporary secrets, and record reproducibility for TASK-056; no production auth bypass.

Required scenarios include all five endpoints, authenticated/unauthenticated and invalid identities, cross-user isolation, owned/foreign Watchlists, canonical and invalid symbols, confirmed absence versus storage failure, empty history, pagination and stale cursors, all draft validation and date boundaries, explicit intent, revision conflicts, replay and key reuse, capacity failures, no-op edit, generic RPC failure, privacy, and preview equivalence. Prove Research operations never call market-data/FX providers and do not mutate Valuation KV or invalidate allocations. Prove existing Valuation routes work without Research infrastructure. Use real local integration tests for representative append/edit/read/replay/conflict and history flows, including version propagation. Preserve existing tests and do not weaken assertions to make them pass.

Run and report actual results:

```sh
npm run test
npm run test:integration
npm run check
npm run lint
npm run build
npm run test:e2e
```

E2E is required here as a Valuation regression check because composition and HTTP infrastructure change, even though no Research UI is added. Explain skips and flakes honestly; do not label a failure pre-existing without evidence. Verify generated types using existing scripts if bindings change. No new dependency unless necessary and justified.

## 11. Documentation and carry-forward

Follow the documentation maintenance policy in CLAUDE.md. Update existing ARCHITECTURE.md sections in place to describe the implemented Research application/API boundaries; no task chronology. Update target design status, relevant ADRs and decision register (O10b resolved; TASK-054/049 acceptance recorded), and ROADMAP. Keep detailed API contract in an appropriate authoritative document if the main architecture would become unwieldy. Include endpoint examples, error mapping, version/retry semantics, absence semantics and preview context for frontend implementers. Preserve historical records and unresolved operational limitations.

Carry forward: TASK-051 must avoid unchanged-draft saves, protect against stale reads and writes across generations, scope errors/results to originating drawer and symbol, preserve explicit frequency clearing, and use preview context without loading full history. TASK-055 must inspect new/transitive dependencies. TASK-056 retains authenticated local preview procedure, billing/exposure checks, storage monitoring and recovery-generation renewal. TASK-057 retains the mobile Add stock flake investigation and previously recorded findings. TASK-058 retains version reconciliation and visual documentation checks. Do not implement those tasks here.

## 12. Acceptance criteria

1. All five authenticated endpoints work locally through the Research application layer and repository; no UI or public storage endpoint added.
2. Identity, ownership, symbol and all input boundaries are enforced; invalid requests do not reach storage where validation can precede it.
3. O10b is implemented deterministically with injected UTC clock and tested calendar boundaries.
4. Research writes use the existing 8 KiB bounded streaming path; existing 4 KiB behavior remains unchanged and both boundaries have byte-level regression tests.
5. Confirmed absence, unavailable data, conflicts, retries, capacity and unexpected errors have stable documented contracts.
6. Generation/revision and cursor semantics match TASK-049; no concurrency or idempotency guarantees are weakened.
7. Detail provides proven sufficient preview context without full-content history loading or duplicate scheduling rules.
8. Research never calls market/FX providers or changes Valuation data; existing routes remain independent of Research binding availability.
9. Diagnostics and errors do not leak sensitive information; tests cover malicious synthetic exception content.
10. Required unit, integration, E2E, check, lint and build commands pass; any unresolved blocker is explicitly reported.
11. Documentation describes actual implemented behavior, records approved decisions, and retains future work and limitations separately.
12. No remote resources, production data, Git staging, commits, pushes or deployment touched.

## 13. Completion report and stop condition

Report files changed, service responsibilities, composition strategy, exact endpoint/DTO contracts and status codes, O10b examples, transport byte measurements, preview context choice and equivalence evidence, revision/retry behavior, isolation and privacy evidence, integration runtime coverage, test counts and failures/retries, documentation updates, and every assumption/deviation or unresolved decision. Explicitly state whether any repository contract changed and why. Include any local runtime limitations and distinguish observed behavior from assumptions.

Mark TASK-050 Done only after technical acceptance criteria and required verification are satisfied. Leave all changes in the working tree for Product Owner review. Technical completion is not Product Owner acceptance. Stop before TASK-051. Do not stage, commit, push or deploy.

---

## 14. Completion report

Technical completion only; Product Owner acceptance is a separate step. TASK-051 was not started.

### 14.1 Files changed

- **New, shared (client-safe):** `researchDatePolicy.ts` (O10b), `researchApi.ts` (transport types),
  `researchPreview.ts` (preview helpers), with specs.
- **New, server:** `research/ResearchQueryService.ts`, `ResearchMutationService.ts`, `researchErrors.ts`,
  `researchOutcomes.ts`, `researchBoundary.ts`, `researchClock.ts`, `researchDiagnostics.ts`,
  `researchTestDoubles.ts` (tests only); `api/researchRequests.ts`, `researchDto.ts`, `researchHandlers.ts`.
- **New, routes:** `GET …/research-summaries`, `GET /api/research/{symbol}`, `GET`/`POST …/reviews`,
  `PUT …/reviews/{reviewId}` (five endpoints; no sixth, no public storage endpoint).
- **Modified:** `requestBody.ts` (`parseJsonBody(request, maxBytes = 4096)`, `MAX_RESEARCH_REQUEST_BODY_BYTES`),
  `errorMapping.ts` and `ApiError.ts` (Research codes, typed `details`), `createApplicationServices.ts` (new
  `createResearchServices`; `createApplicationServices` itself is unchanged), `DiagnosticLogger.ts` (one event name),
  `vitest.integration.config.ts` (aliases for the storage project), and comment updates in four source files.
- **Tests:** unit specs for every new module, `researchRoutes.spec.ts` (97 route tests),
  `tests/integration/research-api.test.ts` (10 HTTP-to-storage tests on real `workerd`), `tests/integration/stubs/`.
- **Docs:** new `docs/development/research-api.md` (the contract); in-place updates to `ARCHITECTURE.md` (new §7.5,
  §6, §7.4, §8.3, §12.2, §13.2, §16), ADR-012/013/015/016, the decision register, the roadmap, the target design,
  the development guide and `docs/README.md`.

### 14.2 Design

- **Services.** `ResearchQueryService` (summaries, detail, history) depends on `ResearchRepository` and, for membership
  lookup only, `WatchlistRepository`. `ResearchMutationService` (append, correct) adds the injected clock and the
  server-generated review ID. Neither knows Cloudflare, SQL, providers or HTTP. Query and mutation are separate because
  their dependencies differ (membership lookup versus clock and ID generation).
- **Composition.** `createResearchServices(platform, { developmentBuild, clock?, generateReviewId? })` is separate from
  `createApplicationServices`. Valuation never builds a Research repository; Research never builds a provider. A missing
  binding or a wrong jurisdiction fails closed as `500 PERSISTENCE_ERROR` before any object is addressed. It also needs
  `WATCHLIST_KV` (summaries only).
- **Validation order.** Authentication → path symbol and review ID → query → bounded body (8,192 bytes, before JSON
  parsing) → shared validators and metadata checks → services → clock policy → storage.
- **Repository contract: unchanged.** The existing `correctionContext` was sufficient for the preview context.

### 14.3 Endpoints and status codes

Specified with examples in [`docs/development/research-api.md`](../development/research-api.md). Success: summaries,
detail, history `200`; append `201` (`200` on replay); edit `200` including replay. Final error mapping: `400`
`INVALID_REQUEST`, `INVALID_SYMBOL`, `INVALID_RESEARCH_REVIEW` (field reasons), `INVALID_CURSOR`; `401`
`UNAUTHENTICATED`; `404` `WATCHLIST_NOT_FOUND`, `RESEARCH_REVIEW_NOT_FOUND`; `409` `RESEARCH_CONFLICT` (generation
mismatch and stale revision, with the current version), `RESEARCH_REVIEW_NOT_EDITABLE`, `RESEARCH_RETRY_KEY_REUSED`,
`RESEARCH_HISTORY_LIMIT_REACHED`, `RESEARCH_SYMBOL_LIMIT_REACHED`, `STORAGE_BUDGET_EXCEEDED`; `413`
`PAYLOAD_TOO_LARGE`; `500` `PERSISTENCE_ERROR` (also the exhausted revision counter, a store contract failure and
`invalid` store outcomes), `INTERNAL_ERROR` (unusable clock). `HISTORY_CHANGED` is a `200` with
`historyChanged: true`, no records and the current version; a cursor of another generation is `409 RESEARCH_CONFLICT`.

### 14.4 O10b

Accepted and implemented: a review date may not be later than UTC today + 1 day, inclusive. Examples (tested): on UTC
2026-12-31, `2027-01-01` passes and `2027-01-02` fails with `DATE_IN_FUTURE`; `2028-02-28` permits `2028-02-29`;
`2027-02-28` permits `2027-03-01` but not `2027-03-02`; `23:30-05:00` on 31 Dec is already 1 Jan UTC. An invalid clock
(Invalid Date, thrown error, non-Date, year outside 1900–2100) fails with `INTERNAL_ERROR`, never bypasses the check
and is diagnosed with a closed reason. Applies to append and correction.

### 14.5 Transport byte measurements

Largest legal canonical body (64-character retry key, 64-character generation, 16-digit revision, 1,000-unit comment and
250-unit focus of 3-byte characters, 2,048-character URL, both periods): **6,288 bytes** for append and edit (6,080 for
the review fields alone). Quote-, LF- and astral-heavy comments are smaller. Exactly 8,192 bytes passes and 8,193 fails
(`413` before JSON parsing, padded with an ignored unknown field) for both append and edit, at reader and route level;
4,096 passes and 4,097 fails on the default limit; absent, misleading small, misleading large and malformed
`Content-Length` and chunked streams are covered; the stream is cancelled once the limit is exceeded. No limit was
raised and nothing was truncated.

### 14.6 Preview context

Chosen: `currentReview` + `previewContext { alternativeCurrent, alternativeAnchor }` (scheduling fields only) +
`summary.reviewCount`, i.e. the store's existing correction context; no bounded history projection was needed. The
live summary depends only on the current review, the earnings anchor and the count, and a maximum over a union equals
the maximum of the maxima. `researchPreview.ts` runs the **real** shared lifecycle over the reduced set; it adds no
rule. Evidence: named scenarios (empty history, demotion, changed period or type, removal of the highest anchor, tied
checkpoints with label retention, backdated append, inherited/cleared/set frequency, override reset and preservation,
no-op, invalid drafts) and 8 seeds × 40 random histories × 12 comparisons (about 3,800) equal the full-history functions;
permanent negative controls show each context field is necessary; 13 scenarios (7 appends including the first, 6 corrections) against the **real store** over HTTP
equal the authoritative result. Limitations (documented): non-authoritative; `currentReviewId` is a placeholder when the
candidate becomes current; a candidate is assumed to sort after existing reviews on a date tie; a backdated append's
own stored frequency is not previewed.

### 14.7 Revision, retry, isolation, privacy

Preconditions are forwarded exactly as sent; a stale one is never replaced by a freshly read revision (the services
perform no read at all). Replays write nothing (revision unchanged, tested over HTTP); a create retry survives later
edits; the latest edit retry replays; a no-op edit is a revisioned mutation; key reuse with another intent is `409`. The
mutation response is the transaction's own result. Isolation: identical symbols and review IDs for two users address
different objects, a foreign generation or review ID cannot be used, identities are used exactly as issued, invalid
identities get `401` without touching storage. Privacy: thrown store errors containing synthetic secrets (SQL, comment,
URL, user ID, retry key) never appear in a response or in logged console output; DTOs are mapped field by field (a
poisoned storage object with hash/object-ID fields leaks nothing); diagnostics use a closed `operation`/`reason`
vocabulary. Research requests make no `fetch` call and write no Valuation KV (spied); Valuation routes and composition
work without any Research binding or configuration.

### 14.8 Verification (actually executed)

| Check | Result |
| --- | --- |
| `npm run test` | 68 files, **1,747 passed** (TASK-049's record states 62 files and 1,454 tests; I did not re-measure a baseline before starting) |
| `npm run test:integration` | 14 files, **95 passed** (85 existing + 10 new) |
| `npm run check` | 0 errors, 0 warnings (788 files) |
| `npm run lint` | Prettier and ESLint clean |
| `npm run build` | Succeeded |
| `npm run test:e2e` | **First run: 324 passed, 2 failed, 102 skipped.** The two failures were `stock-cards.spec.ts` (desktop) "Card→Table…" and "Table→Card…", the first timing out on `Allocated savings: €900`. Isolated re-run with `--repeat-each=3`: all passed. Second full run: **326 passed, 102 skipped, 0 failed.** Cause not identified; the tests mock `/api/*` and this task changes no Valuation or client code, but that is **not proven** pre-existing, so it is recorded as an observed intermittent failure. The 102 skips are the existing desktop-only and mobile-only guards |
| Built Worker smoke (`npm run preview`) | All five Research endpoints and a Valuation endpoint returned `401` (production auth path, no token); processes stopped |

An existing guard test (the local-only namespace value may appear only in allowlisted files) caught a literal in my first
route spec; the spec was changed, the guard was not.

### 14.9 Limitations, assumptions, deviations

- **Not done / not observed:** an authenticated end-to-end round trip through the built Worker (it needs temporary local
  JWKS fixtures; TASK-056 owns that procedure). The HTTP-to-storage tests call the real `+server.ts` handlers on `workerd`
  with injected `locals.user`; the authentication hook is covered by its own unit tests. No remote resource, production
  data, deployment, Git staging, commit or push was used.
- **Integration setup:** the storage project aliases `$lib` and a test-only `$app/environment` stub (`dev: true`) because
  local `workerd` cannot emulate jurisdictions; the EU path is covered by unit tests and the existing adapter tests.
- **Choices made within the specification:** flat request bodies; `Cache-Control: no-store` on Research responses;
  query parameters other than `limit`/`cursor` are rejected; summaries cover the first 1,000 stored symbols and flag
  `membershipTruncated` (no entries for the rest); `REVISION_EXHAUSTED` and store `invalid` outcomes map to
  `PERSISTENCE_ERROR`; `STORAGE_BUDGET_EXCEEDED` keeps the unprefixed name given in the specification; the preview
  helpers are in `shared/` (needed for the sufficiency proof and for TASK-051).
- **Unresolved:** none blocking. Billing, deployed exposure, PITR and ordered deployment remain TASK-056/058 gates; the
  mobile Add-stock flake (TASK-057) and the E2E intermittence above are untouched.
