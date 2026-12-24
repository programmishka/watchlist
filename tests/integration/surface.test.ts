import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

describe('storage Worker has no public surface', () => {
	it('answers every request to the default handler with an empty 404, whatever method, path or body', async () => {
		for (const method of ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
			for (const path of [
				'/',
				'/research',
				'/api/research/AAPL',
				'/__recovery',
				'/admin',
				'/export'
			]) {
				const response = await SELF.fetch(`https://storage.invalid${path}`, {
					method,
					...(['POST', 'PUT', 'PATCH'].includes(method) && { body: '{"symbol":"AAPL"}' })
				});
				expect([method, path, response.status]).toEqual([method, path, 404]);
				expect(await response.text()).toBe('');
			}
		}
	});
});
