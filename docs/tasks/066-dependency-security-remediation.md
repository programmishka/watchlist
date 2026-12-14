# TASK-066 - Dependency Security Remediation

**Status:** Ready  
**Prerequisite:** TASK-064 revised Phase A implemented; first PR CI run completed with the expected Dependency Audit failure.  
**Branch:** Existing TASK-064 feature branch and pull request into `develop`.

## 1. Objective

Resolve known high and critical npm dependency vulnerabilities with the smallest maintainable set of compatible dependency changes. Restore a passing `npm audit --audit-level=high` without weakening the existing CI or security gates.

Prefer standard npm tooling and upstream fixes over custom infrastructure, forks or workarounds. Preserve application behaviour and the existing architecture.

## 2. Baseline

The first remote TASK-064 run passed Static Analysis, Unit Tests, Storage Integration, Browser Tests, Build Verification and Dependency Review. Dependency Audit and CI Gate failed as expected. The Product Owner supplied CI screenshots showing 36 npm-reported vulnerabilities: 1 low, 19 moderate, 14 high and 2 critical.

The earlier local investigation identified 27 distinct high/critical advisories. These are different counting units; do not assume the counts are directly comparable. Re-establish the current baseline from the actual lockfile and registry before making changes.

Known affected packages include `cross-spawn`, `proxy-addr`, `@sveltejs/kit`, `body-parser`, `brace-expansion`, `devalue`, `sharp`, `source-map-js`, `undici`, `vite` and `ws`. This is not an exhaustive inventory.

## 3. Establish the baseline

- Inspect Git status and confirm the TASK-064 changes are present. Preserve all unrelated changes.
- Use the CI Node/npm environment where practical; record actual versions.
- Run `npm audit --json`, `npm audit --audit-level=high` and, for comparison, `npm audit --omit=dev`.
- Identify advisory IDs, affected versions, dependency paths and available patched versions using standard npm commands (`npm explain`, `npm ls`, `npm view`) and upstream advisories/release notes.
- Distinguish direct/transitive dependencies, individual advisories and npm package-level vulnerability counts. Include development/build dependencies; dev-only classification is not evidence that code is absent from the deployed bundle.
- Review relevant open Dependabot PRs using public read-only information if available. Do not merge, close, approve or modify them. Report overlaps and any inaccessible information.

## 4. Remediation sequence

### 4.1 Compatible updates

Run `npm audit fix --dry-run` and inspect the proposed changes. Apply compatible fixes in a controlled manner, using standard `npm audit fix` or targeted npm updates as appropriate. Inspect manifest and lockfile diffs after each logical group. Reject unrelated version churn and unexpected dependency additions.

### 4.2 Targeted dependency updates

Investigate the smallest supported patched versions of SvelteKit, its Cloudflare adapter, Vite, Wrangler, `@cloudflare/vitest-plugin` and `yahoo-finance2` as required by the remaining findings.

The earlier investigation suggested `@cloudflare/vitest-plugin` 1.10.2 to 1.11.3 and `yahoo-finance2` 4.0.6 as candidates. These are hypotheses, not mandatory targets or verified current fixes. Check actual availability, advisories, peer dependencies, engine requirements and release notes. Preserve exact pins where the project intentionally uses them.

For Cloudflare tooling, preserve the two-Worker topology, cross-script RPC, SQLite transactions, generated binding types, compatibility date, EU jurisdiction and ordered deployment contract. Do not change runtime configuration merely to accommodate an upgrade. If a necessary update requires a material migration, stop and request approval.

### 4.3 Remaining findings

Re-run the full dependency audit after each meaningful update group. Investigate remaining high/critical advisories individually.

For the Yahoo Finance / MCP SDK / Express chain, verify the installed dependency paths and whether the affected code is included in the actual Worker bundle or reachable during runtime, build or tooling execution. Earlier local inspection suggested this chain is absent from the Worker; verify rather than assume. Check that the existing market-data provider behaviour is preserved. Do not replace the provider or introduce a new adapter solely to obtain a green audit without approval.

Prefer supported upstream updates. A narrowly scoped npm override is a last resort and requires explicit Product Owner approval, with evidence of compatibility and a removal plan. Do not use `npm audit fix --force`, blanket overrides, patched forks, audit suppression or severity downgrades.

If no compatible fix exists, report the exact remaining advisory, affected dependency path, exposure, attempted remedies and available alternatives. Do not implement an exception mechanism or accept risk on behalf of the Product Owner. Keep the audit gate red and report the blocker.

Low/moderate findings may be resolved incidentally by compatible updates; do not expand scope into unrelated upgrades. Record remaining findings.

## 5. Scope and simplicity

Expected changes are primarily `package.json` and `package-lock.json`, plus concise updates to existing documentation and this task record. Minimal compatibility changes to existing configuration or code are permitted only when necessary and justified by the dependency updates; test any such change. Seek approval for major upgrades with breaking changes, architectural changes or substantial migration work.

No new CI scripts, audit framework, exception register, security workflow or separate documentation guide. Do not modify the audit threshold, Dependency Review, CodeQL setup, CI Gate, Playwright retry policy or TASK-062 HMR fix. Do not change application features, API contracts, persistence schema, scheduling, allocation formulas, authentication policy or production deployment configuration.

Historical secret-scan findings and the provenance of the Access UUID remain separate open issues; do not silently suppress or resolve them in this dependency task.

## 6. Verification

Follow the CI-backed verification policy in `CLAUDE.md`. Dependency updates have cross-cutting risk, so the following local checks are explicitly required:

- `npm ci` from the final lockfile, preferably in a clean isolated checkout/copy without credentials; verify that installation does not modify the lockfile.
- `npm audit --audit-level=high` and final audit JSON; compare before/after counts and advisory IDs.
- `npm run gen`, `npm run check`, `npm run lint`, `npm run build`.
- `npm run test:coverage` once (covers the complete unit suite); compare coverage and test counts without imposing new thresholds.
- `npm run test:integration` once, including real workerd/SQLite and cross-script RPC tests, particularly concurrency, revision/retry, rollback and isolation invariants.
- Targeted E2E tests for affected framework/provider workflows, including Watchlist loading, Target Price, allocation, Research review/history and responsive presentation as relevant. Use the existing test fixtures and synthetic data.
- Where Cloudflare tooling changes, verify local dev/preview startup and shutdown, generated types and cross-worker connectivity using existing procedures. No remote deployment or production access.

The full E2E regression suite is delegated to GitHub CI unless a specific local reproduction requires it. Do not repeat successful full suites. Do not weaken assertions, change timeouts, increase retries or remove coverage. Report intermittent failures with evidence and uncertainty.

Check the built Worker for relevant dependency changes and record any limitations of the inspection. Do not claim that absence from a bundle proves absence of all security risk.

## 7. Documentation

Update existing documents only where facts or responsibilities change:

- TASK-066 record: concise before/after advisory counts, affected packages and selected versions, reasons for changes, verification results and remaining blockers.
- TASK-064 revised record: first remote run evidence and remediation status; preserve the historical failed audit.
- `docs/ROADMAP.md`: TASK-066 progress and TASK-064 commissioning dependency.
- Existing architecture/development documentation or ADRs only if an actual documented dependency, constraint or decision changes.

Do not turn ARCHITECTURE.md into a task log. No new standalone security report is required.

## 8. Acceptance criteria

1. All high/critical npm findings are resolved and `npm audit --audit-level=high` exits 0, or remaining blockers are explicitly reported for Product Owner decision. A blocked audit is not successful remediation.
2. Dependency changes are minimal, justified and reproducible with `npm ci`.
3. Required local verification passes; any unresolved failures are disclosed.
4. Existing application behaviour, storage guarantees and CI/security policy remain intact.
5. No new custom infrastructure or unapproved exceptions.
6. The existing TASK-064 PR passes all applicable CI jobs after the Product Owner pushes the remediation commit. Dependency Review must also pass; do not bypass it.
7. Product Owner acceptance remains separate from local technical completion.

Mark TASK-066 Done for local technical completion only when the remediation objective and local checks are satisfied. If unresolved high/critical findings prevent success, leave it Ready and report the blocker. Remote CI and acceptance must be recorded separately.

## 9. Handoff and next steps

Provide a concise completion report with the dependency diff, before/after audit summary, remaining low/moderate findings, local checks and pending CI checks. Identify overlapping Dependabot PRs for the Product Owner to review after merge.

The Product Owner will review, commit and push to the existing TASK-064 branch. Do not stage, commit, push, merge, change GitHub settings, trigger remote workflows or deploy. Do not access production data or credentials.

After a successful PR run and Product Owner merge, verify the post-merge CI on `develop`. TASK-064 Phase B (branch protection and native security commissioning) remains a separate Product Owner-controlled step. Do not activate branch protection or start TASK-060 as part of this task.
