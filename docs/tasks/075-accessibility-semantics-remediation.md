# TASK-075 — Accessibility Semantics Remediation

**Status:** Done; accepted by the Product Owner on 2026-12-24, with a documented Safari compatibility limitation (§6.11); GitHub CI passed (PR #33 and post-merge `develop`); deployed verification accepted in TASK-056 B5-4 on 2026-12-24 (§6.13)  
**Source:** TASK-056 Phase B, B2-2 Lighthouse audit (2026-12-23), [B2 record](056-phase-b-remote-operational-verification.md#162-browser-results-product-owner-2026-12-23)  
**Release:** 4.0.0. Schedule before the production release; it does not block TASK-056 B3.

## 1. Objective

Fix the three accessibility findings that Lighthouse 13.4.1 (axe) confirmed on the deployed candidate
(mobile navigation audit, empty-Watchlist state, accessibility score 89). Preserve the existing
appearance, behaviour and keyboard navigation.

## 2. Findings

| # | Rule (axe impact) | Finding | Source |
| --- | --- | --- | --- |
| 1 | `aria-required-children` (critical) | The Watchlist `role="tablist"` contains the active tab's destructive delete `<button>` (inside a `span.tab-item`), which is not a valid tablist child | `src/lib/components/WatchlistTabs.svelte` |
| 2 | `document-title` (serious) | The document has no non-empty `<title>` | `src/routes/+layout.svelte`, `src/app.html` |
| 3 | `landmark-one-main` (moderate) | The page has no `main` landmark | Route layout and page markup |

## 3. Requirements

1. **Tablist structure.** Only `role="tab"` elements may be owned by the tablist. Move the delete
   control out of the tablist, or use another valid ARIA pattern, keeping:
   - the visual placement next to the active tab;
   - its accessible name (`Remove watchlist "<name>"`);
   - the existing delete confirmation and explicit-target safeguards (TASK-069);
   - the busy and disabled states;
   - that clicking delete never selects a tab (the TASK-034 reason for the sibling layout);
   - the current tab and overflow-disclosure behaviour (TASK-035).

   Do not nest interactive elements.
2. **Document title.** Use a stable, non-empty application title, set once (for example in the root
   layout's `<svelte:head>`). No user data in the title.
3. **Main landmark.** Exactly one `main` landmark containing the primary content, without layout or
   breakpoint changes.
4. No CSP relaxation (no `unsafe-inline`), no new production dependency, no API or storage change.

## 4. Verification and acceptance

- Regression tests under `tests/e2e/` (the affected specs, for example `watchlist-tabs.spec.ts`), with
  API responses mocked as usual. They assert:
  - the tablist owns only tabs, and the delete control is still reachable by role and name and still
    confirms deletion of the explicit target;
  - the document title is non-empty;
  - exactly one `main` landmark exists.
- Existing tab, deletion, overflow and responsive specs still pass unchanged in intent.
- **Approved (Product Owner, 2026-12-23):** a development-only axe integration (for example
  `@axe-core/playwright` as a dev dependency) for automated accessibility assertions in the E2E suite.
  It is not a production dependency. Pin it like the other dev dependencies, and keep the role and
  structure assertions as well.
- Accessibility recheck: a Lighthouse accessibility audit (mobile and desktop) of a local production
  build, or of the candidate if the Product Owner deploys it, shows none of the three findings.
- `npm run check`, `npm run lint` and `npm run build` pass; the complete suite runs in GitHub CI.

## 5. Out of scope

Lighthouse's informative security suggestions (HSTS, COOP and Trusted Types headers, and `unsafe-inline`
for backward compatibility), SEO and bundle size. These are recorded in the TASK-056 B2 record.

## 6. Implementation record (2026-12-24)

Implemented on `feature/075-Accessibility-Semantics` against the detailed implementation specification
the Product Owner supplied on 2026-12-24 (phases A–D, test requirements and acceptance criteria). This
section records local technical completion only; GitHub CI, Product Owner acceptance and the deployed
verification are separate, later steps.

### 6.1 Baseline (before any change)

A temporary axe diagnostic (removed afterwards) on the unmodified app, both Playwright projects, with
mocked data (three Watchlists, the active one empty and populated), reproduced exactly the three B2
findings: `aria-required-children` (critical, target `.tabs`), `document-title` (serious, `html`) and
`landmark-one-main` (moderate, `html`). The only other violation of a full axe scan was `region`
(best-practice, moderate: content outside any landmark), a consequence of the missing `main`. The new
`accessibility.spec.ts`, run against the unmodified app, failed its title, landmark and tablist-ownership
assertions in both projects.

### 6.2 Changes and rationale

| File | Change |
| --- | --- |
| `src/lib/components/WatchlistTabs.svelte` | The tablist now contains only the `role="tab"` buttons; the `span.tab-item` wrappers are gone. The delete button is rendered once, for the active Watchlist, as the next sibling of the tablist inside the existing `.tabs` flex row. The tablist uses `display: contents`, so the tabs and the delete button are items of the same row, and CSS `order` (tabs after the active one `order: 2`, delete `order: 1`) renders the delete button directly after the active tab. A `-0.05rem` start margin keeps the former 0.2rem tab-to-delete spacing inside the 0.25rem row gap. Accessible name, `aria-busy`, disabled state and the `onDeleteActive` callback are unchanged. |
| `src/routes/+layout.svelte` | `<title>Watchlist</title>` in the root `<svelte:head>`: stable, server-rendered, no user data. |
| `src/routes/+page.svelte` | One native `<main>` wraps everything below the `<header>` (notices, loading and error states, the Watchlist bar, the view switch, empty states and content). The header stays the banner landmark; the modal Research `<dialog>` stays outside `main`. `main` is unstyled, so it adds no box geometry. The large textual diff is re-indentation; `git diff -w` shows 9 added and 2 removed lines. |
| `tests/e2e/accessibility.spec.ts` | New regression spec (6 tests, both projects). |
| `package.json`, `package-lock.json` | `@axe-core/playwright` `^4.14.1` as a dev dependency (caret, like the other dev dependencies; exact pins are documented exceptions). The lockfile adds exactly `@axe-core/playwright` 4.14.1 and `axe-core` 4.14.1, both `dev: true`, MPL-2.0. Compatibility: requires Node.js ≥ 22.12.0 (local 26.8.1, CI 24.24.0) and `playwright-core >= 1.0.0` (installed 1.62.1). No other package changed; no overrides or forced resolution. |
| `ARCHITECTURE.md`, `docs/development/development-guide.md`, `docs/ROADMAP.md` | Updated in place (navigation and accessibility semantics, testability; how to run and maintain the axe checks; status). |

Alternatives rejected: `aria-owns` re-parenting (axe still counts DOM children as owned, and it is ARIA
where native structure suffices); nesting the delete control in the tab (nested interactive content, and a
delete click would select the tab); a roving-tabindex tab pattern (changes keyboard navigation, out of
scope); moving the delete control to the end of the row (changes the visual placement).

### 6.3 Regression coverage (`tests/e2e/accessibility.spec.ts`)

axe runs with exactly the three remediated rules (no rule disabled, nothing excluded) and every scan also
asserts that each applicable rule appears in axe's `passes`, so an inapplicable rule cannot pass silently.

| Test | States | Asserts |
| --- | --- | --- |
| Server-rendered title | no Watchlists | the SSR HTML contains `<title>Watchlist</title>`; `Watchlist` after hydration |
| No Watchlists | empty application | one `main` (native, no `role="main"`), banner header, create form inside `main`, axe clean |
| Empty Watchlist (B2 audit state) | one empty Watchlist, delete present | the tablist owns one tab and no button; the delete control is reachable by role and name; tab selected; tablist inside `main`; all three rules pass |
| Populated Watchlists | three Watchlists, active in the middle, stocks loaded | tab names and `aria-selected` preserved; one delete control, outside the tablist, directly right of the active tab on the same row (desktop: before the next tab); mobile: only the active tab direct; all three rules pass |
| Delete control | three Watchlists | keyboard focus and Enter open the confirmation; dismiss deletes nothing and keeps the selection; accept deletes exactly the captured ID `wl-2` (TASK-069) |
| Loading and error | metadata held, then 500 | one `main` while loading and after the error, both inside `main`; axe clean |

### 6.4 Visual and functional regression evidence

- **Geometry:** a temporary diagnostic (removed afterwards) measured the boxes of every tab, the delete
  control, the overflow toggle, the create input, the Watchlist bar, the heading, the view switch, the
  stock presentation and the count line at 375, 768, 1024, 1280 and 1600 px for four tab layouts (three
  Watchlists with the active one in the middle; 13 Watchlists with overflow; five long names wrapping onto
  several rows; a single Watchlist), first on the original code and then on the changed code. All 20
  scenarios match within 0.02 px, with no structural difference (same elements, rows and wrapping).
- **Functional specs:** `accessibility`, `watchlist-tabs`, `watchlist-management`, `responsive-layout`,
  `ui-polish`, `security-headers`, `research-layout`, `research-overview`, `watchlist-filtering`,
  `watchlist-sorting` and `investment-allocation`, both projects: 260 passed, 62 skipped (existing
  per-project skips), 0 failed, 0 flaky. These cover selection, active-tab indication, the overflow
  disclosure with keyboard and Escape, creation, deletion confirmation and cancellation, explicit-target
  deletion, failed deletion, duplicate-submission protection, responsive navigation without horizontal
  overflow, and Valuation/Research navigation. No existing test was changed.
- **Security:** no change to the CSP module, `hooks.server.ts`, `vite.config.ts` or the CI workflow;
  `security-headers.spec.ts` passed. The built output (`.svelte-kit/cloudflare`, `.svelte-kit/output`)
  contains no axe code (the only text match, in a source map, was `wideQuery`).

### 6.5 Local verification

| Check | Result |
| --- | --- |
| `npm run check` | passed (0 errors, 0 warnings) |
| `npm run lint` | passed |
| `npm run build` | passed; `<title>Watchlist</title>` is in the server layout output |
| `npm audit --audit-level=high` | 0 vulnerabilities before and after the dependency change |
| Playwright | as in 6.4 (local configuration: no retries) |
| Unit and integration tests | not run: no business logic, application service, persistence or API boundary changed, and no unit test covers the changed components |

Pending in GitHub CI: the complete suite (Static Analysis, Unit Tests, Storage Integration, Browser Tests,
Build Verification, Dependency Audit, Dependency Review, CodeQL) and the CI Gate.

### 6.6 Limitations and deviations

1. **Tab order of the delete control (inherent to the fix).** A tablist's children are contiguous in the
   DOM, so a control outside it can only precede the first tab or follow the last. The delete control now
   follows the last directly visible tab in the Tab sequence. On mobile (one direct tab) and whenever the
   active tab is the last direct tab, the sequence is unchanged. On wider screens with tabs after the
   active one, Tab reaches the later tabs first and then the delete control, which is drawn next to the
   active tab. Every control stays reachable and operable, and the control's accessible name identifies
   its target. Reaching it straight from the active tab would need the roving-tabindex tab pattern, which
   is out of scope here.
2. **Row wrapping.** The active tab and the delete control used to wrap as one unit; they are now
   separate flex items. In theory a full row could wrap the delete control alone onto the next line. This
   did not happen in any measured scenario (6.4), including the multi-row long-name layouts.
3. **Lighthouse recheck (§4).** No Lighthouse audit was run locally: the normal local preview of the
   built Worker fails closed without Cloudflare Access, an authenticated local run would need the
   temporary synthetic-JWT setup that is not scripted (see the development guide, "Local runtime modes"),
   Lighthouse is not a project tool, and remote audits are outside this implementation. The axe checks above (the engine behind Lighthouse's
   accessibility audits) stand in locally. The authenticated Lighthouse recheck (mobile, empty-Watchlist
   scenario as in B2) is carried forward to TASK-056 B5-4.
4. **Unrelated findings.** With the three rules fixed, a full axe scan (all default rules) of the empty and
   populated states in both projects reports no violations; `region` is resolved too. No other finding was
   recorded.

### 6.7 Finding after completion: keyboard cancellation of the deletion confirmation (2026-12-24, resolved by 6.8)

**Report (Product Owner, manual acceptance).** Deletion opened the confirmation, keyboard focus was moved
to *Cancel*, Enter was pressed, and the Watchlist was deleted. Clicking *Cancel* did not delete.

**Explanation (native browser behaviour, pre-existing, not a TASK-075 regression).**

- The application deletes only when `window.confirm(...)` returns `true` (`handleDeleteClick` in
  `src/routes/+page.svelte`, the explicit-target capture of TASK-069). That function, the workspace's
  `deleteWatchlist` and the deletion transition are byte-identical between the develop baseline `8f29e3d`
  and the TASK-075 commit `6fb67c2` (`git diff -w`). TASK-075 only moved the delete button in the DOM
  and kept its `onclick`. No application key handler touches Enter: the only window `keydown` handler
  closes the overflow disclosure on Escape.
- Chrome's `confirm()` dialog is the Views dialog `JavaScriptTabModalDialogViewViews`, on every desktop
  platform with no macOS exception. It sets *OK* as the default button. Chromium's
  `ui/views/style/platform_style.h` defines `kReturnClicksFocusedControl = !BUILDFLAG(IS_MAC)`, commented
  "On Mac, the Return key is used to perform the default action even when a control is focused". On
  macOS, Return in that dialog therefore always triggers *OK*, even with *Cancel* focused. Space (on key
  press) clicks the focused button and Escape cancels. This is the macOS platform convention.
  The page cannot see or change it: `confirm()` lets a page choose neither the default button nor the
  keys.
- The same reasoning gives a second path that was not reported: the dialog opens on the keydown of an
  Enter pressed on the delete button, so an auto-repeated Enter can reach the dialog and press its
  default *OK*.

**Why the regression test did not detect it.** Playwright handles dialogs through the DevTools protocol:
`dialog.dismiss()` makes `confirm()` return `false` directly. Headless Chromium draws no native dialog,
and Playwright's keyboard input goes to the page, never to browser UI. The test therefore proves only that
the application honours a `false` result, not that a keyboard *Cancel* produces one. CI also runs on
Linux, where Return clicks the focused button. The native interaction cannot be automated with the
existing tooling. Driving the real macOS dialog would need OS-level keystroke injection with
Accessibility permission, which was not used.

**Status.** Alternatives were presented on 2026-12-24 (an application-owned `<dialog>`; keeping
`window.confirm` with documentation; a type-the-name prompt; undo or soft delete). `window.confirm` also
guarded discarding an unsaved Research review (`confirmDiscard`), with the same platform behaviour.
**Product Owner decision (2026-12-24):** option A, an application-owned confirmation based on the native
`<dialog>` element, for both Watchlist deletion and the Research discard. The browser behaviour is
accepted as a pre-existing limitation, not a TASK-075 regression, but the resulting data-loss risk is to
be fixed before the release. Implemented in 6.8.

### 6.8 Application-owned destructive confirmation (2026-12-24)

**Changes.**

| File | Change |
| --- | --- |
| `src/lib/components/ConfirmDialog.svelte` (new) | One reusable modal `<dialog role="alertdialog">`, named by its title (`aria-labelledby`) and described by its text (`aria-describedby`). Mounted only while a confirmation is pending; `showModal()` on mount, initial focus on the safe button. Enter and Space activate the focused button (native button behaviour); keydowns with `repeat` for Enter or Space are suppressed, so auto-repeat never activates a button; Tab and Shift+Tab cycle between the two buttons. It settles once: only the destructive button confirms; the safe button, Escape (native `cancel`/`close`), the backdrop and any other close cancel. Before the outcome runs, focus returns to the control that opened it. Existing button classes and design tokens; no inline styles. |
| `src/lib/client/deferredConfirmation.ts` (new) + `.spec.ts` | Bridges the Research workspace's synchronous `confirmDiscard(message): boolean` to the asynchronous dialog without changing the workspace: a guarded user action that asks is declined (nothing changes) and publishes a pending request; only `confirm()` re-runs the same action, with its arguments, once with a one-shot approval, and the action re-checks its own guards then. `cancel()` runs nothing; a request settles once; an approval never outlives its run; a question asked outside a guarded action is declined without a request; an action that throws publishes nothing. 8 unit tests. |
| `src/routes/+page.svelte` | Watchlist deletion: `handleDeleteClick` captures `{ watchlistId, name }` (TASK-069) into `pendingDeletion` and opens the dialog (*Delete watchlist?*, *Watchlist "<name>" will be deleted. This cannot be undone.*, *Cancel* / *Delete watchlist*). Only the confirm callback deletes the captured ID, through the unchanged `workspace.deleteWatchlist` (its `managementBusy` guard and error handling unchanged). Afterwards focus moves to the now active Watchlist tab, or to the Watchlist name input when none remains; after a failure it returns to the delete control. Research: `confirmDiscard` is `deferredConfirmation.ask`; `openDrawer`, `closeDrawer`, `selectPanel`, `startAppend`, `startEdit` and `cancelDraft` are passed through `guard`. The discard dialog (title `DISCARD_DRAFT_MESSAGE`, *Your changes to this review have not been saved and will be lost.*, *Keep editing* / *Discard review*) is rendered at page level, outside the Research dialog, and opens above it in the top layer, so the topmost modal owns focus and Escape. |
| `src/lib/client/researchWorkspace.svelte.ts` | Two comments only (they named `window.confirm` and a "native" confirmation); no logic change, its unit tests unchanged. |
| `tests/e2e/destructive-confirmation.spec.ts` (new) | 16 tests, both projects, real keyboard and mouse input (below). |
| `tests/e2e/support/confirmation.ts` (new), `tests/e2e/support/test.ts` | Helpers for the application dialog, and an automatic fixture that fails any test in which a native `alert`/`confirm`/`prompt` opens. |
| `tests/e2e/accessibility.spec.ts` | The keyboard deletion test that answered the native dialog programmatically (6.7) is replaced by two axe scans of the open dialogs. |
| `watchlist-management`, `watchlist-tabs`, `watchlist-filtering`, `watchlist-sorting`, `investment-allocation`, `research-drawer`, `research-history`, `research-overview`, `research-review-form` specs | Every `page.on/once('dialog')` handler replaced by real clicks on the application dialog (same intent: confirm, cancel, keep, discard; "no confirmation" checks now assert that no confirmation dialog is shown). One test (`research-drawer`, breakpoint switch) relied on Playwright auto-dismissing the native confirmation on a first Cancel click; it now keeps the draft explicitly, then discards it. |
| `ARCHITECTURE.md`, `docs/development/development-guide.md`, `docs/ROADMAP.md` | Updated in place. |

**Keyboard and mouse coverage (`destructive-confirmation.spec.ts`).** Watchlist deletion: initial focus,
title and description; Enter on *Cancel*, Space (opening and cancelling), Escape: no DELETE, focus back on
the delete control; Tab and Shift+Tab cycle and focus never leaves the dialog; a held Enter (one keydown,
five repeats, keyup) on the delete control opens the dialog once with no dialog closing meanwhile, and on
the destructive button only the fresh keypress confirms, exactly once; Enter on *Delete watchlist* deletes
exactly `wl-2` once and focuses the remaining tab; mouse *Cancel* and backdrop cancel; two activations of
*Delete watchlist* in one task delete once; deleting the last Watchlist focuses the name input; a failed
deletion keeps the Watchlist, shows the error and refocuses the delete control. Research discard: Escape
opens the confirmation above the Research dialog with *Keep editing* focused, Enter keeps the draft and
returns focus to the comment field; Space keeps it; Escape closes only the confirmation, never the
Research dialog; Tab cycling stays inside the confirmation; a held Enter on the form's Cancel opens it once
and keeps the draft; only *Discard review* discards and the requested navigation (History) then happens
with focus on its tab; mouse *Keep editing* and *Discard review*.

**Mutation checks (temporary, reverted).** Disabling the auto-repeat guard made both held-Enter tests fail
in both projects. With an earlier, weaker version of the test, six repeats closed and reopened the dialog
an even number of times and hid the defect, so the test now counts `close` events and uses an odd number
of repeats. This also showed that Chromium does activate a focused button on auto-repeated Enter.
Disabling the Tab cycling made both Tab tests fail in both projects.

**Accessibility.** axe over the open dialog (all default rules, scoped to it): no violations;
`aria-dialog-name`, `aria-allowed-role` and `button-name` pass, for both dialogs. While a modal is open,
axe treats the inert page as hidden and evaluates none of the page-level rules (`document-title`,
`landmark-one-main`), so those are asserted in the closed states, as before.

**Verification (local).** `npm run check` (0 errors, 0 warnings), `npm run lint`, `npm run build`,
`npm audit --audit-level=high` (0 vulnerabilities) passed. Unit tests: `deferredConfirmation`,
`researchWorkspace` and `researchHistoryWorkspace` specs, 123 passed. Complete Playwright suite (justified:
the shared fixture and every deletion and discard flow changed): 634 passed, 136 skipped (existing
per-project skips), 0 failed, 0 flaky. Visual check by temporary screenshots at 1280 and 375 px for both
dialogs (removed). No dependency, CSP, API, persistence, server or CI change (`git diff` empty for
`package*.json`, `src/lib/server`, `hooks.server.ts`, `vite.config.ts`, `.github`).

**Remaining browser-specific limitations.**

1. **Repeated Escape on the Research dialog (pre-existing; corrected in 6.10).** Chrome lets a page block a
   dialog's Escape (`cancel` with `preventDefault`) only a limited number of times without new user
   activation. A diagnostic (removed) pressed Escape repeatedly with a dirty draft and no other input.
   On the committed baseline (`window.confirm`) Chrome closed the Research dialog natively on the third
   Escape; with this change on the fifth (the confirmation itself opens and cancels in between). In both
   cases the draft stays in the workspace, but the Research dialog element is closed while the workspace
   still considers it open, so reopening the same stock does nothing until another stock is opened or the
   page reloads. This is the Research dialog's own close handling (TASK-051/053), outside this scope and
   not silently changed. A follow-up could treat an unrequested native `close` of the Research dialog like
   a close request (reopen it, or run the close policy). Product Owner decision required.
2. **Engines.** The suite runs Chromium only (desktop and mobile emulation). The dialog uses only standard
   `<dialog>` behaviour (`showModal`, `cancel`/`close`, top layer, inertness) and plain key handling.
   Safari and Firefox were not tested.
3. **Focus after a Research discard** follows the existing behaviour: focus returns to the control that
   asked and stays there if it remains (History tab); if the confirmed action removes it (the form's Cancel
   button), focus falls back to the document inside the Research dialog, as it did after the native
   confirmation and after a clean cancel.
4. **Focus after deletion** moves once the whole transition has settled (the deletion and, when the active
   Watchlist changes, its load); meanwhile the delete control is busy and disabled.
5. The native macOS behaviour itself (6.7) is unchanged and accepted as pre-existing; the application no
   longer uses native dialogs, and the suite fails if one opens.

### 6.9 Safari keyboard finding: Delete button and Enter (2026-12-24)

**Report (Product Owner).** In Safari on macOS with full keyboard navigation enabled, buttons are reachable
with Tab and *Add watchlist* activates with Enter, but the focused Watchlist delete button does not
activate with Enter (it does in Firefox).

**Comparison.** Both are native `<button>` elements. *Add watchlist* is `type="submit"` inside the create
`<form>`: Enter activates it, its click submits the form and `onsubmit` runs. The delete button is
`type="button"` with an `onclick` (Svelte's delegated click handler), outside any form, disabled only while
management is busy or a deletion is in flight. The application adds no Enter or Space handling to either
button. The only window key handler closes the overflow menu on Escape, and `ConfirmDialog`'s key handler
acts only inside the open dialog. `display: contents` applies to the tablist only, never to the delete
button, which is an ordinary flex item. CSS `order` changes painting order, not focus order or activation.

**Playwright WebKit (WebKit 26.5, the local Playwright build; not Safari).** Temporary diagnostics (removed),
desktop and mobile viewports, the delete button focused programmatically:

| Revision | Enter on Delete | Space on Delete |
| --- | --- | --- |
| develop baseline `8f29e3d` (`window.confirm`, button inside the tablist) | native click → native confirm | native click → native confirm |
| TASK-075 commit `6fb67c2` (`window.confirm`, button outside the tablist) | native click → native confirm | native click → native confirm |
| working tree (application dialog) | `keydown → keypress → click` → dialog opens, *Cancel* focused (the keyup already lands on *Cancel*) | `keydown → keyup → click` → dialog opens |

*Add watchlist* (`keydown → keypress → click → submit`), the Watchlist tab and the stock remove button
behave the same way. **The reported behaviour is not reproduced in Playwright WebKit on any revision.**
Playwright WebKit is not Safari: it does not exercise Safari's own keyboard routing (AppKit, the
full-keyboard-access setting) or Safari's native dialogs. Whether it happens in Safari, and on which
revision the Product Owner observed it, is **not verified**. No speculative change was made to the
delete button or its activation.

**What WebKit did show (fixed).** Playwright WebKit runs with the macOS default, where Tab skips buttons:
Shift+Tab from the Watchlist name input went to `body`, not to the delete button. In the open confirmation
dialog, Tab from *Cancel* moved focus out of the modal to `body`, because `ConfirmDialog` handled Tab only at
the two ends of its cycle. It now handles every Tab and Shift+Tab inside the dialog and alternates between
its two buttons on every platform. This is a focus move, not an activation, and adds no button activation
handler. On macOS a click does not focus a button, so after a mouse cancel in WebKit focus returns to the
previously focused element (the document), not to the delete button; this is the platform convention.

**Regression coverage added (`destructive-confirmation.spec.ts`).** Enter, and separately Space, on the
focused delete control fire exactly one native `click` on it and open the confirmation with *Cancel*
focused, with no DELETE. The delete control is reached with Tab directly after the active tab, opens with
Enter, returns focus on Escape and opens again with Space. The Tab test is skipped in WebKit (Playwright
cannot enable full keyboard access). The mouse test asserts focus return only where a click focuses
buttons.

**Results.** Chromium projects: `destructive-confirmation` 38 passed; `accessibility`, `research-drawer` and
`research-history` 101 passed, 0 failed; `npm run check`, `npm run lint` and `npm run build` passed.
Playwright WebKit (ad hoc, temporary configuration with WebKit desktop and mobile viewports; no permanent
project or CI change): `destructive-confirmation` 36 passed, 2 skipped (Tab reachability, above). Before the
Tab fix, 16 of 32 failed, all at a Tab step or a click-focus assertion. `accessibility`,
`watchlist-management` and `watchlist-tabs` passed, apart from two tests that branch on the Chromium project
names. Rerun with those names, they passed too.

**Open.** Safari-on-macOS verification by the Product Owner is still needed: on the current working tree,
with full keyboard access enabled, Tab to the delete button, then Enter, and separately Space, should open
the application confirmation with *Cancel* focused. If Enter still does nothing there, please note the
Safari version and whether anything appears briefly. A real-Safari automation run (`safaridriver`) is
possible if the Product Owner enables Safari's remote automation.

### 6.10 Research dialog closed by the browser (2026-12-24)

**Product Owner decision (2026-12-24).** The confirmation dialog is accepted in principle, subject to final
browser verification and GitHub CI. A narrowly scoped correction of the pre-existing repeated-Escape issue
(6.8, limitation 1) is approved.

**Cause.** Chrome lets a page block Escape on a dialog (`cancel` with `preventDefault()`) only a limited
number of times without other user input; then it closes the dialog itself. The Research dialog handled
`cancel` only, so its element could be closed while the workspace still held the drawer. Reopening the same
stock did nothing, because `openDrawer` treats the same symbol as already open.

**Correction (`ResearchDetailDrawer.svelte`, `+page.svelte`).** The application closes the Research dialog
only by unmounting it, so a native `close` event while it is mounted is browser-initiated. The component now
handles it:

- **Never a discard.** Without a pending discard confirmation, the closure goes through the existing close
  policy (`onClose`, now typed `() => boolean`, which the page's guarded `closeDrawer` already returned). A
  clean draft closes in the application too; a dirty one opens the discard confirmation.
- While the discard confirmation is open (`suspended`, passed by the page as `pendingDiscard !== undefined`),
  the dialog stays closed beneath it, so it can never cover the confirmation in the top layer.
- After *Keep editing* it is shown again with `showModal()` and focus returns to the element that last had
  focus inside it (captured before `showModal()`, whose initial focus would otherwise overwrite it), or the
  heading. After *Discard review* the existing path unmounts it, and the same stock opens again normally.

No workspace, API, persistence or dependency change; the confirmation mechanism, the nested-dialog
behaviour and the save safeguards are unchanged.

**Regression tests (`destructive-confirmation.spec.ts`).**

| Test | Asserts |
| --- | --- |
| Repeated Escape (8 presses, no other input) | Odd presses show the discard confirmation, even presses keep the draft with the Research dialog really open again; the comment is unchanged throughout; in Chromium the dialog was closed by the browser at least once (the scenario is reproduced); no Research request other than GET; an explicit discard then unmounts the dialog, and the same stock reopens without the draft |
| Browser close without `cancel` (simulated `dialog.close()`) | The discard confirmation opens with *Keep editing* focused; Enter keeps the draft, the dialog is open and `:modal` again with focus back on the comment field; a second browser close, then *Discard review*, unmounts it, focus returns to the opener, and the same stock reopens cleanly; no mutation |
| Browser close with no unsaved changes | The dialog closes in the application too, with no confirmation, and reopens |

Mutation check (temporary, reverted): without the `close` handler all three tests fail. The repeated-Escape
test fails with the original symptom (the Research dialog hidden while the application shows it).

**Results.** Chromium (permanent projects): complete suite 646 passed, 136 skipped (existing per-project
skips), 0 failed, 0 flaky; `destructive-confirmation` 44 passed. `npm run check`, `npm run lint`,
`npm run build` and `npm audit --audit-level=high` (0 vulnerabilities) passed. Unit tests
(`deferredConfirmation`, `researchWorkspace`, `researchHistoryWorkspace`): 123 passed. Playwright WebKit and
Firefox (ad hoc, temporary configuration with desktop and mobile viewports, removed; no permanent project
or CI change): `destructive-confirmation` 86 passed, 2 skipped (the WebKit Tab-reachability test, 6.9). One
assertion is now limited to engines where a click focuses a button: on macOS WebKit a mouse-opened drawer
has no focused opener to return to, a pre-existing platform convention. Whether Firefox and WebKit ever
close the dialog themselves was not measured; the consistency assertions hold in both. Playwright WebKit and
Firefox are not Safari or a released Firefox.

**Remaining for final acceptance.** Safari-on-macOS verification by the Product Owner (6.9), GitHub CI and
Product Owner acceptance; the deployed Lighthouse recheck stays with TASK-056 B5-4.

### 6.11 Product Owner acceptance (2026-12-24)

**Decision (Product Owner, 2026-12-24).** TASK-075 is accepted, subject to successful GitHub CI, with the
documented Safari compatibility limitation below.

**Manual browser verification (Product Owner).**

| Browser | Result |
| --- | --- |
| Firefox | Successful. |
| Safari on macOS | **Not passed.** Intermittent button activation problems, beyond the original delete-button finding (§6.9). The cause is unknown. An outdated Safari version is a possible explanation, but this has not been verified. |

**Automated evidence (separate from the manual verification).** The Playwright WebKit and Firefox runs in §6.9
and §6.10 (ad hoc, local, not part of CI) passed: `destructive-confirmation` 86 passed, 2 skipped (WebKit
Tab reachability). Playwright WebKit is not Safari, and these runs are not a Safari verification.

**Safari compatibility limitation.** Further Safari investigation is deferred until after release 4.0.0 and
recorded as a carry-forward of TASK-057 in `docs/ROADMAP.md`. No speculative browser-specific workaround is
introduced; no further application change is requested.

**Still pending.** GitHub CI for the Product Owner's pull request (the acceptance is conditional on it) and
the deployed authenticated Lighthouse recheck (`aria-required-children`, `document-title`,
`landmark-one-main`) within TASK-056 Phase B5-4.

### 6.12 Flaky keyboard confirmation test in GitHub CI (2026-12-24)

**Report (Product Owner).** GitHub CI flagged one flaky test (failed, then passed on retry; failed by
`failOnFlakyTests`): `chromium-mobile`, `destructive-confirmation.spec.ts`, *the delete control is reached
with Tab right after the active tab and opens with Enter*, at
`await expect(confirmationDialog(page)).toHaveCount(1)`. The CI artifacts could not be inspected here (the
`gh` CLI is not available in this environment), so the analysis rests on local reproduction.

**Reproduction.** CI-compatible settings (`CI=1`, 4 parallel workers), the test repeated with retries
disabled so that every failure counts: 3 of 60 failed on `chromium-mobile`, all at the second
`toHaveCount(1)`. That is the Space activation after Escape; the first (Enter) never failed. `Received: 0`.

**Mechanism (demonstrated).** A temporary diagnostic (removed) logged the page's event order over 60 runs.
Escape closes the native `<dialog>` and restores focus to the delete control immediately. The application
settles the cancellation only on the dialog's `close` event, which the browser dispatches as a later task;
until then `ConfirmDialog` stays mounted and `pendingDeletion` stays set. In the 4 failing runs out of 60,
Space's keydown, keyup and click on the delete control all came **before** that `close` event, so
`handleDeleteClick`'s pending-deletion guard ignored the activation. The `close` event then unmounted the
dialog, and no new confirmation opened. In every passing run the `close` event came first. The test's
`toBeFocused()` after Escape cannot tell these states apart, because focus is restored before the `close`
event.

**Classification.** A test synchronization defect, not an application regression. Keyboard activation
works (Enter never failed, and Space opens the confirmation whenever it arrives after the cancellation has
settled). The window lasts only until the browser's queued `close` event. A person cannot press and
release Space within it, and its only effect is an ignored activation, never a deletion. No common cause
with the Safari reports (§6.9, §6.11) is assumed or indicated: those concern buttons with no confirmation
pending, such as *Add watchlist*. The other Escape-related tests (repeated Escape, Escape cancels, Space
keeps the draft, Tab cycling in the discard confirmation) passed 240 of 240 under the same conditions.

**Correction (test only).** After Escape, the test now also waits for the application's own completion
signal before the next key: the confirmation element is removed from the DOM
(`confirmationElement(page)`, a new helper in `tests/e2e/support/confirmation.ts`, `toHaveCount(0)`).
The role-based `confirmationDialog` is not suitable for this, because it already treats the closed but still
mounted dialog as gone. The keyboard interaction is unchanged: Tab reaches the delete control, Enter
activates it, exactly one confirmation opens, Escape cancels, Space opens it again, and nothing is deleted.
No sleep, timeout, retry, skip or weakened assertion was added, and no application or Playwright
configuration change was made (`failOnFlakyTests` stays enabled).

**Verification.**

| Check | Result |
| --- | --- |
| Affected test, `CI=1`, 4 workers, retries off, 200 repetitions per project (`chromium-desktop`, `chromium-mobile`) | 400 passed, 0 failed (before: 3 of 60 failed) |
| `destructive-confirmation.spec.ts`, both projects, unmodified CI configuration (`CI=1`: retries and `failOnFlakyTests` as configured) | 44 passed, 0 flaky |
| `npm run check`, `npm run lint` | passed |

Pending: GitHub CI on the Product Owner's next push.

### 6.13 Deployed verification (TASK-056 B5-4, accepted 2026-12-24)

GitHub CI passed: PR #33 run `51571142777` and post-merge `develop` run `51576494773`. On the redeployed
candidate the Product Owner confirmed:
- the document title and the main landmark;
- the delete confirmation and its cancellation;
- Lighthouse (mobile): Performance 100, **Accessibility 100**, Best Practices 100, SEO 91.

Accepted by the Product Owner on 2026-12-24 ([TASK-056 Phase B record §22.9](056-phase-b-remote-operational-verification.md#229-b5-4-and-b6-acceptance-product-owner-2026-12-24)). The Safari limitation (§6.11) is unchanged and
stays with TASK-057.
