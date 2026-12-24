# TASK-059 — Project Documentation Restructuring and Consolidation

## Status

Done

## Context and motivation

The Watchlist project has evolved through incremental, agent-assisted development. Its documentation contains valuable architectural decisions, audits, experiments, implementation reports and supersession notes. However, ARCHITECTURE.md has increasingly become a chronological development record rather than a coherent description of the system.

The project is also intended as a portfolio-quality reference for human developers and prospective employers. A reader must be able to understand the product, its architecture, responsibilities and technology choices without reconstructing the sequence of tasks.

This task precedes TASK-054 and TASK-049. It is a documentation-only restructuring, not an architecture redesign.

## Objectives

- Establish a coherent, English-language documentation system with clear audiences and ownership.
- Rewrite ARCHITECTURE.md as a standalone description of the implemented architecture, including the rationale for its most important decisions.
- Separate current architecture, accepted future design, decision rationale, operational instructions and historical evidence.
- Preserve relevant historical findings and reproducible experiments without requiring readers to consume them to understand the current system.
- Establish a maintained roadmap and decision register.
- Update CLAUDE.md to prevent future task-by-task accumulation in the architecture document.

## 1. Read and audit before editing

Read README.md, ARCHITECTURE.md, CLAUDE.md, the documentation tree, task specifications and relevant completion records. Inspect actual source code, tests, package scripts, Wrangler configuration and generated types. Inspect the Research design and both compatibility spike reports and fixtures, including their latest revisions and supersession notes.

Inventory documents by audience, purpose, authority and lifecycle. Identify duplicated rules, obsolete descriptions, conflicting decisions, broken references, historical material and claims about functionality not yet implemented. Check existing Git status and preserve unrelated user changes. Do not assume that a completed task means every proposed design was implemented.

Resolve factual discrepancies against code and configuration. Resolve historical decision precedence using explicit approvals and supersession evidence. If a material decision remains ambiguous, record it as open rather than inventing approval. Do not change application behavior to make it match documentation.

## 2. Information architecture

Use the following target structure as a guide, adapting it to the actual repository where justified:

```text
README.md
ARCHITECTURE.md
CLAUDE.md
docs/
  README.md                 # documentation navigation, if useful
  ROADMAP.md
  architecture/             # detailed designs and technical investigations
  decisions/                # ADRs and decision register
  development/              # development, testing, agent collaboration
  operations/               # deployment, monitoring, recovery
  security/                 # security policies and audit evidence
  tasks/                    # task specifications and implementation history
```

Prefer cohesive documents over unnecessary fragmentation. Keep existing paths when they already serve their purpose. If moving files, update all affected references, including task links, section references and CLAUDE.md instructions. Preserve stable historical task IDs and statuses. Historical documents may be marked as historical or superseded; do not silently rewrite their original findings. Preserve unique evidence before removing redundant text from the main architecture document. Git history alone is not a substitute for keeping useful evidence accessible.

Provide a clear documentation entry point and identify the authoritative home of each type of information. Avoid copying complete rules into several documents.

## 3. Rewrite ARCHITECTURE.md

A complete rewrite is explicitly authorized. Organize by system responsibilities, not by task number or implementation date. Use arc42 and C4 concepts pragmatically; do not introduce a formal documentation framework or dependency merely for its own sake.

Suggested narrative:

1. Introduction, product context and architectural goals.
2. Architectural constraints and quality priorities.
3. System context and external dependencies.
4. Solution strategy and key technology choices.
5. Domain model and business invariants.
6. Application services, dependency direction and repository contracts.
7. Frontend composition, components, reactive state and workflows.
8. Backend boundaries, authentication and request processing.
9. Persistence, data ownership and consistency guarantees.
10. Market data and FX integration.
11. Representative runtime flows.
12. Security and resource boundaries.
13. Error handling and observability.
14. Runtime and deployment topology.
15. Testability, reliability, maintainability and scalability.
16. Key decisions and links to detailed ADRs.

Combine or reorder chapters where this improves readability. Use concise diagrams (for example Mermaid supported by GitHub) where they explain boundaries or runtime flows. Verify diagram syntax and ensure diagrams describe the same system as the text. Do not invent components or dependencies.

Explain the reasons behind major choices in the narrative itself; ADR links provide depth, not a prerequisite for understanding. Describe actual trade-offs and limitations rather than promotional claims.

### Required architectural coverage

Verify and explain the current Watchlist and Valuation domain, Target Price identity and persistence, Distance to Target availability and valid zero semantics, Investment Factor and allocation rules, equity symbol admission, provider-independent market data and FX interfaces, authentication and user isolation, input and request-body limits, diagnostic logging, responsive Table/Card presentation, and per-instance WatchlistWorkspace responsibilities. Preserve precise formulas, units and invariants where they are essential to understanding the system. Derive these from actual code, not obsolete task descriptions.

For example, the current architecture should directly state that unavailable distance is distinct from valid zero distance, and that valid zero distance yields Investment Factor 1. It should not narrate TASK-003, TASK-031 and TASK-046 to explain this rule.

Do not include chronological task summaries, historical test counts, completion reports, supersession notes, repeated implementation narratives or experimental logs in ARCHITECTURE.md. Keep only relevant links to supporting evidence.

### Current versus target architecture

At the start of this task, TASK-048 implemented a pure Research domain in src/lib/shared/. The Durable Object experiments in TASK-048a and TASK-048b were temporary and cleaned up. The permanent Research repository, storage Worker, REST API and frontend are not yet implemented.

Describe the pure Research domain as implemented but not wired into the production application. Describe the existing KV-based application as the current runtime topology. Do not draw the future Research Worker as a deployed component.

Keep the accepted Research target architecture in a separate, coherent design document. A short clearly labeled pointer in ARCHITECTURE.md is sufficient. Distinguish repository implementation status from deployed production status where evidence differs; do not claim a deployment occurred without evidence.

## 4. Consolidate Research target design and decision register

The existing Research design has accumulated revisions, supersession notes and experimental findings. Produce a readable authoritative target-design narrative that incorporates the currently accepted decisions. Preserve the earlier design revisions and spike evidence as historical records, either in their existing documents or in clearly linked archival documents. Do not require readers to reconcile multiple revisions to understand the target design.

Carry forward the accepted per-user, canonical-symbol Research identity, fiscal scheduling matrix, Earnings Anchor, resolved frequency, explicit-intent semantics, historical snapshots, EU jurisdiction, separate Worker, SQLite transactions, maintained counters, resource boundaries and isolated integration testing. Preserve the distinction between domain types and storage revision metadata.

Record TASK-048a as PASS (local feasibility) and TASK-048b as Done with CONDITIONAL verdict. Do not upgrade documented or unverified properties to experimental guarantees. Preserve the unresolved billing equivalence, dashboard exposure verification, per-object limit discrepancy, physical residency evidence, time-based bookmarks, undo, retention, and migration/rollout limitations.

Record O10b (date-only timezone policy) as open for TASK-050 and O13 (user identity boundary) as open for TASK-054. Carry forward the proposed generation-aware revision identity and recovery/idempotency implications for TASK-049 and TASK-056; distinguish proposed details from accepted requirements. Do not silently settle open decisions. Preserve all other decision IDs and their verified approval states, including O16 and O17.

## 5. Architecture Decision Records

Extract significant decisions into concise ADRs under docs/decisions/. Use stable IDs and an index. Choose granularity based on meaningful decisions rather than one ADR per task. Each ADR should contain:

- Title and status (Proposed, Accepted, Superseded, or Rejected).
- Context and architectural drivers.
- Decision and rationale.
- Alternatives actually considered and relevant trade-offs.
- Consequences, limitations and implementation status.
- Links to evidence and related decisions.

Candidate topics include SvelteKit/Svelte 5, Cloudflare Workers, KV for existing Valuation persistence, provider abstraction, Cloudflare Access, per-instance reactive Workspaces, SQLite-backed Durable Objects for Research, one object per user, EU jurisdiction, cross-script Worker integration, transactional revision/idempotency control, and application resource boundaries.

Do not fabricate historical alternatives or rationales. Mark missing evidence explicitly. Accepted future decisions may have ADRs even when not implemented, provided that distinction is clear. Avoid duplicating entire ADRs in ARCHITECTURE.md.

## 6. README.md and developer documentation

Make README.md a concise GitHub entry point. Explain the product first: management of savings plans for an existing equity portfolio using user-defined Target Prices, relative valuation distances and allocation of a savings amount. Explain that the Watchlist can also support individual investment decisions. Describe the implemented features and technology stack with brief rationale. Clearly label Research as under development until it is available.

Include a compact architecture overview, links to deeper documentation, getting-started instructions and verification commands. Move lengthy operational or development instructions to dedicated documents where useful, without losing necessary steps. Verify commands against package.json and configuration. Preserve existing accurate screenshots; do not fabricate new screenshots or expose personal portfolio data.

Create docs/development/agent-collaboration.md describing the actual collaboration model: human Product Owner defines requirements and approves decisions; architecture agent discusses design and writes tasks; implementation agent implements and verifies; completion reports are reviewed; feedback and follow-ups resolve defects; spikes validate assumptions; the human retains Git and production deployment control. Distinguish reported verification from independently reviewed evidence. Do not claim autonomous production deployment or independent code review where none occurred.

Keep CLAUDE.md focused on actionable agent working rules, not a duplicate architecture manual. Preserve existing security, scope, testing, Git and deployment constraints.

## 7. Roadmap and project-wide planning

Create docs/ROADMAP.md as the authoritative planning entry point. Include completed foundations, planned tasks, dependencies, open decisions, release gates and deferred ideas. Distinguish task ID from execution order. Do not create implementation tasks or mark them Done as part of this task.

Record the following planned execution order:

| Order | Task | Responsibility |
|---|---|---|
| 1 | 059 | Project Documentation Restructuring and Consolidation |
| 2 | 054 | User Identity Boundary Hardening (O13) |
| 3 | 049 | Transactional Research Persistence |
| 4 | 050 | Research Application Services, Validation and REST API (O10b) |
| 5 | 051 | Research Workspace and Detail Drawer |
| 6 | 052 | Responsive Research Overview |
| 7 | 053 | Research History Presentation |
| 8 | 055 | Research Security and Data Integrity Audit |
| 9 | 056 | Research Operational Readiness and Recovery Procedures |
| 10 | 057 | Architecture and Code Quality Review |
| 11 | 058 | Version 4.0.0 Release Readiness |

TASK-047, its follow-up, TASK-048, TASK-048a and TASK-048b are completed foundations. Preserve their actual verdicts. Future task scope is planning, not authorization to implement. TASK-054 is intentionally scheduled before TASK-049 despite its higher ID.

Carry forward the following requirements so they are not lost:

- 054: byte-safe user identity validation against actual KV key layouts; no truncation or normalization of existing identities; authentication and isolation regressions.
- 049: transaction integrity, revision identity including recovery generation considerations, separate create/edit retry identities, explicit retry guarantees, atomic counters and storage admission, keyset pagination and revision-bound cursors, EU-only namespace, typed cross-worker RPC and isolated workerd tests.
- 050: O10b, bounded 8 KiB Research write requests with real serialized payload tests, authoritative validation, minimal complete preview context without loading all history.
- 051: independent request generations and save lifecycle, stale read/write protection, explicit frequency clearing, correct draft ownership and preview.
- 052: responsive overview and distinct Loading, Unavailable and Not assessed states.
- 053: history pagination and history-changed indication.
- 055: security and data integrity audit, with separate remediation tasks for findings.
- 056: operational runbook, deployment ordering, compatibility and migration procedures, recovery generation renewal, monitoring, billing/dashboard verification and private storage exposure checks.
- 057: architecture and code quality review, including the deferred TASK-045 naming concerns where still relevant.
- 058: full regression verification, documentation and release readiness; production deployment remains a human-controlled action.

Record deferred ideas separately: concrete next review dates and due indicators, cross-watchlist Research overview, monitoring tags, historical review editing/deletion, Research export/import (proposal), earnings calendar, automated report retrieval and Research-dependent allocation. Do not commit these to version 4.0.0.

## 8. Permanent documentation maintenance policy

Add explicit rules to CLAUDE.md:

- ARCHITECTURE.md is the coherent current implemented architecture, not a task log.
- Update relevant existing sections in place when architecture changes. Do not append a new section solely because a task completed.
- A task that does not change architecture need not change ARCHITECTURE.md.
- Significant decisions belong in ADRs; update or supersede them when decisions change.
- Task-specific implementation details, test counts and completion evidence belong in task records or relevant audit reports.
- Accepted future design remains clearly separate from implemented architecture until realized.
- Maintain ROADMAP.md and the decision register when status, dependencies or decisions change.
- Keep operational instructions in their authoritative operational documents; distinguish proven procedures from proposed ones.
- Verify documentation against source and configuration; avoid duplicated authoritative rules and stale cross-references.
- Never infer Product Owner approval from a recommendation or a successful experiment.

Include this policy in the agent's completion checklist, without requiring gratuitous documentation edits for every task.

## 9. Verification and quality review

Perform a reader-oriented review from README.md through ARCHITECTURE.md without relying on task files. A new developer should understand the product, system context, responsibilities, key runtime flows, storage ownership, security boundaries and major trade-offs from those documents alone.

Check every newly introduced or changed internal link and anchor, including references affected by rewritten sections. Verify historical references remain intelligible and point to preserved evidence. Check diagrams, terminology, decision status and consistency across current architecture, target design, ADRs and roadmap. Search for stale claims and task-specific architecture appendices. Verify no secrets, tokens, private URLs or personal portfolio information were introduced.

Run the repository's applicable documentation checks and npm run lint. Run npm run test, npm run check and npm run build to confirm no regression; report actual results. E2E may be omitted with explicit justification if no application, test or runtime configuration changed. Do not install dependencies or modify scripts to make documentation checks pass without approval. Inspect git diff and git status to verify documentation-only scope.

## Non-goals

- No application, test, dependency, generated type or runtime configuration changes.
- No refactoring or new architecture decisions without approval.
- No implementation of TASK-054, TASK-049 or any later task.
- No production or temporary remote deployments, account changes or access to production data.
- No deletion of unique historical evidence or rewriting historical task outcomes.
- No staging, committing or pushing.

## Acceptance criteria

- README.md provides a clear product-first introduction and accurate project status.
- ARCHITECTURE.md is a cohesive, standalone, current-state architecture narrative, with major decisions explained and no chronological task-report structure.
- Current Research domain and future Research infrastructure are clearly distinguished.
- Significant decisions are traceable through indexed ADRs and a consistent decision register.
- Historical design revisions, audits, spike evidence and fixtures remain accessible.
- The Research target design is readable without reconstructing supersession chains.
- ROADMAP.md captures the agreed execution order, pending requirements, open decisions and release gates.
- Agent collaboration is accurately documented for human readers.
- CLAUDE.md contains enforceable ongoing documentation maintenance rules.
- Changed links and architecture claims have been verified; unresolved discrepancies are explicitly reported.
- Documentation-only scope is confirmed and applicable verification passes.

## Completion report

Report:

1. Initial documentation inventory and main problems found.
2. Final documentation structure and authoritative responsibilities.
3. Files created, rewritten, moved or removed, with reasons and preservation locations for historical material.
4. ARCHITECTURE.md before/after structure and size (informational, not a line-count target).
5. ADR index, decision status and unresolved conflicts.
6. How current architecture and future Research design are separated.
7. Roadmap and carry-forward requirements.
8. CLAUDE.md maintenance policy changes.
9. Source/configuration verification and link-check results.
10. Verification commands actually executed and their results.
11. Remaining limitations, assumptions and decisions requiring Product Owner review.
12. Confirmation of documentation-only changes, no deployment and no Git staging/commit/push.

Mark TASK-059 Done only after the acceptance criteria are met. Stop for Product Owner review. Do not begin TASK-054 or TASK-049 automatically.

## Completion record (2026-12-12)

Documentation-only. No application, test, dependency, generated-type or runtime-configuration file changed. Nothing was deployed, staged, committed or pushed.

- **Rewritten:** `ARCHITECTURE.md` (by responsibility; 2,994 → about 1,190 lines), `README.md` (product-first; 591 → about 120 lines), `CLAUDE.md` (authoritative document list, deployment rule, documentation maintenance policy, completion checklist step).
- **Created:** `docs/README.md`, `docs/ROADMAP.md`, `docs/decisions/` (index, Research decision register, ADR-001 – ADR-016), `docs/architecture/research-target-architecture.md`, `docs/development/development-guide.md`, `docs/development/agent-collaboration.md`, `docs/operations/deployment.md`, `docs/operations/diagnostics.md`.
- **Preserved:** the verbatim pre-task `ARCHITECTURE.md` at `docs/architecture/history/architecture-before-task-059.md`. Additive "historical/evidence record" banners were added to the Research design record, both spike reports, the frontend audit and the input-boundary audit; their contents are otherwise unchanged. No file was moved or deleted.
- **Link check:** 223 relative links and anchors in all new or changed documents resolve (temporary script outside the repository, removed afterwards).
- **Verification:** `npm run lint` passed; `npm run test` passed (48 files, 1,187 tests); `npm run check` passed (0 errors, 0 warnings); `npm run build` passed; `npm run test:e2e` passed (326 passed, 102 skipped by the suite's per-project desktop/mobile scoping, exit 0). E2E was not strictly required, because no application, test or runtime configuration changed.
- **Unresolved, for Product Owner review:** source-code comments still cite pre-TASK-059 `ARCHITECTURE.md` section numbers (comment-only fix, out of scope here); the specific TASK-045 naming concerns for TASK-057 are not recorded in the repository; "generation-aware revision identity" is recorded as a proposal only (no prior repository source); O10b and O13 remain open.
