# ADR-016: Research capacity, storage budget and request-size boundaries

- **Status:** Accepted (O9, O9b, O11 accepted in the TASK-047 follow-up; storage budget, maintained counters and the 1 GB planning ceiling approved on 2026-12-11)
- **Origin:** TASK-047 follow-up, TASK-048 (measurements, O16), TASK-048b (budget)
- **Implementation:** Field limits and policy constants in `src/lib/shared/research.ts` and `researchValidation.ts` (TASK-048). Capacity and the storage budget are **enforced atomically in the storage layer** by TASK-049. The 8 KiB request limit is implemented by TASK-050 (`MAX_RESEARCH_REQUEST_BODY_BYTES` through the bounded streaming reader; Research `POST`/`PUT` only); the largest legal canonical append or edit body measures 6,288 bytes.
- **Recorded:** by TASK-059
- **Amended:** by TASK-080 (field list only; see *Amendment: Source link retired, reassessment triggers added*)

## Context

Research stores user-written text. Worst-case serialized sizes were measured: JSON escaping and
UTF-8 expansion, malformed Unicode, and URL normalization all increase size. Free-plan storage is
account-wide, and the per-object limit is documented inconsistently (1 GB or 10 GB).

## Decision

- **Field limits:** Monitoring Focus 250, Comment 1,000 and Source URL 2,048 (measured after
  normalization) UTF-16 code units. Lone surrogates and control characters are rejected (LF is
  allowed in comments only). A normalized URL containing `\` or `"` is rejected (O16).
- **Capacity:** 200 reviews per symbol and 1,000 researched symbols per user, enforced atomically.
  History pages default to 20 and are capped at 25.
- **Storage budget:** 500,000,000 bytes per user object, enforced atomically in the mutation
  transaction, with no automatic deletion, against a conservative 1 GB planning ceiling.
  Storage-neutral and storage-reducing corrections must remain possible.
- **Request size:** Research write bodies are capped at 8 KiB as a raw transport limit. All other
  endpoints stay at 4 KiB.

## Rationale

With the rejection rules in place, the worst legal canonical create body is 6,164 bytes, inside
8 KiB. Without them, valid input could exceed the cap. The business caps alone allow about 1.27 GB
per user in pathological use, so a byte budget is the real ceiling.

## Alternatives considered

For O16: raising the transport cap by a few hundred bytes, or counting the URL limit in canonical
JSON bytes. For capacity: recounting with `COUNT(*)`, which is O(history) rows read, replaced by
maintained counters.

## Implementation (TASK-049)

- **Capacity** is enforced from transactionally maintained counters (a per-symbol review count in the
  summary row, a user-wide symbol count), never by `COUNT(*)`. A symbol at 200 reviews refuses an append
  (`REVIEW_LIMIT_REACHED`) but stays readable and its current review stays editable; the 1,001st symbol
  is refused (`SYMBOL_LIMIT_REACHED`). Concurrent appends cannot exceed either cap (tested with real
  races). Tests compare the counters with the actual rows.
- **Storage budget (500,000,000 bytes, injectable for tests).** For every append and every edit whose
  **logical size** grows, the mutation measures the **actual** `sql.databaseSize` after all of its writes
  (review row, indexes, summary, counters, retry metadata) inside the transaction. If it exceeds the
  budget, a private sentinel rolls every write back and the typed outcome `STORAGE_BUDGET_EXCEEDED` is
  returned. No estimate is substituted. The exact boundary (accepted at the budget, rejected one byte
  below) is tested, as is concurrent admission.
- **Logical size** is the UTF-8 length of the JSON array `[id, createdAt, reviewedAt, reviewType,
  reportingPeriod, thesisStatus, reviewFrequency, nextReviewPeriodOverride, monitoringFocus, comment,
  sourceUrl, effectivePlannedPeriod]` (absent values `null`, periods `[year, label]`). It contains no
  revision metadata, so storage-only changes are classified as neutral.
- **Deliberate exception to a strict physical ceiling.** Storage-neutral and storage-reducing
  corrections are admitted even when the database is at or above the budget, including accepted no-op
  edits. Physical size is whole 4 KiB pages and does not shrink when logical content shrinks; a
  same-size edit may allocate pages transiently. The headroom between 500,000,000 bytes and the 1 GB
  planning ceiling absorbs this. **No hard ceiling is claimed for exempt edits.** Reads stay available,
  and nothing is deleted or truncated automatically.
- **Measured overhead** (synthetic data, real SQLite): physical size is about 1.45 times the logical size
  for maximally sized reviews (about 4,956 physical bytes against 3,415 logical bytes per review) and
  1.7 to 2.1 times for representative ones; very small databases are dominated by page granularity. At
  about 5 KB per maximal review, the 500,000,000-byte budget is reached after roughly 100,000 maximal
  reviews, well before the 200,000 the caps alone would allow, so the byte budget is the real ceiling in
  pathological use. Realistic use stays far below it.

## Amendment: Source link retired, reassessment triggers added

Recorded by TASK-080 (release 4.1.0), whose `Ready` specification is the Product Owner's decision. The
decision above is otherwise unchanged; the original text is kept as history.

- **Field limits:** Source URL is no longer a domain field, and with it the O16 URL rule is obsolete. The
  new optional *event-driven reassessment triggers* follow the comment rules: 1,000 UTF-16 code units after
  CR/CRLF → LF and trimming, LF the only permitted control character. The largest legal canonical append or
  edit body now measures 7,251 bytes, below the unchanged 8 KiB cap.
- **Logical size:** the array keeps its twelve elements and is followed by `reassessmentTriggers` only when a
  review has them. The `sourceUrl` slot now holds the retired Source link that legacy rows keep in their
  `source_url` column (`null` for every review written since). Every size stored before the change is
  therefore equal to its recomputation, which the integrity check, and with it the recovery gate, requires.

## Consequences and limitations

Measured SQL counters are `rowsRead` and `rowsWritten` of the cursors, **not** verified billing figures
(TASK-048b residual limitation 1). The request-size limit is enforced by the API (TASK-050).

## Related

[ADR-008](ADR-008-server-side-resource-boundaries.md), [ADR-013](ADR-013-research-durable-object-storage.md);
[target design §5, §8, §9](../architecture/research-target-architecture.md#8-capacity-storage-budget-and-pagination).
