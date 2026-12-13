# TASK-051 Follow-up — Research Usability and Visual Refinement

**Status:** Done  
**Prerequisite:** TASK-051 (accepted)  
**Next task:** TASK-052 — Responsive Research Overview

## 1. Context and objective

The Product Owner reviewed the implemented Research indicator, responsive Valuation views and Research detail drawer in actual use. The underlying architecture is accepted. The UI currently exposes too much internal domain terminology, uses unnecessarily wide controls and repeats information. Improve the existing experience before building the Research Overview and History.

Read CLAUDE.md, ARCHITECTURE.md, the Research target architecture, the Research API contract, the decision register, ROADMAP.md and TASK-051 before implementation. Inspect the actual components, workspace and shared domain helpers. The Product Owner approves the UX refinements specified below; this does not authorize changes to domain rules or transport contracts.

## 2. Scope and architectural constraints

- Preserve the independent ResearchWorkspace and WatchlistWorkspace, the page-owned drawer, typed API client and existing shared validators and preview helpers.
- Keep Target Price and Savings Amount central to Valuation. Do not introduce a Research table column or reduce the existing numeric column widths.
- Preserve all seven Research indicator states, user isolation, revision checks, retry identity, independent request/save lifecycles and dirty-draft protection.
- Reuse existing CSS tokens, SVG icons and components where appropriate. No new UI library or production dependency.
- Keep server authority unchanged. No server, storage, API-contract, scheduling or allocation changes.

## 3. Valuation Research indicator

Place the Table indicator immediately after the visible company name, rather than at the far end of the Name cell. For long names, allow the name to truncate while keeping the indicator visible and operable. Do not let the indicator shrink or overlap adjacent cells. Preserve the full company name affordance.

Provide a clear hover tooltip containing the complete Research status, an accessible name including symbol and status, visible keyboard focus and a usable pointer/touch target. Do not rely on hover or color alone. Preserve the existing Retry behavior for unavailable data and the distinction between unknown and Not assessed. Cards retain the written-out status in their header, wrapping gracefully when necessary.

Measure the Table at 1120, 1280 and 1600 CSS pixels. Preserve the existing 1120px breakpoint, 96px Target Price input and absence of horizontal scrolling. Verify long company names and symbols as well as ordinary fixtures.

## 4. Detail drawer — read mode

Use a compact header containing symbol, company name, one prominent thesis/status indicator and the close action. Remove duplicate thesis presentation. Keep the drawer accessible as Research for the selected symbol.

Replace the visually heavy Valuation box with a compact read-only context strip: Price, Target Price and Distance. Retain currency and existing numeric formatting and distance semantics. Wrap on narrow screens. Do not make Valuation editable here.

Present the current review in a coherent information hierarchy:

- Last review date, review type, reviewed reporting period and effective review frequency.
- Latest reviewed earnings period (the user-facing name for Earnings Anchor). Keep it distinguishable from the current review's reporting period, especially after event-driven or backdated reviews.
- Prominent Next review period, with an accurate Automatic schedule / Manual schedule / Not scheduled indication. Never imply a calendar due date or overdue status from a fiscal period alone.
- Monitoring focus, comment and source link when present; preserve safe text rendering and existing URL validation.
- Add review and Edit current review as distinct actions; show the review count without introducing a history button.

Keep the first-review empty state clear and actionable. Preserve loading, unavailable, retry, conflict and save feedback. Avoid duplicate status text and unnecessary persistent success banners while retaining accessible confirmation of saves, including saves completed after closing the drawer.

## 5. Review form layout

Organize the form into three sections: Review details, Review schedule, Research notes.

### Review details

Use a compact two-column layout where the drawer width permits, stacking at narrow widths. Group Review date with Review type, and Reporting period with Fiscal year. Use native accessible controls. Present the three thesis choices as clearly labelled radio options with the existing status glyphs and colors. Do not silently select a thesis for a first review if the existing workflow requires explicit selection.

Keep Earnings review and Event-driven review distinct. Preserve required/optional reporting-period semantics for each type. Reduce verbose help text to concise contextual explanations, without hiding material consequences.

### Fiscal year selection

Replace unrestricted numeric year entry with a bounded year selector for both reporting period and manual next-review period. All values permitted by the existing shared domain validators must remain reachable (currently 1900–2100; verify actual bounds, including any distinction between reporting and derived periods). Use the current calendar year as a convenient first-review suggestion and the last relevant fiscal year for subsequent reviews when appropriate. Keep the actual stored value when correcting an existing review. Do not infer the company's reporting period from the review date or silently overwrite an existing draft. Future fiscal years remain valid within the existing domain rules. Prefer convenient nearby years without excluding historical values. Preserve a genuinely unset optional reporting period.

### Review schedule

Present Annually, Semi-annually, Quarterly and No scheduled review as understandable choices, preferably compact radio controls. Where inheritance or an unset value is meaningful, provide a context-appropriate Not set or Keep existing frequency choice. Preserve the distinction between omission, explicit null and a concrete value; never collapse these merely because they currently produce the same display.

Show the resulting next review period prominently within this section. Use contextual actions such as Use automatic schedule, Keep existing manual period, Reset to automatic schedule and Set period manually only where applicable. A checkbox or equivalent simple control may reveal the manual fiscal period/year fields, but must not remove the ability to preserve or explicitly clear an existing override.

Preserve the accepted lifecycle: earnings reviews normally reset manual overrides, event-driven reviews retain them when the frequency is unchanged, and non-current backdated reviews cannot change current frequency or override. An explicit frequency change and all other cases must follow the actual shared lifecycle, not simplified UI assumptions. A manual period earlier than the automatic period must retain the existing warning/validation semantics.

### Research notes

Keep Monitoring focus, Comment and Source URL optional, with existing length limits and validation. Use suitable text inputs/textarea and concise placeholders. Preserve all existing fields and their values in correction mode.

## 6. Preview and terminology

Reuse researchPreview.ts and the existing reduced correction context. Do not duplicate fiscal scheduling or lifecycle rules in components. The preview remains non-authoritative; the saved server result is authoritative.

Replace developer-oriented wording with Review outcome preview or a concise equivalent. Display the calculated next period in Review schedule, avoiding a second redundant preview panel. Retain visibility of consequential changes to thesis, frequency, anchor and override when relevant. Show contextual explanations only when supported by the actual preview result, e.g. Current thesis remains unchanged for a non-current backdated review, Regular review schedule remains unchanged for an event-driven review that actually preserves it, or Manual schedule when an override wins. Do not claim that every event-driven review preserves the schedule.

Use Latest reviewed earnings period instead of Earnings anchor in user-facing text. Internal identifiers remain unchanged. Preserve existing preview warnings, invalid-draft handling and conflict protection. Do not display stale preview results as valid when required input is invalid.

## 7. Date and fiscal-period formatting

Introduce or reuse a cohesive client presentation helper for Research dates and periods, shared by read mode and preview and suitable for reuse in TASK-052/053.

- Display date-only values using browser locale (e.g. 13.12.2026 in de-DE, 12/13/2026 in en-US). Use explicit date-only-safe formatting, e.g. UTC timezone for a validated ISO date, so no timezone changes the calendar day.
- Preserve YYYY-MM-DD in drafts, API and persistence; do not change O10b.
- Format full-year periods as FY2027, quarters as Q3 FY2026 and half-years as H1 FY2026. Preserve the actual reported period rather than converting Q4 or H2 into FY for display. Canonical scheduling output remains the domain's responsibility.
- Missing values must not become fabricated dates or periods. Use the existing missing-value convention.

## 8. Responsive behavior and accessibility

Keep the native modal dialog, focus trapping, Escape/close behavior, focus restoration and discard confirmation. Preserve the draft across Table/Card changes. Ensure the header and action footer do not obscure scrollable content or validation messages; first and last form fields must be reachable. On invalid submission, make the relevant error visible and focus the first invalid field where appropriate. Mark only the invalid control invalid when the error is field-specific (e.g. a bad fiscal year must not imply a valid period selection is invalid).

Save and Cancel must remain easy to reach without covering content. Preserve keyboard submission, busy states, duplicate-submit protection, conflict handling and same-payload retry behavior. Verify 375px mobile, 768px intermediate, 900px Cards and desktop drawer widths. Include long text, validation errors and manual schedule controls. No page-level horizontal overflow.

## 9. Testing and verification

Add focused unit tests for locale/date-only formatting (including different timezones), fiscal-period labels and form-intent mapping. Verify existing domain and workspace tests remain green. Test first review, append, correction, explicit frequency clearing, inheritance, override preservation/reset/manual selection, event-driven reviews with and without schedule changes, backdated reviews and invalid input. Assert actual outgoing payload semantics, not just labels. Confirm unchanged corrections send no mutation and retries preserve the original payload and key.

Add or update Playwright tests for indicator placement/accessibility, drawer read/edit modes, year selection, validation focus, responsive layout, draft preservation, and preview consistency. Preserve existing Valuation assertions and request-count synchronization. Do not mask intermittent failures by increasing timeouts or retries. Report observed failures and their actual diagnosis status.

Run npm run test, npm run test:integration, npm run check, npm run lint, npm run build and npm run test:e2e. Review actual screenshots of Table, Cards and drawer read/add/edit modes at representative desktop and mobile widths. Report which widths were visually inspected versus measured only. Do not claim real-device or screen-reader verification unless performed.

## 10. Documentation and roadmap

Follow the documentation maintenance policy in CLAUDE.md. Update existing architecture sections in place only where current UI behavior changes; do not append a task narrative. Update relevant API/development documentation only if needed for clarity, without changing contracts. Preserve historical task records.

Record TASK-051 Product Owner acceptance and this follow-up's approved UX scope. Carry forward the approved TASK-052 concept: Valuation/Research switch below Watchlist navigation, independent view state, status distribution with status filters, sorting by last review and next fiscal period, responsive Research Table/Cards, reuse of the drawer and already-loaded summaries, and explicit unknown/unavailable/loading semantics. Status counts must not treat unknown or truncated entries as Not assessed. The Overview itself is not part of this follow-up. Keep History in TASK-053 and unresolved E2E findings in TASK-057.

## 11. Acceptance criteria

1. Table indicator is visually associated with the company name, remains accessible and preserves Table fit and numeric column sizing.
2. Drawer has a compact read-only Valuation context, no redundant thesis display, and prominent accurate next-review information.
3. Form has three coherent sections, responsive compact controls and a bounded fiscal-year selector without narrowing valid domain input.
4. Frequency and override controls communicate user intent while preserving every existing mutation distinction and scheduling rule.
5. Preview uses shared domain logic, accurately describes consequences and remains non-authoritative.
6. Dates and fiscal periods are consistently formatted without timezone shifts or transport changes.
7. Drawer accessibility, dirty-draft protection, request lifecycle, revision and retry behavior remain intact.
8. Responsive measurements, visual checks and all applicable verification commands pass; any unresolved limitations are reported honestly.
9. Documentation is updated in place and the TASK-052 requirements are carried forward without implementing them.
10. No unrelated code, server/API/storage changes, new production dependencies or remote actions.

## 12. Completion report and stop condition

Report files changed, before/after layout, actual control-to-payload mapping, formatting examples, preview scenarios, measured viewport widths, screenshots reviewed, accessibility checks, tests executed and results, intermittent failures, decisions made without explicit guidance and remaining limitations. Include any divergence from the approved UX concept and explain why.

Mark this follow-up Done only after technical completion. Product Owner acceptance is separate. Leave TASK-051 Done. Do not stage, commit, push, deploy, access remote resources or begin TASK-052. Leave changes in the working tree for review.

## 13. Completion report

Technical completion only; Product Owner acceptance is a separate step. Nothing was staged, committed, pushed, deployed or accessed remotely, and TASK-052 was not started.

### Files changed

- Application: `src/lib/client/researchPresentation.ts` (date/period formatting, schedule wording, tooltip, glyph mapping), `researchDraft.ts` (form context, frequency/schedule choices, field-specific errors), `researchPlanPreview.ts` (`scheduleUnchanged`, `previewHighlights`), `researchWorkspace.svelte.ts` (form context in `ResearchFormView`), new `researchFiscalYears.ts`; components `ResearchStatusIndicator`, `ResearchDetailDrawer`, `ResearchReviewDetails`, `ResearchReviewForm`, `ResearchPlanPreview`, `WatchlistTable`, `WatchlistCards`, new `ResearchGlyph` and `FiscalYearSelect`; `src/routes/+page.svelte` (one prop removed).
- Tests: unit specs for presentation, draft/intents, plan preview and fiscal years; E2E `research-drawer.spec.ts` (updated), `research-layout.spec.ts` (extended), new `research-review-form.spec.ts`.
- Documentation: `ARCHITECTURE.md` §10.5 and §10.6 (in place), `docs/ROADMAP.md`, `docs/decisions/README.md`. No server, storage, API-contract, scheduling or allocation file changed; no dependency added.

### Before / after layout

- Table: the marker moved from the far end of the Name cell to directly after the name; the name truncates (one line, ellipsis, full name as tooltip) and the marker is 32 px (was 28) and never shrinks. Name cell 168/328/648 px, Target Price cell 128 px and input 96 px at 1120/1280/1600 px are unchanged.
- Cards: written-out status kept; it wraps and the header aligns centrally.
- Drawer read mode: a compact header (symbol, company, one status chip, Close) replaces the three-line title block; the boxed Valuation section became a Price / Target Price / Distance strip (Savings Amount no longer shown there); a prominent next review period block replaces the Thesis line and the long definition list; the persistent success banner with Dismiss became a one-line status.
- Form: one long list became *Review details*, *Review schedule* and *Research notes* with a two-column layout that follows the drawer's width; selects for thesis, frequency and schedule became radio options; free fiscal-year text became a bounded select.

### Control-to-payload mapping

| Context | Control | Payload |
| --- | --- | --- |
| Append | Frequency *Not set* / *Keep existing (X)* | `reviewFrequency` omitted |
| Append | *No scheduled review* | `reviewFrequency: null` |
| Append | Annually / Semi-annually / Quarterly | the value |
| Append | *Use automatic schedule* / *Apply standard handling* | `nextReviewPeriodOverride` omitted |
| Append | *Keep existing manual period* (only if one is stored) | that period, explicitly |
| Append | *Reset to automatic schedule* (only if one is stored) | `null` |
| Append | *Set period manually* | the chosen period |
| Correction | any frequency / schedule choice | always explicit: `null` or a value for both fields; unchanged correction is not sent |
| Both | no optional reporting period chosen | `reportingPeriod` omitted |

### Formatting examples

`2026-12-13` → `13.12.2026` (de-DE), `12/13/2026` (en-US), unchanged in UTC±14 / UTC−11 (unit and E2E tests); `FY2027`, `Q3 FY2026`, `H1 FY2026`, stored `Q4` stays `Q4 FY2025`; missing → `—`.

### Preview scenarios covered (unit tests over the real shared lifecycle; E2E for the UI)

First review; append that becomes current (anchor moves); backdated append (*Current thesis remains unchanged*); event-driven with unchanged frequency (*Regular review schedule remains unchanged*, or *Manual schedule remains unchanged* when an override is kept); event-driven with a changed frequency (nothing claimed preserved, override reset); earnings review resetting an override; explicit manual period (*Manual schedule*, earlier-than-automatic warning); correction that demotes the corrected review; invalid draft (no result).

### Measured and inspected widths

- Measured (Playwright geometry assertions): Table 1120, 1280, 1600 px (fit, column widths, marker placement, long names incl. `HEXA-B.ST`); Cards 375, 768, 900 px (no overflow); drawer form 375, 768, 900, 1280 px (no page or body overflow, first and last fields reachable, action bar not covering the last field, one/two-column behaviour).
- Screenshots actually viewed: Table at 1120 px (long names), Cards at 375 px, drawer read mode at 768 and 1280 px, drawer form top/bottom at 375 and 1280 px with a validation error, long text and a manual period, and the add-first-review schedule section at 375 and 1280 px. Two defects found this way (action bar letting content show beneath it; header wrapping Close below the status at 375 px) were fixed. 900 px and 1600 px were measured only; no real-device or screen-reader verification was performed.

### Accessibility checks performed

Automated (Playwright): accessible names of the dialog (*Research · AAPL*) and of the markers, visible focus outline on the marker, radio groups named and marked `aria-invalid` as a group with focus on the first option, per-control `aria-invalid`, focus order inside the modal dialog, focus restoration, touch tap flow. Not performed: screen-reader testing, real-device touch.

### Verification (all executed)

| Command | Result |
| --- | --- |
| `npm run test` | 75 files, 1,918 tests passed |
| `npm run test:integration` | 14 files, 95 tests passed (the existing logged uncaught-exception line comes from the deliberate store-failure tests) |
| `npm run check` | 0 errors, 0 warnings |
| `npm run lint` | passed |
| `npm run build` | succeeded |
| `npm run test:e2e` | final run: 580 tests, 457 passed, 123 skipped (project-specific skips), 0 failed |

### Intermittent failures (not resolved)

Across four full E2E runs with the new spec file, two runs had failures in `watchlist-sorting.spec.ts` (run 1: tests at lines 183 and 211; run 2: line 170), always a sort state that did not reflect the preceding clicks (`aria-sort` `none`/`ascending` instead of `descending`/`ascending`); the third and fourth runs were green. The same file passed 9 of 9 isolated runs with `--workers=8 --repeat-each=3` and every run of the unchanged baseline (2 full runs), and 3 full runs without the new `research-review-form` tests were green. The failing tests do not call `waitForResearchSettled` after `page.goto`. **Diagnosis status: not diagnosed.** The correlation is with the extra parallel load of the new spec; a click-before-hydration race is a hypothesis, and an attempt to reproduce it on the baseline by delaying the client bundle did not fail. No timeout or retry was changed. This is added to the TASK-057 E2E investigation.

### Decisions made without explicit guidance

1. Table name truncates on one line with the full name as a `title` tooltip (a two-line clamp left the marker detached from the end of the second line).
2. Native `title` tooltip is kept (a custom tooltip would be clipped by the table cell's overflow); touch users get the same information in the drawer.
3. Savings Amount is no longer shown in the drawer's Valuation strip (the specification lists Price, Target Price and Distance).
4. The year list is a native `<select>` with the nearby window first (anchor +2 down to −4) followed by *Earlier years* and *Later years* groups; nothing is pre-selected. Later reviews centre on `max(last relevant fiscal year, current calendar year)`.
5. Schedule source is a radio group (the specification allows "an equivalent simple control"); *Keep existing manual period* and *Reset to automatic schedule* appear only when a manual period is stored. An explicit "clear" on an append without a stored manual period is not offered (it is equivalent to omission there) but remains representable if a draft already holds it.
6. Leaving the manual period restores its fields to their starting state so toggling leaves no stray change.
7. *Not scheduled* explains the missing input (no frequency / no earnings review / limit) rather than a date.
8. The save confirmation is a compact status line; the workspace's `dismissFeedback` remains but the drawer no longer offers a Dismiss button.

### Divergences and remaining limitations

No divergence from the approved UX concept. Limitations: the fiscal-year suggestion cannot know a company's fiscal calendar (by design); a native `<select>` of 201 years is long on touch devices (type-ahead and the nearby window mitigate it); the marker tooltip is a native `title`, unavailable on touch screens; the intermittent sorting failures above are unresolved.

## 14. Addendum: fiscal-year preselection

The first delivery of §5 *Fiscal year selection* offered the year list but preselected nothing (the completion report, decision 4, recorded this). The Product Owner asked for the missing preselection; it was added without changing domain validation, scheduling logic or the API.

- **First review:** the current calendar year is preselected. **New later review:** the last reviewed fiscal year (latest reviewed earnings period, else the current review's reporting period), otherwise the calendar year; the earlier `max(last, calendar year)` rule was replaced because the specification asks for the last reviewed year itself. **Correction:** the stored year, unchanged.
- **Manual next-review period:** choosing *Set period manually* (nothing stored) preselects the fiscal year of the automatically calculated period (`nextAutomaticReviewPeriod` over the preview's resulting anchor and frequency) when one exists; the period stays unchosen; a stored manual period is offered instead; a year the user already chose is never overwritten. The list still spans 1900–2100 with "Choose…".
- The preselected year is in the draft's starting values (`newReviewValues(now, year)`), so an untouched form is not dirty.
- **Decision without explicit guidance:** a year alone is not a reporting period. For an **event-driven** review (period optional), an unchosen period now means no reporting period is recorded, even though the year is preselected; otherwise the optional period could no longer be left unset. For an earnings review a missing period is still reported (on the period control only). Client form mapping only (`rawDraftInput`); the shared validators are unchanged.
- **Tests:** `researchDraft.spec.ts` (context rules, no overwrite, automatic-year patch), `researchWorkspace.spec.ts` (first, later and correcting drafts, clean start, explicit choice kept), `research-review-form.spec.ts` (first/later/manual preselection, payloads, 1900–2100 reachable, optional period unset); existing specs updated for the preselected year.
- **E2E observation:** after this change the first Playwright invocation after a source edit twice failed at page load (`.stock-row` not found, or the drawer not opening) and passed on re-run; the cause was not diagnosed (a cold dev server is suspected, not shown). See the verification results in the final report.
