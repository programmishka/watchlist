# TASK-056 Phase B — Remote Operational Verification

**Status:** Done (B0–B7 complete; B7 executed under Approval D, 2026-12-25)  
**Prerequisites:** TASK-056 Phase A, TASK-072, TASK-073 and TASK-074; verify their actual CI and acceptance status.  
**Release:** 4.0.0  
**Findings:** R1, SDI-07

## 1. Objective

Verify the actual Cloudflare operational behaviour of the release candidate, not merely local workerd behaviour. Close R1 and SDI-07 only on sufficient evidence. Reuse TASK-048b, TASK-056 Phase A, TASK-072, TASK-073 §14.6 and TASK-074 evidence and reconcile this specification with the current authoritative documentation. Report discrepancies before proceeding. No production deployment is authorized.

## 2. Constraints and approval model

Follow CLAUDE.md and the native-first policy. No new permanent infrastructure, dependencies, application changes or operational scripts. No Git-state changes (including stash), pushes, merges or workflow triggers. No production data access or mutation. Never use production bindings, secrets or object identities for experiments. Use synthetic data and separate identities; the operator performs real Access login without sharing credentials or tokens. Do not put credentials, raw logs, user IDs, backup contents or secrets in the public repository.

Every remote action or explicitly bounded batch of actions requires separate Product Owner approval of exact commands, account, resources, expected effects, budget and stop conditions. Read-only remote inspection also requires approval. Destructive restores, rollback, undo and cleanup require their own approval. This task authorizes local B0 preparation only. Stop at each gate; do not infer approval from previous tasks. No paid upgrade or paid resource. Stop on unexpected usage, exposure, resource identity, authentication, integrity or cost. Preserve evidence before rerunning tests.

## 3. B0 — Local preparation

Read current runbooks, ADR-015/017, decision register, roadmap, Wrangler configs and relevant task records. Identify candidate commit and exact build/runtime versions; verify green CI and unresolved acceptance decisions without inventing evidence. Prepare an ordered command plan and resource inventory. Proposed names: watchlist-candidate, watchlist-candidate-research-store and a dedicated candidate KV namespace; verify availability before creation. Use isolated configuration and local state, not production config substitutions that could accidentally target production. Identify how a real Access-protected candidate hostname can be provisioned on the existing Free account; do not assume a zone or custom domain exists. If unavailable, propose a narrower synthetic-auth experiment and leave real Access gates open.

Prepare account-wide quota baseline, expected requests, reads, writes, storage, CPU, logging and cleanup costs. Obtain current official limits and distinguish dashboard observations from documentation. Proposed provider experiment ceiling: fewer than 40 Yahoo network requests (including cookie/crumb calls), at most one KV write for the provider experiment; other setup/recovery writes have separate explicit budgets. Use a smaller approved budget if necessary. Define stop conditions and exact measurement methodology. Present B1 plan and stop.

## 4. B1 — Candidate provisioning (approval required)

Create only approved temporary resources. Deploy private storage Worker first, then app; verify migration, cross-script binding and EU jurisdiction. Provision required recovery epoch (fresh UTC label, never reuse), hold=off and plan absent in normal operation using the documented first-deploy secrets-file mechanism. Reconcile any parser ambiguity concerning absent plan before deployment. Keep secret files outside repo, restrict permissions, remove after use. Verify storage workers.dev, preview/version URLs, routes and custom domains are disabled or unreachable; record any unverified URL form. No permanent cron. Verify app is Access-protected before exposing test data. Use two synthetic users and isolated KV documents. Verify normal Valuation and Research access. Record versions and stop for B2 approval.

## 5. B2 — Authentication and HTTP security

Using operator-approved authenticated sessions and synthetic data, verify RS256, issuer/audience/expiry enforcement, fail-closed behaviour, user isolation and spoofed identity rejection. Check real Access login, session expiration behaviour, cookie attributes (record attributes only), and API response handling after expiry. Do not change production Access policy or force real key rotation; use existing synthetic rotation evidence and document any unverified real rotation. Verify no-store on successful/error API responses, framework-generated redirects/CSRF responses separately, authenticated HTML caching, nosniff, referrer policy, frame protection, HSTS at edge, enforced production CSP, hydration and accessibility, and any injected Cloudflare scripts. Test ordinary desktop/mobile interactions. Record exact scope of any unverified checks. No token capture in reports.

## 6. B3 — Research recovery (R1)

Follow TASK-073 §14.6 and recovery runbook; reconcile with actual code before execution. Use two synthetic EU objects; establish baseline records, generation, revision, retry keys, cursor and bookmark; add later mutations and independently mutate the second user. Confirm object name/jurisdiction and actual bookmark semantics. Test time-based bookmarks after realistic delay within approved budget; distinguish bookmark restore from time-based lookup. Do not implement bookmark logging here.

Freeze storage deployments/rollbacks except explicitly required recovery configuration transitions. Activate independent global hold; verify all Research access is blocked and Valuation remains available. Quiesce target, bump epoch once with a never-used value, arm restore and wake via approved temporary cron. Verify actual PITR and restart, target data restored, atomic generation renewal, integrity check and completion. Do not release hold before verified completion and explicit operator approval. Verify stale edits, retry intents and cursors rejected, fresh mutation succeeds, second user's acknowledged data unchanged (generation may change). Verify cron removal and normal configuration after completion.

Separately approve and test accidental plan removal while hold remains on; verify no premature reopening, fresh generation and a safe documented completion path. Never intentionally revert epoch or rollback during an active recovery except a separately approved isolated destructive experiment with no production impact. Undo and secret rollback semantics are optional separate experiments; report as unverified if omitted. If time-based lookup fails, report exact limitation and request D4 decision; do not claim arbitrary-time recovery. R1 remains open unless required actual restore, generation, isolation, integrity and safe reopening evidence succeeds and operator accepts remaining limitations.

## 7. B4 — Market data and resource measurements (SDI-07)

Use approved representative valid symbol sets, no fabricated live symbols or unnecessary requests. Measure staged sizes 50, 100, 200, 500, 1000 where budget permits; stop escalation on provider throttling, timeout, CPU/resource error or budget exhaustion. Count actual outbound requests including library authentication calls, FX and other subrequests separately. Verify 200-symbol/8000-byte batch bounds, concurrency <=2, max 10 batches, 5-second call timeout and 10-second Yahoo deadline as implemented; distinguish observed live behaviour from local deterministic failure tests. Do not deliberately overload provider or induce outages. Verify partial results and allocation 503 policy using existing controlled evidence or approved synthetic tests. Record Cloudflare CPU (not wall time), duration, outcome, subrequests, KV/DO usage and available dashboard counters. Compare with current Free limits; no extrapolation from local CPU alone. If 1000 stocks cannot be verified or exceed limits, keep SDI-07 open and propose optimization, supported limit adjustment or explicit operating decision. No code change or plan upgrade.

## 8. B5 — Backup, restore and deployment operations

Use candidate KV only. Follow recovery runbook: distinguish absent key from literal 'Value not found', preserve bytes, verify backup integrity, restore only approved synthetic keys and confirm second user unaffected. Approve destructive restore separately. Verify partial deployment failure handling and ordered deployment without inducing production failures. A Worker rollback is not data rollback; test compatible candidate rollback only with separate approval and outside recovery. Verify recovery secrets survive ordinary deployment and no epoch changes or cron remains. If secret rollback semantics cannot be established, retain documented freeze requirement. Propose protected local backup retention of at most 30 days; record as decision pending unless explicitly accepted.

## 9. B6 — Observability and privacy

Inspect approved candidate logs and dashboard metrics. Record only redacted aggregate evidence. Assess URL, symbol, IP, header and Yahoo crumb logging, native yahoo-finance2 logger configuration and Cloudflare sampling/retention options. Do not intentionally leak tokens or generate provider errors to collect secrets. No logging changes without approval. Recommend minimal settings and record O-LOG decision separately. Distinguish SQL counters from billed usage and verify available account metrics, not assumed equivalence.

## 10. B7 — Evidence, cleanup and completion

Prepare gate table with PASS/FAIL/PARTIAL/NOT VERIFIED, exact evidence, dates, candidate versions, limitations, actual resource use and required decisions. Obtain separate cleanup approval listing exact candidate resources and destructive effects. Remove app before store, then isolated KV and candidate-only Access configuration as appropriate; remove temporary cron, local secret files and synthetic backups according to approved plan. Verify candidate resources gone and production untouched. Never delete shared or production resources. If cleanup is deferred, document remaining exposure and owner.

Update existing TASK-056 record, recovery/deployment/diagnostics runbooks, ROADMAP and decision register concisely. Update ARCHITECTURE only for actual architectural facts; preserve historical audit evidence and append remediation status. No new report file unless necessary and approved. Carry forward first-deploy secrets, secret preservation, epoch monotonicity, recovery freeze, private store, EU jurisdiction and no permanent cron to TASK-065 and TASK-058. Record SDI-02/03 residual risks, UUID provenance and other open decisions without assuming acceptance.

Verdict: PASS only for verified mandatory gates; CONDITIONAL for explicit outstanding limitations or deferred tests; BLOCKED for failed mandatory release gates. Technical completion is separate from Product Owner acceptance and release approval. R1 and SDI-07 must not be closed merely because local tests passed. If real Access or CPU evidence is unavailable, state that explicitly. No production release authorization. Stop before TASK-057 and TASK-065.

## 11. Verification policy

Use existing tests and prior evidence; targeted local checks only if necessary. Documentation-only changes require formatting and link checks, not repeated full suites. Full regression and CodeQL remain GitHub CI responsibilities. Report actual executed checks, skipped checks and reasons, failures and preserved diagnostics. Do not rerun until green without diagnosis.

## 12. First deliverable

Complete B0 only and return the exact proposed B1 commands, resource names, Access feasibility, budget, prerequisites, stop conditions and approval request. Do not perform remote actions until approved.

## 13. B0 record (2026-12-22)

**State:** B0 complete locally; **stopped at the B1 approval gate**. Nothing on Cloudflare was read,
created, changed or deleted; no production data, Secret or Access setting was touched; no Yahoo or
Frankfurter request was made. Sources outside the repository: public GitHub Actions run metadata and
Cloudflare's public documentation (fetched 2026-12-22). The task is not `Done`; R1 and SDI-07 stay open.

### 13.1 Baseline and prerequisites

| Item | Value |
| --- | --- |
| Branch, HEAD | `feature/056-Phase-B-Remote-Operational-Verification` at `ca985bf` (this specification on top of `c708d9f`, the TASK-074 merge into `develop`); clean at the start |
| Candidate code | Identical to `c708d9f`: `git diff c708d9f ca985bf` touches only this file. The B1 candidate commit is the commit that contains this record, provided its code diff against `c708d9f` is still empty (B1 precondition P3) |
| Runtime | Node.js 26.8.1 locally (CI pins 24.24.0), Wrangler 4.172.1 (4.176.2 available, not upgraded), compatibility date 2026-09-03 and flag `nodejs_als` (app); other versions as in the Phase A baseline, unchanged |
| GitHub CI (public run metadata, read 2026-12-22) | Workflow `CI` succeeded for PR #29 (TASK-072, run `50614725515`), PR #30 (TASK-056 Phase A + TASK-073, head `e9a6589`, run `50659626414`), PR #31 (TASK-074, run `50793057861`), and for the post-merge `develop` pushes `f6f82db` (`50615184136`), `0a128f4` (`50660729526`) and `c708d9f` (`50794586046`). The `dynamic` runs next to them (presumably CodeQL default setup) also succeeded; not inspected further. No CI run exists for `ca985bf` |
| Product Owner acceptance | **Not recorded** for TASK-055, 060, 068–074 or TASK-056 Phase A (verdict CONDITIONAL); TASK-071's residual-risk confirmation is open. A merge or a green CI run is not treated as acceptance |
| Production | `origin/main` is at tag `3.2.2` (`39abe40`); the deployed version is unknown. No production observation is part of B0 |

### 13.2 Discrepancies and findings (reported before proceeding)

| # | Finding | Evidence | Consequence for the plan |
| --- | --- | --- | --- |
| F1 | `npm run deploy` (`scripts/deploy-ordered.mjs`) hard-codes the production configurations; it cannot target a candidate without a code change or a production-configuration substitution, both excluded by §2/§3 | Script source | The candidate runs the same three steps (build → store → app) by hand with `-c` candidate configurations. The script itself stays remotely unverified (Phase A C3 remains PARTIAL); its first real run is TASK-058 or TASK-065 |
| F2 | **Environment override of the secrets file.** For a dotenv-format `--secrets-file`, Wrangler 4.172.1 expands the file and lets an exported shell variable of the same name replace the file's value; JSON files are taken literally. `null` entries are dropped (absent); empty strings are kept | Wrangler source (`parseBulkInputToObject`, `expandParsedDotEnv`) | Use JSON secrets files only; B1 precondition: no `RESEARCH_STORE_*`/`ACCESS_*` variable in the operator's environment. Applies equally to the production checklist (deployment guide updated) |
| F3 | **Absent plan versus empty plan.** `parseRecoveryPlan` treats only an unset value as "no recovery"; an empty or whitespace string fails `JSON.parse` and closes every Research object. `wrangler secret put` trims trailing whitespace from stdin, so a trailing newline in an epoch/hold file is harmless | `recoveryConfig.ts`; Wrangler source (`trimTrailingWhitespace`) | Normal operation: the plan key is omitted from the secrets file, never set to `""`; it is removed with `wrangler secret delete`. No parser change needed; recovery runbook updated |
| F4 | `wrangler kv namespace create` offers, by default, to write the new binding into the configuration it discovers; inside the repository that is the production `wrangler.jsonc` | Wrangler source (`createdResourceConfig`) | Every Wrangler command runs from the operations directory with an explicit `-c` candidate configuration; namespace creation adds `--update-config=false` |
| F5 | Real Access shares the account's single Zero Trust organization: `ACCESS_TEAM_DOMAIN` on the candidate necessarily has production's value (a configuration value, not a credential). The **AUD must be candidate-specific**. An existing Access application that covers all `workers.dev` hostnames or all Workers of the account would cover the candidate with production's audience | Architecture §7.2; Cloudflare workers.dev docs ("protect all Workers … in an account") | Precondition R4 checks the coverage of the production Access application. **Stop** if the candidate would inherit it. Using the shared team domain needs Product Owner acknowledgement (§2 "never use production secrets") |
| F6 | Bootstrapping the AUD: the app's required Secrets must exist at its first deployment, but a candidate Access application (and its AUD) can only be created for an existing Worker | `secrets.required`; Wrangler first-deploy rule | First app deployment with the real team domain and the unusable AUD `candidate-aud-pending`, so every request fails closed; Access is enabled immediately afterwards and the real AUD is set with `secret put`. The short window without Access also gives Cloudflare evidence of fail-closed behaviour (B1 C10) |
| F7 | Synthetic identities: Access `sub` is per Zero Trust user, so logging in with an address used in production would reproduce the production identity | Architecture §7.2 | Two email addresses never used with production, allowed only by the candidate policy; each takes one Zero Trust seat until removed (*Remove users*; revoking does not free a seat) |
| F8 | Cron Trigger changes take up to 15 minutes to propagate and scheduled invocations can be missed meanwhile; the Free plan allows 5 Cron Triggers per account | Cloudflare cron and limits docs | B3 allows ≥ 15 minutes after adding the trigger; a user request also starts the target (fallback, recorded separately from the cron evidence); account cron count checked in R3 |
| F9 | §7 asks for staged sizes 50–1,000 within fewer than 40 Yahoo requests and one KV write; TASK-074 proposed 25/200/1,000 with 1–3 writes | Both records | Reconciled in §13.6: one Watchlists document with five lists, no Target Price document (allocation then has only factor 0, which exercises composition and the allocation path but not a distribution; the `503` policy is taken from the existing local evidence) |
| F10 | Real equity symbols: an agent-generated list could contain fabricated tickers | §7 | The Product Owner supplies or approves a list of 1,000 real, currently listed equities from a public source, mixed currencies, symbols ≤ 20 characters (prerequisite P6) |
| F11 | Per-request outbound counts are not in invocation logs as documented (`cpuTimeMs`, `wallTimeMs`, `outcome` are); the dashboard shows aggregate subrequests per Worker | Workers Logs docs | Yahoo/FX counts are measured as the dashboard aggregate for the B4 window plus the deterministic upper bound; exact per-request counts need Workers tracing (a candidate-only configuration deviation, separate decision) or stay NOT VERIFIED |
| F12 | Phase A's proposed steps (B1–B6 in the TASK-056 record) are numbered differently from this specification (B0–B7) | TASK-056 record | This record uses this specification's numbering only |
| F13 | Observability pricing applies from 2026-12-01; the Free-plan effect is not stated | Workers Logs docs | R3: Billing page shows no charge for Workers Logs on the account; **stop** otherwise |

No accepted decision conflicts with B1. Open and unaffected: R1, SDI-02, SDI-03, SDI-07, SDI-11,
O-LOG, D4, the backup-retention period.

### 13.3 Resource inventory (proposed; availability verified only in R2)

| Resource | Name / value | Notes |
| --- | --- | --- |
| Storage Worker | `watchlist-candidate-research-store` | `workers_dev: false`, `preview_urls: false`, migration `v1`, `triggers.crons: []`; Secrets epoch (fresh UTC label) and hold `off`; plan absent |
| Application Worker | `watchlist-candidate` | `https://watchlist-candidate.<account-subdomain>.workers.dev`; `preview_urls: false`; Secrets: shared team domain, candidate AUD |
| KV namespace | `watchlist-candidate-kv` (title) | Binding `WATCHLIST_KV` in the candidate configuration only |
| Access | Candidate-only Access application for the candidate hostname; policy: the two synthetic addresses, One-Time PIN | Creation path (Workers one-click Access or Zero Trust application) is not recorded in the repository and is confirmed in R4 |
| Identities | Synthetic users S1, S2 | Two Zero Trust seats until cleanup |
| Local | `$HOME/watchlist-candidate-ops` (mode 700, outside `~/Documents` and any synced folder) | Candidate configurations, JSON secrets files (mode 600, deleted after use), case record, `.wrangler` state of the candidate. Nothing goes into the repository |
| Temporary, later phases | Cron Trigger `* * * * *` on the candidate store (B3), synthetic KV backups (B5) | Separate approvals |

Candidate configurations (local only; `<…>` filled in by the operator). A local dry run of exactly these
files (with a dummy KV ID and no `account_id`, files deleted afterwards) listed `RESEARCH_STORE
(ResearchStore, defined in watchlist-candidate-research-store)`, `WATCHLIST_KV`, `ASSETS` and
`RESEARCH_STORE_JURISDICTION ("eu")` for the app and the `RESEARCH_STORE` class binding for the store.
A key-by-key comparison with the repository configurations showed only the intended differences:
name, absolute `main`/assets paths, KV ID and `script_name`. Neither bundle contained the production KV
ID or the name `watchlist-research-store`.

```jsonc
// candidate-store.jsonc
{
	"name": "watchlist-candidate-research-store",
	"account_id": "<intended account ID>",
	"main": "<REPO>/src/research-store/worker.ts",
	"compatibility_date": "2026-09-03",
	"workers_dev": false,
	"preview_urls": false,
	"durable_objects": { "bindings": [{ "name": "RESEARCH_STORE", "class_name": "ResearchStore" }] },
	"migrations": [{ "tag": "v1", "new_sqlite_classes": ["ResearchStore"] }],
	"secrets": { "required": ["RESEARCH_STORE_RECOVERY_EPOCH", "RESEARCH_STORE_HOLD"] },
	"triggers": { "crons": [] },
	"observability": { "enabled": true }
}
// candidate-app.jsonc
{
	"name": "watchlist-candidate",
	"account_id": "<intended account ID>",
	"compatibility_date": "2026-09-03",
	"compatibility_flags": ["nodejs_als"],
	"main": "<REPO>/.svelte-kit/cloudflare/_worker.js",
	"assets": { "binding": "ASSETS", "directory": "<REPO>/.svelte-kit/cloudflare" },
	"workers_dev": true,
	"preview_urls": false,
	"kv_namespaces": [{ "binding": "WATCHLIST_KV", "id": "<candidate KV ID from C5>" }],
	"durable_objects": {
		"bindings": [
			{ "name": "RESEARCH_STORE", "class_name": "ResearchStore", "script_name": "watchlist-candidate-research-store" }
		]
	},
	"vars": { "RESEARCH_STORE_JURISDICTION": "eu" },
	"secrets": { "required": ["ACCESS_TEAM_DOMAIN", "ACCESS_AUD"] },
	"observability": { "enabled": true }
}
```

### 13.4 Access feasibility

**Feasible on the existing Free account, to be confirmed in R4.** Production already serves an
Access-protected `workers.dev` hostname on this account (TASK-028: One-Time PIN login confirmed), so a
Zero Trust organization, team domain and One-Time PIN login exist and **no zone or custom domain is
needed**. Cloudflare documents that Access can protect one Worker's `workers.dev` URL, its preview URLs,
or all Workers of an account; the page gives no dashboard steps, and the repository does not record how
the production application was created. Unverified, to be read in R4: the creation path for the
candidate, whether the production application covers only `watchlist.<account-subdomain>.workers.dev`
(F5), the seat count and limit, and the session-duration settings. If no candidate-only Access
application can be created without changing the production application or policy, the fallback is
the narrower synthetic-auth experiment: the candidate without Access, Secrets pointing to a temporary
JWKS that the operator hosts, and synthetic tokens, which covers algorithm, issuer, audience, expiry,
isolation and spoofing on Cloudflare. The real-Access gates (login, cookie, session expiry, edge
responses) would then stay **open**. That fallback needs its own approval and is not planned in detail.

### 13.5 Official limits (public documentation, 2026-12-22; account entitlement NOT VERIFIED)

| Service | Free-plan limit (documented) |
| --- | --- |
| Workers | 100,000 requests/day (reset 00:00 UTC; error 1027 when exceeded); **10 ms CPU per HTTP request** (network wait excluded); 50 subrequests and 6 simultaneous connections per invocation; 128 MB; 16 KB URL; 100 Workers and **5 Cron Triggers per account**; 64 variables/Secrets per Worker; startup 1 s; cron invocation 15 min |
| KV | 100,000 reads/day; **1,000 writes/day** (different keys); 1 write/s to the same key; 1 GB storage; 1,000 operations per invocation; deletes and lists are no longer listed on the limits page (the recovery runbook still cites 1,000 each; check the dashboard) |
| Durable Objects (SQLite) | 100,000 requests, 13,000 GB-s, 5 M rows read, 100,000 rows written per day (reset 00:00 UTC; further operations may fail); 5 GB per account; per object 10 GB in the table but **1 GB on Free** in the overflow text (1 GB planning ceiling unchanged); 100 classes; storage billing announced for January 2026 |
| PITR | 30 days; in-object API only; not supported locally; plan availability not stated |
| Workers Logs | 0.5 GB ingestion/day per account, 7 days retention, 256 KB per log; `head_sampling_rate` default 1, `invocation_logs` default on; invocation logs contain `cpuTimeMs`, `wallTimeMs`, `outcome` (`ok`, `exception`, `exceededCpu`, `canceled`); Observability pricing from 2026-12-01 |
| Secrets, rollback | `secret put`/`delete` creates and deploys a new version immediately; a `--secrets-file` deploy preserves Secrets not in the file; rollback leaves connected resources unchanged and is blocked across a Durable Object class lifecycle change; whether a rollback restores Secret values is **not documented** |
| Access cookie | `CF_Authorization`; on the application domain HttpOnly and SameSite are the administrator's choice (HttpOnly off by default for new applications); session default 24 h; behaviour of `fetch` on expiry not documented |

Dashboard observations are recorded separately in R3 and are never derived from this table.

### 13.6 Budget, measurement and stop conditions

The account's quotas are shared with production. Before any write-heavy step the operator reads the
day's usage (R3); the candidate never takes more than **5 %** of any daily Free allowance.

| Phase | Worker requests | KV (r/w/del/list) | DO requests / rows written | Yahoo / Frankfurter | Other |
| --- | --- | --- | --- | --- | --- |
| B1 | ≤ 200 | ≤ 50 / ≤ 15 / 0 / ≤ 3 | ≤ 100 / ≤ 200 | ≤ 20 / ≤ 6 (≤ 3 stocks per user) | 2 Workers, 1 KV namespace, 1 Access application, 2 seats; ≤ 4 versions |
| B2 | ≤ 300 | ≤ 100 / ≤ 20 / 0 / 0 | ≤ 150 / ≤ 100 | ≤ 15 / ≤ 6 | Candidate Access session duration (separate approval) |
| B3 | ≤ 600 (including ≤ 300 cron invocations) | ≤ 20 / 0 / 0 / 0 | ≤ 700 / ≤ 300 | ≤ 10 / ≤ 3 | ≤ 12 store versions; 1 temporary Cron Trigger |
| B4 | ≤ 10 | ≤ 20 / **1** / 0 / ≤ 1 | 0 | **< 40 (cookie and crumb included)** / ≤ 8 | — |
| B5 | ≤ 50 | ≤ 20 / ≤ 4 / ≤ 2 / ≤ 4 | ≤ 20 / ≤ 20 | ≤ 10 / ≤ 3 | Optional candidate rollback (separate approval) |
| B6–B7 | ≤ 20 | ≤ 10 / 0 / 0 / ≤ 2 | 0 | 0 | Deletions only |

Expected cost: 0 on Free. Invocation logs at about 1–2 KB each stay far below 0.5 GB/day. CPU is
reported per invocation and never extrapolated from local timings.

**B4 sequence (one KV write).** S1's Watchlists document is replaced by one document holding five lists
W50, W100, W200, W500 and W1,000 (prefixes of the approved symbol list), written with one
`kv key put --path`. Expected Yahoo requests: quote requests 1 + 1 + 1 + 3 + 5 = 11, plus cookie and
crumb (≤ 2) for every new isolate (worst case 10) = ≤ 21; then W1,000 once more warm (≤ 7) and one
allocation of W1,000 (≤ 7): **≤ 35**. Escalation stops at the first throttling response (`429`, `403`,
other non-OK), timeout, consent redirect, `exceededCpu`, `exception`, `canceled`, error 1102, or when
the remaining budget cannot cover the next step. Nothing is repeated without diagnosis.

**Measurement methodology.**

- **CPU, duration, outcome:** Workers Logs invocation log of each composition (`$workers.cpuTimeMs`,
  `$workers.wallTimeMs`, `$workers.outcome`, status), correlated by time and path. The time window and
  aggregates are recorded, never raw logs.
- **Outbound requests:** dashboard *Metrics* → subrequests of `watchlist-candidate` for the B4 window,
  compared with the deterministic bound above; application events `market_data_provider_failure` and
  `market_data_request_skipped`; the exact split is NOT VERIFIED unless tracing is approved (F11).
- **Bounds (200 symbols / 8,000 bytes, concurrency ≤ 2, ≤ 10 requests, 5 s / 10 s):** observed live only
  as request counts and the absence of failures. Timeout and deadline behaviour stays covered by the
  deterministic TASK-074 tests and is not induced live.
- **Usage:** dashboard Workers, KV, Durable Objects and Observability counters read before and after each
  phase. Counters are labelled *dashboard (account-wide, includes production)*, SQL counters are labelled
  *runtime*, and billing equivalence is not inferred.
- **Recovery timing (B3):** UTC timestamps of each logged `research_store_recovery` outcome; RTO is
  measured from hold on to hold off.

**Stop conditions (every phase).** A paid-plan or billing prompt; usage above the phase budget or
unexpected account usage; a resource that already exists, or any name, account or ID other than the
approved ones; any effect on a production Worker, KV namespace, Access application or policy; a URL that
answers for the storage Worker; the candidate reachable without Access after C11; an authentication or
identity result that contradicts §7.2; an integrity problem, an unexpected recovery outcome, or a
generation, epoch or Secret state other than expected; any exposure of a token, cookie value, crumb or
identity in output that would be shared. On a stop: record the evidence first, change nothing further,
and report.

### 13.7 Proposed B1 plan (approval required; nothing executed)

> B1-R was executed as recorded in §14. The final B1-C plan in §14.6 supersedes the B1-C table below.

Conventions: `REPO` = the clean checkout at the candidate commit; `OPS=$HOME/watchlist-candidate-ops`;
`WR="$REPO/node_modules/.bin/wrangler"`; every Wrangler command runs **in `$OPS` with an explicit `-c`**.
Values in `<…>` stay local. No identifier, AUD, team domain or user ID is pasted into chat or the repository.

**Approval B1-R: read-only inspection (operator, local and dashboard)**

| Step | Action | Expected |
| --- | --- | --- |
| P1 | `env \| grep -c '^RESEARCH_STORE_\|^ACCESS_'` | `0` (F2) |
| P2 | In `REPO`: `git status --short` empty; `git rev-parse HEAD` = the approved candidate commit; CI green for it | Clean; commit recorded |
| P3 | `git diff --stat c708d9f HEAD -- src scripts static package.json package-lock.json wrangler.jsonc vite.config.ts tsconfig.json` | Empty (code identical to the CI-verified merge) |
| R1 | `cd "$OPS" && "$WR" whoami` | The intended account; **stop** otherwise |
| R2 | Dashboard → Workers & Pages: no Worker named `watchlist-candidate` or `watchlist-candidate-research-store`; `"$WR" kv namespace list` (titles only checked): no `watchlist-candidate-kv` | Absent; **stop** if any exists |
| R3 | Dashboard: plan Free; today's usage (Workers requests; KV reads, writes, deletes, lists, storage; Durable Objects requests, rows, storage; Observability ingestion); Billing: no paid item, Workers Logs/Observability charge state; number of Cron Triggers and Workers in the account | Recorded as aggregates; **stop** on any paid item |
| R4 | Zero Trust → Access → Applications: hostnames covered by the production application (only the production hostname?); login method One-Time PIN; session durations; seats used and available. Workers → `watchlist` → Domains & Routes: how Access is attached | Coverage limited to production; ≥ 2 free seats; **stop** on a wildcard or all-Workers application (F5) |

**Approval B1-C: candidate creation and verification**

| Step | Command or action | Expected / stop |
| --- | --- | --- |
| C1 | `umask 077; mkdir -p "$OPS"; chmod 700 "$OPS"`; write the two configurations of §13.3 | Local only |
| C2 | In `REPO`: `npm run build`; record `node --version`, `"$WR" --version` | Exit 0 |
| C3 | `"$WR" deploy --dry-run -c candidate-store.jsonc --outdir "$OPS/dry-store"`, the same for `candidate-app.jsonc` (dummy KV ID until C5); compare both with the repository configurations | Bindings as in §13.3; only the intended differences |
| C4 | Confirm that P1–R4 still hold (same day) | — |
| C5 | `"$WR" kv namespace create watchlist-candidate-kv -c candidate-app.jsonc --update-config=false`; put the returned ID into `candidate-app.jsonc` by hand | One namespace; no repository file changed (`git status` in `REPO` empty) |
| C6 | `store-secrets.json` (mode 600): `{"RESEARCH_STORE_RECOVERY_EPOCH":"E-<current UTC YYYYMMDDTHHMM>Z","RESEARCH_STORE_HOLD":"off"}`, **no plan key** | Epoch fresh, never used before; recorded in the local case record |
| C7 | `"$WR" deploy -c candidate-store.jsonc --secrets-file store-secrets.json`, then delete the file | Migration `v1` applied; **no** `workers.dev` URL, route or custom domain ("No targets deployed"); both Secrets listed. **Stop** if a URL is listed |
| C8 | `"$WR" secret list -c candidate-store.jsonc` | Exactly the epoch and hold names; no plan |
| C9 | `app-secrets.json` (mode 600): `{"ACCESS_TEAM_DOMAIN":"https://<team>.cloudflareaccess.com","ACCESS_AUD":"candidate-aud-pending"}`; `"$WR" deploy -c candidate-app.jsonc --secrets-file app-secrets.json`; delete the file | Binding list as in the dry run, `RESEARCH_STORE … defined in watchlist-candidate-research-store`; the candidate `workers.dev` URL |
| C10 | Without Access, immediately: `curl -s -i https://watchlist-candidate.<account-subdomain>.workers.dev/api/watchlists` and `curl -s -I https://watchlist-candidate.<account-subdomain>.workers.dev/` | `401` application JSON `UNAUTHENTICATED` with `Cache-Control: no-store`; document `200` without user data. Anything else: **stop** |
| C11 | Operator: enable Access for the candidate hostname only (path from R4); policy = the two synthetic addresses, One-Time PIN; write the candidate AUD to `$OPS/aud.txt` (mode 600) | A new candidate-only Access application; production application and policy unchanged (re-check R4) |
| C12 | `"$WR" secret put ACCESS_AUD -c candidate-app.jsonc < "$OPS/aud.txt"`; delete `aud.txt` | New app version |
| C13 | Repeat C10 unauthenticated | An Access response (redirect to the team domain or Access page), **not** the application's `401`; **stop** otherwise |
| C14 | `curl -s https://watchlist-candidate-research-store.<account-subdomain>.workers.dev/`; the same for the short version-URL form `https://<first 8 characters of the store version ID>-watchlist-candidate-research-store.<account-subdomain>.workers.dev/`, the app's short form, and a nonexistent control name; dashboard store → Domains & Routes and Triggers; *Variables and Secrets* | Every store URL `error code: 1042`, identical to the control; workers.dev and preview disabled, no routes, domains or Cron Triggers; two Secrets. Unverified URL forms are listed in the record. **Stop** (exposure) otherwise |
| C15 | S1 and S2, each in a private window: One-Time PIN login; Watchlist UI loads; one Watchlist with ≤ 3 real stocks and one Target Price; Research drawer: append one review, reload, Overview counts it | Valuation and Research work for both; *Not assessed* first, never *Research unavailable* |
| C16 | Storage Worker logs (dashboard Observability) for the C15 window | No `research_store_failure` with a gate category, no `generation_renewed` for the new objects (first deployment) |
| C17 | `"$WR" kv key list --binding WATCHLIST_KV --remote -c candidate-app.jsonc` (candidate namespace, synthetic keys only; output stays local) | Exactly 4 keys (2 per user); aggregate count only in the report |
| C18 | `"$WR" deployments list -c candidate-store.jsonc` and `-c candidate-app.jsonc` | Version IDs recorded in the local case record and, without identities, in this record. **Stop for B2 approval** |

EU jurisdiction in B1 is evidenced by configuration and by Research working through the factory that
refuses any value other than `eu`. The object-level proof (`ctx.id.jurisdiction` and `ctx.id.name` in an
EU object) comes from the B3 quiesce step; physical residency remains a documented guarantee.

**Prerequisites for the Product Owner.** P4: two synthetic email addresses never used with production;
P5: acknowledgement that the candidate uses the account's team domain (F5) and briefly runs without
Access but fails closed (F6, C10); P6: an approved list of 1,000 real equity symbols for B4 (F10);
P7: the operations directory and its non-synced location; P8: whether Workers tracing may be enabled on
the candidate only (F11), otherwise per-request counts stay NOT VERIFIED.

**Approval request.** The Product Owner is asked to approve, separately: **B1-R** (P1–R4, read-only)
and, after reviewing its results, **B1-C** (C1–C18) on the intended account, creating exactly the
resources of §13.3 within the B1 budget and stop conditions above. Not requested now: B2–B7 (each gets
an exact command list at its gate), any production action, cleanup (B7 approval), the cron and recovery
transitions (B3), the destructive KV restore (B5), and any rollback.

### 13.8 Local verification (B0)

| Check | Result |
| --- | --- |
| `npm run build` (needed for the candidate dry run) | Exit 0 |
| `wrangler deploy --dry-run` of both candidate configurations in a temporary directory outside the repository (`WRANGLER_SEND_METRICS=false`; dummy KV ID); configuration comparison and bundle scan | As in §13.3; temporary directory deleted |
| `npm run check`, `npm run lint` | 0 errors, 0 warnings; exit 0 (`docs/` is excluded from Prettier) |
| Relative links and anchors in the four changed documents (temporary script) | 0 broken |

Not run, by policy (documentation-only change, no code changed): the unit, integration and E2E suites,
coverage, dependency audit and review, CodeQL and the CI Gate. These are **pending in GitHub CI**.

## 14. B1-R record (2026-12-22)

**Authorization (Product Owner, 2026-12-22).** B0 accepted; B1-R (P1–R4, read-only) authorized; no
Cloudflare resource may be created, deployed, modified or deleted. Decisions: sharing the existing
Access team domain is acceptable; candidate and production must have **separate Access applications
and audiences**; temporary candidate tracing is approved in principle, subject to the B1-C
configuration review; JSON secrets files for every later deployment operation; the operations folder
lives outside Git and synced folders, preferably `~/Developer/watchlist-operations`; no paid resources
or subscription changes. The symbol list is deferred to B4. R1 and SDI-07 stay open.

**State:** the B1-R checks that the agent can run are complete; R3 and R4 need the Product Owner's
dashboard (§14.4). **Stopped before B1-C.** Remote calls were read-only Wrangler requests: `whoami`,
`kv namespace list`, and `deployments list` by name. Nothing remote was created or changed, no
production data was read (only resource names and the date of the latest production deployment),
and no provider request was made.

### 14.1 Results

| Check | Status | Evidence (aggregates only; no identifiers recorded) |
| --- | --- | --- |
| P1 environment | PASS | No `RESEARCH_STORE_*`, `ACCESS_*`, `CLOUDFLARE_*` or `CF_*` variable set |
| P2 checkout | PENDING (expected) | HEAD `ca985bf`; the working tree holds the uncommitted B0/B1-R documentation. Before C1 the Product Owner commits it, and that commit becomes the candidate commit. P2 is repeated at C4 |
| P3 code identity | PASS | `git diff --stat c708d9f HEAD -- src scripts static package.json package-lock.json wrangler.jsonc vite.config.ts tsconfig.json` is empty: the candidate code equals the CI-verified merge |
| R1 account | PASS | OAuth login; exactly **one** account visible. Token scopes include Workers, KV and account read; they include **no Zero Trust/Access scope**, so Access can only be inspected in the dashboard. Wrangler reports missing optional scopes (`k2`, `billing:write`); `wrangler login` was not run |
| R2 inventory | PASS | `watchlist-candidate` and `watchlist-candidate-research-store`: absent (`10007`). **`watchlist-research-store`: absent**, so no production Research object exists. `watchlist`: exists; its latest deployment was created 2026-11-26, the date of tag `3.2.2` (suggestive, not proof of the deployed version). KV: exactly one namespace, the production namespace already named in `wrangler.jsonc`; no `*candidate*` namespace |
| R3 plan, usage, billing, crons | CONFIRMED (Product Owner, 2026-12-22) | Not readable with the agent's tooling (no usage command; no Access or billing scope); dashboard steps in §14.4. Confirmations without figures, reconciled with D1–D10 in §15.1 |
| R4 Access | CONFIRMED (Product Owner, 2026-12-22) | As R3; reconciled with D1–D10 in §15.1 |
| Operations folder | PASS | `~/Developer/watchlist-operations` exists (mode 700, empty, not a symlink, not inside a Git repository, outside `~/Documents` and `~/Desktop`) |

### 14.2 Additional requirements

**Candidate cannot reach production KV or Durable Objects.** A Worker reaches Cloudflare storage only
through its bindings. The source (`src/`) reads exactly `WATCHLIST_KV`, `RESEARCH_STORE`,
`RESEARCH_STORE_JURISDICTION`, the Access values and the recovery values. Its only outbound hosts are
Yahoo, Frankfurter and the Access certificate endpoint, and it contains no Cloudflare API client or
token. The candidate configuration binds only the candidate KV ID and the candidate storage Worker's
class (a Durable Object namespace belongs to its script and class); B0 found neither the production KV
ID nor `watchlist-research-store` in the candidate bundles. Today the production storage Worker does not
exist at all (R2). Remaining checks in B1-C: C5 (the new namespace ID differs from production's and the
production ID appears in no candidate file), C3 and C9 (binding lists name only candidate resources),
and the deploy target names. Production KV is not read to prove it is untouched; Wrangler addresses
only the namespace ID in the candidate configuration.

**Independent audiences.** A candidate application gets its own audience tag, shown when Access is
enabled (one-click Access, [changelog 2025-10-03](https://developers.cloudflare.com/changelog/post/2025-10-03-one-click-access-for-workers/)).
Since December 2025 each Worker also gets its own reusable policy `<worker-name> - Production`
([changelog 2025-12-03](https://developers.cloudflare.com/changelog/post/2025-12-03-reusable-access-policies/)).
Verification in C12: the operator writes the candidate AUD and, read from the production application,
the production AUD into two files in the operations folder, then compares them locally without
displaying them (`cmp -s`, which must report a difference). The production copy is deleted immediately.
Behaviourally, the `CF_Authorization` cookie is host-scoped, so a production session is never sent
to the candidate host; B2 confirms that a candidate session authenticates only on the candidate.
**Stop** if the audiences are equal or if the candidate falls under an existing (account-wide)
application.

**Protection before the first public deployment.** Cloudflare documents per-Worker Access (policy
attached to the Worker itself) and an account-wide "make all Workers private by default" option
([changelog 2026-08-14](https://developers.cloudflare.com/changelog/post/2026-08-14-workers-access/)).
It does not document enabling Access before a Worker exists or while its `workers.dev` URL is off. The
account-wide option is **not** proposed, because it changes account settings that also govern production
and its audience model is undocumented. Plan:

- **Sequence A (preferred, protected first):** the first app deployment uses `workers_dev: false`, so
  the Worker has no public URL (`1042`, as for the storage Worker). The operator then enables Access for
  that Worker, the real AUD is set, and only then a deployment with `workers_dev: true` creates the
  public URL, already behind Access.
- **Sequence B (fallback, fail-closed; only after its own explicit approval, Product Owner 2026-12-22):**
  if the dashboard offers Access only for an enabled
  `workers.dev` URL, the app is deployed with `workers_dev: true` and the unusable AUD
  `candidate-aud-pending`. Every API request is then `401` and the page shell holds no data (checked
  immediately), and Access is enabled without delay. The KV namespace and storage Worker are empty at
  that point.

**Actual quotas and capacity.** Not observable with the agent's tooling (§14.1 R1/R3); public limits are
in §13.5. The Product Owner reads the account's figures in R3 (§14.4). B1-C does not start until they
show the plan is Free, no paid item exists, and each daily allowance has at least the §13.6 headroom
(write-heavy B1 steps: at least 100 KV writes and 1,000 Durable Object rows still available that day).

**Tracing review (B1-C configuration).** `observability.traces.enabled` is a valid Wrangler 4.172.1
key. Outbound `fetch` spans record `url.full` and `url.query`
([spans and attributes](https://developers.cloudflare.com/workers/observability/traces/spans-and-attributes/)),
and Yahoo quote URLs contain the symbols and the **crumb** (session material under CLAUDE.md), kept for
7 days. Stored traces count towards Observability ingestion from 2026-12-01. **Recommendation: no
tracing in B1-C.** Decide at the B4 gate whether to enable it on the candidate for the B4 window only
(accepting crumb storage in the account, then disabling it), or to keep exact per-request counts NOT
VERIFIED (F11).

**Symbol list (B4, not prepared now).** It will come from published index constituent lists of exchanges
or index providers, each source recorded with URL and retrieval date. Exchange suffixes follow a stated
mapping rule; there are no individual Yahoo validation requests and no invented symbols.

### 14.3 Consolidated acceptance record

**Product Owner decision (2026-12-22).** The Product Owner accepts the completed implementations and
audit results of TASK-055, TASK-060, TASK-068 to TASK-072 and TASK-056 Phase A, based on the recorded
successful CI verification. TASK-073 and TASK-074 are accepted **for local implementation only**. The
earlier acceptances of TASK-061 and B0 are preserved. **No residual risk is accepted** by this decision:
R1 and SDI-07 stay open release gates pending remote verification, and every other risk below keeps
its recorded state. Candidate tracing stays disabled until the B4 measurement requirements are
reviewed. Deployment Sequence A is preferred; Sequence B needs explicit approval and verification of its
fail-closed behaviour. B1-C is **not** authorized.

CI evidence is public GitHub Actions metadata, read 2026-12-22, workflow `CI`. Every pull request below
also had a successful `dynamic` run (presumably CodeQL default setup; not inspected further). The three
acceptance dimensions are separate: implementation acceptance does not accept a residual risk, and
neither means release readiness (the 4.0.0 view from the ROADMAP release gates).

| Task | PR CI (final head) | Earlier PR runs | Post-merge `develop` CI | Implementation acceptance | Residual risks (acceptance state) | Release readiness |
| --- | --- | --- | --- | --- | --- | --- |
| 060 Dividend yield | #22 `49860897537` (`ae6ae57`) success | — | `49865065647` (`7c92d5f`) success | Accepted 2026-12-22 | None open (Yahoo `0` read as unavailable is a decided rule) | Not a blocker |
| 061 Capacity limits | #23 `50101499269` (`a7b3541`) success | `50000306711` (`2ae41f0`) **failure**, fixed in the same PR | `50103522145` (`46e73c2`) success | Accepted earlier (TASK-068 specification), preserved | Non-atomic limits, part of SDI-02: **not accepted** | Not a blocker by itself |
| 068 Clear Target Price | #24 `50109545950` (`a7fffd2`) success | — | `50112778674` (`9b15a36`) success | Accepted 2026-12-22 | Legacy non-canonical keys not clearable; no retained-price view: **not decided** | Not a blocker |
| 055 Security audit | #25 `50132034297` (`ec56444`) success | — | `50134189506` (`d280591`) success | Accepted 2026-12-22 (audit result, verdict CONDITIONAL) | SDI-02, SDI-03, SDI-07, SDI-11: **not accepted** | Gate 4 open |
| 069 Explicit deletion | #26 `50506747271` (`39e2189`) success | `50504930529` (`bd3ce0a`) **failure**, fixed in the same PR | `50507889290` (`4fbd930`) success | Accepted 2026-12-22 | None specific (SDI-01 remediated); concurrent-write loss belongs to SDI-02 | SDI-01 closed for the gate |
| 070 Concurrency mitigation | #27 `50510122838` (`e26a1c3`) success | — | `50512030256` (`e9fed1e`) success | Accepted 2026-12-22 | SDI-02 residual: **not accepted**; release decision open | Gate 4 open |
| 071 Legacy symbols | #28 `50610289143` (`c1a7f97`) success | — | `50611361943` (`00ab04d`) success | Accepted 2026-12-22 | SDI-03 residual: confirmation **not recorded** | Gate 4 open |
| 072 Auth and HTTP hardening | #29 `50614725515` (`2ea879b`) success | — | `50615184136` (`f6f82db`) success | Accepted 2026-12-22 | Edge headers, Access cookie, session expiry, real JWKS rotation: **unverified** (B2) | Deployed checks open |
| 056 Phase A | #30 `50659626414` (`e9a6589`) success | `50658273981` (`6de101f`) success | `50660729526` (`0a128f4`) success | Accepted 2026-12-22 (assessment, verdict CONDITIONAL) | R1, SDI-07, O-LOG, backup retention: **not accepted** | Gates 5–6 open |
| 073 Recovery gate | #30 (shared with 056 Phase A) | as above | as above | Accepted 2026-12-22, **local implementation only** | R1: **open release gate** until B3 | Gates 5–6 open |
| 074 Provider resilience | #31 `50793057861` (`d4b1bad`) success | — | `50794586046` (`c708d9f`) success | Accepted 2026-12-22, **local implementation only**; partial-failure `503` policy approved 2026-12-21 | SDI-07, Free-plan CPU, crumb logging: **open** (SDI-07 release gate) | SDI-07 gate open |
| 056 Phase B, B0 | No CI run (documentation, not pushed) | — | — | Accepted 2026-12-22 (B1-R authorization), preserved | — | — |

Release readiness for 4.0.0: **not ready**. R1, SDI-07, the remaining Phase B gates, the SDI-02 and
SDI-03 decisions, SDI-11, O-LOG, the backup-retention period and TASK-057/065/058 are open.

### 14.4 Dashboard actions required from the Product Owner

Report aggregates and yes/no answers only: no IDs, emails, audience tags or team names.

| # | Where | What to report |
| --- | --- | --- |
| D1 (R3) | Account home → *Billing* → *Subscriptions*, and *Billing* → *Billable usage* | Workers plan = Free; no paid subscription or add-on; whether Observability/Workers Logs shows any charge or payment requirement |
| D2 (R3) | *Workers & Pages* → *Overview* (usage panel) or *Analytics* | Today's Workers requests (account) |
| D3 (R3) | *Storage & databases* → *KV* → usage / metrics | Today's reads, writes, deletes, lists; total storage |
| D4 (R3) | *Storage & databases* → *Durable Objects* (or the account usage page) | Today's requests, rows read, rows written; stored data (expected 0: no storage Worker exists) |
| D5 (R3) | *Workers & Pages* → each Worker → *Settings* → *Triggers*, and the Observability usage view | Number of Cron Triggers in the account (expected 0 of 5); Observability ingestion today |
| D6 (R4) | *Zero Trust* → *Access* → *Applications* (and *Workers & Pages* → *Access* tab, if present) | Number of Access applications; for each, whether it covers only `watchlist.<account-subdomain>.workers.dev` or a wildcard / all Workers; whether "all Workers private by default" is enabled |
| D7 (R4) | *Workers & Pages* → `watchlist` → *Settings* → *Domains & Routes* | How Access is attached (one-click on workers.dev, Worker-level policy, or a Zero Trust application); preview URLs disabled |
| D8 (R4) | *Zero Trust* → *Settings* → *Authentication* | One-Time PIN login method enabled; global session duration (if set) |
| D9 (R4) | *Zero Trust* → *Team & Resources* → *Users* (seat count) | Seats used and available (at least 2 free needed) |
| D10 (R4) | Production Access application → *Overview* | Application session duration; that the audience tag is visible (not reported). Used for the C12 comparison only |
| D11 (B1-C, C11) | *Workers & Pages* → `watchlist-candidate` → *Settings* → *Domains & Routes* (or *Access* tab) → *Enable Cloudflare Access*; then *Manage Cloudflare Access* | Whether Access can be enabled while `workers.dev` is disabled (decides Sequence A or B); policy limited to the two synthetic addresses; audience copied to a file in the operations folder |
| D12 (B1-C, C17) | Storage Worker *Settings* → *Domains & Routes*, *Triggers*, *Variables and Secrets*; app *Settings* → *Domains & Routes* | Store: workers.dev and preview disabled, no routes, domains or triggers, two Secrets. App: workers.dev enabled, preview disabled |

### 14.5 Stop conditions added by B1-R

R3 or R4 shows a paid item, an account-wide or wildcard Access application covering the candidate, all
Workers private by default, fewer than 2 free seats or insufficient daily headroom; or an existing
resource with a candidate name. On any of these, B1-C is not started and the finding is reported.

### 14.6 Final B1-C plan (approval required; nothing executed)

*Executed on 2026-12-22 under the B1-C authorization; results in §15. C18 was replaced by a provider-free
procedure (§15.4), which changes the C19 key expectation (§15.3).*

Conventions: `REPO` = clean checkout at the committed candidate commit; `OPS=$HOME/Developer/watchlist-operations`;
`WR="$REPO/node_modules/.bin/wrangler"`; every Wrangler command runs **in `$OPS` with an explicit `-c`**;
`export WRANGLER_SEND_METRICS=false`. Secrets files are JSON, mode 600, deleted right after use. No
tracing. Budget and general stop conditions: §13.6 and §14.5.

| Step | Command or action | Expected / stop |
| --- | --- | --- |
| C1 | Write `candidate-store.jsonc` and `candidate-app.jsonc` (§13.3, with `account_id` = the single account of R1), and `candidate-app.initial.jsonc` = `candidate-app.jsonc` with `"workers_dev": false` | Local only |
| C2 | In `REPO`: `npm run build`; record `node --version`, `"$WR" --version` | Exit 0 |
| C3 | `"$WR" deploy --dry-run -c <each of the three files> --outdir "$OPS/dry-<name>"`; compare with the repository configurations | Bindings as in §13.3 only; differences only name, paths, KV ID, `script_name` (and `workers_dev` for the initial file) |
| C4 | Repeat P1, P2 (clean, HEAD = candidate commit), P3; R3 headroom still valid today | All pass |
| C5 | `"$WR" kv namespace create watchlist-candidate-kv -c candidate-app.jsonc --update-config=false`; enter the ID in both app files; `grep -c 1be7f0e039e24a128957a523981f3381 "$OPS"/*.jsonc` | One new namespace; production ID count 0; `git status` in `REPO` still clean |
| C6 | `store-secrets.json`: `{"RESEARCH_STORE_RECOVERY_EPOCH":"E-<current UTC YYYYMMDDTHHMM>Z","RESEARCH_STORE_HOLD":"off"}` (no plan key) | Fresh epoch recorded in the local case record |
| C7 | `"$WR" deploy -c candidate-store.jsonc --secrets-file store-secrets.json`; delete the file | Migration `v1`; **no** URL, route or domain; both Secrets. **Stop** on any URL |
| C8 | `"$WR" secret list -c candidate-store.jsonc` | Epoch and hold only |
| C9 | `app-secrets.json`: `{"ACCESS_TEAM_DOMAIN":"https://<team>.cloudflareaccess.com","ACCESS_AUD":"candidate-aud-pending"}`; `"$WR" deploy -c candidate-app.initial.jsonc --secrets-file app-secrets.json`; delete the file | Bindings `RESEARCH_STORE … defined in watchlist-candidate-research-store`, the candidate KV ID, `ASSETS`, `"eu"`; **no** `workers.dev` URL |
| C10 | `curl -s https://watchlist-candidate.<account-subdomain>.workers.dev/` and a nonexistent control name | Both `error code: 1042` |
| C11 | D11: enable Access for `watchlist-candidate`; policy = the two synthetic addresses, One-Time PIN; write the AUD to `$OPS/aud.txt` | **Sequence A** (preferred): Access is configured while `workers.dev` is disabled. If the dashboard does not allow that, **stop and report**. **Sequence B** runs only after its own explicit approval: deploy `candidate-app.jsonc`, immediately verify fail-closed behaviour (`curl -s -i …/api/watchlists` must be `401` `UNAUTHENTICATED` with `no-store`; `curl -s -I …/` `200` without user data), and enable Access at once. **Stop** if the fail-closed check fails |
| C12 | Audience independence: the production AUD (D10) into `$OPS/prod-aud.txt`; `cmp -s "$OPS/aud.txt" "$OPS/prod-aud.txt" && echo SAME \|\| echo DIFFERENT`; delete `prod-aud.txt` | `DIFFERENT`; **stop** on `SAME`. Production application and policy unchanged (D6 re-read) |
| C13 | `"$WR" secret put ACCESS_AUD -c candidate-app.jsonc < "$OPS/aud.txt"`; delete `aud.txt` | New version |
| C14 | Sequence A only: `"$WR" deploy -c candidate-app.jsonc` | The candidate `workers.dev` URL appears; Secrets preserved |
| C15 | Unauthenticated `curl -s -i https://watchlist-candidate.<account-subdomain>.workers.dev/api/watchlists` and `curl -s -I …/` | An Access response (redirect to the team domain or Access page), **not** the application's `401`; **stop** otherwise |
| C16 | `curl -s` of the store's `workers.dev` URL, the short version-URL forms of both Workers (`<first 8 characters of the version ID>-<name>.<account-subdomain>.workers.dev`) and a control | Store and version forms `1042` (or Access for the app); unverified URL forms recorded |
| C17 | D12 | As listed; **stop** on any exposure |
| C18 | S1 and S2 in private windows: One-Time PIN; one Watchlist with ≤ 3 real stocks and one Target Price each; Research drawer: append, reload, Overview counts it | Valuation and Research work; *Not assessed* first, never *Research unavailable* |
| C19 | Store logs (dashboard Observability) for the C18 window; `"$WR" kv key list --binding WATCHLIST_KV --remote -c candidate-app.jsonc` (output stays local) | No gate category, no `generation_renewed` for new objects; exactly 4 keys |
| C20 | `"$WR" deployments list -c candidate-store.jsonc` and `-c candidate-app.jsonc`; R3 usage re-read | Versions recorded locally; usage within the B1 budget. **Stop for B2 approval** |

**Approval request.** The Product Owner is asked, after supplying D1–D10 (§14.4) with no stop
condition (§14.5), to approve **B1-C** (C1–C20) on the single account of R1. It would create exactly:
the KV namespace `watchlist-candidate-kv`, the Workers `watchlist-candidate-research-store` and
`watchlist-candidate`, one candidate-only Access application/policy, and two Zero Trust seats. Sequence
A is the preferred approach (Product Owner, 2026-12-22). Sequence B is not covered by this approval
and needs its own explicit approval. Tracing stays disabled until the B4 measurement requirements are
reviewed. Not included: B2–B7, production actions, cleanup, recovery transitions, restores and rollbacks. Prerequisite P4 (two synthetic
addresses never used with production) remains open.

## 15. B1-C record (2026-12-22)

**Authorization (Product Owner, 2026-12-22).** After the dashboard confirmations (§15.1), B1-C (C1–C20)
was authorized with **Sequence A only**: the storage Worker before the application Worker, JSON secrets
files outside Git and synced folders, tracing disabled, separate candidate storage and Access audience,
no change to production resources or account-wide settings, no paid services. Not authorized: B2–B7,
recovery experiments, market-data provider contact, restores, rollbacks and deletions. C18 was then
replaced by a provider-free procedure (§15.4). The Product Owner entered the two synthetic addresses in
the candidate policy; the agent never saw them. Each pause (C11; D12 and C18) ended with an explicit
Product Owner confirmation.

**State:** C1–C20 executed, except two dashboard readings the agent's tooling cannot make: the C19
storage Worker logs and the C20 usage re-read (§15.6). **Stopped at the B2 approval gate.** Nothing in
production was written. Production reads were limited to resource names, the date of the latest
production deployment (still 2026-11-26 after B1-C) and, by the Product Owner, the production audience
tag for C12. The agent made no Yahoo or Frankfurter request, and C18 added no stock or Target Price.
R1 and SDI-07 stay open.

### 15.1 Dashboard confirmations (R3, R4) reconciled with D1–D10

The Product Owner confirmed ten items without figures. No usage figure was supplied and none is
recorded here.

| Item | Product Owner confirmation | Remaining gap |
| --- | --- | --- |
| D1 | Workers Free plan active; no unexpected paid subscription | Whether Observability/Workers Logs shows a charge or payment requirement was not reported separately |
| D2 | Sufficient Workers request capacity | No figure, so no usage baseline |
| D3 | Sufficient KV capacity | No figures (reads, writes, deletes, lists, storage) |
| D4 | Sufficient Durable Object capacity | No figures |
| D5 | At least one Cron Trigger available | Exact count and Observability ingestion not reported |
| D6 | Production Access restricted to its intended hostname; no account-wide `workers.dev` wildcard Access policy; a separate candidate application possible | Number of Access applications and the "all Workers private by default" setting not stated separately |
| D7 | — | Not reported: how production Access is attached and whether its preview URLs are disabled |
| D8 | — (One-Time PIN later used for the candidate policy in C11 and worked in C18) | Global session duration not reported |
| D9 | At least two Zero Trust seats available | Exact counts not reported; seats used by C18 not re-read |
| D10 | Production audience tag readable (used in C12) | Application session duration not reported |

D11 (C11) and D12 (C17) are recorded in §15.3. Because there is no baseline, B1-C consumption in §15.5
comes from the operations performed, not from dashboard deltas.

### 15.2 Created resources and configuration

| Resource | State after B1-C |
| --- | --- |
| KV namespace `watchlist-candidate-kv` | New ID, different from production's; the production ID appears in no candidate file or deploy log. Holds 2 keys (§15.3, C19) |
| Worker `watchlist-candidate-research-store` | Version `206e178c` (upload, 12:42 UTC). No `workers.dev`, preview URL, route, custom domain or Cron Trigger. Secrets: recovery epoch (fresh, recorded only in the local case record) and hold `off`; no plan Secret. Durable Object namespace `ResearchStore` exists (migration `v1`, confirmed in D12). Two Research objects, one per synthetic user, created through the `"eu"` jurisdiction binding |
| Worker `watchlist-candidate` | Versions `402e64c6` (upload with `workers_dev: false` and the placeholder audience), `ca508775` (`ACCESS_AUD` Secret change) and `d3f3928e` (deployment with `workers_dev: true`, 100 %). Secrets `ACCESS_TEAM_DOMAIN` (the shared team domain) and `ACCESS_AUD` (the candidate audience). Bindings: the candidate KV namespace, `RESEARCH_STORE` defined in `watchlist-candidate-research-store`, `ASSETS`, `RESEARCH_STORE_JURISDICTION = "eu"`. Preview URLs disabled |
| Access | A candidate-only application on the candidate `workers.dev` hostname, enabled by the Product Owner while `workers.dev` was disabled. Policy: the two synthetic addresses, One-Time PIN. Its audience differs from production's |
| Zero Trust seats | Used by the two synthetic users at their first login (count not re-read) |

Configuration: the three candidate files in the operations folder differ from the repository
configurations only in name, absolute `main` and assets paths, KV ID, `script_name` and `account_id`, and
in `workers_dev` for the initial file (C3 dry-run comparison). The compatibility settings are the
repository's. Observability logs are enabled and tracing is disabled. Toolchain: Node v26.8.1,
Wrangler 4.172.1. Candidate commit `8a6e70d`: its code is identical to the CI-verified merge `c708d9f`
(P3). `8a6e70d` changed documentation only and has no CI run of its own.

### 15.3 Verification results

| Step | Result |
| --- | --- |
| C1–C3 | Candidate files written; `npm run build` exit 0; dry runs list only the expected bindings and differences (§15.2) |
| C4 | P1 PASS (no `RESEARCH_STORE_*`, `ACCESS_*`, `CLOUDFLARE_*` or `CF_*` variable); P2 PASS (HEAD `8a6e70d`, clean); P3 PASS; candidate names still absent |
| C5 | One namespace created with `--update-config=false`; production ID count in candidate files 0; repository still clean |
| C6–C8 | JSON secrets file with epoch and hold only, deleted after use. Store deploy exit 0, "No targets deployed", no URL. `secret list`: exactly epoch and hold. Wrangler printed no migration line; D12 confirmed the namespace |
| C9 | App deploy with `workers_dev: false` exit 0; bindings name only candidate resources; "No targets deployed"; secrets file deleted |
| C10 | App and store `workers.dev` URLs, both short version URLs and a nonexistent control name: all `404` `error code: 1042` |
| C11 (D11) | **Sequence A succeeded:** Access enabled for `watchlist-candidate` while `workers.dev` and preview URLs stayed disabled; team domain matches; production application, its policy and account-wide settings unchanged (Product Owner) |
| C12 | Both tags well-formed (64 hexadecimal characters); `cmp` result **`DIFFERENT`**, without either tag displayed; production copy deleted |
| C13 | `ACCESS_AUD` set from the file through stdin (surrounding whitespace stripped); file deleted; `secret list` shows exactly the two Access Secrets |
| C14 | Deploy of `candidate-app.jsonc` exit 0 after confirming a clean repository and the C9 build output. The two app files differ only in `workers_dev`. No asset changes; Secrets preserved |
| C15 | Unauthenticated `GET /api/watchlists` and `HEAD /`: `302` to the Access login on the shared team domain (matching the configured team domain), `Cache-Control` `no-store`. The application's `401` was never reached |
| C16 | Store `workers.dev` URL, store version URL `206e178c-…`, the app version URLs `402e64c6-…`, `ca508775-…` and `d3f3928e-…`, and a nonexistent control name: all `404` `error code: 1042` on `/` and `/api/watchlists`. Store Secrets unchanged |
| C17 (D12) | All checks passed (Product Owner). Store: no `workers.dev`, preview URL, route, custom domain or Cron Trigger; exactly the two recovery Secrets; `ResearchStore` namespace present. App: `workers.dev` enabled, preview URLs disabled, Access enabled. No configuration change was needed |
| C18 | Provider-free procedure passed for both users (§15.4) |
| C19 | Candidate KV (output kept locally): **2 keys**, one `user:<id>:watchlists` key for each of 2 distinct users, no expiration. The plan's "exactly 4" assumed the original C18 with a Target Price per user. A `:target-prices` key exists only after a Target Price is set (`src/lib/server/persistence/kvKeyLayout.ts`), and the revised C18 set none, so 2 is the expected count. Storage Worker logs: **PENDING (Product Owner)** |
| C20 | `deployments list`: store `206e178c` (upload); app `402e64c6`, `ca508775`, `d3f3928e` (100 %). Account KV namespaces: exactly 2 (production and candidate). Production `watchlist` latest deployment still 2026-11-26. Usage re-read: **PENDING (Product Owner)** |

### 15.4 Revised C18 (provider-free) — procedure and results

**Procedure (approved by the Product Owner, 2026-12-22).** It used both synthetic users, each logged in
through Access with One-Time PIN in a separate browser, and only the existing authenticated same-origin
API endpoints, called from the browser console. There was no authentication bypass, no temporary
endpoint and no code change.

1. Each user creates one empty Watchlist in the UI and reloads; the Watchlist persists.
2. Each user reads Research detail for their own synthetic symbol (S1 `B1CA`, S2 `B1CB`). Expected:
   `GET /api/research/<symbol>` `200`, not assessed.
3. Each user appends one review with the returned generation (`POST /api/research/<symbol>/reviews`,
   expected `201` with `no-store`), then reads their Watchlist's research summaries (expected `200`,
   zero entries, since the Watchlist holds no stock).
4. After a reload: detail `200` and assessed; history `GET /api/research/<symbol>/reviews` `200` with
   exactly one review.
5. Isolation in both directions: each user reads the other user's symbol (expected `200`, not
   assessed, zero reviews), and requests the other user's Watchlist research summaries (expected
   `404`).
6. Only status codes, booleans, counts and whether the two generation prefixes differ were reported.
   No identifiers, generations, emails or cookies.

**Results (Product Owner, 2026-12-22): all passed.**

| Check | S1 | S2 |
| --- | --- | --- |
| Access login (One-Time PIN) | Passed | Passed |
| Empty Watchlist created, persists after reload | Passed | Passed |
| Initial detail | `200`, not assessed | `200`, not assessed |
| Review append | `201`, `no-store` | `201`, `no-store` |
| Detail after reload | `200`, assessed | `200`, assessed |
| History | `200`, exactly 1 review | `200`, exactly 1 review |
| Research summaries | `200`, 0 entries | `200`, 0 entries |
| Other user's symbol | `200`, not assessed, 0 reviews | `200`, not assessed, 0 reviews |
| Other user's Watchlist summaries | `404` | `404` |
| Generation prefixes | Differ (two separate objects) | |

This demonstrates on Cloudflare, for the built candidate Worker:

- Access JWT verification with the candidate audience (authenticated requests succeed, which proves
  the configured audience matches the application's).
- KV persistence through the candidate binding.
- Cross-script RPC to the candidate storage Worker.
- One Research object per user, with user isolation for Research and for Watchlist-scoped summaries.

It covers the authenticated built-Worker round trip carried forward from TASK-067 and TASK-072.
**Deferred:** adding stocks, Target Prices, Valuation with market data and Research summaries for real
members. Each needs provider requests, which are not authorized in B1. They move to the later phase
that authorizes provider contact.

### 15.5 Resource consumption

| Kind | Count (agent operations; dashboard figures pending) |
| --- | --- |
| Worker uploads and deployments | Store 1; app 2 uploads and 1 Secret change |
| Wrangler control-plane reads | `secret list`, `deployments list`, `kv namespace list`, one `kv key list` (one KV list operation on the candidate namespace) |
| Unauthenticated HTTP probes | 21 (C10 6; C15 3; C16 12), each answered by Cloudflare's edge (`1042`) or Access (`302`), with no Worker invocation |
| C18 (Product Owner, browser) | Page loads and the API calls of §15.4 for two users. Effects: at least 2 KV writes (2 keys exist), 2 Durable Objects with one review each. Exact requests, KV operations and Durable Object rows: not counted by the agent |
| Provider requests | None |

All of this is far below the Free daily allowances (§13.5), but the actual figures need the pending
dashboard re-read (§15.6).

### 15.6 Pending items, deviations and limitations

1. **C19 storage Worker logs (Product Owner, dashboard).** Read *Workers & Pages* →
   `watchlist-candidate-research-store` → *Observability* → *Logs*, from 17:22 UTC (C14) to the end of
   C18. Report whether any `research_store_failure` with a gate category appears, and whether any
   `generation_renewed` appears (expected none for new objects). Wrangler's login has no Observability
   scope, and `wrangler tail` is live only. *Resolved 2026-12-23: no anomalies reported (§15.8).*
2. **C20 usage re-read (Product Owner, dashboard).** Read D2–D5 for today: Workers requests, KV
   operations, Durable Object requests and rows, and Observability ingestion. Since no baseline exists,
   these are the day's totals, including production traffic. *Resolved 2026-12-23 (§15.8).*
3. The C19 key expectation was changed from 4 to 2 by the C18 revision (§15.3).
4. Wrangler printed no migration line for the storage Worker; D12 confirmed the namespace.
5. URL forms not probed: alias-based preview URLs (no alias exists and preview URLs are disabled) and
   custom domains (none configured).
6. The audience match is proven by behaviour (C18), not by comparing values. Audience independence from
   production is proven by C12.
7. Not yet verified, as planned for B2: Access cookie attributes, response headers and CSP on the
   deployed hostname, session expiry, real JWKS rotation, and that a candidate session authenticates
   only on the candidate.
8. EU placement of the Research objects is configured (`"eu"`) but not verified.
9. P4: the Product Owner selected and entered the two synthetic addresses. That they were never used
   with production was not restated in the B1-C confirmations. *Resolved 2026-12-23 (§15.8).*
10. The candidate stays deployed and reachable only behind Access. Nothing was deleted (cleanup is B7).
    The operations folder (mode 700) holds the candidate configurations, deploy logs, the local
    `.wrangler` state, the case record, the team domain file and the local key list (contains the two
    synthetic user identifiers). No secrets file or audience file remains.
11. Production possibly runs `3.2.2` (inferred from its 2026-11-26 deployment date, §14.1). This matters
    for the later deployment-order steps, not for B1-C.

### 15.7 B2 approval gate

B1-C is complete apart from the two Product Owner dashboard readings in §15.6 (1–2). Nothing of B2–B7
was started. No recovery transition, restore, rollback, deletion or provider request took place. R1 and
SDI-07 stay open. Every next remote step needs its own approval.

### 15.8 Acceptance and additional evidence (Product Owner, 2026-12-23)

**B1-C is accepted** (Product Owner, 2026-12-23), and B2 is authorized within its existing scope (§16).
The additional dashboard evidence below closes §15.6 items 1, 2 and 9 and most of the §15.1 gaps.

**Configuration (Product Owner):**
- Production and candidate use distinct `workers.dev` hostnames, Access applications and policies.
- Both Access session durations are 24 hours.
- The test addresses have never been used for production (P4 closed).
- Zero Trust seats: 3 of 50 occupied.
- The account-wide "private by default" setting is **unknown**. Exposure stays explicit per Worker, with
  explicit Access configuration.
- Storage Worker logs inspected, no anomalies reported (C19).
- KV and SQLite capacity sufficient.
- No Cloudflare Workflows exist.

**Cron Triggers (Cloudflare AI account inspection, reported by the Product Owner, 2026-12-23):**
- Workers Free plan; standard Workers Cron Trigger limit 5 per account, **0 of 5 used**. None of the
  three deployed Workers has a Cron Trigger. Workflow schedules are separate and do not consume this
  allowance.
- Per scheduled invocation: 15 minutes wall time, **10 ms CPU**.
- **The capacity question is closed:** one temporary Cron Trigger is available for B3. None was
  created.
- **Scheduled handler and Durable Object limits are separate.** The scheduled-invocation limits bound
  only the storage Worker's `scheduled` handler, which merely wakes the target object over RPC
  (ADR-017). The recovery work itself runs in the Durable Object's own invocation and is not bounded by
  those figures: gate evaluation at object start, restore, generation renewal and the integrity check.
  The Durable Object execution limits for this account are not recorded here (NOT VERIFIED). They are to
  be read before B3, and the actual figures measured in B3.

**Dashboard measurements (Product Owner, observed 2026-12-23).** Each line keeps its own scope and time
window. Account-wide figures include production and are not attributed to the candidate.

| Scope and window | Observation |
| --- | --- |
| Account Analytics, last 24 hours | 179 requests, 34 Worker invocations, 0 Worker errors, CPU P90 23 ms, cache hit rate 30.73 % |
| `watchlist-candidate` overview | 34 invocations, displayed CPU time 4 ms, 0 errors; CPU aggregation semantics unverified |
| Candidate KV namespace, monthly summary | 0 reads, 20 writes, 0 lists, 0 deletes, 688 bytes, 2 keys. The operations graph shows read activity although the summary shows 0 reads, so these counters are not exact operation accounting |
| Observability, account | Displayed daily ingestion 0.00 of 0.50 GB; 0 of 23 days at the cap; 7-day retention |

The CPU P90 of 23 ms is carried forward to B4. **No Free-plan CPU compliance is inferred** from these
aggregates. Exact per-request counts for B1-C stay unverified.

## 16. B2 record (2026-12-23)

**Authorization (Product Owner, 2026-12-23).** B2 (§5) is authorized within its existing scope. Manual
configuration changes are presented for approval before execution. Production isolation and the §13.6
budgets apply. Not permitted: Yahoo or Frankfurter requests, tracing, recovery, rollback, destructive
operations and paid services. **Stop at the B3 approval gate.**

**Method.**
- The agent sends only unauthenticated requests, which Cloudflare's edge or Access answers before the
  Worker.
- Authenticated checks run in the Product Owner's browser sessions for the synthetic users, using only
  existing endpoints. They report status codes, header values with nonces redacted, booleans and counts.
  No token, cookie value, identifier or email is reported.
- An empty Watchlist triggers no quote or exchange-rate request
  (`src/lib/server/watchlist/WatchlistQueryService.ts`), so the browser checks cannot contact a provider.
- Background that limits what can be tested remotely:
  - The application reads identity only from the `Cf-Access-Jwt-Assertion` header.
  - Access validates the session before the Worker runs, so a forged or non-RS256 token can never reach
    the application on the candidate. Negative algorithm, issuer, audience and expiry cases therefore
    rest on the unit tests (TASK-072) and are not repeatable remotely without bypassing Access, which is
    not permitted.

### 16.1 Unauthenticated edge results (agent, 2026-12-23)

| Probe | Result |
| --- | --- |
| `http://` candidate URL | `301` to the same host over HTTPS |
| `GET /` with a forged `CF_Authorization` cookie | `302` to the Access login; application not reached |
| `GET /api/watchlists` with forged `Cf-Access-Jwt-Assertion`, `Cf-Access-Authenticated-User-Email` and `X-User-Id` headers | `302` to the Access login |
| `POST /api/watchlists` (JSON), `DELETE /api/watchlists/active`, `GET /api/does-not-exist`, `GET /api/watchlists/` (trailing slash) | `302` to the Access login in every case |
| Cross-origin form `POST` (CSRF shape) and foreign-`Origin` `GET` | `302` to the Access login. Access echoes the request `Origin` in `access-control-allow-origin`, with `access-control-allow-credentials: true` |
| `OPTIONS` preflight from a foreign origin | `403` (Access) |
| `GET /cdn-cgi/access/get-identity` without a session | `400` `no app token set` |
| Access responses | `Cache-Control: private, max-age=0, no-store, …`; cookie `CF_AppSession`: `Secure; HttpOnly; Path=/`, 24-hour expiry |
| Team-domain JWKS (public) | 2 keys, `kty` RSA, `alg` RS256, `use` sig, 2 distinct key IDs (values not recorded) |

The echoed `Origin` appears on a data-free redirect, which is harmless on its own. Whether Access adds
the same headers to authenticated responses, and whether the session cookie is sent cross-site, is
checked in the browser (B2-3, §16.2). If an authenticated cross-origin read succeeds, B2 stops.

### 16.2 Browser results (Product Owner, 2026-12-23)

**B2-1, authenticated requests (S1, Chrome).**

| Request | Result |
| --- | --- |
| Document `/`, `GET /api/watchlists` | `200`, same origin, no redirect |
| Unknown API route | `404` |
| Unknown Watchlist | `404` `WATCHLIST_NOT_FOUND` |
| Invalid JSON `POST` | `400` `INVALID_REQUEST` |
| Unsupported method | `405` |
| Trailing slash | Redirected; final `200`, same origin |
| Forged `Cf-Access-Jwt-Assertion`, user-email and user-ID headers | `200`; active Watchlist unchanged (same identity) |

Response headers in the sampled responses:
- **Document CSP (enforced):** nonce-based `script-src` without `unsafe-inline` or `unsafe-eval`;
  self-only script, connect and font sources; self and `data:` image sources; `object-src 'none'`,
  `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`. The existing narrowly scoped
  `style-src-attr` hash exception is present.
- **API responses, errors included:** `default-src 'none'`, `frame-ancestors 'none'` and
  `Cache-Control: no-store`.
- **Document and API:** `X-Content-Type-Options: nosniff`, `Referrer-Policy:
  strict-origin-when-cross-origin`, `X-Frame-Options: DENY`.
- **Absent:** no CORS allowance headers on authenticated responses; no HSTS, COOP or
  `Permissions-Policy` header.

Scripts and cookies:
- 1 script element in the HTML, carrying a nonce; 1 in the live DOM, none without a nonce.
- No Cloudflare injection markers and no external resource hosts.
- No `CF_*` cookie is visible to `document.cookie` or the Cookie Store API.

**B2-2, UI and Lighthouse.**
- The simplified manual UI checks showed no anomalies (Product Owner).
- Lighthouse 13.4.1, one mobile navigation audit of the empty-Watchlist state, 2026-12-23 10:35 UTC:
  - Scores: Performance 100, Accessibility 89, Best Practices 100, SEO 82.
  - Timings: FCP and LCP 1,244 ms, TBT 0 ms, CLS 0, initial server response 167 ms.
  - Transfer: 101,283 bytes in 16 requests, 0 third-party.
  - 0 console errors, 0 DevTools issues; potential unused JavaScript 31,167 bytes.
- This is a single lab measurement. It says nothing about populated-state performance, production
  scalability or Free-plan CPU compliance. The baseline is carried into B4.
- **Accessibility findings** (axe, confirmed), moved to [TASK-075](075-accessibility-semantics-remediation.md):
  - `aria-required-children` (critical): the destructive delete button inside the Watchlist tablist;
  - `document-title` (serious);
  - `landmark-one-main` (moderate).

  Schedule before the production release; they do not block B3.
- **Informative security suggestions** (Lighthouse): missing HSTS, COOP and Trusted Types headers, and
  `unsafe-inline` for backward compatibility.
  - The restrictive CSP is kept and `unsafe-inline` is **not** added.
  - HSTS: there is no explicit header; HTTPS is enforced by the `.dev` top-level domain's HSTS preload
    and the edge's `http://` → HTTPS `301` (§16.1).
  - COOP, Trusted Types and further headers are optional hardening; no existing requirement mandates
    them.

**B2-3, cross-origin** (S1's browser on a foreign origin, reported 2026-12-23):
- Credentialed `GET` and simple cross-site `POST` to `/api/watchlists`: both `blocked TypeError`.
- Both requests hit the Access login redirect and were blocked by the browser's CORS check.
- **Scoped pass:** no authenticated cross-origin read was possible. This is **not** proof of
  authenticated server-side CSRF rejection.

**B2-4, session expiry.** The dedicated candidate experiment is **deferred** (Product Owner). Production
login redirects after expiry are operational evidence only and are not candidate evidence. T1 and M1 were
not requested.

**Not independently verified:**
- the headers of intermediate redirects (the `308` itself);
- nonce uniqueness across requests;
- the full `CF_Authorization` attributes (not script-visible, which is consistent with `HttpOnly`;
  `SameSite`, `Domain` and expiry unknown);
- how Access handles a client-supplied assertion header (replaced or removed; only the effect, an
  unchanged identity, is shown);
- authenticated server-side CSRF rejection.

### 16.3 Scope and status

| §5 item | Evidence | Status |
| --- | --- | --- |
| RS256 | JWKS publishes only RS256 keys (§16.1); application allowlist unit-tested (TASK-072) | PASS (edge and local); a non-RS256 token at the application is NOT VERIFIED remotely, by design |
| Issuer, audience, expiry enforcement | Positive path on Cloudflare (C18); distinct audiences (C12); negative cases local only (Access stops them first) | PARTIAL (by design) |
| Fail-closed | Every unauthenticated method and path intercepted by Access (C15, §16.1) | PASS |
| User isolation | C18 | PASS |
| Spoofed identity rejection | Unauthenticated forgeries stopped at Access; authenticated forged headers left the identity unchanged (B2-1) | PASS (effect); mechanism not verified |
| Real Access login | C18 | PASS |
| Session expiry behaviour, API handling after expiry | Deferred | **NOT VERIFIED** |
| Cookie attributes | `CF_AppSession`: `Secure; HttpOnly; Path=/`, 24 hours (§16.1); `CF_Authorization` not script-visible | PARTIAL |
| Real key rotation | Not forced; no synthetic rotation test exists | NOT VERIFIED (documented, as §5 allows) |
| `no-store` on API success and error responses | B2-1 | PASS |
| Framework redirects and CSRF responses, separately | Followed redirect only; `308` headers and server-side CSRF rejection not observed | **NOT VERIFIED** |
| Authenticated HTML caching | Document `200` without `Cache-Control`, `CF-Cache-Status`, `Age` or `Vary` (Product Owner, 2026-12-23); assessment in §16.5 | PASS for user-data exposure (none in the HTML); explicit policy missing → TASK-076 |
| `nosniff`, referrer policy, frame protection | B2-1 | PASS |
| HSTS at the edge | No HSTS header; `.dev` preload and `http://` → HTTPS `301` | PARTIAL (recorded) |
| Enforced production CSP | B2-1; nonce uniqueness across requests not checked | PASS |
| Hydration and accessibility | 0 console errors, 0 DevTools issues; accessibility 89 with three findings | Hydration PASS; accessibility findings → TASK-075 |
| Injected Cloudflare scripts | None (B2-1) | PASS |
| Desktop and mobile interactions | Simplified manual checks, no anomalies; Lighthouse mobile | PASS (simplified) |
| Candidate session only on the candidate | Distinct audiences (C12); cookie scope not observable from script | PARTIAL |

### 16.4 Disposition

**B2 is conditionally accepted** (Product Owner, 2026-12-23; confirmed with the B3 authorization). The
HTML caching assessment (§16.5) found no user-data exposure. The approved deviations and remaining limitations are:

1. **Session-expiry behaviour and API handling after expiry:** the candidate experiment is deferred.
   Production login redirects after expiry are operational evidence only.
2. **Framework-generated `308` and CSRF responses:** not checked separately (only the followed redirect
   was observed; T1 not requested).
3. **Cookie attributes:** partial. `CF_Authorization` is not script-visible; its `SameSite`, `Domain`
   and expiry are unverified.
4. **B2-3:** a scoped pass (§16.2); authenticated server-side CSRF rejection stays unverified.
5. **Real key rotation:** NOT VERIFIED, with no synthetic rotation test.
6. **Not independently verified:** intermediate redirect headers, nonce uniqueness, the mechanism of
   assertion-header handling, and authenticated server-side CSRF rejection.
7. **Follow-ups before the 4.0.0 release:**
   - [TASK-075](075-accessibility-semantics-remediation.md): accessibility findings;
   - [TASK-076](076-document-cache-policy.md): explicit document cache policy.

No residual risk is accepted beyond these documented limitations. R1 and SDI-07 stay open.

Resource use in B2: 14 unauthenticated agent requests to the candidate and 1 public JWKS read, all
answered by Cloudflare before the Worker. The requests and KV writes of the Product Owner's browser checks
were not counted (dashboard figures not read for B2). No provider request, no configuration change and no
tracing.

### 16.5 Authenticated HTML caching assessment (code and documentation, 2026-12-23)

**Finding: no actual cross-user disclosure risk was identified, so B3 is not blocked.** An explicit
document cache policy is still recommended before 4.0.0 (TASK-076).

- **The HTML holds no user data.**
  - The only page (`src/routes/+page.svelte`) has no server `load`: there is no `+page.server.ts`,
    `+layout.server.ts` or `+page.ts`.
  - The server renders a shell in the loading state. All user data is fetched after hydration (`onMount`)
    from `/api/*`, which always carries `Cache-Control: no-store` (`src/lib/server/api/responseSecurity.ts`).
  - The document varies only by its per-response CSP nonce.
  - Unauthenticated requests never reach the Worker (Access, §16.1).
- **Application rules.**
  - The hook adds `no-store` only to API responses; documents get the baseline security headers and no
    `Cache-Control`.
  - Versioned assets are served by the Workers asset router with the adapter's `_headers`:
    `/_app/immutable/*` is `public, immutable, max-age=31536000`, other `/_app/*` is `no-cache`. These
    stay unchanged.
- **Cloudflare rules.**
  - Responses generated by a Worker are not cached by Cloudflare automatically; only `cache.put()` (Cache
    API) or proxied `fetch` subrequests use the cache
    ([How the cache works](https://developers.cloudflare.com/workers/reference/how-the-cache-works/)).
  - The code uses no Cache API, and the absent `CF-Cache-Status` is consistent with an uncached response.
  - Absent headers are not taken as proof that nothing can cache the response.
- **Residual effects of the missing policy.**
  - Browsers may store or heuristically reuse the shell (history, back-forward cache, disk cache). That
    exposes no user data, because the data stays in JavaScript memory and `no-store` API responses.
  - After a deployment, a reused stale shell could reference outdated asset names.
  - A TLS-intercepting proxy could store the shell, which again holds no user data.
- **Decision (Product Owner, 2026-12-23):** server-rendered HTML gets `Cache-Control: no-store`; versioned
  static assets keep immutable caching (TASK-076, `Ready`, before 4.0.0).

## 17. B3 runbook (final; execution approval required; nothing executed)

> **Execution (2026-12-23):** A1–A3 were approved and executed, with one stop at B3-5 and an isolated
> Cron Trigger retry. See [§18](#18-b3-execution-record-2026-12-23).

Basis: §6, [TASK-073 §14.6](073-research-recovery-operations.md#146-proposed-remote-verification-task-056-phase-b-each-step-needs-its-own-approval),
the [Research recovery procedure](../operations/recovery.md#procedure-demonstrated-on-the-candidate-2026-12-23)
and ADR-017, reconciled with the code:
- Plan keys: `plan`, `target`, `phase`, and `restoreAt` (`YYYY-MM-DDTHH:MMZ`) or `restoreBookmark`.
- The target is the Access `sub`, which is also the object name (`jurisdiction('eu').idFromName`).
- Outcomes are logged as identity-free `research_store_recovery` warnings.
- A stale edit returns `409` `RESEARCH_CONFLICT`.
- `version.revision` is comparable only within one generation.

Scope:
- **Included:** the candidate only; S1 as the target (A) and S2 as the isolation control (B).
- **Excluded:** production access, provider requests, paid services, tracing, and the rollback, undo,
  deleted-plan and artificial CPU stress experiments.
- The epoch is never reverted.

### 17.1 Preflight evidence, documented limits and unresolved interpretations

**Account observations** (Cloudflare AI read-only inspection, reported by the Product Owner,
2026-12-23 UTC):
- Plan and capacity: Workers Free; Cron Triggers 0 of 5.
- Workers: 54 of 100,000 requests, 0 errors, 0 scheduled invocations.
- KV: 61 of 100,000 reads, 10 of 1,000 writes.
- Observability: 54 events, 285,136 bytes of 0.5 GB per day.
- **Durable Object** requests, duration, SQLite rows and storage: the analytics returned no rows. These
  are **not** measured zeros.
- KV stored data and Worker version counts were not available.

The B3 budget (§17.6) is unchanged and appears feasible.

**Documented limits (Cloudflare documentation, read 2026-12-23):**

| Topic | Statement | Source |
| --- | --- | --- |
| Worker CPU on Free | 10 ms per HTTP request and per Cron Trigger; scheduled Workers 15 minutes of wall time per invocation; no Durable Object CPU figure on that page | [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) |
| Durable Object CPU | SQLite-backed: "30 seconds (default) / configurable to 5 minutes" of active CPU per request; each incoming request resets it; no separate Free figure on the page. Wall time for RPC/HTTP unlimited while the caller stays connected | [Durable Objects limits](https://developers.cloudflare.com/durable-objects/platform/limits/) |
| PITR | Restore to any point in the past 30 days; `getBookmarkForTime` returns a bookmark "representing approximately the given point in time"; restore applies at the next session, typically after `ctx.abort()`; plan availability not stated | [SQLite storage API, PITR](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/) |
| Cron Triggers | Changes take up to 15 minutes to propagate (invocations can be missed meanwhile); dashboard path *Settings → Triggers → Cron Triggers*; a Wrangler deploy replaces the triggers | [Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/) |
| Invocation logs | One log per invocation with `cpuTimeMs`, `wallTimeMs`, `outcome` (`ok`, `exception`, `exceededCpu`, `canceled`), `executionModel` (`stateless` / `durableObject`), `entrypoint`, `eventType` (`fetch`, `scheduled`, …); 7 days retention; Free 0.5 GB per day | [Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/) |

**Unresolved interpretations (to be observed, not assumed):**
1. **Durable Object CPU on Free.** Cloudflare AI interprets the effective ceiling as 10 ms per
   invocation; the limits page states a 30-second default without a plan split. **Planning assumption:
   10 ms (conservative), not a verified runtime limit.**
2. **Attribution.** Cloudflare AI indicates separate CPU metering for the scheduled invocation and the
   Durable Object RPC invocation it causes. This is a documented interpretation to be observed in B3,
   not proven enforcement.
3. **PITR on Free.** Cloudflare AI reports it available with 30-day retention; the documentation does not
   state plan availability. B3 demonstrates it on this account.
4. Whether `wrangler tail` events carry CPU and wall time (Wrangler passes the platform's events
   through). Workers Logs is the authoritative measurement source.

### 17.2 Timeline and content verification

Bookmarks are approximate, so the restore point lies in a **quiet window of at least 60 minutes**:

- **T_k:** the time of the last `201` of A's kept batch.
- **T_r = T_k + 30 minutes**, rounded down to the whole minute (`restoreAt`).
- **T_l ≥ T_k + 60 minutes:** A's single "lost" review.

No Research write by A happens between T_k and T_l. Any bookmark error under about 30 minutes therefore
gives the same restored state.

Restored content is verified, not only counts. A snapshot records, per symbol:
- `assessed`, `version.revision`, a 6-character generation prefix and the review count;
- a 12-hex-character SHA-256 prefix of each review's JSON, and a digest of the sorted set.

No identifiers, generations or contents leave the browser.

| Snapshot | When | Expected after recovery |
| --- | --- | --- |
| S_k (A: `B1CA`, `B3KA`) | Right after T_k | A's set digests equal S_k: `B3KA` 10 reviews, `B1CA` 1 review. The lost review is absent. The generation prefix differs |
| S_l (A) | Right after T_l | `B3KA` 11 reviews; this is the state the restore discards |
| B_1 (B: `B1CB`) | After B's review following T_r | B's set digest equals B_1 (2 reviews); the generation may differ |

`restored` must log `problems: 0` with symbols 2 and reviews 11 (12 at `quiesced`). A digest difference
in a kept review is a finding, and R1 is not closed.

### 17.3 Approval boundaries

| Batch | Steps | Nature |
| --- | --- | --- |
| **A1 Preparation** | B3-0 – B3-3 | Re-checks; 2 candidate KV reads; storage-Worker tail; synthetic Research writes through the UI and API. No Secret or trigger change |
| **A2 Recovery transitions** | B3-4 – B3-9 | Six storage Secret changes and one temporary Cron Trigger. Each step runs only after the previous expected outcome is observed; any deviation takes the stop path (§17.7) |
| **A3 Cleanup** | B3-10 – B3-11 | Plan deletion, Cron Trigger removal, final readings. **Cron Trigger removal is pre-approved on every path**, including after a stop |
| Separate approval only | B3-7b | Bookmark fallback after `restore_point_unavailable` |

### 17.4 Steps

Conventions:
- `OPS=$HOME/Developer/watchlist-operations`; `WR="$REPO/node_modules/.bin/wrangler"`;
  `export WRANGLER_SEND_METRICS=false`; `umask 077`.
- Every command runs in `$OPS` with `-c candidate-store.jsonc` (storage) or `-c candidate-app.jsonc`
  (KV).
- Values are written to a file without a newline (`printf`), passed through stdin, then the file is
  deleted. Plan files are built locally from `target.txt` and are never printed.
- Times are UTC and logged in the local case record.

| Step | Actor and action | Expected / stop |
| --- | --- | --- |
| B3-0a | Agent: P1–P3 (environment, clean tree at the candidate commit, code identity); `deployments list` for both Workers; `secret list` for the store | Versions as in §15.2; store Secrets epoch and hold only |
| B3-0b | Agent: `"$WR" kv key get "user:<id>:watchlists" --binding WATCHLIST_KV --remote -c candidate-app.jsonc` for both keys (output local); match S1's Watchlist name; write the `sub` to `target.txt` | Exactly one match; otherwise **stop** and ask |
| B3-0c | Agent: `"$WR" tail watchlist-candidate-research-store --format json -c candidate-store.jsonc > tail-b3.jsonl` in the background (storage Worker only) | Durable Object events appear during B3-1; if not, outcomes are read from Workers Logs at each checkpoint |
| B3-1 | Product Owner: as A, `SNAP` of `B1CA`, then `KEPT` (10 reviews on `B3KA`), then `SNAP` of `B1CA` and `B3KA` = S_k, noting T_k. As B, `SNAP` of `B1CB` | All `201`; S_k `B3KA` 10, `B1CA` 1 |
| B3-2 | Quiet window: no Research write by A for ≥ 60 minutes | — |
| B3-3 | Product Owner, at ≥ T_k + 60 minutes: as A, in a **second tab**, `STALE-PREP` (keeps generation, cursor, and the lost review's `retryKey` and body; appends it at T_l), then `SNAP` of `B3KA` = S_l. As B, one review on `B1CB`, then `SNAP` = B_1 | S_l `B3KA` 11; B_1 2. Gate to A2: T_l − T_k ≥ 60 minutes |
| B3-4 | Agent: `printf on > v; "$WR" secret put RESEARCH_STORE_HOLD -c candidate-store.jsonc < v; rm v`. Product Owner: A and B `GET /api/research/B1CA` and `GET /api/watchlists`. Then the Product Owner adds the Cron Trigger `* * * * *` to `watchlist-candidate-research-store` (dashboard) and notes T_cron | Research refused for both, Valuation `200`. Hard deadline for the trigger: T_cron + 4 hours |
| B3-5 | Agent: plan `{"plan":"b3-a1","target":"<sub>","phase":"quiesce"}` → `RESEARCH_STORE_RECOVERY_PLAN` | `quiesced` with symbols 2, reviews 12 (proves `ctx.id.name` in an EU object). No outcome 30 minutes after T_cron → **stop** (wake failed). `target_empty` → **stop** |
| B3-6 | Agent: `RESEARCH_STORE_RECOVERY_EPOCH` = `E-<now UTC>`, later than the B1-C epoch (local case record) and never reused | `generation_renewed` at A's next start |
| B3-7 | Agent: plan with `"phase":"restore","restoreAt":"<T_r>"` | `restore_armed` (target and undo bookmarks kept locally), then `restored`, `problems: 0`, symbols 2, reviews 11. `epoch_not_bumped`, `restore_point_*` or `arm_failed` → **stop**; `restore_point_unavailable` means time lookup failed: D4 decision |
| B3-8 | Agent: plan with `"phase":"open"` | `completed`; `validation_failed` → **stop** |
| B3-9 | Agent: hold `off`. Product Owner: A `SNAP` of `B1CA`, `B3KA` and `STALE-CHECK` in the second tab, then a fresh append after reload; B `SNAP` of `B1CB`. Note T_off | Digests as in §17.2; stale edit and stale retry `409`, stale cursor refused, fresh append `201`; B unchanged. RTO = T_off − hold-on time |
| B3-10 | Agent: `"$WR" secret delete RESEARCH_STORE_RECOVERY_PLAN -c candidate-store.jsonc`; then `secret list`. Product Owner: remove the Cron Trigger (*Triggers* → ⋯ → *Delete*). Agent: stop the tail | Epoch and hold only; Cron Triggers 0 of 5 |
| B3-11 | Agent: `deployments list` (store). Product Owner (Cloudflare AI): usage, Cron Triggers, and Workers Logs for the window: per invocation `eventType`, `executionModel`, `cpuTimeMs`, `wallTimeMs` and `outcome`, aggregated separately for scheduled and Durable Object invocations | Within budget. **Stop for B4 approval** |

Before B3-10, the agent confirms with `--help` how `secret delete` confirms in a non-interactive
shell. Nothing is assumed.

### 17.5 Browser snippets (console, candidate origin; report only the printed values)

```js
// Helpers (paste first in each tab)
const g = async (p, o) => { const r = await fetch(p, { cache: 'no-store', ...o }); return { s: r.status, b: await r.json().catch(() => null) }; };
const hex = async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, 12);
const SNAP = async (sym) => { const d = await g(`/api/research/${sym}`); const rv = []; let c; do { const h = await g(`/api/research/${sym}/reviews?limit=25${c ? `&cursor=${encodeURIComponent(c)}` : ''}`); rv.push(...h.b.reviews); c = h.b.nextCursor; } while (c); const per = await Promise.all(rv.map((r) => hex(JSON.stringify(r)))); return { sym, s: d.s, assessed: d.b.assessed, revision: d.b.version?.revision, gen: d.b.version?.generation?.slice(0, 6), reviews: rv.length, per: per.sort(), set: await hex(per.join()), at: new Date().toISOString() }; };
const APPEND = async (sym, comment, retryKey = crypto.randomUUID()) => { const d = await g(`/api/research/${sym}`); const body = JSON.stringify({ retryKey, expectedGeneration: d.b.version.generation, reviewedAt: new Date().toISOString().slice(0, 10), reviewType: 'EVENT_DRIVEN', thesisStatus: 'INTACT', comment }); const p = await g(`/api/research/${sym}/reviews`, { method: 'POST', headers: { 'content-type': 'application/json' }, body }); return { s: p.s, retryKey, body, at: new Date().toISOString() }; };
// KEPT (A, B3-1)
for (let i = 1; i <= 10; i++) console.log(i, (await APPEND('B3KA', `B3 kept ${i}`)).s);
// STALE-PREP (A, second tab, B3-3)
const old = await g('/api/research/B3KA'); const oldCursor = (await g('/api/research/B3KA/reviews?limit=2')).b.nextCursor; const lost = await APPEND('B3KA', 'B3 lost'); console.log({ lost: lost.s, at: lost.at, cursor: !!oldCursor });
// STALE-CHECK (A, same second tab, B3-9; do not reload before running it)
const edit = await g('/api/research/B3KA/reviews', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...JSON.parse(lost.body), retryKey: crypto.randomUUID(), expectedGeneration: old.b.version.generation, comment: 'B3 stale' }) });
const retry = await g('/api/research/B3KA/reviews', { method: 'POST', headers: { 'content-type': 'application/json' }, body: lost.body });
const cur = await g(`/api/research/B3KA/reviews?limit=2&cursor=${encodeURIComponent(oldCursor)}`);
console.log({ staleEdit: [edit.s, edit.b?.error?.code], staleRetry: [retry.s, retry.b?.error?.code], staleCursor: [cur.s, cur.b?.error?.code ?? cur.b?.historyChanged] });
```

Each `SNAP` result is kept in the browser and compared there (`per` and `set`). The Product Owner
reports the counts, whether `set` and `per` match the earlier snapshot, and whether the generation
prefix changed, without the prefixes themselves.

### 17.6 Measurement and budget

**Measurement:**
- **Scheduled-handler CPU and wall time:** Workers Logs entries with `eventType: scheduled`, compared
  with the documented 10 ms and 15 minutes.
- **Durable Object CPU and wall time:** entries with `executionModel: durableObject` (user RPC, wake
  RPC, object start with gate, renewal, arming, integrity check), compared with the 10 ms planning
  assumption.
- **Attribution:** each cron event is matched by time with the Durable Object invocation it causes:
  separate entries with separate CPU, or one combined entry. The result is recorded, not inferred.
- **Wall-clock timing:** recovery outcome timestamps and RTO.
- **Not done:** no deliberate CPU stress. The B4 CPU P90 of 23 ms (§15.8) stays separate, and no
  Free-plan compliance is inferred.

**Budget (unchanged, §13.6 B3 row):**
- Worker requests ≤ 600, including ≤ 240 cron invocations (the 4-hour deadline).
- KV: 2 reads, 0 writes.
- Durable Objects: ≤ 700 requests, ≤ 300 rows written.
- Store versions: 7 planned (hold on, quiesce, epoch, restore, open, hold off, plan delete) of ≤ 12;
  1 temporary Cron Trigger.
- 0 provider requests.

### 17.7 Stop conditions and the stop path

**Stop on any of:**
- an outcome other than the one expected at the step (including `target_empty`,
  `restore_point_unavailable`, `validation_failed`, `epoch_reverted`, `marker_without_plan`,
  `cancel_refused` or `plan_already_finished`);
- no expected outcome within 30 minutes;
- Research served while the hold is on, or Valuation failing under the hold;
- any change to B's set digest, or a kept-review digest mismatch for A;
- `exceededCpu`, or `exception` other than the restart at `restore_armed`;
- the Cron Trigger alive at T_cron + 4 hours;
- usage above the budget; any production effect; a paid prompt; exposure of an identity, bookmark or
  token in shared output.

**Stop path** (pre-approved as part of A2 and A3):
1. Record the evidence first.
2. The hold **stays `on`**, the plan stays unchanged, no further Secret change, the epoch is never
   reverted.
3. The Product Owner removes the Cron Trigger within 15 minutes of the stop decision.
4. The agent stops the tail and reports. Continuing needs a new approval.

### 17.8 Cleanup

| Path | Cleanup |
| --- | --- |
| Success | Plan deleted; Cron Trigger removed; hold `off`; epoch kept; local plan and value files deleted after each write; `target.txt` deleted after B3-10 |
| Stop | Cron Trigger removed; hold `on` and plan kept for diagnosis; local value files deleted; `target.txt` kept until the decision |
| Both | Tail capture and case record stay local (mode 600) until B7. Candidate Workers, KV namespace and Access application stay for B4–B6; their deletion is B7 with its own approval |

### 17.9 R1 acceptance criteria (for the Product Owner's decision; R1 stays open until then)

All of the following must hold:
1. `quiesced` with the expected counts in the EU object (`ctx.id.name` works).
2. Epoch renewal before access (`generation_renewed`); A's generation prefix changed.
3. A time-based restore through `restoreAt`: `restore_armed`, restart and `restored` with `problems: 0`.
4. **Content:** A's kept reviews match S_k digest for digest, and the lost review is absent.
5. `completed` before the hold is released; no reopening while the hold is on; Valuation available
   throughout.
6. Stale edit, stale retry and stale cursor refused; a fresh mutation succeeds.
7. Isolation: B's reviews match B_1; no closure or recovery outcome on B other than a renewal.
8. Cleanup complete (plan absent, Cron Triggers 0 of 5, hold `off`); budget met; no production effect.
9. Measurements recorded: scheduled and Durable Object CPU separately, wall times, RTO.

**Limitations to assess before closing R1:**
- **Capacity.** A small synthetic recovery does not establish feasibility at maximum Research capacity.
  The only large-size evidence is local: the integrity check took 1.40–1.48 s for 200,000 rows (158 MB)
  on `workerd` (TASK-073 §14.4). That is far above a 10 ms CPU ceiling, but well within the documented
  30-second default. If the observed Durable Object CPU or the 10 ms interpretation holds, recovery and
  startup of large objects may fail on Free. R1 could then close at most for the demonstrated size, with
  the capacity limitation stated, or stay open.
- **Not covered by B3:** undo, rollback and Secret-rollback semantics, and accidental plan removal
  (excluded; NOT VERIFIED). D4 (bookmark logging) stays deferred unless the time lookup fails.

## 18. B3 execution record (2026-12-23)

**Approval (Product Owner, 2026-12-23):** batches A1, A2 and A3 exactly as in §17.3, including B3-0c
(the live log stream for `watchlist-candidate-research-store` only). B3-7b was not authorized. B2 was
confirmed as conditionally accepted in the same message (§16.4).

The Product Owner also approved this stop-condition interpretation:
- While the gate is closed, the failure reasons `global_hold` and `recovery_closed` are expected,
  even if Cloudflare classifies the invocation as `exception`.
- `exceededCpu`, the reasons `unexpected`, `corrupt_data` and `unsupported_schema`, and any unexplained
  exception still stop.
- Missing log-stream events are not evidence of a recovery step; persistent Workers Logs evidence is
  obtained instead.

Times are UTC. Identities, generations, bookmarks, Watchlist IDs and raw logs stay in the local
operations folder (mode 600), not here.

### 18.1 Steps

| Step | Time (UTC) | Result |
| --- | --- | --- |
| B3-0a | 11:02 | Passed: clean tree at `8a6e70d` with documentation changes only; the code diff against the CI-verified merge `c708d9f` is empty. Store `206e178c` and app `d3f3928e` unchanged; store Secrets epoch and hold only |
| B3-0b | 11:04 | Passed: 2 candidate KV reads, exactly one S1 match; the target was written to a local mode-600 file and never printed |
| B3-0c | from 11:04 | Stream running. It **lost events**: 25 captured, about 15 of the B3-1 burst after 11:12:36 missing, although the browser counts confirm those writes. It reported one reconnect at about 13:32 |
| B3-1 | 11:12–11:22 | Passed: 10 × `201`; T_k = 11:12:37.036. S_k: `B3KA` 10 reviews (revision 11), `B1CA` 1 review, unchanged. B_0: `B1CB` 1 review |
| B3-2 | 11:12–12:17 | Quiet window kept |
| B3-3 | 12:17–12:19 | Passed: lost review `201`, T_l = 12:17:55.648 (gap 65 minutes), stale cursor captured. S_l: `B3KA` 11 (revision 12). B_1: `B1CB` 2, changed. **Gate to A2 met**; T_r = 11:42 |
| B3-4 (agent) | 12:23:56–12:24:00 | Hold `on`: store version `5013d46b` (Secret Change, 100%) |
| B3-4 (Product Owner) | 12:26 | Passed for both users: Research `500 PERSISTENCE_ERROR`, `/api/watchlists` `200`. Stream: both reads on `5013d46b`, logged `research_store_failure` with reason `global_hold`, outcome `ok` |
| B3-4 (trigger) | about 12:27 | The Product Owner added `* * * * *` to the store Worker in the dashboard (displayed next run 12:28) |
| B3-5 | — | **Not started.** No scheduled invocation was observed, so the plan was not set |

### 18.2 Stop

**Observed:**
- The log stream recorded **no scheduled event** between 12:27 and its stop at 15:43. It was connected,
  without warnings, until at least the 13:32 reconnect.
- At 15:43 (agent, read-only):
  - The last store deployment is `5013d46b` (12:23:59). No store or app deployment or version exists
    after 12:27.
  - The store Secrets are the epoch and the hold only.
- The Product Owner reported that the Cron Trigger is **no longer visible** in the dashboard.

**Decision:** the agent took the stop path (§17.7). This is an unexplained absence of the trigger and
its invocations, a precondition of B3-5, not a recovery outcome.

**State:**
- The hold stays `on`. No plan was set.
- The epoch is unchanged and was not renewed (the B1-C value, kept in the local record).
- No further Secret change. The stream is stopped.
- The target file is kept until the Product Owner decides.

Recovery is untouched: no quiesce, renewal or restore happened. S1's and S2's data are as at B3-3,
unreadable while the hold is on.

**Open, not inferred:**
- Whether the trigger was ever created, when and why it disappeared, and whether any scheduled
  invocation occurred.
- These need the dashboard, the audit log and Workers Logs (Product Owner, Cloudflare AI read-only).
  The stream's missing events are not proof either way.
- Cron Triggers 0 of 5 must be confirmed for cleanup.
- The 4-hour trigger deadline (about 16:27) applies only if the trigger exists.

### 18.3 Measurements at the stop (interim; superseded by §18.7)

**Durable Object RPC invocations** (25 captured on `206e178c` and `5013d46b`):
- CPU 0–4 ms; wall time 18–127 ms.
- Outcome `ok` throughout, including the two reads refused under the hold.

This answers §17.1 item 4: stream events carry CPU and wall time. It does not answer the Durable Object
CPU ceiling on Free. No scheduled-handler or recovery measurement exists.

**Usage:**
- KV: 2 reads, 0 writes.
- Store versions: 1 of the 7 planned (≤ 12).
- Provider requests: 0.
- Worker and Durable Object request totals are unverified.

### 18.4 R1 at the stop (interim; superseded by §18.8)

**R1 stayed open at the stop.** No R1 criterion (§17.9) has been demonstrated: neither functional recovery of the
synthetic dataset nor feasibility at maximum Research capacity.
- The capacity limitation of §17.9 is carried forward unchanged (TASK-073 §14.4: 1.40–1.48 s local
  integrity check for 200,000 rows).
- SDI-07 stays open. B4 is not started.

**Resuming:** needs a new Product Owner approval after the trigger investigation. The current state
(hold `on`, no plan, epoch unchanged) is a valid starting point for B3-4's trigger step:
- The A1 data remain valid for T_r = 11:42 while the 30-day PITR window lasts.
- A new epoch must still be later than the B1-C epoch.

### 18.5 Isolated Cron Trigger retry (Product Owner authorization, 2026-12-23)

**Scope:** one bounded retry of the trigger alone. The hold stayed `on`; no plan, no epoch change, no
deployment and no PITR.

**Steps:**
- The Product Owner created `* * * * *` at 15:58:45 (Cloudflare AI). It was still listed after a
  reload, and the displayed next run advanced every minute.
- The agent restarted the storage Worker's log stream at 15:59:24: 39 s **after** the creation, not
  before it as instructed, but before the first invocation (16:09:25), so no invocation was missed.

**Read-only checks (agent, 16:08):**
- The deployed version `5013d46b` lists the handlers `fetch, scheduled` (`wrangler versions view`).
- The candidate configuration has `observability.enabled: true` without a sampling rate (documented
  default: every invocation).
- The public Cloudflare status page showed no Cron Trigger or Workers Logs incident.

**Result: scheduled execution established.** The stream recorded scheduled invocations from 16:09:25
(the first two at 16:09:25 and 16:10:25), about 10 minutes after creation and within the documented
15-minute propagation. Each one had:

| Field | Value |
| --- | --- |
| `cron` / scheduled time | `* * * * *` / minute + 25 s |
| `executionModel` / `entrypoint` | `stateless` / `default` |
| `outcome` | `ok` |
| CPU time / wall time | 0 ms / 0 ms (stream values, rounded) |
| Version | `5013d46b` |
| Logs / exceptions | none |
| Durable Object invocation | none: without a plan the handler returns at once (expected) |

**Independent evidence (Cloudflare AI, read-only, reported by the Product Owner):**
- Trigger created at 15:58:45; first scheduled invocation at 16:09:25 (propagation 10 min 40 s).
- GraphQL Analytics confirmed successful invocations at one-minute intervals, with zero errors and zero
  subrequests.
- Invocation logging is enabled with 100% sampling and persistence; tracing is disabled.
- No relevant platform incident.
- The no-op handler without `RESEARCH_STORE_RECOVERY_PLAN` is intended behaviour (TASK-073), not a
  configuration defect.

**First attempt:** the likely explanation is that the dashboard configuration was not saved (Product
Owner). This is **plausible but unconfirmed**. No further investigation unless it recurs.

**Cleanup deadline:** 2026-12-23T19:58:45Z (creation + 4 hours), or earlier if the cumulative
cron-run budget requires it.

**Resumption:** the Product Owner accepted the verification and approved resuming B3 at B3-5 under A2
and A3 and the unchanged runbook (B3-7b still not authorized). The trigger and the log stream stay in
place.

**Budget:**
- Cron runs count from the retry's first run toward the ≤ 240 limit and the 4-hour trigger deadline.
- No versions, KV operations or Durable Object writes were added.

The retry stops at the **B3 resumption approval gate**. R1 and SDI-07 stay open.

### 18.6 Resumed execution (B3-5 – B3-10)

Every outcome below came from S1's object (matched against the B3-1 stream without printing the ID). It
was observed in the log stream before the next step started. Each Secret change created a version at
100%, and the Cron Trigger kept firing on each new version.

| Step | Change (agent) | Version | Outcome (scheduled run → object) |
| --- | --- | --- | --- |
| B3-5 | 16:20:21 plan `b3-a1`, phase `quiesce` | `234daed8` | 16:21:25 `quiesced`: revision 12, symbols 2, reviews 12, old epoch. The object then refused the wake (`recovery_closed`) |
| B3-6 | 16:22:02 epoch `E-20261223T1622Z` (later than the B1-C epoch) | `5d4633a4` | 16:22:25 `generation_renewed`, then `quiesced` repeated (marker kept) |
| B3-7 | 16:22:52 phase `restore`, `restoreAt` `2026-12-23T11:42Z` | `6660ffeb` | 16:23:25 `restore_armed`. The object aborted itself ("Research recovery: restore armed.", outcome `aborted`), the expected restart. 16:24:25 `generation_renewed`, then **`restored`: `problems: 0`, revision 11, symbols 2, reviews 11** |
| B3-8 | 16:25:04 phase `open` | `b75b0036` | 16:25:25 **`completed`** (revision 11, symbols 2, reviews 11), then still refused with `global_hold`: no reopening under the hold |
| B3-9 | 16:26:01 hold `off` | `43814575` | Wakes served (`ok`, no recovery log) |
| B3-10 | 16:35:07 plan deleted (Wrangler's non-interactive fallback "yes"); Secrets: epoch and hold only | `98f72403` | Scheduled runs without a Durable Object call |

No `restore_point_*`, `arm_failed`, `epoch_not_bumped`, `validation_failed`, `marker_*`,
`configuration_invalid` or `epoch_reverted` outcome occurred. B3-7b was not needed.

**B3-9 browser verification (Product Owner):**

| Check | Result | Expected |
| --- | --- | --- |
| A `B1CA` (16:32:47) | `200`, 1 review, set and per-review digests equal S_k, generation changed | as expected |
| A `B3KA` | `200`, 10 reviews, set and per-review digests equal S_k, generation changed; the one lost fingerprint (S_l − S_k) is absent | as expected |
| Stale edit / stale retry / stale cursor | `409 RESEARCH_CONFLICT` / `409 RESEARCH_CONFLICT` / `409 RESEARCH_CONFLICT` | refused |
| Fresh append after reload (16:33:54) | `201`; `B3KA` now 11 reviews | `201` |
| B `B1CB` (16:34:29) | `200`, 2 reviews, set and per-review digests equal B_1, generation changed | B_1. The renewal is expected; the stream shows only `generation_renewed` on B's object, with no closure |

**Cleanup:**
- The Product Owner removed the Cron Trigger at 16:36 (17:36 CET).
- The last scheduled run was 16:42:25 (removal propagation about 6 minutes). No run followed for more
  than 3 minutes, after which the stream was stopped (16:46).
- The local target file was deleted. The local plan and value files were deleted after each write.

### 18.7 Measurements and budget

**Log stream (`wrangler tail`, lossy: §18.1; Workers Logs remain authoritative):**

| Scope | Count | Outcome | CPU ms (min / median / max) | Wall ms (min / median / max) |
| --- | --- | --- | --- | --- |
| Scheduled handler (`stateless`, `scheduled`) | 34 (16:09:25–16:42:25) | 34 `ok` | 0 / 0 / 1 | 0 / 0 / 450 |
| Durable Object wake (`getSummaries([])`), including gate, renewal, quiesce, arming, restore check and integrity check | 13 | 12 `ok`, plus the `restore_armed` restart counted below | 0 / 1 / 5 | 17 / 162 / 390 |
| Durable Object restart at `restore_armed` | 1 | `aborted` (expected) | 5 | 302 |
| Durable Object user RPCs, both streams | 37 captured | `ok` | 0 / 1 / 4 | 18 / 23 / 318 (the 318 ms was the first read after a restart) |

- **Attribution:** each scheduled run and the Durable Object invocation it caused are **separate**
  entries with separate CPU times. The scheduled entry's wall time includes waiting for the RPC.
- **CPU:** the highest Durable Object CPU observed in recovery was 5 ms, below the 10 ms planning
  assumption. No `exceededCpu` occurred. This does **not** show which ceiling the platform enforces on
  Free (10 ms or 30 s), because no invocation came near either.
- **Wall-clock and RTO:**
  - Hold on → hold off: 12:24:00–16:26:01 (4 h 02 min), almost all of it the Cron Trigger stop and
    retry.
  - Active recovery, plan set → hold off: 16:20:18–16:26:01 (**5 min 43 s**).
  - Quiesce → `completed`: 16:21:25–16:25:25 (4 min, one scheduled run per step).

**Workers Logs and analytics (B3-11, Cloudflare AI read-only, reported by the Product Owner):**

| Scope | Count and window | Outcome | CPU ms (min / median / max) | Wall ms (min / median / max) |
| --- | --- | --- | --- | --- |
| Scheduled invocations (from 15:55) | 30, 16:09:25.531–16:38:25.470 | severity info, no error; native outcome not in the queried dataset; no `exceededCpu` | 0 / 0 / 0 (reported resolution) | 0 / 1 / 450 |
| Durable Object RPC invocations | 26, 16:21:25–16:34:29 | 25 success, **1 `internalError` (16:23:25)**, 0 `exception`, 0 `exceededCpu` | 0.605 / 1.456 / 5.848 | 17.334 / 81.618 / 390.877 |

**Reconciliation with the stream:**
- **Durable Object invocations:** the stream has the same 26 in the same window (13 wakes, 1 restart,
  12 user RPCs), so it was complete for this period. Its integer CPU and wall values agree with the
  Workers Logs values, for example at 16:21:25: 5 / 207 in the stream, 5.848 / 207.424 in Workers Logs.
- **Scheduled invocations:** the 30 in Workers Logs equal the stream's runs up to 16:38:25. The stream
  shows 4 more, at 16:39:25–16:42:25. They lie after the Cloudflare snapshot (taken at about 16:40) or
  its ingestion, so this is not a contradiction. Total runs: **34**.
- **Attribution:** scheduled and Durable Object invocations are separate entries with independent CPU
  times, for example at 16:21:25: scheduled CPU 0 ms and wall 287 ms; Durable Object CPU 5.848 ms and
  wall 207.424 ms. Workers Logs has no shared correlation key. The pairing rests on time and on the
  stream's per-invocation logs, not on a platform-provided relation.
- **Trigger removal:** probably 16:36:28 (the latest `script_schedules` audit event; script attribution
  unavailable). The last run was 16:42:25 (stream), about 6 minutes of removal propagation. Account-wide
  Cron Triggers are **0 of 5**, with no trigger on any of the three Workers.

**`internalError` at 16:23:25: expected restart at `restore_armed`, not an unexplained failure.**
Evidence:
1. The stream has exactly one Durable Object invocation in that minute, on S1's object (version
   `6660ffeb`). It logged `research_store_recovery` `restore_armed`, ended with outcome `aborted`, and
   carried one exception with the message "Research recovery: restore armed.". That is the fixed
   argument of `ctx.abort()` in `platformRecovery` (`src/research-store/recovery.ts`), which
   `restore()` calls right after arming.
2. It is the only non-success in both sources, and Workers Logs places it at the same second.
3. The next start, at the following scheduled run (16:24:25), logged `generation_renewed` and
   `restored` with `problems: 0`. That is the documented sequence: the restore applies at the next
   session after `ctx.abort()`.

Observed classification: the stream reports this invocation as `aborted` and Workers Logs as
`internalError`. The runbook (§17.7) already exempted the restart from the exception stop condition.
For future recoveries, operators should expect **one `internalError`** at `restore_armed` in Workers
Logs. This is a recommended note for the [recovery procedure](../operations/recovery.md), not applied
here.

**Account-wide usage, 2026-12-23 UTC to about 16:40** (approximate snapshots; not attributable to B3
alone):

| Metric | Value | Free limit |
| --- | --- | --- |
| Worker invocations | 151 | 100,000 |
| Durable Object requests | 66 (65 success, 1 `internalError`) | 100,000 |
| Durable Object wall / CPU time | 4.447 s / 0.112 s; derived duration about 0.57 GB-s (not directly metered) | 13,000 GB-s |
| KV reads / writes | 74 / 10 | 100,000 / 1,000 |
| Observability | 229 events, 705,026 bytes | 500 MB |
| SQLite rows read / written, stored data | unavailable (not zero) | — |

No `exceededCpu` and no paid-usage indication. Authoritative billing data is unavailable.

**Budget reconciliation (§17.6):**

| Item | Budget | Result |
| --- | --- | --- |
| Worker requests | ≤ 600 | Met. Even the account-wide daily total is 151 |
| Cron runs | ≤ 240 | Met: 34 |
| KV | 2 reads, 0 writes | Met: 2 B3 reads (agent). Account KV writes are 10, the same as at the B3 preflight (§17.1), consistent with 0 B3 writes |
| Durable Object requests | ≤ 700 | Met: the account-wide daily total of 66 includes every B3 call (the streams captured 51, and about 15 B3-1 calls were dropped by the stream) |
| Durable Object rows written | ≤ 300 | Not measured (unavailable). The estimate is well under 300 (14 review appends, markers, renewals) |
| Store versions | 7 planned, ≤ 12 | Met: 7 (hold on, quiesce, epoch, restore, open, hold off, plan delete) |
| Cron Trigger | 1, removed within 4 hours | Met: created 15:58:45, removed about 16:36:28 (37 min after creation, deadline 19:58:45). The first attempt was likely not saved (unconfirmed, §18.5) |
| Providers, production, tracing | 0 | Met |

**B3-11 (agent):** the store's deployments end at `98f72403` (Secret Change, 100%). No remote change
followed.

### 18.8 R1 disposition (for Product Owner acceptance; R1 stays open until then)

**Level 1: functional recovery of the synthetic dataset.**

| §17.9 criterion | Result |
| --- | --- |
| 1. `quiesced` with the expected counts in the EU object | Met (symbols 2, reviews 12) |
| 2. Epoch renewal before access; A's generation changed | Met (`generation_renewed`; generation changed) |
| 3. Time-based restore through `restoreAt` | Met (`restore_armed`, restart, `restored` with `problems: 0`) |
| 4. Content matches S_k; lost review absent | Met (set and per-review digests) |
| 5. `completed` under the hold; no reopening; Valuation available | Met (`global_hold` refusal after `completed`; Valuation `200` under the hold at B3-4) |
| 6. Stale edit, retry and cursor refused; fresh mutation succeeds | Met (3 × `409`, `201`) |
| 7. Isolation of B | Met (B_1 digests; only `generation_renewed`) |
| 8. Cleanup, budget, no production effect | Met: plan absent, Cron Triggers 0 of 5, hold `off`, budget met (§18.7; rows written unavailable, estimated well under the budget), no production access |
| 9. Measurements | Met: scheduled and Durable Object CPU and wall times separately, from the stream and Workers Logs; RTO and recovery timeline (§18.7) |

All nine criteria are met. The single `internalError` is the expected restart (§18.7).

**Recommendation:** accept R1 **for functional recovery at the demonstrated size**.

**Level 2: feasibility at maximum supported Research capacity: not demonstrated.**
- B3 restored 2 symbols and 11 reviews. Its largest Durable Object invocation used 5.848 ms CPU
  (Workers Logs).
- The only large-size evidence is still local: the integrity check took 1.40–1.48 s of CPU for 200,000
  rows (158 MB) on `workerd` (TASK-073 §14.4). Startup with the gate and the integrity check at
  `restored` and `open` scale with the object.
- **Observed CPU** (empirical): scheduled 0–1 ms; Durable Object 0.605–5.848 ms per invocation; no
  `exceededCpu`.
- **Platform CPU-limit enforcement: unverified.** Whether Free enforces 10 ms or the documented
  30-second default on Durable Object requests was not observed, because no invocation approached
  either. Successful invocations prove neither ceiling.
- If 10 ms applies, recovering (and possibly starting) a large object can fail on Free. Under 30 s, the
  local figure fits with a wide margin.

This capacity risk is **not accepted** by this record. The Product Owner decides between:
1. closing R1 for the demonstrated size and recording the capacity risk as an explicit residual risk,
   with an owner and a resolution before the 4.0.0 release (for example a bounded remote large-object
   test, or a plan or limit decision); or
2. keeping R1 open until such a test.

**Still not covered:** undo, rollback, Secret-rollback semantics and accidental plan removal
(excluded, NOT VERIFIED). D4 (bookmark logging) can now be decided, because time-based bookmarks were
verified remotely.

### 18.9 Remaining release risks and follow-ups (none decided here)

1. **Recovery capacity on Free** (§18.8 level 2): the effective Durable Object CPU ceiling is
   unverified, and large-object recovery is not demonstrated. This is the Product Owner's decision.
2. **Cron Trigger operation:**
   - the first dashboard attempt silently did not take effect (likely not saved, unconfirmed);
   - propagation took 10 min 40 s on creation and about 6 min on removal.

   Both add to the RTO. The procedure should require a reload check and the first observed scheduled
   run before setting a plan. This is a recommended note for the recovery procedure.
3. **Observability:** `wrangler tail` dropped events under a burst (§18.1). Workers Logs reports the
   restart as `internalError`. Recovery evidence should come from Workers Logs (persistent), with the
   stream as a convenience.
4. **Not verified:** undo, rollback, Secret-rollback semantics and accidental plan removal. SQLite rows
   and stored data were not measured.
5. **D4** (bookmark logging) can now be decided. TASK-075 and TASK-076 remain scheduled before 4.0.0.

### 18.10 Acceptance and R1 disposition (Product Owner, 2026-12-23)

**B3 is accepted.** All nine functional recovery criteria (§18.8) are met for the demonstrated
synthetic dataset.

**R1: option 1.**
- The functional recovery finding is **closed for the demonstrated dataset size** (2 symbols, 11
  reviews).
- Maximum-capacity recovery is an **explicit unresolved residual risk** and a **mandatory release
  gate for 4.0.0**, followed up by [TASK-077](077-research-recovery-capacity-verification.md) (Draft).
- **No capacity risk is accepted.** Recovery is **not** verified at maximum supported Research capacity.
- *Revised on 2026-12-23 (§20.1):* the gate is deferred after 4.0.0 as an explicit temporary risk
  acceptance.

**D4 is resolved** in favour of the existing time-based PITR: no additional bookmark logging or
persistence.

**Follow-ups:**
- The [recovery procedure](../operations/recovery.md#procedure-demonstrated-on-the-candidate-2026-12-23)
  is updated with the B3 operational lessons:
  - save and reload-check the trigger, and wait for an observed scheduled run before the plan;
  - trigger propagation and post-removal runs;
  - Workers Logs as the evidence source;
  - the expected `restore_armed` restart (`internalError`) and its correlation rule;
  - the observed duration, not a guaranteed RTO.
- Undo, rollback, Secret rollback and accidental plan removal stay unverified.
- TASK-075 and TASK-076 stay `Ready`, scheduled before 4.0.0.

**Cleanup of the browser snapshots:** the Product Owner removes only the test entry `b3` in each
candidate browser profile (`localStorage.removeItem('b3')`; confirmed at B4-0). No other application or authentication data is touched.

**SDI-07 stays open.** B3 stops at the **B4 approval gate**.

## 19. B4 plan (proposed; approval required; nothing executed)

**Scope:** §7 and §13.6 (SDI-07), on the candidate only. Production is untouched. Every step waits for
the previous expected result.

### 19.1 Prerequisites and decisions for the Product Owner

| # | Item | Proposal |
| --- | --- | --- |
| P6 | **Symbol list**: 1,000 real, currently listed equities, mixed currencies, each ≤ 20 characters | The Product Owner supplies or approves it from published index constituent lists (source URL and retrieval date recorded; exchange-suffix mapping rule stated). No agent-generated tickers, no individual Yahoo validation requests (F10) |
| D-B4a | **Tracing** (F11) | **Keep it disabled.** Traces would store quote URLs with the crumb for 7 days. Per-request outbound splits then stay NOT VERIFIED; counts come from the dashboard subrequest aggregate and the deterministic bound |
| D-B4b | **Live stream of the app Worker** (optional) | Approve a `wrangler tail watchlist-candidate` piped through a local filter that keeps only time, path, status, `outcome`, CPU and wall time, and **discards logs and exceptions**. Raw output is never written, so no crumb reaches disk. Workers Logs remain authoritative |
| D-B4c | Baseline | Same-day usage reading (Cloudflare AI) before B4-1. The candidate takes ≤ 5 % of any daily allowance (§13.6) |

### 19.2 Steps

| Step | Actor and action | Expected / stop |
| --- | --- | --- |
| B4-0 | Product Owner: confirm the B3 browser cleanup (`localStorage.removeItem('b3')` on the candidate origin in each profile; only the B3 test entry). Agent: environment, versions and store Secrets check (epoch and hold `off` only; no plan); app `d3f3928e`; Cron Triggers 0 of 5 | As recorded in §18.7; otherwise **stop** |
| B4-1 | Agent: 1 KV list and 1 KV read, to find S1's Watchlists key and keep a local pre-write copy (mode 600). Build one Watchlists document locally with six lists: **W0** (empty, **active**), W50, W100, W200, W500 and W1,000 (prefixes of the P6 list). Check its shape and limits locally (unique IDs and symbols, ≤ 1,000 per list, names ≤ 50). Write it with **one** `kv key put --path` | One write. W0 being active means an ordinary page load composes nothing. No Target Price document (allocation then has only factor 0, as decided in F9) |
| B4-2 | Product Owner, as S1: open `/robots.txt` on the candidate origin (a static asset: no application script runs, no Worker invocation and no Research summaries). Run one self-contained console snippet (provided at execution). It requests `GET /api/watchlists/<id>` sequentially for W50 → W100 → W200 → W500 → W1,000 → W1,000 (warm), then one `POST …/investment-allocation` for W1,000. It records only status, error code, warning flag, stock and quote counts, and client wall time | It stops itself at the first non-`200`, error 1102, `MARKET_DATA_UNAVAILABLE` warning or partial result. It never repeats a request |
| B4-3 | Product Owner (Cloudflare AI, read-only): per composition `cpuTimeMs`, `wallTimeMs`, `outcome`; subrequests of `watchlist-candidate` for the window; counts of `market_data_provider_failure` and `market_data_request_skipped`; the **count only** of `console.error` entries from `yahoo-finance2` (content not read, O-LOG input); KV, Durable Object and Observability counters | Within budget. **Stop for the B5 approval** |

**Budget (§13.6, B4 row):**
- Worker requests ≤ 10. The plan uses about 8.
- KV: ≤ 20 reads, **1 write**, 0 deletes, ≤ 1 list.
- Durable Objects: 0.
- Yahoo: **< 40** including cookie and crumb (deterministic bound ≤ 35: quote requests
  1 + 1 + 1 + 3 + 5 = 11, ≤ 2 per new isolate for cookie and crumb, the warm W1,000 ≤ 7, allocation
  ≤ 7).
- Frankfurter: ≤ 8.
- No versions, no tracing, no Cron Trigger.

**Stop conditions (in addition to §13.6):**
- a `429`, `403` or other non-OK provider response;
- a timeout, consent redirect, `exceededCpu`, `exception`, `canceled` or error 1102;
- a partial result;
- a remaining budget that cannot cover the next stage;
- any production effect, or any exposure of a crumb, cookie or identity in shared output.

On a stop: record the evidence first, change nothing further, and report. The B4 document stays in place
until B5/B7, with W0 active.

### 19.3 Measurement and interpretation

- **CPU:** CPU per composition is compared with the documented Free 10 ms per HTTP request. It is
  reported as measured and never extrapolated from local timings (locally 25–35 ms per 1,000 stocks,
  TASK-074).
- **Earlier observation, kept separate:** B1-C's account-level CPU P90 of 23 ms (§15.8) stays a
  separate observation. Successful requests above 10 ms would not prove compliance or a different
  enforced limit.
- **Bounds:** the request bounds (200 symbols or 8,000 bytes, concurrency ≤ 2, ≤ 10 requests, 5 s and
  10 s) are observed only as counts and the absence of failures. Timeout behaviour stays covered by the
  TASK-074 tests and is not induced live.
- **Closing SDI-07:** SDI-07 closes only if W1,000 is verified within the limits. Otherwise it stays
  open with a proposal: optimization, a reduced supported size, or an explicit operating decision.

### 19.4 Decisions and preparation (2026-12-23; nothing executed remotely)

**Decisions (Product Owner):**
- D-B4a: tracing stays disabled.
- D-B4b: the filtered app-Worker log stream is approved. It keeps only time, path without query,
  method, status, `outcome`, CPU, wall time and counts of logs and exceptions (exception names only). It
  never stores provider URLs, crumbs, cookies, headers or log messages. The local filter was tested
  with a synthetic event: no secret value passed.
- D-B4c: a read-only usage baseline is approved.
- The KV preparation and the staged compositions are approved in principle, subject to P6 and this
  budget check. The B3 browser cleanup is confirmed (`b3` removed in both profiles).

**P6 dataset (local only, outside Git; mode 600 files and mode 700 folders in the operations folder):**
- **Sources:**
  - Index constituent tables on Wikipedia, retrieved 2026-12-23T17:11Z. This is a secondary source
    citing the index providers.
  - The indices: S&P 500; DAX, CAC 40, FTSE MIB, IBEX 35, AEX, OMX Helsinki 25 and BEL 20; FTSE 100;
    Nikkei 225; S&P/TSX 60; SMI and SMIM; S&P/ASX 50; Hang Seng.
  - Nikkei's official component page answered `403`, so its Wikipedia list (TYO codes) was used.
  - Raw pages, the transformation rules and the exclusions are in the local provenance file.
- **Result:** exactly 1,000 unique symbols in 8 currencies (USD, EUR, GBp, JPY, CAD, CHF, AUD, HKD).
  The longest symbol has 9 characters, and every symbol passes the application's symbol pattern.
- **Distribution:** US 411, Eurozone 200 (DAX 34, FTSE MIB 33, CAC 40 32, IBEX 35 32, AEX 24, OMX
  Helsinki 25 25, BEL 20 20), UK 95, Japan 100, Canada 50, Hong Kong 50, Australia 49, Switzerland 45.
- **Deviations:**
  - UK: 5 closed-end investment trusts excluded.
  - Switzerland: two-class entries reduced to the registered share, and one Roche line kept.
  - Australia: the source lists 49.
  - The 11 missing symbols were filled from the S&P 500.
  - Other exclusions: 5 duplicate companies across Eurozone indices and 1 Hong Kong REIT unit trust.
- **Yahoo notation:**
  - US share classes take `-`, as in `BRK-B`.
  - UK: `BT-A.L`.
  - Eurozone home-exchange suffixes, plus `.L`, `.T`, `.TO`, `.SW`, `.AX` and `.HK`.
  - Hong Kong codes have 4 digits, as in `0005.HK`.
- **Nesting:** W50 ⊂ W100 ⊂ W200 ⊂ W500 ⊂ W1,000 are prefixes of one weighted interleave. Every prefix
  holds all 8 currencies in proportion, for example W50: US 21, Eurozone 10, Japan 5, UK 5, Canada 3,
  Hong Kong 2, Australia 2, Switzerland 2.
- **Verification status:**
  - Listing as a constituent is **source-verified** at retrieval time.
  - Yahoo symbol compatibility and quote availability are **NOT verified**, because no Yahoo request was
    made. One doubtful symbol is `ROP.SW`, as given by the source; Roche is commonly quoted as `ROG.SW`.
  - In B4 a missing quote is a **provider data gap**, not a failure.

**Final outbound budget (from the code: `YahooFinanceAdapter`, `yahoo-finance2` 4.0.2 `getCrumb`,
`FrankfurterAdapter`, `WatchlistQueryService`):**

**Quote requests:** the URL bound never binds (the largest request is 1,721 of 8,000 bytes), so the
200-symbol bound decides. That gives 1, 1, 1, 3 and 5 requests for W50–W1,000, 5 for the warm W1,000
and 5 for the allocation (it composes W1,000): **21**.

**Cookie and crumb:**
- A new client is created per request, and reuse across invocations is not assumed. Each composition's
  first request therefore runs the crumb flow.
- Without the EU consent flow: 2 requests (`finance.yahoo.com/quote/AAPL` with manual redirect, then
  `getcrumb`).
- With one consent cycle: 7 requests (initial, `guce` consent, `collectConsent` GET and POST,
  `copyConsent`, return page, `getcrumb`).
- The library allows up to 5 nested consent redirects. The theoretical maximum is 31 per composition;
  every call is bounded by the 5 s timeout and the 10 s deadline.

**Frankfurter:** one request per composition with non-USD currencies: **7** (≤ 8). The library does
not retry.

| Scenario | Yahoo total for the full sequence (7 compositions) | Within < 40? |
| --- | --- | --- |
| No consent flow | 21 + 7 × 2 = **35** | Yes |
| One consent cycle per composition | 21 + 7 × 7 = **70** | **No** |

The full sequence is therefore **not reliably within the budget**. **Staged replacement:**
- **Stage A:** W50 only. The Yahoo cost is 3 without consent or 8 with it (theoretical maximum 32).
- **Checkpoint:** the subrequest total of `watchlist-candidate` for the W50 window (Cloudflare AI). It is
  1 quote + 1 Frankfurter + the crumb cost: **4 means no consent, 9 means one consent cycle**. Any other
  value stops B4.
- **Stage B-full** (checkpoint 4): W100, W200, W500, W1,000, W1,000 warm and the allocation. That adds
  3 + 3 + 5 + 7 + 7 + 7 = 32, for a total of **35**.
- **Stage B-consent** (checkpoint 9): W200 and W1,000 only. That adds 8 + 12, for a total of **28**.
  The warm repetition and the allocation are skipped, because 28 + 12 = 40. They stay NOT VERIFIED and
  would need a separate budget.

**Other budgets:**
- Worker requests: 8 planned, plus possibly 1 browser favicon request: ≤ 9 of 10.
- KV: 17 reads of 20 (2 for B4-1, 1 for the list, 2 per composition), 1 write, 0 deletes, 0 lists. The
  two keys come from the local C19 record. The snippets run from `/robots.txt`, a static asset, so
  opening the page causes no Worker request and no KV read.
- Durable Objects: 0.

**Failure classes:**

| Class | Signal | Action |
| --- | --- | --- |
| Provider data gap | `200`, a stock without `price`, no warning | Counted, continue |
| Provider failure | `MARKET_DATA_UNAVAILABLE` or `FX_PROVIDER_UNAVAILABLE` warning, or a `503` | Stop |
| Platform resource failure | `exceededCpu`, `exception`, `canceled`, error 1102, `5xx` with any other code | Stop |

Nothing is repeated without diagnosis.

**Executable procedure** (final; snippets and prompts in the B4 execution message):
1. **B4-0:** agent checks, plus the baseline (Cloudflare AI).
2. **B4-0c:** the filtered stream: `wrangler tail watchlist-candidate --format json -c candidate-app.jsonc | python3 -I b4-tailfilter.py > tail-b4.jsonl`.
3. **B4-1:** 2 KV reads (identify S1 as in B3-0b; the read is the pre-write copy).
   - Build `{activeWatchlistId: "b4-w0", watchlists: [b4-w0 (empty), b4-w50, b4-w100, b4-w200,
     b4-w500, b4-w1000]}`, keeping any other top-level fields of the existing document.
   - Validate it locally, then write it with one `kv key put --path`.
4. **B4-2 Stage A** (Product Owner snippet): it checks the document through `/api/watchlists`, then
   composes W50.
5. **Checkpoint**, which selects B-full or B-consent.
6. **B4-3 Stage B** (Product Owner snippet).
7. **B4-4:** the readings. **Stop for B5.**

### 19.5 Stage A execution (2026-12-23; authorized: B4-0, B4-0c, B4-1, Stage A)

**Changes and checks:**
- **P6 change:** `ROP.SW` (SMI table) was replaced by **`RO.SW`**, the Roche bearer share in the SMIM
  table, in the same position (W50). Neither downloaded source mentions `ROG`. Yahoo compatibility is
  still unverified.
- **B4-0 (17:22):** clean code identity (equal to `c708d9f`); no override variables; app `d3f3928e` and
  store `98f72403` unchanged; Secrets as expected; tracing not configured.
- **Baseline (Cloudflare AI, 17:30):**
  - Workers 151; candidate subrequests 14 today (3 in the last hour).
  - KV 76 reads / 11 writes, all in the candidate namespace; production 0. That is +2 reads and +1 write
    since B3-11, exactly B4-1.
  - Durable Objects 66; Observability 234 events / 708,396 bytes; Cron Triggers 0 of 5.
  - 4 error-level entries today, times unknown; no `exceededCpu`.
- **B4-0c:** the filtered stream has run since 17:22.
- **B4-1 (17:22–17:24):**
  - 2 KV reads: document 1 is S1's (exactly one match). The original is kept locally for a controlled
    restore in a later phase.
  - The B4 document (six lists, W0 active, 15,024 bytes) was validated locally and written with
    **one** `kv key put` (17:24:25, rc 0).

**Stage A (Product Owner, from `/robots.txt`, 17:32:21–17:32:22):**

| Request | Status | Rows / priced / with currency | Warnings | CPU ms | Wall ms | Source |
| --- | --- | --- | --- | --- | --- | --- |
| `/favicon.ico` (browser) | 404 | — | — | 6 | 99 | stream and Workers Logs |
| `/api/watchlists` (document check) | 200 | 6 lists, W0 active | — | 18 | 58 | stream and Workers Logs |
| **`/api/watchlists/b4-w50`** | **200** | **50 / 50 / 50** (0 missing rows, 0 missing prices) | none | **40** | **870** (client 947) | stream and Workers Logs |

The stream reports outcome `ok`. Workers Logs exposes no invocation outcome field: severity `info`, no
error field.

**Checkpoint (Cloudflare AI, window 17:30:22–17:35:22):**
- **5 subrequests**, all `completed`, one per destination host:
  - **Yahoo 3** (cookie page, `getcrumb`, quote): **no consent flow for this client**;
  - Frankfurter 1;
  - the Zero Trust team domain 1 (Access signing keys, fetched once per isolate).
- 0 `market_data_provider_failure`, `market_data_request_skipped`, `market_data_incomplete` and FX
  failures; 0 `console.error`; no `exceededCpu`, exception or cancellation.

**Interpretation:**
- **CPU:** W50 used 40 ms CPU, above the documented Free 10 ms per HTTP request, and still completed
  without `exceededCpu`. This is one observation, not evidence of compliance or of a different enforced
  limit.
- **Consent:** one client without the consent flow does not show that later independent clients behave
  the same.

**Budget used so far:**
- Yahoo **3** (limit < 40, so 36 left); Frankfurter 1 of 8.
- Worker requests 3 of 10.
- KV about 5 of 20 reads, and 1 of 1 writes.
- Durable Objects 0.

**Acceptance (Product Owner, 2026-12-23):** Stage A is accepted.
- The 40 ms CPU against the documented 10 ms is recorded as an **unresolved platform-enforcement
  observation**, carried forward to SDI-07 and TASK-077. Stateless Worker limits and Durable Object
  limits are kept apart, and no CPU compliance is inferred.
- **Stage B1 authorization:** W200, then W1000 as separately gated steps. W1000 runs only if W200 passes
  and the remaining Yahoo budget covers W1000's worst-case count.
- Stage B2 (W500, warm W1000, allocation, W100) stays unauthorized.

### 19.6 Stage B1 execution (2026-12-23; W200 and W1000, each separately gated)

**Session note:** the Product Owner's Access session expired before W200, and they logged in again.
This is an observation only: the B2-4 session-expiry test stays deferred and was not performed. The
login passed through Access and the static `/robots.txt` page, without a Worker request.

**Gate:** W200 cost 3 Yahoo requests (cumulative 6, 33 left). That covered W1000's theoretical worst
case (about 32), so W1000 ran under the authorization's rule.

**Combined measurements** (log stream; CPU and wall time confirmed by Workers Logs, which has no
invocation outcome field; subrequests from Cloudflare AI per window):

| List | Time (UTC) | Status | Rows / missing rows | Priced / missing prices | Warnings | CPU ms | Wall ms (client) | Subrequests: Yahoo / Frankfurter / team domain |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| W50 | 17:32:21 | 200 | 50 / 0 | 50 / 0 | none | **40** | 870 (947) | 3 / 1 / 1 |
| W200 | 17:46:54 | 200 | 200 / 0 | 198 / 2 | none | **156** | 936 (1,110) | 3 / 1 / 1 |
| W1000 | 17:54:29 | 200 | 1,000 / 0 | 997 / 3 | none | **463** | 1,779 (1,955) | 7 / 1 / 1 |

**Observations:**
- No `exceededCpu`, exception or cancellation. No `market_data_provider_failure` or
  `market_data_request_skipped`, no FX failure and no `console.error`.
- `market_data_incomplete` (warn): 0, 2 and 4.
  - W200: `BIP-UN.TO` and `APAM.BR`, both `provider_quote_missing`.
  - W1000: 3 missing quotes and 1 further incomplete-data event, not itemized.
- **Requests:** the Yahoo counts match the implementation exactly: quote requests 1, 1 and 5 (200
  symbols each), plus a cookie page and `getcrumb` per composition. **No consent flow** occurred in 3
  independent clients. Yahoo accepted 200-symbol requests, the first request alone and then at most
  2 in flight, with no throttling in this one run per size.
- **CPU scaling (measured, not extrapolated):** 40 → 156 → 463 ms, about 0.8, 0.8 and 0.46 ms per
  symbol.
  - This is far above TASK-074's local figure of 25–35 ms per 1,000 stocks. That figure measured a
    narrower scope (library processing), so the two are **not comparable**.
  - Wall time stayed well under the 10 s deadline. Timeouts were not induced (TASK-074 tests cover
    them).
- **P6 findings (Yahoo compatibility, not failures):**
  - `BIP-UN.TO` is limited-partnership units; it arguably should have been excluded as a non-equity.
  - `APAM.BR` is taken as listed by BEL 20; Yahoo may quote only another listing.
  - The dataset was not changed, because no further KV writes are authorized.

**Budget used (cumulative B4):**

| Item | Used | Limit |
| --- | --- | --- |
| Yahoo | **13** (26 left) | < 40 |
| Frankfurter | 3 | 8 |
| Worker requests | 5, including 1 favicon | 10 |
| KV reads (2 per composition) | about 9 | 20 |
| KV writes | 1 | 1 |
| Durable Objects / tracing / Cron Triggers | 0 / off / 0 | — |

**Preliminary SDI-07 assessment (not a closure):**
- **Functionally verified on the candidate, one sample per size:**
  - a 1,000-stock composition with complete rows and 99.7 % priced;
  - the implemented batching and concurrency bounds, with request counts exactly as derived;
  - no consent flow and no provider throttling.
- **Unresolved: CPU-limit enforcement.** W1000 used 463 ms CPU, 46 times the documented Free 10 ms per
  HTTP request, and completed. One success per size does not show that the limit is not enforced. The
  supported 1,000-stock size therefore has **no assured headroom** on Free.
- **Not yet observed:** the warm W1000 repetition, the allocation path at 1,000, W500 and W100 (Stage
  B2, unauthorized); the crumb `console.error` path (no provider failure occurred); behaviour under
  repeated use or a consent flow.
- **Options for the final decision (to be proposed at the end of B4):**
  - accept the observed behaviour as an explicit operating risk;
  - reduce the supported size;
  - optimize composition CPU in a separate task;
  - a plan decision.

  This is kept separate from the Durable Object question in TASK-077.

B4 stops at the **Stage B2 approval gate**. R1's capacity risk and SDI-07 stay open.

### 19.7 Stage B1 acceptance and the Stage B2 budget assessment (2026-12-23)

**Product Owner:** Stage B1 is accepted.
- The provider data gaps are recorded, and the dataset is unchanged.
- The CPU of 40, 156 and 463 ms exceeds the documented Free 10 ms. Successful completion does not
  establish compliance.
- No capacity reduction and no plan change at this stage.
- **B2 order:** W1000 repeat, W1000 allocation, W500, W100. Every request is individually gated, with
  no retries and no KV writes. Allocation completeness, warnings and financial invariants are
  validated.
- TASK-078 (Valuation CPU profiling) is to be assessed after B4, without optimization now.

**Budget assessment before step 1 (agent).** Remaining Yahoo budget: 26 (13 used, limit < 40).

The theoretical maximum per composition comes from the library code:
- `yahoo-finance2` 4.0.2 allows consent redirects to depth 5, with at most 5 requests per level. That is
  30 requests before it gives up, or 27 + the quote requests on success.
- So: W1000 or allocation **32**, W500 **30**, W100 **30**.
- **No step can be bounded below 26.** Only time limits apply (5 s per call, 10 s per composition); no
  count limit can be enforced without a code change.

The realistic bounds are expected 7 / 7 / 5 / 3, or one consent cycle 12 / 12 / 10 / 8. Consent was
observed in 0 of 3 independent clients.

**B2 is therefore stopped before step 1**, pending a specific Product Owner budget decision
(options in the B2 decision message). No B2 request was made.

### 19.8 B4 disposition (Product Owner, 2026-12-23)

**B4 is stopped with the Stage A and B1 evidence (option 3). Stage B2 is not executed.** The filtered
log stream is stopped. It captured 5 events of metadata only, and a check found no cookie or crumb
text in it.

**Accepted (demonstrated functional scope):**
- the market-data integration on Cloudflare;
- the implemented batching (200 symbols per request, the first alone, then at most 2 in flight),
  with request counts exactly as derived;
- mixed-currency support (8 currencies);
- a successful 1,000-stock composition: all rows, 997 priced.

**SDI-07 is accepted for this demonstrated scope.**

**Unverified (recorded, not tested):**
- repeated W1000 composition;
- allocation at maximum size;
- consent-flow behaviour (not observed in 3 clients);
- sustained provider usage and throttling;
- the crumb `console.error` path.

**Residual risks (explicit, not resolved):**

| Risk | Evidence | Status |
| --- | --- | --- |
| Stateless Worker CPU on Free | 40 / 156 / 463 ms for W50 / W200 / W1000 against the documented 10 ms; no `exceededCpu`; enforcement unresolved | Accepted temporarily (§20.1) |
| Provider request volume and consent amplification | Expected 2 + quote requests per composition; up to 30–32 per composition theoretically with nested consent redirects; unbounded by count | Accepted temporarily |
| Provider scalability | One run per size; no repetition or rate test | Accepted temporarily |
| Provider data gaps | `BIP-UN.TO`, `APAM.BR` and others (0.3 % at W1000) | Shown as missing values, by design |

**Budget used in B4:**
- Yahoo 13 (< 40), Frankfurter 3 (≤ 8).
- Worker requests 5 (≤ 10).
- KV about 9 reads (≤ 20) and 1 write (1).
- Durable Objects 0; no tracing; no Cron Trigger.

**State:**
- S1's Watchlists document is still the B4 document, with W0 active, so ordinary page loads call no
  provider.
- The original document is kept locally for the restore in B5.

## 20. Revised release scope (Product Owner, 2026-12-23)

### 20.1 Decisions

The priority is releasing 4.0.0 for productive Research use by the single current user, with a
modest number of stocks and Research records. The Product Owner revises the earlier release-gate
decision:
- **Maximum-capacity Research recovery** (R1 residual) is **deferred until after 4.0.0**.
  [TASK-077](077-research-recovery-capacity-verification.md) moves to the post-release backlog.
- **TASK-078, Valuation CPU Profiling and Optimization**, is deferred until after release (not
  specified yet). It is an investigation, not a confirmed bottleneck. Hypotheses: provider library
  processing and validation, composition and view-model transformation, FX conversion, JSON
  serialization, authentication and JWKS retrieval.
- **Provider scalability experiments** are deferred.
- **Workers Free** stays the operating plan. Application capacity limits stay unchanged unless a real
  defect requires a change.
- This is an **explicit temporary acceptance** of the documented capacity and scalability risks
  (§18.8 level 2, §19.8) for the limited single-user context. It is **not** evidence that they are
  resolved.
- **Reassess them before expanding the user base or materially increasing data volumes.**
- B5–B7 are reduced to what a safe production deployment needs. Security, data-integrity and
  deployment safeguards stay.

### 20.2 Streamlined B5–B7 (proposed; each step needs approval)

**B5: backup, restore and deployment operations** (candidate only; Yahoo and Frankfurter 0):

| Step | Actor and action | Expected / stop |
| --- | --- | --- |
| B5-0 | Agent: checks as in B4-0; `kv key list --prefix "user:<S1>:"` (1 list) | S1's Watchlists key exists; no Target Price key (recorded as ABSENT) |
| B5-1 | Agent: **backup** as in the [Valuation procedure](../operations/recovery.md#backup-procedure-read-only): raw `kv key get` of S1's Watchlists key (1 read, bytes unchanged), plus a manifest (key name, size, SHA-256, ABSENT keys). Local files, mode 600 | Manifest complete |
| B5-2 | Agent: **restore** S1's pre-B4 original (kept from B4-1) with one `kv key put --path`. Then 1 `kv key get` and a SHA-256 comparison with the original | Byte-identical; otherwise **stop** |
| B5-3 | Product Owner: as S1, `/api/watchlists` (the original lists "Candidate S1" and "Candidate S1 2"; no provider call, as the lists are empty) and `GET /api/research/B1CA` (`200`, B3 data intact). As S2, `/api/watchlists` ("Candidate S2", unchanged) | As stated; S2 unaffected |
| B5-4 | Agent, **after TASK-075 and TASK-076 are merged**: an ordinary redeploy of the release-candidate code. `npm run build`; `wrangler deploy` of the store, then the app, each with its candidate configuration (the documented order). Checks: `secret list` names unchanged for both Workers; Cron Triggers 0 of 5; Research `200` as S1; no recovery or closure event in Workers Logs (the epoch is unchanged). The deployed check of TASK-076 is document `Cache-Control: no-store` with `/_app/immutable/*` still immutable | As stated; otherwise **stop**. No rollback test: the documented recovery freeze stays in force |

**B5 budget:**
- KV: 1 list, 2 reads, 1 write.
- Worker requests ≤ 15; Durable Objects ≤ 10.
- 2 versions; 0 provider requests.

**B6: observability and privacy** (one read-only Cloudflare AI inspection, no experiments):
- What candidate invocation logs record: URL with query, headers, client IP.
- The sampling and retention settings.
- A count of log entries containing a crumb parameter (content not shown; expected 0, since no provider
  failure occurred).
- The output is a recommendation for **O-LOG** for production (invocation logs and their
  retention), for the Product Owner's decision.

**B7: controlled candidate cleanup** (separate approval, after the production deployment has been
verified, so the candidate stays available until then). The exact destructive list:
- the app Worker, then the storage Worker (this deletes the synthetic Durable Object data);
- the candidate KV namespace;
- the candidate Access application and policy;
- the two synthetic Zero Trust users, freeing their seats.

Local secret files are already deleted. The case record, captures and P6 files are deleted after a
redacted summary. A read-only check (Cloudflare AI) then confirms production is untouched and Cron
Triggers are 0 of 5.

**Phase B status (when proposed):** B0–B4 were complete and B5–B7 stopped at the B5 approval gate.
Current state: §21.

## 21. Release scope decisions and B5 record (2026-12-23)

### 21.1 Product Owner decisions

**Release path:** the streamlined roadmap is approved
([ROADMAP](../ROADMAP.md#shortest-safe-path-to-400-approved-2026-12-23)).
- Deferred until after 4.0.0: TASK-057, TASK-065, TASK-077, TASK-078 and further provider scalability
  experiments.
- Production is deployed manually through the documented deployment procedure. Existing CI and security
  gates are unchanged.

**Residual-risk decisions:**

| Item | Decision |
| --- | --- |
| SDI-02 | The documented KV lost-update risk is accepted temporarily for the single-user context. Avoid concurrent mutations across tabs or devices |
| SDI-03 | The read-only legacy-symbol inventory is combined with the planned production backup (TASK-058). No migration if no non-canonical data exists; actual collisions are reported before any change |
| O-LOG | Existing logging retained for now; tracing stays disabled; the provider crumb logging is a deferred hardening item |
| Backup retention | At most 30 days, protected local storage, controlled deletion |
| UUID fixture provenance | Kept as an explicit confirmation item; its origin is not assumed |

All earlier accepted residual risks keep their single-user scope (§18.10, §19.8, §20.1).

**B5 authorization:** B5-0 to B5-3 on the candidate only.
- Keep the original and the pre-restore backup documents.
- Verify the restore byte for byte with SHA-256, and verify S1 and S2 isolation.
- The budgets of §20.2 apply.
- No Yahoo or Frankfurter requests and no production change.
- B5-4 follows after TASK-075 and TASK-076 are implemented, reviewed and merged.

### 21.2 B5 execution (B5-0 to B5-2, agent)

| Step | Time (UTC) | Result |
| --- | --- | --- |
| B5-0 | 19:31:37–19:31:47 | Checks passed: code identical to `c708d9f` (no non-documentation change); no override variables; app `d3f3928e` and store `98f72403` unchanged; store Secrets hold and epoch only (no plan); app Secrets `ACCESS_AUD` and `ACCESS_TEAM_DOMAIN`; no tracing configured. **1 KV list** with S1's prefix: exactly one key, the Watchlists document, without expiration. The Target Price key is **absent** (recorded as ABSENT) |
| B5-1 | 19:32:01–19:32:02 | **Backup** as in the [Valuation procedure](../operations/recovery.md#backup-procedure-read-only): **1 raw `kv key get`**. 15,024 bytes, parses as JSON, six lists (0 / 50 / 100 / 200 / 500 / 1,000 symbols, W0 active), byte-identical to the document written in B4-1. Manifest: key, size, SHA-256 and the ABSENT Target Price key. This is the pre-restore backup, the rollback of B5-2 |
| B5-2 | 19:32:09–19:33:27 | Restore source: S1's pre-B4 original, kept since B4-1 (239 bytes; the lists "Candidate S1" and "Candidate S1 2", both empty). **1 `kv key put --path`** at 19:32:10 (rc 0). Read back with **1 `kv key get`** 77 seconds later, after the documented propagation wait: **SHA-256 identical and byte-identical** |

**Kept locally** (operations folder outside the repository, mode 600 files in a mode 700 folder; never
in Git): the original, the pre-restore backup with its manifest, the read-back copy and the key list.
They are deleted under the 30-day retention rule (§21.1) or at B7, whichever comes first.

**Budget used:** KV 1 list, 2 reads, 1 write (as planned); Worker requests 0 and Durable Objects 0 so far;
Yahoo 0, Frankfurter 0; no deployment, Secret or configuration change; production untouched.

### 21.3 B5-3 (Product Owner, 2026-12-23)

One console snippet per user on the candidate (no provider call):

| User | Time (UTC) | Watchlists | Research |
| --- | --- | --- | --- |
| S1 | 20:25:26 | `200`; "Candidate S1" and "Candidate S1 2", active "Candidate S1" (the original document) | `B1CA`: detail `200`, reviews `200`, 1 review. `B3KA`: detail `200`, reviews `200`, 11 reviews, no further page. B3 data intact |
| S2 | 20:27:13 | `200`; "Candidate S2" only, active "Candidate S2" (unchanged) | Not requested |

**B5-0 to B5-3 passed.** The backup is complete and the restore is byte-exact. S1's Valuation
restore left Research intact, and S2 is isolated and unchanged.

**Budget used in B5 so far:**
- KV: 1 list, 2 reads, 1 write.
- About 6 Worker requests and 4 Durable Object requests (the snippets).
- Yahoo 0, Frankfurter 0; no deployment, Secret or configuration change; production untouched.

**Next, in order (§21.1):**
1. TASK-075 and TASK-076, separately, under the development and CI workflow.
2. B5-4 after both are merged, then the minimal B6.
3. TASK-058 preparation for the manual production deployment.
4. B7 only after production is verified and with a separate cleanup approval.

Phase B stops before B5-4.

## 22. B5-4, B6 and the TASK-058 gate (2026-12-24)

**Authorization (Product Owner, 2026-12-24).**
- Resume B5-4 and the streamlined B6 (§20.2), once TASK-075, TASK-076 and TASK-079 are accepted and
  merged with successful GitHub CI.
- Deploy the merged release-candidate code to the existing candidate within the §20.2 scope.
- Verify only the following:
  - the application version display;
  - the HTML `no-store` policy and immutable asset caching;
  - the existing CSP and security headers;
  - the accessibility Lighthouse recheck;
  - the Watchlist and Research smoke tests;
  - that Research generation and stored data are intact;
  - basic operational diagnostics.
- Not in scope: PITR experiments, provider scalability tests, capacity investigations and extensive
  browser compatibility testing.
- Accepted residual risks and deferred tasks are preserved.
- Review the remaining release decisions and prepare the TASK-058 procedure.
- No feature development, no production change and no candidate cleanup.
- **Stop at the TASK-058 production deployment approval gate.**

### 22.1 Preconditions

| Item | Evidence | Result |
| --- | --- | --- |
| TASK-075 merged | PR #33, CI run `51571142777` (head `4e7b50d`) success. An earlier run `51567847352` (`ac9d520`) failed and was followed by a test fix in the same PR. Post-merge `develop` run `51576494773` (`11ec1e1`) success | PASS |
| TASK-076 merged | PR #34, CI run `51580881370` (`b78ffcc`) success; post-merge `51582326563` (`d7ae1eb`) success | PASS |
| TASK-079 merged | PR #35, CI run `51586442458` (`3ea03d1`) success; post-merge `51588177328` (`1d76f62`) success | PASS |
| CodeQL | The `dynamic` runs next to each of the runs above succeeded (presumably CodeQL default setup; not inspected further) | Recorded |
| Candidate code | The working tree at `3ea03d1`, clean. Its tree is identical to `origin/develop` `1d76f62` (the CI-verified merge), so no Git state was changed | PASS |
| Toolchain | Node.js 26.8.1, Wrangler 4.172.1 (4.177.0 available, not upgraded) | Recorded |

CI evidence is public GitHub Actions metadata, read 2026-12-24.

### 22.2 B5-4 execution (agent, 2026-12-24)

Commands ran in the operations folder with the existing candidate configurations, an explicit `-c`
and `WRANGLER_SEND_METRICS=false`. No Secrets file, Secret change or configuration change was used.

| Step | Time (UTC) | Result |
| --- | --- | --- |
| Pre-checks | 13:13:43 | One account. Store `98f72403` and app `d3f3928e` unchanged since B5. Store Secrets: hold and epoch only, no plan. App Secrets: `ACCESS_AUD` and `ACCESS_TEAM_DOMAIN`. No override variable in the environment. Production KV ID in candidate files: 0 |
| Build | 13:14 | `npm run build` exit 0. The bundle contains the label `v3.2.1` (`package.json` stays `3.2.1` until TASK-058). The adapter's `_headers` keep `/_app/immutable/*` as `public, immutable, max-age=31536000` and other `/_app/*` as `no-cache` |
| Dry runs | 13:14 | App bindings: the candidate KV namespace, `RESEARCH_STORE` defined in `watchlist-candidate-research-store`, `ASSETS`, `"eu"`. Store: its own class only |
| Log streams | from about 13:14:20 | `wrangler tail` of both Workers through a local filter that keeps only time, outcome, CPU, wall time, path without query, status, event names and the fields `errorCategory`/`outcome`/`operation`/`reason`. Local files only. Both streams ended after Wrangler's five reconnection attempts failed ("Tail connection lost"; observed 15:30 UTC). They captured **0 events**, because no request had reached either Worker yet. The authenticated window is therefore covered by the B6 Workers Logs reading, unless the streams are restarted for A1–A8 |
| Store deploy | 13:14:46–13:14:56 | Exit 0, "No targets deployed", version **`72729ffb`** (100 %). `secret list`: hold and epoch, unchanged |
| App deploy | 13:15:12–13:15:31 | Exit 0, 10 new assets, startup 11 ms, version **`c0b1867e`** (100 %). `secret list`: the two Access Secrets, unchanged |
| Exposure probes | 13:16 | Unauthenticated `/`, `/api/watchlists` and an immutable asset: `302` to the Access login, `no-store`. Store `workers.dev` URL, store version URL `72729ffb-…`, app version URL `c0b1867e-…` and a nonexistent control: all `404` `error code: 1042` |
| Production (metadata only) | 13:17 | `watchlist`: latest deployment still 2026-11-26. `watchlist-research-store`: does not exist |

Wrangler listed no `schedule` trigger for either Worker, and the committed `triggers.crons: []` is
deployed. The account-wide Cron Trigger count is read in B6.

**Evidence for "generation intact":**
- The epoch Secret was not changed: there was no Secret change, and the last store change before
  B5-4 was the B3-10 plan deletion.
- Research is checked by content against B5-3: S1 `B1CA` has 1 review and `B3KA` 11; S2 `B1CB` 2.
- The store logs must show no `generation_renewed`, `research_store_recovery` or
  `research_store_failure` after 13:14:53 (the B6 reading; the local streams ended with 0 events).
- **Limitation:** no generation value was captured before the deployment, so equality of the
  generation itself across the deployment is not proven directly. The log evidence stands in for it.

### 22.3 Authenticated checks (Product Owner; results in §22.9)

Run S1 in Chrome (desktop) and S2 in a separate private window. Each snippet is a read-only console
snippet on the candidate origin, kept in the operations folder (`b54-snippet-s1.js`,
`b54-snippet-s2.js`). It makes no write and no provider request, because S1's and S2's lists are
empty. It prints only status codes, header values, booleans, counts and the synthetic list names.

| # | Check | Expected |
| --- | --- | --- |
| A1 | S1: Access login, page loads; footer visible on desktop and in DevTools mobile emulation (or a phone) | `v3.2.1`, readable, not overlapping controls |
| A2 | S1 snippet: document, `HEAD /`, HTML 404 page | `200`/`200`/`404`; `Cache-Control: no-store` on all three; CSP present, nonce, no `unsafe-inline` or `unsafe-eval`, `object-src 'none'`, `frame-ancestors 'none'`; `nosniff`, `strict-origin-when-cross-origin`, `DENY` |
| A3 | S1 snippet: immutable JS and CSS, `/_app/version.json` | `public, immutable, max-age=31536000` (JS, CSS); `no-cache` (`version.json`) |
| A4 | S1 snippet: `/api/watchlists`, active list, summaries, unknown API route | `200` with "Candidate S1" and "Candidate S1 2", active "Candidate S1", 0 stocks, 0 warnings; summaries `200` with 0 entries; unknown route `404`; `no-store` and `default-src 'none'` on API responses |
| A5 | S1 snippet: Research | `B1CA` assessed, 1 review; `B3KA` assessed, 11 reviews; one generation across all responses |
| A6 | S1 UI: switch the Watchlist tabs; open the delete confirmation and press **Cancel**; switch to the Research view and back | Nothing deleted; the dialog closes; 0 console errors, 0 CSP violations |
| A7 | S1 Lighthouse 13.x, mobile navigation, empty-Watchlist state (as in B2) | `aria-required-children`, `document-title` and `landmark-one-main` pass; report the four scores and any new accessibility audit failure |
| A8 | S2 snippet | Footer `v3.2.1`; "Candidate S2" only; `B1CB` assessed, 2 reviews; `B1CA` not assessed, 0 reviews (isolation) |

**Stop** on any of these:
- a missing `no-store` on a document;
- a changed asset policy;
- a missing or weakened CSP;
- a CSP violation or console error;
- Research `500` or *Research unavailable*;
- changed review counts;
- a cross-user result.

### 22.4 B6 — minimal observability and privacy inspection (Product Owner, Cloudflare AI; results in §22.9)

A single read-only inspection after A1–A8. Report aggregates only, with no log content, identifiers,
IP addresses or URLs with queries:

1. Do candidate invocation logs record the URL with its query string, request headers and the client
   IP, and are the sensitive headers redacted?
2. What are the sampling (`head_sampling_rate`) and retention settings, and the Observability ingestion
   for the day? Are traces enabled (expected: no)?
3. Count of candidate log entries since 2026-12-24 13:14 UTC whose URL or message contains a `crumb`
   parameter (expected 0).
4. Store events since 13:14:53 UTC: count of `generation_renewed`, `research_store_recovery` and
   `research_store_failure` (expected 0 each). App events: count of `research_persistence_failure`
   and `Cloudflare Access authentication is not configured` (expected 0 each).
5. Cron Triggers in the account (expected 0 of 5); versions `72729ffb` and `c0b1867e` active at 100 %.
6. Any `exceededCpu`, exception or `5xx` for either candidate Worker since 13:14 UTC.

Interpretation for O-LOG (decided 2026-12-23; nothing changes unless the Product Owner decides):
- **Expected:** invocation logs on with default sampling, 7-day retention, tracing off.
- **Recommendation for production:** keep that baseline for 4.0.0. The crumb-logging hardening stays
  deferred after release.
- **Revisit** if the reading shows unredacted sensitive headers or crumb entries.

### 22.5 Budget

§20.2 budgeted B5 with Worker requests ≤ 15 and Durable Objects ≤ 10. That was before the TASK-076
header check, the TASK-079 check and the Lighthouse recheck were added to B5-4, and B5-3 has already
used about 6 and 4.

**Revised budget for B5-4 and B6:**

| Resource | Budget |
| --- | --- |
| Worker requests | ≤ 40 (snippets about 14 for S1 and 5 for S2, page loads, Lighthouse) |
| Durable Objects | ≤ 15 |
| KV | ≤ 20 reads, 0 writes |
| Yahoo and Frankfurter | 0 |
| Versions | 2 (used) |

This is far below every Free daily allowance. It needs the Product Owner's confirmation together with
A1–A8.

**Used so far (agent):**
- 2 uploads;
- control-plane reads (`whoami`, `deployments list`, `secret list`);
- 7 unauthenticated probes, answered by Access or the edge before any Worker;
- 0 KV, 0 Durable Object and 0 provider requests.

### 22.6 Remaining mandatory release decisions (ROADMAP review, 2026-12-24)

| # | Item | State | Needed | Recommendation (not a decision) |
| --- | --- | --- | --- | --- |
| 1 | **TASK-058 specification** | Does not exist | Created and set `Ready` by the Product Owner (gate G0) | Base it on the [4.0.0 procedure](../operations/deployment.md#400-production-deployment-procedure-task-058) and the ROADMAP carry-forward row |
| 2 | **UUID-like fixture provenance (SDI-11)** | Open; the only open item of release gate 4. The value is in two unit-test fixtures and one task document; its origin is **not inferred** | An explicit Product Owner statement before G0 | (a) If it is a synthetic or placeholder value: confirm it and close. (b) If it is or was a real Access value (AUD, team or application identifier): it is a configuration identifier, not a credential (verification needs a signature), but CLAUDE.md forbids committing real Access values. Replace it in the fixtures in a small follow-up (no history rewrite), and record whether the value is still in use. (c) If the origin is unknown: accept it explicitly as a documented non-credential residual |
| 3 | **Production legacy-symbol inventory (SDI-03)** | Handling decided 2026-12-23: run with the production backup (procedure step 8); no migration if no non-canonical data; collisions reported before any change. TASK-071's residual-risk acceptance is still unrecorded | Confirm in advance what happens to non-canonical data **without** a collision, then record the SDI-03 residual acceptance from the result | Continue the deployment. 4.0.0 changes no key layout, so the behaviour equals 3.2.2. Record the finding and plan a controlled repair (TASK-071 option 3) after release. Stop only on a collision |
| 4 | **Version and release metadata** | `package.json` and the lock file say `3.2.1`; tag `3.2.2` exists; production probably runs 3.2.2 (inferred) | Product Owner choices: (i) set `4.0.0` in a version commit through the normal PR to `develop`; (ii) the release PR `develop` → `main` (the first run of the `main` CI triggers and the first merge into `main` under the ruleset); (iii) when to tag | Deploy the merged `main` commit. Tag `4.0.0` on that commit before deploying, so the deployed code is identifiable. Publish the GitHub release after production verification. Historical tags are not rewritten |
| 5 | **TASK-058 scope items** (ROADMAP row 058) | Full regression (CI), README screenshots, Mermaid rendering review, documentation consistency, in-place `ARCHITECTURE.md` update (gate 7) | Product Owner: which are required before the production deployment and which before the release record | The regression is the CI run of the release commit. Screenshots and the Mermaid review are documentation and do not change the deployed code, so they can complete before the GitHub release. The `ARCHITECTURE.md` update follows production verification (§8.3 is currently "implemented, not deployed") |
| 6 | **B5-4 and B6 acceptance** | **Accepted 2026-12-24** (§22.9) | — | — |

**Preserved, unchanged:**
- **Accepted residual risks** (temporary, single-user context; ROADMAP "Shortest safe path", item 4):
  - maximum-capacity Research recovery (TASK-077);
  - stateless Worker CPU above the documented Free limit;
  - provider request volume, consent amplification and scalability (SDI-07 residual);
  - the B2 deviations (§16.4);
  - undo, rollback, Secret rollback and accidental plan removal, all unverified;
  - the SDI-02 KV lost-update residual.
- **Documented limitations of the merged tasks:**
  - TASK-075: the Safari limitation, investigated in TASK-057;
  - TASK-076: framework responses that bypass the hook, and the back-forward cache;
  - TASK-079: the package version is not a build identifier.
- **Deferred after 4.0.0:** TASK-057, TASK-065, TASK-077, TASK-078, provider scalability, the B2-4
  session-expiry test and the crumb-logging hardening.

**No new blocker was found.** The production deployment additionally depends on items 1–6.

### 22.7 TASK-058 production deployment procedure

The final manual procedure for 4.0.0 is in the deployment guide:
[4.0.0 production deployment procedure (TASK-058)](../operations/deployment.md#400-production-deployment-procedure-task-058).
It updates the earlier checklist in place with the candidate evidence. It has gates G0–G4:
- G0: release readiness;
- G1: preparation and read-only checks;
- G2: quiescence, backup and the SDI-03 inventory;
- G3: deployment and verification;
- G4: release records, followed by the separately approved B7 cleanup.

Every production step is a Product Owner action.

### 22.8 State

*Superseded by §22.9 (2026-12-24).* At the time of writing, B5-4's agent part had passed, the
authenticated checks and B6 were pending, and Phase B had stopped at the TASK-058 gate.

### 22.9 B5-4 and B6 acceptance (Product Owner, 2026-12-24)

**B5-4 and B6 are accepted.** The deployed verification of TASK-075, TASK-076 and TASK-079 is accepted.

**Deployed verification (Product Owner, S1 and S2 on the candidate, app `c0b1867e`, store `72729ffb`):**

| Check | Result |
| --- | --- |
| Application version display (S1 and S2) | Passed |
| Document title and main landmark | Passed |
| HTML `no-store` policy | Passed |
| Immutable JavaScript and CSS caching | Passed |
| CSP and security headers | Passed |
| Watchlist data preservation | Passed |
| Research review counts | S1 `B1CA` 1, S1 `B3KA` 11, S2 `B1CB` 2: equal to B5-3 |
| User isolation | Passed |
| Delete confirmation and cancellation | Passed |
| Lighthouse | Performance 100, Accessibility 100, Best Practices 100, SEO 91. B2 scored Accessibility 89 with three findings, all now remediated |

**B6 evidence (Product Owner, Cloudflare AI):**
- Application Worker: 58 successful invocations.
- Storage Worker: 11 successful Durable Object RPC invocations.
- 0 recorded errors and 0 `exceededCpu` outcomes.
- Workers Logs and invocation logging enabled, sampling 100 %.
- Tracing and Logpush disabled.
- Cron Triggers: 0 of 5.
- No observed resource-limit violation and no paid-usage indication.

This confirms the O-LOG baseline (decided 2026-12-23). The recommendation for production is
unchanged: keep it for 4.0.0, with the crumb-logging hardening deferred after release.

**Recorded limitations:**
1. Counts of recovery, generation-renewal, provider and crumb log content are **unavailable, not zero**.
2. A direct comparison of the generation before and after the deployment is **unavailable**.
   "Generation intact" rests on:
   - no Secret or epoch change;
   - review counts equal to B5-3;
   - Research served without failure (0 errors).
3. Complete attribution of outbound subrequests is unavailable.
4. Log retention was not independently verified.
5. The usage-model labelling discrepancy seen in the dashboard does not establish actual charges.
6. **Budget deviation:** 58 application invocations against the approved 40 (§22.5). Accepted
   retrospectively as a documented deviation. It authorizes no further requests.

**Requirement state on the candidate** ([Research storage deployment requirements](../operations/deployment.md#research-storage-deployment-requirements)):

| Requirement | Evidence |
| --- | --- |
| 1 Initial provisioning | B1-C |
| 2 Secrets preserved | B5-4 (ordinary redeploy) |
| 3 Epoch never changed automatically | B5-4: no Secret change by the deployment. Log confirmation is unavailable (limitation 1) |
| 4 Recovery freeze | Observed as a procedure in B3 |
| 5 Private storage Worker | B1-C, B5-4 |
| 6 No permanent Cron Trigger | B5-4: 0 of 5 |
| 7 EU jurisdiction | Configuration and fail-closed factory; physical placement unverified |
| 8 Research available afterwards | B5-4 |

**Log streams:** stopped. Both had already ended on their own with 0 events (§22.2), and no stream
process remains. The local filter and snippet files stay in the operations folder until B7.

**Preserved:** every accepted residual risk and deferred task of §22.6.

**State:**
- **Phase B:** B0–B6 complete. Pending only **B7 candidate cleanup**, which follows a successful,
  verified production deployment and needs its own approval.
- **TASK-056:** stays `Ready` until B7.
- **Candidate:** still deployed behind Access, unchanged.
- **Production:** unchanged.

**Next:** TASK-058.
- The procedure is ready in the deployment guide, gates G0–G4.
- Still open for G0 (§22.6):
  - the TASK-058 specification;
  - the UUID fixture provenance (SDI-11);
  - the SDI-03 handling of non-canonical data without a collision;
  - the version, release PR and tag choices;
  - the TASK-058 scope split.
- **Stopped at the TASK-058 execution approval gate.**

## 23. B7 candidate cleanup procedure (prepared 2026-12-25)

**State:** executed 2026-12-25 (§23.5–23.7). As prepared: TASK-058 was accepted on 2026-12-25 (production verified),
so the precondition of §20.2 is met. Every destructive step needs **Approval D**, which lists the exact
resources below. Approval of one step is not approval of the next (§2).

### 23.1 Scope

| # | Resource | Kind | Destructive effect | Who |
| --- | --- | --- | --- | --- |
| 1 | `watchlist-candidate` | Application Worker | Its code, versions, `workers.dev` hostname and its two Secrets | Agent (Wrangler) |
| 2 | `watchlist-candidate-research-store` | Storage Worker with the `ResearchStore` Durable Object class | **Permanently deletes the synthetic Research data of S1 and S2** | Agent (Wrangler) |
| 3 | `watchlist-candidate-kv` | KV namespace (title) | Synthetic S1 and S2 Valuation documents | Agent (Wrangler, by namespace ID) |
| 4 | Candidate Access application and its candidate-only policy | Zero Trust | Access protection of the candidate hostname; no longer needed once 1 is gone | Product Owner (dashboard) |
| 5 | Synthetic users S1 and S2 | Zero Trust users and seats | Frees the two seats | Product Owner (dashboard) |
| 6 | `~/Developer/watchlist-operations` | Local folder (mode 700) | Candidate configurations, logs, tail captures, case record, synthetic datasets and backups | Agent, after the redacted summary (23.3, step 8) |

**Out of scope:**

- Never touched: every production resource (`watchlist`, `watchlist-research-store`, the KV namespace
  `watchlist-production`, the production Access application and policy, the account and team
  settings).
- **Not candidate artifacts:**
  - the production backup `~/watchlist-ops/case-058-20261224`: kept until 2027-01-23 (TASK-058 §23.3);
  - the release clone `~/watchlist-release-4.0.0`: part of the separate repository cleanup.

### 23.2 Safety rules

- Run every Wrangler command in an **empty temporary directory**, with no `wrangler.jsonc`, and
  always name the target explicitly. A bare `wrangler delete` or a `kv … --binding WATCHLIST_KV` in
  the repository would resolve the **production** configuration.
- Delete the KV namespace only with `--namespace-id`, never with `--binding`. First check that the ID
  belongs to the title `watchlist-candidate-kv` and differs from the production namespace ID in
  `wrangler.jsonc`.
- Never use `--force`. A dependency error means that something still binds the target.
- Delete the application before the storage Worker (§10).
- Write results to files. Print no identifiers, team domain or account values.

**Stop** (no further deletion; record and report) on any of these:

- a name, title or ID does not match;
- any production version, Secret name, binding or Access setting changes;
- a deletion error;
- a prompt for anything other than the named target;
- a candidate hostname still answering with anything but `1042` after cleanup.

### 23.3 Steps

**B7-0 — Read-only preflight (agent and Product Owner):**

1. `wrangler whoami`: the same single account.
2. `wrangler deployments list --name watchlist-candidate` and `--name
   watchlist-candidate-research-store`: both exist. Record the active version IDs.
3. `wrangler kv namespace list`: exactly `watchlist-production` and `watchlist-candidate-kv`. Record the
   candidate ID locally.
4. Production snapshot:
   - `watchlist` `fb57b7a1` and `watchlist-research-store` `6e11c34d`, each at 100 %;
   - Secret names unchanged;
   - production `/` returns `302` to Access, and the storage Worker returns `1042`.
5. Dashboard (Product Owner):
   - note the name of the candidate Access application, its policy and whether that policy is used
     by any other application. **Stop** if the production application uses it;
   - note the production Access application's policies and allowed identities, for comparison
     afterwards.

**B7-1 — Application Worker:** `wrangler delete watchlist-candidate --dry-run`, then
`wrangler delete watchlist-candidate`. If Wrangler asks for confirmation, check the name before
confirming. Verify that `deployments list --name watchlist-candidate` reports that the Worker does not
exist.

**B7-2 — Storage Worker:** `wrangler delete watchlist-candidate-research-store --dry-run`, then the
same without `--dry-run`. Verify that the Worker no longer exists. Dashboard (Product Owner): no
Durable Object namespace of the candidate store remains. **Stop** if Cloudflare refuses the deletion
because of the Durable Object class: report it, and do not improvise a `deleted_classes` migration.

**B7-3 — KV namespace:** `wrangler kv namespace delete --namespace-id <candidate ID from B7-0>`.
Verify that `kv namespace list` shows only `watchlist-production`.

**B7-4 — Access (Product Owner, Zero Trust dashboard):**

1. Delete the candidate Access application.
2. Delete its candidate-only policy, if it is a separate reusable policy that no other application
   uses.

**B7-5 — Synthetic users (Product Owner):**

1. Remove S1 and S2 from Zero Trust users (revoke their sessions and seats).
2. Confirm that the production identity is still listed and that the production Access application's
   policy is unchanged against B7-0.

**B7-6 — Final verification (read-only):**

- Production is identical to the B7-0 snapshot: versions, Secret names, `302` and `1042`.
- The candidate hostname, its short version hostnames and a nonexistent control name each return
  `1042`.
- Dashboard (Product Owner): Cron Triggers 0 of 5 account-wide.
- One authenticated production page load by the Product Owner (no further test).

**B7-7 — Local cleanup (agent):**

1. Write a redacted summary of the candidate case record into this record: dates, step results,
   resource counts; no identifiers, team domain, AUD, account subdomain or synthetic content.
2. Delete `~/Developer/watchlist-operations`. It holds only candidate and synthetic data, so an
   ordinary deletion is enough; the secure-destruction rule applies to real user backups.
3. Confirm that `~/watchlist-ops/case-058-20261224` (production backup) is untouched.

**B7-8 — Records:**

- Gate table and verdict of §10 for Phase B, plus the B7 result, in this record.
- ROADMAP rows 15 and 16, and `deployment.md` (the candidate no longer exists).
- `ARCHITECTURE.md` only if it names the candidate as existing (it does not today).
- TASK-056 is set to `Done` only after the Product Owner accepts B7.

### 23.4 Budget

Deletions only:

- 3 Wrangler deletions (2 Workers, 1 KV namespace);
- about 8 read-only Wrangler listings;
- about 10 unauthenticated `curl` requests;
- no KV reads or writes, Durable Object calls, provider requests, deployments or Secret changes.

**Rollback:** none. Every deletion is permanent and the candidate data is synthetic. Recreating the
candidate would need a new B1-C.

**Stopped at Approval D.** Nothing has been deleted.

### 23.5 B7 execution record (Approval D, 2026-12-25)

Approval D was granted by the Product Owner on 2026-12-25 for exactly the resources of §23.1. The
loss of the synthetic S1 and S2 data was explicitly accepted. Times are UTC.

The agent ran every Wrangler command from an empty directory under `/tmp`, after checking that
neither it nor any parent directory held a Wrangler configuration. Every target was named
explicitly. `--force` was never used.

| Step | Time | Result |
| --- | --- | --- |
| B7-0 preflight | 12:32:53 | Same single account. Candidate application `c0b1867e` and storage `72729ffb` active (the B5-4 versions). The candidate application bound only the candidate storage Worker and the candidate KV namespace (`"eu"`). KV: exactly `watchlist-production` and `watchlist-candidate-kv`; the candidate ID was unique for its title, differed from the production ID in `wrangler.jsonc` and matched the local candidate configuration. Production snapshot: `watchlist` `fb57b7a1` and `watchlist-research-store` `6e11c34d`, each at 100 %; Secret names unchanged; production `/` `302`, storage `1042` |
| B7-1 application | 12:33:34–12:33:39 | `wrangler delete watchlist-candidate`: dry run, then exit 0 ("Successfully deleted"). Wrangler confirmed non-interactively (fallback `yes`). Afterwards the Worker does not exist |
| B7-2 storage Worker | 12:33:45–12:33:51 | `wrangler delete watchlist-candidate-research-store`: dry run, then exit 0. Afterwards the Worker does not exist; the synthetic Research data is deleted. Wrangler warned that it could not check for Cloudflare Container applications (`Unauthorized`: the OAuth token has no containers scope). Not applicable: the candidate store configuration declared no containers |
| B7-3 KV namespace | 12:34:02–12:34:03 | The title was re-checked for the ID right before deletion, then `wrangler kv namespace delete --namespace-id <candidate ID>` ran with exit 0. Only `watchlist-production` remains |
| B7-6 verification (agent part) | after 12:34 | Production identical to B7-0: versions, Secret names and the application bindings (`RESEARCH_STORE` in `watchlist-research-store`, production KV, `ASSETS`, `"eu"`). Production `/` `302`, storage Worker `1042`. The candidate application, the candidate storage Worker, both candidate version hostnames and a nonexistent control name all return `1042` |

**Redacted summary of the candidate case record** (written before the local folder was deleted; no
identifiers, team domain, AUD, account subdomain or synthetic content):

- **Lifetime:** created 2026-12-22 12:41 (B1-C), deleted 2026-12-25 12:34.
- **Storage Worker:** 7 versions (B1-C upload; B3 hold, plan, epoch, restore, open and plan
  deletion; B5-4 redeploy).
- **Application:** 4 versions (B1-C upload, AUD Secret, `workers_dev` deployment; B5-4 redeploy).
- **Recovery epochs:** 2, the initial one and the B3 renewal. Both were only ever moving forward.
- **Temporary Cron Trigger:** one, during B3 (added, missing once, re-added, removed by the
  Product Owner on 2026-12-23).
- **KV writes on the candidate:** 2 (B4-1 test document, B5-2 restore). Production KV was never read
  or written by Phase B.
- **Every stop and decision** of the case record is already in §13–§22. The case record added no
  finding that is not recorded there.
- **Local folder before deletion:** 71 files (about 5 MB): candidate configurations, deploy and
  Secret-change logs, tail captures, filters and snippets, the synthetic P6 dataset, synthetic
  backups and the case record.
  - Checked before deletion (local, counts only): 0 files containing the production user identifier,
    0 containing the production KV ID, 0 matching a production backup hash, and no Secrets files.

**Product Owner part (dashboard, confirmed 2026-12-25):**

- B7-0 step 5: the candidate Access policy was not used by the production application.
- B7-4: the candidate Access application and its candidate-only policy were deleted.
- B7-5: the synthetic users S1 and S2 were removed and their seats freed. The production Access
  application, its policy and the production identity are unchanged.
- B7-2 check: no Durable Object namespace of the candidate store remains.
- B7-6: Cron Triggers 0 of 5; one authenticated production page load works.

**B7-7 local cleanup:** `~/Developer/watchlist-operations` was deleted at 12:34:59, after this
summary. Untouched:

- the production backup `~/watchlist-ops/case-058-20261224` (its SHA-256 manifest still verifies;
  kept until 2027-01-23);
- the release clone `~/watchlist-release-4.0.0` (`e111860`, clean);
- the Git tag `4.0.0` and the GitHub release.

**Resources used in B7:**

- 3 deletions (2 Workers, 1 KV namespace), plus 2 dry runs;
- 12 read-only Wrangler listings and views;
- 11 unauthenticated `curl` requests;
- 0 KV reads or writes, Durable Object calls, provider requests, deployments or Secret changes.

The budget of §23.4 estimated about 8 listings. The extra ones were the re-check of the KV title
right before deletion and the binding checks.

### 23.6 Phase B gate summary and verdict

| Step | Status | Evidence | Limitations |
| --- | --- | --- | --- |
| B0 Preparation | PASS | §13 | — |
| B1-R Read-only inventory | PASS | §14 | Dashboard readings by the Product Owner |
| B1-C Candidate creation | PASS | §15 | — |
| B2 Access and HTTP | PASS with limitations (conditionally accepted) | §16 | Follow-ups TASK-075 and TASK-076, both done and verified in B5-4 |
| B3 Research recovery | PASS for a small synthetic dataset | §18 | **R1 closed for the demonstrated size only**; maximum capacity NOT VERIFIED (TASK-077) |
| B4 Market-data scale | PARTIAL (stopped after Stages A and B1 by decision) | §19 | SDI-07 accepted for the demonstrated functional scope; Workers Free CPU enforcement unresolved (TASK-078); provider scalability deferred |
| B5 Valuation backup and restore, redeploy | PASS | §21, §22 | — |
| B6 Observability and privacy | PASS with limitations | §22.9 | Log-content counts and a direct generation comparison were unavailable |
| B7 Cleanup | PASS | §23.5 | Container check unavailable to Wrangler (not applicable) |
| Production (TASK-058) | PASS | TASK-058 §22–§23 | EU physical placement and billing NOT VERIFIED |

**Verdict: CONDITIONAL**, under the definition in §10. Every mandatory gate that was kept for 4.0.0
passed. The limitations above are explicit, temporarily accepted residual risks for the single-user
context (§20, TASK-058 §5.2). They are not resolved. Technical completion of the agreed Phase B
scope is reached, so TASK-056 is `Done`.

### 23.7 State

- Phase B: **complete**. The candidate environment no longer exists. Production is unchanged by B7.
- Next: the post-release repository cleanup, after separate approval. Deferred: TASK-057, TASK-065,
  TASK-077, TASK-078 (ROADMAP).
