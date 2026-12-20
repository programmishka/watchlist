import { describe, expect, it, vi } from 'vitest';
import { createCloudflareAccessJwtAuthenticationContext } from './CloudflareAccessJwtAuthenticationContext';

function requestWithToken(token: string): Request {
	return new Request('https://watchlist.example.test/api/watchlists', {
		headers: { 'Cf-Access-Jwt-Assertion': token }
	});
}

describe('createCloudflareAccessJwtAuthenticationContext', () => {
	it('fails closed when env is undefined', async () => {
		const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

		const context = createCloudflareAccessJwtAuthenticationContext(
			requestWithToken('irrelevant'),
			undefined
		);

		expect(await context.getAuthenticatedUser()).toEqual({ status: 'unauthenticated' });
		consoleError.mockRestore();
	});

	it('fails closed when ACCESS_TEAM_DOMAIN is missing', async () => {
		const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

		const context = createCloudflareAccessJwtAuthenticationContext(requestWithToken('irrelevant'), {
			ACCESS_AUD: 'some-audience'
		});

		expect(await context.getAuthenticatedUser()).toEqual({ status: 'unauthenticated' });
		consoleError.mockRestore();
	});

	it('fails closed when ACCESS_AUD is missing', async () => {
		const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

		const context = createCloudflareAccessJwtAuthenticationContext(requestWithToken('irrelevant'), {
			ACCESS_TEAM_DOMAIN: 'https://test-team.cloudflareaccess.com'
		});

		expect(await context.getAuthenticatedUser()).toEqual({ status: 'unauthenticated' });
		consoleError.mockRestore();
	});

	it('never falls back to an authenticated result when configuration is missing, regardless of a request-supplied token', async () => {
		const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

		const context = createCloudflareAccessJwtAuthenticationContext(
			requestWithToken('not-a-real-jwt-but-should-be-irrelevant'),
			undefined
		);
		const result = await context.getAuthenticatedUser();

		expect(result.status).not.toBe('authenticated');
		consoleError.mockRestore();
	});
	it('fails closed for a malformed team domain without logging the configured value (TASK-072)', async () => {
		const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
		const secretLookingDomain = 'not a url secret-team-value';

		const context = createCloudflareAccessJwtAuthenticationContext(requestWithToken('irrelevant'), {
			ACCESS_TEAM_DOMAIN: secretLookingDomain,
			ACCESS_AUD: 'secret-audience-value'
		});

		expect(await context.getAuthenticatedUser()).toEqual({ status: 'unauthenticated' });
		expect(consoleError).toHaveBeenCalledTimes(1);
		const logged = JSON.stringify(consoleError.mock.calls) + String(consoleError.mock.calls);
		expect(logged).not.toContain('secret-team-value');
		expect(logged).not.toContain('secret-audience-value');
		consoleError.mockRestore();
	});
});
