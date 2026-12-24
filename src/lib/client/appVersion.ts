/**
 * The application version shown in the page footer (TASK-079). The value is the root
 * `package.json` version, injected at build time (`define` in `vite.config.ts`); it identifies the
 * package version, not a unique build or Git revision.
 */

/** The package version with a single `v` prefix; the version itself, prerelease suffix included, is kept exactly. */
export function formatAppVersion(version: string): string {
	return `v${version}`;
}

export const APP_VERSION_LABEL = formatAppVersion(__APP_VERSION__);
