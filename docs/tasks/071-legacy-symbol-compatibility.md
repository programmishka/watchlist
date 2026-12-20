# TASK-071 – Legacy Symbol Compatibility

**Status:** Ready  
**Related finding:** SDI-03 (TASK-055)  
**Prerequisites:** TASK-068, TASK-069 and TASK-070; verify their actual acceptance status without inferring approval.  
**Next task:** TASK-072, subject to Product Owner release.

## 1. Objective

Determine whether historical non-canonical stock symbols can cause Target Price mutations to report success without changing the intended stored value or displayed row. Establish the smallest justified remediation before release 4.0.0. This task starts as an analysis; implementation requires explicit Product Owner approval after Phase A.

TASK-054 deliberately preserved exact-match removal of legacy Watchlist symbols. TASK-068 introduced Target Price deletion using the canonical save-symbol grammar. TASK-055 reported that historical lowercase keys may therefore be inaccessible through the current Target Price mutation path. Production occurrence is unknown.

## 2. Phase A – Repository analysis

Inspect the current source, audit evidence and relevant task records. Trace symbol identity from Watchlist membership through provider resolution, Target Price lookup, save and clear, DTO composition, workspace updates and allocation. Identify exactly where trimming, uppercasing and grammar validation occur. Verify whether stored symbols and Target Price keys use identical identity semantics. Check whether Research uses independent canonical identities; do not modify Research.

Distinguish confirmed defects from hypothetical legacy data. Do not infer the existence or absence of production records from fixtures or provider behaviour.

## 3. Controlled synthetic experiments

Use existing in-memory repositories and test patterns. Reproduce the audit finding with synthetic data and record response, persisted state and composed view before and after each operation. Cover:

- Canonical symbol and canonical Target Price key.
- Lowercase Watchlist symbol and lowercase Target Price key.
- Canonical membership with lowercase price key, and the reverse.
- Both lowercase and uppercase keys with equal and different prices.
- Historical symbols outside the current grammar, including whitespace or length issues where relevant to actual storage rules.
- Retained prices for symbols no longer in any Watchlist.
- Multiple Watchlists sharing a symbol and separate authenticated users.
- Save, clear, stock removal, read/composition, distance and allocation behaviour.
- Capacity accounting at 5,000 entries and legacy over-limit documents, if affected.

Do not invent a canonical mapping for ambiguous symbols. Demonstrate whether a successful response can target the wrong key or leave the intended value unchanged. Keep temporary experiments outside the repository or remove them after verification. No permanent test infrastructure is required in Phase A.

## 4. Production inventory – Product Owner only

Provide a short read-only inspection procedure using the existing Cloudflare dashboard. Identify the relevant document layouts from the repository, without requesting actual user IDs, prices, credentials or full document contents. The Product Owner may report only aggregate counts: non-canonical membership symbols, non-canonical price keys, canonicalization collisions, and unmatched or retained keys. Distinguish retained prices (legitimate by design) from inconsistent keys.

Do not access production KV, run remote Wrangler commands, export data, or create a production inventory script. Do not claim that a single user's inspection proves absence across all users. If inventory is unavailable, record that uncertainty and present options rather than blocking analysis indefinitely.

## 5. Decision gate

Report the following options with evidence, scope, risks and expected maintenance cost:

| Option | Conditions |
|---|---|
| No code or data change | No relevant legacy data identified within the inspected scope; residual compatibility risk explicitly accepted by the Product Owner |
| Narrow compatibility correction | A reproducible defect warrants a small correction without ambiguous identity mapping or weakening admission rules |
| Controlled data repair | Actual legacy records require correction; mapping, collisions, backup, rollback and concurrency risks must be addressed in a separately approved plan |

Prefer no migration or a narrow correction where justified. Never silently merge keys, overwrite conflicting prices, discard data, or normalize all stored keys on read. Do not treat equal values as automatic authorization to merge identities. Preserve existing removal compatibility. If a collision cannot be resolved safely, report it for explicit user decision.

Stop after Phase A and request approval. Keep TASK-071 Ready. No production code, permanent tests, dependencies, storage schemas, API contracts or runtime configuration may change during Phase A.

## 6. Phase B – Conditional implementation

Only after explicit approval, implement the selected narrow solution or document the accepted no-change decision. If a data migration is selected, prepare a separate migration specification and stop before execution. Any remote operation requires separate approval.

For an approved code correction:

- Preserve canonical admission rules for new symbols and existing authentication/user isolation.
- Ensure a successful mutation accurately describes the intended resource and persisted outcome; never silently target a different key.
- Preserve valid zero/missing-value semantics, existing allocation rules, Target Price capacity and retained-price semantics.
- Do not introduce extra Yahoo requests, new dependencies, storage keys, generic compatibility frameworks or unrelated refactoring.
- Do not change Research identity, history or storage.
- Do not claim transactional safety: SDI-02 remains mitigated, not resolved. Any data repair must account for concurrent KV writes and eventual consistency.
- Add focused regression tests for the approved behaviour, including ambiguous keys and cross-user isolation.

## 7. Verification

Follow CLAUDE.md and the CI-backed verification policy. In Phase A run only targeted tests or controlled experiments needed to substantiate findings, plus documentation checks. In Phase B run affected unit/route/client tests and targeted E2E tests if visible behaviour changes; run check, lint and build for code changes. Delegate full regression, dependency checks and CodeQL to GitHub CI. Do not weaken assertions, timeouts, retries or security gates.

## 8. Documentation

Keep documentation concise. Record Phase A evidence and decision options in this task record. Update the existing SDI-03 audit entry with a remediation/assessment note, preserving original evidence. Update ROADMAP.md with the actual decision status and any deferred work. Update ARCHITECTURE.md only if implemented behaviour changes. No separate architecture document is needed.

## 9. Acceptance criteria

- Actual identity and normalization paths are documented and the audit finding is reproduced or explicitly qualified with evidence.
- Canonical and ambiguous legacy cases are evaluated without exposing production data.
- Production inventory scope and limitations are recorded; no unsupported claim of absence is made.
- The Product Owner explicitly chooses a remediation or accepts the remaining risk.
- Any approved implementation preserves existing canonical behaviour and user isolation, with targeted regression evidence.
- SDI-03 is marked resolved only if justified; otherwise record the residual risk and release decision explicitly.
- Local technical completion, GitHub CI verification and Product Owner acceptance remain separate.

## 10. Scope and completion

Use the Product Owner's existing task branch. Do not stage, commit, push, merge, stash, deploy, modify remote settings or access production data. No autonomous risk acceptance. Report files changed, experiments, results, unknowns, deviations and recommended next action. Stop before TASK-072.
