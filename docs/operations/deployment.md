# Production deployment

Status of procedures:

- **Proven:** the configuration, deploy and smoke-test steps for the single Valuation Worker were used
  for the production deployment and verified in TASK-028.
- **Proven on the isolated candidate (TASK-056 Phase B; the candidate was removed in B7 on
  2026-12-25):** the two-Worker
  order (storage Worker, then application) as separate `wrangler deploy` commands with candidate
  configurations. That covers the storage Worker's first deployment with a JSON `--secrets-file`
  (B1-C, 2026-12-22) and an ordinary redeploy of both Workers that kept every Secret, listed no
  storage URL and left the storage Worker private (B5-4, 2026-12-24).
- **Proven in production once (TASK-058, 4.0.0, deployed 2026-12-24, accepted 2026-12-25):** steps
  1–12 of the [4.0.0 production deployment procedure](#400-production-deployment-procedure-task-058).
  This includes the storage Worker's first deployment with a JSON `--secrets-file`, `npm run deploy`
  (`scripts/deploy-ordered.mjs`), the private-exposure checks, the smoke test and the log review.
  Results: [TASK-058 record](../tasks/058-production-deployment.md#22-approval-b-execution-record-2026-12-24).
- **Proven in production once (4.1.0, accepted 2026-12-28):** the
  [automated production delivery](#automated-production-delivery-task-065) (TASK-065, ADR-018),
  enabled 2026-12-27. Release 4.1.0 (TASK-080) was delivered end to end without manual intervention;
  the Research availability check stayed manual
  ([TASK-065 record](../tasks/065-automated-delivery-and-deployment.md#20-first-automated-production-delivery-phase-d)).
- **Never run in production:** the [rollback procedure](#rollback).
- **Recovery** of user data is a separate runbook: [backup and recovery](recovery.md).

Since the automated delivery was enabled (2026-12-27), the merge of a reviewed release PR into `main`
authorizes the routine delivery of that commit. The manual procedure
below stays in use for emergencies and for every change that the automation refuses (critical
changes, the manual backup gate). The project never automates Cloudflare account configuration,
Access policies, Secrets, rollback, backup or recovery.

## Required production configuration

```text
ACCESS_TEAM_DOMAIN           full URL: https://<team-name>.cloudflareaccess.com   (Worker Secret)
ACCESS_AUD                   this Worker's Access Application Audience (AUD) tag  (Worker Secret)
WATCHLIST_KV                 the production KV namespace binding (wrangler.jsonc)
RESEARCH_STORE               Durable Object binding to watchlist-research-store (wrangler.jsonc)
RESEARCH_STORE_JURISDICTION  "eu" (committed variable, wrangler.jsonc)

watchlist-research-store:
RESEARCH_STORE_RECOVERY_EPOCH  E-YYYYMMDDTHHMMZ, the UTC time it was set   (Worker Secret)
RESEARCH_STORE_HOLD            off                                         (Worker Secret)
```

- `ACCESS_TEAM_DOMAIN` must include the `https://` scheme. The authentication code uses it both as
  the JWKS base URL and as the expected issuer.
- `ACCESS_AUD` is the **Application Audience (AUD) tag** of the Access application protecting this
  Worker. It is not a policy ID, account ID or application name.
- Both are configured **only** as Cloudflare Worker **Secrets** (dashboard: Worker → Settings →
  Runtime variables and secrets → Type: *Secret*), never in `wrangler.jsonc`. Real values must never
  be committed. Using Secrets rather than Text variables avoids Wrangler remote-variable override
  conflicts on deploy; it does not imply that these values are high-value credentials.
- `wrangler.jsonc` declares only their names (`secrets: { required: ["ACCESS_TEAM_DOMAIN", "ACCESS_AUD"] }`).
  With this declaration Wrangler 4.172.1 sends them as inherited bindings, and the deploy is rejected
  with "The following required secrets have not been set" if either is missing on the Worker (read
  from Wrangler's source; not exercised remotely).
- If either value is missing or unusable at runtime, production authentication still fails closed:
  every request is treated as unauthenticated.
- The storage Worker's two Secrets drive the Research recovery gate
  ([ADR-017](../decisions/ADR-017-research-recovery-gate.md)) and are declared the same way
  (`secrets.required`). If either is missing or malformed at runtime, **every Research object is
  closed** (Valuation is unaffected). Provisioning, preservation and the never-revert rule:
  [Research storage deployment requirements](#research-storage-deployment-requirements). Its
  `RESEARCH_STORE` binding is its own class; it has no variables.

The Access application itself (email allowlist, One-Time PIN) is configured in the Cloudflare Zero
Trust dashboard.

## Deploy

```sh
npm run deploy             # build, storage Worker, application
npm run deploy -- --dry-run  # print the plan; execute nothing
```

`npm run deploy` runs `scripts/deploy-ordered.mjs`: `npm run build` (which also runs
`wrangler types --check`), then `wrangler deploy -c src/research-store/wrangler.jsonc`, then
`wrangler deploy` for the application. The sequence stops at the first failing step and propagates
its exit status, so the application is deployed only after the storage Worker succeeded and nothing
is deployed when the build fails. The application entry point `.svelte-kit/cloudflare/_worker.js` is
generated by the build and does not exist on a clean checkout, so a bare `wrangler deploy` may fail.

The script has no pre-flight checks of its own (account, Secrets, existing Workers); the procedure
below supplies them. `wrangler deploy` does not delete or prompt to delete Secrets (unlike ordinary
`vars`), so no `keep_vars` setting is needed. Committed `vars` (`RESEARCH_STORE_JURISDICTION`)
replace any value set in the dashboard on every deploy.

<a id="first-400-deployment-checklist-prepared-not-executed"></a>

## 4.0.0 production deployment procedure (TASK-058)

**State:** executed for 4.0.0: steps 1–11 on 2026-12-24, step 12 and the acceptance on 2026-12-25.
Use it as the procedure for later manual releases; steps 5 and 9 (first deployment with Secrets) do
not apply again, because the storage Worker exists. Every step on this page that touches production is performed by
the **Product Owner**; agents never run production reads, backups or deployments
([backup and recovery](recovery.md)). One documented exception: for TASK-058 the Product Owner
explicitly delegated steps 1–11 to the agent under Approval B (2026-12-24). Steps 7–8 needed one
correction: use `${USER_ID}` with braces (see [backup and recovery](recovery.md#backup-procedure-read-only)). The candidate evidence it relies on is in
the [TASK-056 Phase B record](../tasks/056-phase-b-remote-operational-verification.md) (B1-C, B3,
B5-4).

Each **Stop** means: do not continue, record what you saw, and decide in a separate step whether to
roll back ([Rollback](#rollback)). Keep a local case record (UTC times, commit, version IDs, epoch
label, results) in the operations folder, never in the repository.

**Approval gates** (each one a separate, explicit Product Owner decision; one does not imply the next):

| Gate | Covers | Precondition |
| --- | --- | --- |
| G0 | Release readiness | The TASK-058 specification is `Ready`; the open release decisions are closed (TASK-056 Phase B record, §22.6); TASK-056 B5-4 and B6 accepted (done 2026-12-24) |
| G1 | Steps 1–6: preparation and read-only production checks | G0 |
| G2 | Steps 7–8: quiescence, production backup and SDI-03 inventory (read-only) | G1 passed |
| G3 | Steps 9–12: deployment and verification | G2 passed; no SDI-03 collision (step 8) |
| G4 | Step 13: release records, then the separate B7 candidate cleanup | G3 verified |

For the 4.0.0 release, TASK-058 (§14) groups these gates into consolidated Product Owner approvals.
*Approval B* covers G1–G3. Its steps run in sequence without a separate approval in between, as long
as every preceding check passes; every **Stop** still applies. *Approval C* covers the smoke-test
acceptance and G4. The B7 cleanup needs its own approval (*Approval D*).

**Preparation (G1)**

1. **Release commit.** The approved release commit is on `main`, reached by pull request, and GitHub CI
   (including CodeQL) passed for it. Its `package.json` and `package-lock.json` say `4.0.0`. Apart from
   that version metadata and documentation, its code is identical to the candidate code verified in
   TASK-056 B5-4 (`1d76f62`):
   `git diff --stat 1d76f62 <release commit> -- src scripts static wrangler.jsonc vite.config.ts svelte.config.js tsconfig.json package.json package-lock.json`
   shows only the version lines. **Stop** on any other code difference: it would need a new candidate
   check.
   **Release tag (before any deployment).** With the Product Owner's authorization, create the tag
   `4.0.0` on this commit. This is the existing tag convention: no `v` prefix, while the footer shows
   `v4.0.0`. First, `git tag -l 4.0.0` must print nothing; never move, overwrite or recreate an
   existing tag. Then `git tag 4.0.0 <release commit>` and `git push origin 4.0.0`, and
   `git rev-parse 4.0.0^{commit}` must print the release commit. If production verification fails
   later, the tag stays, and the release state is reported.
2. **Workstation.** A clean checkout of the tag `4.0.0` (`git status` empty;
   `git rev-parse HEAD` is the release commit), `npm ci`, then `npm run gen`
   (`worker-configuration.d.ts` is git-ignored, and without it `npm run build` fails at
   `wrangler types --check`; observed in TASK-058). Record
   `node --version` and `npx wrangler --version`; the candidate was built with Node.js 26.8.1 and
   Wrangler 4.172.1 (the locked version; do not upgrade for the release).
   `env | grep -E '^(RESEARCH_STORE_|ACCESS_|CLOUDFLARE_|CF_)'` prints nothing. Use an operations folder outside the
   repository and outside synced folders (mode 700) for the Secrets file, the backup and the case
   record.
3. `npx wrangler whoami` shows the intended account. **Stop** if not.
4. **Read-only production state.** `npx wrangler deployments list --name watchlist`: record the active
   version ID (the rollback target). `npx wrangler secret list` lists exactly `ACCESS_AUD` and
   `ACCESS_TEAM_DOMAIN`. `npx wrangler deployments list --name watchlist-research-store` reports that
   the Worker does not exist. **Stop** if it exists. Dashboard: 0 Cron Triggers on the production
   Workers; the production Access application and policy are unchanged; enough KV and Durable Object
   headroom for the day.
5. **Secrets file.** The storage Worker does not exist yet, so its required Secrets cannot be set in
   advance (`wrangler secret put` would first create a placeholder Worker). Write a **JSON** file (mode
   600) in the operations folder:
   `{"RESEARCH_STORE_RECOVERY_EPOCH":"E-<current UTC time, YYYYMMDDTHHMM>Z","RESEARCH_STORE_HOLD":"off"}`.
   It holds no secret values, but it stays with the case record. Do not include
   `RESEARCH_STORE_RECOVERY_PLAN`, not even empty: an empty plan closes every Research object. Do not
   use `.env` format: for a `.env` file, Wrangler 4.172.1 lets an exported shell variable of the same
   name override the file's value (TASK-056 Phase B record §13.2).
6. **Rehearsal without remote effect.** `npm run build`, then `npm run deploy -- --dry-run` (prints
   exactly: build, research-store, app) and `npx wrangler deploy --dry-run --outdir <temporary
   directory>` for each configuration. The application's binding list shows `RESEARCH_STORE
   (ResearchStore, defined in watchlist-research-store)`, `WATCHLIST_KV` (the production namespace),
   `ASSETS` and `RESEARCH_STORE_JURISDICTION ("eu")`. **Stop** on any other jurisdiction value.

**Backup and inventory (G2)**

7. **Quiesce.** Every user stops using the application (all tabs and devices) until step 11 passes; for
   the single-user installation that is the owner. Wait at least 60 seconds.
8. **Production Valuation backup and SDI-03 inventory.** For each production user, take the read-only
   backup of the [Valuation procedure](recovery.md#backup-procedure-read-only) (key list with the
   user's prefix, raw values, SHA-256 manifest, absent keys recorded). From the backup files, locally
   and without further remote reads, count the SDI-03 categories A–D of the
   [TASK-071 inventory](../tasks/071-legacy-symbol-compatibility.md#113-production-inventory--product-owner-only-read-only-dashboard-aggregate-counts)
   and record the aggregates only (number of users, Watchlists and symbols; counts A–D). Handling
   (decided 2026-12-23, completed by the `Ready` TASK-058 specification, §7.4): no non-canonical
   data → continue without migration. Non-canonical data without a collision → continue and record
   the residual compatibility risk. **Stop** for a Product Owner decision on any normalization
   collision, or on any malformed or unreadable document. Never repair automatically. Retention: at
   most 30 days ([retention](recovery.md#retention-and-deletion-of-backup-copies)).
   **SDI-11 check (local, no remote read).** Compare the UUID-like test fixture value with the
   backup's `user-id` file without printing either:
   `grep -oE '[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}' src/lib/server/persistence/UserId.spec.ts | sort -u | grep -cxFf - "$DIR/user-id"`
   prints `1` on a match and `0` otherwise. Record only *matches the production user identity* or
   *does not match*, never the value. Either result is already accepted (TASK-058 record, SDI-11):
   the value is an identifier, not a credential, and replacing it in the fixtures follows after
   release.

**Deploy and verify (G3)**

9. **Storage Worker, first deployment.**
   `npx wrangler deploy -c src/research-store/wrangler.jsonc --secrets-file <JSON file>`. Expected:
   exit 0, the `v1` migration (`new_sqlite_classes: ResearchStore`), and **no** `workers.dev` URL, route
   or custom domain ("No targets deployed"). **Stop** if a URL is listed. Then
   `npx wrangler secret list -c src/research-store/wrangler.jsonc` lists exactly the epoch and hold.
   Delete the Secrets file. Keep the epoch label in the case record: it is never reused, and a later
   epoch must be later in time.
10. **Ordered deployment.** `npm run deploy` (build, then a redeploy of the storage Worker, which keeps
    its Secrets, as on the candidate in B5-4, then the application). Watch each step: the storage step
    lists no URL; the application step shows the binding list of step 6 and the usual `workers.dev`
    URL. If the storage step fails with "The following required secrets have not been set": **Stop**;
    restore the Secret by hand (never revert the epoch). Partial failures: [below](#partial-failure).
11. **Verify both Workers** (in this order):
    - **Storage Worker private.** An unauthenticated `curl -s` of
      `https://watchlist-research-store.<account-subdomain>.workers.dev/`, of its short version URL
      (`<first 8 characters of the version ID>-watchlist-research-store.<account-subdomain>.workers.dev`)
      and of a nonexistent control name each return `error code: 1042`. Dashboard → storage Worker →
      Settings: `workers.dev` and preview URLs disabled, no routes, custom domains or Cron Triggers,
      both recovery Secrets present. **Stop** (exposure) if anything else answers.
    - **Application behind Access.** Unauthenticated `curl -s -i` of `/` and `/api/watchlists` returns
      the Access redirect (`302` to the team domain), never the application's `401`; the application's
      short version URL returns `1042` (preview URLs disabled).
    - **Smoke test** ([below](#post-deployment-smoke-test)), all steps, as the owner. The existing
      Watchlists and their stock counts match the step 8 aggregates.
12. **Logs.** Workers Logs of both Workers for 10–15 minutes ([diagnostics](diagnostics.md)): no
    `research_store_failure` (in particular none with a recovery-gate category), no
    `research_persistence_failure`, no repeated `Cloudflare Access authentication is not configured`.
    The first deployment may log `generation_renewed` once per new object; nothing else from
    `research_store_recovery`.

**Records (G4)**

13. Record the commit, both version IDs and the result in the TASK-058 record (no identifiers, epoch
    value or user data). Then complete the release records of TASK-058. Confirm that the tag `4.0.0`
    (created in step 1) still identifies the deployed commit. Publish the GitHub release from tag
    `4.0.0` with the [release notes](../releases/4.0.0.md), but only after the Product Owner has
    accepted the production verification. Then update `ARCHITECTURE.md` in place. The candidate
    cleanup (TASK-056 B7) follows only after this verification and with its own approval.

### Partial failure

| Failure | State afterwards | Action |
| --- | --- | --- |
| Build fails | Nothing deployed | Fix locally; nothing to roll back. |
| Storage Worker deploy fails | Application unchanged. On the first deployment the storage Worker may not exist, or exist with or without its class. | Investigate the Wrangler error. Re-running `npm run deploy` is safe: the `v1` migration is applied once and never re-run. Never delete the storage Worker to "start over" once it holds data. |
| Storage Worker deployed, application deploy fails | The old application keeps serving. It does not call the storage Worker (3.x) or calls it compatibly (additive RPC). | Fix and run `npm run deploy` again (the storage step is then a compatible redeploy). |
| Application deployed, smoke test fails | New application live | Valuation broken: roll back the application. Research broken only: Valuation keeps working (Research failures never block it); prefer a fix-forward unless Research data is at risk. |

Requests made by pages loaded before the switch can reach the other version for a moment. Known
cases fail safely: a 3.x page's `DELETE /api/watchlists/active` gets `405` from 4.0.0 and deletes
nothing; reloading the page resolves every such case.

## Automated production delivery (TASK-065)

**State:** **enabled** (Phase C accepted by the Product Owner, 2026-12-27; `PRODUCTION_DELIVERY` =
`open`). The read-only path (plan, preflight, smoke tests) is proven against production 4.0.0. No
automated deployment has run yet: the deploy and publish steps are mock-tested only, until the first
real delivery (TASK-080 / 4.1.0). Decision and trust model:
[ADR-018](../decisions/ADR-018-automated-production-delivery.md).

The workflow *Production Delivery* (`.github/workflows/delivery.yml`) runs `scripts/delivery/cli.mjs`
in three jobs, each limited to this repository and `main`:

| Job | Credentials | Does |
| --- | --- | --- |
| **Plan** | workflow token (read) | Verifies the event (push or dispatch on `main`). Waits up to 60 minutes for the post-merge `CI` run of the **same commit**, which must succeed including `CI Gate`. Finds the [last verified delivery](#release-metadata), classifies every change since then by path, reconciles the version and reads the release notes. Decides *deploy*, *skip*, *verify*, *reconcile* or *stop*. |
| **Deliver** | environment `production` | `npm ci`, `npm run gen`, `npm run build` (the one build of the commit). Then, immediately before the first write, the [final preflight](#preflight-read-only): CI and the head of `main` rechecked, live production state re-read. Then the [ordered deployment](#deployment-sequence) and the [smoke tests](#smoke-tests). |
| **Publish** | workflow token (`contents: write`) | Only after a complete, verified deployment and passed mandatory smoke tests: creates the tag, the GitHub release and its delivery record ([release metadata](#release-metadata)). |

Concurrency group `production-delivery`, never cancelled midway. A newer pending run replaces an older
pending one; that is safe, because every run compares against the last verified delivery, so the
newest commit carries every undelivered change. A run whose commit is no longer the head of `main`
skips without writing. The environment has no required reviewer: a successful merge needs no further
approval.

### Release contract

- **Version:** the root `package.json` version (`x.y.z`), equal to both version fields of
  `package-lock.json`, later than the last verified delivery. A tag of that version may exist only on
  the same commit. The tag keeps the existing convention (`4.1.0`, no `v`). The pipeline never bumps a
  version and never moves or overwrites a tag.
- **Release notes:** `docs/releases/<version>.md`, reviewed in the release PR. The first heading
  contains the version and becomes the release name. A `## Delivery` section declares the risk class
  and the backup decision:

  ```markdown
  ## Delivery

  - Risk class: standard
  - Production backup: not required
  ```

- **What deploys:** any change under `src/` (except `*.spec.ts`), `static/`, `vite.config.ts`,
  `svelte.config.js`, `tsconfig.json`, `wrangler.jsonc`, `worker-configuration.d.ts`,
  `package.json`, `package-lock.json` or `.npmrc` (paths only, `scripts/delivery/plan.mjs`).
  - Documentation (`docs/`, root `*.md`, `LICENSE`) and a fixed list of tooling paths that the build
    never reads (`tests/`, `spike/`, `.github/`, `.vscode/`, `.claude/`, `scripts/delivery/`, the
    existing `scripts/dev.*`, `scripts/deploy-ordered.*` and `scripts/bundle-research-store.mjs`, specs,
    lint, format and test configuration) do not deploy. The run then succeeds without production
    access.
  - Any other path, for example a new script or configuration file, stops the run for review: add it to
    the right list in `plan.mjs` in a reviewed PR.

### Risk classes

The reviewed declaration decides the class. The changed paths set a minimum that the declaration may
exceed but never undercut; a lower declaration stops the run.

| Class | Minimum from the paths | Treatment |
| --- | --- | --- |
| Standard | Any other runtime path, including dependency and version changes | Automatic: preflight, deployment, smoke tests, release |
| Elevated | `hooks.server.ts`, `auth/`, `persistence/`, `composition/`, `api/auth`, `responseSecurity`, `contentSecurityPolicy`, the Research RPC contract, everything under `src/research-store/` (schema, recovery gate, configuration), `wrangler.jsonc`, `vite.config.ts`, `svelte.config.js`, `.npmrc` | Must be declared at least `elevated`, with the PR's risk assessment and targeted tests. Dependency changes that affect persistence are declared `elevated` by the author. With `Production backup: not required`, delivered automatically. With `required`, stops at the **manual backup gate**: take the backup with the [recovery runbook](recovery.md#backup-procedure-read-only), then dispatch the workflow on `main` with `confirm_backup=<version>` |
| Critical | Declared only (destructive migration, deletion, restore, PITR, epoch change) | Never automated. Use the manual procedure with its separate approvals, then [reconcile](#failure-handling) |

Critical *configuration* changes are additionally refused by the preflight's committed-configuration
check, whatever the declaration. Those are changes to a Worker name, the KV or Research binding, the
jurisdiction, exposure, routes or Cron Triggers, the Durable Object migrations (exactly `v1`) or the
Secret names. Destructive schema changes are not detected automatically; they rely on the reviewed
declaration and on CI's schema and recovery compatibility tests.

### Preflight (read-only)

The final preflight runs after the build, as the last step before the first deployment command. It
re-reads the live state and rechecks that CI succeeded and that `main` still points to the commit. The
read-only token reads configuration metadata only, never data or Secret values. **Required**: every
check must pass. An endpoint that fails, answers in an unexpected shape, contains a malformed entry
or returns only one page of several fails its check; it is never read as an empty list.

- the delivery interlock `PRODUCTION_DELIVERY` = `open`. The value is the one at job start, because a
  workflow token cannot re-read variables;
- the committed configurations, read by Wrangler itself (`experimental_readRawConfig`, not redirected,
  no `env` overrides):
  - application: name, `workers_dev` on, preview URLs off, no routes or triggers, exactly jurisdiction
    `eu`, one KV and one Research binding, the Access Secret names;
  - storage Worker: private, no routes, `crons: []`, exactly migration `v1` (`new_sqlite_classes`),
    the epoch and hold Secret names;
- each Worker serves exactly one version at 100 %, equal to the expected state. That state is the last
  verified delivery (or, for exceptions, the operator's `accept_production_versions`). Setting any
  Secret creates a new active version, so a hold, an epoch change, a manual deployment or a partial
  delivery since the last verified delivery always shows up here;
- the application's bindings: the KV namespace equals the committed ID, the Research binding, `eu`,
  exactly `ACCESS_AUD` and `ACCESS_TEAM_DOMAIN`, no unknown binding type;
- the storage Worker's bindings: exactly the epoch and hold Secret names, and **no**
  `RESEARCH_STORE_RECOVERY_PLAN` (an active recovery);
- `workers.dev` and preview URLs: application enabled, previews off; storage Worker both off;
- no Cron Trigger on either Worker; one SQLite `ResearchStore` namespace owned by the storage Worker;
- no route for either Worker (from the account-level script list, so no zone permission is needed) and
  no Custom Domain (every entry must name its Worker);
- for a reconciliation only: each active version's deployment message names the reconciled release
  and commit ([exceptions](#failure-handling)).

**Not verified, reported:** the epoch and hold *values* (write-only Secrets; covered by the version
match, the absent plan, the absent Cron Trigger and the interlock; the deployment supplies no Secret),
and resource headroom (no analytics permission is requested; reported *unavailable*, never zero).

### Deployment sequence

Both Workers deploy on every delivery, in the documented safe order. The steps and the fail-fast
runner are those of `scripts/deploy-ordered.mjs` (`npm run deploy`): first the storage Worker, then the
application. The build is the earlier workflow step. Each step is a plain `wrangler deploy` of the
built commit with a version message naming the release and commit. The new version must be active at
100 % before the next step starts. Absent by design: `--secrets-file`, `wrangler secret`, rollback,
retries, Cron Triggers, data operations.

### Smoke tests

At most 12 GET requests with 10-second timeouts and manual redirects, normally eight. The output is
sanitized: paths and policy facts only, no hostnames, bodies or tokens. No write, review, provider call
or repeated refresh. The only repetition is a wait of up to five document requests, 15 s apart, while
the new version propagates. The service token is sent only to the application origin.

| Check | Mandatory |
| --- | --- |
| Unauthenticated `/` and `/api/watchlists` redirect to the Access login | yes |
| Storage Worker `workers.dev`, its preview URL and the application's preview URL answer HTTP `404`, and this run's preflight confirmed them disabled (live subdomain settings and committed configuration). A `404` alone never passes, because the storage Worker itself answers `404`. Cloudflare's `1042` marker is reported, but it is diagnostic only | yes |
| Authenticated document (service token): the version element reads exactly `v<version>`; title, `main`, HTML. The security headers and `no-store` equal the committed values (`responseSecurity.ts`). The enforced CSP equals the committed directives (`contentSecurityPolicy.ts`) plus exactly one `script-src` nonce, which every script element carries | yes |
| The first `/_app/immutable/` asset the document references (relative `./_app/…`, as SvelteKit emits it, or root-relative) carries `public, immutable, max-age=31536000`. It is requested on the application origin only | yes |
| `/api/watchlists` with the service token: the status is checked first and must be `401`; only then is the body read (`UNAUTHENTICATED`), with the API security headers. Any `2xx` stops the suite without reading the body and is reported as a security incident | yes |
| Authenticated data path (KV read), Research reachability | unavailable: no isolated machine user exists |

A delivery is reported as **verified with documented gaps** (the two unavailable rows), never as
fully verified. Without the service token the mandatory rows are unavailable and the run fails.

### Release metadata

The release is created for the exact delivered commit, from the reviewed notes. Its body ends with
the delivery record:

```text
<!-- watchlist-delivery:v1 {"version":…,"sha":…,"app":…,"store":…,"deliveredAt":…,"mode":…} -->
```

Only these records count as verified deliveries; a version tag alone never does. The last verified
delivery is the highest-versioned published release with a valid record whose commit is an ancestor of
the candidate. If there is none, it is the committed bootstrap baseline: 4.0.0 on `e111860`, with
application `fb57b7a1` and storage `6e11c34d` as recorded in TASK-058. Those IDs are matched by these
8-character prefixes, and only for this baseline.

A rerun publishes nothing new. An existing tag on another commit, or an existing release with
different content, stops the job and is never edited. A failed delivery publishes nothing.

### Failure handling

| Stops in | State | Next step |
| --- | --- | --- |
| Plan (CI failed or missing, unknown path, version, notes, declaration below the path minimum, critical, backup gate) | Nothing read or written in production | Fix in a PR, or follow the named gate. After a successful CI re-run, re-run this workflow |
| Preflight (credentials, interlock, version mismatch, binding, recovery, exposure, unreadable invariant) | Nothing written | Correct the named condition. A version mismatch means production changed outside the pipeline: find out why before anything else |
| Deployment: the storage step | Application unchanged; the storage Worker may have a new version | [Partial failure](#partial-failure), then an explicit retry (below) |
| Deployment: the application step | Storage Worker new (compatible, additive RPC), application old or unknown | As above |
| Smoke tests | New versions live, no release published | Valuation broken: manual [rollback](#rollback) of the application. Research only: prefer a fix-forward |
| Publish | Deployment verified, release missing | **Re-run failed jobs** of the same run: only the publish job runs again, with the verified outputs, without production access. If that is no longer possible, use *reconcile* (below) |

**Exceptions** are operator-driven dispatches on `main`. Find the active versions first
(`npx wrangler deployments list --name <worker>`), then pass them as
`accept_production_versions=<app-version-id>,<store-version-id>`:

- **Retry after a partial delivery:** `mode: deliver`. The preflight then expects the acknowledged
  versions; all other checks still apply, and both Workers are deployed again.
- **Reconcile** after a lost publication or a manual deployment: `mode: reconcile` with
  `reconcile_commit=<full SHA of the deployed commit>`. Take the commit and both version IDs from the
  original delivery run's summary, or from the manual deployment's record. The recorded commit is
  always this explicit one, never the head of `main`. It must be on `main` with a successful CI run,
  and the version and release notes are read from it. There is no build and no deployment.
  - **Provenance:** both active versions must equal the acknowledged ones. Each version's deployment
    message (Cloudflare version annotation `workers/message`, set by `wrangler deploy --message`) must
    start with `Watchlist <version> (<first 12 characters of the commit>),`. Every automated delivery
    writes this message. A manual deployment that is to be recorded must set it on both Workers:
    `npm run build`, then the two `wrangler deploy` commands of `npm run deploy`, in the same order,
    each with `--message "Watchlist <version> (<12 characters>), manual deployment"`. Without a
    matching message the reconciliation stops.
  - The smoke tests must then see the commit's version before the release and its record are
    published. No redeployment is needed.

Nothing is ever rolled back, restored or retried automatically.

### Recovery freeze

Before any production recovery action, the
[recovery runbook](recovery.md#incident-checklist-both-stores) sets `PRODUCTION_DELIVERY` to
`frozen`. It then waits until no *Production Delivery* run is queued or in progress. The variable goes
back to `open` only after the recovery is complete (for Research, after the plan and the Cron Trigger
are deleted). Missing or any other value stops every delivery, and disabling the workflow in the
Actions tab pauses it too.

**The variable is a job-start snapshot, not an atomic lock.** GitHub resolves environment variables
when a job starts, and the workflow token cannot re-read them. Setting `frozen` therefore stops only
runs whose deliver job starts afterwards; a run already in progress keeps the old value. This is why
the runbook's wait for running deliveries is mandatory.

Independently of the variable, the recovery's Secret changes create new Worker versions, so the next
delivery after a recovery stops at the version check until the operator acknowledges the new versions.

**Remaining race (accepted, no lock service):** a hold set by an operator within seconds of a running
delivery's final preflight, or during its deploy step, is not seen by that run. The runbook's
check for running deliveries closes this window procedurally.

### One-time enablement (Phase C, Product Owner)

**Performed** (steps 1–6 complete; accepted by the Product Owner 2026-12-27; record:
[TASK-065 §19](../tasks/065-automated-delivery-and-deployment.md#19-phase-c-enablement-record)). The
validation passed on its third run, after two pre-write failures and reviewed corrections. Kept as the
procedure for re-enabling after a retirement, and as the reference for the configured state. One
consolidated Product Owner approval covers steps 1–6. Every step is performed by the Product Owner
(the agent changes no GitHub setting and dispatches no workflow). Nothing here writes to production;
the first production write is the first real release (step 7, pending).

**The approval covers:**

- two Cloudflare API tokens with exactly the permissions below, including acceptance of the
  account-wide *Workers Scripts: Edit*;
- one Access service token and one *Service Auth* policy on the production Access application;
- the GitHub environment `production` with five secrets and one variable;
- one read-only validation dispatch (`mode: verify`).

**Safe order:**

1. **Protected environment first, frozen** (Settings → *Environments* → `production`):
   - deployment branches: *Selected branches*, `main` only;
   - no required reviewer, no wait timer, administrators may **not** bypass;
   - variable `PRODUCTION_DELIVERY` = `frozen`, no secrets yet.

   It must exist before the workflow reaches `main`: GitHub creates a referenced but missing
   environment automatically, *without* protection rules.
2. **Merge without effect.** Merge TASK-065 into `develop` and, with the next release PR, into `main`.
   While `develop` holds no runtime change since 4.0.0, the plan skips: no environment access, no
   production access, no redeployment of 4.0.0, no release. Should a run reach the deliver job anyway,
   it stops at the frozen interlock and the missing credentials before any write.
3. **Cloudflare credentials** (dashboard → *My Profile* → *API Tokens*, custom tokens, *Account
   resources*: include only this account; optional *Client IP filtering* is not usable with
   GitHub-hosted runners). Give both an expiry date and record it in the operations folder.
   - *Deploy token:* Account → **Workers Scripts: Edit** (account-wide; accepted by the Product Owner
     as a residual risk, 2026-12-26) and Account → **Account Settings: Read** (read-only account
     metadata for Wrangler's account lookup, as in Cloudflare's Workers template; approved by the
     Product Owner as a least-privilege adjustment for Wrangler compatibility, 2026-12-26). The read-only
     validation never uses the deploy token, so it cannot show whether this permission is needed. No
     zone, KV, Access or user permission. If Cloudflare's *Individual Workers* permissions allow deploying named Workers,
     prefer them, limited to `watchlist` and `watchlist-research-store` (unverified).
   - *Read-only token:* Account → **Workers Scripts: Read**. No zone permission.
4. **Access service token** (Zero Trust → *Access* → *Service credentials* → *Service Tokens*), for
   example `watchlist-delivery-smoke`, with an expiry date. On the existing production Access
   application, add a policy with action **Service Auth** that includes only this token. Do not change
   the existing allow policy.
5. **Secrets and opening:** add the environment secrets `CLOUDFLARE_ACCOUNT_ID`,
   `CLOUDFLARE_DEPLOY_TOKEN`, `CLOUDFLARE_READ_TOKEN`, `ACCESS_SERVICE_TOKEN_ID` and
   `ACCESS_SERVICE_TOKEN_SECRET`. Then set `PRODUCTION_DELIVERY` = `open`.
6. **Validation run (read-only):** *Actions* → *Production Delivery* → *Run workflow* on `main`,
   `mode: verify`. It runs the preflight and the smoke tests against the running 4.0.0 (configuration
   metadata and the document only; no build, deployment, data access or release). It validates the
   tokens, the API response shapes (including the script list's `routes` field and the version
   annotations) and the service-token path.
   - **Exit criterion:** the job summary shows every mandatory preflight and smoke check as passed.
     Only the documented gaps (headroom, authenticated data path, Research reachability) may be
     unavailable.
   - On a failure (always pre-write), set `frozen`, report the job summary, fix in a reviewed PR and
     repeat.
7. **First real delivery** (not part of this approval's steps; it is authorized by its own merge):
   TASK-080 / 4.1.0. Record the delivery evidence in the TASK-065 record. From then on the release's
   delivery record replaces the baseline.

**Undo at any time:** set `PRODUCTION_DELIVERY` = `frozen`, or disable the workflow in the Actions tab.
To retire the pipeline entirely, also revoke both Cloudflare tokens and the service token, and remove
the *Service Auth* policy and the environment. None of these changes production.

Rotation and revocation: replace a token or the service token by updating the environment secret; an
expired or revoked credential fails the preflight or the smoke tests, never silently.

## Compatibility and migration rules

- **RPC is additive.** New optional input fields, new output fields and new methods only. An older
  application then keeps working against a newer storage Worker. Additive redeployment with an old
  application still running was exercised remotely in TASK-048b; a breaking RPC change was never
  tested and is not supported: it would need a multi-step rollout planned in its own task.
- **Schema migrations are forward-only** (`src/research-store/schema.ts`). They run inside the object
  on its next start, in one transaction, and are never undone by deploying older code. Storage code
  that finds a newer schema version refuses to start that object (every call fails generically, the
  data is kept); a rollback of the storage Worker past a migration therefore makes Research
  unavailable rather than resetting it.
- **Class lifecycle changes** (new, renamed or deleted Durable Object classes) are migrations in
  `src/research-store/wrangler.jsonc`. Deleting the class or the storage Worker permanently deletes
  every user's Research.
- **Order.** Storage Worker first, always. A schema or RPC change that the application needs must be
  deployed in a storage release that is compatible with the application already running.

## Rollback

What rollback can and cannot do (Cloudflare documentation, checked 2026-12-20; not exercised for these
Workers):

- `wrangler rollback [<version-id>]` or dashboard → Worker → Deployments → *Rollback* restores an
  earlier **code version** (one of the 100 most recent, not deleted by version retention). It does
  not change bound resources or data: KV documents, Durable Object data and schema stay as they are.
- A rollback is **blocked** across a Durable Object class lifecycle change. For
  `watchlist-research-store`, the first deployment (migration `v1`) has no earlier version to return
  to; the storage Worker is rolled back only between versions with the same migrations.
- Pages loaded before a rollback can still request the newer version's assets.

Procedure:

1. **Application only** (the usual case): roll `watchlist` back to the version ID recorded in step 4
   of the [4.0.0 procedure](#400-production-deployment-procedure-task-058). A 3.x version has no Research binding or routes; Research data is kept and
   reachable again after a later redeploy. Valuation documents are compatible both ways: the tasks
   after tag `3.2.2` changed no key layout or document format (a cleared Target Price document is
   stored as `{}`, which older code reads as empty). Older code does not enforce the 4.0.0 capacity
   limits while it runs.
2. **Storage Worker**: only to an earlier version with the same migrations, and only if the
   application running at that time is compatible with it. Never delete the storage Worker or its
   class to roll back. **Never during a Research recovery** (from the hold to the deletion of the plan):
   a rollback could skip the generation renewal of a restored object
   ([backup and recovery](recovery.md#mandatory-safeguards)).
3. After any rollback, repeat the smoke test and record the active version IDs.

KV data is not versioned and a code rollback restores no data. Data recovery is described in
[backup and recovery](recovery.md).

## Post-deployment smoke test

1. Open the `workers.dev` URL in a private browser window.
2. Enter an allowlisted email address and confirm that Cloudflare Access sends a One-Time PIN.
3. Enter the PIN and confirm the Watchlist UI loads (not "Authentication is required.").
4. Create or load a Watchlist and confirm it persists. This exercises `user:<verified-sub>:watchlists`
   in production KV, keyed by the JWT's verified `sub`, never by email.
5. Attempt the same with a non-allowlisted email and confirm that Access blocks the login before the
   application is reached.
6. **Research (4.0.0):** the Research markers of the active Watchlist load (*Not assessed* for a new
   user, never *Research unavailable*); open a stock's drawer, add a review, reload the page and see
   it again; the Research Overview counts it.
7. **Headers (4.0.0):** in the browser's developer tools, the document carries
   `Content-Security-Policy` with a nonce and `Cache-Control: no-store`, and no console CSP violation
   appears; an `/api/` response carries `Cache-Control: no-store`; a `/_app/immutable/` script or
   stylesheet carries `Cache-Control: public, immutable, max-age=31536000`.
8. **Version (TASK-079):** the page footer shows `v` followed by the `package.json` version of the
   deployed release commit (for example `v4.0.0` or `v4.0.0-rc.1`), readable on desktop and mobile.
   The package version is not a unique build identifier: builds of the same version look the same, so
   record the commit and the Worker version ID separately.

**Verification record (TASK-028):** steps 1–3 were confirmed manually in production with an
allowlisted address (no address is recorded here). Step 5 was confirmed with a non-allowlisted
address: Access shows the PIN step but delivers no PIN, so the application stays unreachable. This
is expected Access behaviour (it avoids revealing allowlist membership) and need not be repeated
unless the Access policy changes.

**Verification record (TASK-058, 4.0.0):** steps 1–4 and 6–8 were confirmed in production by the
Product Owner on 2026-12-24/25 with the existing Access identity: footer `v4.0.0`, existing data
preserved, a genuine Research review saved and persisted, and `no-store`, CSP and immutable-asset
headers as expected. Step 5 was not repeated (Access policy unchanged). Details:
[TASK-058 §22.8](../tasks/058-production-deployment.md#228-authenticated-smoke-test-102105-product-owner-2026-12-2425).

## Research storage deployment

`watchlist-research-store` (hand-written, `src/research-store/`) owns the SQLite-backed Durable
Object class and its `new_sqlite_classes` migration `v1`. The application `watchlist` binds to it by
`script_name` and carries no migration. Binding to a not-yet-deployed script has not been verified,
which is why the storage Worker always goes first.

### Research storage deployment requirements

These are **release gates** for every deployment path: the manual procedure above, the candidate
environment of TASK-056 Phase B, automated deployment (TASK-065) and the 4.0.0 release (TASK-058).
**Production (4.0.0, TASK-058 §22.5–22.9):**

- 1: the first deployment with `--secrets-file`.
- 2: `npm run deploy` kept both Secrets.
- 3: no Secret change and 0 `generation_renewed`.
- 4: not exercised (no recovery).
- 5 and 6: verified unauthenticated (`1042`) and in the dashboard.
- 7: `"eu"` configured and operational; physical placement unverified.
- 8: smoke test and 0 gate failures.

Candidate evidence (TASK-056 Phase B record, §22.9, accepted 2026-12-24): 1 in B1-C; 2, 5, 6 and 8 in B5-4; 3 in B5-4 as "no Secret change by the deployment" (log
confirmation unavailable); 4 observed as a procedure in B3; 7 by configuration and the fail-closed
factory (physical placement unverified).

1. **Initial provisioning.** The storage Worker's first deployment supplies
   `RESEARCH_STORE_RECOVERY_EPOCH` and `RESEARCH_STORE_HOLD=off` with `--secrets-file` (procedure
   steps 5 and 9). It is a manual Product Owner action; no pipeline or script provisions them.
2. **Secrets preserved.** Later deployments supply no recovery Secret; `wrangler deploy` keeps the
   existing ones, and `secrets.required` rejects a deployment if one is missing
   ([Deploy](#deploy)). Restore a missing Secret by hand; never by re-running provisioning.
3. **Epoch never changed automatically.** Only an operator changes the epoch, only forward, and only
   for a recovery ([backup and recovery](recovery.md#research)). No deployment, pipeline, rollback or
   configuration import may set, regenerate, reuse or revert it: each change renews every user's
   generation, and an older value closes Research.
4. **Freeze during a recovery.** No deployment or rollback of the storage Worker, manual or automated,
   from the hold to the deletion of the plan ([Rollback](#rollback),
   [mandatory safeguards](recovery.md#mandatory-safeguards)). The automated delivery is paused by its
   interlock (`PRODUCTION_DELIVERY` not `open`). It also refuses a present plan Secret or Cron Trigger,
   and versions changed by the recovery's Secret changes ([recovery freeze](#recovery-freeze)).
5. **Private storage Worker.** `workers_dev: false`, `preview_urls: false`, no routes or custom domains,
   and a `fetch` handler that answers `404` (tested on local `workerd`); actual exposure is verified by
   procedure step 11 after every manual deployment, and by the preflight and smoke tests of every
   automated delivery.
6. **No permanent Cron Triggers.** The committed `triggers.crons: []` removes any Cron Trigger on every
   deployment; a trigger exists only temporarily during a recovery. Procedure step 11, or the automated
   preflight, confirms none remains.
7. **EU jurisdiction.** The application fails closed unless the committed `RESEARCH_STORE_JURISDICTION`
   is exactly `eu`; no deployment path may override it. The local-only value
   (`LOCAL_DEVELOPMENT_ONLY_DEFAULT_NAMESPACE`) is compiled in as a comparison constant, must never be
   set on a deployed Worker and appears in no committed configuration (tested). Changing the
   jurisdiction later addresses different, empty objects. The objects' actual EU placement is
   unverified (TASK-056 Phase B).
8. **Research available afterwards.** Smoke-test step 6 passes and the logs show no
   `research_store_failure` with a gate category (`global_hold`, `configuration_invalid`,
   `epoch_reverted`, `recovery_closed`; procedure step 12). **Automated delivery: not verified
   automatically.** Research reachability needs an authenticated user, so the smoke tests report it as
   *unavailable*. Until a safe machine identity exists, check it after every delivery (each one
   deploys the storage Worker): open Research once as the owner, and look for gate failures in Workers Logs
   ([diagnostics](diagnostics.md#health-signals-and-troubleshooting)).
