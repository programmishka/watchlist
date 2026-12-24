import { SqlRunner, type StoreStorage } from './sqlRunner';

const GENERATION_BYTES = 16;

/** A fresh opaque generation: 16 random bytes, base64url without padding (22 characters). */
export function newGeneration(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(GENERATION_BYTES));
	let binary = '';
	for (const byte of bytes) {
		binary += String.fromCharCode(byte);
	}
	return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/**
 * Internal generation-renewal primitive (ADR-015). After a point-in-time
 * restore, revisions and the stored generation are rewound together; the
 * generation must be renewed **before** reads and writes are reopened, so every
 * pre-restore generation, revision expectation, cursor and retry identity
 * fails as stale instead of matching by accident.
 *
 * This is deliberately a plain function over storage and **not** a method of
 * the Durable Object class: class methods are reachable through RPC, and no
 * recovery or administrative operation may be exposed publicly. Its only
 * production caller is the recovery gate (ADR-017), which renews when the
 * operator changes the recovery epoch. The new generation is guaranteed to
 * differ from the current one. Retry identities of earlier generations stay
 * in their rows but are inert, because every retry lookup is scoped by the
 * current generation.
 */
export function renewGeneration(
	storage: StoreStorage,
	generate: () => string = newGeneration
): { readonly previous: string; readonly current: string } {
	return storage.transactionSync(() => {
		const runner = new SqlRunner(storage.sql);
		const state = runner.first<{ generation: string }>(
			'SELECT generation FROM store_state WHERE id = 1'
		);
		if (state === undefined) {
			throw new Error('store_state is missing');
		}
		let next = generate();
		for (let attempt = 0; next === state.generation; attempt += 1) {
			if (attempt >= 8) {
				throw new Error('could not generate a distinct generation');
			}
			next = generate();
		}
		runner.run('UPDATE store_state SET generation = ? WHERE id = 1', next);
		return { previous: state.generation, current: next };
	});
}
