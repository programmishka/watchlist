# TASK-080 — Refine Fundamental Research Fields

**Status:** Done; delivered to production and accepted by the Product Owner (2026-12-28)  
**Target release:** 4.1.0  
**Suggested branch:** `feature/080-refine-fundamental-research-fields`

## Objective

Make Fundamental Research more useful for documenting investment decisions and monitoring criteria. Add a dedicated field for event-driven reassessment triggers and remove the single Source link field, which is not useful in the current workflow.

## Requirements

### 1. Event-driven reassessment triggers

Add an optional multiline plain-text field labelled **Event-driven reassessment triggers** immediately below Comment in the create and edit review forms.

Placeholder: `Specify material developments that would trigger an unscheduled fundamental review.`

The field documents company-specific events or fundamental developments that warrant an unscheduled reassessment of the investment thesis.

- Persist the value as part of each individual review, not as a symbol-level setting.
- Display it in Current review and individual History entries when populated, preserving line breaks and using safe plain-text rendering.
- Allow editing and clearing the value through the existing review editing workflow.
- Existing reviews without the field remain valid and display no trigger text.
- Include the field in existing Research export/import functionality if such functionality exists. Do not introduce export/import as part of this task.
- Follow existing form styling, accessibility, validation and text-size conventions. Validate on the server; reuse the existing approach for comparable optional text fields.

The field is informational only. It must not automatically change thesis status, review frequency, next review period, capital allocation, or trigger notifications or scheduled jobs.

### 2. Remove Source link

Remove Source link from the create and edit forms, Current review, History entries and the active Research domain model and API representation. Remove field-specific validation and obsolete UI logic where applicable.

The Product Owner does not use Source link and explicitly declines migration of its contents into Comment. Do not split existing comments, copy source links into comments, or run a production data migration or bulk rewrite.

Existing persisted reviews and supported legacy imports containing Source link must remain readable and valid. Ignore the obsolete field at the appropriate compatibility boundary. Do not require physical removal of legacy stored values or a destructive schema change merely to remove the field from the active model. Preserve unrelated review data and existing history semantics.

## Implementation constraints

- Follow the current `CLAUDE.md` and development guide. Inspect the relevant Research model, validation, persistence, API and UI code before choosing the smallest compatible implementation.
- Preserve authentication, user isolation, review identity, revisions, conflict detection, idempotency, history pagination and recovery guarantees. Do not change review lifecycle semantics.
- Preserve compatibility with existing stored reviews and the supported deployment sequence. If a safe compatible change is not possible without a destructive migration or material architectural change, stop and explain the issue rather than expanding scope.
- No new dependencies, generalized field framework, notification system or infrastructure.
- Use descriptive names and self-documenting code. Comments are reserved for non-obvious constraints; do not add task references to source or tests.

## Acceptance criteria

- [x] Create and edit forms contain the optional multiline field directly below Comment, with the specified label and placeholder.
- [x] A populated value survives saving and reloading, and appears in the corresponding Current review and History entry with line breaks preserved.
- [x] Editing or clearing the value works under existing review semantics; omitted and empty values are handled consistently.
- [x] Existing reviews without triggers, including legacy reviews with Source link, remain readable and editable without migration or loss of unrelated data.
- [x] Source link is absent from the active UI, domain model and API output; legacy input is handled compatibly where supported.
- [x] Existing export/import, if present, round-trips the new field and tolerates legacy records. (Not applicable: Research has no application export/import.)
- [x] Trigger text has no effect on thesis status, review scheduling or investment calculations.
- [x] Existing security, persistence and concurrency guarantees remain intact; relevant automated tests pass.
- [x] Current documentation is updated only where necessary and the task record and ROADMAP reflect completion.

## Verification

Use targeted unit tests for validation and compatibility, integration tests for persistence and API round-trips (including legacy records), and focused Playwright coverage for create/edit, clearing, and Current review/History display. Reuse existing fixtures and remove or replace obsolete Source link tests without weakening meaningful behavioural coverage. Run `npm run check`, `npm run lint` and `npm run build`. The existing GitHub CI provides full regression verification.

No manual technical scripts, additional Cloudflare users, candidate environment, production data access or remote recovery experiments are required for implementation.

## Delivery

This is the first functional release intended to use the automated Production Delivery workflow. Prepare the 4.1.0 release metadata through the established release process, including the required Delivery declaration. Treat the persistence-model change as elevated risk if required by the existing delivery policy. A separate backup is not expected for a demonstrably backward-compatible, non-destructive change; document the rationale and escalate only if actual implementation introduces material data-loss risk. Do not weaken delivery gates to achieve this classification.

The Product Owner manages Git commits, PRs and merges. A reviewed release PR merged into `main` authorizes automated deployment; the agent must not deploy manually. After successful delivery, the Product Owner performs only the short Research availability and functional acceptance check required by the existing runbook. No repeat of the 4.0.0 operational verification is requested.

## Completion

Leave changes unstaged. Mark the task Done only when its local acceptance criteria are met under the current completion policy. Report outcome, verification, material decisions or limitations, and next step concisely. Distinguish local completion, CI verification and production delivery. Do not start unrelated tasks.

## Implementation record (2026-12-27)

Local technical completion only. GitHub CI, the release PR, the automated delivery and Product Owner
acceptance are pending.

### Decisions

- **Field.** `reassessmentTriggers` (optional, per review) follows the comment rules exactly: one shared
  validator, LF allowed (CR/CRLF → LF), trimmed, ≤ 1,000 UTF-16 code units, blank → absent. No
  lifecycle, summary or schedule rule reads it.
- **Correction semantics (final compatibility review).** Unlike the rest of the full-representation
  edit, the triggers keep three states: omitted = keep the stored text, `null` or blank = clear, text =
  set. Pages and applications that predate the field omit it, so their corrections cannot erase it;
  the form always sends the text or `null`. The edit validator turns a present blank value into `null`;
  the store resolves an omission to the stored text (its scheduling-only history carries no free text);
  the retry hash tags omission `[0]` and clear `[1]`, so the hash of an omitting edit is unchanged.
- **Storage.** Additive migration 2: `ALTER TABLE review ADD COLUMN reassessment_triggers TEXT`. The
  `source_url` column is kept, never read into the domain, never written by an insert or edit and never
  returned. Its legacy values still count in the logical size, whose formula keeps its twelve elements
  (Source link slot = the retained legacy value, `null` for new reviews) and appends the triggers only
  when present. Every size stored by 4.0.0 therefore stays equal to its recomputation; otherwise the
  integrity check, and with it the recovery gate's reopen step, would fail for every legacy review.
  ADR-016 carries an amendment; O11 and O16 are updated in the register.
- **Retry intent hash.** The canonical form keeps the Source link slot as a constant "omitted" and
  appends the triggers only when present, so hashes of intents without either field are unchanged (the
  pinned canonical forms are unchanged). A retry spanning the deployment is still recognized unless the
  original request carried a Source link (then `RETRY_KEY_REUSED`, no write).
- **Compatibility boundary.** A legacy `sourceUrl` in a request or RPC draft is ignored as an unknown
  field (no validation, no storage). Error codes and UI logic specific to URLs (`INVALID_URL`,
  `URL_*`, `safeHttpUrl`, link rendering) are removed.
- **Display.** *Current review* and History show the triggers as plain text with `white-space: pre-wrap`
  only when populated.
- **Export/import.** Not present for Research (only the untested raw Durable Object export of the
  recovery runbook), so nothing was added.
- **Release.** `package.json`/`package-lock.json` 4.1.0; [release notes](../releases/4.1.0.md) declare
  `elevated` (the path minimum, confirmed with the delivery planner's own classifier) and
  `Production backup: not required`, with the rationale there.

### Verification (local)

- Unit suite (`npx vitest run`): 98 files, 2,555 tests passed. New or changed: validator and payload
  budget (worst-case canonical create body 7,127 bytes; maximal append and edit bodies 7,251 bytes, below
  8 KiB), lifecycle (triggers never change thesis, summary or snapshot; clearing), request parsing (legacy
  `sourceUrl` dropped), intent hash (pinned legacy forms unchanged, triggers pinned), prepare, logical size
  (legacy formula with a Source link), client draft and history presentation, and the omitted-versus-cleared
  distinction (validator, lifecycle, request parsing, intent hash, form draft, unchanged-correction check).
- `npm run test:integration` (real `workerd` and SQLite): 15 files, 117 tests passed, including a genuine schema-version-1
  database with legacy Source links that migrates without changing any row, stays integrity-clean and
  accepts adding and clearing triggers; an HTTP round-trip (create, reload, history, edit, a correction
  from an older page that omits the triggers and keeps them, clear by blank text and by `null`, legacy
  `sourceUrl` dropped); and a cross-script test with commands shaped like the 4.0.0 application's (a
  Source link, no triggers key) through the separately bundled storage Worker: create, replay, a
  correction that keeps triggers, replay, `REVISION_CONFLICT`, then detail, history and summaries without
  `sourceUrl`.
- One-off rolling-deployment check (not kept): the 4.0.0 tree (`git archive 4.0.0` into a temporary
  directory, removed afterwards) ran its own cross-script project against the 4.1.0 storage bundle, with
  its HTTP test suite added to that project. 4.0.0 `cross.test.ts` (typed RPC, concurrency, isolation)
  passed; of the 4.0.0 HTTP suite (real 4.0.0 handlers, services, validators and repository), 7 of 10
  passed (life cycle with version propagation, retry replay, stale conflicts, non-current edit, user
  isolation, future-date policy, review cap, append and correction preview equivalence). The other three
  failed for stated reasons: two use `runInDurableObject`, which cannot reach a separately bundled Worker
  (the pagination test passed keyset pagination and `historyChanged` before that call; the injected storage
  failure is not version-specific); the maximal-payload test expects `sourceUrl` echoed, which is the
  intended retirement (the maximal 4.0.0 body was accepted, `201`). A one-off scenario added there showed
  a 4.0.0 HTTP correction with a Source link keeping triggers written by 4.1.0, with replay and a
  `409` stale conflict.
- Playwright, both projects: `research-review-form`, `research-drawer`, `research-history` (164 passed,
  12 project-specific skips; rerun after the correction change, which now sends `null` to clear) and `research-layout`, `research-indicators`, `research-overview`,
  `accessibility` (81 passed, 15 skipped).
- `npm run check`, `npm run lint`, `npm run build`: passed.

### Limitations and risks

- **Storage Worker rollback.** Once 4.1.0 has started an object, 4.0.0 refuses its schema version 2
  (fail closed, data kept): roll forward instead. Application-only rollback stays possible.
- **Pages loaded before the deployment** still show Source link (ignored on save) and do not show the
  triggers until reloaded; their corrections keep the stored triggers.
- The generation-renewal conflict was not exercised cross-version (harness limit above); the generation
  code is unchanged since 4.0.0.
- A retry spanning the deployment whose original request carried a Source link gets `RETRY_KEY_REUSED`
  (accepted).

## Production acceptance (2026-12-28)

As reported by the Product Owner: PR #48 passed GitHub CI and was merged, and release 4.1.0 was
delivered by the automated *Production Delivery* without manual intervention or additional approval
(the first automated delivery, [TASK-065 §20](065-automated-delivery-and-deployment.md#20-first-automated-production-delivery-phase-d)).
The Product Owner verified the new Research fields in production, reorganized existing review content,
saved it successfully, and **accepted release 4.1.0**. The limitations and risks above are unchanged.
