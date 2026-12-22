# TASK-056 Phase B — Remote Operational Verification

**Status:** Ready for B0 only  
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
| R3 plan, usage, billing, crons | PENDING (Product Owner) | Not readable with the agent's tooling (no usage command; no Access or billing scope); dashboard steps in §14.4 |
| R4 Access | PENDING (Product Owner) | As R3; dashboard steps in §14.4 |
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
