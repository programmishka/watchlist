# TASK-055 – Security and Data Integrity Audit

**Status:** Done  
**Type:** Project-wide audit and release-risk assessment  
**Target release:** 4.0.0

## 1. Objective

Assess the actual security and data-integrity properties of the current Watchlist implementation, covering both Valuation and Research. Identify demonstrable defects, assess known limitations, and recommend proportionate remediation before release. This is an evidence-driven audit, not an authorization to refactor or migrate production data.

## 2. Preconditions and authoritative sources

Start from the current `develop` baseline after TASK-068 integration. Verify the actual Git state and CI/acceptance status; do not infer acceptance from a task being marked Done. Read CLAUDE.md, ARCHITECTURE.md, docs/ROADMAP.md, applicable ADRs, the Research API and target architecture, development/operations guides, and relevant task records (especially 037–039, 048–050, 054, 060–068). Resolve discrepancies against current source and tests; historical reports are evidence, not current implementation specifications.

Record the audited commit, runtime and dependency versions, and any unverified prerequisites. Preserve the native-first infrastructure policy and the existing architecture unless a separate decision authorizes change.

## 3. Authentication and authorization

- Inventory every HTTP route and method, including the new Target Price DELETE and all Research endpoints. Map authentication, identity derivation, authorization, input validation, service and storage boundaries.
- Inspect Cloudflare Access JWT verification: signature, allowed algorithms, issuer, audience, expiry and other applicable claims, key selection and rotation, malformed tokens, missing configuration, and fail-closed behavior. Check whether local development bypasses can reach a deployed build.
- Verify that client-supplied identities cannot select another user's resources; test case- and Unicode-distinct identities and the TASK-054 493-byte UTF-8 limit, including direct internal calls.
- Inspect the SvelteKit 3 `cloudflare:workers` binding migration, missing bindings, and production versus development behavior. Do not equate an unauthenticated 401 with proof that authenticated production access works. Carry the authenticated built-Worker test to TASK-056 if not already demonstrated with synthetic credentials.
- Review same-origin/CSRF behavior, cookies and headers where applicable, direct Worker URLs and Access bypass possibilities. Separate source/config evidence from remote operational guarantees.

## 4. Input, API and browser security

Review all trust boundaries: decoded path parameters, query parameters, JSON bodies, headers, provider responses, stored documents, and RPC arguments. Verify validation before expensive work or storage access, byte versus character limits, malformed Unicode, unknown fields, numeric bounds/non-finite values, symbol grammar, and error mapping. Confirm the existing 4 KiB and Research 8 KiB body limits against actual route behavior, including requests without trustworthy Content-Length. Inspect resource exhaustion from oversized or repeated requests, provider fan-out, and pagination.

Review Research notes, source URLs, company names, error messages and other untrusted text for XSS, unsafe URL schemes, credential-bearing URLs, unsafe HTML, and external link handling. Check SQL parameterization, object-key/prototype hazards, SSR state isolation, and unintended client exposure of server-only data. Review cache behavior for user-specific responses, error/log redaction, and security headers. Test only relevant, bounded cases using synthetic data.

## 5. Valuation data integrity and capacity

Trace all read-modify-write paths for Watchlists and Target Prices, including create/delete/select, add/remove stock, set/clear Target Price, and allocation reads. Verify user isolation and unchanged key layouts.

### 5.1 Concurrent KV mutations

Investigate the known last-writer-wins limitation with deterministic in-memory barriers or local KV fixtures. Cover independent edits, same-symbol set versus clear, add versus remove, create versus delete, and any operations spanning documents. Distinguish stale reads, lost updates, stale responses, partial success and capacity rejection. Show which outcomes are possible and whether existing UI serialization protects only one workspace rather than multiple tabs/devices. Do not present KV as transactional or claim a read-before-write check is atomic.

Assess severity for a single-user/multi-tab workflow and a future multi-user service. Compare keeping KV with explicit limitations, narrowly scoped mitigation, and transactional storage migration only as alternatives. Do not implement any alternative or introduce locks, counters or new storage resources.

### 5.2 Capacity and legacy data

Verify the existing 50 Watchlists/user, 1,000 stocks/Watchlist and 5,000 stored Target Prices/user limits against actual implementation. Check boundary and over-limit legacy behavior, allowed non-growing operations, clearing entries, retained prices for removed stocks, and maximum serialized sizes. Distinguish document-size bounds from aggregate workload, provider calls and request-rate bounds. Assess whether best-effort admission remains adequate under concurrent writes and whether legacy oversized data can be handled without truncation.

Investigate historical lowercase/non-standard symbols and Target Price keys. Use synthetic fixtures for lowercase-only, uppercase-only, colliding keys, invalid legacy symbols and retained prices for removed stocks. Verify whether rows and API responses accurately reflect a clear operation and whether success can be reported while a legacy value remains. Compare exact-key removal, canonicalization and explicit migration as possible remedies; never silently merge colliding keys or discard values. Do not inspect production KV. Record that actual legacy-data prevalence is unknown unless already established by approved evidence.

### 5.3 Financial correctness

Review missing versus confirmed zero values (dividend yield, distance and allocation), invalid prices, rounding, currency conversion, stale/partial provider results and Target Price clear semantics. Check that failed mutations do not falsely update committed UI state or invalidate unrelated data. Preserve accepted financial formulas; report defects rather than changing them.

## 6. Research transactional integrity

Review the app-to-storage trust boundary and the private Worker RPC surface. Verify one object per validated user, EU namespace selection, fail-closed binding/jurisdiction behavior, no unintended public routes in committed config, and isolation across users and symbols. Remote exposure and physical residency are not proven by local tests.

Inspect schema initialization/migrations, rejection of newer schemas, parameterized SQL, transactionSync boundaries and rollback sentinels. Check that validation, optimistic concurrency, generation-aware revisions, retry keys, counters, summaries and review writes remain atomic. Verify no partial writes on rejection, retry replay versus conflicting payloads, stale revision rejection, concurrent independent appends and edits, and read-after-write behavior.

Review 1,000-symbol and 200-review limits, the 500,000,000-byte budget, actual databaseSize checks, neutral/shrinking edit policy and counter consistency. Assess logical versus physical size and known limits of the budget. Inspect history cursor bounds, generation/revision binding, historyChanged behavior, current review and earnings anchor selection, historical snapshots, and stale client responses. Confirm Research is independent of Valuation allocation.

Review recovery risks identified by TASK-048b: revisions and retry records can roll back, generation renewal must be an explicit recovery step, and time-based bookmarks/undo/retention remain unverified. Carry operational recovery procedures to TASK-056; do not restore or mutate remote objects.

## 7. Dependencies, CI and operational boundaries

Run the existing standard `npm audit --audit-level=high` gate and inspect current dependency/lockfile state, including the recent Vite security fix and exact Cloudflare adapter pin. Distinguish installed, bundled and reachable code and development/build exposure. Do not assume devDependencies are absent from production bundles. Report remaining findings; no forced updates, overrides, or exceptions.

Review CI workflow permissions, SHA-pinned actions, untrusted PR handling, artifact privacy, required CI Gate behavior and CodeQL Default Setup assumptions. Review the documented Dependabot neutral-CodeQL limitation and native secret scanning/push protection. Record actual remote evidence only if available via authorized read-only access; otherwise mark unverified. Check tracked configuration and relevant history for potential secret exposure using existing tools where available, without reproducing secret values. Revisit the previously reported Access UUID and prose false-positive findings; do not infer the UUID's origin or rewrite Git history.

Review deployment ordering, compatibility of app/storage versions, production configuration and local-only secrets. Do not enable deployment or change GitHub/Cloudflare settings. TASK-065 owns continuous deployment; TASK-056 owns operational readiness and recovery.

## 8. Audit method and verification

Use source inspection, existing tests, and small controlled experiments with synthetic data. Prefer targeted tests over repeated full-suite runs. Temporary diagnostic fixtures/scripts must stay outside the repository or be removed before completion. Do not attack live services, access production data, use real credentials, perform load tests against remote resources, or make remote changes.

Run targeted unit/integration/E2E checks for the investigated risks where useful, plus applicable check/lint/build and audit commands. Full regression verification remains GitHub CI; do not trigger it yourself. A documentation-only audit does not require full local suites. Record exact commands, results, environment, limitations and any negative controls. Distinguish observed defects, reproduced risks, source-derived findings and hypotheses. Do not treat passing tests or absent scanner findings as proof of security.

## 9. Findings and release decisions

Create one concise report: `docs/architecture/security-and-data-integrity-audit.md`. Include scope and baseline, trust-boundary/route inventory, evidence and prioritized findings, existing mitigations, residual risks and recommended next actions.

For each finding record ID, severity (Critical/High/Medium/Low/Informational), affected component, preconditions, impact, likelihood/exposure, evidence (file/function/test or experiment), confidence, recommended remediation and proposed owner/task. Separate severity from release-blocking status. Identify which findings require correction before 4.0.0, which need explicit risk acceptance, and which can be deferred. Do not invent risk acceptance. Explicitly disposition each known carry-forward issue from sections 3–7, including those not reproducible or not verified.

Provide a short release recommendation: READY FOR NEXT REVIEW, CONDITIONAL, or BLOCKED, with reasons. This is an audit verdict, not release approval. If a serious issue is found, report it promptly and propose a narrow remediation task; do not silently fix it.

## 10. Documentation and scope constraints

- Audit report and task completion record are the primary deliverables. Update docs/ROADMAP.md with concise findings, proposed follow-up tasks and release gates.
- Update existing architecture/ADR text only if a factual description is demonstrably wrong; do not append a task log to ARCHITECTURE.md or change accepted decisions without approval.
- No production code, permanent test, dependency, CI, runtime configuration, storage schema or API changes in this audit. Propose permanent regression tests with remediation tasks where appropriate.
- No new frameworks, security infrastructure or extensive duplicate documentation.
- No production inspection, deployment, remote mutations, staging, commits, pushes or merges.

## 11. Acceptance criteria and completion report

1. Both Valuation and Research, all routes and relevant trust boundaries are covered.
2. Known KV concurrency, capacity and legacy-symbol issues have explicit evidence-based dispositions.
3. Research transaction, revision, retry, isolation, budget and recovery properties are assessed.
4. Authentication, API validation, dependency and operational security are assessed with limitations stated.
5. Findings are prioritized with concrete remediation options and release implications; no unapproved risk acceptance.
6. Verification evidence and unverified areas are clearly recorded.
7. Existing documentation remains coherent and concise; no unauthorized changes.

Mark TASK-055 Done only when the audit deliverables are complete; Done means local technical completion, not Product Owner acceptance or release readiness. Report changed files, findings by severity, release blockers, decisions required, checks executed and CI pending. Stop before remediation or TASK-056. The Product Owner decides whether follow-up tasks must precede TASK-056.

## 12. Completion record

Local technical completion only. GitHub CI, CodeQL and Product Owner acceptance are pending, and
**Done is not release approval**. The audit stopped before any remediation and before TASK-056.

**Deliverable.** [`docs/architecture/security-and-data-integrity-audit.md`](../architecture/security-and-data-integrity-audit.md):
baseline, route and trust-boundary inventory, prioritized findings with the fields required by §9,
verified mitigations, Research assessment, disposition of every carry-forward item of §3 to §7, residual
risks, release implications and the verification ledger.

**Changed files.** `docs/architecture/security-and-data-integrity-audit.md` (new),
`docs/tasks/055-security-and-data-integrity-audit.md` (status and this record), `docs/ROADMAP.md`
(TASK-055 status, findings, proposed follow-ups, release gate) and `docs/README.md` (one index row). No
production code, permanent test, dependency, CI, configuration, schema or API was changed;
`ARCHITECTURE.md` and the ADRs were not edited, because no statement in them was found to be
demonstrably wrong.

**Verdict: CONDITIONAL.** Findings by severity: Critical 0, High 0, **Medium 2**, Low 5, Informational 6.

- **SDI-01 (Medium).** `DELETE /api/watchlists/active` deletes the server-side active Watchlist, so a
  stale page that confirmed "A" can delete "B" (reproduced without any race).
- **SDI-02 (Medium).** KV lost updates and stale admission reproduced for every same-document pair;
  `addStock` holds a stale snapshot across the Yahoo call, widening its window; limits are never exceeded.
- **Low:** SDI-03 legacy non-canonical symbols (save and clear appear successful without effect;
  prevalence unknown), SDI-04 no security headers or `Cache-Control` on Valuation and error responses
  (and an overbroad sentence in `research-api.md`), SDI-05 no JWT algorithm allowlist or required `exp`,
  SDI-06 opt-in per-handler authentication, SDI-07 unmeasured provider and request-rate bounds.
- **Research:** no defect found in storage, API or client handling.

**Release blockers and decisions required (none decided here).** SDI-01 and SDI-02 need a Product Owner
correction or explicit risk acceptance before 4.0.0; SDI-03 needs the owner's read-only prevalence check
first. The Product Owner also decides whether the proposed follow-ups (a narrow explicit-target deletion
task, an optional add-stock window task, a legacy-symbol task and a small hardening task for
SDI-04 to SDI-06) precede TASK-056. No risk acceptance was invented.

**Checks executed locally.** `npm audit --audit-level=high` (0 vulnerabilities); targeted unit suites
(`src/lib/server`, `src/routes`, `src/hooks.server.spec.ts`, `src/research-store`, `src/lib/shared`,
`scripts`): 57 files, 1,586 tests passed; `npm run test:integration`: 14 files, 95 tests passed;
`npm run check` (0 errors, 0 warnings), `npm run lint` and `npm run build` passed; a local `wrangler
deploy --dry-run` bundle and a local `wrangler dev` run of the built Worker without secrets; temporary
experiments with synthetic data outside the repository (removed). **Not run:** Playwright (no UI or
contract change), the complete suites, anything remote.

**Pending in GitHub CI and not claimed:** every CI job, CodeQL, and all remote repository and Cloudflare
settings.

**Deviations and limitations.** No authenticated GitHub or Cloudflare access was available and an
unauthenticated GitHub API request returned *Not Found*, so remote evidence is marked unverified. No
secret scanner is installed; a masked pattern scan replaced it. Local Node.js was v26.8.1 against CI's
24.24.0. Production KV and the deployed Worker were not and must not be inspected, so legacy-data
prevalence and real KV propagation are unknown. The authenticated built-Worker round trip stays with
TASK-056.

