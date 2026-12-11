# Roadmap

Each milestone ends with something usable every day. Don't start the next one until the current one's exit criteria hold in production on the Free plan.

## M0: Foundations

- ~~Apps and packages (`apps/web`, `apps/api`, `packages/domain`, `packages/api`) on the existing Vite+ setup. Remove the "no app yet" guard from `deploy-api.yml` and `--passWithNoTests` from the `ready` script.~~ Done. `packages/providers` arrives with Linear in M1; repositories stay in `apps/api` (see [architecture](./architecture.md#repository-layout)).
- ~~`apps/api/alchemy.run.ts` with one Worker, Static Assets and D1. `alchemy dev` works locally and `alchemy deploy` works to a free account.~~ Done.
- ~~App login: Google only, invite-only through an allowlist ([ADR 0005](./adr/0005-google-sign-in-invite-only.md)).~~ Done in #2.
- ~~`HttpApi` skeleton shared between the api and web apps.~~ Done: `packages/api`.
- ~~**Effect UI spike (1 day):** a list with keyboard focus, a filterable menu and a `⌘K` palette. Decide: Effect UI or React with Atom. Write the decision as an ADR.~~ Done: Effect UI, [ADR 0006](./adr/0006-web-app-in-effect-ui.md).
- ~~**Exit:** sign in on the deployed URL and see an empty My Issues page.~~ Done.

## M1: Linear, end to end

- ~~Linear OAuth with PKCE and refresh-token rotation (compare-and-swap). Several workspaces, each one a Connection with a label.~~ Done. Built against a fake Linear ([ADR 0007](./adr/0007-fake-linear-until-the-oauth-app-exists.md)); production uses the real Linear since 2026-12-11.
- ~~Identity saved when a Connection is created.~~ Done.
- ~~Sync on focus plus a 60 s poll, incremental by `updatedAt`.~~ Done.
- ~~My Issues view, grouped by Status Category and labelled by Connection.~~ Done.
- ~~Actions: change Status, Comment (read and add), create Issue.~~ Done.
- ~~Keyboard shell: palette, `j`/`k`, `s`, `m`, `c`, `o`, `Enter`, `Esc`, focus restoration, optimistic updates with revert.~~ Done. `⌘C` and `r` are not built yet ([#12](https://github.com/ahargunyllib/padukan/issues/12)).
- ~~Measure CPU time per sync request against the 10 ms limit.~~ Done: a warm sync costs 2–4 ms; the first request in a new isolate costs 28–116 ms on any path ([CPU time per request](./engineering/cpu.md), [#15](https://github.com/ahargunyllib/padukan/issues/15)).
- ~~**Exit:** for one week, I use it instead of opening Linear to find and update my work, across 2+ workspaces.~~ Done.

## M2: Seeing more than "mine"

- ~~Sources page: list every Source per Connection, follow or unfollow.~~ Done: `g s`, with `Space` to follow. Sync pulls every Issue in a Followed Source.
- ~~Unassigned and Source Views. Filters by Connection, Source and Status Category. `/` search.~~ Done: `g u` and one View per Source, with the same layouts, grouping, ordering and filters as My Issues.
- ~~**Exit:** I can triage issues that aren't assigned to me yet in my Followed Linear teams.~~ Done.

## M3: GitHub Issues

- ~~GitHub App with the Issues permission. One Connection per installation.~~ Done. One grant connects every account where the app is installed. Built against a fake GitHub until the app exists ([ADR 0008](./adr/0008-fake-github-until-the-github-app-exists.md)).
- ~~Open/closed with `state_reason`.~~ Done: Open, Closed, Not planned and Duplicate. Native issue statuses are still in public preview, so they wait ([Providers](./providers.md#github-issues-m3)).
- ~~**Exit:** issues assigned to me on GitHub repos appear in My Issues and I can close or comment on them.~~ Done.

## M4: Today (Day Plan)

- ~~Today View: add with `t`, reorder with `⌥↑`/`⌥↓`, carry over unfinished Issues with `⇧T`.~~ Done: `g t`. `t` works in every View, and a planned Issue is marked "Today" there.
- ~~Live Status shown on planned Issues.~~ Done: Today reads each Issue's synced Status, and a Status change shows at once.
- ~~**Exit:** I start each day by building a Day Plan in Padukan.~~ Done.

## M5: Native tracker

- ~~One automatic Native Connection with a single list: title, notes, Todo/Done, comments.~~ Done: every User has a "Personal" list in a Native Connection, made at sign-in and by migration for existing Users. Create with `c`, keyed `P-1`, `P-2`, …
- ~~Native Issues appear in My Issues and can be added to a Day Plan.~~ Done: Native goes through the same Provider interface, sync and Actions as Linear and GitHub ([ADR 0003](./adr/0003-native-tracker-is-a-provider.md)).
- **Exit:** personal to-dos live here instead of a separate app.

## Outside the milestones

- ~~Act on a Selection: `x` selects Issues, then `s` and `t` change Status or plan them all at once ([ADR 0010](./adr/0010-status-change-on-a-selection.md)).~~ Done.
- ~~Change assignee: `a` assigns the focused or selected Issues to the Identity or to nobody, from the keyboard, the palette, the right-click menu, the detail panel and MCP ([ADR 0011](./adr/0011-assign-to-the-identity-or-nobody.md)).~~ Done.
- ~~MCP server: agents such as Claude Code read and act on Issues and Day Plans, signed in with Access Tokens ([ADR 0009](./adr/0009-mcp-server-with-access-tokens.md)).~~ Done. OAuth for MCP clients is next ([#33](https://github.com/ahargunyllib/padukan/issues/33)).

## Deferred: Jira and Trello

Padukan will still support Jira and Trello, but they are off the main roadmap: I have no project in either right now, so I can't use them every day or check an exit criterion. A Provider goes back on the roadmap, after the current milestone, when I start working in it. The Provider interface stays ready for both, and their facts stay in [Providers](./providers.md).

- **Jira:** 3LO OAuth with one Connection per site. A shared token set across sites. JQL incremental pull. Status changes through transitions. Comments converted to and from ADF. **Exit:** a client's Jira issues sit next to Linear issues and I can move them through their workflow.
- **Trello:** OAuth 2.0 with PKCE. Boards as Sources, lists as Statuses, with a Status Category mapping UI. **Exit:** a friend's Trello board works next to everything else.

## After v1

- Webhooks with Queues, Durable Objects for realtime, and polling kept as a safety net.
- SaaS: public sign-up, Workers Paid plan, billing, organizations.
