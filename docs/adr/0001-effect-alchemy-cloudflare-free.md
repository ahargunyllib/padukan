# Effect end to end, on the Cloudflare Free plan, deployed with Alchemy

Padukan is written in Effect 4 from the database to the UI (`effect/sql`, `effect/http-api`, `effect/ui` or `effect/reactivity`). It runs on one Cloudflare Worker with D1 on the Free plan, and its infrastructure is defined with Alchemy 2. This gives one typed language for errors, retries, resources and tests; costs nothing while it is a personal tool; and matches the stack already used in `home` and `effect-cloudflare`. We accept the Free plan's 10 ms CPU limit per request. That shapes the sync design ([0004](./0004-polling-first-sync.md)), and moving to Workers Paid is a billing change, not a rewrite.

**Revisit when:** a sync request regularly needs more than 10 ms of CPU, or Alchemy 2 blocks a release for more than a week.

## Considered Options

- **Hono + Drizzle + React (the nesra-mom stack).** Proven and boring. Rejected because the goal is a fully Effect codebase, and Effect's `HttpApi` gives typed clients and OpenAPI for a future public API.
- **Wrangler instead of Alchemy.** Rejected: Alchemy 2 is Effect-native, so infrastructure and app share one model and one language.

## Consequences

- `effect/ui` is experimental. The M0 spike decides between it and React with Atom. That choice gets its own ADR.
- Alchemy 2 is still in beta. Pin exact versions and upgrade on purpose.
