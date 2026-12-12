/**
 * Pure, dependency-free UTF-8 helpers for byte-bounded input policies
 * (user identity, stock-removal path symbol). `String.length` counts UTF-16
 * code units and must never be used as a byte bound.
 */
const encoder = new TextEncoder();

/**
 * True when the string contains no lone (unpaired) surrogate. Implemented
 * explicitly rather than via `String.prototype.isWellFormed` so it does not
 * depend on the runtime's feature level. Malformed strings must be rejected
 * because UTF-8 encoding would silently replace each lone surrogate with
 * U+FFFD and so collapse distinct inputs into the same bytes.
 */
export function isWellFormedUnicode(value: string): boolean {
	for (let i = 0; i < value.length; i++) {
		const code = value.charCodeAt(i);
		if (code >= 0xd800 && code <= 0xdbff) {
			const next = value.charCodeAt(i + 1);
			if (!(next >= 0xdc00 && next <= 0xdfff)) {
				return false;
			}
			i++;
		} else if (code >= 0xdc00 && code <= 0xdfff) {
			return false;
		}
	}
	return true;
}

/** Number of bytes of the string's UTF-8 encoding. Only meaningful for well-formed strings. */
export function utf8ByteLength(value: string): number {
	return encoder.encode(value).length;
}
