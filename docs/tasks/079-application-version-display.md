# TASK-079 — Application Version Display

## 1. Metadata

| Field | Value |
|---|---|
| Task | TASK-079 |
| Status | Ready |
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

- [ ] The version is derived automatically from the root `package.json` version.
- [ ] The display preserves the complete version string with a single `v` prefix.
- [ ] Development and production builds expose the correct version.
- [ ] The indicator is discreet, readable and non-interactive on desktop and mobile.
- [ ] The indicator remains available across relevant application states and workspaces.
- [ ] Existing layout, keyboard navigation and accessibility semantics are preserved.
- [ ] No additional dependency, runtime request, API or storage operation is introduced.
- [ ] No unrelated package metadata or sensitive configuration is exposed.
- [ ] Existing CSP, authentication and cache policies remain unchanged.
- [ ] Focused regression tests and applicable local checks pass.
- [ ] Documentation and ROADMAP are updated.
- [ ] No unrelated application or release-process changes are introduced.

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
