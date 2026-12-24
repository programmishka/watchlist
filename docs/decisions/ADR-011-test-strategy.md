# ADR-011: Layered test strategy

- **Status:** Accepted
- **Origin:** TASK-001 (Vitest), TASK-018 (Playwright), TASK-025 (worker count), O14 (Research integration tests, approved 2026-12-11)
- **Implementation:** Unit, E2E and Research integration layers implemented (the integration layer by TASK-049: `npm run test:integration`, `@cloudflare/vitest-plugin` as an exact pin, real `workerd` and SQLite, plus a cross-script project; pinned at 1.10.2, raised to 1.11.1 by TASK-066 for the `miniflare` advisories). Since TASK-063 all layers also run in GitHub Actions CI on every pull request into and push to `develop` and `main`.
- **Recorded:** by TASK-059 from the pre-TASK-059 `ARCHITECTURE.md` §27, `CLAUDE.md` and the TASK-048a/048b reports

## Context

Business rules need fast, deterministic tests. Browser workflows need regression protection.
Neither should depend on Cloudflare, Yahoo or Frankfurter. Research storage guarantees
(transaction atomicity and isolation, unique indexes) are platform properties that fakes cannot prove.

## Decision

1. **Vitest** unit and application tests (`npm run test`): pure functions, services with fakes,
   adapters with fake clients, authentication with local keys, routes and client logic. No network
   or cloud access.
2. **Playwright** browser tests (`npm run test:e2e`, `tests/e2e/`), organized by user concern, with
   desktop and mobile projects. Every `/api/*` call is **intercepted in the browser**. Workers are
   pinned to 4, based on measured flakiness at higher parallelism.
3. Real Cloudflare, KV and provider behaviour is checked by a **manual post-deployment smoke test**.
4. **Research storage (accepted, not implemented):** isolated real-`workerd` integration tests with
   `@cloudflare/vitest-plugin@1.10.2` (exact pin) in a separate configuration
   (`npm run test:integration`), leaving `npm run test` unchanged.

## Rationale

Each layer tests what it can prove cheaply. Only real `workerd` with SQLite can demonstrate
rollback, transactional isolation under concurrent requests and atomic uniqueness.

## Alternatives considered

- `@cloudflare/vitest-pool-workers@0.23.0` was rejected: it is deprecated and required lowering the
  compatibility date (TASK-048a).
- A scripted `wrangler dev` harness remains the fallback for end-to-end storage checks.

## Consequences and limitations

- There are no automated tests against production infrastructure.
- The Research plugin brings a second (beta) miniflare/workerd copy, and CI on a clean runner is
  untested (accepted risk). *Resolved by TASK-063:* GitHub Actions runs all three layers on clean
  Ubuntu runners; the Research integration suite has passed there since the first CI run.

## Related

`ARCHITECTURE.md` §15.1; `docs/development/development-guide.md`; [ADR-013](ADR-013-research-durable-object-storage.md).
