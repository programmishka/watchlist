# CLAUDE.md

## Project Context

This repository contains a lightweight multi-user stock watchlist built with Svelte 5, SvelteKit, TypeScript, and Cloudflare.

The authoritative documentation is (map: `docs/README.md`):

* `ARCHITECTURE.md` — the current implemented architecture
* ADRs and the decision register under `docs/decisions/`
* `docs/architecture/research-target-architecture.md` — the accepted, not yet implemented Research target design
* `docs/ROADMAP.md` — execution order, carry-forward requirements, open decisions, release gates
* task specifications under `docs/tasks/`

Documents marked as historical or evidence records (Research design revisions, spike reports,
audits, `docs/architecture/history/`) explain how decisions were reached; they are not the
current rules.

## Before Implementing a Task

1. Read `ARCHITECTURE.md`.
2. Read the complete task specification.
3. Read the ADRs, decision-register entries and target-design sections relevant to the task, and the task's carry-forward requirements in `docs/ROADMAP.md`.
4. Inspect the existing code before making changes.
5. Identify existing patterns and reuse them where appropriate.

Do not change accepted architectural decisions as part of a feature task. If a task conflicts with the architecture, report the conflict instead of silently introducing a different design. Treat decisions that the decision register lists as **Open** or **Proposed** as undecided: do not settle them silently.

## Architecture Rules

* Business rules are server-authoritative: the server independently validates input and calculates every authoritative result.
* Pure, dependency-free domain functions (for example in `src/lib/shared/`) may be shared with the browser for client-side validation and non-authoritative previews. The server still applies them itself; the client result is never trusted.
* Never duplicate a rule across environments: share the one pure implementation instead of writing a second copy.
* Existing investment calculations (distance, dividend yield, market-cap conversion, factors, allocation, invested total) remain server-only. The shared-function rule is not permission to move them into the browser.
* Keep Svelte components focused on presentation and user interaction.
* Keep client-side state UI-oriented.
* Filtering and sorting of already loaded watchlist data may happen on the client.
* Do not implement investment calculations in client-side code.
* Do not access Cloudflare KV from client-side code.
* Derive the authenticated user identity on the server from Cloudflare Access.
* Never trust or require a user ID supplied by the client for user-owned resources.
* Keep persistence behind repository boundaries.
* Keep external services behind application-owned provider abstractions.
* Yahoo Finance-specific data structures and workarounds must remain isolated from domain logic.
* Frankfurter-specific data structures must remain isolated from domain logic.
* Prefer simple boundaries over unnecessary architectural layers.

Refer to `ARCHITECTURE.md` for the detailed domain model, persistence model, calculations, security rules, and provider strategy.

## Development Guidelines

* Use TypeScript.
* Follow existing project conventions.
* Keep changes scoped to the current task.
* Prefer straightforward, readable implementations.
* Avoid speculative abstractions and premature generalization.
* Do not introduce new production dependencies unless they provide a clear benefit required by the task.
* Do not refactor unrelated code while implementing a task.
* Validate mutation input on the server.
* Return application-level errors instead of exposing raw infrastructure or provider errors.
* In new or updated code comments, refer to stable ADR identifiers (for example `ADR-007`) or named `ARCHITECTURE.md` sections rather than section numbers, which change. Existing comments that cite old section numbers are deferred to TASK-057; do not edit source solely to fix them.

## Git Workflow

Git repository history is managed by the user.

- Do not stage changes.
- Do not create commits.
- Do not push changes to any remote repository.
- Do not amend, reset, rebase, or otherwise modify Git history.
- You may use read-only Git commands such as `git status`, `git diff`, and
  `git log` to inspect the repository and review your changes.

After completing a task, leave all changes in the working tree for the user
to review and commit manually.

## Deployment and Remote Resources

Production deployment is a Product Owner action. Once the automated delivery (ADR-018) is enabled,
the Product Owner's merge of a reviewed release PR into `main` authorizes the routine deployment of
that commit by the *Production Delivery* workflow; nothing else does. That authorization covers only
the workflow, never the agent.

- Do not run `npm run deploy` or `wrangler deploy` against production.
- Do not dispatch, re-run or cancel the *Production Delivery* workflow, and do not change the GitHub
  environment `production`, its secrets or variables.
- Do not create, modify or delete remote Cloudflare resources (Workers,
  KV namespaces, Durable Objects, Secrets, Access policies), and do not
  access production data, unless the task explicitly authorizes a bounded
  action and the Product Owner approves each step.
- Approval for one remote step does not imply approval for another
  (for example creation does not imply deletion).

## Business Logic

Business calculations should preferably be implemented as pure functions where practical.

This especially applies to:

* target-price distance;
* dividend normalization;
* dividend yield;
* currency/unit normalization;
* market-cap conversion;
* investment factors;
* savings allocation;
* invested-total calculation.

Do not duplicate business formulas between server and client. Shared pure modules are the only permitted way for both sides to use the same rule (see Architecture Rules).

## Testing

Unit tests are required for new or changed business logic.

Tests for pure business logic must not require:

* network access;
* Cloudflare;
* Workers KV;
* Yahoo Finance;
* Frankfurter.

Use test doubles for infrastructure and external providers where appropriate.

Which checks to run locally, and which are left to GitHub CI, is defined in
the Verification Policy below. Do not claim that checks passed unless they
were actually executed successfully.

## Browser E2E Testing

Playwright (`@playwright/test`) is the project's permanent browser-level UI testing tool. Vitest remains the unit/application test framework; these are separate concerns.

* User-visible behavior introduced or changed by UI tasks should be covered by persistent Playwright E2E tests under `tests/e2e/` when browser-level verification provides meaningful regression protection.
* Do not create temporary Playwright scripts outside the repository for repeatable product behavior that belongs in the permanent E2E suite.
* Temporary browser scripts remain acceptable for one-off diagnostics when the behavior is not itself a useful regression test, but they must be removed before task completion.
* Not every CSS change needs a browser test. Use judgment based on meaningful user behavior.
* Organize browser tests by user-facing concern/use case, e.g. `watchlist-tabs.spec.ts`, `watchlist-table.spec.ts`, `watchlist-management.spec.ts`, `stock-management.spec.ts`, `target-price.spec.ts`, `filtering-sorting.spec.ts`, `investment-allocation.spec.ts`. These are examples for future organization, not a required file list.
* Normal Playwright tests must mock/intercept `/api/*` responses at the browser network boundary and must not depend on Cloudflare Access, Cloudflare KV, Yahoo Finance, or Frankfurter.

When a task changes user-visible behaviour or a frontend workflow, run the
affected Playwright specs locally (see the Verification Policy). The complete
E2E suite runs in GitHub CI.

Backend-only tasks do not necessarily need Playwright unless they change an API contract exercised by the UI.

## Verification Policy

GitHub CI is operational (accepted with TASK-063; branch protection and
security gates commissioned with TASK-064). Verification is split
between targeted local checks by the agent and the complete regression suite
in CI.

### Local verification

During implementation:

* Run targeted unit tests covering the changed functionality.
* Run targeted integration tests (`npm run test:integration`, or the affected
  files) when persistence, application services or API boundaries are
  affected.
* Run targeted E2E tests (the affected Playwright specs) when user-visible
  behaviour or frontend workflows are affected.
* Run `npm run check`, `npm run lint` and `npm run build` before technical
  completion.
* Run complete test suites locally only when justified by the scope, risk or
  dependency changes, or when the Product Owner explicitly requests it. Do not
  routinely run the complete E2E suite locally.
* Do not repeat successful test runs merely to demonstrate stability.
* Task-specific verification requirements take precedence where a task states
  them explicitly.

### GitHub CI verification

GitHub Actions performs the complete regression verification: Static
Analysis, Unit Tests (with coverage), Storage Integration, Browser Tests,
Build Verification, Dependency Audit, Dependency Review (pull requests only)
and the aggregate CI Gate. All required CI jobs must succeed before the
Product Owner accepts a merge. CI runs on the Product Owner's pull requests and
pushes, never on the agent's initiative.

Do not remove, weaken or reduce existing test coverage. The policy limits how
often tests are run locally, not what is tested.

### Failure handling

* Investigate failures using the available logs, traces and targeted
  reproduction.
* Distinguish confirmed regressions, intermittent failures and environmental
  problems, and state the evidence for the classification. Do not call a
  failure pre-existing or flaky without evidence.
* Do not increase timeouts, add retries or weaken assertions merely to obtain
  passing results.
* Report unresolved failures and their impact on acceptance.
* TASK-062 (E2E Reliability and Race Condition Investigation) is exempt from
  these execution limits where its investigation plan justifies repeated runs.

### Completion semantics

Keep three states distinct:

1. **Local technical completion**: the agent's acceptance criteria and local
   checks passed (task status `Done`).
2. **GitHub CI verification**: the complete suite passed in CI for the
   Product Owner's pull request (and, after merging, on `develop`).
3. **Product Owner acceptance.**

A task marked `Done` after local implementation does not imply that remote CI
has passed. Every completion report lists explicitly which checks were
executed locally and which remain pending in CI.

## Continuous Integration

GitHub Actions CI (`.github/workflows/ci.yml`, workflow `CI`) runs the
complete verification suite for pull requests into, and pushes to, `develop`
and `main`. Details, and the standard pull request workflow:
`docs/development/development-guide.md`, sections "Continuous integration"
and "Development and pull request workflow".

* Do not cite a CI run as evidence for checks you did not run yourself, and
  do not claim a CI result the Product Owner has not supplied or that you
  could not verify.
* The agent never triggers, re-runs or cancels workflow runs and never changes
  GitHub repository settings. Only the Product Owner's pushes and pull
  requests start CI.
* Change the workflow only when a task requires it. Keep these properties:
  - verification only: no deployment trigger or step;
  - `permissions: contents: read`, `persist-credentials: false`, no secrets,
    no Cloudflare credentials, no remote resources;
  - `pull_request`, never `pull_request_target`, and no path filters;
  - untrusted event data (PR titles, branch names) never interpolated into
    shell commands;
  - actions pinned to full commit SHAs read from the upstream release tags,
    never invented;
  - no `continue-on-error`, and no changed retries, timeouts or assertions
    merely to make CI pass;
  - stable job names, and the aggregate `CI Gate` stays green only when every
    verification job succeeds (Dependency Review: skipped only on non-PR events).
* Native first: use native GitHub security capabilities (dependency graph,
  Dependabot, secret scanning, push protection, CodeQL default setup), standard
  tools and declarative configuration. Do not add custom CI scripts, custom
  secret scanners, exception registers or CI validation frameworks. Do not
  suppress audit findings or upgrade dependencies automatically. Native
  settings are changed only by the Product Owner.
* Keep CI artifacts free of credentials and personal data; they are public.
* Integration into `develop` and `main` is PR-based only. An active GitHub
  ruleset without bypass actors (commissioned with TASK-064) rejects direct
  pushes and requires a successful `CI Gate` check and CodeQL code-scanning
  results before a merge. PR and post-merge CI, and CodeQL, have succeeded on
  GitHub. Details: development guide, section "Branch protection". Automated
  deployment is the separate workflow `delivery.yml` (ADR-018, TASK-065). It is the only workflow
  with credentials, and only for `main` through the `production` environment. `ci.yml` stays
  verification only.

## Security

Never commit or expose:

* passwords;
* API tokens;
* Cloudflare secrets;
* authentication tokens;
* Yahoo cookies;
* Yahoo crumbs;
* other credentials or session material.

Secrets belong in the appropriate Cloudflare/server-side secret configuration.

Never expose server-side secrets to Svelte client code.

User-owned data must always be scoped using the authenticated server-side user identity.

## External Providers

Yahoo Finance is an unofficial and potentially unstable dependency.

Do not allow Yahoo-specific response models, field names, cookie handling, crumb handling, or workarounds to leak beyond the Yahoo adapter/provider boundary.

Exchange-rate access follows the same principle through the application's exchange-rate provider abstraction.

Provider implementations must be replaceable without redesigning the application's business logic.

## Generated SvelteKit State

Do not manually delete `.svelte-kit` as part of normal verification.

The npm verification scripts clean generated SvelteKit state automatically
where required.

Use the configured npm scripts rather than manually reproducing their
cleanup or verification steps.

## Generated Cloudflare Types and Worker Secrets

`worker-configuration.d.ts` is generated by `wrangler types` (`npm run gen`)
from `wrangler.jsonc`. Do not manually edit it.

Production's two Access configuration values, `ACCESS_TEAM_DOMAIN` and
`ACCESS_AUD`, are configured only as Cloudflare Worker **Secrets** (Settings
→ Runtime variables and secrets → Type: Secret), never as ordinary
`wrangler.jsonc` `vars` — their real values must never be committed to the
repository. `wrangler.jsonc` declares their *names* (never values) via
`secrets: { required: [...] }`, which the installed Wrangler version uses to
generate them as part of the standard `Env`. Do not reintroduce
fake/placeholder values into `wrangler.jsonc` `vars` merely to make such
variables appear in the generated `Env`, and do not hand-edit
`worker-configuration.d.ts`. Even where generated types describe a Secret as
a required `string`, that is a compile-time declaration only — it does not
prove the value is actually configured in a given deployment, so runtime
fail-closed validation of these values must remain in application code.

## Task Completion

Before considering a task complete:

1. Verify every acceptance criterion from the task.
2. Run the local checks required by the Verification Policy.
3. Review the change for violations of `ARCHITECTURE.md` and accepted ADRs.
4. Ensure no secrets or credentials were introduced.
5. Apply the documentation maintenance policy below: decide whether the change
   affects the current architecture, a decision, the roadmap or an operational
   procedure, and update only the affected authoritative document(s) in place.
   Many tasks need no documentation change beyond their own task record.
6. Report any unresolved issues, assumptions, or deviations.
7. Summarize what was changed, which checks were executed locally, and which
   remain pending in GitHub CI.

If an acceptance criterion cannot be satisfied, state that explicitly instead of silently omitting it.

## Task Status

Task specifications under `docs/tasks/` use the following statuses:

- `Draft` - not ready for implementation.
- `Ready` - approved and ready for implementation.
- `Done` - implementation and verification completed successfully.

Only implement tasks with status `Ready`.

After all acceptance criteria are satisfied and all required verification
checks pass, change the task's status from `Ready` to `Done`.

Do not mark a task as `Done` if:
- an acceptance criterion is not satisfied;
- a required verification check fails;
- a blocking issue remains unresolved.

Do not modify the status of unrelated tasks.

`Done` records **technical completion**: the acceptance criteria and required
local checks passed, as reported by the implementing agent. It does not mean
that GitHub CI has passed (see Completion semantics). Product Owner
**acceptance** is a separate, later step: the PO (with the architecture agent)
reviews the completion report and may accept the result or request a
follow-up. A `Done` task is never authorization to start the next task, to
release a gated task (for example TASK-049) or to deploy. Stop after the
completion report and wait for the Product Owner.

## Documentation Maintenance Policy

Each kind of information has one authoritative home (see `docs/README.md`):

| Information | Home |
| --- | --- |
| Current implemented architecture | `ARCHITECTURE.md` |
| Significant decisions and their approval state | `docs/decisions/` (ADRs, decision register) |
| Accepted but unimplemented design | `docs/architecture/research-target-architecture.md` (or a similar target-design document) |
| Planning, order, open decisions, release gates | `docs/ROADMAP.md` |
| Development and operational procedures | `docs/development/`, `docs/operations/` |
| Task scope, implementation details, test counts, completion evidence | the task record in `docs/tasks/` or the relevant audit/spike report |

Rules:

1. `ARCHITECTURE.md` is the coherent description of the **current implemented**
   architecture, organized by system responsibility. It is not a task log.
2. When architecture changes, update the relevant existing sections in place.
   Do not append a new section, a "TASK-NNN" heading or a supersession note
   solely because a task completed.
3. A task that does not change architecture need not change `ARCHITECTURE.md`.
4. Significant decisions belong in ADRs. When a decision changes, update the
   ADR's status and add a superseding ADR rather than rewriting history.
5. Task-specific implementation details, test counts, verification results and
   completion evidence belong in task records or the relevant audit/spike report,
   never in `ARCHITECTURE.md`.
6. Accepted future design stays clearly separate from implemented architecture
   until it is realized. Then move the realized parts into `ARCHITECTURE.md`
   and mark the target design accordingly.
7. Update `docs/ROADMAP.md` and the decision register whenever a task's status,
   dependencies or a decision's state changes.
8. Keep operational instructions in their authoritative operational document,
   and distinguish proven procedures from proposed ones.
9. Verify documentation against source code and configuration. Avoid copying an
   authoritative rule into several documents; link to it instead. Check that
   changed links and section references still resolve.
10. Never infer Product Owner approval from a recommendation, a completed task
    or a successful experiment. Record approval only when it is explicit, and
    leave undecided items marked Open or Proposed.
11. Historical and evidence documents may be marked as historical or superseded,
    but their original findings must not be rewritten or deleted.
12. All documentation is written in English.
