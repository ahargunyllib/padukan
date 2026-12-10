# Padukan (working name)

One keyboard-first inbox for every issue tracker you work in. Connect several Linear workspaces, Jira sites, GitHub accounts and Trello boards. See what you have to work on in one place. Change status, comment, create issues and plan your day without opening another tab.

The name is a placeholder until it is decided. Replace "Padukan" everywhere when it is.

## Docs

| Doc | What it answers |
| --- | --- |
| [GLOSSARY.md](./GLOSSARY.md) | What we call things. Read this first. |
| [docs/product.md](./docs/product.md) | Who it is for, what it does, what it does not do |
| [docs/keyboard.md](./docs/keyboard.md) | The keyboard model and shortcut map |
| [docs/architecture.md](./docs/architecture.md) | Stack, runtime topology, data model, sync, free-tier budget |
| [docs/providers.md](./docs/providers.md) | Per-tracker facts: auth, APIs, status mapping, limits |
| [docs/roadmap.md](./docs/roadmap.md) | Milestones and their exit criteria |
| [docs/adr/](./docs/adr/) | Decisions that are hard to reverse, and why we made them |

## Stack at a glance

- **Effect 4.2** end to end: `effect/http-api` for the API, `effect/sql` with `@effect/sql-d1` for data, `effect/ui` for the web app ([ADR 0006](./docs/adr/0006-web-app-in-effect-ui.md)).
- **Cloudflare Workers Free plan**: Workers, Static Assets and D1.
- **Alchemy 2** (`alchemy`, `@alchemy.run/cloudflare`) for infrastructure as code, `alchemy dev` locally and `alchemy deploy` to ship.
- **pnpm** monorepo on **Vite+** (`vp`): Oxlint and Oxfmt with Ultracite, tsgo, knip, Changesets, the same setup as `home`, `tuntas` and `bloopy`. See [CONTRIBUTING.md](./CONTRIBUTING.md).
