// Bundles the storage Worker with Wrangler's own bundler in --dry-run mode, for the
// cross-script integration project. --dry-run never contacts Cloudflare and uploads
// nothing; the output goes to .wrangler/integration/ (git-ignored, created fresh;
// existing .wrangler/state is never touched).
//
// The --outdir MUST be absolute: Wrangler resolves a relative --outdir against the
// directory of the config file (src/research-store/), not the working directory.
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

export const BUNDLE_DIRECTORY = resolve('.wrangler/integration/research-store-bundle');

rmSync(BUNDLE_DIRECTORY, { recursive: true, force: true });
mkdirSync(BUNDLE_DIRECTORY, { recursive: true });
const result = spawnSync(
	'npx',
	[
		'wrangler',
		'deploy',
		'--dry-run',
		'-c',
		'src/research-store/wrangler.jsonc',
		'--outdir',
		BUNDLE_DIRECTORY
	],
	{ stdio: 'inherit' }
);
process.exit(result.status ?? 1);
