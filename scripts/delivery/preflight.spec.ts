import { experimental_readRawConfig } from 'wrangler';
import { describe, expect, it } from 'vitest';
import { createCloudflareClient, createGitHubClient } from './http.mjs';
import {
	checkCommittedConfiguration,
	collectProductionState,
	evaluatePreflight,
	matchesExpected,
	privateEndpointsDisabled
} from './preflight.mjs';

const APP_VERSION = '11111111-1111-4111-8111-111111111111';
const STORE_VERSION = '22222222-2222-4222-8222-222222222222';
const SECRET_VALUE = 'never-print-this-secret-value';
const EMAIL = 'owner@example.invalid';
const COMMIT = 'c'.repeat(40);
const LABEL = `Watchlist 4.1.0 (${'c'.repeat(12)})`;

/** The raw Wrangler fields the edits below change. */
type RawConfig = {
	migrations: unknown[];
	kv_namespaces: unknown[];
	[field: string]: unknown;
};
type Config = { rawConfig: RawConfig; redirected: boolean };

/** This repository's committed configurations, read by Wrangler itself (as the preflight does). */
function readConfigs(): { app: Config; store: Config } {
	const read = (config: string): Config => {
		const { rawConfig, redirected } = experimental_readRawConfig({ config });
		return { rawConfig: structuredClone(rawConfig) as unknown as RawConfig, redirected };
	};
	return { app: read('wrangler.jsonc'), store: read('src/research-store/wrangler.jsonc') };
}
const committed = checkCommittedConfiguration(readConfigs());
const KV_ID = committed.kvNamespaceId as string;

type Responses = Record<string, unknown>;

function productionResponses(): Responses {
	const deployments = (versionId: string) => ({
		deployments: [
			{ id: 'd', versions: [{ version_id: versionId, percentage: 100 }], author_email: EMAIL }
		]
	});
	return {
		'/workers/scripts/watchlist/deployments': deployments(APP_VERSION),
		'/workers/scripts/watchlist-research-store/deployments': deployments(STORE_VERSION),
		[`/workers/scripts/watchlist/versions/${APP_VERSION}`]: {
			metadata: { author_email: EMAIL },
			annotations: { 'workers/message': `${LABEL}, production delivery` },
			resources: {
				bindings: [
					{ type: 'kv_namespace', name: 'WATCHLIST_KV', namespace_id: KV_ID },
					{
						type: 'durable_object_namespace',
						name: 'RESEARCH_STORE',
						class_name: 'ResearchStore',
						script_name: 'watchlist-research-store'
					},
					{ type: 'plain_text', name: 'RESEARCH_STORE_JURISDICTION', text: 'eu' },
					{ type: 'secret_text', name: 'ACCESS_AUD', text: SECRET_VALUE },
					{ type: 'secret_text', name: 'ACCESS_TEAM_DOMAIN', text: SECRET_VALUE },
					{ type: 'assets', name: 'ASSETS' }
				]
			}
		},
		[`/workers/scripts/watchlist-research-store/versions/${STORE_VERSION}`]: {
			annotations: { 'workers/message': `${LABEL}, production delivery` },
			resources: {
				bindings: [
					{ type: 'durable_object_namespace', name: 'RESEARCH_STORE', class_name: 'ResearchStore' },
					{ type: 'secret_text', name: 'RESEARCH_STORE_RECOVERY_EPOCH', text: SECRET_VALUE },
					{ type: 'secret_text', name: 'RESEARCH_STORE_HOLD', text: SECRET_VALUE }
				]
			}
		},
		'/workers/scripts/watchlist/subdomain': { enabled: true, previews_enabled: false },
		'/workers/scripts/watchlist-research-store/subdomain': {
			enabled: false,
			previews_enabled: false
		},
		'/workers/scripts/watchlist/schedules': { schedules: [] },
		'/workers/scripts/watchlist-research-store/schedules': { schedules: [] },
		'/workers/scripts': [
			{ id: 'watchlist', routes: null },
			{ id: 'watchlist-research-store', routes: [] },
			{ id: 'unrelated', routes: [{ pattern: 'example.com/*' }] }
		],
		'/workers/durable_objects/namespaces?per_page=100': [
			{ script: 'watchlist-research-store', class: 'ResearchStore', use_sqlite: true }
		],
		'/workers/domains': []
	};
}

/** Behaves like the real client: `list` refuses anything that is not an array. */
function fakeCloudflare(responses: Responses) {
	const get = async (path: string) => {
		if (!(path in responses)) throw new Error(`GET ${path} failed: HTTP 403`);
		return responses[path];
	};
	return {
		get,
		list: async (path: string) => {
			const result = await get(path);
			if (!Array.isArray(result)) throw new Error(`GET ${path}: unexpected response shape`);
			return result;
		}
	};
}

async function evaluate(
	change: (responses: Responses) => void = () => {},
	options: {
		deliveryState?: string;
		expected?: { app: string; store: string; source: string };
		provenance?: { version: string; sha: string };
	} = {}
) {
	const responses = productionResponses();
	change(responses);
	const state = await collectProductionState(fakeCloudflare(responses));
	return {
		state,
		result: evaluatePreflight({
			state,
			committed,
			expected: options.expected ?? { app: APP_VERSION, store: STORE_VERSION, source: 'record' },
			deliveryState: options.deliveryState ?? 'open',
			provenance: options.provenance
		})
	};
}

function failed(result: { checks: Array<{ id: string; status: string }> }) {
	return result.checks.filter((item) => item.status === 'fail').map((item) => item.id);
}

describe('committed configuration (Wrangler reader)', () => {
	it('this repository passes its own checks', () => {
		expect(committed.checks.map((item) => item.status)).toEqual(['pass', 'pass']);
	});

	const edits: Array<[string, (configs: { app: Config; store: Config }) => void]> = [
		[
			'a new Durable Object migration',
			(c) => c.store.rawConfig.migrations.push({ tag: 'v2', deleted_classes: ['ResearchStore'] })
		],
		['a Cron Trigger', (c) => (c.store.rawConfig.triggers = { crons: ['* * * * *'] })],
		['a public storage Worker', (c) => (c.store.rawConfig.workers_dev = true)],
		['a route', (c) => (c.app.rawConfig.routes = ['example.com/*'])],
		['another KV binding', (c) => c.app.rawConfig.kv_namespaces.push({ binding: 'X', id: 'y' })],
		[
			'another jurisdiction',
			(c) => (c.app.rawConfig.vars = { RESEARCH_STORE_JURISDICTION: 'fedramp' })
		],
		['an environment override', (c) => (c.app.rawConfig.env = { staging: {} })],
		['a redirected deploy configuration', (c) => (c.app.redirected = true)]
	];
	it.each(edits)('refuses %s before any write', (_name, edit) => {
		const configs = readConfigs();
		edit(configs);
		const result = checkCommittedConfiguration(configs);
		expect(result.checks.some((item) => item.status === 'fail')).toBe(true);
	});
});

describe('production preflight', () => {
	it('passes for the expected production state and reports headroom as unavailable', async () => {
		const { result } = await evaluate();
		expect(failed(result)).toEqual([]);
		expect(result.ok).toBe(true);
		expect(result.checks.find((item) => item.id === 'headroom')?.status).toBe('unavailable');
	});

	it('never keeps a Secret value or an e-mail address in the collected state or the report', async () => {
		const serialized = JSON.stringify(await evaluate());
		expect(serialized).not.toContain(SECRET_VALUE);
		expect(serialized).not.toContain(EMAIL);
	});

	it('stops while the delivery interlock is not open', async () => {
		for (const deliveryState of ['frozen', '', 'OPEN']) {
			const { result } = await evaluate(() => {}, { deliveryState });
			expect(failed(result)).toEqual(['delivery-interlock']);
		}
	});

	it('stops during an active recovery: plan Secret or Cron Trigger present', async () => {
		const plan = await evaluate((responses) => {
			const version = responses[
				`/workers/scripts/watchlist-research-store/versions/${STORE_VERSION}`
			] as { resources: { bindings: unknown[] } };
			version.resources.bindings.push({
				type: 'secret_text',
				name: 'RESEARCH_STORE_RECOVERY_PLAN'
			});
		});
		expect(failed(plan.result)).toEqual(['store-recovery', 'store-bindings']);
		const cron = await evaluate((responses) => {
			responses['/workers/scripts/watchlist-research-store/schedules'] = {
				schedules: [{ cron: '* * * * *' }]
			};
		});
		expect(failed(cron.result)).toEqual(['store-cron']);
	});

	it('detects a Secret change since the last delivery (hold or epoch set): the active version differs', async () => {
		const { result } = await evaluate(() => {}, {
			expected: {
				app: APP_VERSION,
				store: '33333333-3333-4333-8333-333333333333',
				source: 'record'
			}
		});
		expect(failed(result)).toEqual(['store-version']);
	});

	it('stops when traffic is split between versions', async () => {
		const { result } = await evaluate((responses) => {
			responses['/workers/scripts/watchlist/deployments'] = {
				deployments: [
					{
						versions: [
							{ version_id: APP_VERSION, percentage: 50 },
							{ version_id: STORE_VERSION, percentage: 50 }
						]
					}
				]
			};
		});
		expect(failed(result)).toContain('app-version');
	});

	it('stops for wrong bindings: candidate KV namespace, other jurisdiction, missing Secret, extra binding', async () => {
		const path = `/workers/scripts/watchlist/versions/${APP_VERSION}`;
		type Bindings = Array<Record<string, unknown>>;
		const edits: Array<(bindings: Bindings) => void> = [
			(bindings) => (bindings[0].namespace_id = 'candidate'),
			(bindings) => (bindings[2].text = 'fedramp'),
			(bindings) => bindings.splice(3, 1),
			(bindings) => bindings.push({ type: 'd1', name: 'DB' })
		];
		for (const edit of edits) {
			const { result } = await evaluate((responses) =>
				edit((responses[path] as { resources: { bindings: Bindings } }).resources.bindings)
			);
			expect(failed(result)).toEqual(['app-bindings']);
		}
	});

	it('confirms the private endpoints as disabled only when the whole preflight passes with live and committed exposure checks', async () => {
		expect(privateEndpointsDisabled((await evaluate()).result)).toBe(true);
		for (const [store, app] of [
			[
				{ enabled: true, previews_enabled: false },
				{ enabled: true, previews_enabled: false }
			],
			[
				{ enabled: false, previews_enabled: true },
				{ enabled: true, previews_enabled: false }
			],
			[
				{ enabled: false, previews_enabled: false },
				{ enabled: true, previews_enabled: true }
			]
		]) {
			const { result } = await evaluate((responses) => {
				responses['/workers/scripts/watchlist-research-store/subdomain'] = store;
				responses['/workers/scripts/watchlist/subdomain'] = app;
			});
			expect(privateEndpointsDisabled(result)).toBe(false);
		}
		const unreadable = await evaluate(
			(responses) => delete responses['/workers/scripts/watchlist/subdomain']
		);
		expect(privateEndpointsDisabled(unreadable.result)).toBe(false);
		const frozen = await evaluate(() => {}, { deliveryState: 'frozen' });
		expect(privateEndpointsDisabled(frozen.result)).toBe(false);
		const { result } = await evaluate();
		const withoutCommitted = {
			...result,
			checks: result.checks.filter((item) => item.id !== 'committed-store-config')
		};
		expect(privateEndpointsDisabled(withoutCommitted)).toBe(false);
	});

	it('stops when either Worker is exposed: workers.dev, a route or a Custom Domain', async () => {
		const { result } = await evaluate((responses) => {
			responses['/workers/scripts/watchlist-research-store/subdomain'] = {
				enabled: true,
				previews_enabled: false
			};
			responses['/workers/scripts'] = [
				{ id: 'watchlist', routes: [{ pattern: 'example.com/*', script: 'watchlist' }] },
				{ id: 'watchlist-research-store', routes: null }
			];
			responses['/workers/domains'] = [{ service: 'watchlist-research-store' }];
		});
		expect(failed(result)).toEqual(['store-exposure', 'routes', 'custom-domains']);
	});

	const malformed: Array<[string, (responses: Responses) => void, string]> = [
		[
			'an unreadable endpoint',
			(r) => delete r['/workers/scripts/watchlist-research-store/schedules'],
			'store-cron'
		],
		['a non-list Custom Domain response', (r) => (r['/workers/domains'] = {}), 'custom-domains'],
		[
			'a script list without the Worker',
			(r) => (r['/workers/scripts'] = [{ id: 'watchlist', routes: null }]),
			'routes'
		],
		[
			'a script without a routes field',
			(r) => (r['/workers/scripts'] = [{ id: 'watchlist' }, { id: 'watchlist-research-store' }]),
			'routes'
		],
		[
			'schedules without a list',
			(r) => (r['/workers/scripts/watchlist/schedules'] = {}),
			'app-cron'
		],
		[
			'a subdomain response without flags',
			(r) => (r['/workers/scripts/watchlist/subdomain'] = {}),
			'app-exposure'
		],
		[
			'deployments without a list',
			(r) => (r['/workers/scripts/watchlist/deployments'] = {}),
			'app-version'
		],
		[
			'bindings without a list',
			(r) => (r[`/workers/scripts/watchlist/versions/${APP_VERSION}`] = { resources: {} }),
			'app-bindings'
		],
		[
			'a namespace response that is not a list',
			(r) => (r['/workers/durable_objects/namespaces?per_page=100'] = null),
			'store-namespace'
		]
	];
	it.each(malformed)('fails closed on %s, never reading it as empty', async (_name, change, id) => {
		const { result } = await evaluate(change);
		expect(result.ok).toBe(false);
		expect(failed(result)).toContain(id);
	});

	it('refuses a malformed Custom Domain entry instead of reading it as not ours', async () => {
		for (const entry of [{}, { service: '' }, { hostname: 'app.example' }, null]) {
			const { result } = await evaluate((responses) => {
				responses['/workers/domains'] = [entry];
			});
			expect(failed(result)).toEqual(['custom-domains']);
		}
	});

	it('reconciles only versions whose deployment message names the reconciled release and commit', async () => {
		const provenance = { version: '4.1.0', sha: COMMIT };
		const appVersion = `/workers/scripts/watchlist/versions/${APP_VERSION}`;
		const ok = await evaluate(() => {}, { provenance });
		expect(failed(ok.result)).toEqual([]);
		expect(ok.result.checks.map((item) => item.id)).toContain('store-provenance');

		const otherCommit = await evaluate(() => {}, {
			provenance: { version: '4.1.0', sha: 'd'.repeat(40) }
		});
		expect(failed(otherCommit.result)).toEqual(['app-provenance', 'store-provenance']);
		const otherVersion = await evaluate(() => {}, {
			provenance: { version: '4.1.1', sha: COMMIT }
		});
		expect(failed(otherVersion.result)).toEqual(['app-provenance', 'store-provenance']);

		const noMessage = await evaluate(
			(responses) => delete (responses[appVersion] as Record<string, unknown>).annotations,
			{ provenance }
		);
		expect(failed(noMessage.result)).toEqual(['app-provenance']);
	});

	it('checks provenance only for a reconciliation', async () => {
		const { result } = await evaluate((responses) => {
			delete (
				responses[`/workers/scripts/watchlist/versions/${APP_VERSION}`] as Record<string, unknown>
			).annotations;
		});
		expect(result.ok).toBe(true);
		expect(result.checks.map((item) => item.id)).not.toContain('app-provenance');
	});

	it('matches the bootstrap baseline by its recorded prefix and every other expectation exactly', () => {
		expect(matchesExpected(APP_VERSION, '11111111')).toBe(true);
		expect(matchesExpected(APP_VERSION, APP_VERSION)).toBe(true);
		expect(matchesExpected(APP_VERSION, '1111111')).toBe(false);
		expect(matchesExpected(APP_VERSION, STORE_VERSION)).toBe(false);
		expect(matchesExpected(APP_VERSION, '')).toBe(false);
	});
});

describe('API clients', () => {
	const TOKEN = 'cf-token-value';
	const ACCOUNT = 'account-identifier-value';
	const respond =
		(body: unknown, status = 200) =>
		async () =>
			new Response(JSON.stringify(body), { status });

	it('Cloudflare errors carry a path template, status and codes only', async () => {
		const client = createCloudflareClient({
			token: TOKEN,
			accountId: ACCOUNT,
			fetch: respond(
				{ success: false, errors: [{ code: 10000, message: `token ${TOKEN} for ${EMAIL}` }] },
				403
			)
		});
		const error = await client
			.get('/workers/scripts/watchlist/deployments')
			.catch((caught: Error) => caught);
		expect(error.message).toBe(
			'GET /accounts/{account}/workers/scripts/watchlist/deployments failed: HTTP 403 (codes 10000)'
		);
		for (const secret of [TOKEN, ACCOUNT, EMAIL]) expect(error.message).not.toContain(secret);
	});

	it('network failures are reported without the URL', async () => {
		const client = createCloudflareClient({
			token: TOKEN,
			accountId: ACCOUNT,
			fetch: async () => {
				throw new TypeError(`fetch failed for https://api.example/${ACCOUNT}?token=${TOKEN}`);
			}
		});
		const error = await client.get('/workers/domains').catch((caught: Error) => caught);
		expect(error.message).toBe('GET /accounts/{account}/workers/domains failed: network error');
	});

	it('a list must be an array and complete', async () => {
		const list = (body: unknown) =>
			createCloudflareClient({ token: TOKEN, accountId: ACCOUNT, fetch: respond(body) })
				.list('/workers/domains')
				.catch((caught: Error) => caught.message);
		expect(await list({ success: true, result: [{ service: 'x' }] })).toEqual([{ service: 'x' }]);
		expect(await list({ success: true, result: { items: [] } })).toContain(
			'unexpected response shape'
		);
		expect(await list({ success: true, result: [], result_info: { total_pages: 2 } })).toContain(
			'more than one page'
		);
		expect(
			await list({ success: true, result: [{}], result_info: { total_count: 101 } })
		).toContain('more than one page');
	});

	it('missing credentials fail before any request', () => {
		expect(() => createCloudflareClient({ token: '', accountId: ACCOUNT })).toThrow(
			'Cloudflare credentials are not configured'
		);
		expect(() => createGitHubClient({ token: '', repository: 'o/r' })).toThrow();
	});

	it('GitHub errors carry the status only', async () => {
		const client = createGitHubClient({
			token: TOKEN,
			repository: 'owner/watchlist',
			fetch: respond({ message: TOKEN }, 500)
		});
		const error = await client.request('GET', '/branches/main').catch((caught: Error) => caught);
		expect(error.message).toBe('GET /repos/{repository}/branches/main failed: HTTP 500');
	});
});
