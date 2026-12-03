# TASK-048: Research Domain and Fiscal Review Scheduling

## Status: Ready

## Goal

Implement the pure, deterministic, client-safe Stock Research domain for Version 4.0.0. Establish the business rules before introducing persistence, HTTP or UI integration. Preserve all existing Valuation behavior.

## Required reading and authority

Read CLAUDE.md, ARCHITECTURE.md, TASK-047, its follow-up, and docs/architecture/stock-research-architecture-design.md in full. Revision 2 (Part II, R0–R15) supersedes Revision 1 except where explicitly carried forward. The corrections in this task supersede conflicting Revision 2 provisions. Inspect existing shared helpers and test conventions before implementation. Do not treat unresolved infrastructure decisions as approved.

## 1. Scope and module boundaries

Implement cohesive pure TypeScript modules under src/lib/shared/ (proposed names: fiscalPeriod.ts, research.ts, researchSchedule.ts, researchSummary.ts, researchValidation.ts, and a lifecycle module if justified). Use explicit types, readonly inputs, small named functions and table-driven tests. Avoid unnecessary abstractions and dependencies. No Svelte, HTTP, KV, SQL, Durable Object, provider, server-only imports, ambient clock, random IDs or mutable module state. Inject dates and identity metadata where needed. Reuse existing canonical stock-symbol validation; do not introduce a second grammar.

## 2. Domain model

Research identity is authenticated user plus canonical stock symbol, independent of Watchlist membership. No Watchlist ID, price, currency, Target Price, investment factor or savings amount belongs to a research record. Identity enforcement is deferred to later layers.

- FiscalPeriod: fiscalYear (integer 1900–2100), period (Q1, Q2, Q3, Q4, H1, H2, FY).
- ReviewType: EARNINGS or EVENT_DRIVEN.
- ThesisStatus: INTACT, UNDER_OBSERVATION, AT_RISK. NOT_ASSESSED is derived from confirmed absence, never a stored thesis.
- ReviewFrequency: ANNUALLY, SEMI_ANNUALLY, QUARTERLY.
- Review date: real date-only YYYY-MM-DD, 1900–2100; no timezone conversion.
- EARNINGS requires reportingPeriod; EVENT_DRIVEN may carry contextual reportingPeriod, which never contributes to the earnings anchor.
- Separate draft/command types from resolved review types. Identified reviews carry id and createdAt for deterministic ordering. Storage metadata (revision, sequence, retry IDs/hashes) must not enter the pure domain.
- ResearchSummary is pure domain information, with explicit symbol input. VersionedResearchSummary belongs to a later storage/transport boundary; do not fabricate a revision in deriveResearchSummary.

## 3. Fiscal scheduling

Use fixed fiscal checkpoints, never elapsed calendar time. Q1=1; Q2/H1=2; Q3=3; Q4/H2/FY=4. Preserve actual reporting labels in history. Allowed checkpoints: annual [4], semiannual [2,4], quarterly [1,2,3,4]. Select the next strictly greater checkpoint, otherwise roll to the first checkpoint of the next fiscal year. Automatic year-end output is always FY; semiannual checkpoint 2 is H1; quarterly checkpoint 2 is Q2.

### Authoritative matrix

| Anchor | Annually | Semi-annually | Quarterly |
| --- | --- | --- | --- |
| Q1 FY2026 | FY2026 | H1 FY2026 | Q2 FY2026 |
| Q2 FY2026 | FY2026 | FY2026 | Q3 FY2026 |
| H1 FY2026 | FY2026 | FY2026 | Q3 FY2026 |
| Q3 FY2026 | FY2026 | FY2026 | FY2026 |
| Q4 FY2026 | FY2027 | H1 FY2027 | Q1 FY2027 |
| H2 FY2026 | FY2027 | H1 FY2027 | Q1 FY2027 |
| FY2026 | FY2027 | H1 FY2027 | Q1 FY2027 |

Implement checkpointOf and nextAutomaticReviewPeriod. Missing anchor/frequency, invalid input or rollover beyond 2100 produces no automatic period. No clamping, calendar inference or mutation of inputs. Q4-only analysis may require a manual override to FY of the same year.

## 4. Current review and earnings anchor

Current review is first under descending (reviewedAt, createdAt, id). Use deterministic ordinal comparison, not locale-dependent ordering. Earnings anchor is highest (fiscalYear, checkpoint) among EARNINGS reviews; break ties by review order to select the original stored label. These selections are independent.

A later review of older earnings may change thesis without regressing the anchor. A backdated non-current append may advance the anchor but cannot change current thesis, effective frequency or override. A correction of the current review may legitimately lower or remove the anchor. Derive the summary from the complete supplied history, not a paginated subset.

## 5. Effective frequency — correction to Revision 2

Revision 2 R4.2 T7 conflicts with R4.3's fallback to the most recent review declaring a frequency. Example: August annual review, November current event-driven review with omitted frequency, then backdated October quarterly review. The live frequency must remain annual.

Resolve frequency when constructing a review and store the resolved value on that review. The current review alone is authoritative for the live frequency. Do not dynamically search older reviews for a frequency during summary derivation.

For a new current review, omitted frequency inherits the previous current review's resolved frequency; explicit frequency replaces it. Preserve the possibility of no frequency when none has been established. For a non-current append, resolve omitted frequency from its chronological predecessor (if any), without modifying any existing review. For current-review corrections, preserve the resolved frequency unless an explicit change is requested. If a correction demotes the current review, the newly selected current review supplies its own resolved frequency.

Proposed clarification requiring explicit reporting: treat explicit null frequency as clearing the frequency, distinct from omission/inheritance; PUT must explicitly state the desired resolved frequency or null. This supersedes Revision 2's null-as-fallback proposal and avoids reintroducing historical lookup. If this conflicts with a binding requirement, stop and request a PO decision rather than silently choosing another rule.

Thesis suggestions are input assistance only: intact → annually; under observation → semi-annually; at risk → quarterly. Do not automatically override an explicitly selected frequency in domain logic.

## 6. Review lifecycle and overrides

Implement pure append and edit-current transitions, with caller-supplied identity and timestamps. Do not implement storage, concurrency or revision checks here. Preserve all existing reviews on append. Edit only the current review; preserve id and createdAt. Historical entries are immutable; no deletion. Use the complete history to determine whether an append becomes current.

Apply R4.2 T1–T11 with the frequency correction above:

- New current EARNINGS: absent override clears the previous override.
- New current EVENT_DRIVEN: absent override inherits the previous override if resolved frequency is unchanged; otherwise clears it.
- Explicit override object sets the override; explicit null clears it. For edits, require explicit override intent (object or null); the UI will send the existing value to preserve it.
- Non-current append never modifies current override or frequency. Its own explicit override may be retained as historical data, but cannot drive the live plan.
- Manual override wins over automatic scheduling, including without an anchor/frequency. Same-checkpoint and earlier overrides are valid. Expose a pure comparison/helper for a future UI warning; do not reject earlier valid periods.
- A correction that changes current identity or anchor re-derives the complete live summary.

Keep lifecycle rules in one pure implementation suitable for reuse by the future transactional store and client preview. Do not duplicate them in SQL or UI.

## 7. Historical plan snapshots

Follow R5: effectivePlannedPeriod records the live plan immediately after creation or correction of that review. A backdated append records the resulting live plan, not an invented historical forecast. Only the newly appended or corrected review receives a new snapshot; never rewrite other snapshots. Snapshots are never inputs to current scheduling. Keep this business snapshot distinct from storage revision metadata.

## 8. Validation and boundaries

Implement shared pure validation with typed results consistent with existing project conventions. Validate actual runtime values, not just TypeScript declarations.

- Validate all enums, period shapes, integer years, date grammar and real calendar dates including leap years.
- Monitoring Focus: 250 UTF-16 code units after normalization; Comment: 1,000; Source URL: 2,048 after URL normalization. Empty optional text may normalize to absence; document exact behavior.
- Reject lone surrogates and C0/C1 controls (including DEL); allow LF in comments only, normalize CRLF/CR to LF for comments. Validate before trimming can hide prohibited characters. No HTML interpretation.
- Source URL: absolute HTTP(S), no credentials, no server fetch; normalize via URL.href and enforce normalized length. Reject malformed Unicode and controls before parsing. Verify actual canonical serialized byte counts, including escaping, rather than assuming ASCII alone implies one byte per JSON character.
- Preserve the existing symbol limit and normalization. Do not add a provider call.
- Keep the 8 KiB research transport cap and existing 4 KiB default as future API requirements; no requestBody changes now. Add representative maximal canonical payload measurements/tests or document which tests must await the DTO contract.
- Date-only structural validation is in scope. Future-date policy O10b is not yet explicitly approved: keep clock-dependent validation outside the pure structural validator; document the proposed UTC+1-day tolerance and defer authoritative enforcement to TASK-050.
- Capacity policy remains 200 reviews/symbol and 1,000 researched symbols/user, with page size 20/max 25. Atomic enforcement is TASK-049; no simulated storage guarantee in this task.

## 9. Summary and preview contract

Provide pure selectCurrentReview, selectEarningsAnchor, effectiveReviewFrequency and deriveResearchSummary(symbol, reviews), or equivalently named cohesive functions. Empty history returns undefined. Summary includes current thesis, resolved frequency, last fundamental review date, earnings anchor, next period and its source, current review ID and count. No storage revision.

Document the minimal information a later detail endpoint needs to preview corrections accurately (including an alternative earnings anchor when the current review is removed from consideration and the next current review when demoted). Do not assume a loaded history page is complete. Do not implement an endpoint or prematurely commit to a transport design.

## 10. Tests

Add focused unit tests covering:

- All 21 matrix cells, checkpoint equivalence, canonical output labels, rollover and year boundaries, missing/invalid inputs and purity.
- Current ordering and tie-breaks, highest fiscal anchor independent of date, contextual event periods excluded, later older earnings, backdated anchor advancement, correction-induced anchor regression.
- The August/October/November frequency regression above, omission inheritance, explicit frequency change, no frequency, null semantics, and demotion to another current review.
- Every applicable T1–T11 override transition, explicit reset/set, same/earlier checkpoints, first event-driven review, backdated append with automatic and manual plans.
- Append vs correction, immutable historical entries, unchanged IDs/createdAt on edit, snapshot recomputation only for the affected review, snapshots excluded from live derivation.
- Date-only round trips, leap years, invalid dates, fiscal bounds, field length boundaries, Unicode pairs/lone surrogates, control characters, CRLF normalization, URL scheme/credentials/normalized length and maximal canonical payload measurements.
- Determinism, input immutability and no storage metadata in pure summary.

## 11. Documentation

Update the authoritative Revision 2 design with a concise supersession note for resolved-frequency semantics and pure/versioned summary separation. Update ARCHITECTURE.md to describe only the implemented pure domain and its boundaries; distinguish future proposals from implemented behavior. Record the null-frequency clarification and any remaining PO decisions. Preserve original TASK-047 history.

## Non-goals

No Durable Object spike (TASK-048a), SQLite schema, Wrangler configuration, new dependencies, repository, revision/idempotency implementation, REST routes, UI, provider calls, WatchlistWorkspace changes, valuation calculations, existing KV migration, user-ID hardening or production deployment. No due-date calculation, earnings calendar, notifications or report retrieval.

## Acceptance criteria

1. Pure domain is independently usable by browser, Worker and future storage implementation.
2. All 21 schedule combinations pass exactly.
3. Current review and highest earnings anchor are independently derived.
4. Non-current appends cannot change live thesis, frequency or override.
5. Lifecycle and snapshot semantics are deterministic and tested.
6. Pure summary has no persistence revision.
7. Shared validation is bounded and tested; unresolved policy decisions are documented.
8. Existing Valuation behavior and production wiring are unchanged.
9. No infrastructure decision is silently made or implemented.
10. All verification commands pass; task status changes to Done only after completion.

## Verification

Run independently and report actual results:

```bash
npm run test
npm run test:e2e
npm run check
npm run lint
npm run build
```

Do not claim a runtime transaction guarantee from pure unit tests. Do not deploy, stage, commit or push.

## Completion report

Report files and responsibilities, final type contracts, all matrix results, current/anchor selection, resolved-frequency and null semantics, override transitions, snapshot behavior, validation and measured byte budgets, preview information requirements, test counts and actual verification results, documentation updates, assumptions/deviations and unresolved PO decisions. Confirm no storage/API/UI/Valuation changes or deployment. Mark TASK-048 Done only after successful verification. Stop before TASK-048a or TASK-049.
