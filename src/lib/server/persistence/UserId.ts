import { isWellFormedUnicode, utf8ByteLength } from '../../shared/utf8';
import { MAX_USER_ID_UTF8_BYTES } from './kvKeyLayout';

export { MAX_USER_ID_UTF8_BYTES };

/** Bounded, non-sensitive reasons an identity can be rejected. Never contains the identity itself. */
export type InvalidUserIdReason = 'not-a-string' | 'blank' | 'malformed-unicode' | 'too-long';

/**
 * Thrown when an unusable `userId` reaches an internal boundary — an
 * invariant violation by the caller, not an authentication failure and not
 * an infrastructure/corruption failure, so it is kept distinct from
 * `PersistenceError`. At the HTTP boundary an invalid verified subject never
 * gets this far: it is rejected as unauthenticated (`401`). If this error does
 * escape, it maps to `500 INTERNAL_ERROR`. The message carries only the
 * reason code, never the identity.
 */
export class InvalidUserIdError extends Error {
	constructor(readonly reason: InvalidUserIdReason) {
		super(`Invalid user identity (${reason}).`);
		this.name = 'InvalidUserIdError';
	}
}

/**
 * The one server-side policy for an authenticated user identity (the
 * verified Access `sub`, treated as an opaque string). It is accepted
 * exactly as given — never trimmed, case-folded, normalized, truncated or
 * hashed — when it:
 *
 * - is a string that is not empty or whitespace-only;
 * - is well-formed Unicode (no lone surrogates, which UTF-8 encoding would
 *   silently collapse to U+FFFD); and
 * - is at most `MAX_USER_ID_UTF8_BYTES` UTF-8 bytes (493), so that every
 *   user-scoped KV key stays within the 512-byte KV key limit.
 *
 * Deliberately no format restriction (such as a UUID shape) beyond this:
 * none is an established requirement of the identity contract.
 */
export function getUserIdViolation(userId: unknown): InvalidUserIdReason | undefined {
	if (typeof userId !== 'string') {
		return 'not-a-string';
	}
	if (userId.trim().length === 0) {
		return 'blank';
	}
	if (!isWellFormedUnicode(userId)) {
		return 'malformed-unicode';
	}
	if (utf8ByteLength(userId) > MAX_USER_ID_UTF8_BYTES) {
		return 'too-long';
	}
	return undefined;
}

export function isValidUserId(userId: unknown): userId is string {
	return getUserIdViolation(userId) === undefined;
}

/** Guards against constructing global/malformed/over-long KV keys from an unusable user ID. */
export function assertValidUserId(userId: unknown): asserts userId is string {
	const violation = getUserIdViolation(userId);
	if (violation !== undefined) {
		throw new InvalidUserIdError(violation);
	}
}
