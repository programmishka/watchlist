# Development guide

How to set up, run, test and verify the project locally. Architecture is described in
[`ARCHITECTURE.md`](../../ARCHITECTURE.md). Agent working rules are in
[`CLAUDE.md`](../../CLAUDE.md).

## Prerequisites

- Node.js (current LTS or newer) and npm.
- No Cloudflare account is needed for local development.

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
  it, in development or in production. `WATCHLIST_KV` is emulated by the Cloudflare adapter
  (Miniflare-backed storage under `.wrangler/`, isolated from production), so every feature works
  locally. Yahoo Finance and Frankfurter are real network calls in this mode.
- **`npm run preview`** runs the *built* Worker, so it follows the production code path. There is no
  Access session locally, so normally every API request is correctly rejected with `401`. This
  verifies the fail-closed path.
- **Authenticated local runs** of the built Worker are possible only with temporary test setup:
  synthetic signed JWTs plus a temporary JWKS mock that a local-only configuration points
  `ACCESS_TEAM_DOMAIN` to. The repository contains no script for this; any such setup must stay
  local, use synthetic keys and be removed afterwards. It is never a production mechanism:
  production verifies tokens only against the Cloudflare Access JWKS named by its Secrets. The
  verifier itself is covered by unit tests that sign real JWTs against a local JWKS. Real Access
  behaviour (login, allowlist) can only be observed after deployment.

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
- **Verification hook:** `node scripts/dev.mjs dev --run "<command>"` runs a command once both are
  ready (it receives `DEV_BASE_URL`), tears everything down and exits with the command's status.
- **Jurisdiction locally:** `workerd` cannot emulate Durable Object jurisdictions. `npm run dev`
  uses the default namespace because SvelteKit's build-time `dev` flag is true; `npm run preview`
  passes the visibly named value `LOCAL_DEVELOPMENT_ONLY_DEFAULT_NAMESPACE` for
  `RESEARCH_STORE_JURISDICTION` with `--var`. Neither can be selected by a request, and the value
  is absent from every committed deployment configuration (a unit test enforces this). Deployed
  Workers require the committed value `eu` and otherwise fail closed.

Nothing in the repository calls the Research store yet: there are no Research routes (TASK-050). To
exercise it manually, add a temporary route that calls `createResearchRepository`, use a synthetic
user only, and remove the route afterwards. Do not add a permanent test route.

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
Business logic changes require unit tests.

### Research storage integration tests (Vitest on real `workerd`)

```sh
npm run test:integration
```

These tests run the storage Worker's Durable Object on real `workerd` with real SQLite, through
`@cloudflare/vitest-plugin` (exact version `1.10.2`; the deprecated `vitest-pool-workers` is not
used). They are a separate configuration (`vitest.integration.config.ts`) so `npm run test` keeps
its Node runtime. A fake `sql` object would prove nothing about atomicity, so none is used here.

- **`storage` project** (`tests/integration/`): the storage Worker is the test's main Worker. It covers
  the schema and migrations, the shared lifecycle through persistence (including a seeded
  model-based comparison against the pure functions), revisions and concurrency, retries, capacity,
  the storage budget, rollback, pagination, isolation, the recovery simulation, the adapter, and
  SQL cost measurements. `tests/integration/worker.ts` is a test-only entry that exports the
  production class plus a subclass with tunable limits, so exact capacity and budget boundaries are
  tested with tiny limits.
- The `storage` project also covers the **HTTP-to-storage boundary** (`tests/integration/research-api.test.ts`): the real
  `+server.ts` Research handlers, application services and repository adapter run against the real Durable Object.
  The project aliases `$lib` and a test-only `$app/environment` stub (`dev: true`, because local `workerd` cannot emulate
  jurisdictions); authentication is not part of it (the hook runs before the route), so tests inject `locals.user`.
- **`cross-script` project** (`tests/integration-cross/`): the caller Worker has no Durable Object
  class; its binding resolves to the storage Worker bundled by `scripts/bundle-research-store.mjs`
  (`wrangler deploy --dry-run`, which contacts nothing; it runs automatically as
  `pretest:integration`).
- Calling a Durable Object method that deliberately throws makes the pool report an unhandled error.
  Tests that provoke one call it inside `runInDurableObject`; the single filtered exception is the
  "refuses to start on a newer schema" test (see the config).
- The plugin brings its own, newer Miniflare/`workerd` copy (a beta). Clean-runner CI behaviour is
  untested and accepted (decision O14).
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
- Import `test` and `expect` from `tests/e2e/support/test.ts`, not from `@playwright/test`: it adds an
  automatic default Research mock (every stock of a mocked Watchlist is *Not assessed*), because the page
  always requests Research summaries. Research specs install `mockResearch` from
  `tests/e2e/support/researchRoutes.ts` with their own handlers, which take precedence; a handler may
  return `RESEARCH_NETWORK_FAILURE` to simulate a lost response. The Research specs are
  `research-indicators`, `research-drawer` and `research-layout` (measured fit and review screenshots,
  attached to the report).
- Workers are pinned to 4. Higher parallelism produced intermittent failures on an 8-core machine,
  so change this number only on evidence.
- User-visible behaviour changed by a UI task should be covered by a permanent spec. Temporary
  browser scripts are for one-off diagnostics only and must be removed afterwards.

### Verification before completing a change

```sh
npm run test
npm run test:integration   # when Research storage code changed
npm run test:e2e           # when UI or API behaviour exercised by the UI changed
npm run check
npm run lint
npm run build
```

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
- Do not add production dependencies without a clear task-level need.
- Documentation rules are in [`CLAUDE.md`](../../CLAUDE.md#documentation-maintenance-policy).
