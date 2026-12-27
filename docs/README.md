# Documentation

Start with the repository [`README.md`](../README.md) for the product overview, then read
[`ARCHITECTURE.md`](../ARCHITECTURE.md) for the implemented system.

## Where each kind of information lives

| Information | Authoritative home | Audience |
| --- | --- | --- |
| Product overview, features, getting started | [`README.md`](../README.md) | Everyone |
| **Current implemented architecture** | [`ARCHITECTURE.md`](../ARCHITECTURE.md) | Developers, reviewers |
| Decisions, rationale, approval states | [`decisions/`](decisions/README.md): ADRs and the Research decision register | Developers, Product Owner |
| Accepted Research design and rationale (implemented and in production; `ARCHITECTURE.md` takes precedence for current behaviour) | [`architecture/research-target-architecture.md`](architecture/research-target-architecture.md) | Developers working on Research |
| Planning, execution order, open decisions, release gates | [`ROADMAP.md`](ROADMAP.md) | Product Owner, agents |
| Local development, scripts, testing, continuous integration (GitHub Actions) | [`development/development-guide.md`](development/development-guide.md) | Developers |
| Development workflow: task specifications, risk-based execution, escalation, review, completion report | [`development/development-guide.md`](development/development-guide.md#development-and-pull-request-workflow) | Product Owner, agents |
| Research REST API contract (endpoints, DTOs, errors, versions, retries, previews) | [`development/research-api.md`](development/research-api.md) | Developers, Research UI implementers |
| How humans and AI agents collaborate | [`development/agent-collaboration.md`](development/agent-collaboration.md) | Everyone |
| Agent working rules | [`CLAUDE.md`](../CLAUDE.md) | Implementation agent |
| Production deployment: automated delivery, manual procedure, rollback and smoke test | [`operations/deployment.md`](operations/deployment.md) | Product Owner (operator) |
| Production diagnostics and health signals | [`operations/diagnostics.md`](operations/diagnostics.md) | Operator |
| Backup and recovery (Valuation KV procedure; Research recovery, currently blocked) | [`operations/recovery.md`](operations/recovery.md) | Product Owner (operator) |
| Task specifications and implementation history | [`tasks/`](tasks/) | Product Owner, agents, historians |
| Release notes (source of the GitHub release text) | [`releases/`](releases/) | Everyone |

## Supporting evidence and historical records

These documents are kept because they hold findings, measurements and reasoning that the
authoritative documents build on. They are **not** required to understand the current system. Their
own internal statements reflect the time they were written, and references to `ARCHITECTURE.md §N`
in them point to the [pre-TASK-059 snapshot](architecture/history/architecture-before-task-059.md).

| Document | Kind |
| --- | --- |
| [`architecture/stock-research-architecture-design.md`](architecture/stock-research-architecture-design.md) | Research design revisions 1–2b with supersession chain (historical) |
| [`architecture/durable-object-compatibility-spike.md`](architecture/durable-object-compatibility-spike.md) | TASK-048a spike report: PASS (local feasibility) |
| [`architecture/durable-object-compatibility-spike-fixtures.md`](architecture/durable-object-compatibility-spike-fixtures.md) | Verbatim TASK-048a/048b fixtures |
| [`architecture/durable-object-remote-operational-verification.md`](architecture/durable-object-remote-operational-verification.md) | TASK-048b report: CONDITIONAL |
| [`architecture/frontend-architecture-audit.md`](architecture/frontend-architecture-audit.md) | TASK-041 frontend audit (plan implemented by TASK-042–044) |
| [`security/input-boundary-audit.md`](security/input-boundary-audit.md) | TASK-037 input-boundary audit (closed by TASK-038/039) |
| [`architecture/security-and-data-integrity-audit.md`](architecture/security-and-data-integrity-audit.md) | TASK-055 security and data-integrity audit of Valuation and Research: CONDITIONAL, findings, dispositions, evidence ledger |
| [`spikes/002-yahoo-finance.md`](spikes/002-yahoo-finance.md) | TASK-002 Yahoo Finance and `workerd` compatibility spike |
| [`development/e2e-reliability-investigation.md`](development/e2e-reliability-investigation.md) | TASK-062 E2E reliability investigation: CONFIRMED CAUSE (mid-test dev-server reloads), run ledger, preview feasibility, retry policy |
| [`architecture/history/architecture-before-task-059.md`](architecture/history/architecture-before-task-059.md) | Verbatim chronological `ARCHITECTURE.md` before TASK-059 |

## Task statuses

Task files use `Draft`, `Ready` and `Done` (see [`CLAUDE.md`](../CLAUDE.md#task-status)). Task IDs
are stable and do not express execution order; the order is in the [roadmap](ROADMAP.md).
