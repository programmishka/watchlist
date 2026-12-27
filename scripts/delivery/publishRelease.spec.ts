import { describe, expect, it } from 'vitest';
import {
	ReleaseConflictError,
	formatDeliveryRecord,
	parseDeliveryRecord,
	publishRelease,
	releaseContent
} from './publishRelease.mjs';

const SHA = '1'.repeat(40);
const OTHER = '2'.repeat(40);
const RECORD = {
	version: '4.1.0',
	sha: SHA,
	app: '11111111-1111-4111-8111-111111111111',
	store: '22222222-2222-4222-8222-222222222222',
	deliveredAt: '2026-12-26T12:00:00.000Z',
	mode: 'deliver'
};
const NOTES = '# Watchlist 4.1.0 — Example\n\nNotes.\n\n## Delivery\n\n- Risk class: standard\n';

function fakeGitHub(
	initial: { tag?: { type: 'commit' | 'tag'; sha: string }; release?: { body: string } } = {}
) {
	const state = { ...initial };
	const calls: string[] = [];
	const request = async (
		method: string,
		path: string,
		body?: { tag_name: string; target_commitish: string; body: string }
	) => {
		calls.push(`${method} ${path}`);
		if (method === 'GET' && path === '/git/ref/tags/4.1.0') {
			return state.tag
				? { status: 200, data: { object: state.tag } }
				: { status: 404, data: undefined };
		}
		if (method === 'GET' && path === `/git/tags/${OTHER}`) {
			return { status: 200, data: { object: { type: 'commit', sha: SHA } } };
		}
		if (method === 'GET' && path === '/releases/tags/4.1.0') {
			return state.release
				? { status: 200, data: state.release }
				: { status: 404, data: undefined };
		}
		if (method === 'POST' && path === '/releases' && body) {
			state.release = { body: body.body };
			state.tag = { type: 'commit', sha: body.target_commitish };
			return { status: 201, data: { html_url: 'https://github.com/o/r/releases/tag/4.1.0' } };
		}
		throw new Error(`unexpected ${method} ${path}`);
	};
	return { github: { request }, calls, state };
}

describe('delivery record', () => {
	it('round-trips and rejects malformed records', () => {
		const record = formatDeliveryRecord(RECORD);
		expect(parseDeliveryRecord(`notes\n\n${record}\n`)).toMatchObject({
			sha: SHA,
			app: RECORD.app
		});
		expect(parseDeliveryRecord('no record')).toBeUndefined();
		expect(parseDeliveryRecord(formatDeliveryRecord({ ...RECORD, app: 'x' }))).toBeUndefined();
	});

	it('uses the first heading of the reviewed notes as the release name', () => {
		const content = releaseContent(NOTES, 'RECORD');
		expect(content.name).toBe('Watchlist 4.1.0 — Example');
		expect(content.body.startsWith('Notes.')).toBe(true);
		expect(content.body.endsWith('RECORD\n')).toBe(true);
	});
});

describe('release publishing', () => {
	it('creates the tag and release for the delivered commit', async () => {
		const mock = fakeGitHub();
		const input = { github: mock.github, notes: NOTES, record: RECORD };
		expect((await publishRelease(input)).action).toBe('created');
		expect(mock.state.tag).toEqual({ type: 'commit', sha: SHA });
		expect(mock.calls.filter((call) => call.startsWith('POST'))).toHaveLength(1);
		// A rerun changes nothing.
		expect((await publishRelease(input)).action).toBe('unchanged');
		expect(mock.calls.filter((call) => call.startsWith('POST'))).toHaveLength(1);
	});

	it('publishes a release for an existing tag on the same commit (annotated or lightweight)', async () => {
		const mock = fakeGitHub({ tag: { type: 'tag', sha: OTHER } });
		const result = await publishRelease({ github: mock.github, notes: NOTES, record: RECORD });
		expect(result.action).toBe('created');
	});

	it('never moves a tag that names another commit', async () => {
		const mock = fakeGitHub({ tag: { type: 'commit', sha: OTHER } });
		await expect(
			publishRelease({ github: mock.github, notes: NOTES, record: RECORD })
		).rejects.toBeInstanceOf(ReleaseConflictError);
		expect(mock.calls.some((call) => call.startsWith('POST'))).toBe(false);
	});

	it('never edits a conflicting existing release', async () => {
		for (const body of [
			'hand-written release',
			formatDeliveryRecord({ ...RECORD, app: '33333333-3333-4333-8333-333333333333' })
		]) {
			const mock = fakeGitHub({ tag: { type: 'commit', sha: SHA }, release: { body } });
			await expect(
				publishRelease({ github: mock.github, notes: NOTES, record: RECORD })
			).rejects.toBeInstanceOf(ReleaseConflictError);
			expect(mock.calls.some((call) => !call.startsWith('GET'))).toBe(false);
		}
	});

	it('never publishes an incomplete record (a reconciliation without full version IDs)', async () => {
		const mock = fakeGitHub();
		await expect(
			publishRelease({
				github: mock.github,
				notes: NOTES,
				record: { ...RECORD, store: '6e11c34d' }
			})
		).rejects.toBeInstanceOf(ReleaseConflictError);
		expect(mock.calls).toEqual([]);
	});

	it('a failed publication is completed by a rerun without any production access', async () => {
		const mock = fakeGitHub();
		const failing = {
			request: async (method: string, path: string, body?: never) => {
				if (method === 'POST') throw new Error('HTTP 502');
				return mock.github.request(method, path, body);
			}
		};
		await expect(
			publishRelease({ github: failing, notes: NOTES, record: RECORD })
		).rejects.toThrow();
		expect(mock.state.release).toBeUndefined();
		expect(
			(await publishRelease({ github: mock.github, notes: NOTES, record: RECORD })).action
		).toBe('created');
	});
});
