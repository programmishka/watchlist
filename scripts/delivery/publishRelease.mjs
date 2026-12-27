// Release metadata (TASK-065, ADR-018): after a verified delivery, the tag and GitHub release are
// published for the exact delivered commit, from the reviewed release notes. Idempotent for reruns;
// never moves, overwrites or edits an existing tag or release. A conflict stops.
//
// The release body ends with a machine-readable delivery record (version, commit, Worker version
// IDs, time; no identity or production data). Only these records, and the bootstrap baseline, count
// as verified deliveries (plan.mjs).

const RECORD = /<!-- watchlist-delivery:v1 (\{[^\n]*\}) -->/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export class ReleaseConflictError extends Error {
	constructor(message) {
		super(message);
		this.name = 'ReleaseConflictError';
	}
}

/** @param {{ version: string, sha: string, app: string, store: string, deliveredAt: string, mode: string }} record */
export function formatDeliveryRecord(record) {
	return `<!-- watchlist-delivery:v1 ${JSON.stringify(record)} -->`;
}

/**
 * @param {string | undefined} body
 * @returns {{ version: string, sha: string, app: string, store: string } | undefined}
 */
export function parseDeliveryRecord(body) {
	const match = RECORD.exec(body ?? '');
	if (!match) return undefined;
	try {
		const record = JSON.parse(match[1]);
		return /^\d+\.\d+\.\d+$/.test(record.version) &&
			/^[0-9a-f]{40}$/.test(record.sha) &&
			UUID.test(record.app) &&
			UUID.test(record.store)
			? record
			: undefined;
	} catch {
		return undefined;
	}
}

/** Release name and body from the reviewed notes: the first heading is the name. */
export function releaseContent(notes, record) {
	const lines = notes.split('\n');
	const index = lines.findIndex((line) => line.startsWith('# '));
	const name = index >= 0 ? lines[index].slice(2).trim() : '';
	const body = lines
		.filter((_line, position) => position !== index)
		.join('\n')
		.trim();
	return { name, body: `${body}\n\n${record}\n` };
}

/** Resolves a tag to its commit (lightweight or annotated). */
export async function tagCommit(github, tag) {
	const ref = await github.request('GET', `/git/ref/tags/${encodeURIComponent(tag)}`);
	if (ref.status === 404) return undefined;
	const object = ref.data?.object;
	if (object?.type === 'commit') return object.sha;
	if (object?.type === 'tag') {
		const annotated = await github.request('GET', `/git/tags/${object.sha}`);
		return annotated.data?.object?.type === 'commit' ? annotated.data.object.sha : undefined;
	}
	return undefined;
}

/**
 * @param {{
 *   github: { request: (method: string, path: string, body?: unknown) => Promise<{ status: number, data: any }> },
 *   notes: string,
 *   record: { version: string, sha: string, app: string, store: string, deliveredAt: string, mode: string }
 * }} input
 * @returns {Promise<{ action: 'created' | 'unchanged' }>}
 */
export async function publishRelease({ github, notes, record }) {
	const { version, sha } = record;
	if (!parseDeliveryRecord(formatDeliveryRecord(record))) {
		throw new ReleaseConflictError('the delivery record is incomplete; nothing was published');
	}
	const existingCommit = await tagCommit(github, version);
	if (existingCommit !== undefined && existingCommit !== sha) {
		throw new ReleaseConflictError(`tag ${version} exists on another commit; nothing was changed`);
	}
	const existing = await github.request('GET', `/releases/tags/${encodeURIComponent(version)}`);
	if (existing.status !== 404) {
		const published = parseDeliveryRecord(existing.data?.body);
		if (
			published?.sha === sha &&
			published.app === record.app &&
			published.store === record.store
		) {
			return { action: 'unchanged' };
		}
		throw new ReleaseConflictError(
			`a release ${version} already exists with different content; it was not edited`
		);
	}
	const { name, body } = releaseContent(notes, formatDeliveryRecord(record));
	await github.request('POST', '/releases', {
		tag_name: version,
		target_commitish: sha,
		name: name || `Watchlist ${version}`,
		body,
		draft: false,
		prerelease: false,
		make_latest: 'true'
	});
	// The release creates the tag (or uses an existing one on this commit): confirm it.
	if ((await tagCommit(github, version)) !== sha) {
		throw new ReleaseConflictError(`tag ${version} does not name the delivered commit`);
	}
	return { action: 'created' };
}
