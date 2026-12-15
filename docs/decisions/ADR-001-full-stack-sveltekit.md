# ADR-001: Full-stack SvelteKit, Svelte 5 and TypeScript in one codebase

- **Status:** Accepted
- **Origin:** initial architecture; bootstrapped by TASK-001
- **Implementation:** Implemented; upgraded to SvelteKit 3 with `@sveltejs/adapter-cloudflare` 8 by
  [TASK-067](../tasks/067-sveltekit-3-cloudflare-adapter-migration.md) (decision D-066). The decision is
  unchanged; bindings now come from `cloudflare:workers` instead of `event.platform`.
- **Recorded:** retrospectively by TASK-059 from the pre-TASK-059 `ARCHITECTURE.md` (§4.2, §5, §25) and `README.md`

## Context

Watchlist is a small, personal, multi-user application maintained by one person. It needs a
responsive browser UI and a small server-side JSON API that owns all business logic,
persistence and provider access. The project is also a learning project, so understandable
technology was preferred over enterprise patterns.

## Decision

Build UI and API in **one SvelteKit 2 application** written in **TypeScript**, using
**Svelte 5 runes** for client reactivity. SvelteKit server routes are the backend; there is no
separate backend application. Styling uses native CSS. A headless component library (Bits UI was
named as the preferred candidate) may be added only for a concrete accessibility need.

## Rationale

- One codebase and one deployment unit keep the system small while still allowing clear
  boundaries between presentation, application services, domain functions, adapters and
  persistence.
- TypeScript makes those boundaries explicit and catches integration mistakes early.
- Svelte's derived reactive state fits client-side filtering, sorting and presentation of
  already-loaded data, without a global state-management library.

## Alternatives considered

The original architecture explicitly excluded a separate heavyweight backend application,
specifically a Java/Spring Boot backend and a separate Node.js backend service, as well as
microservices. CSS frameworks (Tailwind CSS, Bootstrap, Semantic UI) were excluded unless a
concrete need arises. No comparison with other full-stack frameworks is recorded.

## Consequences and limitations

- The build and the Worker entry point are owned by `@sveltejs/adapter-cloudflare`. The adapter
  generates a Worker that exports only `default` (still true for adapter 8), so Durable Object classes cannot live in the
  application Worker ([ADR-013](ADR-013-research-durable-object-storage.md)).
- Business logic must be kept out of Svelte components by convention and review
  ([ADR-006](ADR-006-server-owned-business-logic.md)).

## Related

[ADR-002](ADR-002-cloudflare-workers-runtime.md), [ADR-006](ADR-006-server-owned-business-logic.md),
[ADR-010](ADR-010-per-instance-watchlist-workspace.md); `docs/tasks/001-project-bootstrap.md`.
