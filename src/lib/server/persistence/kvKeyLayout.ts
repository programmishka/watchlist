import { utf8ByteLength } from '../../shared/utf8';

/**
 * Workers KV maximum key size in bytes (UTF-8). Verified against Cloudflare's
 * documented KV platform limits ("Key size: 512 bytes", Free and Paid).
 */
export const KV_MAX_KEY_BYTES = 512;

/** Fixed parts of every user-scoped KV key: `<prefix><userId><suffix>`. */
export const USER_KEY_PREFIX = 'user:';
export const WATCHLISTS_KEY_SUFFIX = ':watchlists';
export const TARGET_PRICES_KEY_SUFFIX = ':target-prices';

const USER_KEY_SUFFIXES = [WATCHLISTS_KEY_SUFFIX, TARGET_PRICES_KEY_SUFFIX];

/**
 * Fixed UTF-8 overhead of the longest user-scoped key layout
 * (`user:` + `:target-prices` = 19 bytes). Every new user-scoped layout must
 * be added to `USER_KEY_SUFFIXES` so the identity limit below stays valid.
 */
export const MAX_USER_KEY_OVERHEAD_BYTES =
	utf8ByteLength(USER_KEY_PREFIX) + Math.max(...USER_KEY_SUFFIXES.map(utf8ByteLength));

/**
 * Maximum user ID size in UTF-8 bytes such that every user-scoped KV key fits
 * within `KV_MAX_KEY_BYTES` (512 − 19 = 493). Single source of the identity
 * length limit; see `UserId.ts`.
 */
export const MAX_USER_ID_UTF8_BYTES = KV_MAX_KEY_BYTES - MAX_USER_KEY_OVERHEAD_BYTES;
