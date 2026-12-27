# ADR-018: Automated production delivery through GitHub Actions after a merge into `main`

- **Status:** Accepted (Product Owner, 2026-12-26, during TASK-065: mechanism, trigger and smoke-test
  coverage, as listed under *Decision*). Items 5–8 were revised the same day after the Product
  Owner's code review (simplification: path-based classification with the declaration deciding,
  delivery records instead of tags, both Workers on every delivery, final preflight after the build).
  The one-time production enablement is a separate, later approval (TASK-065 Phase C).
- **Origin:** [TASK-065](../tasks/065-automated-delivery-and-deployment.md)
- **Implementation:** Implemented locally (`.github/workflows/delivery.yml`, `scripts/delivery/`),
  tested with mocked Cloudflare and GitHub responses. Phase C enablement approved by the Product Owner on 2026-12-26 (the account-wide *Workers Scripts:
  Edit* scope accepted as a residual risk). **Enabled:** Phase C was accepted on 2026-12-27, after a
  successful read-only validation against production 4.0.0. No automated deployment has run yet; the
  first is TASK-080 / 4.1.0.
- **Supersedes:** the planning note in the ROADMAP and in the TASK-063 record that TASK-065 would use
  Cloudflare Workers Builds with no Cloudflare deployment token at GitHub. No earlier ADR is affected.
  Production deployment stops being a manual Product Owner action only for routine releases.

## Context

Release 4.0.0 was deployed by hand (TASK-058). The Product Owner wants the merge of a reviewed
release pull request into `main` to be the only routine deployment approval. The pipeline must
deploy the exact commit that CI verified, keep the two-Worker order (storage Worker first), meet the
[Research storage deployment requirements](../operations/deployment.md#research-storage-deployment-requirements)
1–8, refuse to run during a Research recovery (ADR-017), and never roll back, restore or change a
Secret.

Findings from the official documentation, checked 2026-12-26:

- **Workers Builds** connects one repository to one Worker and builds on every push. It cannot wait for
  GitHub CI on a specific commit, order two Workers with a fail-fast stop, or run preflight checks.
- **`workflow_run`** always runs the workflow file of the default branch (`develop`), and its
  `GITHUB_REF` is the default branch. A GitHub environment that only `main` may use would therefore
  never release its secrets to such a run, and the deployment logic would come from unreleased code.
- **Cloudflare API tokens.** The *Workers Scripts* permission is account-scoped. It cannot be limited
  to one Worker. The API also lists *Individual Workers* permissions, whose suitability for deployment
  is unverified. Routes are zone-scoped, but the account-level script list reports each Worker's
  routes, so the read-only token needs no zone permission.
- **GitHub token.** The workflow token has no permission for Actions variables, so a running job sees
  an environment variable only as it was when the job started.
- **Access service tokens.** Cloudflare issues an Access JWT with `sub: ""` and no `email` for them.
  The application's identity policy rejects a blank subject (ADR-003, ARCHITECTURE.md "Authentication
  and user identity").

## Decision

1. **GitHub Actions with Wrangler**, in a separate workflow `Production Delivery`
   (`.github/workflows/delivery.yml`). `ci.yml` stays verification-only and unchanged.
2. **Trigger:** `push` to `main`, plus a manual dispatch on `main`. The first job waits, bounded, for
   the post-merge CI run of the **same commit** and requires a successful `CI Gate`. It stops when
   `main` has moved on. The run uses the merged commit's own workflow file.
3. **Credentials** are secrets of a GitHub environment `production` that only `main` may use. There
   are two Cloudflare tokens for this one account: a deploy token (*Workers Scripts: Edit*, the
   unavoidable account-wide scope) and a separate read-only token for preflight, verification and smoke
   tests. A third credential is an Access service token for the smoke tests. Each one reaches only the
   step that needs it. There is no mandatory reviewer on the environment.
4. **Smoke-test identity:** an Access service token with a Service Auth policy on the production
   application. It passes Access but is never a user. Covered: the document, its headers, the version,
   the immutable assets, and the application's own `401` for the machine. The authenticated data path
   and Research reachability are reported as **unavailable**. No identity bypass or diagnostic endpoint
   is added.
5. **Release state:** each published release ends with a machine-readable delivery record (version,
   commit, Worker version IDs), written only after a verified delivery. The last verified delivery is
   the newest such record whose commit is an ancestor of the candidate. Before the first one, it is a
   committed bootstrap baseline: 4.0.0 with the version-ID prefixes recorded in TASK-058. A tag alone
   is never proof of delivery. The final preflight requires production to match the expected versions,
   so a run never silently repeats after a partial failure or a change outside the pipeline.
   Exceptions are operator-driven dispatches that acknowledge the reconciled active versions: a retry,
   or a *reconcile* that records a production state without redeploying. A reconciliation names the
   deployed commit explicitly and never records the run's head. Both active versions must carry the
   deployment message that every delivery writes (`Watchlist <version> (<commit>)`, Cloudflare's
   version annotation).
6. **Risk policy:** the changed paths since the last verified delivery are classified by path only:
   documentation, an explicit list of tooling the build never reads, or runtime; anything else stops.
   The reviewed release notes declare the risk class and the backup decision. Paths set a minimum
   (security, persistence, storage Worker, Wrangler and build configuration are at least `elevated`),
   which the declaration may exceed but never undercut. The preflight's committed-configuration
   invariants independently refuse critical configuration and migration changes. Critical releases
   and releases that need a backup are not delivered automatically.
7. **Deployment and preflight order:** the deliver job builds first. It then runs the final, live
   preflight immediately before writing, and deploys both Workers on every delivery with the steps and
   runner of `scripts/deploy-ordered.mjs`. Each Worker is verified at 100 % before the next step.
   Unexpected API response shapes or incomplete pages fail closed.
8. **Recovery freeze:** the GitHub environment variable `PRODUCTION_DELIVERY` must be exactly `open`.
   The recovery runbook sets it to `frozen` before the hold and waits for running deliveries. The
   preflight also refuses a present plan Secret or a Cron Trigger. Because setting a Secret creates a
   new Worker version, any hold or epoch change after the last delivery also fails the version check.
   The variable is a job-start snapshot, not an atomic lock. Secret values are never read.

## Alternatives considered

- **Workers Builds** (the earlier planning note): rejected, for the reasons under *Context*.
- **A deploy job inside `ci.yml`:** rejected. It would give the verification workflow secrets and a
  deployment step, against its accepted properties (CLAUDE.md, "Continuous Integration").
- **`workflow_run` after CI:** rejected (default-branch workflow file and ref).
- **Unauthenticated smoke tests only:** rejected by the Product Owner; document-level coverage was
  chosen.
- **A synthetic machine user in the application:** not chosen. It would change ADR-003, and would need
  its own task and approval.

## Consequences and limitations

- A Cloudflare deployment credential now exists at GitHub, limited to the `production` environment and
  `main`. Its account-wide *Workers Scripts* scope can change any Worker in the account. Repository
  administrators can change the environment.
- Each push to `main` occupies one runner while it waits for CI (free for public repositories).
- Authenticated data and Research checks are unavailable. A successful delivery is reported as verified
  **with these documented gaps**, never as fully verified.
- Response shapes of the Cloudflare API endpoints were taken from the documentation (several are marked
  deprecated) and are only mock-tested until the first authorized run. Unexpected shapes fail closed.
- Destructive schema changes are not detected automatically; they rely on the reviewed declaration and
  CI's compatibility tests.
- A recovery hold set within seconds of a running delivery's final preflight is not seen by that run.
  The recovery runbook excludes this procedurally (freeze, then wait for running deliveries); there is
  no distributed lock.
- Committed-configuration parsing uses Wrangler's `experimental_readRawConfig`; a Wrangler upgrade is a
  reviewed dependency change.
- Manual deployment (`npm run deploy`), rollback, backup and recovery stay manual runbooks with their
  existing approvals.
