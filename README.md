# Padukan

Padukan is one keyboard-first inbox for the issues you work on across trackers and accounts. See what is yours in one list. Change its status, assign it, comment on it and plan your day without opening each tracker.

Padukan is a personal tool for now. Sign-in is invite-only: only the emails on an allowlist can use the hosted app at [padukan.ahargunyllib.dev](https://padukan.ahargunyllib.dev). You can still read the code and run your own copy.

## Trackers it supports

Padukan calls each tracker a Provider. Today it supports:

| Provider | What you connect | Statuses |
| --- | --- | --- |
| Linear | Any number of workspaces, through OAuth | Each team's own workflow states |
| GitHub Issues | Each account or organization where the Padukan Inbox GitHub App is installed | Open, Closed, Not planned and Duplicate |
| Native | Nothing: every user gets a "Personal" list | Todo and Done |

Jira, Trello, GitLab, ClickUp, Asana and Plane are in the [roadmap's Backlog](docs/roadmap.md#backlog). They are not built yet.

## What you can do

- See every open issue assigned to you, across every account, in My Issues.
- See issues nobody owns yet in the teams and repositories you follow.
- Change an issue's status with the tracker's real options, assign it to yourself or to nobody, comment on it, and create new issues.
- Plan your day in Today, carry unfinished issues over, and review what is left at the end of the day.
- Find what changed since you last looked, what needs your reply, and what has been stuck for 14 days.
- Snooze an issue until a date, or add it to a later day's plan.
- Let an agent such as Claude Code list, read and change your issues and day plans through Padukan's MCP server. It signs in with an access token you can revoke.

Every action works from the keyboard and the `⌘K` command palette. See the [shortcut map](docs/keyboard.md).

The tracker always holds the truth. Padukan writes each change to the tracker first, then keeps a copy for fast lists. Read the [product description](docs/product.md) for the full list and what Padukan does not do.

## Run it locally

You need:

- Node.js 24 and [Vite+](https://viteplus.dev) (the `vp` command)
- a Cloudflare account, because Alchemy keeps its deploy state there, even for local work (the Free plan is enough)
- a Google OAuth web client, to sign in

Then:

1. Run `vp install`.
2. Copy `apps/api/.env.example` to `apps/api/.env`.
3. In Google Cloud, add `http://localhost:3100/auth/google/callback` as a redirect URI of your OAuth client. Put its ID and secret in `.env`.
4. Put your own email in `USER_ALLOWLIST`. Nobody can sign in while it is empty.
5. Fill in `SESSION_SIGNING_KEY`, `OAUTH_STATE_SIGNING_KEY` and `TOKEN_ENCRYPTION_KEY`. Use a different value for each, from `openssl rand -base64 32`.
6. Run `vp run dev`, then open `http://localhost:3100`.

By default, `LINEAR_PROVIDER` and `GITHUB_PROVIDER` are `fake`. Then Padukan serves two sample Linear workspaces and two sample GitHub accounts from memory, so you need no Linear or GitHub app to try it. `.env.example` explains how to connect the real ones.

To check a change, run `vp run ready`. It formats, lints, checks types, looks for unused code and runs the tests, as CI does.

## How it ships

Padukan runs on the Cloudflare Workers Free plan: one Worker serves the API and the web app, and D1 holds the data. Alchemy deploys it.

Every green push to `main` deploys production. There is no staging. Versions and changelogs come from Changesets. [Releases](docs/engineering/releases.md) covers the flow, the configuration and the migration rules.

## Built with

- [Effect 4](https://effect.website) for the Worker, the data layer and the web app, which uses Effect UI
- [Cloudflare Workers](https://developers.cloudflare.com/workers/) with Static Assets and D1
- [Alchemy](https://alchemy.run) for infrastructure as code
- a pnpm monorepo on [Vite+](https://viteplus.dev)

## Docs

| Doc | What it answers |
| --- | --- |
| [Glossary](GLOSSARY.md) | What we call things. Read this first. |
| [Product](docs/product.md) | Who Padukan is for, what it does and what it does not do |
| [Keyboard](docs/keyboard.md) | The keyboard model and every shortcut |
| [Architecture](docs/architecture.md) | The stack, the Provider interface, the data model, sync and the Free plan budget |
| [Providers](docs/providers.md) | Facts about each tracker's sign-in, API, statuses and limits |
| [Roadmap](docs/roadmap.md) | Milestones, their exit criteria and the Backlog |
| [Decisions](docs/adr/) | Choices that are hard to undo, and why we made them |
| [Contributing](CONTRIBUTING.md) | How to set up, make a change and open a pull request |

## License

[MIT](LICENSE). To report a vulnerability, see [Security](SECURITY.md).
