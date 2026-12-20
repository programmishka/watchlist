import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
	DOCUMENT_CSP_DIRECTIVES,
	SVELTEKIT_ANNOUNCER_STYLE,
	SVELTEKIT_ANNOUNCER_STYLE_HASH
} from './contentSecurityPolicy';

/** The installed SvelteKit root component, which renders the route announcer. */
function installedSvelteKitRoot(): string {
	const kitPackage = createRequire(import.meta.url).resolve('@sveltejs/kit/package.json');
	return readFileSync(join(dirname(kitPackage), 'src/runtime/components/root.svelte'), 'utf8');
}

describe('document Content-Security-Policy (TASK-072)', () => {
	it('admits exactly the style attribute of the installed SvelteKit route announcer', () => {
		const announcer = installedSvelteKitRoot().match(
			/id="svelte-announcer"[\s\S]*?\sstyle="([^"]*)"/
		);

		// A SvelteKit upgrade that changes this attribute must update the constant and its hash;
		// otherwise the production CSP blocks the announcer's styling (TASK-072 task record).
		expect(announcer?.[1]).toBe(SVELTEKIT_ANNOUNCER_STYLE);
		const hash = createHash('sha256').update(SVELTEKIT_ANNOUNCER_STYLE).digest('base64');
		expect(SVELTEKIT_ANNOUNCER_STYLE_HASH).toBe(`sha256-${hash}`);
		expect(DOCUMENT_CSP_DIRECTIVES['style-src-attr']).toEqual([
			'unsafe-hashes',
			SVELTEKIT_ANNOUNCER_STYLE_HASH
		]);
	});

	it('contains no blanket inline, eval or wildcard source', () => {
		for (const values of Object.values(DOCUMENT_CSP_DIRECTIVES)) {
			for (const value of values) {
				expect(['unsafe-inline', 'unsafe-eval', '*', 'https:', 'http:']).not.toContain(value);
			}
		}
	});

	it('denies framing, plugins and foreign base URLs', () => {
		expect(DOCUMENT_CSP_DIRECTIVES['frame-ancestors']).toEqual(['none']);
		expect(DOCUMENT_CSP_DIRECTIVES['object-src']).toEqual(['none']);
		expect(DOCUMENT_CSP_DIRECTIVES['base-uri']).toEqual(['self']);
		expect(DOCUMENT_CSP_DIRECTIVES['default-src']).toEqual(['self']);
	});
});
