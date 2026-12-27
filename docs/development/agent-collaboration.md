# Agent collaboration model

Watchlist was built through a structured collaboration between a human Product Owner and two AI
agents with separate responsibilities. This document describes how that collaboration actually
worked, what each party was allowed to do, and how much confidence the resulting evidence deserves.

## Roles

| Role | Who | Responsibilities | Not allowed to |
| --- | --- | --- | --- |
| **Product Owner** | Human | Defines the investment problem and requirements, supplies real examples and production observations, makes product, architecture and material risk decisions, approves or rejects recommendations, reviews completion reports and user-facing behaviour where useful, controls Git history and authorizes releases by merging reviewed release PRs into `main`. | — |
| **Architecture agent** | AI (conversational) | Discusses requirements and design with the Product Owner, identifies ambiguities and risks, proposes architecture, writes task specifications under `docs/tasks/`, and reviews completion reports to decide follow-ups. | Approve decisions on the Product Owner's behalf. |
| **Implementation agent** | AI (Claude Code, working in the repository) | Implements one `Ready` task at a time, makes routine technical decisions, writes tests, runs targeted verification, updates the affected documentation, and writes a short completion report. | Change accepted architecture without approval; start the next task automatically; stage, commit or push; deploy to production or operate the delivery workflow. Rules: [`CLAUDE.md`](../../CLAUDE.md). |
| ***Production Delivery*** | GitHub Actions workflow ([ADR-018](../decisions/ADR-018-automated-production-delivery.md)) | Deploys a merged release commit on `main` after its CI succeeded, runs read-only preflight and document-level smoke tests, publishes the release. | Roll back, restore, change Secrets, or deploy critical changes. |

## Workflow

```mermaid
flowchart TD
    obs["Requirement or production observation<br/>(Product Owner)"] --> design["Discussion and design<br/>(Product Owner + architecture agent)"]
    design --> decision{"Decision needed?"}
    decision -->|yes| po["Product Owner decides<br/>(recorded in task / decision register)"]
    decision -->|no| task
    po --> task["Task specification<br/>docs/tasks/NNN-*.md, status Ready"]
    task --> impl["Implementation, targeted local verification<br/>(implementation agent)"]
    impl --> done["Agent marks task Done when criteria and local checks pass<br/>(technical completion)"]
    done --> report["Completion report"]
    report --> review["Review of the report<br/>(Product Owner + architecture agent)"]
    review -->|defect or gap| follow["Feedback or follow-up task"]
    follow --> task
    review -->|ready to verify| commit["Product Owner commits, pushes,<br/>opens a PR into develop"]
    commit --> ci["GitHub Actions CI: complete suite<br/>(independent execution)"]
    ci -->|failure| follow
    ci -->|all jobs green| merge["Product Owner accepts and merges;<br/>post-merge CI on develop"]
    merge --> release["Release PR merged into main<br/>(Product Owner: routine deployment authorization)"]
    release --> deploy["Production Delivery workflow (automated, ADR-018)<br/>+ short manual Research check (Product Owner)"]
```

The current conventions (proportionate specifications, risk-based execution, escalation, review and
the completion report) are in the
[development workflow](development-guide.md#development-and-pull-request-workflow). The numbered
steps below describe how the collaboration has worked; where they differ, that section applies.

1. **Requirements.** The Product Owner describes desired behaviour or brings an observation from
   using the production application. Examples include a lowercase symbol not being normalized
   (TASK-029), ETFs being accepted (TASK-030), a stock at exactly its Target Price receiving no
   allocation (TASK-046), and missing market caps without a diagnosable cause (TASK-040).
2. **Design.** The architecture agent and the Product Owner discuss options. Decisions that change
   product behaviour or architecture are made explicitly by the Product Owner.
3. **Task specification.** Each change becomes a Markdown task. Until TASK-081, specifications
   followed a long structure (context, required behaviour, architecture constraints, non-goals, test
   scenarios, acceptance criteria, verification commands, completion-report requirements); since
   TASK-081 they are proportionate to the change. Only `Ready` tasks may be implemented.
4. **Implementation and technical completion.** The implementation agent has considerable autonomy
   *inside* the task and resolves routine choices itself, but reports conflicts with the architecture
   instead of silently redesigning. It verifies locally with targeted tests plus type check, lint and
   build. When every acceptance criterion and required local check passes, it marks the task `Done`
   and writes a completion report: since TASK-081 a short one (outcome, verification, decisions and
   limitations, next step) instead of a full listing of changes and commands.
5. **Independent CI verification.** Since TASK-063, GitHub Actions runs the complete regression
   suite (static analysis, unit, storage integration and browser tests, build) on a clean runner for
   the Product Owner's pull request into `develop`, and again after the merge. This execution is
   independent of the agent's machine and report. It runs only on the Product Owner's pushes, and
   all jobs must pass before a merge is accepted. A `Done` task has therefore not necessarily
   passed CI yet.
6. **Review and acceptance.** `Done` is technical completion, not acceptance. The Product Owner,
   with the architecture agent, reviews the report and the CI result and either accepts the result
   or requests changes through feedback or a follow-up task (for example `046-followup`,
   `048b-remote-verification-continuation`, `059-followup`). A `Done` task never authorizes the
   next task or a deployment.
7. **Spikes validate assumptions** before they become dependencies: Yahoo Finance under `workerd`
   (TASK-002), Durable Object feasibility locally (TASK-048a) and remotely (TASK-048b). Spike
   results inform decisions; they do not make them.
8. **Git and production stay under human control.** Agents never stage, commit, push, merge or
   deploy to production, and never start CI or delivery runs. Since TASK-065 routine production
   deployments are performed by the *Production Delivery* workflow after the Product Owner merges a
   reviewed release PR into `main`. Agent remote actions happened only with explicit, per-step
   approval: the temporary synthetic Workers of TASK-048b (deleted afterwards), the TASK-056 Phase B
   candidate environment, and the 4.0.0 deployment, which the Product Owner delegated under Approval B
   (TASK-058).

## Case studies

Three short examples of how the process handled larger questions. Each links to its records.

### Frontend responsibility audit and incremental refactoring (TASK-041 – TASK-044)

- **Trigger.** After the responsive work (TASK-034 – TASK-036), `+page.svelte` owned most page state,
  derived values and workflow rules, several of them duplicated and testable only in the browser.
- **Analysis.** TASK-041 was an audit only. It inventoried components and state, compared three
  options (page-owned state with component extraction; extraction plus a rune-based workspace;
  independent feature stores) and recommended the second, phased.
- **Increments.** TASK-042 extracted `StockAddForm` and `InvestmentAllocationControls`; TASK-043
  extracted `StockPresentation`; TASK-044 introduced the per-instance `WatchlistWorkspace` with unit
  tests against a fake API. Each step was a separate task with unchanged behaviour as a criterion.
- **Records:** [frontend audit](../architecture/frontend-architecture-audit.md),
  [ADR-010](../decisions/ADR-010-per-instance-watchlist-workspace.md), `docs/tasks/041-*` – `044-*`.

### Input-boundary audit and hardening (TASK-037 – TASK-039)

- **Trigger.** A deliberate review question: which externally controlled inputs have explicit
  server-side bounds?
- **Analysis.** TASK-037 audited every route and input without changing behaviour. It found, among
  others, no length bound on stock symbols before the provider call, no canonical grammar on the
  Target Price path, no upper bounds for several fields, and request bodies parsed before any size
  check.
- **Increments.** TASK-038 added the field and capacity bounds; TASK-039 added the bounded 4 KiB body
  reader. The audit document records which findings were closed. The stock-removal path symbol was
  left outside the final bound scope and is documented as such.
- **Records:** [input-boundary audit](../security/input-boundary-audit.md),
  [ADR-008](../decisions/ADR-008-server-side-resource-boundaries.md), `docs/tasks/037-*` – `039-*`.

### Research persistence decision (TASK-047 – TASK-048b)

- **Initial proposal.** TASK-047 proposed Research storage in KV (per-symbol history documents plus
  a per-user summary projection) and listed open decisions.
- **Finding.** In the follow-up, the Product Owner added a binding requirement: no acknowledged
  review may be silently lost, and no stale edit may overwrite a newer one undetected. The
  revised analysis showed that KV, which has no compare-and-swap, cannot meet it, and proposed one
  SQLite-backed Durable Object per user in a separate Worker. D1 was assessed as technically
  capable but not chosen; one object per symbol was rejected.
- **Implementation of the safe part.** TASK-048 implemented only the pure domain. It corrected two
  design defects found while implementing (a frequency-inheritance contradiction and a Source URL
  byte-cost error), leading to decisions O17 and O16.
- **Experiments.** TASK-048a showed local feasibility (PASS), including a negative control that
  proved a transaction pitfall real. TASK-048b first worked locally, then, step by step and with
  separate Product Owner approvals, deployed two temporary synthetic Workers, verified EU
  jurisdiction and point-in-time restore, and deleted the Workers.
- **Decision and limits.** The Product Owner approved the storage design and EU jurisdiction
  (2026-12-11). The verdict stayed **CONDITIONAL** with recorded residual limitations, and TASK-049
  still requires an explicit release.
- **Records:** [Research target design](../architecture/research-target-architecture.md),
  [decision register](../decisions/README.md#research-decision-register), the
  [historical design](../architecture/stock-research-architecture-design.md) and both spike reports.

## Kinds of evidence and their strength

| Evidence | Produced by | Strength |
| --- | --- | --- |
| Automated tests in the repository (Vitest, Playwright) | Implementation agent | Reproducible by anyone. Tests are written by the same agent that writes the code, so they are only as good as the scenarios specified and chosen. |
| Verification results in completion reports ("`npm run test` passed") | Implementation agent | **Reported**, from the agent's own machine. A repeatable command does not guarantee an identical outcome: browser tests showed intermittent failures under high parallelism (TASK-023/024), which is why Playwright workers are pinned to 4 (TASK-025). Since TASK-063 the reports cover targeted local checks; the complete suite is left to CI. |
| GitHub Actions CI runs (since TASK-063) | GitHub-hosted runners, started by the Product Owner's pull requests and pushes | **Independently executed**: the complete suite on a clean Linux runner, with public run records and a pass/fail gate. Proves the checks pass in that environment for that commit, not that the tests are sufficient, and a green run does not rule out intermittent failures (CI retries a failed browser test up to twice). Found a cross-platform layout defect that local macOS runs missed (TASK-063). |
| Spike measurements and remote observations | Implementation agent, with explicit Product Owner approval for remote steps | Reported with evidence labels (Observed / Documented / Unverified). Account dashboard facts are recorded only when the Product Owner supplied them. |
| Production observations and smoke tests | Product Owner | Direct human observation (for example the TASK-028 Access smoke test). |
| Automated delivery preflight and smoke tests (since TASK-065) | *Production Delivery* workflow | **Independently executed** against production, read-only and at document level, with a public job summary. The authenticated data path and Research reachability are not covered; Research stays a manual check after every delivery. |
| Review of completion reports | Product Owner and architecture agent | A review of the *reported* outcome and the changed documentation. It is **not** an independent line-by-line code review. |
| Independent code review | Product Owner or a separate review session, when practical for higher-risk changes (since TASK-081) | Recorded in the task record only where performed, for example the Product Owner's code review of TASK-065 ([§18.8](../tasks/065-automated-delivery-and-deployment.md#188-code-review-and-simplification-2026-12-26)). |
| Architecture and decision records | All parties | Approval states are recorded only from explicit Product Owner decisions, never inferred from recommendations or successful experiments. |

## What this model is not

- Agents do not deploy to production or modify the Cloudflare account autonomously.
- A successful experiment is not an approval, and a recommendation is not a decision.
- "Done" means the specified acceptance criteria and the required local checks passed as reported
  (technical completion). Successful GitHub CI verification and Product Owner acceptance are
  separate steps. "Done" does not mean that
  every design proposed in that task was implemented or approved (for example TASK-047 produced a
  proposal; TASK-048b ended with a CONDITIONAL verdict).

## Where to find the record

- Task specifications and completion history: [`docs/tasks/`](../tasks/)
- Decisions and their approval state: [`docs/decisions/`](../decisions/README.md)
- Planning: [`docs/ROADMAP.md`](../ROADMAP.md)
- Agent rules: [`CLAUDE.md`](../../CLAUDE.md)
