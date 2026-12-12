# Roadmap

This is the authoritative planning entry point: completed foundations, planned work and its order,
carried-forward requirements, open decisions, release gates and deferred ideas.

- **Planning is not authorization.** A task listed here may be implemented only once its
  specification exists under [`docs/tasks/`](tasks/) with status `Ready`.
- **Task ID ≠ execution order.** IDs are allocated when a task is first identified. The execution
  order below is the agreed order. TASK-054 is intentionally scheduled before TASK-049 despite its
  higher ID.
- Decision states live in the [decision register](decisions/README.md#research-decision-register).
  This page refers to them and does not restate them.

Current repository version: **3.2.1** (`package.json`). Planned next release: **4.0.0**, which adds
Stock Research.

---

## Completed foundations

### Valuation application (TASK-001 – TASK-046, all Done)

| Area | Tasks |
| --- | --- |
| Bootstrap and provider spike | 001, 002 |
| Domain formulas, providers, FX and market cap, dividend yield | 003 – 006 |
| KV persistence and authentication | 007, 008 |
| Application services, composition, REST API, allocation | 009 – 015 |
| User interface (shell, table, E2E foundation, management, Target Price, filtering, sorting, allocation, polish) | 016 – 025 |
| Production authentication and configuration | 026 – 028 |
| Product refinements from real use (symbol canonicalization, equity admission, nullable distance, default sort, presentation) | 029 – 033 |
| Responsive workspace, navigation and Stock Cards | 034 – 036 |
| Input-boundary audit and hardening | 037 – 039 |
| Production diagnostics | 040 |
| Frontend responsibility audit and refactoring | 041 – 044 |
| Destructive-action icons, financial presentation and allocation fixes | 045, 046, 046 follow-up |

### Research foundations (version 4.0.0)

| Task | Outcome |
| --- | --- |
| TASK-047 | Done: original Research design proposal (Revision 1) |
| TASK-047 follow-up | Done: revised design (Revision 2); persistence recommendation changed to Durable Objects |
| TASK-048 | Done: pure Research domain implemented in `src/lib/shared/`, not wired |
| TASK-048a | Done, verdict **PASS (local feasibility)** |
| TASK-048b (+ continuation) | Done, verdict **CONDITIONAL**: remote verification, Product Owner decisions, PITR experiment and cleanup |
| TASK-059 | Done: documentation restructuring and consolidation (current architecture, target design, ADRs, roadmap) |

The accepted target is described in
[`docs/architecture/research-target-architecture.md`](architecture/research-target-architecture.md).

---

## Planned execution order

| Order | Task | Responsibility | Depends on |
| ---: | --- | --- | --- |
| 1 | 059 | Project Documentation Restructuring and Consolidation | — |
| 2 | 054 | User Identity Boundary Hardening (O13) | 059 |
| 3 | 049 | Transactional Research Persistence | 054; explicit Product Owner release of TASK-049 |
| 4 | 050 | Research Application Services, Validation and REST API (O10b) | 049; O10b decided |
| 5 | 051 | Research Workspace and Detail Drawer | 050 |
| 6 | 052 | Responsive Research Overview | 051 |
| 7 | 053 | Research History Presentation | 051 (agreed to run after 052) |
| 8 | 055 | Research Security and Data Integrity Audit | 049 – 053 |
| 9 | 056 | Research Operational Readiness and Recovery Procedures | 049 – 053 |
| 10 | 057 | Architecture and Code Quality Review | 049 – 056 |
| 11 | 058 | Version 4.0.0 Release Readiness | all of the above |

Specifications for TASK-049 to TASK-058 do not exist yet. Their scope below is planning input, not
an implementation mandate.

```mermaid
flowchart LR
    t059[059 Docs] --> t054[054 Identity O13] --> t049[049 Persistence] --> t050[050 API O10b] --> t051[051 Workspace + Drawer]
    t051 --> t052[052 Overview] --> t053[053 History]
    t053 --> t055[055 Security audit] --> t056[056 Operations] --> t057[057 Quality review] --> t058[058 Release 4.0.0]
```

---

## Carry-forward requirements

These requirements were identified during design, spikes and reviews. They must be addressed by the
named task, so they are recorded here to make sure they are not lost.

| Task | Requirements |
| --- | --- |
| **054** | Byte-safe user identity validation against the actual KV key layouts (`user:<id>:watchlists`, `user:<id>:target-prices`); no truncation or normalization of existing identities; authentication and isolation regression tests. |
| **049** | Transaction integrity (async work first, one synchronous `transactionSync`, rejections thrown outside the transaction); revision identity, including recovery-generation considerations ([ADR-015](decisions/ADR-015-research-revision-and-idempotency.md), proposed); separate create and edit retry identities; explicit retry guarantees, including edit retries after later edits; atomic maintained counters and storage-budget admission (500,000,000 bytes, storage-neutral and reducing corrections allowed); keyset pagination with revision-bound cursors; EU-only namespace with no fallback and a test that the production factory refuses the default namespace; typed cross-Worker RPC (`npm run gen` with both configurations); generic `PERSISTENCE_ERROR` for thrown errors; additive schema and RPC evolution; isolated `workerd` integration tests with `@cloudflare/vitest-plugin@1.10.2`; ordered fail-fast deploy; unified local dev command. |
| **050** | Decide and implement O10b; bounded 8 KiB Research write requests with real serialized payload tests (8,192 accepted, 8,193 rejected; 4,096/4,097 unchanged elsewhere); authoritative server-side validation using the shared validators; minimal but complete preview context for corrections without loading all history; injected clock. |
| **051** | Independent request generations and a separate save lifecycle; stale read and write protection (older responses never overwrite newer confirmed revisions); explicit frequency clearing preserved end to end; correct draft ownership (results and errors scoped to the originating drawer and symbol); pre-save preview; table fit measured before adding a Research indicator; no inert history control. |
| **052** | Responsive Research Overview with its own measured Table/Card breakpoint; distinct *Loading*, *Research unavailable* and *Not assessed* states; unknown entries never counted as Not assessed. |
| **053** | History pagination using keyset cursors; history-changed indication with reload; snapshots labelled as records. |
| **055** | Security and data-integrity audit of the Research implementation. Findings are remediated in **separate** tasks. |
| **056** | Operational runbook: deployment ordering, compatibility and migration procedures, recovery and recovery-generation renewal, monitoring, billing and dashboard verification (residual limitations 1–2), private storage exposure checks (residual limitation 3), PITR limitations (time-based bookmarks, undo, retention). |
| **057** | Architecture and code-quality review, including the naming cleanup that TASK-045 deferred as a non-goal, where still relevant. The specific naming concerns are not recorded in the repository and should be supplied when TASK-057 is specified. |
| **058** | Full regression verification (unit, integration, E2E, check, lint, build), documentation and release readiness. Production deployment remains a human-controlled action. |

---

## Open decisions

| ID | Topic | Must be decided before |
| --- | --- | --- |
| O10b | Future-date policy for review dates | TASK-050 |
| O13 | User identity boundary | TASK-054 |

Details and every other decision state: [decision register](decisions/README.md#research-decision-register).

---

## Release gates for 4.0.0

These gates are derived from recorded decisions and task scopes. They are not new requirements.

1. **TASK-049 needs an explicit Product Owner architecture release.** The TASK-048b report
   recommends acknowledging the residual limitations first (billing equivalence, dashboard usage,
   storage-Worker exposure confirmation, PITR details; see
   [target design §13](architecture/research-target-architecture.md#13-verified-evidence-and-residual-limitations)).
2. O13 is resolved (TASK-054) before Research persistence is built.
3. O10b is decided before the Research API (TASK-050).
4. The security and data-integrity audit (TASK-055) is completed, and its findings are remediated
   or explicitly accepted.
5. An operational runbook exists, including recovery and private-exposure checks for the production
   storage Worker (TASK-056).
6. Every verification check passes, and `ARCHITECTURE.md` is updated in place to describe the
   implemented Research architecture (TASK-058).
7. Production deployment is performed by the Product Owner.

---

## Deferred ideas

Not committed to version 4.0.0 or any other release.

### Research

- Concrete next-review dates and due indicators.
- Cross-Watchlist Research overview.
- Monitoring tags.
- Editing or deleting historical reviews.
- Research export and import (proposal; a read-only per-user export was also noted as an
  independent backup path).
- Earnings calendar integration.
- Automated report retrieval.
- Research-dependent allocation.

### Valuation

- Automatic allocation recalculation after relevant changes.
- Market-data and exchange-rate caching; an explicit refresh action.
- Alternative market-data providers.
- Additional authentication mechanisms; more sophisticated account management.
- Watchlist sharing and collaboration (would require revisiting KV consistency, ADR-004).
- More advanced allocation strategies.
- Further responsive column selection beyond the Table/Card switch.
