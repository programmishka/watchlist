// Small API clients for the delivery scripts (TASK-065). Dependency-free, injectable `fetch`,
// explicit timeouts. Errors carry only the method, a path template without account or token
// values, the HTTP status and numeric provider error codes: never a response body, header,
// token, account identifier or e-mail address.

export class DeliveryHttpError extends Error {
	/**
	 * @param {string} message
	 * @param {number | undefined} status
	 */
	constructor(message, status) {
		super(message);
		this.name = 'DeliveryHttpError';
		this.status = status;
	}
}

/**
 * @param {{ fetch: typeof fetch, url: string, init: RequestInit, label: string,
 *           timeoutMs: number }} options
 */
async function send({ fetch, url, init, label, timeoutMs }) {
	try {
		return await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
	} catch (error) {
		const reason = error?.name === 'TimeoutError' ? 'timed out' : 'network error';
		throw new DeliveryHttpError(`${label} failed: ${reason}`, undefined);
	}
}

async function readJson(response) {
	try {
		return await response.json();
	} catch {
		return undefined;
	}
}

/**
 * Read-only Cloudflare API client for one account.
 * @param {{ token: string, accountId: string, fetch?: typeof fetch, timeoutMs?: number,
 *           baseUrl?: string }} options
 */
export function createCloudflareClient({
	token,
	accountId,
	fetch = globalThis.fetch,
	timeoutMs = 15_000,
	baseUrl = 'https://api.cloudflare.com/client/v4'
}) {
	if (!token || !accountId) {
		throw new DeliveryHttpError('Cloudflare credentials are not configured', undefined);
	}
	/** @param {string} path relative to the account, e.g. `/workers/scripts/watchlist/schedules` */
	async function request(path) {
		const label = `GET /accounts/{account}${path.split('?')[0]}`;
		const response = await send({
			fetch,
			url: `${baseUrl}/accounts/${encodeURIComponent(accountId)}${path}`,
			label,
			timeoutMs,
			init: { method: 'GET', headers: { authorization: `Bearer ${token}` } }
		});
		const body = await readJson(response);
		if (!response.ok || body?.success !== true) {
			const codes = Array.isArray(body?.errors)
				? body.errors
						.map((error) => error?.code)
						.filter((code) => Number.isInteger(code))
						.join(',')
				: '';
			throw new DeliveryHttpError(
				`${label} failed: HTTP ${response.status}${codes ? ` (codes ${codes})` : ''}`,
				response.status
			);
		}
		return { result: body.result, resultInfo: body.result_info };
	}
	return {
		/** The `result` of one object endpoint. */
		get: async (path) => (await request(path)).result,
		/**
		 * A complete list. An unexpected shape or a response that is only one page of several is an
		 * error, never an empty or partial list: the checks built on it fail closed.
		 */
		list: async (path) => {
			const { result, resultInfo } = await request(path);
			const label = `GET /accounts/{account}${path.split('?')[0]}`;
			if (!Array.isArray(result)) {
				throw new DeliveryHttpError(`${label}: unexpected response shape`, undefined);
			}
			const pages = Number(resultInfo?.total_pages ?? 1);
			const total = Number(resultInfo?.total_count ?? result.length);
			if (pages > 1 || total > result.length) {
				throw new DeliveryHttpError(`${label}: more than one page; not verified`, undefined);
			}
			return result;
		}
	};
}

/**
 * GitHub REST client for one repository with the workflow's own token.
 * @param {{ token: string, repository: string, fetch?: typeof fetch, timeoutMs?: number,
 *           baseUrl?: string }} options
 */
export function createGitHubClient({
	token,
	repository,
	fetch = globalThis.fetch,
	timeoutMs = 15_000,
	baseUrl = 'https://api.github.com'
}) {
	if (!token || !repository) {
		throw new DeliveryHttpError('GitHub token or repository is missing', undefined);
	}
	/**
	 * @param {string} method
	 * @param {string} path relative to the repository, e.g. `/branches/main`
	 * @param {unknown} [body]
	 * @returns {Promise<{ status: number, data: any }>}
	 */
	async function request(method, path, body) {
		const label = `${method} /repos/{repository}${path.split('?')[0]}`;
		const response = await send({
			fetch,
			url: `${baseUrl}/repos/${repository}${path}`,
			label,
			timeoutMs,
			init: {
				method,
				headers: {
					accept: 'application/vnd.github+json',
					authorization: `Bearer ${token}`,
					'x-github-api-version': '2022-11-28',
					...(body === undefined ? {} : { 'content-type': 'application/json' })
				},
				...(body === undefined ? {} : { body: JSON.stringify(body) })
			}
		});
		const data = await readJson(response);
		if (response.status === 404) return { status: 404, data: undefined };
		if (!response.ok) {
			throw new DeliveryHttpError(`${label} failed: HTTP ${response.status}`, response.status);
		}
		return { status: response.status, data };
	}
	return { request };
}
