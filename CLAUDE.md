# CLAUDE.md

Working rules for the implementation agent (Claude Code). Details live in the linked documents; this
file does not repeat them.

## Project Context

A lightweight multi-user stock watchlist built with Svelte 5, SvelteKit, TypeScript and Cloudflare.
Authoritative documentation (map: `docs/README.md`):

* `ARCHITECTURE.md`: the current implemented architecture
* `docs/decisions/`: ADRs and the decision register
* `docs/architecture/research-target-architecture.md`: the accepted Research design and its
  rationale. Research is implemented and in production; `ARCHITECTURE.md` describes the current
  behaviour and takes precedence
* `docs/ROADMAP.md`: execution order, carry-forward requirements, open decisions, release gates
* `docs/development/development-guide.md`: scripts, testing, CI, and the
  [development workflow](docs/development/development-guide.md#development-and-pull-request-workflow)
  (task specifications, risk-based execution, escalation, review, completion report)
* `docs/tasks/`: task specifications and records

Historical and evidence documents (task records, Research design revisions, spike reports, audits,
`docs/architecture/history/`) explain how decisions were reached; they are not current rules.
Consult them only when they are relevant to the current task.

## Working on a Task

1. Implement only tasks with status `Ready`. A `Ready` task authorizes implementation within its
   scope, not external operations (see *Production and Remote Resources*).
2. Read the complete task, then the documentation relevant to it: the affected `ARCHITECTURE.md`
   sections, ADRs, decision-register entries and the task's carry-forward requirements in
   `docs/ROADMAP.md`. Do not routinely load unrelated architecture or historical records.
3. Inspect the existing code and reuse its patterns.
4. Make routine technical decisions yourself. Escalate only what the
   [development workflow](docs/development/development-guide.md#escalation) lists (material product
   ambiguity, scope expansion, dependencies with real trade-offs, security, privacy or data-loss risk,
   unresolvable failures, external operations), and consolidate questions.
5. Do not change accepted architectural decisions in a feature task: report a conflict instead of
   introducing a different design. Decisions the register lists as **Open** or **Proposed** stay
   undecided.

## Architecture Rules

* Business rules are server-authoritative: the server validates input and calculates every
  authoritative result.
* Pure, dependency-free functions in `src/lib/shared/` may be shared with the browser for early
  validation and non-authoritative previews. The server still applies them; the client result is
  never trusted. Never write a second copy of a rule for another environment.
* Investment calculations (target-price distance, dividend normalization and yield, currency and unit
  normalization, market-cap conversion, factors, allocation, invested total) are pure functions where
  practical and stay **server-only**. The shared-function rule does not permit moving them to the
  browser.
* Svelte components handle presentation and interaction; client state is UI-oriented. Filtering and
  sorting of already loaded data may happen on the client.
* No Cloudflare KV access from client code.
* The authenticated user identity is derived on the server from Cloudflare Access. Never trust or
  require a client-supplied user ID; scope all user-owned data by the server-side identity.
* Persistence stays behind repository boundaries; external services behind application-owned provider
  abstractions. Yahoo Finance (unofficial and unstable) and Frankfurter data structures, field names,
  cookie and crumb handling and workarounds never leak beyond their adapters; providers must stay
  replaceable without redesigning business logic.
* Prefer simple boundaries over extra layers.

## Development Guidelines

* TypeScript; follow existing conventions
  ([development guide, Conventions](docs/development/development-guide.md#conventions)).
* Keep changes scoped to the task; do not refactor unrelated code.
* Prefer the simplest maintainable implementation. Before adding an abstraction, dependency, script
  or infrastructure component, check whether existing code or native platform functionality suffices.
  No speculative extensibility. New production dependencies need a clear task-level benefit.
* Validate mutation input on the server; return application-level errors, never raw infrastructure or
  provider errors.

## Clean Code

These rules apply to source code, tests, scripts, configuration and CI/CD workflows.

* Prefer self-documenting code: descriptive names for methods, classes, variables and parameters,
  clear responsibilities, straightforward control flow and the domain's terminology.
* Prefer readability over cleverness or unnecessary compactness.
* Comments explain non-obvious intent, constraints or reasoning; they do not restate the code.
  Keep meaningful comments on security requirements, recovery safeguards, external platform
  behaviour, provider workarounds and non-obvious algorithms.
* No TASK identifiers, task section references, implementation chronology or completion notes in
  code or tests.
* Avoid routine ADR and documentation references in comments. Use one only to explain a significant
  architectural constraint or safety invariant, citing an ADR identifier or a named section, never a
  section number.
* No commented-out implementations.
* Test names describe behaviour and expected outcomes, not the task that introduced them.
* Remove unnecessary comments and historical references opportunistically when legitimately changing
  the affected code; no repository-wide cleanup (a broader one may be considered in TASK-057).

## Verification Policy

GitHub CI runs the complete regression suite on every PR into, and push to, `develop` and `main`.
Locally, verify proportionately to the change
([commands](docs/development/development-guide.md#verification-before-completing-a-change)):

* Targeted unit tests for the change. New or changed business logic requires unit tests, which need
  no network, Cloudflare, KV, Yahoo or Frankfurter (use test doubles).
* `npm run test:integration` (or the affected files) when persistence, application services or API
  boundaries change.
* The affected Playwright specs when user-visible behaviour, a frontend workflow or an API contract
  the UI uses changes. Cover such
  behaviour with permanent specs under `tests/e2e/` (organized by user concern, `/api/*` mocked at
  the browser boundary) where it gives real regression protection; remove one-off diagnostic scripts
  before completion ([browser tests](docs/development/development-guide.md#browser-tests-playwright)).
* `npm run check`, `npm run lint` and `npm run build` before technical completion of a code change.
  Documentation-only changes need no application tests or build: check changed links and run
  `git diff --check` (and `npm run lint` if a Prettier-formatted file such as `README.md` changed).
* Run complete suites locally only when scope, risk or a dependency change justifies it, or when the
  Product Owner asks. Do not repeat successful runs to demonstrate stability. Explicit task
  requirements take precedence.
* Preserve meaningful behavioural regression coverage. Obsolete, redundant or
  implementation-specific tests may be removed or replaced when justified (say why in the report),
  never in a way that weakens a relevant guarantee.
* Never present unavailable or untested evidence as a pass, and never claim a CI result you did not
  see or the Product Owner did not supply.

**Failure handling:** investigate with logs, traces and targeted reproduction; classify a failure as a
regression, intermittent or environmental only with stated evidence. Do not add timeouts or retries or
weaken assertions to get a pass. Report unresolved failures and their impact.

**Completion semantics:** keep three states distinct: (1) local technical completion (task `Done`),
(2) GitHub CI verification of the Product Owner's PR, (3) Product Owner acceptance. Every report
states which checks ran locally and which remain for CI.

## Git Workflow

Git history is managed by the Product Owner.

* Do not stage, commit, push, amend, reset, rebase or otherwise modify Git history.
* Read-only commands (`git status`, `git diff`, `git log`) are fine.
* Leave all changes in the working tree for review.

## Continuous Integration

* Never trigger, re-run or cancel workflow runs, and never change GitHub repository settings, rulesets
  or native security settings. Only the Product Owner's pushes and PRs start CI. Integration into
  `develop` and `main` is PR-only, enforced by a ruleset requiring `CI Gate` and CodeQL
  ([branch protection](docs/development/development-guide.md#branch-protection)).
* Change `.github/workflows/` only when a task requires it, and keep the properties documented in the
  [development guide](docs/development/development-guide.md#continuous-integration): `ci.yml` is
  verification only (no deployment, `permissions: contents: read`, `persist-credentials: false`, no
  secrets or Cloudflare credentials); `pull_request`, never `pull_request_target`, no path filters;
  untrusted event data never interpolated into shell commands; actions pinned to full commit SHAs read
  from upstream release tags; no `continue-on-error` and no retries, timeouts or assertions changed to
  make CI pass; stable job names, with `CI Gate` green only when every job succeeds. `delivery.yml` is
  the only workflow with credentials (ADR-018).
* Native first: native GitHub security capabilities, standard tools and declarative configuration. No
  custom CI scripts, secret scanners, exception registers or validation frameworks; do not suppress
  audit findings or upgrade dependencies automatically.
* CI artifacts are public: keep them free of credentials and personal data.

## Production and Remote Resources

The Product Owner's merge of a reviewed release PR into `main` authorizes the routine deployment of
that commit by the *Production Delivery* workflow (ADR-018). That authorization covers the workflow,
never the agent.

* Do not run `npm run deploy` or `wrangler deploy` against production.
* Do not dispatch, re-run or cancel *Production Delivery*, and do not change the GitHub environment
  `production`, its secrets or variables.
* Do not create, modify or delete remote Cloudflare resources (Workers, KV namespaces, Durable Objects,
  Secrets, Access policies) or access production data, unless the task explicitly authorizes a bounded
  action and the Product Owner approves each step. Approval of one step never implies another (for
  example creation does not imply deletion).
* Never bypass recovery freezes, backup gates or credential boundaries
  ([deployment runbook](docs/operations/deployment.md), [recovery runbook](docs/operations/recovery.md)).

## Security

* Never commit or expose passwords, API tokens, Cloudflare secrets, authentication tokens, Yahoo
  cookies or crumbs, or other credentials or session material. Secrets belong in Cloudflare or
  server-side secret configuration and never reach Svelte client code.
* `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` are Cloudflare Worker **Secrets** only. `wrangler.jsonc`
  declares their names under `secrets.required`, never values; never add placeholder values to `vars`
  to shape generated types. A generated `string` type does not prove a value is configured: keep the
  runtime fail-closed validation.

## Generated Files

* `worker-configuration.d.ts` is generated by `npm run gen`; never edit it by hand.
* Do not delete `.svelte-kit` manually; the npm scripts clean it where required. Use the npm scripts
  rather than reproducing their steps
  ([generated types](docs/development/development-guide.md#generated-cloudflare-types)).

## Task Status

Task files use `Draft` (not ready), `Ready` (approved for implementation) and `Done`.

* Set a task from `Ready` to `Done` when every acceptance criterion is satisfied and the required
  local checks pass. If a criterion cannot be met, a required check fails or a blocking issue remains,
  leave it `Ready` and say so explicitly.
* `Done` is technical completion only, not CI verification or Product Owner acceptance. It never
  authorizes the next task, a gated task or a deployment.
* Do not change the status of unrelated tasks.

## Task Completion

1. Verify every acceptance criterion and run the checks of the Verification Policy.
2. Review the change against the relevant architecture, ADRs and Clean Code rules, at a depth
   matching its risk
   ([review](docs/development/development-guide.md#simplicity-and-review)); check that no secret was
   introduced.
3. Update only the documentation the change makes inaccurate (policy below) and keep the task record
   concise: decisions, actual evidence, deviations and unresolved risks.
4. Write the short
   [completion report](docs/development/development-guide.md#completion-report): **Outcome**,
   **Verification**, **Decisions/limitations**, **Next step**.
5. Stop and wait for the Product Owner.

## Documentation Maintenance Policy

Each kind of information has one authoritative home, listed in `docs/README.md`. Use the existing
documents; do not introduce an agent-memory system, documentation framework or parallel hierarchy.

**Living documentation.** Current documentation (`README.md`, `ARCHITECTURE.md`, the development
guides, the operational runbooks and `CLAUDE.md`) describes the current implemented system and the
procedures that apply now:

* Update existing sections in place when behaviour or architecture changes. Describe
  responsibilities, behaviour, constraints and rationale independently of the task that introduced
  them.
* No implementation chronology, historical task references, supersession narratives or repeated
  completion evidence. Link to the authoritative current document instead of repeating it; keep ADR
  references where the architectural rationale is genuinely useful.
* Remove historical references opportunistically when legitimately changing a section; no wholesale
  rewrite of existing documents.

**Records** (`docs/ROADMAP.md`, ADRs, task records, audits, spike reports, release notes) keep task
history, implementation evidence, historical decisions and investigation results, with the historical
references their purpose needs.

1. `ARCHITECTURE.md` is organized by system responsibility, not a task log. A task that does not
   change the architecture does not change it.
2. Significant decisions belong in ADRs. When a decision changes, update the ADR's status and add a
   superseding ADR rather than rewriting history.
3. Task scope, implementation details, test counts and completion evidence belong in the task record
   or the relevant audit or spike report.
4. Accepted future design stays separate from the implemented architecture until realized; then move
   the realized parts into `ARCHITECTURE.md` and mark the design document accordingly.
5. Update `docs/ROADMAP.md` and the decision register when a task's status, dependencies or a
   decision's state changes.
6. Operational instructions live in their runbook and distinguish proven from proposed procedures.
7. Update documentation only where a change makes statements inaccurate or adds information needed
   for maintenance or use. Verify it against code and configuration and check that changed links and
   section references resolve.
8. Never infer Product Owner approval from a recommendation, a completed task or a successful
   experiment; leave undecided items Open or Proposed.
9. Historical and evidence documents may be marked historical or superseded; their findings are never
   rewritten or deleted.
10. All documentation is in English.
