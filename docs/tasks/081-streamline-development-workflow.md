# TASK-081 — Streamline Development Workflow

**Status:** Done (local technical completion, 2026-12-27; Product Owner acceptance pending)  
**Priority:** High  
**Suggested branch:** `feature/081-streamline-development-workflow`  
**Prerequisite:** TASK-065 (Done; first automated delivery pending)  
**Target:** Before TASK-080 / release 4.1.0

## 1. Objective

Reduce the Product Owner's routine involvement in technical implementation, verification and delivery. The Product Owner defines requirements, makes material product and risk decisions, reviews user-facing behaviour where useful, and authorizes releases through the reviewed merge to `main`.

Release 4.0.0 required extensive manual browser, Cloudflare and operational checks because it introduced a new persistence architecture. That exceptional verification must not become the default for ordinary changes. TASK-065 now provides automated delivery and document-level production verification.

Prefer the simplest maintainable implementation that satisfies actual requirements and preserves necessary safety guarantees. Do not build generalized mechanisms for hypothetical future requirements.

## 2. Scope and deliverables

Review the current `CLAUDE.md`, development guide, task conventions, ROADMAP and operational runbooks for conflicting or redundant requirements. Update the existing guidance in place; do not introduce a new process framework, approval system, task generator or CI workflow.

- Make `CLAUDE.md` concise and actionable, with links to detailed guidance rather than duplicated rules.
- Define the lightweight task, review, verification and reporting conventions below in the existing development guide or appropriate existing location.
- Align the ROADMAP and task record with the new conventions.
- Preserve historical task records and accepted architecture decisions. Explicitly identify any superseded procedural rule; do not silently override security or operational safeguards.

## 3. Default development workflow

1. Product Owner approves a task marked Ready, including its scope and acceptance criteria.
2. Claude Code implements the task on its designated branch, makes routine technical decisions independently, runs relevant automated tests and updates affected documentation.
3. Claude Code reports the outcome, material deviations, limitations and any decisions still required. The Product Owner reviews the feature where appropriate and integrates the PR through the existing Git workflow.
4. A reviewed release PR merged to `main` authorizes routine automated delivery under TASK-065. No additional routine deployment approval is required.
5. Automated production verification and release publication follow. A short Research availability check remains manual after each delivery under the current runbook; do not expand it into a technical checklist. Report failures and escalate only when necessary.

Preserve existing Git permissions, branch protection, CI gates and rules on staging, committing, pushing and merging unless the Product Owner explicitly changes them. A Ready task authorizes implementation within its scope, not unrestricted external operations.

## 4. Proportionate task specifications

For ordinary changes, use a short specification containing objective, requirements, relevant constraints, acceptance criteria and out-of-scope items only where useful. Avoid mandatory long templates, exhaustive hypothetical scenarios and duplicated architectural descriptions.

For complex or high-risk changes, add only the design, compatibility, security, migration or operational details needed to implement and review safely. Reference existing authoritative documentation instead of copying it.

Keep Draft, Ready and Done conventions consistent with the repository. Do not equate local completion with remote verification or Product Owner acceptance; record pending evidence explicitly when relevant.

## 5. Risk-based execution and approvals

| Change type | Default approach |
| --- | --- |
| Standard: UI, presentation, isolated business logic, ordinary bug fixes | One Ready-task authorization; focused automated verification; routine PR and delivery. |
| Elevated: persistence/schema, authentication, security, infrastructure, CI/CD | Targeted compatibility/security tests and independent review where warranted; additional staging or backup only when justified by actual risk and existing release rules. |
| Critical: destructive migration, production restore, PITR, data deletion, credential or access changes | Explicit authorization and applicable operational runbook; no automatic destructive operations. |

Claude Code should resolve routine implementation choices without asking for approval. Escalate material product ambiguity, scope expansion, new dependencies with meaningful trade-offs, security/privacy risks, data-loss risks, unexpected failures that cannot be safely resolved within scope, and consequential external operations requiring authorization.

Consolidate genuinely necessary questions and approvals. Do not require the Product Owner to choose between equivalent implementation details or perform technical tests that can be automated safely. Do not use this task to bypass existing recovery freezes, backup requirements, credential boundaries or production restrictions.

## 6. Simplicity and independent review

Before adding an abstraction, dependency, script or infrastructure component, check whether existing code or native platform functionality is sufficient. Prefer straightforward code and reuse; avoid speculative extensibility, custom parsers, generalized orchestration and duplicate sources of truth without demonstrated need.

Review depth must match risk. Small changes need focused self-review; substantial architecture, persistence, authentication, security, CI/CD or complex refactoring changes warrant an independent review when practical. The Product Owner may request one at any time. Claude Code should provide a concise diff summary and relevant files for review, not require a separate formal review for every task.

Review findings should distinguish correctness/security defects, concrete simplifications, acceptable trade-offs and deferred improvements. Fix material defects and justified complexity; avoid repeated broad review cycles once the agreed scope is satisfied. Do not suppress legitimate findings or weaken tests to achieve simplicity.

## 7. Verification and documentation

- Run focused automated regression tests and applicable static checks locally; rely on the existing full CI suite for integration gates. Broaden local testing when shared infrastructure or cross-cutting behaviour changes justify it.
- Prefer deterministic tests, mocks and local integration tests over live provider calls or manual browser scripts. Use remote tests only for evidence that cannot reasonably be obtained locally and matters to the change.
- Do not repeat TASK-056 or TASK-058 verification for unrelated changes. Preserve their accepted limitations and residual risks.
- Update architecture, operational and user documentation only where the change makes existing statements inaccurate or introduces information needed for maintenance or use.
- Keep task records concise; preserve significant decisions, actual test evidence, deviations and unresolved risks. Do not duplicate entire logs, checklists or implementation reports across documents.
- Never present unavailable or untested evidence as a pass. Do not weaken existing CI, security, persistence or recovery guarantees.

## 8. Completion report convention

Use a short report by default:

- **Outcome:** what changed and why.
- **Verification:** relevant checks passed, failed or not run.
- **Decisions/limitations:** material deviations, risks or blockers only.
- **Next step:** what the Product Owner actually needs to do, if anything.

Avoid repeating the specification, listing every file or test case, or providing multiple alternative workflows unless a real decision is needed. Expand the report only when the complexity or risk warrants it.

## 9. Acceptance criteria

- [x] Existing development guidance is simplified and internally consistent; superseded procedural requirements are identified.
- [x] Ready-task authorization, escalation boundaries and risk-based verification are clear.
- [x] Ordinary features do not require routine manual technical validation or repeated approvals.
- [x] Independent review and anti-overengineering principles are documented without creating a mandatory review bureaucracy.
- [x] Existing Git/CI protections, production authorization boundaries, recovery safeguards and accepted residual risks remain intact.
- [x] TASK-065 delivery behaviour and its limitations are represented accurately, including the pending first automated deployment and manual Research availability check.
- [x] TASK-080 can proceed using the streamlined conventions without a new process setup phase.
- [x] Relevant documentation links and applicable lint/diff checks pass; any unavailable checks are reported.

## 10. Out of scope

Application feature implementation, changes to delivery scripts or CI, new infrastructure, credential provisioning, production access, deployment, backup/restore operations, and resolution of deferred technical risks. Do not rewrite historical records or start TASK-080 as part of this task.

## 11. Execution and handover

Implement this as a small documentation-only task. Inspect the existing rules before editing and prefer removing redundancy over adding text. No remote operations or application tests are required solely for documentation changes; run applicable documentation checks. Leave changes for the usual Product Owner review and Git integration. Report concise results and any material conflicts that could not be resolved within scope.

## 12. Implementation record (2026-12-27)

**Changes.**

- `CLAUDE.md` rewritten as a concise rule file (about 2,900 → 1,760 words). It keeps every binding rule
  and links to the development guide for details instead of repeating them (CI properties, browser
  tests, generated files, the documentation-home table now in `docs/README.md`). The anchors
  `#verification-policy`, `#task-status` and `#documentation-maintenance-policy` are unchanged.
- Development guide, section *Development and pull request workflow* (same anchor), now holds the
  conventions of §3–§8: default workflow including release and delivery, task specifications,
  risk-based execution, escalation, simplicity and review, completion report.
- `agent-collaboration.md`: roles (release authorization by merge, the *Production Delivery*
  workflow), workflow diagram, evidence table (automated smoke tests, independent review) aligned.
- `docs/README.md`, ROADMAP (TASK-081 row and diagram node before TASK-080, verification-policy note)
  aligned. Stale "not yet verified" statements on the `main` CI triggers and ruleset merges corrected
  in the development guide and the ROADMAP 063/064 rows, from the TASK-058 §22.1 evidence (PR #38 and
  post-merge `main` CI successful).

**Superseded procedural rules.**

| Previous rule | Now |
| --- | --- |
| Long task structure with test scenarios, verification commands and report requirements (`agent-collaboration.md` step 3) | Proportionate specifications (development guide, *Task specifications*) |
| Report listing every change, command and check (`CLAUDE.md` *Task Completion* step 7, collaboration step 4) | Short report: Outcome, Verification, Decisions/limitations, Next step |
| "Production deployment (Product Owner, manual, when chosen)" (collaboration diagram) | Already superseded by ADR-018; documentation corrected, no rule changed |
| `check`, `lint`, `build` before every completion | Required for code changes; documentation-only changes check links and `git diff --check` (and `lint` for formatted files). CI still runs everything on every PR |
| TASK-062 exemption from the execution limits | Removed as obsolete (TASK-062 `Done`) |
| "No independent code review is recorded" | Risk-based independent review where practical, recorded only where performed |

**Unchanged safeguards.** Git rules, CI workflow properties and branch protection, the production and
remote-resource restrictions, the recovery freeze, the backup gate, credential boundaries, Access
Secret handling, the completion-state distinction and every accepted residual risk. The manual
Research availability check after each delivery stays as the runbook describes it.

**Verification (local).** Link and anchor check of every relative link in the changed files and in
the files linking to `CLAUDE.md` anchors (throwaway script outside the repository, removed; 0 broken;
a negative control detected a missing anchor); `git diff --check` reports only the intentional
Markdown hard line break on this record's status line (the header convention of the specification);
`npm run lint` passed. No
application tests, `check` or `build` (documentation only, §11). Mermaid diagrams not rendered
locally. GitHub CI: pending the Product Owner's PR.

## 13. Final refinement: clean code and living documentation (2026-12-27)

Requested by the Product Owner within this task.

- `CLAUDE.md`: new *Clean Code* section (self-documenting code, purposeful comments, no task
  references, chronology or commented-out code, behaviour-named tests; also for scripts,
  configuration and workflows), replacing the comment-reference rule and its blanket TASK-057
  deferral; the cleanup is opportunistic. The *Documentation Maintenance Policy* gained the
  living-documentation rules and the split between current documents and records. Agents read only
  task-relevant documentation. "Never remove test coverage" became "preserve meaningful behavioural
  coverage; obsolete, redundant or implementation-specific tests may be removed or replaced when
  justified".
- Research target design: status header and the two documentation maps now state that Research is
  implemented and in production, with `ARCHITECTURE.md` taking precedence.
- The task-history wording added earlier by this task to the development guide and
  `agent-collaboration.md` was rewritten as current descriptions; the development guide's
  *Conventions* links to the Clean Code rules. No source code and no other documentation was
  changed.

Verification: link and anchor check of the changed files (0 broken; negative control detected),
`git diff --check` clean, `npm run lint` passed.
