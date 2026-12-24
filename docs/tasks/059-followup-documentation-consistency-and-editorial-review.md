# TASK-059 Follow-up — Documentation Consistency and Editorial Review

**Status:** Done  
**Prerequisite:** TASK-059 (Done)  
**Next task:** TASK-054 — User Identity Boundary Hardening (O13)

## 1. Objective

Perform a focused editorial and technical consistency review of the documentation consolidated by TASK-059. Preserve its information architecture and human-readable, responsibility-oriented structure. Correct misleading guarantees, reconcile cross-document inconsistencies, and capture outstanding work in the roadmap. Do not turn the architecture document back into a task log.

All documentation must be in English. Read CLAUDE.md, ARCHITECTURE.md, README.md, docs/ROADMAP.md, docs/architecture/research-target-architecture.md, docs/development/agent-collaboration.md, relevant ADRs and historical evidence before editing. Verify claims against actual source and configuration; distinguish observed behavior, accepted decisions, proposals and open questions.

## 2. Current architecture corrections

Review and correct the following findings in ARCHITECTURE.md, using section names rather than relying on numbering alone:

- **Quality priorities / reliability:** statements that missing data never produces fabricated numeric values conflict with the current dividend-yield fallback to zero. Describe the actual exception consistently, including partial-failure semantics and user-visible placeholders. Do not fix the product behavior here.
- **Symbol admission:** stock addition and Target Price use canonical normalization and grammar. Verify and document the legacy stock-removal DELETE exception (trim-only matching, retained to allow removal of historical noncanonical symbols). Correct the resource-boundary table accordingly; do not silently broaden existing validation.
- **Local authentication:** distinguish normal unauthenticated preview from the previously demonstrated authenticated local workerd experiments using synthetic signed JWTs and a temporary JWKS mock. Do not imply that authenticated local verification is impossible or that synthetic authentication is available in production.
- **Responsive presentation:** verify whether component-local Target Price drafts survive mutually exclusive Table/Card remounts. Describe only what is actually preserved; distinguish workspace state from local component state. Record any confirmed defect in the roadmap rather than changing code.
- **Security boundaries:** remove the absolute claim that every external input is bounded before repository access. O13 remains open; capacity checks require authoritative stored state. Distinguish transport, field, identity, resource and client-only UX boundaries. Do not imply that the 4 KiB JSON limit applies to bodyless DELETE requests.
- **Diagnostics privacy:** stock symbols can reveal user investment interests in context. Avoid categorical claims that they cannot constitute personal data or that logs contain no financial information. Describe actual allowlisted fields and limitations without making legal conclusions.
- **Scalability:** distinguish bounded stocks per Watchlist and bounded fields from unbounded aggregate resources (verify Watchlist count and retained Target Price count). Do not claim a complete per-user storage cap. Describe provider calls accurately, including USD-only/no-FX cases.
- **Allocation remainder:** verify the rounding-down bound; do not promise only a few Euros for large Watchlists. Preserve the existing formula and semantics.
- **Sorting:** reconcile claims about sorting every data column with the actual supported sort keys (including whether Savings Amount is sortable).

Search the entire current documentation for equivalent contradictory claims and correct them at their authoritative home. Keep domain formulas, actual API contracts and known limitations accurate. Avoid unnecessary new documents or a second structural rewrite.

## 3. Research target architecture

Update docs/architecture/research-target-architecture.md and relevant decision records consistently:

1. Replace the proposed estimated storage admission formula (databaseSize + delta + overhead + slack) with the recommended actual post-mutation databaseSize check inside transactionSync, before commit, for appends and logically growing edits. Include all writes, counters, summaries and retry metadata in the transaction. A budget rejection after writes must throw a private sentinel caught outside the transaction. Preserve the approved 500,000,000-byte budget, 1 GB conservative planning ceiling and allowance for logically neutral/reducing corrections. Distinguish logical UTF-8 size from physical page allocation. Any pre-check is optional, not a substitute for actual measurement. Record the precise mechanism as proposed for TASK-049 unless already explicitly approved; do not claim implementation.
2. Clarify that asynchronous RPC workflows can interleave; correctness relies on atomic read-check-write within transactionSync, not blanket serialization of whole requests. Async hashing/validation happens before the transaction; authoritative revision/capacity checks happen inside it.
3. Clarify that the measured four reads/five writes are specific to the counter experiment, not the complete production append. Require TASK-049 to measure actual repository operations at representative history sizes, including history, indexes, summaries and retry metadata. Keep billing equivalence unverified.
4. Keep generation-aware revision identity as Proposed under ADR-015. Distinguish storage generation, mutation revision, review revision, cursor and retry identity. Carry forward PITR rollback/reuse of revisions and loss of post-bookmark retry keys. Generation renewal must be an explicit recovery procedure; storing it in restored SQLite alone does not solve the problem. Finalize in TASK-049/056, not here.
5. Retain the tested idFromName(userId) approach as the baseline for TASK-049, with EU-only production namespace and no fallback. A keyed hash is an unapproved alternative, not a requirement; document its secret lifecycle, rotation and identity migration costs if retained. Do not introduce new secrets or change identity derivation.
6. Correct any implication that all accepted target components are already implemented or that all spike gates passed. Preserve the CONDITIONAL verdict, cleanup and residual limitations. Clarify that the remote spike used the existing Free account and temporary Workers, not a separate temporary account, if confirmed by evidence.
7. Preserve O10b and O13 as open. Keep ADR-015 Proposed. Do not infer approval of other implementation mechanisms from successful experiments.

## 4. CLAUDE.md maintenance rules

Clarify the architecture rules consistently wherever repeated:

- Business rules remain server-authoritative. Pure dependency-free domain functions may be shared for client validation and non-authoritative previews. The server independently validates and calculates authoritative results. Never duplicate rules across environments. Existing investment calculations remain server-only; this is not permission to move them into the browser.
- Prefer stable ADR identifiers or named architecture sections over mutable section numbers in new or updated code comments. Existing stale source comments are deferred to TASK-057; do not edit source in this task.
- Preserve the existing documentation maintenance policy, explicit approval requirements, Git restrictions and remote-resource restrictions.
- Distinguish technical task completion from subsequent Product Owner acceptance. A Done task is not automatic authorization for the next task or deployment.

## 5. README.md editorial review

Keep the README concise and product-first. Move the agent-assisted engineering section immediately after Architecture at a glance. Reconcile missing-data and server-owned business logic statements with actual behavior and the clarified shared-domain policy. Verify sorting and allocation descriptions against code. Keep Research clearly labelled as under development.

Plan two genuine application screenshots (desktop Valuation table and mobile Stock Cards) after Features. If suitable existing, non-sensitive screenshots are available, use them with descriptive alt text and verified relative paths. Otherwise record screenshot capture and visual review in TASK-058; do not add broken image links, fabricated screenshots or expose real user data. Research screenshots belong to release readiness after implementation. No production access or deployment is authorized.

## 6. Agent collaboration documentation

Update docs/development/agent-collaboration.md:

- Correct the workflow diagram and prose: implementation agent implements, verifies, marks Done when criteria pass and reports; subsequent human/architecture-agent review may accept the result or request a follow-up. Human controls commits and deployment. Distinguish technical completion from acceptance.
- Add concise, evidence-based case studies: TASK-041–044 (responsibility audit and incremental frontend refactoring); TASK-037–039 (input-boundary audit and hardening); TASK-047–048b (KV proposal, lost-update finding, Durable Object alternative, local/remote experiments, PO decision, residual limitations).
- Link to existing records. Preserve the distinction between agent-reported checks, reproducible tests, direct human observations and independent review. Do not invent independent verification, alternatives, approvals or claims of code quality. Clarify that repeatable commands do not guarantee deterministic outcomes where documented flakes exist.

## 7. Roadmap consolidation

Update docs/ROADMAP.md in place. Keep task IDs separate from execution order and planning separate from authorization.

- Record this follow-up as completed when verified, before TASK-054.
- Add TASK-060 — Dividend Yield Availability Semantics, as Proposed planning scope, after TASK-053 and before TASK-055. Investigate provider semantics and conversion of missing/invalid values to zero; distinguish genuine zero from unavailable values throughout domain, DTO, UI and tests. Do not implement now.
- TASK-049: carry forward the proposed actual transactional storage-size check, complete repository resource measurements, generation-aware revision considerations and the identity baseline above.
- TASK-050: retain O10b, byte-boundary tests and complete preview context requirements.
- TASK-057: add stale architecture references in source comments, symbol error-code consistency review, and naming review of watchlistShell.ts, watchlistPresentation.ts and StockPresentation.svelte. Renames/API changes are not preapproved; evaluate benefits and compatibility.
- TASK-058: genuine desktop/mobile and Research screenshots, visual rendering review of Mermaid diagrams, final documentation consistency and release checks.
- Add Valuation Persistence Consistency (concurrent KV lost updates) and Valuation Data Backup and Export (Watchlists and Target Prices) as deferred ideas, not 4.0.0 blockers.
- Verify the repository version against package.json and available local release/tag evidence. Distinguish repository version, GitHub release version and deployed version. The previously discussed 3.2.2 release is not proof of package metadata or deployment. If external release evidence is unavailable, state that explicitly; do not change package.json or contact production.
- Record any additional confirmed findings with evidence and proposed ownership, without expanding implementation scope.

Execution order remains: 059 (Done), 059 follow-up, 054, 049, 050, 051, 052, 053, proposed 060, 055, 056, 057, 058. TASK-049 still requires explicit release.

## 8. Non-goals and constraints

- Documentation only. No application, test, dependency, generated type, package metadata or runtime configuration changes.
- No new architecture decisions, approval-state changes without explicit evidence, or product fixes.
- No further broad documentation restructuring. No task-specific completion sections in ARCHITECTURE.md.
- Preserve historical documents and evidence; do not rewrite old findings.
- No remote resource changes, production access, deployment, staging, commits or pushes.
- Do not begin TASK-054 or TASK-049.

## 9. Acceptance criteria

1. All findings in sections 2–7 are addressed or explicitly reported as unverified, with reasons and source references.
2. Current architecture accurately describes implemented behavior and limitations without contradictory guarantees.
3. Research target design preserves accepted decisions, labels proposed mechanisms and open decisions, and reflects actual spike evidence.
4. CLAUDE.md consistently distinguishes server authority from shared pure functions and technical completion from acceptance.
5. README remains concise, with accurate product claims and a clear agent-collaboration entry point.
6. Collaboration case studies are traceable and the workflow matches actual practice.
7. Roadmap captures all carry-forward requirements, proposed TASK-060 and deferred topics without implying authorization.
8. Changed relative links and anchors resolve; Mermaid syntax is checked and rendering verified if existing tooling permits. Otherwise report the visual-verification limitation and retain the TASK-058 gate.
9. No application or infrastructure changes; original TASK-059 remains Done.

## 10. Verification

Review git diff and git status (read-only). Verify changed claims against source/configuration and historical evidence. Check links and anchors in all affected documents, including references to archived architecture. Run npm run lint, npm run test, npm run check and npm run build. E2E is not required for documentation-only changes; report whether it was run. Do not install dependencies merely to render diagrams. Report any failed or omitted checks accurately.

## 11. Completion report

Report files changed, a finding-by-finding resolution matrix, source evidence, decisions left Proposed/Open, roadmap changes, screenshot/diagram status, version verification, link checks, actual command results and any deviations or unresolved issues. Confirm no code/configuration changes, remote actions or Git writes. Mark this follow-up Done only when its acceptance criteria are met; update the roadmap accordingly. Stop for Product Owner review before the next task.

## Completion record (2026-12-12)

Documentation-only. No application, test, dependency, generated-type, package-metadata or
runtime-configuration file changed. No remote action, staging, commit or push.

- **Changed:** `ARCHITECTURE.md`, `README.md`, `CLAUDE.md`, `docs/ROADMAP.md`,
  `docs/architecture/research-target-architecture.md`, `docs/development/agent-collaboration.md`,
  `docs/development/development-guide.md`, `docs/decisions/README.md`, ADR-003, ADR-005, ADR-006,
  ADR-008, ADR-009, ADR-010, ADR-011, ADR-013, ADR-014, ADR-015, ADR-016.
- **Verified against source:** dividend-yield fallback (`dividendYield.ts`), trim-only stock removal
  (`WatchlistService.removeSymbol`, removal route), Target Price draft state (`TargetPriceCell.svelte`,
  `StockPresentation.svelte`, `tests/e2e/stock-cards.spec.ts`), sortable columns
  (`sortableStockColumns.ts`), unbounded Watchlist creation, provider-call conditions
  (`WatchlistQueryService`, `FrankfurterAdapter`), diagnostic fields (`DiagnosticLogger`, adapters),
  JWT unit tests, version tags (`git tag`, `package.json`).
- **Reported, not verifiable from the repository:** the earlier authenticated local `workerd` runs
  with synthetic JWTs and a JWKS mock (documented as reported, not recorded); GitHub release state
  (not checked).
- **Link check:** 256 relative links and anchors resolve. Mermaid diagrams were reviewed by hand
  only (no renderer available locally); visual review remains a TASK-058 gate.
- **Verification:** `npm run lint` passed; `npm run test` passed (48 files, 1,187 tests);
  `npm run check` passed (0 errors, 0 warnings); `npm run build` passed. E2E not run
  (documentation-only).
- **Still Open/Proposed:** O10b, O13 (open); ADR-015 (proposed); storage-budget mechanism, keyed-hash
  identity alternative and TASK-060 (proposed).
