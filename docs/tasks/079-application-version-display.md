# TASK-079 — Application Version Display

## 1. Metadata

| Field | Value |
|---|---|
| Task | TASK-079 |
| Status | Done |
| Priority | Pre-release |
| Target release | 4.0.0 |
| Branch | `feature/079-Application-Version-Display` |
| Execution order | After TASK-076, before TASK-056 Phase B5-4 |
| Scope | Build-time application version and UI display |

## 2. Context

During operational verification of the Cloudflare candidate environment, the Product Owner identified the need to distinguish the deployed application version from older production and local development versions. Production currently predates the Research functionality. The application does not provide a visible version indicator.

A small version display will make release verification and support easier without introducing additional infrastructure or runtime requests.

## 3. Objective

Display the actual application package version in a discreet, consistently accessible location on desktop and mobile. Derive the value automatically from `package.json` at build time, using it as the single source of truth.

Keep this task deliberately small so that it does not delay release 4.0.0.

## 4. Requirements

### 4.1 Version source and build integration

- Use the root `package.json` version field as the single source of truth.
- Expose only the version string to the application through the existing SvelteKit/Vite build mechanism or a minimal equivalent compatible with the current configuration.
- Inspect the existing versioning and release conventions before selecting the mechanism. Do not introduce a parallel version constant or manually maintained environment variable.
- Ensure the version is available in local development and production builds, including the Cloudflare Worker build.
- Preserve the exact package version, including any prerelease suffix. Display it with a single `v` prefix, for example `v4.0.0` or `v4.0.0-rc.1`.
- Do not hard-code `4.0.0`, bump the package version, create a release tag or change the existing release process as part of this task.
- The displayed value identifies the package version, not a unique deployment or Git revision. Builds with the same package version may show the same value. Commit SHA, build timestamp and environment badges are out of scope.
- Do not expose the complete package manifest, environment variables, credentials or other build metadata to the client.
- No additional runtime API call, provider request, storage operation or dependency.

### 4.2 UI placement

- Prefer a discreet footer or an existing suitable application information area, following the current design tokens and layout conventions.
- Inspect the current layout before choosing the exact placement. Avoid introducing a new fixed or sticky region solely for the version.
- Display the version as readable, non-interactive text. It must not add a keyboard tab stop.
- Ensure sufficient text contrast and accessible identification as the application version.
- Keep the display available in both Valuation and Research workspaces, including empty, loading and error states where the application shell is rendered.
- Preserve desktop and mobile layouts, existing scrolling behaviour and the accessibility semantics introduced by TASK-075.
- Do not obscure content, introduce horizontal overflow or require a tooltip to read the version.
- Follow existing localization conventions for any accompanying label. The version string itself is not localized.

### 4.3 Security and caching

- Preserve the CSP, authentication boundary and response-security policies from TASK-072 and TASK-076.
- Do not relax CSP or add inline scripts solely to expose the version.
- Preserve `Cache-Control: no-store` for applicable HTML and API responses and existing immutable caching for versioned assets.
- Ensure the displayed version belongs to the running build rather than being fetched independently from a mutable remote source.

## 5. Out of scope

- Release automation, continuous deployment or changes to semantic-versioning policy.
- Version bumping, Git tagging or release publication.
- Commit SHA, build timestamp, environment identification, About dialog or changelog UI.
- New API endpoints, dependencies, persistence or Cloudflare configuration.
- General layout, accessibility or performance refactoring.
- Further Safari, provider or capacity investigations.
- Candidate or production deployment.

## 6. Implementation procedure

1. Confirm the working branch and starting Git state. Read the relevant repository conventions and existing release documentation.
2. Inspect `package.json`, SvelteKit/Vite configuration and the shared application layout. Identify the smallest supported build-time integration and suitable UI placement.
3. Implement the version display and focused regression tests. Avoid unrelated configuration changes.
4. Verify the development and production builds and relevant responsive layouts.
5. Update existing documentation and the task record. Report the chosen placement, version mechanism and any limitations.
6. Stop for Product Owner review.

## 7. Verification

### 7.1 Automated tests

Use the existing test infrastructure and deterministic mocked application data.

- Assert that the rendered version equals `v` followed by the actual root package version; do not hard-code the current release number in the assertion.
- Verify the display in desktop and mobile Playwright projects.
- Verify that the version remains available across Valuation and Research navigation and relevant empty/loading/error states.
- Verify that the display does not introduce a focusable control or horizontal overflow.
- Reuse existing layout and accessibility regression coverage where sufficient.
- Verify that the production build contains the expected version and that the integration does not expose unrelated package metadata.
- Confirm that no additional runtime request is introduced by the version display.

Do not contact live market-data providers or remote Cloudflare resources. Do not add a new CI job or browser project.

### 7.2 Local checks

Run the applicable repository checks:

- `npm run check`
- `npm run lint`
- `npm run build`
- `npm audit --audit-level=high`
- New and affected automated tests, including relevant Playwright layout and navigation checks.

Preserve `failOnFlakyTests`. Do not add arbitrary sleeps, increased retries, weakened assertions or timeout adjustments.

The full GitHub CI suite, Dependency Review, CodeQL and CI Gate remain mandatory after pushing.

### 7.3 Deployed verification

Carry the deployed check into TASK-056 Phase B5-4, together with TASK-075 and TASK-076 verification:

- Confirm that the candidate displays the package version of the deployed release-candidate build.
- Confirm that the indicator is readable on desktop and mobile and does not interfere with existing controls.
- Confirm that the application loads without unexpected CSP violations or browser errors.

During TASK-058, verify that production displays the expected released package version after deployment. No separate deployment is required for TASK-079.

## 8. Acceptance criteria

- [x] The version is derived automatically from the root `package.json` version.
- [x] The display preserves the complete version string with a single `v` prefix.
- [x] Development and production builds expose the correct version.
- [x] The indicator is discreet, readable and non-interactive on desktop and mobile.
- [x] The indicator remains available across relevant application states and workspaces.
- [x] Existing layout, keyboard navigation and accessibility semantics are preserved.
- [x] No additional dependency, runtime request, API or storage operation is introduced.
- [x] No unrelated package metadata or sensitive configuration is exposed.
- [x] Existing CSP, authentication and cache policies remain unchanged.
- [x] Focused regression tests and applicable local checks pass.
- [x] Documentation and ROADMAP are updated.
- [x] No unrelated application or release-process changes are introduced.

Final acceptance additionally requires successful GitHub CI and Product Owner acceptance. Deployed verification remains tracked under TASK-056 Phase B5-4 and TASK-058.

## 9. Documentation

Update existing authoritative documentation in place, where applicable:

- `ARCHITECTURE.md`: briefly describe the version source and build-time integration.
- `docs/operations/deployment.md`: include the visible package version in the existing deployment smoke check.
- `docs/ROADMAP.md`: record implementation status and pending deployed verification.
- This task record: implementation and test evidence.

Document that the package version is not a unique build identifier. Do not create a new ADR unless an actual architectural decision is required.

## 10. Constraints

- Follow existing repository conventions and keep the change minimal.
- Do not change the package version or release workflow.
- No new dependencies, API, persistence, authentication, CSP or CI changes.
- No live provider requests or remote resource modifications.
- Do not resume TASK-056 Phase B5-4 or start TASK-058.
- Do not stage, commit, push or merge without explicit authorization.

## 11. Completion report

Report:

1. The chosen version source and build-time mechanism.
2. The chosen UI placement and rationale.
3. Changed files and the actual version displayed in the tested build.
4. Desktop/mobile and automated verification results.
5. Static checks, production build and dependency audit results.
6. Any limitations or deviations.
7. Pending GitHub CI, Product Owner acceptance and deployed verification.

Mark TASK-079 Done only for local technical completion when all applicable local criteria are met. Keep CI, Product Owner acceptance and deployed verification explicitly distinguished.

Stop after TASK-079.

## 12. Implementation record (2026-12-24)

### 12.1 Version source and mechanism

- **Source.** The root `package.json` `version` field, read once by `vite.config.ts` (only that field).
- **Mechanism.** Vite's `define` replaces `__APP_VERSION__` with a string literal at build time. The
  existing build already uses Vite, so nothing was added. `define` sits at the top level of the
  config, so it covers `vite dev` (E2E and `npm run dev`), `vite build` (client bundle and the Worker
  bundle that adapter-cloudflare packages) and the Vitest projects, which extend that config. The
  constant is declared in `src/app.d.ts`; `src/lib/client/appVersion.ts` is its only consumer
  (`formatAppVersion` adds the single `v`, `APP_VERSION_LABEL` is the build's value).
- **Why not `kit.version`.** SvelteKit's `kit.version.name` identifies a deployment for update
  detection; it is not the package version, and using it would have changed that mechanism.
- No second constant, environment variable, endpoint, runtime request, storage operation or
  dependency. The package version is **not** a unique build identifier (builds with the same version
  show the same text).

### 12.2 UI placement

A plain-text `<footer class="app-footer">` after `<main>` in `src/routes/+page.svelte`, right-aligned,
0.8 rem in `--color-text-muted`. Rationale: the page shell renders it in every state (loading, empty,
error, populated) and in both workspaces without per-state code; it is an in-flow block (no fixed or
sticky region, no new layout), outside `main` (contentinfo landmark), so TASK-075's single-`main` rule is
untouched; it contains no focusable element; a visually hidden *Application version* label (the
repository's `.sr-only`) names it for assistive technology (the visible text is the version alone);
`overflow-wrap: anywhere` keeps a long prerelease suffix inside the viewport. A header placement was
considered and rejected because the specification prefers a footer and the header is the banner
landmark.

### 12.3 Changed files

- `vite.config.ts`, `src/app.d.ts`, `src/lib/client/appVersion.ts` (new), `src/routes/+page.svelte`.
- Tests: `src/lib/client/appVersion.spec.ts` (new), `tests/e2e/application-version.spec.ts` (new).
- Documentation: `ARCHITECTURE.md` (§10.5 accessibility bullet, §14 *Application version*),
  `docs/operations/deployment.md` (smoke-test step 8), `docs/ROADMAP.md` (row 15e, shortest safe path),
  this record.

No change to `package.json`, the lock file, CSP, hooks, response policy, Cloudflare configuration or CI.

### 12.4 Verification (local)

Version in the tested build: `3.2.1`, displayed as `v3.2.1` (not hard-coded in any test).

- **Unit** (`appVersion.spec.ts`): single `v` prefix, prerelease and build suffix kept exactly, and the
  injected constant equals the root `package.json` version. The complete unit suite also passed
  (`npm test`: 91 files, 2,413 tests), run once because `vite.config.ts` is shared by every Vitest
  project.
- **E2E** (`application-version.spec.ts`, 6 tests × desktop 1280 px and mobile 375 px, 12 passed):
  the expected text is derived from `package.json`. The server-rendered HTML contains it; the footer
  is present, with the accessible name `Application version v…` and the visible text `v…`, in the
  empty shell, while watchlists load, after the metadata fails, while a watchlist loads, after it fails,
  in Valuation, in Research, after switching back, and when Research summaries are unavailable. Every
  state also asserts: exactly one contentinfo landmark outside `main`, no focusable element or tab stop,
  `position: static`, text inside the viewport, no horizontal page overflow, and axe `color-contrast`
  passing on the footer. The API requests of a populated Valuation / Research session are exactly
  the three ordinary reads (`/api/watchlists`, the Watchlist view, the Research summaries): the version
  adds no request.
- **Regression E2E:** `accessibility`, `responsive-layout`, `security-headers`, `research-layout`
  and `ui-polish` specs passed (54 passed, 24 skipped by their own project guards).
- A first run of the E2E spec caught a defect in the first markup: Svelte trims the trailing space in
  `<span>Application version </span>{label}`, so assistive technology would have read
  "Application versionv3.2.1". The label and the version are now separate elements with a space between
  them, and the test asserts the combined text.
- **Production build** (`npm run build`): the client chunk contains `v${e}` applied to the literal
  `3.2.1`, and the server output contains the literal. The package name, scripts, `devDependencies`
  and other manifest fields do not appear in the built client or server output, and no `__APP_VERSION__`
  placeholder remains in the emitted code (only in a source map, which holds the original source and is
  not part of the deployed asset directory). The built Worker was also served locally
  (`npm run preview:valuation`, local `workerd`, no remote resource): `GET /` returned 200 with the
  footer `v3.2.1`, `Cache-Control: no-store` and the unchanged CSP.
- `npm run check` (0 errors, 0 warnings), `npm run lint` and `npm audit --audit-level=high`
  (0 vulnerabilities) passed.

### 12.5 Limitations and deviations

- The version is the package version only: the same version shows the same text for different builds,
  and it says nothing about the Git revision, build time or environment (by specification). Note that
  `package.json` still says `3.2.1`; reconciling version metadata for the release is TASK-058.
- No unit test inspects the production bundle; that check was done manually above and is not part of
  the automated suite (a build-output test would need a build in the unit tier).
- Vite prints a pre-existing warning about the extension-less import in `vite.config.ts`; it was not
  touched (out of scope).
- No deviation from the specification.

### 12.6 Pending

- GitHub CI (full suite, Dependency Review, CodeQL, CI Gate) for the Product Owner's pull request.
- ~~Product Owner acceptance~~ (given, [§13](#13-product-owner-acceptance-2026-12-24); conditional on CI).
- The deployed verification: the candidate's footer shows the release-candidate package version,
  readable on desktop and mobile, with no CSP violation (TASK-056 Phase B5-4); production shows the
  released version (TASK-058).

## 13. Product Owner acceptance (2026-12-24)

**Decision (Product Owner, 2026-12-24).** TASK-079 is accepted, subject to successful GitHub CI.

**Accepted.** The footer placement, the build-time version injection and the documented limitations
(12.5): the displayed value is the package version, not a unique build identifier.

**Decisions.**
- `package.json` stays unchanged for this task.
- Version reconciliation is carried into TASK-058, which must make `package.json`,
  `package-lock.json`, the application version display, the Git release tag and the GitHub release
  metadata consistent.
- Deployed verification stays within TASK-056 Phase B5-4 and TASK-058.

No additional implementation change, dependency or local investigation is requested, and no resource
is deployed.

**Still pending.**
- GitHub CI for the Product Owner's pull request; the acceptance is conditional on it.
- The deployed verification (12.6) in TASK-056 Phase B5-4 and TASK-058.

## 14. Deployed verification (TASK-056 B5-4, accepted 2026-12-24)

GitHub CI passed: PR #35 run `51586442458` and post-merge `develop` run `51588177328` (`1d76f62`). On the
redeployed candidate the footer showed `v3.2.1` for S1 and S2, the `package.json` version of the
deployed build. The Product Owner accepted it on 2026-12-24 ([TASK-056 Phase B record §22.9](056-phase-b-remote-operational-verification.md#229-b5-4-and-b6-acceptance-product-owner-2026-12-24)). The check of the released version
(`v4.0.0` in production) remains with TASK-058.
