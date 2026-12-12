# TASK-054 — User Identity and Symbol Removal Boundary Hardening

**Status:** Ready  
**Type:** Security hardening  
**Prerequisites:** TASK-059 and its follow-up completed  
**Execution order:** Before TASK-049

## 1. Context and objective

The documentation consolidation and Research architecture review identified two remaining input boundaries in the existing Valuation application:

- O13: authenticated user identifiers have no sufficient byte-length bound. An unusually long Access subject can exceed the Workers KV key limit of 512 UTF-8 bytes.
- Stock removal accepts an unbounded symbol path parameter. Unlike stock admission and Target Price updates, removal currently trims the symbol and matches it exactly against persisted membership. This permits removal of legacy non-canonical symbols and must remain possible.

Close both gaps without changing existing identities, financial behavior, authentication mechanisms or persistence technology. This task establishes the identity boundary that the future Research repository will reuse.

## 2. Required reading and investigation

Read `CLAUDE.md`, `ARCHITECTURE.md`, the Research target architecture, the decision register (O13), `docs/ROADMAP.md`, relevant ADRs, the input-boundary audit, and TASK-038. Inspect the actual source and tests before implementation.

Inventory all identity entry points, including verified Access JWT subjects, the synthetic development identity, `requireUserId`, `assertValidUserId`, repository methods and KV key construction. Identify any other paths that can construct user-scoped keys. Confirm the current KV key layouts and the applicable platform byte limit against official documentation.

Trace the DELETE stock route from path decoding through handler, service and repository. Establish the exact existing trimming and equality semantics, error mapping and legacy compatibility behavior. Do not infer the contents of production KV from local fixtures.

## 3. User identity boundary (O13)

### 3.1 Byte-safe policy

Use the verified JWT `sub` as the opaque identity. Do not trim, uppercase, normalize Unicode, truncate, hash, replace or otherwise transform a valid existing identifier. Reject missing, empty and whitespace-only identities. Reject malformed Unicode (including lone surrogates) rather than permitting UTF-8 replacement to collapse distinct identifiers. Preserve valid Unicode identities unless a stricter restriction is demonstrably required by the existing identity contract.

Derive the maximum identity byte length from the longest actual user-scoped KV key layout, including all fixed prefixes and suffixes. For the currently documented layouts:

```text
user:<userId>:watchlists
user:<userId>:target-prices
```

The longest fixed overhead is 19 UTF-8 bytes (`user:` plus `:target-prices`), giving a maximum of 493 UTF-8 bytes if the platform limit is 512 bytes and no other longer layout exists. Verify this calculation against the code; if other layouts exist, use the most restrictive applicable bound and report the reason. Do not use JavaScript string length as a substitute for byte length. Use standard Web APIs compatible with workerd, such as TextEncoder.

Define one authoritative server-side identity validation policy. Avoid duplicated limits and divergent validation rules. Centralize key construction and ensure every generated KV key is within the verified platform boundary. Do not introduce a new production dependency.

### 3.2 Enforcement and errors

Validate the subject after successful cryptographic JWT verification and before establishing an authenticated application identity. Invalid subjects fail closed with the existing unauthenticated behavior (401 at protected API boundaries); do not reveal whether the signature or subject was invalid. Preserve issuer, audience, expiry and signature verification and the existing development-context selection rules.

Ensure the authenticated request guard cannot pass an invalid identity into application services. Retain defensive validation at repository/key-construction boundaries so direct internal calls cannot construct invalid keys. Reuse existing error conventions for internal misuse; do not misclassify it as a provider failure or expose raw infrastructure errors. Document the distinction between authentication rejection and internal invariant violations.

No invalid identity may reach KV, market-data providers, FX providers or future user-scoped storage. No client-supplied identity is accepted. Do not log raw subjects, JWTs, emails, keys or credentials. If diagnostics are necessary, use bounded non-sensitive reason codes.

### 3.3 Compatibility and future Research

Preserve exact key bytes for every previously valid identity within the new boundary. Do not migrate existing KV data or change key layouts. The new policy must be reusable by TASK-049 before deriving a Durable Object identity; do not implement Durable Objects in this task.

If evidence suggests that an existing legitimate identity would be rejected, stop and report the compatibility issue for Product Owner review. Do not inspect production data or make remote calls without explicit authorization.

## 4. Stock removal boundary

Keep the current trim-only, exact-match semantics. Do not route removal through `parseStockSymbol`, uppercase legacy symbols, require equity resolution or introduce provider calls for validation.

Introduce an explicit bounded removal-symbol policy, separate from the canonical admission grammar where necessary. Investigate historical symbol constraints and fixtures before choosing the limit. The current 20-character admission limit is not automatically a safe removal limit for historical data.

Use a conservative proposed removal limit of 256 UTF-8 bytes after trimming, subject to compatibility verification. Also bound the decoded raw parameter before trimming (proposed 1,024 UTF-8 bytes) so whitespace cannot bypass the boundary. Reject malformed Unicode and empty trimmed values. These proposed limits are implementation guidance, not evidence about production data. If historical compatibility cannot be established from available evidence, report the uncertainty and obtain approval before enforcing a potentially incompatible limit. Never silently truncate or normalize persisted symbols. If a legacy over-limit symbol is known to exist, propose a bounded recovery/removal strategy rather than making it unreachable.

Enforce the boundary before service construction, repository reads/writes or provider calls for invalid requests. Preserve existing behavior for valid but absent symbols and unknown Watchlists, including user isolation. Reuse an existing appropriate 400 error code (prefer the established invalid-symbol or invalid-request convention after inspecting current mapping); document the chosen code and avoid unnecessary API changes. Preserve successful removal response and composition behavior.

## 5. Tests and verification

Add focused regression tests at the appropriate layers. At minimum cover:

### Identity

- Missing, empty and whitespace-only subjects; valid ASCII and Unicode subjects; malformed Unicode.
- Exact maximum UTF-8 byte length and maximum plus one; multibyte and supplementary characters whose JavaScript length differs from byte length.
- Exact generated key lengths for both existing layouts, and unchanged key bytes for accepted identities.
- Valid signed JWT with an invalid subject is rejected; invalid signatures and existing issuer/audience/expiry checks remain effective.
- Invalid identity at the protected route and direct repository boundary cannot trigger KV or provider calls (use throwing fakes or explicit call assertions).
- Existing synthetic development identity remains valid; production cannot select the development authentication context.
- Two distinct accepted identities remain isolated, including case-sensitive and Unicode distinctions where permitted.

### Removal

- Valid canonical symbol and historical lowercase/mixed-case symbol can be removed using existing exact-match semantics.
- Case mismatch does not silently remove a different symbol.
- Existing trim behavior, valid missing-symbol and missing-Watchlist responses, and user isolation remain unchanged.
- Empty, malformed, exact-limit and limit-plus-one decoded parameters, multibyte input and excessive whitespace.
- Oversized parameters are rejected before repository/provider work; test actual route wiring and error envelope.
- No new equity resolution or provider validation call is introduced. Existing successful response composition may still fetch quotes as before.

Run `npm run test`, `npm run check`, `npm run lint`, `npm run build`, and `npm run test:e2e` because an existing user-facing API boundary changes. Report actual results and explain any skipped or flaky tests. Do not send adversarial requests to production.

## 6. Documentation and roadmap

Follow the documentation maintenance policy in CLAUDE.md. Update existing sections of ARCHITECTURE.md in place: authentication, identity, persistence keys, symbol removal, security boundaries and known limitations. Do not append a task narrative. Update the relevant ADR or decision register to record the implemented O13 policy and its approval state accurately. Update the Research target design to reference the shared server-side identity boundary without duplicating its rules. Update the input-boundary audit with a concise resolution note while preserving historical findings.

Update ROADMAP.md with the completed scope and the following carry-forward items from the documentation review:

- TASK-049: reuse the identity boundary; finalize ADR-015, generation-aware revision identity and transactional storage admission.
- TASK-050: O10b remains open and belongs to this task.
- TASK-056: document and investigate reproducible authenticated local workerd preview using synthetic signed JWTs and a local JWKS mock, without a production authentication bypass.
- TASK-057: reproduce unsaved Target Price draft loss at the Table/Card breakpoint and assess a cohesive ownership solution; assess naming candidates `watchlistShell.ts` / `watchlistWorkflows.ts`, `watchlistPresentation.ts` / `stockPresentationMode.ts`, and `StockPresentation.svelte` / `ResponsiveStockView.svelte`; correct obsolete architecture references in code comments and assess overlapping symbol error codes. Alternatives are not mandatory renames.
- TASK-058: reconcile release version metadata, capture screenshots and visually verify Mermaid diagrams; do not rewrite historical Git tags.
- TASK-060: retain proposed Dividend Yield Availability Semantics task.
- TASK-061: add proposed Valuation Resource Capacity Hardening after TASK-060 and before TASK-055; investigate limits for Watchlists and retained Target Prices per user and KV document sizes. Limits require separate PO approval. No implementation in TASK-054.

Preserve the established execution order otherwise. Do not mark unrelated tasks Ready or Done, or infer approval for open decisions.

## 7. Non-goals

- No Research persistence, Durable Object bindings, schema, API or UI.
- No changes to financial calculations, provider behavior or existing identity/key formats.
- No migration, automatic deletion or cleanup of persisted data.
- No new Watchlist or Target Price capacity limits (TASK-061).
- No unrelated refactoring, authentication bypass or production configuration changes.
- No remote resource access or deployment; no staging, commits, pushes or Git history changes.

## 8. Acceptance criteria

1. The actual identity and removal boundaries are inventoried and the chosen limits are justified with evidence.
2. All accepted identities produce valid bounded KV keys without changing their identity or existing key bytes.
3. Invalid authenticated subjects fail closed before application work; internal repository misuse is also rejected.
4. Stock removal has explicit bounded input validation while preserving legacy exact-match semantics and user isolation. Any unresolved legacy compatibility concern is reported as a blocker rather than hidden.
5. Existing API behavior remains unchanged except for deliberate rejection of invalid or oversized input.
6. Regression tests cover byte boundaries, authentication, short-circuit behavior and removal compatibility; all required checks pass.
7. Documentation describes the actual current architecture and records decisions without task-log appendices; roadmap carry-forward items are preserved.
8. No out-of-scope changes or remote actions occur.

## 9. Completion report

Report files changed; identity entry-point inventory; exact KV key overhead and final byte limit; chosen removal limits and compatibility evidence; error codes and enforcement locations; tests and actual verification results; documentation and roadmap updates; unresolved assumptions, deviations and PO decisions. Explicitly distinguish code evidence, historical records and unknown production data.

Mark TASK-054 Done only when all acceptance criteria and required checks pass. Leave changes in the working tree for manual review. Stop before TASK-049; technical completion is not Product Owner acceptance or authorization to begin the next task.
