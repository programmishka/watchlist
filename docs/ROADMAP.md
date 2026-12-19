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

Planned next release: **4.0.0**, which adds Stock Research.

### Version evidence

| Version kind | Evidence | Value |
| --- | --- | --- |
| Repository package version | `package.json` | **3.2.1** |
| Local Git tags | `git tag` | `1.0.0`, `2.0.0`, `3.1.0`, `3.2.0`, `3.2.1`, `3.2.2` |
| Tag `3.2.2` | Points to the TASK-046 / TASK-046 follow-up commit (`39abe40`, 2026-11-26), whose `package.json` still says `3.2.1` | Package metadata was not bumped for 3.2.2 |
| GitHub release version | Not checked (no external access in TASK-059 follow-up) | Unknown |
| Deployed production version | Not recorded in the repository; decided by the Product Owner | Unknown |

A tag or a discussed release is not proof of package metadata or of a deployment. Reconciling
version metadata is part of TASK-058.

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
| TASK-059 follow-up | Done: documentation consistency and editorial review (corrected guarantees, target-design mechanisms, roadmap consolidation) |
| TASK-054 | Done; Product Owner acceptance recorded in the `Ready` TASK-049 specification (§2): byte-safe user identity boundary (O13: not blank, well-formed Unicode, at most 493 UTF-8 bytes derived from the KV key layouts) and bounded stock-removal path symbol (1,024 decoded / 256 trimmed UTF-8 bytes, legacy exact-match semantics kept). No data migration, no key-format change. |
| TASK-049 | Done; accepted by the Product Owner through the delivery of the `Ready` TASK-050 specification (§1): local transactional Research persistence infrastructure: private SQLite-backed Durable Object storage Worker, application-owned `ResearchRepository` and adapter, generation-aware revisions and bounded retry semantics ([ADR-015](decisions/ADR-015-research-revision-and-idempotency.md)), atomic capacity and storage-budget admission, keyset history, fail-closed EU jurisdiction factory, supervised local development, ordered deployment scripts (mock-tested only) and the `workerd` integration suite. Wired to the REST API by TASK-050; **not deployed**; no remote verification. Details and evidence: the [task record](tasks/049-transactional-research-persistence.md) and [ARCHITECTURE.md](../ARCHITECTURE.md#83-research-storage-and-api-implemented-not-deployed). |

The accepted target is described in
[`docs/architecture/research-target-architecture.md`](architecture/research-target-architecture.md).

---

## Planned execution order

| Order | Task | Responsibility | Depends on |
| ---: | --- | --- | --- |
| 1 | 059 | Project Documentation Restructuring and Consolidation (Done) | — |
| 2 | 059 follow-up | Documentation Consistency and Editorial Review (Done) | 059 |
| 3 | 054 | User Identity and Symbol Removal Boundary Hardening (O13) (Done; accepted) | 059 follow-up |
| 4 | 049 | Transactional Research Persistence (Done; accepted) | 054; Product Owner release (given by the `Ready` specification) |
| 5 | 050 | Research Application Services, Validation and REST API (O10b) (Done; accepted through the delivery of the `Ready` TASK-051 specification, §1) | 049; Product Owner release (given by the `Ready` specification) |
| 6 | 051 | Research Workspace and Detail Drawer (Done; accepted by the Product Owner through the delivery of the `Ready` follow-up specification) | 050 |
| 6a | 051 follow-up | Research Usability and Visual Refinement (Done; accepted by the Product Owner through the delivery of the `Ready` TASK-052 specification, which includes its fiscal-year preselection addendum) | 051 |
| 7 | 052 | Responsive Research Overview (Done; accepted for progression by the `Ready` TASK-063 specification, §2, with its unresolved E2E reload finding retained for TASK-062) | 051 follow-up |
| 8 | 063 | GitHub Continuous Integration (Done; commissioned and accepted by the Product Owner) | 052 |
| 9 | 053 | Research History Presentation (Done; GitHub CI passed; accepted after CI as stated in the prerequisites of the `Ready` TASK-062 specification) | 051 (agreed to run after 063) |
| 10 | 062 | E2E Reliability and Race Condition Investigation (Done; verdict **CONFIRMED CAUSE**; GitHub CI passed; accepted by the Product Owner) | none technically; agreed to run after 053 |
| 11 | 064 | Automated Quality and Security Gates (Done; commissioned and accepted by the Product Owner: CI and CodeQL verified on GitHub, branch ruleset active for `develop` and `main`) | 063; agreed to run after 062 |
| 11a | 066 | Dependency Security Remediation (Done; GitHub CI passed; accepted by the Product Owner: 26 of 27 high and critical advisories remediated by TASK-066, the last one by TASK-067) | 064 Phase A; must be completed before TASK-064's commissioning completes |
| 11b | 067 | SvelteKit 3 and Cloudflare Adapter Migration (Done; GitHub CI passed; accepted by the Product Owner: `@sveltejs/kit` 3.1.1, adapter 8.0.2 exact, `svelte` 5.57.1; `npm audit --audit-level=high` exit 0) | 064 Phase A, 066; D-066 |
| 12 | 060 (Done locally) | Dividend Yield Availability Semantics (awaiting GitHub CI and Product Owner acceptance) | none technically; agreed to run after 064 |
| 13 | 061 | Valuation Resource Capacity Hardening (Done; accepted by the Product Owner as stated in the prerequisites of the `Ready` TASK-068 specification) | none technically; agreed to run after 060 and before 055 |
| 13a | 068 (Done locally) | Clear Target Price (awaiting GitHub CI and Product Owner acceptance) | 061; agreed to run before 055 |
| 14 | 055 (Done locally) | Security and Data Integrity Audit of Valuation and Research: verdict **CONDITIONAL**, no Critical or High finding, two Medium findings awaiting Product Owner decisions ([report](architecture/security-and-data-integrity-audit.md); awaiting GitHub CI and Product Owner acceptance) | 049 – 053, 068 |
| 15 | 056 | Research Operational Readiness and Recovery Procedures | 049 – 053 |
| 16 | 057 | Architecture and Code Quality Review | 049 – 056, 060, 061, 062, 068 |
| 17 | 065 (planned) | Cloudflare Continuous Deployment | agreed to run after 057 and before 058 |
| 18 | 058 | Version 4.0.0 Release Readiness | all of the above |

The specifications for TASK-049, TASK-050, TASK-051, the TASK-051 follow-up, TASK-052, TASK-053, TASK-062 and TASK-063 exist and the tasks are Done. TASK-064, TASK-066 and TASK-067 are Done, verified in GitHub CI and accepted by the Product Owner. TASK-060 is implemented and `Done` locally (GitHub CI and Product Owner acceptance pending); TASK-061 is accepted. TASK-068 is implemented and `Done` locally (GitHub CI and Product Owner acceptance pending). TASK-055 is implemented and `Done` locally (GitHub CI and Product Owner acceptance pending; no remediation was started). Specifications for TASK-056 to TASK-058
and TASK-065 do not exist yet. Their scope below is planning input, not an implementation
mandate. TASK-065 (its place agreed in the TASK-063 specification) is **not
authorized** for implementation.

```mermaid
flowchart LR
    t059[059 Docs] --> t059f[059 follow-up] --> t054[054 Identity O13] --> t049[049 Persistence] --> t050[050 API O10b] --> t051[051 Workspace + Drawer]
    t051 --> t052[052 Overview] --> t063[063 CI] --> t053[053 History] --> t062["062 E2E reliability"] --> t064["064 Quality and security gates (accepted)"]
    t064 -. "before commissioning completes" .-> t066["066 Dependency security remediation (accepted)"] --> t067["067 SvelteKit 3 migration (accepted)"]
    t064 --> t060["060 Dividend yield (done locally)"] --> t061["061 Resource capacity (accepted)"] --> t068["068 Clear Target Price (done locally)"] --> t055[055 Security audit] --> t056[056 Operations] --> t057[057 Quality review]
    t057 --> t065["065 Continuous deployment (planned)"] --> t058[058 Release 4.0.0]
```

---

## Carry-forward requirements

These requirements were identified during design, spikes and reviews. They must be addressed by the
named task, so they are recorded here to make sure they are not lost.

| Task | Requirements |
| --- | --- |
| **054** *(Done; accepted)* | Byte-safe user identity validation against the actual KV key layouts (`user:<id>:watchlists`, `user:<id>:target-prices`; limit 493 UTF-8 bytes); no truncation or normalization of existing identities; bounded stock-removal path symbol with legacy exact-match semantics; authentication, isolation and removal regression tests. Implemented in `src/lib/server/persistence/UserId.ts`, `kvKeyLayout.ts` and `src/lib/server/watchlist/removalSymbolBoundary.ts`; rules in [ARCHITECTURE.md §7.2](../ARCHITECTURE.md#72-authentication-and-user-identity). |
| **049** | **Reuse the TASK-054 identity boundary** (`isValidUserId`/`assertValidUserId`) before deriving the Durable Object identity; finalize ADR-015 (still Proposed), generation-aware revision identity and transactional storage admission. Transaction integrity (async work first, one synchronous `transactionSync`, rejections thrown outside the transaction); revision identity, including recovery-generation considerations ([ADR-015](decisions/ADR-015-research-revision-and-idempotency.md), proposed); separate create and edit retry identities; explicit retry guarantees, including edit retries after later edits; atomic maintained counters and storage-budget admission (500,000,000 bytes, storage-neutral and reducing corrections allowed); keyset pagination with revision-bound cursors; EU-only namespace with no fallback and a test that the production factory refuses the default namespace; typed cross-Worker RPC (`npm run gen` with both configurations); generic `PERSISTENCE_ERROR` for thrown errors; additive schema and RPC evolution; isolated `workerd` integration tests with `@cloudflare/vitest-plugin@1.10.2`; ordered fail-fast deploy; unified local dev command. **Also:** the proposed storage-budget check by actual post-mutation `databaseSize` inside `transactionSync` (appends and logically growing edits, sentinel rollback, neutral or reducing corrections admitted; [target design §8](architecture/research-target-architecture.md#8-capacity-storage-budget-and-pagination)); measurement of the real repository operations (rows read and written, size) at representative history sizes, including indexes, summaries, counters and retry metadata, because the spike figures cover only spike schemas; generation-aware revision considerations (storage generation, mutation and review revisions, cursors, retry identities); object identity baseline `jurisdiction("eu").idFromName(userId)`, with a keyed hash only as an unapproved alternative. |
| **049** *(Done; accepted)* | Implemented; evidence in the [task record](tasks/049-transactional-research-persistence.md). Its requirements are now realized in [ARCHITECTURE.md, Research storage](../ARCHITECTURE.md#83-research-storage-and-api-implemented-not-deployed), [ADR-013](decisions/ADR-013-research-durable-object-storage.md) to [ADR-016](decisions/ADR-016-research-resource-boundaries.md). Residual limitations accepted **for local implementation only**: billing equivalence and dashboard usage, deployed exposure of the storage Worker, PITR details and ordered-deployment behaviour remain release gates (TASK-056, TASK-058). |
| **050** *(Done; accepted by the Product Owner through the delivery of the `Ready` TASK-051 specification, §1)* | Implemented; evidence in the [task record](tasks/050-research-application-services-validation-rest-api.md). Realized in [ARCHITECTURE.md §7.5](../ARCHITECTURE.md#75-research-api) and the [API contract](development/research-api.md); O10b accepted and implemented. Original requirements, kept for traceability: O10b;  bounded 8 KiB Research write requests with real serialized payload tests (8,192 accepted, 8,193 rejected; 4,096/4,097 unchanged elsewhere); authoritative server-side validation using the shared validators; minimal but complete preview context for corrections without loading all history; injected clock. **Carried forward from TASK-049:** REST DTOs and the public shape of the correction context (`ResearchDetail.correctionContext`); mapping of every typed store outcome (`GENERATION_MISMATCH`, `REVISION_CONFLICT`, `REVIEW_NOT_FOUND`, `REVIEW_NOT_CURRENT`, `RETRY_KEY_REUSED`, `REVIEW_LIMIT_REACHED`, `SYMBOL_LIMIT_REACHED`, `STORAGE_BUDGET_EXCEEDED`, `REVISION_EXHAUSTED`, `INVALID_CURSOR`, `HISTORY_CHANGED`, `invalid`) to HTTP status and error codes, with thrown errors staying a generic `PERSISTENCE_ERROR`; transport of generation and revisions and the client retry key; generating the review ID and creation instant on the server and canonicalizing the symbol (`parseStockSymbol`) before calling the repository; wiring `createResearchRepository` (SvelteKit `dev` flag) into the composition root; measuring real serialized payloads; authenticated user scoping through `requireUserId`. |
| **051** *(Done; accepted by the Product Owner through the delivery of the `Ready` follow-up specification, which calls TASK-051 accepted)* | Implemented; evidence in the [task record](tasks/051-research-workspace-and-detail-drawer.md); realized in [ARCHITECTURE.md §10.6](../ARCHITECTURE.md#106-research-workspace-indicators-and-detail-drawer). Original requirements, kept for traceability: **From the TASK-050 API contract ([`docs/development/research-api.md`](development/research-api.md)):** use `previewContext` and the shared `researchPreview.ts` helpers (never page history to preview); treat `UNAVAILABLE` summary entries and `500` as *Research unavailable*, absent entries of a truncated membership as unknown; resend the original preconditions on a retry; handle `historyChanged` and `RESEARCH_CONFLICT` as reload signals; avoid unchanged-draft saves (a no-op correction is a revisioned mutation). **Generation-aware response handling:** the storage generation is opaque and not ordered, so a changed generation invalidates cached summaries, details, cursors and pending retry intents; a fresh retry key for every new intent and the original preconditions resent on retries (an identical retry after a lost response returns the current state). Independent request generations and a separate save lifecycle; stale read and write protection (older responses never overwrite newer confirmed revisions); explicit frequency clearing preserved end to end; correct draft ownership (results and errors scoped to the originating drawer and symbol); pre-save preview; table fit measured before adding a Research indicator; no inert history control. |
| **051 follow-up** *(Done; accepted by the Product Owner through the delivery of the `Ready` TASK-052 specification)* | Product-Owner-approved UX refinement of the TASK-051 interface; no domain, server, storage, API or scheduling change. Scope and evidence in the [task record](tasks/051-followup-research-usability-and-visual-refinement.md); realized in [ARCHITECTURE.md §10.5–§10.6](../ARCHITECTURE.md#106-research-workspace-indicators-and-detail-drawer): the Table marker follows the company name; the drawer has a compact header, a read-only Price / Target Price / Distance strip and a prominent next review period; the form has three sections, a bounded fiscal-year selector and intent-worded frequency and schedule choices; the preview is a *Review outcome preview*; dates follow the browser locale and periods read `FY2027`, `Q3 FY2026`. |
| **052** *(Done; accepted for progression by the `Ready` TASK-063 specification, with its unresolved E2E reload finding retained for TASK-062)* | Implemented; evidence in the [task record](tasks/052-responsive-research-overview.md); realized in [ARCHITECTURE.md §10.6](../ARCHITECTURE.md#106-research-workspace-indicators-and-detail-drawer) (*Research Overview*): the Valuation / Research view switch with independent view state, the status dashboard counting the complete membership in seven states (technical states never counted as Not assessed), shared tile and dropdown filtering, semantic sorting, and a responsive Research Table and Cards with their own measured breakpoint (1056 px; 1104 px since the TASK-063 cross-platform font fix). Original requirements, kept for traceability: distinct *Loading*, *Research unavailable* and *Not assessed* states; unknown entries never counted as Not assessed; reuse of the Research drawer and of the already-loaded summaries; reuse of the Research date and period formatting helpers. |
| **063** *(Done; commissioned and accepted by the Product Owner)* | GitHub Actions CI, verification only: `.github/workflows/ci.yml` with the jobs *Static Analysis*, *Unit Tests*, *Storage Integration*, *Browser Tests*, *Build Verification* and the aggregate *CI Gate*; triggers `pull_request` and `push` for `develop` and `main` (the specification's `development` is the repository's `develop`, Product Owner decision), plus `workflow_dispatch`. Realized in the [development guide](development/development-guide.md#continuous-integration) and [ARCHITECTURE.md §15.1](../ARCHITECTURE.md#151-testability); evidence in the [task record](tasks/063-github-continuous-integration.md). The first PR run failed on a cross-platform Research table clipping defect (Linux font metrics), fixed by resizing the columns; the Research breakpoint moved from 1056 to 1104 px (accepted). The CI-backed verification policy is in force ([`CLAUDE.md`](../CLAUDE.md#verification-policy)). **Still open:** the `main` triggers run first with the next normal release PR; required checks and branch protection were commissioned with TASK-064. |
| **053** *(Done; GitHub CI passed: PR run `49317813770` and post-merge `develop` run `49319641041`, both successful, from public run metadata read by TASK-062; accepted after CI as stated in the prerequisites of the `Ready` TASK-062 specification)* | Implemented; evidence in the [task record](tasks/053-research-history-presentation.md); realized in [ARCHITECTURE.md §10.6](../ARCHITECTURE.md#106-research-workspace-indicators-and-detail-drawer) (*Review history*). Original requirements, kept for traceability: history pagination using keyset cursors; history-changed indication with reload; snapshots labelled as records. **Carried forward:** the E2E evidence of the task record (one intermittent failure of an unrelated indicator spec, not reproduced in isolation) for **TASK-062**, which reproduced the same signature (an extra summaries request) inside a logged dev-server reload ([report](development/e2e-reliability-investigation.md), §4); history is requested again when a drawer is reopened (bounded in-memory session cache, no persistence of loaded pages); an explicitly cleared review frequency cannot be told from one never set (the DTO omits both), and plan provenance of a historical review is shown only where the stored review proves it; operational, security and release requirements are unchanged and remain with TASK-055, TASK-056 and TASK-058. |
| **062** *(Done, verdict **CONFIRMED CAUSE**; GitHub CI passed; accepted by the Product Owner)* | Evidence: the [report](development/e2e-reliability-investigation.md) and the [task record](tasks/062-e2e-reliability-and-race-condition-investigation.md). **Outcome:** the intermittent local failures were full page reloads pushed by the Vite dev server mid-test, not application races or Playwright defects. SvelteKit rewrites `.svelte-kit/generated/*` on every dev-server start; in the checkout under `~/Documents` a process outside the test (not attributed; the iCloud Drive / File Provider stack is a plausible hypothesis) changes only the metadata of those files 6–52 s later; Vite's bundled chokidar reports that macOS event as a change and full-reloads every page. An identical copy outside `~/Documents` showed none of it. Every natural failure coincided with a logged reload; fault injection reproduced the historical signatures. **Fix:** the Playwright-started dev server runs with HMR disabled (`E2E_DISABLE_HMR=1`, `vite.config.ts`), so no reload reaches a page under test; realized in the [development guide](development/development-guide.md#browser-tests-playwright) and [ARCHITECTURE.md §15.1](../ARCHITECTURE.md#151-testability). **Carried forward:** the retry and flaky-gate recommendation (TASK-064, below); `ERR_EMPTY_RESPONSE` (not reproduced), the ADR-011 worker-pin rationale and the optional built-preview E2E runtime (TASK-057, below); moving the local checkout out of iCloud-synced folders (Product Owner, recommendation only). Original planning scope, kept for traceability: after TASK-053 and before TASK-060, TASK-061 and the final audits. Carry forward the intermittent E2E failures observed from TASK-049 through TASK-051, its follow-ups and TASK-052: sorting under parallel load (`watchlist-sorting.spec.ts`), stock cards, a disabled *Add Stock* control, allocation visibility (`Allocated savings` timeouts), destroyed execution contexts, `ERR_EMPTY_RESPONSE` and page-load errors. **Evidence from TASK-052:** failures with a second `[vite] connecting…` in the trace, `Execution context was destroyed, most likely because of a navigation`, and a tab silently returning to the default Valuation view; the Vite dev server logged `page reload` for `.svelte-kit/generated/*` files in the same window (and, at the end of a run, for `playwright-report/*`). The trigger of the `.svelte-kit/generated` rewrite is not identified, no file under `src/` changed in that window, and it is not proven whether other specs are affected. Require trace-based diagnosis, hydration, event and busy-state analysis, test isolation (for example a stable pre-built server instead of the shared dev server) and an assessment of host load. No blanket timeout increases. Overlaps the E2E items listed under TASK-057; the Product Owner decides how they are divided. TASK-062 is exempt from the test execution limits of the CLAUDE.md verification policy where its investigation plan justifies repeated runs. **From TASK-063:** a targeted local run of `watchlist-tabs.spec.ts` alone (no other process, no source change) also logged `[vite] (client) page reload .svelte-kit/generated/client/nodes/1.js` mid-run, so the rewrite happens without a concurrent `check`/`build`/`gen` (see the [TASK-063 record](tasks/063-github-continuous-integration.md) for the complete-run observations). CI's *Browser Tests* job now forwards the dev server's output (`DEBUG=pw:webserver`), reports flaky counts in the job summary and keeps traces of failed or flaky runs for 7 days. Assess there: the existing CI `retries: 2` hides intermittent failures as *flaky* rather than failing the job; a cold Vite dependency-optimizer cache on fresh runners as a possible additional reload source (hypothesis, not observed); 4 workers on a 4-vCPU standard runner (host load). |
| **064** *(Done; commissioned and accepted by the Product Owner)* | [Task record](tasks/064-automated-quality-and-security-gates-revised.md). **Phase B (commissioned, 2026-12-16, Product Owner confirmation):** PR and post-merge CI succeeded; native security settings, including CodeQL default setup, are configured (Copilot Autofix disabled); an active ruleset without bypass actors protects `develop` and `main`: pull request required, required check `CI Gate`, CodeQL code-scanning results required, verified by a rejected direct push; realized in the [development guide](development/development-guide.md#branch-protection). **Still open:** a successful merge under the ruleset (the next regular PR) and the `main` triggers (the next release PR); the two historical generic-api-key findings stay unresolved follow-up evidence. **Phase A (implemented locally):** CI jobs *Dependency Audit* (`npm audit --audit-level=high`) and *Dependency Review* (pull requests only), unit coverage in the *Unit Tests* job (`npm run test:coverage`, informational, no threshold), `failOnFlakyTests` for CI browser runs, and an extended inline *CI Gate*; realized in the [development guide](development/development-guide.md#quality-and-security-gates). The `.github/dependabot.yml` (scheduled version updates) added in Phase A was removed again by Product Owner decision (2026-12-15): native Dependabot alerts, security updates and grouped security updates are configured in the repository settings, and routine dependency updates are coordinated manually. **First remote run:** PR #14, CI run `49400119606` (head `c096c1e`): every job succeeded except *Dependency Audit* and therefore *CI Gate*, as expected; *Dependency Review* and CodeQL succeeded. TASK-066 reduced the 27 distinct high and critical advisories to 1 locally; TASK-067 removed the last one (`@sveltejs/kit` 3.1.1). `npm audit --audit-level=high` exits 0, and *Dependency Audit* and *CI Gate* passed in CI. *Historical planning input, kept for traceability:* Scope from the TASK-063 specification: coverage measurement and baselines, dependency and secret scanning, CodeQL where available, workflow security, and branch protection suitable for a solo contributor (no mandatory second reviewer). **From TASK-063:** the stable check names are `Static Analysis`, `Unit Tests`, `Storage Integration`, `Browser Tests`, `Build Verification` and the aggregate `CI Gate` (workflow `CI`); `CI Gate` is designed to be the single required check. Also consider automated updates of the SHA-pinned actions and of the exact Node.js version (`24.24.0`). Dependency advisories: `npm ci` reported 35 `npm audit` advisories (1 low, 18 moderate, 14 high, 2 critical) during TASK-063, not yet assessed; npm 11.21's `allowScripts` notice for `esbuild`, `workerd` and `fsevents` is a candidate for an install-script policy. Until branch protection exists, "all CI jobs green before merge" is a Product Owner process rule, not enforced by GitHub. **From TASK-062 (recommendation, not activated):** keep CI `retries: 2` for the first-retry traces, but let flaky results fail the quality gate (`failOnFlakyTests` or `--fail-on-flaky-tests`, available in Playwright 1.62.1) and keep reporting the flaky count, so a retry-assisted pass is never silently green; all 6 green CI runs to date had 0 flaky tests (public metadata, [report](development/e2e-reliability-investigation.md) §10). Decision for the Product Owner. |
| **060** *(Done locally; GitHub CI and Product Owner acceptance pending)* | **Dividend Yield Availability Semantics.** Evidence: the [task record](tasks/060-dividend-yield-availability-semantics.md); realized in [ARCHITECTURE.md §5.5](../ARCHITECTURE.md#55-dividend-yield). Missing or invalid dividend or price data is unavailable (`undefined`, field omitted in JSON, `—`), a confirmed zero stays numeric, unavailable yields sort last. Yahoo's explicit `0` is mapped to unavailable in the adapter (Product Owner decision, because of the `RELIANCE.NS` evidence). |
| **066** *(Done; GitHub CI passed; accepted by the Product Owner)* | **Dependency Security Remediation**, added by TASK-064; evidence in the [task record](tasks/066-dependency-security-remediation.md). Targeted compatible updates (no `npm audit fix`, no `--force`, no overrides) reduced the high and critical advisories from 27 to **1** and the vulnerable packages from 36 to 20; no new advisory appeared, and the production dependency tree has none left at high or critical. All required local checks passed. **Former blocker:** GHSA-3r8g-jcqq-3p5j (high, `@sveltejs/kit` 2.x, fixed only in 3.1.1), resolved by the TASK-067 migration (D-066). Overlapping Dependabot PRs: #6, #7, #11, #13 (their security content is covered by the remediation; #11 and #13 would still raise `vite` and `wrangler` further), #12 (the SvelteKit 3 decision; it alone breaks the adapter's peer range), #5, #8, #9, #10 (moderate only, not addressed). |
| **067** *(Done; GitHub CI passed; accepted by the Product Owner)* | **SvelteKit 3 and Cloudflare Adapter Migration**; evidence in the [task record](tasks/067-sveltekit-3-cloudflare-adapter-migration.md). `@sveltejs/kit` 3.1.1, `@sveltejs/adapter-cloudflare` 8.0.2 (exact pin, decision B3), `svelte` 5.57.1. Bindings come from `cloudflare:workers` ([ARCHITECTURE.md §6.6](../ARCHITECTURE.md#66-composition-root)); `$lib` became `#lib` subpath imports; topology, storage, contracts and CI unchanged. **Carried forward:** an authenticated request against the *built* Worker (KV and Durable Object access after JWT verification) was not exercised, because no synthetic signed-JWT fixture exists; this is a TASK-056 requirement (below). After the merge, review the open Dependabot PRs #5, #13 and #15 (#15 pairs `@sveltejs/kit` 3.5.3 with the incompatible adapter 7.2.10). |
| **061** *(Done; accepted by the Product Owner as stated in the prerequisites of the `Ready` TASK-068 specification)* | **Valuation Resource Capacity Hardening.** Evidence: the [task record](tasks/061-valuation-resource-capacity-hardening.md); realized in [ARCHITECTURE.md §5.1, §5.2, §8.1, §8.2, §12.2](../ARCHITECTURE.md#122-input-and-resource-boundaries) and [ADR-008](decisions/ADR-008-server-side-resource-boundaries.md). At most 50 Watchlists and 5,000 retained Target Price entries per user (the policy of the `Ready` specification; the feasibility checks found no conflict: worst-case documents measure about 1.11 MiB and 0.23 MiB against the 25 MiB KV value limit). Only creation is rejected (`409 WATCHLIST_LIMIT_REACHED`, `409 TARGET_PRICE_LIMIT_REACHED`); updates, deletion, stock removal and legacy over-limit reads keep working; no migration, counter or extra key. **Carried forward:** the limits are best-effort over a KV read without compare-and-swap (recorded under *Valuation Persistence Consistency* in the deferred ideas and offered to TASK-055 as audit input); no way to free a retained Target Price slot (decided and implemented by TASK-068). |
| **068** *(Done locally; GitHub CI and Product Owner acceptance pending)* | **Clear Target Price.** Evidence: the [task record](tasks/068-clear-target-price.md); realized in [ARCHITECTURE.md §5.1, §7.3, §8.1, §8.2, §10.4, §15.4](../ARCHITECTURE.md#51-concepts) and [ADR-008](decisions/ADR-008-server-side-resource-boundaries.md). `DELETE /api/target-prices/{symbol}` (no body, canonical symbol rule, response `{ symbol, warnings: [] }`, idempotent, no provider call) removes the stored entry and frees one retained slot, also at or above the limit; the UI clears a committed value by emptying its field and committing (Enter or blur), Escape restores it. **Carried forward:** concurrent saves and clears keep the last-writer-wins limitation (input to TASK-055); legacy non-canonical Target Price keys cannot be addressed by the canonical path symbol, and a price kept for a removed stock is clearable in the UI only after re-adding the stock (no management view; Product Owner review). |
| **055** *(Done locally; GitHub CI and Product Owner acceptance pending)* | **Security and Data Integrity Audit** of Valuation and Research. Evidence: the [report](architecture/security-and-data-integrity-audit.md) and the [task record](tasks/055-security-and-data-integrity-audit.md). **Verdict CONDITIONAL; not a release approval.** No Critical or High finding; the Research storage, API and client showed no defect. **Medium:** SDI-01, `DELETE /api/watchlists/active` carries no ID, so a stale page can delete a Watchlist other than the one it confirmed; SDI-02, KV lost updates are reproduced for every same-document pair, and `addStock` holds its snapshot across the Yahoo call (limits are never exceeded). **Low:** SDI-03 legacy non-canonical symbols (save and clear appear successful without effect; prevalence unknown), SDI-04 security headers and `Cache-Control`, SDI-05 JWT algorithm and claim allowlist, SDI-06 per-handler authentication, SDI-07 unmeasured provider bounds. **Proposed follow-ups (not authorized; IDs are suggestions):** explicit-target Watchlist deletion (069, now implemented), optional add-stock commit-window reduction (070), legacy-symbol handling after the owner's read-only prevalence check (071), a small hardening task for SDI-04 to SDI-06 (072). The Product Owner decides each and whether any precedes TASK-056. **Carried forward:** the TASK-056 items below; the SDI-08 object-key guard to TASK-057 or the hardening task. |
| **069** *(Done locally; GitHub CI and Product Owner acceptance pending)* | **Explicit Watchlist Deletion Target**, remediating SDI-01 only. Evidence: the [task record](tasks/069-explicit-watchlist-deletion-target.md). `DELETE /api/watchlists/{id}` replaces `DELETE /api/watchlists/active`; the client sends the ID captured at confirmation. SDI-02 and the other audit findings stay open. |
| **056** | Operational runbook: deployment ordering (the ordered `npm run deploy` is mock-tested only and was never run remotely), compatibility and migration procedures (code rollback does not undo a schema migration; older storage code refuses a newer schema), recovery quiescence and recovery-generation renewal (the internal `renewGeneration` primitive exists and is deliberately not reachable over RPC; nothing calls it automatically; a safe maintenance gate must be designed), monitoring, billing and dashboard verification (residual limitations 1–2), private storage exposure checks (residual limitation 3), PITR limitations (time-based bookmarks, undo, retention). **Also:** document and investigate a reproducible authenticated local `workerd` preview using synthetic signed JWTs and a local JWKS mock, without any production authentication bypass. **From TASK-055 (unverified, not reproduced here):** verify remote Access application coverage including the `workers.dev` hostname, cookie attributes, response headers, the deployed storage Worker's exposure and EU placement, Yahoo batch size for a 1,000-symbol Watchlist, and Research summary billing; recovery requirements are unchanged. **From TASK-067 (required):** use it to verify an authenticated request against the built Worker after the SvelteKit 3 migration (bindings from `cloudflare:workers`, KV and Durable Object access); TASK-067 verified only the fail-closed and configuration paths there. |
| **057** | Architecture and code-quality review, including: stale `ARCHITECTURE.md` section-number references in source comments (replace with ADR IDs or named sections); a symbol error-code consistency review (`INVALID_STOCK_SYMBOL` vs `INVALID_SYMBOL`, and the trim-only stock-removal path, which must keep legacy symbols removable); a naming review of `watchlistShell.ts`, `watchlistPresentation.ts` and `StockPresentation.svelte`; the naming cleanup that TASK-045 deferred as a non-goal (specific concerns are not recorded and should be supplied when TASK-057 is specified); and an assessment of the Target Price draft loss across the Table/Card breakpoint (below). Renames and API changes are **not** pre-approved; evaluate benefit and compatibility first. **Also (from TASK-051; investigated by TASK-062, which found mid-test dev-server reloads as the confirmed cause, see its row):** investigate the intermittent E2E failures observed under the full suite (details and controls in the [TASK-051 record](tasks/051-research-workspace-and-detail-drawer.md), §7: `ERR_EMPTY_RESPONSE`, destroyed execution contexts and `Allocated savings` timeouts; one cause, a late asynchronous request in request-counting tests, was fixed); **and** the undiagnosed intermittent `watchlist-sorting.spec.ts` failures seen in full runs after the TASK-051 follow-up added E2E tests (see its [completion report](tasks/051-followup-research-usability-and-visual-refinement.md#13-completion-report)), with traces and busy-state evidence and no blanket timeout increases. **Remaining from TASK-062:** `ERR_EMPTY_RESPONSE` was not reproduced (0 in 23 runs); reassess the ADR-011 worker-pin rationale (the TASK-025 measurements may reflect the same reload mechanism, since worker count changes how many tests a reload hits, not the trigger; unverified); the built-preview E2E runtime is feasible and about twice as fast but changes the tested build mode and the CI job (Product Owner decision; [report](development/e2e-reliability-investigation.md) §12). **Also:** reproduce the unsaved Target Price draft loss at the Table/Card breakpoint and assess a cohesive ownership solution; assess the naming candidates `watchlistShell.ts` / `watchlistWorkflows.ts`, `watchlistPresentation.ts` / `stockPresentationMode.ts` and `StockPresentation.svelte` / `ResponsiveStockView.svelte` (alternatives, not mandatory renames); correct obsolete architecture references in code comments; assess the overlapping symbol error codes. |
| **065** *(planned; not authorized)* | **Cloudflare Continuous Deployment**, after TASK-057 and before TASK-058. Scope from the TASK-063 specification: investigate Cloudflare Workers Builds with a single ordered, fail-fast deployment of both Workers (storage Worker, then application); no Cloudflare deployment token at GitHub; explicit Product Owner approval before activation. Production deployment stays a Product Owner action until then. |
| **058** | Full regression verification (unit, integration, E2E, check, lint, build); genuine application screenshots for the README, placed after *Features* (desktop Valuation table and mobile Stock Cards, with synthetic, non-personal data and descriptive alt text) plus Research screenshots once implemented; visual rendering review of every Mermaid diagram (not renderable with the local tooling); reconciliation of version metadata ([version evidence](#version-evidence)); final documentation consistency and release checks. Production deployment remains a human-controlled action. **Also:** reconcile release version metadata and capture the screenshots as above; do not rewrite historical Git tags. |

---

## Additional confirmed findings

Found during the TASK-059 follow-up review. Recorded with evidence and a proposed owner; none is
authorized for implementation by this list.

| Finding | Evidence | Proposed owner |
| --- | --- | --- |
| Unavailable dividend yield was reported as `0` | Resolved by TASK-060 (`calculateDividendYield` returns `undefined`; `dividendYield?: number`) | TASK-060 (Done locally) |
| An uncommitted Target Price edit and per-row messages are discarded when Table and Cards swap at the breakpoint | `TargetPriceCell.svelte` keeps the draft in local `$state` initialized from props; `StockPresentation` mounts Table or Cards exclusively; no test covers drafts across the switch (code inspection, not browser-verified) | Assess in TASK-057; separate remediation task if the PO wants it fixed |
| Stock-removal path symbol was trim-only with no length bound | Closed by TASK-054: `removalSymbolBoundary.ts` bounds size and well-formedness; trim-only exact-match semantics kept. The removal limits are conservative guidance; production KV was not inspected | Symbol error-code review remains with TASK-057 |
| Number of Watchlists and retained Target Prices per user was unbounded | Closed by TASK-061: 50 Watchlists and 5,000 retained Target Prices per user, best-effort admission checks. Clearing a Target Price, which frees a slot, was added by TASK-068 (Done locally) | Decided: Target Price deletion (below) |
| Source comments cite pre-TASK-059 section numbers | e.g. `investmentAllocation.ts`, `TargetPriceRepository.ts`, `AuthenticatedUser.ts` | TASK-057 |
| Package version not bumped for tag `3.2.2` | [Version evidence](#version-evidence) | TASK-058 |
| Authenticated local `workerd` runs with synthetic JWTs were reported earlier but are not recorded or scripted | No repository artifact; unit tests cover the verifier ([ARCHITECTURE.md §7.2](../ARCHITECTURE.md#72-authentication-and-user-identity)) | TASK-056 |

---

## Open decisions

**Decided: Target Price deletion (from TASK-061).** The Product Owner chose an explicit clear
operation through the `Ready` TASK-068 specification; TASK-068 implemented it (Done locally): the
authenticated `DELETE /api/target-prices/{symbol}` and clearing from the stock's Target Price field.
Remaining for Product Owner review, not decided: there is no retained-price management view or bulk
deletion, so a price kept for a removed stock is clearable in the UI only after re-adding the stock
(or through the API), and a legacy non-canonical key cannot be addressed by the canonical path
symbol ([ARCHITECTURE.md §15.4](../ARCHITECTURE.md#154-known-limitations)).

**Required from TASK-055 (open, not decided):** SDI-01 is implemented by TASK-069 (acceptance pending); correct or explicitly accept SDI-02 before 4.0.0; choose the SDI-02 alternative (keep KV with the documented limitation, a narrow mitigation, or transactional storage later); run a read-only check for non-canonical keys before deciding SDI-03; confirm the provenance of the UUID-like value in test fixtures (the Product Owner's call; no history rewrite is proposed). Details: [audit report](architecture/security-and-data-integrity-audit.md#8-release-implications-and-next-actions).

No other decision is open here. **D-066** (the high advisory GHSA-3r8g-jcqq-3p5j in `@sveltejs/kit` 2.x) is **resolved**: the Product Owner approved the SvelteKit 3 migration as TASK-067 (Phase B authorization, 2026-12-15, decisions B1–B5: `@sveltejs/kit` 3.1.1, adapter 8.0.2 exact, `#lib` imports, the `cloudflare:workers` test double). Implemented, verified in GitHub CI and accepted; `npm audit --audit-level=high` exits 0 ([TASK-067 record](tasks/067-sveltekit-3-cloudflare-adapter-migration.md)).

The verification policy after CI commissioning was decided by the Product Owner with the
acceptance of TASK-063 and is in force ([`CLAUDE.md`, Verification Policy](../CLAUDE.md#verification-policy)).

No Research decision is open. O10b (future-date policy: UTC date + 1 day, inclusive) was accepted in the `Ready` TASK-050 specification and implemented by TASK-050; the Research form uses it only as an advisory browser check (TASK-051).

O13 (user identity boundary) was implemented by TASK-054 and accepted by the Product Owner (recorded in the TASK-049 specification).
Details and every other decision state: [decision register](decisions/README.md#research-decision-register).

---

## Release gates for 4.0.0

These gates are derived from recorded decisions and task scopes. They are not new requirements.

1. **TASK-049 was released** by the Product Owner's `Ready` specification for local implementation
   only. The residual limitations of TASK-048b (billing equivalence, dashboard usage, storage-Worker
   exposure confirmation, PITR details; see
   [target design §13](architecture/research-target-architecture.md#13-verified-evidence-and-residual-limitations))
   were accepted for that purpose **only**: billing and production-exposure checks remain gates
   (TASK-056, TASK-058). The release authorized no deployment, remote resource, production data or
   recovery.
2. O13 is resolved and accepted (TASK-054; acceptance recorded in the TASK-049 specification). A `Done`
   predecessor task never releases the next one by itself: TASK-050 needed its own Ready specification, and
   TASK-051's `Ready` specification recorded the acceptance of TASK-050, the TASK-051 follow-up specification the acceptance of TASK-051, and the TASK-052 specification the acceptance of the TASK-051 follow-up, and the TASK-063 specification the acceptance of TASK-052 for progression. TASK-053 needed its own `Ready` specification, which it had; its acceptance after CI is stated in the prerequisites of the `Ready` TASK-062 specification.
3. O10b was decided before the Research API and is implemented (TASK-050).
4. The security and data-integrity audit (TASK-055) is completed (done locally, verdict CONDITIONAL), and its findings are remediated
   or explicitly accepted: SDI-01 is implemented (TASK-069; GitHub CI and Product Owner acceptance pending); SDI-02 is open for a Product Owner decision; nothing is accepted yet.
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
- **Valuation Persistence Consistency:** prevent lost updates from concurrent KV read-modify-write
  of a user's documents (for example two browser tabs). This also covers the TASK-061 capacity
  limits, which are best-effort admission checks rather than atomic quotas, and the TASK-068
  Target Price clear, which can race with a save. Not a 4.0.0 blocker.
- **Valuation Data Backup and Export:** export and backup of Watchlists and Target Prices, which
  currently have no backup or point-in-time recovery. Not a 4.0.0 blocker.
