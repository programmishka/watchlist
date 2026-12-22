# Backup and recovery

Operator runbook for restoring user data. It covers the two stores separately because they recover
differently:

| Data | Store | Native backup | Native restore | State of this runbook |
| --- | --- | --- | --- | --- |
| Watchlists and Target Prices (Valuation) | Workers KV, two JSON values per user ([ARCHITECTURE.md §8.1](../../ARCHITECTURE.md#81-model)) | Wrangler `kv key get` / `kv bulk get` | Wrangler `kv key put --path` | **Validated locally with synthetic data** (TASK-056); never run against production |
| Research reviews | One SQLite-backed Durable Object per user in the private Worker `watchlist-research-store` ([ARCHITECTURE.md §8.3](../../ARCHITECTURE.md#83-research-storage-and-api-implemented-not-deployed)) | Documented `cf durable-objects export` (untested) | Point-in-time recovery API, **callable only from code inside the object** | **Implemented locally, not demonstrated on Cloudflare** (recovery gate, [Research](#research)); no production restore until R1 is resolved |

Rules that apply to every procedure here:

- **Authorization.** Every production read, export, write, restore or deletion is a separate,
  explicit Product Owner action with a recorded scope (user, document or object, reason). Approval of
  one step is not approval of the next. Agents never run these steps.
- **Never experiment on production data.** Rehearse with synthetic data locally first; production
  restores are for real incidents only.
- **One user at a time.** There is no bulk restore. Other users' data is never touched.
- **No exactly-once promise.** A restore returns data to an earlier state; work acknowledged after
  that state is lost and must be re-entered by the user.
- **Private data.** Backups contain user identifiers (inside key names), Watchlist names, symbols,
  Target Prices and review text. They never go into the repository, chat, tickets, CI artifacts or
  synced folders.

## Incident checklist (both stores)

1. **Identify.** What is wrong (lost, corrupted or unexpected data), for which user, since when,
   which store. Use Workers Logs ([diagnostics](diagnostics.md)): `PERSISTENCE_ERROR` responses,
   `research_persistence_failure`, `research_store_failure` (`corrupt_data`, `unsupported_schema`,
   or a closed recovery gate such as `configuration_invalid`).
   A corrupt KV document answers `500 PERSISTENCE_ERROR` for that user only and is never repaired
   automatically.
2. **Decide whether to restore at all.** A restore discards every change after the restore point.
   If the user can re-enter a few values, that is usually safer than a restore.
3. **Record the decision**: user (by an internal label, not the identifier), store, restore point,
   expected loss, approver, time (UTC).
4. **Quiesce writes** for that user (below), take a **pre-restore backup**, restore, verify, reopen.
5. **Inform the user** what was restored and which later changes they must re-enter.
6. **Delete backup copies** when the retention period ends (below).

---

## Valuation (KV) backup and restore

### What is backed up

Exactly two keys per user, with their stored bytes unchanged:

```text
user:<userId>:watchlists      { "activeWatchlistId": …, "watchlists": [ { id, name, symbols } ] }
user:<userId>:target-prices   { "<SYMBOL>": <number>, … }
```

A backup keeps the exact key, the exact value bytes (including legacy non-canonical symbols and
keys, retained Target Prices of removed stocks, the active selection and documents above the current
limits) and, separately, whether each key was **absent**. Nothing is parsed, normalized, truncated or
re-serialized. `<userId>` is the verified Access `sub`, exactly as issued; the backup is useless and
harmful for any other identity.

### Properties and limits (read before acting)

- **No snapshot.** KV has no transaction across the two keys and no compare-and-swap. A backup is two
  independent reads; a restore is two independent writes. Neither is atomic.
- **Eventual consistency.** KV propagates writes across locations eventually (Cloudflare documents up
  to about 60 seconds or longer). A read in one location can briefly return the previous value after a
  write elsewhere, so a backup taken right after a change may miss it, and the application may briefly
  show pre-restore data after a restore.
- **Lost updates.** Any application write after the backup point is overwritten by the restore
  (last writer wins, [ARCHITECTURE.md §8.2](../../ARCHITECTURE.md#82-consistency-and-concurrency)).
  This is why writes must be quiesced.
- **Quota.** On Workers Free, KV allows 1,000 key writes, 1,000 deletes and 1,000 list requests per
  day per account (separate allowances, reset 00:00 UTC; an exhausted type fails with an error). A
  restore costs one write per restored key and one delete per key restored as absent.
- **Account-wide inventory is sensitive.** Listing keys (`kv key list`) shows every user's identifier.
  Use `--prefix "user:<userId>:"` for the one affected user, never an unfiltered listing.

### Quiescing writes

The application has no maintenance mode for Valuation. Options, in order of preference:

1. **The affected user stops using the application** (closes every tab and device) until the restore
   is verified. For a single-user installation this is the owner.
2. If that cannot be ensured: temporarily remove the user from the Access policy. This is a change to
   Cloudflare Access settings and needs its own explicit approval; revert it afterwards.

Then wait at least 60 seconds so earlier writes have propagated before taking the backup.

### Secure working location

- Use a temporary directory **outside** the repository and outside iCloud, Dropbox or other synced
  folders (the repository checkout lives under `~/Documents`, which may be synced), for example an
  encrypted disk image mounted only for the procedure.
- Create it with owner-only permissions (`umask 077`, `chmod 700`).
- Name files by an internal label (`case-…`), never by the user identifier.
- Keep the user identifier out of shell history: put it in a file read by the commands below, or use
  your shell's ignore-leading-space history option.

### Backup procedure (read-only)

Run from the repository root (Wrangler resolves the `WATCHLIST_KV` binding from `wrangler.jsonc`).
`USER_ID` is read from a protected file; `DIR` is the secure working location.

```sh
umask 077
USER_ID="$(cat "$DIR/user-id")"        # the verified sub; never typed into chat or history
# 1. Which of the two keys exist (exact names; authoritative for absence)
npx wrangler kv key list --binding WATCHLIST_KV --remote --prefix "user:$USER_ID:" > "$DIR/keys.json"
# 2. Raw bytes of each key that exists (no --text: bytes are written unchanged)
npx wrangler kv key get "user:$USER_ID:watchlists"    --binding WATCHLIST_KV --remote > "$DIR/watchlists.bin"
npx wrangler kv key get "user:$USER_ID:target-prices" --binding WATCHLIST_KV --remote > "$DIR/target-prices.bin"
# 3. Manifest
shasum -a 256 "$DIR"/*.bin > "$DIR/manifest.sha256"
```

**Critical:** `wrangler kv key get` for a **missing** key exits with status `0` and writes the text
`Value not found` to standard output (observed with Wrangler 4.172.1). A backup file is therefore
valid only for a key that `keys.json` lists. For a key not listed, delete its `.bin` file and record
the key as **absent** in the case record. Never restore a `Value not found` file.

Alternative: `wrangler kv bulk get <keys-file>` (open beta) returns a JSON object whose `value` is the
exact string for present keys and `null` for absent ones; it gave byte-identical values locally.

**Validate the backup** (local, read-only): each present file parses as JSON (`node -e
'JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"))' FILE`), and the aggregate counts
(Watchlists, symbols per list, Target Price entries) look plausible. A file that does **not** parse is
still a faithful copy of what is stored: keep it, record it as malformed and decide explicitly whether
it is the document to restore. Never "fix" a backup by re-serializing it.

### Restore procedure (writes; needs explicit approval)

Preconditions: writes are quiesced, a **pre-restore backup** of the current state was taken with the
procedure above (it is the rollback of the restore), and the files to restore match the manifest.

```sh
shasum -a 256 -c "$DIR/backup/manifest.sha256"     # stop if anything differs
npx wrangler kv key put "user:$USER_ID:watchlists"    --path "$DIR/backup/watchlists.bin"    --binding WATCHLIST_KV --remote
npx wrangler kv key put "user:$USER_ID:target-prices" --path "$DIR/backup/target-prices.bin" --binding WATCHLIST_KV --remote
# For a key recorded as ABSENT in the backup (exact absence, not an empty document):
#   npx wrangler kv key delete "user:$USER_ID:<watchlists|target-prices>" --binding WATCHLIST_KV --remote
```

Restore only the document(s) that need restoring; the two documents have no cross-document invariant
(Target Prices belong to user and symbol, not to a Watchlist).

**Verify** after at least 60 seconds: `kv key get` of each restored key into a temporary file and
compare its SHA-256 with the manifest; a deleted key no longer appears in `kv key list --prefix`.
Then the user loads the application and checks Watchlists, the active selection and some Target
Prices. Only then reopen use.

**Partial failure.** Each `put` is independent: if one fails, the other may already be written and the
user's data is mixed (observed locally: Watchlists restored, Target Prices still missing). Keep
writes quiesced, fix the cause and repeat the failed `put`; a `put` of the same file is idempotent.
To abandon the restore, put the **pre-restore** backup back the same way. Do not reopen use while
the two documents come from different restore points unless that was decided explicitly.

### Retention and deletion of backup copies

- Proposed default (Product Owner to confirm): keep the pre-restore and restore files only until the
  user has confirmed the result, at most 30 days, then delete them.
- Delete by destroying the encrypted container (deleting single files on an SSD does not guarantee
  that the data is unrecoverable).
- Never copy backups into the repository, the task records or a CI artifact. Record only the case
  label, the SHA-256 values and aggregate counts.

### Local rehearsal (synthetic, no Cloudflare account)

The same commands work with `--local --persist-to <temporary directory>` instead of `--remote`, which
uses an isolated local KV store and never touches `.wrangler/state`. TASK-056 validated the procedure
this way with synthetic users (byte-exact round trip of an over-limit legacy-shaped Watchlists
document with a lowercase symbol and non-ASCII names, a 5,002-entry Target Price document, a
malformed value, a missing key, a partial restore and its idempotent repetition, and an untouched
second user).

---

## Research

> **State.** The recovery gate ([ADR-017](../decisions/ADR-017-research-recovery-gate.md)) is
> **implemented and verified locally with a simulated restore** (TASK-073 Phase B). It is **not
> deployed**, and Cloudflare's restore, restart and time lookup have **not** been demonstrated with it
> (R1 stays open; TASK-056 Phase B). **Do not attempt a production Research restore** until the
> candidate-environment demonstration has passed.

### How it works

Cloudflare's point-in-time recovery for Durable Object SQLite runs only inside the object
(`getCurrentBookmark`, `getBookmarkForTime`, `onNextSessionRestoreBookmark`, then `ctx.abort()`); there
is no dashboard, Wrangler or REST restore. The storage Worker therefore evaluates a gate at **every
object start**, driven only by three storage-Worker Secrets. Each Secret change deploys a new version,
which restarts the objects; a temporary Cron Trigger (or the user's own request) starts the target. No
RPC method, HTTP route or extra Worker exists for this.

| Secret | Normal value | During a recovery |
| --- | --- | --- |
| `RESEARCH_STORE_HOLD` | `off` | `on`: **all** Research closed (Valuation unaffected) |
| `RESEARCH_STORE_RECOVERY_EPOCH` | the last epoch, for example `E-20261220T1345Z` | bumped once to a new, later value |
| `RESEARCH_STORE_RECOVERY_PLAN` | absent | `{"plan":"<label>","target":"<sub>","phase":"…"}` |

Missing or malformed values close every Research object and write nothing. A restored database always
carries an older epoch, so its first start renews the generation **before** anything is served, even if
the plan was deleted by accident; the hold keeps it closed until the operator reopens it. Outcomes are
logged as `research_store_recovery` ([diagnostics](diagnostics.md#health-signals-and-troubleshooting)).

**Global effects.** While the hold is `on`, every user sees *Research unavailable*. Each epoch bump
renews **every** user's generation at that object's next start: every Research client reloads once, and
a save whose outcome is unknown at that moment must be checked by the user. Acknowledged data is
unaffected. The first deployment of the gate has the same one-time effect.

### Mandatory safeguards

1. One recovery at a time, from the checklist; the plan, the epoch values and the case record are kept
   in the secure working location, never in the repository, chat or tickets.
2. **Freeze storage-Worker deployments and rollbacks** from step 3 to step 11. A rollback to a version
   without the gate, or a reverted epoch, would skip the renewal in the restored object (other objects
   then close with `epoch_reverted`). Whether a rollback restores earlier Secret values is undocumented.
3. **Never reuse or revert an epoch value**; use the current UTC time, later than every earlier value.
4. Release the hold **only after `completed`** (or `cancelled`) was logged for the plan; releasing it
   earlier opens a restored object without validation.
5. Delete the plan last. A missing expected outcome means: stop and investigate, hold still `on`.

### Procedure (not yet demonstrated on Cloudflare)

Every Secret is written from a protected file through standard input, never as a command-line argument:
`npx wrangler secret put <NAME> -c src/research-store/wrangler.jsonc < <file>`. Each step is a separate
approved action and waits for its logged outcome.

1. **Identify and approve**: the user (internal label; the Access `sub` goes only into the plan), the
   incident time, the restore time (within the last 30 days) and the expected loss (everything after the
   restore point).
2. **Export** the object as a forensic copy, if approved (`cf durable-objects export`, untested; the file
   is private data, handled like a KV backup).
3. **Hold on** (`RESEARCH_STORE_HOLD` = `on`). Add a temporary Cron Trigger `* * * * *` to
   `watchlist-research-store` (dashboard → the Worker → Settings → Triggers). Cloudflare documents that
   Cron Trigger changes take up to 15 minutes to propagate and that invocations can be missed meanwhile;
   allow for that before expecting a wake. The Free plan allows 5 Cron Triggers per account.
4. **Quiesce**: plan with `"phase":"quiesce"`. Expect `quiesced` with the quiesce bookmark, the epoch
   and aggregate counts (`revision`, `symbols`, `reviews`); confirm they fit the intended user.
   `target_empty` means a wrong identity: nothing was written; fix the plan.
5. **Bump the epoch** to a new, later value. Expect `generation_renewed` from objects as they start.
6. **Restore**: plan with `"phase":"restore"` and `"restoreAt":"<UTC time>"` (or `"restoreBookmark"`).
   Expect `restore_armed` with the target and **undo** bookmarks (record both); the object restarts.
   Refusals: `epoch_not_bumped`, `restore_point_not_before_quiesce`, `restore_point_out_of_range`,
   `restore_point_unavailable`, `arm_failed` (nothing armed).
7. **Wait for `restored`** with `problems: 0` and the expected counts. A repeated start logs `restored`
   again without restoring or renewing twice.
8. **Open**: plan with `"phase":"open"`. Expect `completed`. `validation_failed` keeps the object closed
   and repairs nothing (investigate, or undo).
9. **Hold off.** Every user is served again.
10. **Verify** as the user (or ask them): restored reviews present, a stale tab is refused and reloads.
    Inform the user which reviews they must re-enter.
11. **Delete the plan Secret and the Cron Trigger.** Remove the plan with
    `npx wrangler secret delete RESEARCH_STORE_RECOVERY_PLAN -c src/research-store/wrangler.jsonc`; never
    set it to an empty value, which is malformed and closes every Research object. The next ordinary
    deployment also removes any cron (`triggers.crons: []`).

**Accidental removal of the plan** at any point leaves Research closed by the hold. Restore the plan
with the **same label** and the current phase: after a restore, `"phase":"restore"` recognizes the
restored state (`restored`) and continues. An object with a recovery marker but no matching plan logs
`marker_without_plan` and stays closed even after the hold is released.

**Cancel** (`"phase":"cancel"`) reopens a quiesced object that was not restored (`cancelled`). Once a
restore is armed it cannot be cancelled: the next start applies it, and `cancel` is then refused
(`cancel_refused`, closed); continue with `restore` and `open`. A finished plan label cannot run again
(`plan_already_finished`); use a new label.

**Undo.** A new plan (new label) restoring to the recorded undo bookmark with `"restoreBookmark"`,
through the same steps. Undo was never tested.

What clients experience afterwards (verified locally): every response carries the new generation, so
the Research client discards cached summaries, details, history and pending retry intents and reloads
(bounded to three automatic reloads). A pre-restore edit, append precondition or history cursor is
refused (`RESEARCH_CONFLICT`), never matched against reused revision numbers. A review acknowledged
after the restore point is **gone**: its retry key is forgotten, the client's frozen retry is refused
because of the old generation, and the user must re-enter it after reloading.

**Objectives.** Recovery point and recovery time objectives are **unknown**: nothing was measured
remotely, time-based bookmark lookup failed in TASK-048b and is unverified since, and no bookmark of a
production object is recorded (bookmark logging, D4, is deferred until that check).

**Never** delete the storage Worker, its Durable Object class or an object to "reset" data, restore
in bulk, restore from a client request or add a recovery endpoint to the application.
