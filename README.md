# Padukan

[![CI](https://github.com/ahargunyllib/padukan/actions/workflows/ci.yml/badge.svg)](https://github.com/ahargunyllib/padukan/actions/workflows/ci.yml) [![Live](https://img.shields.io/badge/live-padukan.ahargunyllib.dev-2f855a)](https://padukan.ahargunyllib.dev)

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

## Screenshots

These come from `vp run dev` with the fake Linear and GitHub Providers, so every Issue in them is sample data.

**My Issues.** Every open Issue assigned to you, from two Linear workspaces, two GitHub accounts and the Native "Personal" list, in one list grouped by Status Category. Badges show what is in Today, what is blocked and what is due.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/my-issues-dark.png">
  <img src="docs/images/my-issues-light.png" alt="My Issues listing Issues from Linear, GitHub and the Personal list, grouped into In Progress, Todo and Backlog">
</picture>

**Change Status.** `s` lists the Statuses the Issue's own tracker offers, here a Linear team's workflow, and a number key picks one. The detail panel reads the description and Comments live from Linear.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/change-status-dark.png">
  <img src="docs/images/change-status-light.png" alt="The Change Status menu listing a Linear team's seven Statuses over an open Issue's detail panel">
</picture>

**Today.** The Day Plan. `t` adds the focused Issue from any View, and Wrap up (`⇧W`) carries what is unfinished over to tomorrow.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/today-dark.png">
  <img src="docs/images/today-light.png" alt="Today's Day Plan with five Issues from Linear, GitHub and the Personal list">
</picture>

**Command palette.** `⌘K` finds any Issue and lists every Action with its key.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/command-palette-dark.png">
  <img src="docs/images/command-palette-light.png" alt="The command palette with recent Issues and the Actions on the focused Issue, each with its key">
</picture>

## How it works

One Worker on the Cloudflare Workers Free plan serves the web app as Static Assets, the JSON API and the MCP server. D1 holds Padukan's copy of your Issues and its own data, such as Day Plans ([ADR 0001](docs/adr/0001-effect-alchemy-cloudflare-free.md)).

```mermaid
flowchart LR
    you([You, in a browser]) -- "web app and /api" --> worker
    agent([An agent such as Claude Code]) -- "/mcp with an Access Token" --> worker

    subgraph cf [Cloudflare Workers Free plan]
        worker["Worker<br/>Static Assets, HttpApi, MCP server"] <--> d1[("D1<br/>Issues, Day Plans, Users")]
        worker -- "Provider interface" --> native["Native Provider<br/>tables in D1"]
    end

    worker -- "Provider interface<br/>GraphQL, OAuth" --> linear[Linear]
    worker -- "Provider interface<br/>REST, GitHub App" --> github[GitHub Issues]
```

- **One Provider interface.** Linear, GitHub and Native all implement it, so a View or an Action never has a case for one tracker ([ADR 0003](docs/adr/0003-native-tracker-is-a-provider.md)). A new tracker is a new implementation of that interface.
- **Lists read D1 only**, so they stay fast and cheap. Status options, descriptions and Comments are read live from the tracker and never stored.
- **The Free plan sets the shape.** A request gets 10 ms of CPU and 50 subrequests, so each sync request pulls one Connection, at most 3 pages of 50 Issues. The [budget](docs/architecture.md#cloudflare-free-budget) has the numbers.

### How a change flows

```mermaid
sequenceDiagram
    actor You
    participant App as Web app
    participant Worker
    participant Provider as Provider<br/>(Linear, GitHub or Native)
    participant D1

    You->>App: s, then "In Progress"
    App->>App: Show the new Status at once
    App->>Worker: POST /api/issues/:id/status
    Worker->>Provider: Change the Status
    Provider-->>Worker: The Issue as the tracker now holds it
    Worker->>D1: Store that Issue
    Worker-->>App: The stored Issue

    loop On open, on focus, then every 60 s
        App->>Worker: POST /api/connections/:id/sync
        Worker->>Provider: Issues updated since the last pull
        Worker->>D1: Store only the rows that changed
    end
```

- **The tracker holds the truth** ([ADR 0002](docs/adr/0002-provider-is-source-of-truth.md)). An Action writes to the tracker first, then stores what the tracker returns. There is no queue of pending changes. If the tracker refuses, the row goes back to how it was and offers Retry. A success offers Undo.
- **Sync pulls, and the app drives it** ([ADR 0004](docs/adr/0004-polling-first-sync.md)). Each pull asks only for Issues updated since the Connection's cursor, and writes only the rows that changed. A new Status, assignee or Comment made in the tracker itself marks the Issue unread ([ADR 0012](docs/adr/0012-unread-issues.md)).
- **Fakes stand in for the real trackers** in development and tests. They run the real Linear and GitHub Providers over a fake HTTP client ([ADR 0007](docs/adr/0007-fake-linear-until-the-oauth-app-exists.md), [ADR 0008](docs/adr/0008-fake-github-until-the-github-app-exists.md)).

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

Alchemy deploys the Worker and its D1 database. Every green push to `main` deploys production. There is no staging. Versions and changelogs come from Changesets. [Releases](docs/engineering/releases.md) covers the flow, the configuration and the migration rules.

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
