# Backup and recovery

Operator runbook for restoring user data. It covers the two stores separately because they recover
differently:

| Data | Store | Native backup | Native restore | State of this runbook |
| --- | --- | --- | --- | --- |
| Watchlists and Target Prices (Valuation) | Workers KV, two JSON values per user ([ARCHITECTURE.md §8.1](../../ARCHITECTURE.md#81-model)) | Wrangler `kv key get` / `kv bulk get` | Wrangler `kv key put --path` | **Validated locally with synthetic data** (TASK-056); never run against production |
| Research reviews | One SQLite-backed Durable Object per user in the private Worker `watchlist-research-store` ([ARCHITECTURE.md §8.3](../../ARCHITECTURE.md#83-research-storage-and-api-implemented-not-deployed)) | Documented `cf durable-objects export` (untested) | Point-in-time recovery API, **callable only from code inside the object** | **Blocked:** the deployed code cannot restore an object or renew its generation (see [Research](#research-blocked)) |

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
   `research_persistence_failure`, `research_store_failure` (`corrupt_data`, `unsupported_schema`).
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

## Research (blocked)

### Why it is blocked

The two operations a Research recovery needs both run **only inside** the user's Durable Object:

1. **Point-in-time restore.** Cloudflare's PITR API (`ctx.storage.getCurrentBookmark()`,
   `getBookmarkForTime()`, `onNextSessionRestoreBookmark()`, followed by `ctx.abort()`) is available
   only to the object's own code. Cloudflare documents no dashboard, Wrangler or REST restore for
   Durable Object SQLite (D1 Time Travel is a different product and does not apply).
2. **Generation renewal** ([ADR-015](../decisions/ADR-015-research-revision-and-idempotency.md#recovery)).
   `renewGeneration` (`src/research-store/generation.ts`) is a plain internal function. By design it
   is not an RPC method and no HTTP route reaches it, and nothing calls it.

The deployed storage Worker exposes exactly the five data operations
([ARCHITECTURE.md §8.3](../../ARCHITECTURE.md#83-research-storage-and-api-implemented-not-deployed)).
**No supported mechanism exists to restore an object, renew its generation, or close a single
object for maintenance without deploying new code.** A restore without renewal is unsafe: revisions
move backwards and are reused, so a stale client edit could overwrite different content (reproduced
by `tests/integration/recovery.test.ts`).

Until a correction is approved and implemented, **do not attempt a production Research restore**.
Additional unresolved inputs: time-based bookmarks failed with "This database has no history" in the
TASK-048b experiment; undo-restore and the documented 30-day window were never tested; no bookmark
of a production object is recorded anywhere.

### Proposed correction (not approved; needs a separate Product Owner decision)

The options and the recommendation are in the
[TASK-056 record](../tasks/056-operational-readiness-and-recovery.md#research-recovery-blocker-r1). In
short: either add a narrowly scoped, configuration-driven maintenance path inside the storage Worker
(no RPC method, no HTTP route) that can quiesce one object, arm a restore and renew the generation
once, or explicitly accept that Research has no point-in-time recovery for 4.0.0.

### Procedure once a mechanism exists (target; not executable today)

1. **Identify** the user and the object (`jurisdiction("eu").idFromName(sub)`), the incident time
   and the last known-good point. Record the decision as above.
2. **Quiesce that object**: every RPC to it fails, so the user sees *Research unavailable*
   (`500 PERSISTENCE_ERROR`) while Valuation keeps working; other objects are unaffected.
3. **Export** the object's database as a forensic copy, if approved
   (`cf durable-objects export`, untested; the file is private data, handled like a KV backup).
4. **Select the restore point**: a bookmark (preferred) or a time-based bookmark (unverified).
   Record the **undo bookmark** returned by arming the restore.
5. **Restore and restart** the object (arm the bookmark, `ctx.abort()`).
6. **Renew the generation** before any read or write is admitted. Renewal happens inside the
   restored database, after the restore, so it cannot be rolled back by it.
7. **Verify** before reopening: schema version readable, `store_state` present, summary counters and
   review counts consistent (the integrity checks of `src/research-store/integrity.ts` describe what
   to compare), the generation differs from every pre-restore value, and other users' objects are
   unchanged.
8. **Reopen** the object.

What clients experience afterwards (implemented, verified locally): every response carries the new
generation, so the Research client discards cached summaries, details, history and pending retry
intents and reloads (bounded to three automatic reloads). A pre-restore edit, append precondition or
history cursor is refused (`RESEARCH_CONFLICT`), never matched against reused revision numbers. A
review acknowledged after the restore point is **gone**: its retry key is forgotten, the client's
frozen retry is refused because of the old generation, and the user must re-enter it after reloading.

**Undo.** Arming the recorded undo bookmark (with the same quiesce, restart, renew and verify steps)
returns the object to its pre-restore state. Undo was never tested.

**Objectives.** Recovery point and recovery time objectives are **unknown**: nothing was measured, no
bookmark of production objects is recorded, and time-based bookmark lookup is unverified.

**Never** delete the storage Worker, its Durable Object class or an object to "reset" data, restore
in bulk, restore from a client request or add a recovery endpoint to the application.
