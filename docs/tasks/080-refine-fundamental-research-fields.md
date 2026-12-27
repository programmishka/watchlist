# TASK-080 — Refine Fundamental Research Fields

**Status:** Ready  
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

- [ ] Create and edit forms contain the optional multiline field directly below Comment, with the specified label and placeholder.
- [ ] A populated value survives saving and reloading, and appears in the corresponding Current review and History entry with line breaks preserved.
- [ ] Editing or clearing the value works under existing review semantics; omitted and empty values are handled consistently.
- [ ] Existing reviews without triggers, including legacy reviews with Source link, remain readable and editable without migration or loss of unrelated data.
- [ ] Source link is absent from the active UI, domain model and API output; legacy input is handled compatibly where supported.
- [ ] Existing export/import, if present, round-trips the new field and tolerates legacy records.
- [ ] Trigger text has no effect on thesis status, review scheduling or investment calculations.
- [ ] Existing security, persistence and concurrency guarantees remain intact; relevant automated tests pass.
- [ ] Current documentation is updated only where necessary and the task record and ROADMAP reflect completion.

## Verification

Use targeted unit tests for validation and compatibility, integration tests for persistence and API round-trips (including legacy records), and focused Playwright coverage for create/edit, clearing, and Current review/History display. Reuse existing fixtures and remove or replace obsolete Source link tests without weakening meaningful behavioural coverage. Run `npm run check`, `npm run lint` and `npm run build`. The existing GitHub CI provides full regression verification.

No manual technical scripts, additional Cloudflare users, candidate environment, production data access or remote recovery experiments are required for implementation.

## Delivery

This is the first functional release intended to use the automated Production Delivery workflow. Prepare the 4.1.0 release metadata through the established release process, including the required Delivery declaration. Treat the persistence-model change as elevated risk if required by the existing delivery policy. A separate backup is not expected for a demonstrably backward-compatible, non-destructive change; document the rationale and escalate only if actual implementation introduces material data-loss risk. Do not weaken delivery gates to achieve this classification.

The Product Owner manages Git commits, PRs and merges. A reviewed release PR merged into `main` authorizes automated deployment; the agent must not deploy manually. After successful delivery, the Product Owner performs only the short Research availability and functional acceptance check required by the existing runbook. No repeat of the 4.0.0 operational verification is requested.

## Completion

Leave changes unstaged. Mark the task Done only when its local acceptance criteria are met under the current completion policy. Report outcome, verification, material decisions or limitations, and next step concisely. Distinguish local completion, CI verification and production delivery. Do not start unrelated tasks.
