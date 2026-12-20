# TASK-074 — Market Data Provider Resilience

**Status:** Ready  
**Related finding:** SDI-07 (TASK-055); TASK-056 Phase A  
**Prerequisites:** TASK-073 local implementation; current develop baseline. Verify and report outstanding CI/acceptance rather than assuming it.  
**Next:** TASK-056 Phase B (separate authorization).

## 1. Objective

Make market-data retrieval bounded and predictable for large Watchlists and provider failures while preserving the existing Valuation and Research architecture. Prefer native capabilities and minimal changes. Do not claim production readiness from local measurements alone.

## 2. Baseline and evidence

Read CLAUDE.md, ARCHITECTURE.md, the security audit, TASK-056, relevant ADRs, provider adapters and tests. Verify the actual installed yahoo-finance2 version and its supported request options. TASK-056 reported a single quote request for up to 1,000 symbols, approximately 9 KB for typical symbols and 23 KB for maximum-length symbols, no explicit timeouts or retries, and an unverified 10 ms Free-plan CPU budget. Treat these as reported observations, not verified platform guarantees. Confirm the exact current call graph, including symbol resolution, FX and any library-internal retries or authentication requests.

## 3. Analysis and implementation gate

Check official Cloudflare limits and provider/library documentation. Distinguish inbound URL limits from outbound fetch limits, CPU time from elapsed time, and logical provider calls from actual network subrequests. Measure encoded request sizes using synthetic symbols, including separators and escaping. Establish the baseline for empty, small and maximum-size Watchlists. Do not make live Yahoo requests without separate approval.

Propose and justify a batch-size limit, encoded URL budget, concurrency limit, per-request timeout and overall composition deadline. Use conservative bounds where documentation is absent and label assumptions. If the existing architecture cannot support these bounds without material contract changes, additional infrastructure, a paid plan or reduced supported capacity, stop and request approval. Otherwise implement the narrow solution below and report the chosen values and rationale.

## 4. Bounded market-data retrieval

- Keep the existing provider interface where practical; place Yahoo-specific batching and transport handling at the provider boundary.
- Preserve the existing maximum of 1,000 stocks per Watchlist and legacy-data handling; never silently truncate symbols.
- Partition requests deterministically using both symbol count and actual encoded URL size, accounting for fixed overhead. Preserve existing deduplication and symbol identity semantics. Handle a single symbol that cannot fit safely without looping or issuing an oversized request.
- Keep small Watchlists on the existing single-batch path when possible; empty Watchlists must not trigger provider requests.
- Bound parallel requests and total request fan-out, including FX and library-internal requests where controllable. Do not use unbounded Promise.all over batches. Quantify worst-case calls and compare with applicable Free-plan limits. Do not introduce global rate-limit infrastructure or claim an account-wide rate guarantee from per-request bounds.
- Use supported cancellation/timeout mechanisms (e.g. AbortSignal where supported). Verify that timeouts cancel actual transport work rather than merely abandoning a promise. Apply a bounded overall deadline so sequential batches cannot multiply latency without limit. Stop launching work after the deadline; preserve completed results.
- No automatic retries, backoff framework, circuit breaker, new cache or additional provider. Verify whether the library itself retries; report any uncontrollable behaviour.

## 5. Partial failure and financial integrity

Preserve successful batches when another batch fails, times out or returns incomplete data. Merge results by the existing symbol identity, never by response position. Handle missing, duplicate, unexpected and out-of-order results according to existing contracts; never attribute data to the wrong symbol. Preserve the existing distinction between unavailable values and confirmed zero (TASK-060), existing FX semantics, Target Prices, Distance and Savings Amount rules. Do not fabricate financial values, substitute stale values silently, or modify allocation formulas. Use existing warnings and diagnostics; if current contracts cannot express a failure honestly, stop for a decision before changing them. Preserve current behaviour for total provider failure and symbol admission unless an identified defect requires explicit approval.

## 6. Resource and operational assessment

Measure representative and worst-case synthetic compositions, including mixed currencies, maximum-length symbols, partial failures and legacy over-limit data. Record request counts, encoded sizes, maximum concurrent calls, elapsed time and local CPU measurements where available. Do not equate local CPU measurements with Cloudflare billing or the Free-plan CPU limit. Identify what must be measured remotely under TASK-056 Phase B. Provide a bounded remote experiment proposal with request budget, stop conditions and expected cost; no remote execution in this task.

## 7. Regression tests

Use existing test conventions and deterministic fake transport, deferred promises or controlled clocks. Cover:

- Empty/single/small Watchlists, exact batch boundaries and 1,000 symbols; maximum encoded URL length and oversized single-symbol handling.
- No dropped or duplicated symbols, response ordering and identity, mixed currencies, and no unnecessary FX calls.
- Concurrency and total-call bounds, timeout cancellation, overall deadline and no new work after expiry.
- Partial and total failures, missing or malformed quotes, out-of-order completion, and preservation of successful data.
- Existing unavailable/zero semantics, Target Prices, allocation, symbol admission and user isolation.
- Negative controls demonstrating that the new tests detect an unbounded or incorrectly merged implementation where practical.

No arbitrary sleeps, increased test retries/timeouts or weakened assertions. Do not add a generic test framework.

## 8. Verification policy

Run targeted provider, application, domain and affected route/client tests; run targeted E2E only where observable behaviour changes. Run npm run check, npm run lint, npm run build and npm audit --audit-level=high. Run storage integration only if an affected contract warrants it. Preserve failure logs/traces before reruns. Delegate complete regression, coverage, CodeQL and CI Gate to GitHub CI. Report local checks separately from pending CI; no repeated full local suites.

## 9. Documentation

Update existing ARCHITECTURE.md provider and resource-limit sections, relevant operational diagnostics/development guidance, the SDI-07 audit entry (append remediation evidence without rewriting original findings), ROADMAP.md and this task record. Record actual bounds, timeout semantics, partial-failure behaviour, costs and limitations. Keep documentation concise and avoid a new standalone guide or ADR unless a genuinely new architectural decision requires approval.

Carry forward TASK-056 Phase B remote resource measurements and all TASK-073 recovery/deployment requirements unchanged. Do not mark SDI-07 fully resolved if platform compatibility remains unverified.

## 10. Acceptance criteria

1. Provider requests are bounded by justified size, concurrency and deadline rules; no silent truncation.
2. Existing small-Watchlist behaviour and financial semantics remain intact.
3. Successful results survive partial failures; no fabricated data or symbol misattribution.
4. No unnecessary provider calls, uncontrolled new retries or new infrastructure.
5. Deterministic regression tests and required local checks pass.
6. Worst-case resource estimates and remote verification gaps are explicitly documented.
7. Any unresolved capacity or contract issue is escalated to the Product Owner rather than silently accepted.

## 11. Scope and completion

No new dependencies, paid services, storage schemas, Research changes, CI weakening, Cloudflare/GitHub settings changes, production data access, deployments or live provider load testing. No Git-state changes (including stash, staging, commits, pushes or merges). Work on the Product Owner's existing TASK-074 branch. Mark Done only for actual local technical completion; acceptance and CI are separate. If blocked, retain Ready and report decisions needed. Include changed files, selected limits, measurements, tests, deviations, residual risks and proposed remote verification in the completion record. Stop before TASK-056 Phase B, TASK-057 and TASK-065.
