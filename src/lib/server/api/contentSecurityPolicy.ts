/**
 * Enforced Content-Security-Policy for application documents (TASK-072, SDI-04), applied through
 * SvelteKit's native `csp` option in `vite.config.ts`. Everything the page loads is same-origin:
 * bundled scripts and styles, `fetch` to `/api` and the favicon, which Vite inlines as a `data:`
 * URL. SvelteKit adds a per-response nonce to the inline scripts it generates (`mode: 'auto'`).
 * In `vite dev` only, SvelteKit itself adds 'unsafe-inline' to the style directives for Vite's
 * injected <style> elements; the production policy has no 'unsafe-inline', no 'unsafe-eval' and
 * no wildcard.
 */

/**
 * SvelteKit's route announcer (`@sveltejs/kit` `runtime/components/root.svelte`), an accessibility
 * live region the client inserts after hydration, carries this inline `style` attribute.
 * `style-src-attr` admits exactly this value by hash ('unsafe-hashes' applies the hash to style
 * attributes); any other inline style attribute stays blocked. `contentSecurityPolicy.spec.ts`
 * fails if a SvelteKit upgrade changes the value.
 */
export const SVELTEKIT_ANNOUNCER_STYLE =
	'position: absolute; left: 0; top: 0; clip: rect(0 0 0 0); clip-path: inset(50%); overflow: hidden; white-space: nowrap; width: 1px; height: 1px';
export const SVELTEKIT_ANNOUNCER_STYLE_HASH = 'sha256-S8qMpvofolR8Mpjy4kQvEm7m1q8clzU4dfDH0AmvZjo=';

export const DOCUMENT_CSP_DIRECTIVES = {
	'default-src': ['self'],
	'script-src': ['self'],
	'style-src': ['self'],
	'style-src-attr': ['unsafe-hashes', SVELTEKIT_ANNOUNCER_STYLE_HASH],
	'img-src': ['self', 'data:'],
	'font-src': ['self'],
	'connect-src': ['self'],
	'object-src': ['none'],
	'base-uri': ['self'],
	'form-action': ['self'],
	'frame-ancestors': ['none']
} as const;
