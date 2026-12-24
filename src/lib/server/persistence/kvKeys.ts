import { TARGET_PRICES_KEY_SUFFIX, USER_KEY_PREFIX, WATCHLISTS_KEY_SUFFIX } from './kvKeyLayout';
import { assertValidUserId } from './UserId';

/**
 * Centralizes KV key construction so the `user:<userId>:...` format is
 * defined once. Callers should go through the repositories rather than
 * constructing or depending on these raw keys directly. Both builders reject
 * an identity outside the user-identity policy (`UserId.ts`), so no invalid
 * or over-long key can be generated even by a direct internal call.
 */
export function watchlistsKey(userId: string): string {
	assertValidUserId(userId);
	return `${USER_KEY_PREFIX}${userId}${WATCHLISTS_KEY_SUFFIX}`;
}

export function targetPricesKey(userId: string): string {
	assertValidUserId(userId);
	return `${USER_KEY_PREFIX}${userId}${TARGET_PRICES_KEY_SUFFIX}`;
}
