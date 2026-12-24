/**
 * Unit-test stand-in for the `cloudflare:workers` module (aliased in
 * `vite.config.ts`, unit-test project only; TASK-067). It mirrors the two
 * members the application and its tests use: `env`, which reads the bindings
 * of the current `withEnv` scope (none outside a scope, so composition fails
 * closed), and `withEnv`, which runs a function with request-scoped test
 * bindings. The scope is an `AsyncLocalStorage`, so there is no shared mutable
 * state between tests.
 */
import { AsyncLocalStorage } from 'node:async_hooks';

const scope = new AsyncLocalStorage<Record<string, unknown>>();

export const env = new Proxy({} as Record<string, unknown>, {
	get: (_target, property) => scope.getStore()?.[property as string],
	has: (_target, property) => property in (scope.getStore() ?? {})
}) as unknown as Env;

export function withEnv<T>(newEnv: unknown, fn: () => T): T {
	return scope.run((newEnv ?? {}) as Record<string, unknown>, fn);
}
