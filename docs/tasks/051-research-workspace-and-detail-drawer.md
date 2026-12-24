# TASK-051 — Research Workspace and Detail Drawer

**Status: Done**  
**Target release:** 4.0.0  
**Dependencies:** TASK-048, TASK-049, TASK-050, TASK-054 (completed)

## 1. Objective and authorization

Implement the first user-facing Stock Research functionality: compact research indicators in the existing Valuation presentation and an accessible responsive detail drawer for reading, appending and correcting reviews. Preserve the existing Valuation workflows and information hierarchy, particularly Target Price and Savings Amount.

Delivery of this task constitutes Product Owner acceptance of TASK-050 and authorization for local implementation only. Record that acceptance and the implemented O10b policy in the appropriate decision register. No production deployment or remote resource access is authorized.

Read CLAUDE.md, ARCHITECTURE.md, docs/ROADMAP.md, docs/architecture/research-target-architecture.md, docs/development/research-api.md, relevant ADRs (especially ADR-012–016), and the completed TASK-049/050 records. Inspect actual DTOs, repository results, shared domain functions and existing components before implementation. The implemented API contract is authoritative; do not invent transport fields or silently change accepted semantics. Report conflicts or missing prerequisites.

## 2. Scope and non-goals

- Implement a typed Research HTTP client, independent reactive ResearchWorkspace, compact per-stock indicator, and detail drawer.
- Support confirmed absence, current review, append review, and edit current review, with scheduling preview and safe mutation retries.
- Keep Research identity user + canonical symbol, independent of Watchlist membership.
- Do not implement the Research Overview (TASK-052), history presentation or pagination controls (TASK-053), notifications, due dates, earnings calendar, historical editing/deletion, or export/import.
- Do not add inert tabs or history buttons. Do not introduce a second route merely to host the drawer.
- No changes to financial calculations, Valuation persistence, provider integrations, authentication policy, storage schema, or public API contracts. If a genuine contract gap blocks implementation, report it before changing backend behavior.
- Do not address unrelated responsive Target Price draft loss or E2E flakiness in this task; preserve findings for TASK-057.

## 3. Frontend architecture

Create a typed `researchApi.ts` following the established HTTP-client conventions. Consume the actual TASK-050 contracts for batch summaries, detail, POST and PUT. Preserve structured error codes, revision identities, retry results, and membershipTruncated. Do not import server-only modules. Do not implement history loading yet; reserve a clean independent lifecycle for TASK-053.

Create `researchWorkspace.svelte.ts` as a per-page-instance Svelte 5 reactive class or equivalent factory consistent with WatchlistWorkspace. Inject the API dependency for deterministic unit tests. Never export a mutable singleton. Keep the existing WatchlistWorkspace free of Research knowledge. The page coordinates active Watchlist identity and authoritative membership snapshots with the ResearchWorkspace; it must not become a second workflow controller.

Keep components presentational, with narrow typed props and intent callbacks. Suggested components: ResearchStatusIndicator, ResearchDetailDrawer, ResearchReviewForm and ResearchPlanPreview. Choose boundaries based on cohesion, not file count. Keep transient focus/dialog mechanics local; keep drafts and save lifecycle at a level that survives presentation changes and drawer closure where required. No component should call fetch directly. Reuse shared validation and preview functions rather than duplicating business rules. Server results remain authoritative.

## 4. Summary loading and Valuation integration

Load summaries when the active Watchlist's authoritative Valuation rows become available, not when filtered or sorted rows change. Use the existing batch endpoint; no per-row HTTP fan-out. Reuse loaded summaries on presentation changes and when opening a drawer. Refresh when membership or active Watchlist changes as needed; do not reload on every keystroke, sort, allocation, or Target Price save. Research failure must never block Valuation, disable its controls, clear its allocation, or change its sorting/filtering.

Distinguish these states explicitly:

| State | Meaning / presentation |
| --- | --- |
| Loading | Summary request pending; not assessed is not yet known |
| Research unavailable | Request failed; provide a compact retry affordance |
| Unknown / Not loaded | Symbol not covered by an authoritative response, including membership truncation |
| Not assessed | Successful authoritative response confirms no reviews |
| Intact | Actual thesis status |
| Under observation | Actual thesis status |
| At risk | Actual thesis status |

Use the actual response coverage contract. Do not infer absence from an omitted symbol unless the contract proves coverage. Handle membershipTruncated explicitly and show a concise explanation; never count uncovered symbols as Not assessed. A failed refresh may retain previously confirmed data only if visibly identified as stale/unavailable. Never show another Watchlist's status as if it were the current response. A symbol shared by Watchlists has the same Research identity.

Add a compact, keyboard-accessible indicator/action to each stock in Table and Cards. Prefer a small status marker adjacent to the company identity rather than a wide new data column; confirm the choice through measurement. Provide accessible text including symbol and status; color must not be the only cue. Keep thesis colors distinct from Distance to Target semantics. Allow opening detail even when summaries are unavailable or unknown. Do not introduce new financial sorting/filtering semantics.

Measure the existing table fit before changes and after integration at 1120, 1280 and 1600 px, and cards at 375, 768 and 900 px. Preserve existing no-horizontal-scroll behavior at widths where the table previously fit; if necessary adjust indicator placement or the measured breakpoint with documented rationale. Keep Target Price and Savings Amount legible and prominent. No page overflow. Only one Table/Card presentation remains mounted. The drawer must not be owned by either presentation and must survive breakpoint changes.

## 5. Detail drawer and interaction design

Use one accessible native dialog-based drawer at page/workspace level. On desktop use a right-side panel with adequate reading width; on narrow screens use a near-full/full-width layout with internal vertical scrolling. Keep title, symbol and close action clear, and save/cancel actions reachable without horizontal scrolling. Do not obscure or permanently consume Valuation table width when closed.

Show loading, unavailable with Retry, confirmed Not assessed, and assessed states separately. Never open a blank editable form as if a failed read proved absence. Display company name when available, symbol, and read-only Valuation context (Price, Currency, Target Price, Distance, Savings Amount if available) compactly without persisting or recalculating it.

For assessed stocks show current thesis, last fundamental review date, reviewed reporting period, earnings anchor, frequency, next review period and its automatic/manual source, monitoring focus, comment and source URL where present. Distinguish current review's reporting period from the highest earnings anchor. Use English labels and plain text; render comments with preserved line breaks and safe external links (`rel="noopener noreferrer nofollow"`); never use raw HTML or fetch source URLs.

Provide explicit actions: Add review (including first review) and Edit current review. Do not make historical reviews editable or show a history button yet. Show the difference between a new review and a correction in the UI. A correction preserves review identity and creation time per API. A successful backdated append may not become current; display the authoritative resulting summary and do not assume the submitted draft is current.

Focus the appropriate heading/control on open, trap focus through native modal behavior, restore focus to the originating control when possible (fallback to a sensible visible control if it was unmounted). Escape, backdrop and Cancel use one close policy. Dirty drafts require confirmation before discard, including switching symbol or mode. An in-flight save is not cancelled merely by closing the drawer; explain that it may complete. Avoid duplicate dialogs and duplicate form controls. Provide accessible labels, error associations, busy states and live status announcements. Test keyboard and touch interactions.

## 6. Review form and validation

Use actual shared types and limits. Fields: reviewedAt (date-only), reviewType (EARNINGS / EVENT_DRIVEN), reportingPeriod (label and fiscal year), thesisStatus, reviewFrequency, nextReviewPeriodOverride, monitoringFocus, comment, sourceUrl. Use user-facing English labels, including Intact, Under observation, At risk; Annually, Semi-annually, Quarterly. Reporting period is required for earnings and optional context for event-driven reviews. Preserve original Q/H/FY labels. Do not infer fiscal year from calendar date. Use a sensible local-today default for a new draft, without UTC conversion of stored date-only strings; edit uses stored values. Server enforces UTC today + one day; browser validation is advisory and must not override server policy.

Use shared validators and constants for field bounds, Unicode, URL normalization and fiscal years. Mirror appropriate maxlength and input constraints; show field-specific feedback, including normalized URL length and rejected content. Preserve input after validation or server failure. Do not silently truncate or round data. The API's 8 KiB raw body limit remains authoritative.

Preserve explicit intent: on append distinguish omitted frequency (inherit according to lifecycle), null (clear), and explicit value; distinguish omitted override (lifecycle default), null (clear), and explicit period. On edit always send both fields explicitly as null or value, echoing unchanged values. A thesis-based frequency suggestion is assistance only, never silently applied over a deliberate selection or clear. Make inheritance, automatic scheduling and manual override understandable. Warn when an override is at or before the automatic checkpoint, but do not reject a valid override. Event-driven reviews must not silently shift the earnings anchor.

Avoid unnecessary saves of unchanged edit drafts using semantic comparison of normalized inputs and explicit intent, not formatted text alone. A new review with identical content may still be a legitimate new intent. Prevent duplicate submission while saving.

## 7. Pre-save preview

Use `researchPreview.ts` and the actual detail correction context from TASK-050 (current review, alternativeCurrent, alternativeAnchor) with the shared lifecycle. Do not load full history or a history page to derive a plan. Show resulting thesis, earnings anchor, next review period and automatic/manual source where relevant, especially when review type, reporting period, frequency or override changes. Clearly label preview as non-authoritative. Handle first review, backdated append, event-driven review, current correction changing anchor or current identity, explicit clear, and fiscal rollover. Verify which preview operations the existing helper supports; if append preview needs information not supplied by the contract, do not fabricate it: report the limitation and show only a provably correct preview. Never invent IDs/timestamps in a way that changes authoritative ordering; use documented preview inputs. Invalid drafts must not display a misleading computed result. Server-confirmed results replace preview after save.

## 8. Request lifecycle, revisions and retry safety

Maintain independent summary and detail request generations, with a separate save lifecycle. Reserve independent history generation for TASK-053. Use deterministic request ownership checks in addition to cancellation where appropriate. A save is a server mutation and must never be treated as cancelled solely because the drawer closed, a symbol changed, a Watchlist switched, or a component unmounted.

- Capture originating symbol, drawer instance, draft intent, expected revision/generation and retry key at submission.
- Merge successful authoritative results into the correct symbol's confirmed state, even after close/switch, without overwriting a different drawer's draft or errors. Scope notifications to the originating operation; provide visible outcome feedback if the original drawer is gone.
- Prevent stale GET responses from overwriting newer confirmed saves in summaries and detail. Compare revisions only within the same storage generation and according to actual symbol/user revision semantics. Do not compare opaque generation strings lexically. On generation mismatch invalidate affected cached state and in-flight reads, require authoritative refresh and prevent old drafts/retry intents from silently becoming valid. Test delayed pre-recovery responses and ensure they cannot switch a confirmed generation back. If ordering is ambiguous, discard and refresh rather than guessing.
- Keep one immutable retry identity and canonical payload for each logical mutation. On transport failure or ambiguous outcome, retry the same key, payload and precondition. Do not regenerate keys on retry or automatically resubmit an edit against a newer revision. Distinguish definitive validation rejection, conflict and ambiguous failure. If the user changes an ambiguous draft, require resolution or explicit abandonment of the original intent and refresh before a new intent; warn that the original may have succeeded. Respect the bounded edit retry guarantees of ADR-015. A replay must not increment revision or create duplicate entries.
- On revision conflict retain draft, explain that data changed, and offer reload/review of current authoritative data before a deliberate new save. No silent overwrite, auto-rebase or force-save. Handle not-editable, capacity, storage budget, retry-key reuse, authentication and persistence failures using stable API codes and understandable feedback. Do not expose raw infrastructure text.
- Research operations must not participate in Valuation managementBusy or invalidate allocation. Do not allow overlapping conflicting Research saves for the same symbol; document any broader Research-only serialization choice.

## 9. Testing

Add focused unit tests for the HTTP client, workspace and any pure presentation helpers. Use injected fake APIs and deferred promises rather than sleeps. Cover:

- Summary loading, coverage/truncation, retry, confirmed absence, membership changes, no reload on filter/sort/valuation mutations, and isolation across workspace instances.
- Out-of-order summary/detail reads, AAPL to MSFT drawer switch, Watchlist switch, close during save, late success/failure, stale GET after successful mutation, generation changes and conflict handling.
- Append vs edit, backdated append, explicit null vs omitted values, unchanged edit suppression, validation, preview equivalence using existing helpers, stable retry key/payload, duplicate-submit guard, ambiguous save and definitive rejection.
- Valuation independence, including allocation preservation and Research failure without Valuation failure.

Add persistent Playwright coverage using mocked API responses following repository conventions. Cover desktop and mobile status indicators, drawer open/close/focus/keyboard, first review, append, edit, invalid inputs, explicit clear, conflict, unavailable/retry, dirty close, save after close, responsive switching, safe source links and visible feedback. Verify no history control or duplicate interactive elements. Include measured layout regression assertions and screenshots for manual review with synthetic data. Existing E2E tests may need Research mocks; avoid weakening their Valuation assertions. No live providers or remote services in normal E2E tests.

Run all configured checks: `npm run test`, `npm run test:integration`, `npm run test:e2e`, `npm run check`, `npm run lint`, `npm run build`. Report first-run failures as well as reruns; do not claim pre-existing flakiness without evidence or hide failures by raising timeouts. Review at representative viewport widths and report what was actually inspected.

## 10. Documentation and carry-forward

Follow CLAUDE.md documentation maintenance policy. Update existing architecture sections in place to describe the implemented client responsibilities and runtime flows. Update target design status, README features where appropriate, ROADMAP and task record. Do not append a task chronicle to ARCHITECTURE.md. Keep ADRs consistent; no new architectural decisions without approval.

Carry forward TASK-052 overview and TASK-053 history (independent history request lifecycle, keyset cursor, historyChanged reload, historical snapshot labels). Preserve TASK-056 authenticated built-worker verification, recovery and monitoring requirements. Record TASK-057 investigation of intermittent E2E failures from TASK-049/050 (traces, busy states, responsive switching; no blanket timeout increases), plus existing naming and draft-loss findings. Preserve TASK-055 dependency/security audit and TASK-058 release/versioning and screenshot gates. Do not implement these later tasks now.

## 11. Acceptance criteria

1. Research indicators and detail drawer work in both stock presentations without displacing core Valuation data or introducing horizontal page scrolling.
2. All summary/detail availability states are distinguishable; uncovered symbols are never shown as Not assessed.
3. Append and current-edit workflows use the implemented API, shared validators and explicit-intent semantics; no historical editing or inert controls.
4. Correct, clearly labelled preview is derived from sufficient context without full history or duplicated scheduling logic.
5. Late reads and saves, conflicts, generation changes and retries cannot silently overwrite newer confirmed data or another drawer's draft.
6. Valuation remains usable independently of Research, and its allocation is unchanged by Research mutations.
7. Per-instance state, narrow component boundaries, accessible responsive dialog and safe plain-text rendering are maintained.
8. All applicable verification commands pass; any unresolved failures or contract limitations are explicitly reported and block Done if acceptance criteria are unmet.
9. Documentation accurately distinguishes implemented functionality from planned Overview and History.
10. No production deployment, remote access, Git staging, commit or push.

## 12. Completion report

Report files added/changed; actual component and workspace ownership; API methods and DTOs used; summary coverage policy; form and preview behavior; revision/generation and retry semantics; race-condition tests; accessibility and measured layout before/after; verification results including failures/skips; documentation changes; assumptions, deviations and unresolved issues. Identify any decisions made without explicit guidance and their rationale. Record technical completion in the task and roadmap only when acceptance criteria are satisfied. Product Owner acceptance remains separate. Stop before TASK-052.


---

# Completion record (implementing agent)

Technical completion only. Product Owner acceptance is a separate, later step. TASK-052 was not started. Nothing
was deployed, no remote resource was accessed, and nothing was staged, committed or pushed.

## 1. Files

**Added (client, `src/lib/client/`):** `researchApi.ts` (typed HTTP client), `researchWorkspace.svelte.ts`,
`researchState.ts` (pure immutable merge rules), `researchDraft.ts` (form model and validation through the
shared validators), `researchPlanPreview.ts` (preview adapter), `researchPresentation.ts` (labels, indicator
presentation, error wording), `researchTestFixtures.ts`, and specs for each (`*.spec.ts`).
**Added (components):** `ResearchStatusIndicator`, `ResearchDetailDrawer`, `ResearchReviewDetails`,
`ResearchReviewForm`, `ResearchPlanPreview`.
**Added (E2E):** `research-indicators.spec.ts`, `research-drawer.spec.ts`, `research-layout.spec.ts`,
`fixtures/research.ts`, `support/researchRoutes.ts`, `support/test.ts`.
**Changed:** `+page.svelte` (composition), `StockPresentation`, `WatchlistTable`, `WatchlistCards` (marker and two
props), `app.css` (thesis colour tokens), `support/watchlistRoutes.ts` (records membership for the default
Research mock), the eleven existing E2E specs (import `test`/`expect` from `support/test.ts`; six
request-counting tests additionally wait for Research to settle, see §7), and documentation (§8).
No server, shared, storage, schema, API-contract or Valuation-calculation file was changed.

## 2. Ownership

`WatchlistWorkspace` has no Research knowledge. `ResearchWorkspace` (one instance per page) owns summary
state, confirmed per-symbol state, the single drawer, one draft per symbol with its save operation, and
notices. The page only passes the active Watchlist's membership (`membershipKey` changes only with the
Watchlist or its stock list) and wires callbacks. Components are presentational: `ResearchDetailDrawer` keeps
only dialog mechanics (`showModal`, heading focus, focus restoration, Escape and backdrop routing to one
close handler). No component calls `fetch` or imports the workspace.

## 3. API methods and DTOs used

`GET /api/watchlists/{id}/research-summaries`, `GET /api/research/{symbol}`, `POST /api/research/{symbol}/reviews`,
`PUT /api/research/{symbol}/reviews/{reviewId}`, with the DTOs of `shared/researchApi.ts` unchanged. The history
endpoint has no client yet (TASK-053). Error `code`, `status` and typed `details` are preserved
(`ResearchApiError`); response shapes are guarded and a malformed 2xx becomes `INVALID_RESPONSE`.

## 4. Summary coverage policy

Coverage is exactly the stored symbols the authoritative response answered. `NOT_ASSESSED` is shown only for
such an entry; `UNAVAILABLE` entries and failed requests are *Research unavailable*; a symbol without an entry
(including beyond `membershipTruncated`) is *Research not loaded* with a concise note. A different Watchlist than
the one the summaries belong to is *Loading*. Failed refreshes do not retain old statuses (a deliberate
simplification: all rows become *unavailable* with Retry). A request is made when the Watchlist changes or a
stock is not covered; **an empty Watchlist makes no request** and a removal makes none.

## 5. Form, preview, revisions, retries

Behaviour is described in [ARCHITECTURE.md §10.6](../../ARCHITECTURE.md#106-research-workspace-indicators-and-detail-drawer).
Points that needed a decision, taken without explicit guidance:

- `expectedSymbolRevision` is **sent on every append** (including `0` for a first review), not omitted: the
  preview and the inherited frequency depend on the state the user saw, and the API documents that independent
  appends are only possible by omitting it. A concurrent change therefore asks the user to reload instead of
  silently appending against different context.
- Ambiguous outcome = status `0`, `>= 500`, `408`, `429`, or an unreadable 2xx; everything else is definitive.
- While an outcome is unresolved the draft is read-only; "Discard this attempt and check current data" is the
  explicit abandonment and requires a reload before saving.
- After a conflict or a changed version, saving needs an explicit "Continue with current data"; a correction whose
  review is no longer current becomes a labelled new review.
- At most one unresolved save per symbol; saves for different symbols are not serialized (Research-only choice).
- A failed summary refresh shows *all* rows unavailable (no stale retention).
- Three automatic reloads after generation changes, then the user retries (guard against ping-pong).
- Preview limitation (from the API contract): a backdated append's own stored frequency is not previewed and a
  candidate is assumed to be created after existing reviews; neither affects the shown live summary.
- Drafts are in memory only (lost on page reload); recorded as a known limitation in ARCHITECTURE.md §15.4.

## 6. Race-condition and safety tests (unit, injected fake API, deferred promises)

`researchWorkspace.spec.ts` (57 tests) covers: summary loading and every indicator state; truncation never
counted as Not assessed; retry and no implicit retry; no request for unchanged, removed or repeated membership
and none for an empty Watchlist; Watchlist switch with a late older response; overlapping summary requests;
shared identity of `aapl`/`AAPL`; isolation between workspace instances; a late older summary not overwriting a
newer confirmed save; generation change (response discarded, cache invalidated, reload), a **delayed
pre-recovery response unable to switch the generation back**, and bounded reloading; AAPL to MSFT drawer switch
with a late response; a stale detail re-read; dirty-draft confirmation on switch, close and mode change; first
review, explicit `null` versus omitted values, validation without a request, the duplicate-submit guard, backdated
append; correction echoing, explicit clearing, unchanged-correction suppression; ambiguous save with an identical
retry (same frozen object, same key), abandonment and reload, retry refused after a generation change;
definitive rejection with a new key afterwards; conflict handling (blocked until reload and explicit continue;
conversion to a new review); close during save with late success and late failure, scoped to the originating
symbol; a success issued before a generation change; a stale GET after a successful save; exact preview
(demotion); and Valuation independence (allocation preserved, no `managementBusy`) using a real
`WatchlistWorkspace`. The other specs cover the HTTP client (including shape guards and ambiguity
classification), form validation and explicit intent, preview equivalence against the shared helpers,
presentation wording and the merge rules.

## 7. Verification (actually executed)

| Check | Result |
| --- | --- |
| `npm run test` | 74 files, **1,874 passed** (before the task: 68 files, 1,747) |
| `npm run test:integration` | 14 files, **95 passed** (unchanged; the logged uncaught exceptions are the deliberate unsupported-schema tests) |
| `npm run check` | 0 errors, 0 warnings (812 files) |
| `npm run lint` | Prettier and ESLint clean |
| `npm run build` | Succeeded |
| `npm run test:e2e` | Final tree: **5 consecutive full runs, each 394 passed, 112 skipped, 0 failed** (506 tests; the skips are the existing desktop-only and mobile-only guards, plus the Research desktop-only and touch-only tests). The original 11 specs alone, 5 runs: 326 passed each (no change from before) |

**First-run failures and what was found (not hidden).** The first full run with the Research code passed
(394). Later full runs on the same tree failed intermittently (3 of the next 5 runs, then in several further runs),
always 1 to 3 tests and a different one each time. Controls: the untouched `HEAD` (copied with read-only
`git archive`) passed its 326 tests in 3 of 3 runs; my tree with only the original 11 specs passed 5 of 5.
Investigation found one cause that **was introduced by this task**: the new, asynchronous `research-summaries`
request is a third `/api/*` request, and six existing tests that count API requests (`responsive-layout`
"without any additional server request", and the "no request" tests of filtering, sorting and cards) took their
baseline before it arrived. Their Valuation assertions are unchanged; they now call `waitForResearchSettled`
before the baseline, and an empty Watchlist no longer requests at all. After that, 5 of 5 runs were clean. Other
failure messages seen in the earlier runs (`net::ERR_EMPTY_RESPONSE`, "Execution context was destroyed ... navigation",
and `Allocated savings: €997` not visible) did **not** recur after the fix and were **not diagnosed**: the last has
the same signature as the intermittent failure recorded by TASK-050, but I did not reproduce it on `HEAD`, so I do
not claim it is pre-existing. No timeout was raised. It stays with TASK-057 (see §9).

## 8. Layout and accessibility, measured

Before (unchanged Valuation, 5 synthetic stocks including a long name and a large JPY price, 900 px high):

| Width | Mode | Container scroll / client | Name cell | Target Price cell / input |
| ---: | --- | ---: | ---: | ---: |
| 1120 | Table | 1088 / 1088 | 168 | 128 / 96 |
| 1280 | Table | 1248 / 1248 | 328 | 128 / 96 |
| 1600 | Table | 1568 / 1568 | 648 | 128 / 96 |
| 375 / 768 / 900 | Cards | card scroll = client; page scroll = viewport | n/a | n/a |

After integration the permanent `research-layout.spec.ts` asserts the same values: the table still fits with no
horizontal scrolling at 1120, 1280 and 1600 px, the Name cell is 168, 328 and 648 px, the Target Price cell 128
and its input 96 px, the marker is at most 32 px wide and sits inside the Name cell clear of the next column; cards
fit at 375, 768 and 900 px with the marker inside the card and at least 32 px high; the page never overflows.
**Choice:** a marker beside the company name (an icon button, no new column; Cards add the status text), so the
breakpoint (1120 px) did not change. The drawer panel is at most 608 px (full width at 375), its body never
scrolls horizontally, the page behind does not scroll, and Save and Cancel stay in view. Screenshots are attached
to each run's Playwright report (and left in `test-results/`, not committed).

Actually inspected by eye: Table at 1120 px, Cards at 375 and 768 px, the drawer (read view and form) at 1280 and
375 px. Not inspected by eye: Table at 1280 and 1600 px and Cards at 900 px (asserted numerically only), and
no real touch device or screen reader; touch is exercised with Playwright taps on the mobile project; keyboard
behaviour with key presses (focus on open, restoration on Escape, close button and backdrop, native modal
behaviour keeping focus off the inert page).

## 9. Documentation, carry-forward, limitations

Updated in place: ARCHITECTURE.md (introduction, §1.2, §8.3 heading and status, §10.1, §10.5, new §10.6, new §11.5,
§15.1, §15.4, §16, §17), the Research target design (status and §10 realization note), ROADMAP (statuses,
carry-forward, gates), the decision register (TASK-050 acceptance, TASK-051 release, O10b UI policy, proposal row),
ADR implementation notes (012, 013, 015), the API contract status, the development guide (E2E conventions) and the
README. The heading anchor `§8.3 ... (implemented, not deployed)` changed (it no longer says "no UI"); every
link to it was updated. No ADR decision text was changed and no new architectural decision was recorded
without approval.

Carried forward unchanged: TASK-052 (Overview, own measured breakpoint, uncovered symbols never counted as Not
assessed); TASK-053 (independent history lifecycle, keyset cursor, `historyChanged` reload, snapshot labels);
TASK-056 (authenticated built-worker verification, recovery, monitoring); TASK-055 (dependency and security
audit); TASK-058 (release, versioning, screenshot gates). **TASK-057** additionally receives: the intermittent
E2E failures described in §7 and those of TASK-049/050 (use traces, busy states and responsive switching; no blanket
timeout increases), the existing Target Price draft loss across the breakpoint (not touched here) and the naming
findings.

Unresolved or limited: nothing blocks an acceptance criterion. Known limits: drafts are not persisted across a
reload; a failed summary refresh shows every row unavailable; no real-device or screen-reader testing; the
history endpoint has no client; remote behaviour of the storage Worker and the real Cloudflare Access flow remain
unverified (TASK-056).
