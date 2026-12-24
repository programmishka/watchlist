import { describe, expect, it } from 'vitest';
import {
	CompactSign,
	createLocalJWKSet,
	exportJWK,
	generateKeyPair,
	importJWK,
	jwtVerify,
	SignJWT,
	type JWTVerifyGetKey
} from 'jose';
import {
	ACCESS_JWT_ALGORITHMS,
	CloudflareAccessJwtAuthenticationContext
} from './CloudflareAccessJwtAuthenticationContext';

const ISSUER = 'https://test-team.cloudflareaccess.com';
const AUDIENCE = 'test-application-audience';
const KID = 'test-key';

async function createTestJwks() {
	const { publicKey, privateKey } = await generateKeyPair('RS256');
	const publicJwk = await exportJWK(publicKey);
	const getKey: JWTVerifyGetKey = createLocalJWKSet({
		keys: [{ ...publicJwk, kid: KID, alg: 'RS256', use: 'sig' }]
	});
	return { privateKey, getKey };
}

function signToken(
	privateKey: Parameters<SignJWT['sign']>[0],
	claims: Record<string, unknown>,
	options: { issuer?: string; audience?: string; expiresIn?: string; kid?: string } = {}
) {
	return new SignJWT(claims)
		.setProtectedHeader({ alg: 'RS256', kid: options.kid ?? KID })
		.setIssuedAt()
		.setIssuer(options.issuer ?? ISSUER)
		.setAudience(options.audience ?? AUDIENCE)
		.setExpirationTime(options.expiresIn ?? '5m')
		.sign(privateKey);
}

function requestWithToken(token: string | undefined): Request {
	const headers = new Headers();
	if (token !== undefined) {
		headers.set('Cf-Access-Jwt-Assertion', token);
	}
	return new Request('https://watchlist.example.test/api/watchlists', { headers });
}

function contextFor(request: Request, getKey: JWTVerifyGetKey) {
	return new CloudflareAccessJwtAuthenticationContext({
		request,
		getKey,
		issuer: ISSUER,
		audience: AUDIENCE
	});
}

describe('CloudflareAccessJwtAuthenticationContext.getAuthenticatedUser', () => {
	it('authenticates a correctly signed token with the expected issuer/audience', async () => {
		const { privateKey, getKey } = await createTestJwks();
		const token = await signToken(privateKey, {
			sub: 'ce40d564-c72f-475f-a9b8-f395f19ad986',
			email: 'user@example.test'
		});

		const result = await contextFor(requestWithToken(token), getKey).getAuthenticatedUser();

		expect(result).toEqual({
			status: 'authenticated',
			user: { id: 'ce40d564-c72f-475f-a9b8-f395f19ad986', email: 'user@example.test' }
		});
	});

	it('authenticates a valid token with no email claim', async () => {
		const { privateKey, getKey } = await createTestJwks();
		const token = await signToken(privateKey, { sub: 'user-1' });

		const result = await contextFor(requestWithToken(token), getKey).getAuthenticatedUser();

		expect(result).toEqual({ status: 'authenticated', user: { id: 'user-1', email: undefined } });
	});

	it('returns unauthenticated when the Access JWT header is missing', async () => {
		const { getKey } = await createTestJwks();

		const result = await contextFor(requestWithToken(undefined), getKey).getAuthenticatedUser();

		expect(result).toEqual({ status: 'unauthenticated' });
	});

	it('returns unauthenticated for a token signed by an untrusted key', async () => {
		const { getKey } = await createTestJwks();
		const attacker = await generateKeyPair('RS256');
		const token = await signToken(attacker.privateKey, { sub: 'user-1' });

		const result = await contextFor(requestWithToken(token), getKey).getAuthenticatedUser();

		expect(result).toEqual({ status: 'unauthenticated' });
	});

	it('returns unauthenticated for a token with the wrong issuer', async () => {
		const { privateKey, getKey } = await createTestJwks();
		const token = await signToken(
			privateKey,
			{ sub: 'user-1' },
			{ issuer: 'https://other-team.cloudflareaccess.com' }
		);

		const result = await contextFor(requestWithToken(token), getKey).getAuthenticatedUser();

		expect(result).toEqual({ status: 'unauthenticated' });
	});

	it('returns unauthenticated for a token with the wrong audience', async () => {
		const { privateKey, getKey } = await createTestJwks();
		const token = await signToken(privateKey, { sub: 'user-1' }, { audience: 'other-application' });

		const result = await contextFor(requestWithToken(token), getKey).getAuthenticatedUser();

		expect(result).toEqual({ status: 'unauthenticated' });
	});

	it('returns unauthenticated for an expired token', async () => {
		const { privateKey, getKey } = await createTestJwks();
		const token = await signToken(privateKey, { sub: 'user-1' }, { expiresIn: '-1s' });

		const result = await contextFor(requestWithToken(token), getKey).getAuthenticatedUser();

		expect(result).toEqual({ status: 'unauthenticated' });
	});

	it('returns invalid-identity for a verified token with no sub claim', async () => {
		const { privateKey, getKey } = await createTestJwks();
		const token = await signToken(privateKey, {});

		const result = await contextFor(requestWithToken(token), getKey).getAuthenticatedUser();

		expect(result).toEqual({ status: 'invalid-identity' });
	});

	it('returns invalid-identity for a verified token with an empty sub claim', async () => {
		const { privateKey, getKey } = await createTestJwks();
		const token = await signToken(privateKey, { sub: '' });

		const result = await contextFor(requestWithToken(token), getKey).getAuthenticatedUser();

		expect(result).toEqual({ status: 'invalid-identity' });
	});

	it('returns invalid-identity for a verified token with a whitespace-only sub claim', async () => {
		const { privateKey, getKey } = await createTestJwks();
		const token = await signToken(privateKey, { sub: '   ' });

		const result = await contextFor(requestWithToken(token), getKey).getAuthenticatedUser();

		expect(result).toEqual({ status: 'invalid-identity' });
	});

	it('authenticates a verified token whose sub is exactly 493 UTF-8 bytes, unchanged', async () => {
		const { privateKey, getKey } = await createTestJwks();
		const sub = 'é'.repeat(246) + 'a';
		const token = await signToken(privateKey, { sub });

		const result = await contextFor(requestWithToken(token), getKey).getAuthenticatedUser();

		expect(result).toEqual({ status: 'authenticated', user: { id: sub, email: undefined } });
	});

	it('authenticates Unicode and case-sensitive subjects exactly as given, without trimming or normalizing', async () => {
		const { privateKey, getKey } = await createTestJwks();
		for (const sub of ['User-ABC', ' padded ', 'Zoë-用户-😀']) {
			const token = await signToken(privateKey, { sub });
			const result = await contextFor(requestWithToken(token), getKey).getAuthenticatedUser();
			expect(result).toEqual({ status: 'authenticated', user: { id: sub, email: undefined } });
		}
	});

	it('returns invalid-identity for a verified token whose sub is 494 UTF-8 bytes', async () => {
		const { privateKey, getKey } = await createTestJwks();
		const token = await signToken(privateKey, { sub: 'a'.repeat(494) });

		const result = await contextFor(requestWithToken(token), getKey).getAuthenticatedUser();

		expect(result).toEqual({ status: 'invalid-identity' });
	});

	it('returns invalid-identity when a short-in-characters sub exceeds the byte limit', async () => {
		const { privateKey, getKey } = await createTestJwks();
		const sub = '😀'.repeat(124); // 248 UTF-16 units, 496 bytes
		const token = await signToken(privateKey, { sub });

		const result = await contextFor(requestWithToken(token), getKey).getAuthenticatedUser();

		expect(result).toEqual({ status: 'invalid-identity' });
	});

	it('returns invalid-identity for a verified token whose sub contains a lone surrogate', async () => {
		const { privateKey, getKey } = await createTestJwks();
		const token = await signToken(privateKey, { sub: 'user-\ud800' });

		const result = await contextFor(requestWithToken(token), getKey).getAuthenticatedUser();

		expect(result).toEqual({ status: 'invalid-identity' });
	});

	it('returns invalid-identity for a verified token whose sub is not a string', async () => {
		const { privateKey, getKey } = await createTestJwks();
		const token = await signToken(privateKey, { sub: 12345 });

		const result = await contextFor(requestWithToken(token), getKey).getAuthenticatedUser();

		expect(result).toEqual({ status: 'invalid-identity' });
	});

	it('still returns unauthenticated, not invalid-identity, for an invalid signature even with an over-long sub', async () => {
		const { getKey } = await createTestJwks();
		const attacker = await generateKeyPair('RS256');
		const token = await signToken(attacker.privateKey, { sub: 'a'.repeat(600) });

		const result = await contextFor(requestWithToken(token), getKey).getAuthenticatedUser();

		expect(result).toEqual({ status: 'unauthenticated' });
	});

	it('never maps email from an unrelated request header', async () => {
		const { privateKey, getKey } = await createTestJwks();
		const token = await signToken(privateKey, { sub: 'user-1' });
		const request = requestWithToken(token);
		request.headers.set('X-Forwarded-Email', 'attacker@example.test');

		const result = await contextFor(request, getKey).getAuthenticatedUser();

		expect(result).toEqual({ status: 'authenticated', user: { id: 'user-1', email: undefined } });
	});

	it('returns unauthenticated when key resolution (JWKS retrieval) fails', async () => {
		const { privateKey } = await createTestJwks();
		const token = await signToken(privateKey, { sub: 'user-1' });
		const failingGetKey: JWTVerifyGetKey = async () => {
			throw new Error('JWKS endpoint unreachable');
		};

		const result = await contextFor(requestWithToken(token), failingGetKey).getAuthenticatedUser();

		expect(result).toEqual({ status: 'unauthenticated' });
	});
});

/**
 * TASK-072 (SDI-05): algorithm allowlist and mandatory, finite expiration. The JWKS here does not
 * pin `alg` on its keys, so the library alone would accept any algorithm matching a key type; each
 * rejection below is paired with a negative control showing that the same token verifies without
 * the application's options, so the rejection is caused by the application policy.
 */
describe('CloudflareAccessJwtAuthenticationContext algorithm and expiration policy (TASK-072)', () => {
	const encoder = new TextEncoder();
	const base64url = (value: string) => Buffer.from(value).toString('base64url');
	const nowSeconds = () => Math.floor(Date.now() / 1000);

	async function createUnpinnedJwks() {
		const rsa = await generateKeyPair('RS256', { extractable: true });
		const ec = await generateKeyPair('ES256', { extractable: true });
		const getKey: JWTVerifyGetKey = createLocalJWKSet({
			keys: [
				{ ...(await exportJWK(rsa.publicKey)), kid: 'rsa-key' },
				{ ...(await exportJWK(ec.publicKey)), kid: 'ec-key' }
			]
		});
		return { rsa, ec, getKey };
	}

	/** Signs an arbitrary JSON payload text, so claims the token builders refuse can be tested. */
	function signRawPayload(
		privateKey: Parameters<CompactSign['sign']>[0],
		payloadJson: string,
		header: { alg: string; kid: string }
	) {
		return new CompactSign(encoder.encode(payloadJson)).setProtectedHeader(header).sign(privateKey);
	}

	function standardClaimsJson(extra: string) {
		return `{"sub":"user-1","iss":"${ISSUER}","aud":"${AUDIENCE}","iat":${nowSeconds()}${extra}}`;
	}

	it('allows exactly the documented Cloudflare Access algorithm', () => {
		expect(ACCESS_JWT_ALGORITHMS).toEqual(['RS256']);
	});

	it('accepts a valid RS256 token from the unpinned JWKS (positive control)', async () => {
		const { rsa, getKey } = await createUnpinnedJwks();
		const token = await signToken(rsa.privateKey, { sub: 'user-1' }, { kid: 'rsa-key' });

		const result = await contextFor(requestWithToken(token), getKey).getAuthenticatedUser();

		expect(result).toEqual({ status: 'authenticated', user: { id: 'user-1', email: undefined } });
	});

	it.each(['RS384', 'RS512', 'PS256'])(
		'rejects a correctly signed %s token with the trusted RSA key',
		async (alg) => {
			const { rsa, getKey } = await createUnpinnedJwks();
			// The same RSA key material, imported for this algorithm (WebCrypto binds keys to one).
			const signingKey = await importJWK(await exportJWK(rsa.privateKey), alg);
			const token = await new SignJWT({ sub: 'user-1' })
				.setProtectedHeader({ alg, kid: 'rsa-key' })
				.setIssuer(ISSUER)
				.setAudience(AUDIENCE)
				.setExpirationTime('5m')
				.sign(signingKey);

			// Negative control: without the allowlist the library accepts this token.
			await expect(jwtVerify(token, getKey)).resolves.toBeDefined();
			const result = await contextFor(requestWithToken(token), getKey).getAuthenticatedUser();
			expect(result).toEqual({ status: 'unauthenticated' });
		}
	);

	it('rejects a correctly signed ES256 token from a trusted EC key', async () => {
		const { ec, getKey } = await createUnpinnedJwks();
		const token = await new SignJWT({ sub: 'user-1' })
			.setProtectedHeader({ alg: 'ES256', kid: 'ec-key' })
			.setIssuer(ISSUER)
			.setAudience(AUDIENCE)
			.setExpirationTime('5m')
			.sign(ec.privateKey);

		await expect(jwtVerify(token, getKey)).resolves.toBeDefined();
		const result = await contextFor(requestWithToken(token), getKey).getAuthenticatedUser();
		expect(result).toEqual({ status: 'unauthenticated' });
	});

	it('rejects an unsigned alg:none token', async () => {
		const { getKey } = await createUnpinnedJwks();
		const header = base64url(JSON.stringify({ alg: 'none', kid: 'rsa-key' }));
		const token = `${header}.${base64url(standardClaimsJson(`,"exp":${nowSeconds() + 300}`))}.`;

		const result = await contextFor(requestWithToken(token), getKey).getAuthenticatedUser();

		expect(result).toEqual({ status: 'unauthenticated' });
	});

	it('rejects an HS256 token keyed with a shared secret', async () => {
		const { getKey } = await createUnpinnedJwks();
		const token = await new SignJWT({ sub: 'user-1' })
			.setProtectedHeader({ alg: 'HS256', kid: 'rsa-key' })
			.setIssuer(ISSUER)
			.setAudience(AUDIENCE)
			.setExpirationTime('5m')
			.sign(encoder.encode('a-guessable-shared-secret-of-sufficient-length'));

		const result = await contextFor(requestWithToken(token), getKey).getAuthenticatedUser();

		expect(result).toEqual({ status: 'unauthenticated' });
	});

	it('rejects a correctly signed token without an exp claim', async () => {
		const { rsa, getKey } = await createUnpinnedJwks();
		const token = await new SignJWT({ sub: 'user-1' })
			.setProtectedHeader({ alg: 'RS256', kid: 'rsa-key' })
			.setIssuedAt()
			.setIssuer(ISSUER)
			.setAudience(AUDIENCE)
			.sign(rsa.privateKey);

		// Negative control: the library's default verification accepts a token without exp (A4).
		await expect(
			jwtVerify(token, getKey, { issuer: ISSUER, audience: AUDIENCE })
		).resolves.toBeDefined();
		const result = await contextFor(requestWithToken(token), getKey).getAuthenticatedUser();
		expect(result).toEqual({ status: 'unauthenticated' });
	});

	it('rejects a token whose exp overflows to Infinity (1e400), which would never expire', async () => {
		const { rsa, getKey } = await createUnpinnedJwks();
		const token = await signRawPayload(rsa.privateKey, standardClaimsJson(',"exp":1e400'), {
			alg: 'RS256',
			kid: 'rsa-key'
		});

		// Negative control: the library treats Infinity as a valid numeric date.
		const { payload } = await jwtVerify(token, getKey, {
			algorithms: ['RS256'],
			issuer: ISSUER,
			audience: AUDIENCE,
			requiredClaims: ['exp']
		});
		expect(payload.exp).toBe(Infinity);
		const result = await contextFor(requestWithToken(token), getKey).getAuthenticatedUser();
		expect(result).toEqual({ status: 'unauthenticated' });
	});

	it.each([
		['a string', `,"exp":"${nowSeconds() + 300}"`],
		['null', ',"exp":null'],
		['an object', ',"exp":{}'],
		['a boolean', ',"exp":true']
	])('rejects a token whose exp is %s', async (_label, expClaim) => {
		const { rsa, getKey } = await createUnpinnedJwks();
		const token = await signRawPayload(rsa.privateKey, standardClaimsJson(expClaim), {
			alg: 'RS256',
			kid: 'rsa-key'
		});

		const result = await contextFor(requestWithToken(token), getKey).getAuthenticatedUser();

		expect(result).toEqual({ status: 'unauthenticated' });
	});

	it('rejects a token that expired a few seconds ago (no added clock tolerance)', async () => {
		const { rsa, getKey } = await createUnpinnedJwks();
		const token = await signRawPayload(
			rsa.privateKey,
			standardClaimsJson(`,"exp":${nowSeconds() - 5}`),
			{ alg: 'RS256', kid: 'rsa-key' }
		);

		const result = await contextFor(requestWithToken(token), getKey).getAuthenticatedUser();

		expect(result).toEqual({ status: 'unauthenticated' });
	});

	it('rejects a token that is not yet valid (future nbf)', async () => {
		const { rsa, getKey } = await createUnpinnedJwks();
		const token = await new SignJWT({ sub: 'user-1' })
			.setProtectedHeader({ alg: 'RS256', kid: 'rsa-key' })
			.setIssuer(ISSUER)
			.setAudience(AUDIENCE)
			.setNotBefore('10m')
			.setExpirationTime('20m')
			.sign(rsa.privateKey);

		const result = await contextFor(requestWithToken(token), getKey).getAuthenticatedUser();

		expect(result).toEqual({ status: 'unauthenticated' });
	});

	it.each([
		['an empty header value', ''],
		['a non-JWT string', 'not-a-jwt'],
		['three empty segments', '..'],
		['garbage segments', 'abc.def.ghi'],
		['a JWE-shaped five-part value', 'a.b.c.d.e']
	])('rejects %s', async (_label, token) => {
		const { getKey } = await createUnpinnedJwks();
		const request = new Request('https://watchlist.example.test/api/watchlists', {
			headers: { 'Cf-Access-Jwt-Assertion': token }
		});

		const result = await contextFor(request, getKey).getAuthenticatedUser();

		expect(result).toEqual({ status: 'unauthenticated' });
	});

	it('still rejects a valid-subject token on the TASK-054 policy after the new checks pass', async () => {
		const { rsa, getKey } = await createUnpinnedJwks();
		const token = await signToken(rsa.privateKey, { sub: '   ' }, { kid: 'rsa-key' });

		const result = await contextFor(requestWithToken(token), getKey).getAuthenticatedUser();

		expect(result).toEqual({ status: 'invalid-identity' });
	});
});
