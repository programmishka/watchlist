/**
 * Test-only stand-in for SvelteKit's `$app/environment` in the real-workerd
 * integration project (TASK-050). `dev: true` selects the local default
 * Durable Object namespace, because local `workerd` cannot emulate
 * jurisdictions (ADR-014). It exists only in the test bundle.
 */
export const dev = true;
export const browser = false;
export const building = false;
export const version = 'integration-test';
