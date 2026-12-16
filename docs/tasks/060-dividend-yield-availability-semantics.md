# TASK-060 – Dividend Yield Availability Semantics

**Status:** Done (local technical completion; GitHub CI and Product Owner acceptance pending)  
**Dependencies:** TASK-064 commissioning; existing Valuation architecture  
**Suggested branch:** `fix/060-dividend-yield-availability`

## 1. Context and objective

TASK-059 identified an exception to the application's no-fabricated-financial-values principle: `calculateDividendYield` returns zero when required data is missing, the API exposes an always-numeric value, and the UI displays 0.00%. Missing information must not be presented as a confirmed zero dividend yield.

Correct this end to end with the smallest coherent change. Read CLAUDE.md, ARCHITECTURE.md, the relevant ADRs, ROADMAP.md and the current implementation before editing. Treat the historical finding as a starting point, not a substitute for inspecting the code and provider contract.

## 2. Required semantics

| Input / situation | Result | Presentation (de-DE) |
| --- | --- | --- |
| Valid positive yield | Existing calculated numeric value | e.g. 3,25 % |
| Reliably established zero yield | Numeric zero | 0,00 % |
| Missing dividend information | Unavailable | — |
| Invalid or non-finite required input | Unavailable | — |
| Required price or other denominator missing, invalid or non-positive | Unavailable | — |

Preserve the existing formula, units, precision and formatting for valid values. Do not infer a zero dividend from absent fields, empty provider responses or failed requests. An explicit zero in a reliable provider field may establish zero only when its documented semantics support that conclusion. If zero is merely a provider fallback, treat it as unavailable. Reject negative yields or invalid negative dividend inputs rather than silently clamping them. Do not introduce a new market-data source or extra network requests.

Inspect the actual Yahoo Finance adapter, upstream field semantics and existing fixtures. Record how confirmed zero can be distinguished from missing information. If the provider cannot establish zero reliably, preserve uncertainty; do not invent evidence. Report any ambiguous provider contract.

## 3. Domain and application changes

- Inspect `calculateDividendYield` and every consumer, including provider normalization, DTO mapping, sorting and formatting.
- Represent unavailable yield explicitly using the existing project convention for unavailable financial values (prefer `undefined` internally if consistent with existing domain types).
- Preserve zero through all mappings; avoid truthiness checks that conflate zero with absence.
- Validate required inputs and the calculated result. Never emit NaN or Infinity.
- Keep provider-specific interpretation at the existing provider boundary and financial calculation in the existing domain layer.
- Preserve existing partial-failure behaviour for unrelated fields. Missing yield must not remove a stock or make the whole watchlist unavailable.
- Do not change investment allocation, Target Price, Distance to Target, Savings Amount, currency conversion or Research semantics.

## 4. API and persistence

Inspect the existing JSON contract and use the same absence convention as comparable optional financial fields. Prefer omission for an undefined field if that is the established contract; do not mix null, omitted and zero without a reason. Document the intentional change from always-numeric dividend yield to an optional or nullable value, as appropriate.

Update all affected types, runtime guards, DTOs, fixtures and consumers consistently. Preserve all unrelated endpoint contracts and status codes. Do not add endpoints, schema migrations or persistence fields. Verify whether any cached or persisted representation contains dividend yield; if legacy zeros cannot be distinguished from missing values, report this and do not silently reinterpret historical data. Stop for approval if a migration is required.

## 5. UI and sorting

- Display unavailable dividend yield as the existing em dash placeholder in both Valuation Table and Cards.
- Display a confirmed zero using the existing locale-aware percentage formatter, including two decimal places.
- Preserve formatting and native full-value tooltip behaviour for valid numeric values, including zero; unavailable values must not have a misleading numeric tooltip.
- Keep the existing layout, columns, responsive breakpoints (Valuation 1120 px, Research 1104 px), and controls unchanged.
- Sort available yields numerically, including zero. Place unavailable yields after available yields in both ascending and descending order, using the existing stable tie-breaking convention. Check existing missing-value sorting conventions first; report any inconsistency rather than changing unrelated columns.
- Do not add badges, filters, new columns, warnings or explanatory UI panels.

## 6. Diagnostics

Missing provider data is a normal availability state, not necessarily an error. Reuse existing diagnostics for genuine provider failures or malformed data where appropriate. Do not add per-stock logging for ordinary missing yields, new telemetry infrastructure, raw provider payload logging or sensitive information.

## 7. Tests

Add or update focused regression tests at the existing appropriate layers:

- Domain: positive yield, explicit zero, missing inputs, invalid denominator, negative values, NaN, Infinity, and non-finite result; preserve valid formula and precision.
- Provider mapping: explicit zero versus absent, null or invalid fields, according to verified provider semantics; use synthetic fixtures, no live market-data dependency.
- Application/API: unavailable value serialized according to the chosen contract; zero remains numeric; other stock fields and partial-failure behaviour are unchanged.
- Client: formatting in de-DE and en-US, zero versus unavailable, numeric sorting and missing values last in both directions.
- E2E: Table and Cards show positive, zero and unavailable yields distinctly; sorting remains correct; no regression to Target Price or allocation behaviour in affected workflows.

Use deterministic synchronization for asynchronous E2E assertions. Preserve existing assertions and meaningful coverage. Do not increase timeouts or retries or disable failOnFlakyTests.

## 8. Verification policy

Follow the CI-backed policy in CLAUDE.md. Run targeted unit tests and affected E2E specs; run targeted integration tests only if a relevant integration boundary changes. Run `npm run check`, `npm run lint` and `npm run build`. Do not routinely run the complete E2E suite or repeat successful runs. Full unit coverage, storage integration, browser regression, dependency checks and build verification are delegated to GitHub CI. Report local results separately from pending CI results.

## 9. Documentation

Update existing documentation in place and only where behaviour changes:

- ARCHITECTURE.md: dividend-yield availability, domain/API/UI semantics and removal of the known exception to the no-fabricated-values principle.
- Relevant ADR (including ADR-009 if applicable): implementation status or clarification, without rewriting historical decisions.
- README.md: correct any user-facing description that claims missing yield is zero.
- ROADMAP.md and this task record: actual status, findings and verification.

Do not create a new architecture document, helper framework or unrelated documentation. Preserve historical audit findings and add a concise resolution note where necessary.

## 10. Acceptance criteria

1. Missing or invalid dividend data is never displayed as a confirmed zero.
2. Reliably established zero remains numeric zero throughout the application and is displayed as 0.00% / 0,00% according to locale.
3. Valid positive yields retain existing calculation and formatting.
4. API and client types consistently represent availability; no non-finite values are emitted.
5. Table and Cards behave consistently; unavailable yields sort last in either direction.
6. Other financial values, allocation, Research, persistence and responsive layouts are unaffected.
7. Targeted local verification passes and documentation accurately describes the implemented behaviour.
8. Full GitHub CI and required CodeQL checks pass before Product Owner acceptance; post-merge CI verifies the resulting develop state.

## 11. Scope and completion

No unrelated refactoring, dependency upgrades, provider replacement, CI changes, new scripts, deployment or remote resource changes. Follow the native-first and minimal-complexity principles. Do not stage, commit, push or merge. Work on the Product Owner's designated branch based on current develop; do not create or switch branches without authorization.

Provide a concise completion report listing changed files, the provider evidence for zero versus missing, the chosen API representation, sorting behaviour, local checks, pending CI, assumptions and unresolved issues. Mark Done only for local technical completion when the requirements are satisfied; Product Owner acceptance remains separate. Stop before TASK-061.

## 12. Completion record

**Provider evidence.** yahoo-finance2 4.0.2 types `trailingAnnualDividendRate` as an optional number ("Trailing 12-month annual dividend rate") without defining `0` versus absent. The TASK-002 spike recorded `0` for `RELIANCE.NS` (with `marketCap` missing), conflicting with the company's real dividend history. Absence of the field is also possible. A confirmed zero therefore cannot be established from Yahoo. **Product Owner decision (explicit):** an explicit `0` is mapped to unavailable, only in `YahooFinanceAdapter`; no extra requests, heuristics or fallback calculations. Consequence: non-dividend stocks show `—`; the domain, API, sorting and UI still support a confirmed numeric zero.

**Changes.** `calculateDividendYield` returns `number | undefined` (invalid or missing dividend/price, negative values and non-finite results are unavailable; explicit zero dividend with a valid price is `0`). `WatchlistStock.dividendYield`, `WatchlistStockDto.dividendYield` and the client `WatchlistStock.dividendYield` are optional. API representation: **omitted** when unavailable, the same convention as `distanceToTarget`; zero stays numeric. No endpoint, status code, persistence or migration change: no persisted or cached representation contains dividend yield. Formatting, tooltips and sorting needed no code change (`formatPercentage`/`isDisplayableNumber` and `compareWithMissingLast` already treat `undefined` as unavailable and zero as a value; unavailable sorts last in both directions). No new diagnostics. Documentation: `ARCHITECTURE.md` (§2.2, §5.5, §9, §15), `README.md`, ADR-009 note, `ROADMAP.md`.

**Changed files.** Source: `dividendYield.ts`, `YahooFinanceAdapter.ts`, `WatchlistView.ts`, `watchlistDto.ts`, `watchlistApi.ts`. Tests: `dividendYield.spec.ts`, `YahooFinanceAdapter.spec.ts`, `WatchlistQueryService.spec.ts`, `watchlistDto.spec.ts`, `watchlistSort.spec.ts`, `format.spec.ts`, E2E `watchlist-table`, `stock-cards`, `watchlist-sorting` and `fixtures/stocks.ts`.

**Local verification.** Targeted unit tests (domain, adapter, query service, API, client; 12 and 23 files, all passing), Playwright `watchlist-table`, `stock-cards`, `watchlist-sorting`, `investment-allocation`, `target-price` (170 passed, 86 project-skipped), `npm run check`, `npm run lint`, `npm run build`: all passed. **Pending in GitHub CI:** full unit coverage, storage integration, complete browser suite, dependency checks, build verification, CodeQL.

**Assumptions / unresolved.** The Yahoo `0` mapping was the Product Owner's choice; if a reliable zero source is introduced later, only the adapter mapping changes.
