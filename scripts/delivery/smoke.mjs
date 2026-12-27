// Bounded post-deployment smoke tests (TASK-065, ADR-018). At most 12 read-only GET requests with
// explicit timeouts, manual redirects and sanitized details (paths and policy facts; never hostnames,
// bodies, cookies, tokens or redirect targets). No production write, review or market-data call.
//
// Authenticated coverage uses a Cloudflare Access service token (document level). Its Access JWT has
// an empty `sub`, which the application's identity policy rejects (ARCHITECTURE.md, "Authentication
// and user identity"): the machine passes Access but never becomes a user. `/api` must therefore
// answer the application's own 401; any other answer stops the suite without reading the body. The
// authenticated data path and Research reachability are reported as unavailable.
//
// The expected document policy is the committed one (single source): the CSP directives and the
// security headers are imported from the application modules that produce them.
import { DOCUMENT_CSP_DIRECTIVES } from '../../src/lib/server/api/contentSecurityPolicy.ts';
import {
	API_RESPONSE_HEADERS,
	BASELINE_SECURITY_HEADERS,
	DOCUMENT_RESPONSE_HEADERS
} from '../../src/lib/server/api/responseSecurity.ts';

const TIMEOUT_MS = 10_000;

/** The adapter's policy for hashed assets: `public, immutable, max-age=31536000`. */
export function isImmutableCachePolicy(value) {
	const directives = value.split(',').map((part) => part.trim().toLowerCase());
	return ['public', 'immutable', 'max-age=31536000'].every((item) => directives.includes(item));
}

/** @param {{ accountSubdomain: string, appVersionId: string, storeVersionId: string }} input */
export function smokeTargets({ accountSubdomain, appVersionId, storeVersionId }) {
	if (!/^[a-z0-9-]+$/.test(accountSubdomain)) throw new Error('smokeTargets: invalid subdomain');
	const prefix = (id) => {
		if (!/^[0-9a-f]{8}/.test(id ?? '')) throw new Error('smokeTargets: invalid version ID');
		return id.slice(0, 8);
	};
	return {
		app: `https://watchlist.${accountSubdomain}.workers.dev`,
		store: `https://watchlist-research-store.${accountSubdomain}.workers.dev`,
		appPreview: `https://${prefix(appVersionId)}-watchlist.${accountSubdomain}.workers.dev`,
		storePreview: `https://${prefix(storeVersionId)}-watchlist-research-store.${accountSubdomain}.workers.dev`
	};
}

/**
 * The displayed version of the application version element, matched against its exact server-rendered
 * markup (`src/routes/+page.svelte`; only Svelte's scoping classes may vary). Inspection only: nothing
 * is stripped or rewritten. Any other markup, or more than one element, yields `undefined`, so the
 * check fails closed.
 */
const VERSION_ELEMENT =
	/<p class="app-version(?: [\w-]+)*"><span class="sr-only">Application version<\/span> <span>([^<]*)<\/span><\/p>/g;

export function versionElementText(html) {
	const matches = [...html.matchAll(VERSION_ELEMENT)];
	return matches.length === 1 ? matches[0][1] : undefined;
}

/**
 * Cloudflare's error 1042 for a disabled `workers.dev` or preview URL, as plain text
 * (`error code: 1042`) or on its HTML error page (`class="cf-error-code"`). Diagnostic only: the
 * wording of Cloudflare's error page is not a delivery condition. Inspection only.
 */
const CLOUDFLARE_1042 = /\berror code: 1042\b|class="cf-error-code"[^>]*>\s*1042\s*</;

export function hasCloudflare1042Marker(body) {
	return CLOUDFLARE_1042.test(body);
}

/**
 * The first hashed asset the document references. SvelteKit emits relative references
 * (`./_app/immutable/...`, `paths.relative`) and root-relative ones (`/_app/immutable/...`). The
 * reference is resolved against the document path `/`. Only a same-origin path that is still under
 * `/_app/immutable/` after resolution qualifies, so a reference to another host, a protocol-relative
 * URL or a `..` escape yields `undefined` and the check fails closed. Inspection only.
 */
const IMMUTABLE_ASSET = /(?:src|href)="(\.?\/_app\/immutable\/[^"?#]+\.(?:js|css))"/;

export function immutableAssetPath(html) {
	const reference = IMMUTABLE_ASSET.exec(html)?.[1];
	if (!reference) return undefined;
	const base = 'https://document.invalid/';
	const url = new URL(reference, base);
	return url.origin === new URL(base).origin && url.pathname.startsWith('/_app/immutable/')
		? url.pathname
		: undefined;
}

const quote = (source) => (/^[a-z][a-z0-9+.-]*:$/.test(source) ? source : `'${source}'`);

/**
 * The enforced document CSP equals the committed directives, with exactly one nonce, in
 * `script-src`, and every script element in the document carries that nonce.
 * @returns {string[]} the deviations (empty when the policy holds)
 */
export function documentPolicyDeviations(csp, html) {
	const directives = new Map(
		csp
			.split(';')
			.map((part) => part.trim().split(/\s+/))
			.filter(([name]) => name)
			.map(([name, ...sources]) => [name.toLowerCase(), sources])
	);
	const deviations = [];
	const expected = Object.entries(DOCUMENT_CSP_DIRECTIVES);
	if (directives.size !== expected.length) deviations.push('CSP directive set');
	let nonce;
	for (const [name, sources] of expected) {
		const actual = directives.get(name) ?? [];
		const nonces = actual.filter((source) => /^'nonce-[A-Za-z0-9+/_=-]+'$/.test(source));
		const rest = actual.filter((source) => !nonces.includes(source)).sort();
		if (name === 'script-src') {
			if (nonces.length === 1) nonce = nonces[0].slice(7, -1);
			else deviations.push('CSP script-src nonce');
		} else if (nonces.length > 0) {
			deviations.push(`CSP ${name} nonce`);
		}
		if (JSON.stringify(rest) !== JSON.stringify(sources.map(quote).sort())) {
			deviations.push(`CSP ${name}`);
		}
	}
	const scripts = [...html.matchAll(/<script\b[^>]*>/gi)].map((match) => match[0]);
	if (
		!nonce ||
		scripts.length === 0 ||
		!scripts.every((tag) => /\snonce="([^"]*)"/.exec(tag)?.[1] === nonce)
	) {
		deviations.push('script nonce equals the CSP nonce');
	}
	return deviations;
}

/**
 * @param {{
 *   fetch?: typeof fetch,
 *   targets: ReturnType<typeof smokeTargets>,
 *   version: string,
 *   serviceToken?: { id?: string, secret?: string },
 *   privateEndpointsDisabled?: boolean,
 *   sleep?: (ms: number) => Promise<void>,
 *   propagationAttempts?: number,
 *   propagationDelayMs?: number
 * }} options
 * @returns {Promise<{ ok: boolean, stopped: boolean, authenticatedCoverage: string,
 *   checks: Array<{ id: string, label: string, status: 'pass' | 'fail' | 'unavailable',
 *                   detail: string, mandatory: boolean }> }>}
 */
export async function runSmokeTests({
	fetch = globalThis.fetch,
	targets,
	version,
	serviceToken,
	privateEndpointsDisabled = false,
	sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
	propagationAttempts = 5,
	propagationDelayMs = 15_000
}) {
	const serviceHeaders =
		serviceToken?.id && serviceToken?.secret
			? { 'cf-access-client-id': serviceToken.id, 'cf-access-client-secret': serviceToken.secret }
			: undefined;
	const checks = [];
	const record = (id, label, passed, detail, mandatory = true) =>
		checks.push({ id, label, status: passed ? 'pass' : 'fail', detail, mandatory });
	const unavailable = (id, label, detail, mandatory = true) =>
		checks.push({ id, label, status: 'unavailable', detail, mandatory });
	const result = (stopped = false) => ({
		ok: !stopped && checks.every((item) => !item.mandatory || item.status === 'pass'),
		stopped,
		authenticatedCoverage: serviceHeaders ? 'document level (data path unavailable)' : 'none',
		checks
	});

	const get = async (url, headers = {}) => {
		try {
			return await fetch(url, {
				method: 'GET',
				redirect: 'manual',
				headers,
				signal: AbortSignal.timeout(TIMEOUT_MS)
			});
		} catch (error) {
			return { error: error?.name === 'TimeoutError' ? 'timed out' : 'network error' };
		}
	};
	const text = async (response) => {
		try {
			return await response.text();
		} catch {
			return '';
		}
	};
	const discard = (response) => response.body?.cancel?.().catch(() => {});

	// 1. Access protects the application and the API (unauthenticated).
	for (const [id, path] of [
		['access-document', '/'],
		['access-api', '/api/watchlists']
	]) {
		const response = await get(`${targets.app}${path}`);
		let redirect = false;
		if (!response.error && [302, 303, 307].includes(response.status)) {
			try {
				const target = new URL(response.headers.get('location') ?? '');
				redirect =
					target.protocol === 'https:' && target.hostname.endsWith('.cloudflareaccess.com');
			} catch {
				redirect = false;
			}
		}
		if (!response.error) await discard(response);
		record(
			id,
			`Unauthenticated ${path} is redirected to Access`,
			redirect,
			response.error ?? `HTTP ${response.status}${redirect ? ' to the Access login' : ''}`
		);
	}

	// 2. Private storage Worker and disabled preview URLs (edge view). The mandatory preflight
	// establishes that they are disabled: the live Workers subdomain settings (`app-exposure`,
	// `store-exposure`) and the committed configuration that the deployment applies. The edge must
	// agree with HTTP 404. A 404 alone proves nothing, because the storage Worker itself answers 404,
	// so without the preflight's confirmation the check fails. The 1042 marker is a diagnostic only.
	for (const [id, url, label] of [
		['store-private', `${targets.store}/`, 'Storage Worker on workers.dev is unreachable'],
		['store-preview', `${targets.storePreview}/`, 'Storage Worker preview URL is unreachable'],
		['app-preview', `${targets.appPreview}/`, 'Application preview URL is unreachable']
	]) {
		const response = await get(url);
		if (response.error) {
			record(id, label, false, response.error);
			continue;
		}
		const marker = hasCloudflare1042Marker(await text(response));
		// Sanitized evidence only: status, media type and facts, never the body.
		const mediaType = (response.headers.get('content-type') ?? 'no type').split(';')[0];
		record(
			id,
			label,
			response.status === 404 && privateEndpointsDisabled,
			[
				`HTTP ${response.status} (${mediaType})`,
				privateEndpointsDisabled
					? 'disabled per preflight'
					: 'not confirmed disabled by the preflight',
				...(marker ? ['Cloudflare 1042'] : [])
			].join(', ')
		);
	}

	// 3. Authenticated checks with the machine identity. Its credentials go only to the application
	// origin, never to a redirect target or any other host.
	const appOrigin = new URL(targets.app).origin;
	const authorized = (path) => {
		const url = new URL(path, appOrigin);
		if (url.origin !== appOrigin) throw new Error('credential destination outside the application');
		return get(url.href, serviceHeaders);
	};

	if (!serviceHeaders) {
		for (const [id, label] of [
			['document', 'Authenticated document'],
			['immutable-asset', 'Immutable asset cache policy'],
			['api-machine', 'Machine identity is not a user']
		]) {
			unavailable(id, label, 'no Access service token configured');
		}
	} else {
		let document;
		let html = '';
		for (let attempt = 1; attempt <= propagationAttempts; attempt += 1) {
			document = await authorized('/');
			html = document.error || document.status !== 200 ? '' : await text(document);
			if (!document.error && document.status !== 200) await discard(document);
			if (versionElementText(html) === `v${version}`) break;
			if (attempt < propagationAttempts) await sleep(propagationDelayMs);
		}
		if (document.error || document.status !== 200) {
			record(
				'document',
				'Authenticated document',
				false,
				document.error ?? `HTTP ${document.status}`
			);
		} else {
			const header = (name) => document.headers.get(name) ?? '';
			const deviations = [
				...(versionElementText(html) === `v${version}` ? [] : [`version element v${version}`]),
				...(/<title>[^<]+<\/title>/.test(html) ? [] : ['title']),
				...(/<main[\s>]/.test(html) ? [] : ['main landmark']),
				...(header('content-type').split(';')[0].trim().toLowerCase() === 'text/html'
					? []
					: ['HTML']),
				...Object.entries({ ...BASELINE_SECURITY_HEADERS, ...DOCUMENT_RESPONSE_HEADERS })
					.filter(([name, value]) => header(name) !== value)
					.map(([name]) => name),
				...(document.headers.has('content-security-policy-report-only')
					? ['CSP not report-only']
					: []),
				...documentPolicyDeviations(header('content-security-policy'), html)
			];
			record(
				'document',
				'Authenticated document',
				deviations.length === 0,
				deviations.length === 0
					? `version element v${version}, title, main, no-store, committed CSP with matching script nonce, security headers`
					: `deviates: ${deviations.join(', ')}`
			);
		}

		const asset = immutableAssetPath(html);
		if (!asset) {
			record(
				'immutable-asset',
				'Immutable asset cache policy',
				false,
				'no immutable asset referenced'
			);
		} else {
			const response = await authorized(asset);
			const cache = response.error ? '' : (response.headers.get('cache-control') ?? '');
			if (!response.error) await discard(response);
			record(
				'immutable-asset',
				'Immutable asset cache policy',
				!response.error && response.status === 200 && isImmutableCachePolicy(cache),
				response.error ?? `HTTP ${response.status}, Cache-Control ${cache || 'absent'}`
			);
		}

		// The machine identity reaches the application but must never become a user: the status is
		// checked first, and only the expected 401 body (an error code, no user data) is read.
		const api = await authorized('/api/watchlists');
		const label = 'Machine identity is not a user (application 401)';
		if (api.error) {
			record('api-machine', label, false, api.error);
		} else if (api.status !== 401) {
			await discard(api);
			const accessed = api.status >= 200 && api.status < 300;
			record(
				'api-machine',
				label,
				false,
				accessed
					? `HTTP ${api.status}: the machine identity was accepted as a user; body not read, suite stopped (security incident)`
					: `HTTP ${api.status}; body not read`
			);
			if (accessed) return result(true);
		} else {
			let code;
			try {
				code = (await api.json())?.error?.code;
			} catch {
				code = undefined;
			}
			const headersMatch = Object.entries({
				...BASELINE_SECURITY_HEADERS,
				...API_RESPONSE_HEADERS
			}).every(([name, value]) => api.headers.get(name) === value);
			record(
				'api-machine',
				label,
				code === 'UNAUTHENTICATED' && headersMatch,
				`HTTP 401${code ? ` ${code}` : ''}${headersMatch ? ', API security headers' : ', API security headers deviate'}`
			);
		}
	}

	unavailable(
		'authenticated-data',
		'Authenticated API data path (KV read)',
		'no isolated machine user exists; the service identity is rejected by design',
		false
	);
	unavailable(
		'research-reachability',
		'Research storage reachability',
		'requires an authenticated user; not safely supported',
		false
	);
	return result();
}
