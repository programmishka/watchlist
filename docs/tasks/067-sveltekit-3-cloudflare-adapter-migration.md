# TASK-067 – SvelteKit 3 and Cloudflare Adapter Migration

**Status:** Ready (Phase A only)  
**Dependencies:** TASK-064 Phase A, TASK-066 partial remediation  
**Decision:** D-066  
**Branch:** Existing TASK-064 feature branch; existing PR #14 into `develop`.

## 1. Objective

Resolve the remaining high-severity dependency advisory GHSA-3r8g-jcqq-3p5j through a controlled SvelteKit and Cloudflare adapter migration, without weakening the security gate or changing product behaviour. Prefer native platform capabilities and the smallest maintainable solution.

Phase A is authorized by this specification. Phase B requires explicit Product Owner approval of the migration plan. Do not implement the migration during Phase A.

## 2. Starting point

TASK-066 reports 26 of 27 high/critical advisories remediated, with no critical advisories remaining. The remaining advisory concerns remote-function form parsing. The application reportedly does not use remote functions. This is not an approved security exception.

Reported current versions: SvelteKit 2.70.4, adapter-cloudflare 7.2.10, Vite 8.2.4, Wrangler 4.172.1, and exactly pinned @cloudflare/vitest-plugin 1.11.1. Verify installed and declared versions from the actual tree. The reported first fixed SvelteKit version is 3.1.1; Dependabot PR #12 proposes 3.5.3. Neither is an approved target version yet.

Verify the working tree and the TASK-066 changes before starting. Do not discard unrelated changes. The Product Owner manages Git operations.

## 3. Phase A – Evidence and migration analysis

- Reproduce the current audit using `npm audit --audit-level=high` and inspect the JSON report. Distinguish affected packages from distinct advisories. Verify the advisory, affected ranges, fixed releases and any newly published compatible fixes against official sources. If a safe 2.x fix exists, report it as the preferred alternative rather than migrating unnecessarily.
- Read official SvelteKit, adapter-cloudflare, Svelte, Vite and Wrangler migration/release documentation for the actual candidate versions. Verify peer dependencies, Node 24.24.0 compatibility, and the pinned integration-test runtime. Do not assume the reported removal of `event.platform` or other breaking changes is accurate without checking the relevant releases.
- Inspect Dependabot PR #12 and overlapping dependency updates using public read-only information where available. Do not merge or modify PRs.
- Inventory actual usages of platform bindings, hooks, authentication, composition roots, generated types, `$lib` aliases, cookies, error handling, form actions, route handlers, SSR/hydration, build output and local runtime configuration. Identify affected files and distinguish mandatory changes from unrelated cleanup.
- Verify whether remote functions are enabled or reachable, and distinguish source inspection, bundle evidence and runtime evidence. Do not infer safety solely from absence of an import.
- Evaluate the official replacement for platform bindings, if required, including request isolation, SSR safety, fail-closed behaviour, cross-script Durable Object RPC, local development and preview. No module-level mutable per-user state or production credential fallback.
- Inspect compatibility of the generated Worker entrypoint, both Wrangler configurations, `npm run gen`, the supervisor and ordered deployment script. Verify whether the adapter overwrites or changes the entrypoint. Preserve the separate storage Worker.
- If needed, perform bounded experiments in a disposable local copy using synthetic data only. Do not modify the main application tree or its local storage. Do not deploy or create remote resources. Report experiment commands, versions and limitations.

## 4. Phase A deliverable and approval gate

Add a concise migration analysis to this task record, not a separate large guide. Include:

1. Verified advisory and compatible alternatives.
2. Recommended exact resolved target versions and rationale.
3. Breaking-change matrix: actual usage, impact, required modification, verification.
4. Expected file changes and a minimal migration sequence.
5. Risks to authentication, persistence, RPC, build and deployment; rollback strategy and unverified assumptions.
6. Whether the migration can preserve all invariants below.
7. Verdict: feasible, conditional or blocked, with explicit decisions needed from the Product Owner.

Stop after Phase A. Keep status Ready. No production dependency, application, CI or runtime configuration changes in the working tree during this phase. Do not begin Phase B until approved.

## 5. Architecture invariants (both phases)

- Preserve the two separate Cloudflare Workers, private Research storage Worker and ordered fail-fast deployment (storage first, app second).
- Preserve one SQLite-backed Durable Object per authenticated user, EU jurisdiction and existing object identity. No data migration, reset, schema change or jurisdiction change.
- Preserve KV namespaces, key layouts, user identity validation and existing data.
- Preserve Cloudflare Access JWT verification, authorization, user isolation, fail-closed behaviour and all request limits.
- Preserve all REST contracts, status/error semantics, Research scheduling, revisions, retry keys, pagination and investment allocation formulas.
- Preserve Valuation and Research UI, responsive breakpoints, draft handling and existing workflows.
- Preserve local dev/preview behaviour, synthetic test authentication, generated binding types and real workerd/SQLite integration coverage.
- Preserve CI checks, `failOnFlakyTests`, retries and the TASK-062 HMR fix. No audit exceptions, severity reductions, `continue-on-error` or weakened assertions.

## 6. Phase B – Implementation (approval required)

Implement only the approved migration plan. Update dependencies and lockfile using standard npm commands; avoid `npm audit fix --force`, blanket upgrades and overrides. Prefer the smallest compatible secure release set, not automatically the latest major of every dependency. Keep related framework and adapter versions compatible. Review all lockfile changes and verify no new high/critical advisories.

Use the official binding-access mechanism appropriate to the selected adapter version. Preserve typed dependency injection and request-scoped identity. Do not add a compatibility framework or custom infrastructure scripts unless a concrete blocker requires separate approval. Update tests only for genuine framework contract changes; preserve meaningful assertions and coverage.

If a new architectural decision, data migration, incompatible RPC change or security regression becomes necessary, stop and request approval rather than expanding scope.

## 7. Verification (Phase B)

Because this is a framework migration, broader local verification is justified. Use the CI Node/npm versions and a clean disposable checkout/copy of the final tree, with synthetic fixtures only.

- `npm ci`: reproducible installation, unchanged lockfile.
- `npm audit --audit-level=high`: exit 0; record before/after counts and remaining low/moderate findings.
- `npm run gen`, `npm run check`, `npm run lint`, `npm run build`: all successful; verify generated binding types for both Workers.
- `npm run test:coverage`: full unit suite once, compare with baseline; explain meaningful changes.
- `npm run test:integration`: full real workerd/SQLite suite once, including cross-script RPC, isolation, concurrency, retries and rollback.
- Targeted E2E: authentication-related flows where supported, Valuation, Research drawer/history, allocation and responsive layout. Full E2E once in GitHub CI; local full E2E only if specifically justified.
- Exercise local dev and built preview, both Workers, clean startup/shutdown and binding access. Verify authenticated synthetic requests where existing fixtures permit; verify unauthenticated requests fail closed. Report any unverified authenticated built-runtime path explicitly.
- Inspect generated Worker output and deployment ordering with local/mock verification only. No actual deployment.

Do not repeatedly run successful suites. Investigate failures with targeted tests; do not hide flaky results. Full remote regression is delegated to the existing PR CI.

## 8. Dependabot simplification

The Product Owner has configured native Dependabot alerts, security updates and grouped security updates. Regular automated version-update PRs are not required. In Phase B remove `.github/dependabot.yml` introduced by TASK-064, if still present, and update the affected documentation. Do not introduce replacement scripts or configuration files. Preserve Dependency Audit and Dependency Review. Do not modify remote settings or close existing PRs. Record overlapping PRs for Product Owner review after merge.

## 9. Documentation and scope

Follow the existing documentation maintenance policy. Update ARCHITECTURE.md only where the actual implemented architecture changes; use the existing development/deployment guides, ADRs and decision register only where necessary. Keep ROADMAP.md and TASK-064/066/067 records consistent. Record D-066 resolution only when supported by the approved decision and verification. Avoid task-log sections in ARCHITECTURE.md and unnecessary new documents.

No new product features, unrelated refactoring, new CI infrastructure, production credentials, remote settings changes, staging, commits, pushes, merges or deployments.

## 10. Completion and acceptance

Phase A: analysis delivered, status Ready, stop for approval.

Phase B: migration implemented, local verification successful, audit gate exits 0, invariants preserved and limitations reported. Mark TASK-067 Done only for local technical completion; distinguish CI and Product Owner acceptance. If audit remains red, keep the blocker explicit and do not claim TASK-066 resolved.

The Product Owner commits and pushes to the existing PR #14. TASK-064 Phase B requires successful PR and post-merge CI, including Dependency Audit, Dependency Review where applicable, and CI Gate. Branch protection and native CodeQL enforcement are configured separately by the Product Owner after successful commissioning. Do not start TASK-060 or subsequent work.

Completion report: versions, files changed, advisory counts, verification results, architecture impacts, decisions, deviations, blockers and pending remote checks.
