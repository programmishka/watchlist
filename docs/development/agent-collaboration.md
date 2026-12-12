# Agent collaboration model

Watchlist was built through a structured collaboration between a human Product Owner and two AI
agents with separate responsibilities. This document describes how that collaboration actually
worked, what each party was allowed to do, and how much confidence the resulting evidence deserves.

## Roles

| Role | Who | Responsibilities | Not allowed to |
| --- | --- | --- | --- |
| **Product Owner** | Human | Defines the investment problem and requirements, supplies real examples and production observations, makes product and architecture decisions, approves or rejects recommendations, reviews completion reports, controls Git history and every production deployment. | — |
| **Architecture agent** | AI (conversational) | Discusses requirements and design with the Product Owner, identifies ambiguities and risks, proposes architecture, writes task specifications under `docs/tasks/`, and reviews completion reports to decide follow-ups. | Approve decisions on the Product Owner's behalf. |
| **Implementation agent** | AI (Claude Code, working in the repository) | Implements one `Ready` task at a time, writes tests, runs the verification commands, updates documentation as the task requires, and writes a completion report. | Change accepted architecture without approval; start the next task automatically; stage, commit or push; deploy to production. Rules: [`CLAUDE.md`](../../CLAUDE.md). |

## Workflow

```mermaid
flowchart TD
    obs["Requirement or production observation<br/>(Product Owner)"] --> design["Discussion and design<br/>(Product Owner + architecture agent)"]
    design --> decision{"Decision needed?"}
    decision -->|yes| po["Product Owner decides<br/>(recorded in task / decision register)"]
    decision -->|no| task
    po --> task["Task specification<br/>docs/tasks/NNN-*.md, status Ready"]
    task --> impl["Implementation + tests + verification<br/>(implementation agent)"]
    impl --> report["Completion report"]
    report --> review["Review of the report<br/>(Product Owner + architecture agent)"]
    review -->|accepted| done["Task marked Done;<br/>Product Owner commits"]
    review -->|defect or gap| follow["Feedback or follow-up task"]
    follow --> impl
    done --> deploy["Production deployment<br/>(Product Owner, manual)"]
```

1. **Requirements.** The Product Owner describes desired behaviour or brings an observation from
   using the production application. Examples include a lowercase symbol not being normalized
   (TASK-029), ETFs being accepted (TASK-030), a stock at exactly its Target Price receiving no
   allocation (TASK-046), and missing market caps without a diagnosable cause (TASK-040).
2. **Design.** The architecture agent and the Product Owner discuss options. Decisions that change
   product behaviour or architecture are made explicitly by the Product Owner.
3. **Task specification.** Each change becomes a Markdown task with context, required behaviour,
   architecture constraints, non-goals, test scenarios, acceptance criteria, verification commands
   and completion-report requirements. Only `Ready` tasks may be implemented.
4. **Implementation.** The implementation agent has considerable autonomy *inside* the task, but
   reports conflicts with the architecture instead of silently redesigning.
5. **Completion report.** It lists the changes, the verification commands with their results, and
   any assumptions, deviations and open decisions. The task is marked `Done` only when all
   acceptance criteria and checks pass.
6. **Review and follow-up.** The report is reviewed before the next task is defined. Defects and gaps
   lead to feedback or follow-up tasks (for example `046-followup`, `048b-remote-verification-continuation`).
7. **Spikes validate assumptions** before they become dependencies: Yahoo Finance under `workerd`
   (TASK-002), Durable Object feasibility locally (TASK-048a) and remotely (TASK-048b). Spike
   results inform decisions; they do not make them.
8. **Git and production stay under human control.** Agents never stage, commit, push or deploy to
   production. Temporary remote experiments (TASK-048b) ran on separate, synthetic Workers under
   step-by-step Product Owner approval and were deleted afterwards.

## Kinds of evidence and their strength

| Evidence | Produced by | Strength |
| --- | --- | --- |
| Automated tests in the repository (Vitest, Playwright) | Implementation agent | Reproducible by anyone. Tests are written by the same agent that writes the code, so they are only as good as the scenarios specified and chosen. |
| Verification results in completion reports ("`npm run test` passed") | Implementation agent | **Reported**, not independently re-executed by a third party. The Product Owner can re-run them, and the commands are deterministic. |
| Spike measurements and remote observations | Implementation agent, with explicit Product Owner approval for remote steps | Reported with evidence labels (Observed / Documented / Unverified). Account dashboard facts are recorded only when the Product Owner supplied them. |
| Production observations and smoke tests | Product Owner | Direct human observation (for example the TASK-028 Access smoke test). |
| Review of completion reports | Product Owner and architecture agent | A review of the *reported* outcome and the changed documentation. It is **not** an independent line-by-line code review. No independent human or third-party code review has been performed. |
| Architecture and decision records | All parties | Approval states are recorded only from explicit Product Owner decisions, never inferred from recommendations or successful experiments. |

## What this model is not

- Agents do not deploy to production or modify the Cloudflare account autonomously.
- A successful experiment is not an approval, and a recommendation is not a decision.
- "Done" means the specified acceptance criteria and checks passed as reported. It does not mean that
  every design proposed in that task was implemented or approved (for example TASK-047 produced a
  proposal; TASK-048b ended with a CONDITIONAL verdict).

## Where to find the record

- Task specifications and completion history: [`docs/tasks/`](../tasks/)
- Decisions and their approval state: [`docs/decisions/`](../decisions/README.md)
- Planning: [`docs/ROADMAP.md`](../ROADMAP.md)
- Agent rules: [`CLAUDE.md`](../../CLAUDE.md)
