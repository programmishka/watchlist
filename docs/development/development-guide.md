# Development guide

How to set up, run, test and verify the project locally. Architecture is described in
[`ARCHITECTURE.md`](../../ARCHITECTURE.md). Agent working rules are in
[`CLAUDE.md`](../../CLAUDE.md).

## Prerequisites

- Node.js 22.17 or newer and npm. The dependencies' `engines` ranges in `package-lock.json` require
  at least 22.17 (SvelteKit 3; ESLint needs 22.13), and `.npmrc` sets `engine-strict`. CI uses
  Node.js 24 LTS ([Continuous integration](#continuous-integration)).
- No Cloudflare account is needed for local development.
- **macOS: keep the checkout outside folders managed by iCloud Drive** (*Desktop & Documents
  Folders*; use something like `~/Developer/` instead). Observed in a checkout under `~/Documents`:
  a process outside the dev server changes the metadata of freshly generated `.svelte-kit` files
  seconds after each dev-server start. Vite reports that as a file change and reloads every open
  page, which loses unsaved state in manual use and broke browser tests mid-run before HMR was
  disabled for them. The writing process was not identified
  ([E2E reliability investigation](e2e-reliability-investigation.md)).

```sh
npm install
npx playwright install chromium   # one-time, for browser tests
```

## npm scripts

All commands are defined in `package.json`:

| Command | What it does |
| --- | --- |
| `npm run dev` | Supervised: the private Research storage Worker, then the Vite dev server (synthetic local user, local KV) |
| `npm run dev:valuation` | Vite dev server alone (Valuation only; no storage Worker) |
| `npm run build` | `wrangler types --check`, then `vite build` (runs `clean` first) |
| `npm run preview` | Supervised: the storage Worker, then the built application Worker under local `workerd` on port 4173 |
| `npm run preview:valuation` | The built Worker alone (Valuation only) |
| `npm run check` | `wrangler types --check`, `svelte-kit sync`, `svelte-check` (runs `clean` first) |
| `npm run check:watch` | `svelte-check` in watch mode |
| `npm run test` | Vitest unit and application tests, single run |
| `npm run test:unit` | Vitest in watch mode |
| `npm run test:coverage` | The same unit and application tests, single run, with V8 coverage (text summary and HTML report in `coverage/`) |
| `npm run test:integration` | Research storage tests on real `workerd` and SQLite (bundles the storage Worker first) |
| `npm run test:e2e` | Playwright browser tests (starts `npm run dev:valuation` automatically) |
| `npm run test:e2e:ui` | Playwright interactive UI mode |
| `npm run lint` | `prettier --check .` and `eslint .` |
| `npm run format` | `prettier --write .` |
| `npm run gen` | Cleans `.svelte-kit`, then regenerates `worker-configuration.d.ts` from **both** Wrangler configurations |
| `npm run deploy` | Ordered, fail-fast production deployment: build, storage Worker, then application (human-controlled; see [deployment](../operations/deployment.md)) |
| `npm run clean` | Removes `.svelte-kit` (used automatically by `prebuild`/`precheck`) |

Use these scripts rather than reproducing their steps by hand. Do not delete `.svelte-kit` manually:
`build` and `check` clean it where required, because `wrangler types --check` fails while
`.svelte-kit/cloudflare` exists.

Prettier ignores `ARCHITECTURE.md`, `CLAUDE.md` and `docs/` (see `.prettierignore`). `README.md`
and all code are formatted.

## Local runtime modes

```text
npm run dev               → storage Worker + app; synthetic user "local-development-user", real local KV
npm run dev:valuation     → app only (Valuation); Research calls fail generically
npm run preview           → storage Worker + built app; production authentication path (401 without a token)
npm run preview:valuation → built app only
```

- **`npm run dev`** authenticates every request as `local-development-user`. This identity is chosen
  only through SvelteKit's build-time `dev` flag; no header, cookie or query parameter can select
  it, in development or in production. Server code reads every binding as `env` from
  `cloudflare:workers`; in `vite dev` the Cloudflare adapter emulates that module with Wrangler's
  platform proxy, so `WATCHLIST_KV` is Miniflare-backed storage under `.wrangler/`, isolated from
  production, and every feature works locally. Yahoo Finance and Frankfurter are real network calls in this mode.
- **`npm run preview`** runs the *built* Worker, so it follows the production code path. There is no
  Access session locally, so normally every API request is correctly rejected with `401`. This
  verifies the fail-closed path. It is also the place to check the **production document
  Content-Security-Policy**: `vite dev`, and therefore the Playwright suite, relaxes its style
  directives, so a change to `src/app.html`, to inline styles or to the CSP should be loaded under
  `npm run preview` with the browser console checked for CSP violations
  ([ARCHITECTURE.md §12.3](../../ARCHITECTURE.md#123-authentication-boundary-and-http-response-policy)).
- **Authenticated local runs** of the built Worker are possible only with temporary test setup.
  There is deliberately no repository script; the procedure below was used by TASK-072 (KV reads and
  writes, Research append, replay, conflict and user isolation through the production verifier):
  1. Generate a throwaway RS256 key pair in memory or a `/tmp` directory (never in the repository)
     and serve its public JWK set at `http://127.0.0.1:<port>/cdn-cgi/access/certs` from a small
     local HTTP server.
  2. Start the storage Worker as `npm run preview` does
     (`npx wrangler dev -c src/research-store/wrangler.jsonc --port 8801 --persist-to <tmp>`), then
     the built app with local-only values:
     `npx wrangler dev .svelte-kit/cloudflare/_worker.js --port 4173 --persist-to <tmp>
     --var ACCESS_TEAM_DOMAIN:http://127.0.0.1:<port> --var ACCESS_AUD:<synthetic-aud>
     --var RESEARCH_STORE_JURISDICTION:LOCAL_DEVELOPMENT_ONLY_DEFAULT_NAMESPACE`.
  3. Sign synthetic tokens (issuer = that URL, audience = the synthetic AUD, a future `exp`, a
     synthetic `sub`) and send them as `Cf-Access-Jwt-Assertion`; mutations also need a same-origin
     `Origin` header.
  4. Stop both processes and delete the key material and the temporary state directories.

  Use synthetic identities only, never commit keys, tokens or local values, and never point a
  deployed Worker at such a JWKS. It is never a production mechanism: production verifies tokens only
  against the Cloudflare Access JWKS named by its Secrets. The verifier itself is covered by unit
  tests that sign real JWTs against a local JWKS. Real Access behaviour (login, allowlist, session
  expiry, key rotation) can only be observed after deployment.

### The supervised two-Worker workflow (`scripts/dev.mjs`)

Research storage lives in a second, private Worker (`src/research-store/`). `npm run dev` and
`npm run preview` start it first, wait until its port accepts connections, then start the app, and
wait for the app the same way.

- **Ports:** storage Worker `8801` (inspector `9230`), app `5173` (dev) or `4173` (preview; inspector
  `9231`). The supervisor refuses to start when one of these ports is already in use and never
  touches a process it did not start.
- **Failure and shutdown:** if either process exits or does not become ready within 90 seconds, the
  other is stopped and the command exits non-zero. `Ctrl-C` (and `SIGTERM`/`SIGHUP`) stops the
  process groups the supervisor started and nothing else. Process groups are POSIX-only
  (macOS and Linux).
- **State:** the storage Worker persists under `.wrangler/research-store-state`. Local Valuation KV
  data in `.wrangler/state` is not touched. Do not delete either directory casually.
- **Recovery Secrets locally:** the storage Worker's required `RESEARCH_STORE_RECOVERY_EPOCH` and
  `RESEARCH_STORE_HOLD` ([ADR-017](../decisions/ADR-017-research-recovery-gate.md)) are passed as
  synthetic values (`E-20000101T0000Z`, `off`) in the environment of its `wrangler dev`, which Wrangler
  binds as Secrets. A standalone `wrangler dev -c src/research-store/wrangler.jsonc` without them
  starts, but every Research object stays closed (`configuration_invalid`). The local storage Worker
  has no point-in-time recovery, so a recovery plan cannot be exercised there.
- **Verification hook:** `node scripts/dev.mjs dev --run "<command>"` runs a command once both are
  ready (it receives `DEV_BASE_URL`), tears everything down and exits with the command's status.
- **Jurisdiction locally:** `workerd` cannot emulate Durable Object jurisdictions. `npm run dev`
  uses the default namespace because SvelteKit's build-time `dev` flag is true; `npm run preview`
  passes the visibly named value `LOCAL_DEVELOPMENT_ONLY_DEFAULT_NAMESPACE` for
  `RESEARCH_STORE_JURISDICTION` with `--var`. Neither can be selected by a request, and the value
  is absent from every committed deployment configuration (a unit test enforces this). Deployed
  Workers require the committed value `eu` and otherwise fail closed.

The Research REST API ([`research-api.md`](research-api.md)) reaches the store in both modes. Do not
add a permanent test or administrative route for manual experiments; use the API with a synthetic
user.

## Generated Cloudflare types

`worker-configuration.d.ts` is generated by `npm run gen` from **both** Wrangler configurations
(`wrangler.jsonc` and `src/research-store/wrangler.jsonc`) and must not be edited by hand. The
two-configuration run is what types the cross-script binding as
`DurableObjectNamespace<ResearchStore>`. `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` appear on `Env`
because `wrangler.jsonc` declares their names under `secrets.required`. Never add placeholder values
to `vars` to influence generated types.

`npm run gen` removes `.svelte-kit` first: with `.svelte-kit/cloudflare` present Wrangler also emits
a `mainModule` declaration, so the output (and its hash) would differ and `wrangler types --check`,
which `check` and `build` run, would report the file as out of date. `check` and `build` need no
extra arguments: the generated header records both configurations.

## Testing

### Unit and application tests (Vitest)

```sh
npm run test
```

Tests live next to the code (`*.spec.ts` under `src/`). They need no network access, Cloudflare,
KV, Yahoo or Frankfurter: repositories, providers and the client API are replaced by test doubles.
Business logic changes require unit tests. Under Vitest, `vite.config.ts` omits the Cloudflare
adapter (it would otherwise start a local platform proxy) and resolves `cloudflare:workers` to
`cloudflareWorkersTestDoubles.ts`; route and hook tests run a handler inside its `withEnv(bindings, …)`.

**Coverage** (`npm run test:coverage`, configured in `vite.config.ts`): V8 coverage of this unit and
application suite only. Its scope is every production module under `src/` and `scripts/`, so
untested modules count as 0 %. Test files, `*.d.ts` and the test-support modules
(`*TestFixtures.ts`, `*TestDoubles.ts`) are excluded. Coverage **excludes** the workerd integration
tests and the browser tests. The Research storage Worker (`src/research-store/`) and the Svelte
components are therefore tested much more thoroughly than the low figures suggest: the integration
suite covers the storage Worker, and the browser tests cover the components. The figures are
informational. There is no threshold and no regression rule.

### Research storage integration tests (Vitest on real `workerd`)

```sh
npm run test:integration
```

These tests run the storage Worker's Durable Object on real `workerd` with real SQLite, through
`@cloudflare/vitest-plugin` (exact version `1.11.1`; the deprecated `vitest-pool-workers` is not
used). They are a separate configuration (`vitest.integration.config.ts`) so `npm run test` keeps
its Node runtime. A fake `sql` object would prove nothing about atomicity, so none is used here.

- **`storage` project** (`tests/integration/`): the storage Worker is the test's main Worker. It covers
  the schema and migrations, the shared lifecycle through persistence (including a seeded
  model-based comparison against the pure functions), revisions and concurrency, retries, capacity,
  the storage budget, rollback, pagination, isolation, the recovery simulation, the adapter, and
  SQL cost measurements. `tests/integration/worker.ts` is a test-only entry that exports the
  production class plus a subclass with tunable limits, so exact capacity and budget boundaries are
  tested with tiny limits, and `RecoverableResearchStore` for the recovery gate
  (`recovery-gate.test.ts`, ADR-017): per-object recovery configuration and a **simulated**
  point-in-time recovery (arming and restarts are recorded; the test replaces every table itself),
  because `workerd` implements neither PITR nor jurisdictions. The project's `wrangler.jsonc` sets a
  synthetic epoch and `RESEARCH_STORE_HOLD: off`; the cross-script bundle gets the same bindings. Calls
  refused by a closed gate make `workerd` print `uncaught exception` lines; they are expected and do not
  fail the run.
- The `storage` project also covers the **HTTP-to-storage boundary** (`tests/integration/research-api.test.ts`): the real
  `+server.ts` Research handlers, application services and repository adapter run against the real Durable Object.
  `#lib` resolves through `package.json` `imports`; the project aliases a test-only `$app/env` stub (`dev: true`, because
  local `workerd` cannot emulate jurisdictions), and each handler runs inside workerd's `withEnv` with the test bindings.
  Authentication is not part of it (the hook runs before the route), so tests inject `locals.user`.
- **`cross-script` project** (`tests/integration-cross/`): the caller Worker has no Durable Object
  class; its binding resolves to the storage Worker bundled by `scripts/bundle-research-store.mjs`
  (`wrangler deploy --dry-run`, which contacts nothing; it runs automatically as
  `pretest:integration`).
- Calling a Durable Object method that deliberately throws makes the pool report an unhandled error.
  Tests that provoke one call it inside `runInDurableObject`; the single filtered exception is the
  "refuses to start on a newer schema" test (see the config).
- The plugin brings its own, newer Miniflare/`workerd` copy (a beta), accepted by decision O14. CI
  runs the suite on a clean Linux runner (the *Storage Integration* job). It has passed there since
  the first CI run ([TASK-063 record](../tasks/063-github-continuous-integration.md)).
- Test-file `console` output is not forwarded; the measurement test publishes its report as a test
  annotation (run it with `--reporter=verbose`).

### Browser tests (Playwright)

```sh
npm run test:e2e        # headless
npm run test:e2e:ui     # interactive
```

- Specs live under `tests/e2e/`, organized by user concern (`watchlist-tabs.spec.ts`,
  `watchlist-table.spec.ts`, `target-price.spec.ts`, `stock-cards.spec.ts`, …). Shared fixtures and
  route helpers are in `tests/e2e/fixtures/` and `tests/e2e/support/`.
- Two projects: `chromium-desktop` (1280 × 900) and `chromium-mobile` (375 × 812).
- Every `/api/*` request is intercepted at the browser network boundary, so tests do not depend on
  Cloudflare Access, KV, Yahoo or Frankfurter. `npm run dev:valuation` is started automatically
  (`http://localhost:5173`, reused if already running outside CI). The storage Worker is not needed
  because every `/api/*` call is intercepted.
- Playwright starts that server with `E2E_DISABLE_HMR=1` (`playwright.config.ts`), which turns off
  Vite's HMR (`vite.config.ts`): changed files are still picked up by the next navigation, but no
  update or full reload is pushed into a page under test. Such reloads caused the intermittent
  local failures recorded from TASK-049 to TASK-053 ([investigation](e2e-reliability-investigation.md)).
  A manually started dev server that Playwright reuses keeps HMR, so for reliable local runs stop it
  and let Playwright start its own. Do not run `check`, `build` or `gen` in the same workspace
  during a browser run: they delete `.svelte-kit`.
- Import `test` and `expect` from `tests/e2e/support/test.ts`, not from `@playwright/test`: it adds an
  automatic default Research mock (every stock of a mocked Watchlist is *Not assessed*), because the page
  always requests Research summaries. Research specs install `mockResearch` from
  `tests/e2e/support/researchRoutes.ts` with their own handlers, which take precedence; a handler may
  return `RESEARCH_NETWORK_FAILURE` to simulate a lost response. The Research specs are
  `research-indicators`, `research-drawer` and `research-layout` (measured fit and review screenshots,
  attached to the report).
- Accessibility regression checks live in `accessibility.spec.ts` (TASK-075). They run axe through
  `@axe-core/playwright` (a development dependency; never imported by application code, so it is not
  part of the Worker bundle) restricted to the rules fixed after the TASK-056 B2 Lighthouse audit:
  `aria-required-children`, `document-title` and `landmark-one-main`. Each scan asserts no violations
  and that every applicable rule actually evaluated a node (it appears in axe's `passes`), and the
  spec keeps role and structure assertions next to axe. Run it alone with
  `npx playwright test accessibility`. When a UI change adds a state or a tablist-like widget, cover
  it here with mocked data; to extend the scan to further rules, add them to the rule list after
  fixing their findings. Never disable a rule or exclude a component to make a scan pass. When
  diagnosing, `new AxeBuilder({ page }).analyze()` without `withRules` lists every violation.
- Destructive confirmations use the application's `ConfirmDialog`, never a native browser dialog
  (TASK-075). The `test` from `tests/e2e/support/test.ts` also has an automatic fixture that fails a
  test in which the page opens any native `alert`, `confirm` or `prompt`. Do not register
  `page.on('dialog')` handlers: Playwright's `dialog.accept()` and `dialog.dismiss()` answer a native
  dialog through the DevTools protocol and never exercise its keyboard behaviour. Answer the
  application dialog with the helpers in `tests/e2e/support/confirmation.ts`
  (`confirmWatchlistDeletion`, `requestWatchlistDeletion`, `answerDiscard`, `confirmationDialog`).
  Keyboard behaviour (initial focus, Enter, Space, Escape, Tab cycling, auto-repeated Enter via
  repeated `keyboard.down('Enter')`, focus return) is covered with real key input in
  `destructive-confirmation.spec.ts`.
- Workers are pinned to 4. Higher parallelism produced intermittent failures on an 8-core machine,
  so change this number only on evidence.
- Under `CI=true` (set by GitHub Actions) the configuration retries a failed test twice, records a
  trace on the first retry, forbids `test.only` and never reuses a running server. With
  `failOnFlakyTests`, a test that passes only on a retry (*flaky*) fails the run, so the retries
  produce diagnostics but never a green result. Locally none of this applies.
- Git metadata capture is disabled (`captureGitInfo`): under CI Playwright would otherwise put
  commit author and committer e-mail addresses and a diff into the report, which CI uploads as a
  public artifact.
- User-visible behaviour changed by a UI task should be covered by a permanent spec. Temporary
  browser scripts are for one-off diagnostics only and must be removed afterwards.

### Verification before completing a change

Local verification is targeted. The complete regression suite runs in GitHub CI
([Continuous integration](#continuous-integration)). The binding rules for agents are in
[`CLAUDE.md`, Verification Policy](../../CLAUDE.md#verification-policy).

```sh
npx vitest run <affected spec files>             # unit and application tests of the change
npm run test:integration                         # when persistence, application services or API boundaries changed
npx playwright test <affected spec files>        # when user-visible behaviour or a frontend workflow changed
npm run check
npm run lint
npm run build
```

Run the complete suites (`npm run test`, `npm run test:e2e`) locally only when the scope, risk or a
dependency change justifies it, or when the Product Owner asks for it. Every pull request into
`develop` runs all of them in CI before the Product Owner decides on the merge.

## Development and pull request workflow

The Product Owner defines requirements, makes material product and risk decisions, reviews
user-facing behaviour where useful and authorizes releases. Routine implementation, verification and
delivery need no further Product Owner involvement. Roles: [agent collaboration](agent-collaboration.md);
binding agent rules: [`CLAUDE.md`](../../CLAUDE.md).

1. **Task.** The Product Owner approves a task marked `Ready`, with its scope and acceptance criteria.
   That is the only routine authorization the implementation needs. It covers no external operation
   (remote resources, production, GitHub settings, workflow runs).
2. **Implementation.** The implementation agent works on the task's branch, makes routine technical
   decisions itself, runs the relevant automated checks
   ([verification](#verification-before-completing-a-change)), updates the affected documentation and
   marks the task `Done` when its criteria and local checks pass.
3. **Report and integration.** The agent writes the [completion report](#completion-report). The
   Product Owner reviews the feature where appropriate, commits, pushes and opens a PR into `develop`.
   CI runs the complete suite; every job (and therefore *CI Gate*) must succeed before the merge,
   which GitHub enforces through the [branch ruleset](#branch-protection). The post-merge run verifies
   `develop`.
4. **Release.** A release PR from `develop` into `main` carries the new version in `package.json` and
   `package-lock.json` (`npm version <x.y.z> --no-git-tag-version`) and reviewed release notes
   `docs/releases/<version>.md` with their `## Delivery` declaration. Merging it is the routine
   deployment authorization; no further approval is needed (ADR-018).
5. **Delivery.** The *Production Delivery* workflow deploys the merged commit after its post-merge CI
   succeeds, runs the read-only preflight and the document-level smoke tests, publishes the release and
   reports in its job summary
   ([automated production delivery](../operations/deployment.md#automated-production-delivery-task-065)).
   The smoke tests cannot reach Research, so after each delivery the Product Owner opens Research once
   and checks Workers Logs for gate failures
   ([requirement 8](../operations/deployment.md#research-storage-deployment-requirements)); this stays
   a short check, not a technical checklist. Failures follow the runbook's
   [failure handling](../operations/deployment.md#failure-handling) and are escalated only when needed.
   Changes the automation refuses, and emergencies, use the manual procedure. The pipeline is enabled
   (2026-12-27); the first real automated delivery is pending (TASK-080 / 4.1.0).

The Product Owner alone commits, pushes and merges, unless a task explicitly states otherwise.

### Task specifications

- **Ordinary changes:** a short specification with the objective, requirements, relevant constraints,
  acceptance criteria and, where useful, out-of-scope items. No mandatory long template, exhaustive
  hypothetical scenarios or copied architecture.
- **Complex or high-risk changes:** add only the design, compatibility, security, migration or
  operational details needed to implement and review safely, and reference the authoritative
  documents instead of copying them.
- Statuses are `Draft`, `Ready` and `Done` ([`CLAUDE.md`](../../CLAUDE.md#task-status)). `Done` is local
  technical completion, not CI verification or Product Owner acceptance; record pending evidence
  explicitly where it matters.

### Risk-based execution

| Change type | Default approach |
| --- | --- |
| **Standard:** UI, presentation, isolated business logic, ordinary bug fixes | One `Ready` authorization; focused automated verification; routine PR and delivery. |
| **Elevated:** persistence or schema, authentication, security, infrastructure, CI/CD | Targeted compatibility and security tests, and an [independent review](#simplicity-and-review) where warranted. Staging or a backup only when the actual risk and the existing release rules justify it. |
| **Critical:** destructive migration, production restore, PITR, data deletion, credential or access changes | Explicit authorization and the applicable runbook ([deployment](../operations/deployment.md), [recovery](../operations/recovery.md)). Never automatic. |

The delivery pipeline uses the same three classes; its path-based minimums and the backup gate are
binding for releases ([risk classes](../operations/deployment.md#risk-classes)).

#### Escalation

The agent resolves routine implementation choices without asking. It escalates only:

- material product ambiguity or scope expansion;
- new dependencies with meaningful trade-offs;
- security, privacy or data-loss risks;
- unexpected failures that cannot be resolved safely within the scope;
- consequential external operations that need authorization.

Questions and approvals are consolidated. The Product Owner is not asked to choose between equivalent
implementation details or to perform technical tests that can be automated safely. Nothing here
relaxes recovery freezes, backup requirements, credential boundaries or production restrictions.

### Simplicity and review

- Before adding an abstraction, dependency, script or infrastructure component, check whether existing
  code or native platform functionality suffices. Prefer straightforward code and reuse; avoid
  speculative extensibility, custom parsers, generalized orchestration and duplicate sources of truth.
- Review depth matches risk. Small changes get a focused self-review. Substantial architecture,
  persistence, authentication, security, CI/CD or complex refactoring changes warrant an independent
  review when practical (a separate review session or the Product Owner); the Product Owner may
  request one at any time. No formal review is required for every task.
- Classify findings as correctness or security defects, concrete simplifications, acceptable
  trade-offs or deferred improvements. Fix material defects and unjustified complexity; avoid repeated
  broad review cycles once the agreed scope is satisfied. Never suppress a legitimate finding or weaken
  tests for simplicity.

### Completion report

Short by default:

- **Outcome:** what changed and why.
- **Verification:** relevant checks passed, failed or not run; which are left to CI.
- **Decisions/limitations:** material deviations, risks or blockers only.
- **Next step:** what the Product Owner actually needs to do, if anything.

For review, add a concise diff summary and the relevant files. Do not repeat the specification, list
every file or test case, or offer alternative workflows unless a real decision is needed. Expand the
report only when complexity or risk warrants it.

## Continuous integration

GitHub Actions runs the existing verification commands in a clean, reproducible environment. The
workflow is [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml), named **CI**. CI only
verifies: it has no deployment trigger, no secrets, no Cloudflare credentials, no remote Cloudflare
bindings and no production data. Production deployment is the separate workflow *Production Delivery*
([`.github/workflows/delivery.yml`](../../.github/workflows/delivery.yml),
[ADR-018](../decisions/ADR-018-automated-production-delivery.md)). It runs only for `main`, uses the
GitHub environment `production`, and is described with its bootstrap in the
[deployment runbook](../operations/deployment.md#automated-production-delivery-task-065). Its logic is
in `scripts/delivery/`, tested by the unit suite (`scripts/delivery/*.spec.ts`, including a static check
of both workflows' trust boundaries).

> **Status:** operational. Commissioned and accepted by the Product Owner with TASK-063: the PR run
> and the post-merge run on `develop` passed. The `main` triggers ran first with the 4.0.0 release
> (PR #38 and the post-merge run on `main`, both successful). Evidence: the
> [TASK-063 record](../tasks/063-github-continuous-integration.md) and
> [TASK-058 §22.1](../tasks/058-production-deployment.md#221-release-commit-tag-and-ci-step-1).

### Triggers

| Event | Scope | What is verified |
| --- | --- | --- |
| `pull_request` | PRs targeting `develop` or `main`; opened, updated (new commits) and reopened | The merge candidate (`refs/pull/<n>/merge`): the PR head merged into the current base |
| `push` | `develop` and `main` | The commit that actually landed on the branch (post-merge) |
| `workflow_dispatch` | Any branch, started by the owner from the Actions tab | The selected branch head |

- PR runs and post-merge push runs are **intentionally distinct**. The PR run checks a merge
  candidate computed when the run started. Other merges can change the base before the PR is
  merged, so the push run verifies the commit the branch really contains.
- `pull_request` is used, never `pull_request_target`. Fork PRs therefore get a read-only token and no
  secrets. The repository's approval policy for outside contributors still applies.
- There are no path filters: every PR and push runs every job (*Dependency Review* runs for every
  PR), so a required check can never be bypassed by the files a change touches.
- Retargeting a PR to another base branch does not start a run (GitHub's default `pull_request`
  activity types). Push a commit, or close and reopen the PR.
- **Concurrency:** one active run per event type and ref (`ci-<event>-<ref>`). A newer push to the
  same PR or branch cancels the superseded run; other PRs, other branches and the PR-versus-push
  pair are never cancelled. A cancelled run ends with a failed *CI Gate*, never a success.

### Jobs

Every job runs on its own fresh runner with its own checkout, `npm ci` and generated files. Nothing
is shared between jobs except npm's download cache, which is read-only input to `npm ci`.

| Job (check name) | Commands | Events | Time limit |
| --- | --- | --- | --- |
| **Static Analysis** | `npm run gen`, `npm run check`, `npm run lint` | all | 15 min |
| **Unit Tests** | `npm run test:coverage` (the unit suite, once, with coverage; uploads the coverage report) | all | 15 min |
| **Storage Integration** | `npm run test:integration` (real local `workerd` and SQLite) | all | 15 min |
| **Browser Tests** | `npx playwright install --with-deps chromium`, `npm run test:e2e` (both projects) | all | 30 min (test step 20 min) |
| **Build Verification** | `npm run gen`, `npm run build` | all | 15 min |
| **Dependency Audit** | `npm ci`, `npm audit --audit-level=high` | all | 10 min |
| **Dependency Review** | `actions/dependency-review-action` | `pull_request` only | 10 min |
| **CI Gate** | Aggregates the results | all | 5 min |

- **CI Gate** runs whenever the workflow runs (`if: always()`), even when a job failed, was skipped,
  cancelled or timed out. It succeeds only if the six jobs that run for every event report
  `success`, **and** *Dependency Review* reports `success` on a pull request or `skipped` on any
  other event. A failed, cancelled, missing or unexpectedly skipped result fails the gate. It is the
  single required status check of the [branch ruleset](#branch-protection).
- **Generated types:** `worker-configuration.d.ts` is git-ignored, so a clean checkout has none.
  Static Analysis and Build Verification run `npm run gen` first, because `check` and `build` verify
  the file with `wrangler types --check`. Generation uses only the local configuration files and the
  installed `workerd`. It needs no login or remote resource. Unit, integration and browser tests do
  not type-check and do not need the file. `npm ci` runs `prepare` (`svelte-kit sync`) in every job.
- No `continue-on-error`, no changed retries, timeouts, assertions or skip rules. A failed,
  cancelled or timed-out job is never reported as successful. The time limits are generous: in the
  commissioning runs the longest job (Browser Tests) took about 4 to 5 minutes and the others under
  1.5 minutes. Adjust them only from measured durations.

### Environment

| Item | Choice | Reason |
| --- | --- | --- |
| Runner | `ubuntu-24.04` (standard GitHub-hosted, x64) | Explicit label, so the image does not silently move with `ubuntu-latest` (now 26.04). Playwright 1.62 supports it. Free for public repositories; no larger or self-hosted runners. |
| Node.js | `24.24.0` (workflow `env.NODE_VERSION`) | LTS line supported until April 2028 (in maintenance since October 2026). Satisfies every `engines` range in the lockfile (on the 22 line they need at least 22.17) and matches `@types/node ^24`, so it is no runtime upgrade beyond what the project already declares. Pinned exactly; bump deliberately. |
| Install | `npm ci` | Installs exactly `package-lock.json` (with its Linux `workerd`, `esbuild`, `rolldown`, `lightningcss` and `sharp` binaries); never rewrites the lockfile. |
| Cache | `actions/setup-node` `cache: npm` | Caches npm's download directory, keyed by runner OS and architecture and the lockfile hash. `node_modules`, `.svelte-kit`, `.wrangler`, build output and browsers are not cached. |
| Browsers | Repository-pinned Playwright CLI, `--with-deps chromium` | Installs the Chromium build matching `@playwright/test` and its Linux libraries on every run (not cached: restoring takes about as long as downloading). |
| Telemetry | `WRANGLER_SEND_METRICS=false` | Wrangler runs only locally (type generation, `--dry-run` bundling). |

**Action pins.** Every action is pinned to a full commit SHA, with the release in a comment:

| Action | Release | Commit |
| --- | --- | --- |
| `actions/checkout` | v7.0.1 | `3d3c42e5aac5ba805825da76410c181273ba90b1` |
| `actions/setup-node` | v7.2.0 | `8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce` |
| `actions/upload-artifact` | v7.0.2 | `cf430e030ddbb5b0abf93d22962f4752f3646cd9` |
| `actions/dependency-review-action` | v5.0.1 | `bbc44d14a204704ccc493733616cd1e93a0321ec` |

To update a pin, read the SHA from the upstream release tag (for example
`git ls-remote --tags https://github.com/actions/checkout`; for annotated tags use the peeled `^{}`
commit), check the release notes, and update the SHA and its comment together. Never type a SHA by
hand. There are no scheduled version-update pull requests: pins and the exact Node.js version are
updated manually when necessary. Known advisories are reported by the native Dependabot settings
([Quality and security gates](#quality-and-security-gates)).

### Security boundary

- Workflow token: `permissions: contents: read` for every job. No write, deployment, `id-token`
  (OIDC) or other permission. Checkout does not persist the token (`persist-credentials: false`).
- No secrets are referenced. CI needs none: tests use synthetic fixtures, local KV and local
  `workerd`, and browser tests intercept every `/api/*` request.
- Event data (PR titles, branch names and other inputs) is never interpolated into shell commands.
  Expressions in `run` steps are limited to trusted contexts, passed through environment variables.
- Public repository: assume workflow logs and artifacts are public. Nothing secret exists in the
  environment to leak. Playwright's git metadata capture is disabled, so reports carry no author or
  committer e-mail addresses. Synthetic data is the only data in the fixtures.
- *Dependency Review* uses the same read-only token, also for pull requests from forks. It posts
  no PR comment and therefore needs no write permission. The coverage report artifact contains
  source code, which is public anyway, and relative paths only.

### Browser test diagnostics

The *Browser Tests* job keeps the existing runtime (`npm run dev:valuation`, 4 workers, the CI
settings above). Its only CI additions:

- Reporters `list` (job log), `html` and `json` (via `--reporter`; the configuration's `html` reporter
  is otherwise unchanged).
- `DEBUG=pw:webserver` forwards the dev server's output into the job log: Vite's start-up and the
  dependency optimizer, plus Playwright's own web-server polling lines. With HMR disabled for the
  test server (TASK-062), file changes no longer produce `page reload` messages.
- The combined log and the JSON results are written to `$RUNNER_TEMP`, outside the workspace, so
  Vite's file watcher cannot react to them.
- The run's counts (passed, failed, flaky, skipped, duration) are added to the job summary.
  A **flaky** test failed and then passed on a retry. Because `failOnFlakyTests` is set for CI, a
  flaky test fails the job and therefore *CI Gate*. The retries remain for their first-retry traces.
- **Artifact** `browser-tests-diagnostics-attempt-<n>`: uploaded only when the job failed or had
  flaky tests. It contains the HTML report, `test-results/` (traces, failure screenshots), the JSON
  results and the combined log, and is kept for **7 days**. Successful runs without flaky tests
  upload nothing. The upload runs after the tests, so it cannot change their result.

CI jobs share no filesystem. While Playwright runs, the browser job runs nothing else that writes
to `.svelte-kit`. The mid-test reloads diagnosed by TASK-062 needed a macOS metadata event, which a
Linux runner does not produce. All green CI runs before TASK-064 had 0 flaky tests. Since TASK-064
a retry-assisted pass no longer counts as green
([investigation, §10](e2e-reliability-investigation.md#10-ci-evidence-and-retry-policy)).

### Verification responsibilities (local and CI)

| Who | What |
| --- | --- |
| Implementation agent | Targeted local verification and `check`, `lint`, `build` ([`CLAUDE.md`, Verification Policy](../../CLAUDE.md#verification-policy)); reports which checks ran locally and which are left to CI; investigates CI failures the Product Owner reports; edits the workflow only within a task; never triggers runs, changes GitHub settings, or stages, commits or pushes |
| Product Owner | Commits, pushes and opens PRs, which start CI; reads results; decides on merges (all CI jobs green); changes repository settings; accepts tasks |
| CI | Runs the complete regression suite on a clean Linux runner for every PR into, and push to, `develop` and `main` |

A task's `Done` status records local technical completion only. CI verification and Product Owner
acceptance are separate, later steps.

### Commissioning procedure (Product Owner)

Commissioning proves that the workflow works on GitHub. It was completed and accepted with TASK-063
(evidence in the [task record](../tasks/063-github-continuous-integration.md)). Repeat these steps
after a substantial change to the workflow. Only the owner performs them.

1. **Repository settings** (Settings → Actions → General), check without loosening anything:
   Actions enabled; *Workflow permissions* = **Read repository contents and packages permissions**;
   **Allow GitHub Actions to create and approve pull requests** unchecked; the existing approval
   policy for outside contributors' workflows retained.
2. **Commit and PR:** review the change on a feature branch, commit, push, and open a PR into
   `develop`. The PR starts the run.
3. **Inspect the run** (Actions tab → *CI*): the verification jobs plus *CI Gate*, all green (on a
   pull request eight jobs; on a push *Dependency Review* is skipped). Record the run URL, the commit SHA verified (for a PR, the merge commit shown in the
   checkout step), each job's result and duration, the total elapsed time, the summed job time
   (run page → *Usage*), and the browser test counts from the job summary. Confirm that no secret,
   credential or production resource was asked for or used, and skim the logs and any artifact for
   unexpected content.
4. **Failure behaviour:** the gate semantics were tested locally. A remote negative control (for
   example a deliberately failing commit on a throw-away PR that is never merged) is optional and
   needs separate authorization. Never merge a deliberately failing change.
5. **Merge and post-merge run:** after review, merge into `develop` and confirm the `push` run on
   `develop` passes. The `main` triggers are verified with the next normal release PR into `main` and
   its merge; do not merge into `main` only to test CI.
6. **Check names:** `Static Analysis`, `Unit Tests`, `Storage Integration`, `Browser Tests`,
   `Build Verification`, `Dependency Audit`, `Dependency Review` (pull requests only), `CI Gate`
   (workflow `CI`). `CI Gate` runs for every event and is the single required check from this
   workflow ([branch protection](#branch-protection)). Renaming it requires a matching ruleset
   change, or no pull request can be merged.

### Quality and security gates

**Native first.** Quality and security checks use native GitHub capabilities, standard tools and
declarative configuration: no custom CI scripts, secret scanners, exception registers or
validation frameworks. Everything in CI is visible in `ci.yml`.

| Gate | Where | Blocks |
| --- | --- | --- |
| Dependency Audit | CI job: `npm audit --audit-level=high` over the complete lockfile, development dependencies included | Any high or critical advisory, and a failed registry query (fail closed). No exceptions or automatic fixes. |
| Dependency Review | CI job, pull requests only: GitHub's dependency-review action, `fail-on-severity: high`, all scopes (`runtime`, `development`, `unknown`) | Dependencies **newly introduced or changed** by the PR with a high or critical advisory. Fails if the dependency graph is unavailable. |
| Unit coverage | *Unit Tests* job: `npm run test:coverage`; artifact `unit-test-coverage-attempt-<n>` (HTML report, 7 days) | Nothing by itself: the tests must pass, the percentages are informational ([scope](#unit-and-application-tests-vitest)) |
| Flaky browser tests | *Browser Tests* job: `failOnFlakyTests` under CI | A test that passes only on a retry |

Dependency Audit and Dependency Review complement each other. The audit fails while *any* known
high or critical advisory remains in the lockfile, including old ones. The review only judges what a
pull request changes.

There are no scheduled Dependabot version updates and no `.github/dependabot.yml`. Routine dependency
updates are coordinated manually when necessary; security updates come from the native settings
below.

**Native repository settings** (Settings → *Advanced Security* or *Code security*). The Product
Owner owns them and they are not configured in the repository:

| Capability | Role |
| --- | --- |
| Dependency graph | Basis for Dependabot and Dependency Review |
| Dependabot alerts, security updates and grouped security updates | Alerts, plus PRs for vulnerable dependencies against the default branch (`develop`); grouped security updates combine related fixes into fewer PRs. Every PR runs CI; no auto-merge. |
| Secret scanning and push protection | Detects known secret formats in the repository and blocks pushes that contain them |
| CodeQL default setup | Code scanning for JavaScript/TypeScript and Actions, run as GitHub's dynamic `CodeQL` workflow, not as a file in this repository |

The actual state of these settings and the remaining limitations are recorded in the
[TASK-064 record](../tasks/064-automated-quality-and-security-gates-revised.md). A green *CI Gate*
says nothing about CodeQL or secret scanning, which report separately (Security tab and their own
checks). Native secret scanning matches known provider formats, so it is no full-history
generic-secret scan.

The README shows the status badge of the `develop` branch.

### Branch protection

A GitHub branch ruleset (Settings → *Rules* → *Rulesets*) protects the integration branches. The
Product Owner owns it; it is not configured in the repository.

| Setting | Value |
| --- | --- |
| Enforcement | Active, no bypass actors |
| Target branches | `develop` and `main`, named explicitly |
| Pull request | Required for every change; no second reviewer required (sole contributor) |
| Required status check | `CI Gate` (workflow `CI`) |
| Code scanning | CodeQL results required |

A direct push to a protected branch is rejected. The Product Owner verified this with a rejected
push that reported all three rules. Copilot Autofix is disabled.

Merges under the ruleset have since succeeded into `develop` and, with the 4.0.0 release PR #38, into
`main` ([TASK-058 §22.1](../tasks/058-production-deployment.md#221-release-commit-tag-and-ci-step-1)).
Commissioning evidence is in the
[TASK-064 record](../tasks/064-automated-quality-and-security-gates-revised.md#1017-phase-b-commissioning-product-owner-confirmation-2026-12-16).

### Dependabot and CodeQL

GitHub CodeQL default setup has a documented limitation regarding merge protection for Dependabot
pull requests.

- A neutral CodeQL result on a Dependabot PR is acceptable when the changes are limited to
  reviewed dependency manifests and lockfiles, and all required CI checks pass.
- Verify the CodeQL analysis on the target branch after merging.
- This is not a general exception: regular feature and fix pull requests still require
  successful CodeQL results ([Branch protection](#branch-protection)).

## Conventions

- TypeScript everywhere. Business rules are server-authoritative and implemented as pure
  functions where practical. Investment calculations stay server-only.
- Pure, dependency-free rules needed by both sides (input grammar, bounds, Research domain) go in
  `src/lib/shared/` and must never import server modules. The browser may use them for early
  validation and non-authoritative previews; the server validates and calculates independently.
- In new or updated code comments, refer to ADR identifiers or named architecture sections
  rather than section numbers, which change.
- Keep Svelte components presentational. Workflow state belongs in `WatchlistWorkspace`.
- Validate mutation input on the server, and return application error codes, never raw provider or
  infrastructure errors.
- Import `src/lib` modules through the `#lib` subpath import (`package.json` `imports`) with the
  file extension: `#lib/server/api/auth.js` for `auth.ts`, `#lib/components/Foo.svelte`. SvelteKit 3
  removed `$lib`.
- Server code reads Cloudflare bindings and Worker configuration as `env` from `cloudflare:workers`
  and passes it to the composition root; `event.platform` is not populated.
- Do not add production dependencies without a clear task-level need.
- **Exact pins.** `@cloudflare/vitest-plugin` `1.11.1` (decision O14) and
  `@sveltejs/adapter-cloudflare` `8.0.2` (TASK-067, Product Owner decision B3). The adapter pin keeps a
  later `npm install` from moving to 8.0.3 or newer, which add `@cloudflare/vite-plugin` (a second,
  exactly pinned Wrangler and a beta Miniflare/`workerd`) and copy Wrangler `vars` and local
  `.dev.vars` secrets into `process.env` during `vite dev` and `vite build`. Change it deliberately,
  with the verification of the TASK-067 record.
- Documentation rules are in [`CLAUDE.md`](../../CLAUDE.md#documentation-maintenance-policy).
