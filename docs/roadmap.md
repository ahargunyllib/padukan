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
- **Notifications on my phone.** Padukan installs on an iPhone from Safari's Share menu, and pushes a Notification when an Issue needs a reply, is assigned to me, comes back from a Snooze or, if I turn it on, changes. A Cron Trigger syncs every Connection about every 5 minutes, so it works while no tab is open ([ADR 0019](./adr/0019-push-notifications.md)). **Exit:** for one week, I answer a Comment from a Notification without opening the Provider's app first.

## M6: Catch up

My Issues becomes something I can clear each morning, not only a list. Everything here is Padukan's own data, like a Day Plan, and never writes to a Provider. Read state and snooze are new state on an Issue, so each needs an ADR before it is built.

- ~~**What changed since I looked.** Mark an Issue whose Status, Comments or assignee changed since I last opened it, with a key to mark it read or unread. Sync already sees the change; the new data is when the User last saw each Issue.~~ Done: a dot on unread Issues, `u`, an Unread filter and a count by My Issues ([ADR 0012](./adr/0012-unread-issues.md)).
- ~~**Snooze and remind.** Snooze hides an Issue from its Views until a date, or until it changes again. Remind me adds it to that date's Day Plan. It needs its own key: Linear uses `h`, but `h` already moves between Board columns.~~ Done: `b`, `⇧B` and the Snoozed View on `g z` ([ADR 0013](./adr/0013-snooze-and-remind-me.md)).
- ~~**Needs your reply.** Issues where I'm mentioned, and Issues assigned to me whose latest Comment someone else wrote. Check first what each Provider exposes: GitHub's notifications API may not accept GitHub App user tokens, so working it out from Comments may be the only route.~~ Done: the Needs reply View on `g r`, with mentions from Linear notifications and GitHub `filter=mentioned` ([ADR 0014](./adr/0014-needs-reply-and-mentions.md)).
- **Exit:** for one week, I start the day from what changed and what needs a reply in Padukan, instead of from each Provider's notifications.

## M7: Know what to start

- ~~**Due soon in Today.** A section for Issues due today or overdue, offered when I build the Day Plan. Sync already reads the due date.~~ Done: the Due group under Today's plan, with `t` and `⇧D`.
- ~~**Saved Views.** Save a filtered View under a name. It shows in the sidebar and the palette. Filters already live in the URL.~~ Done: "Save View" keeps a View's Filter and search per User, in the sidebar and the palette ([ADR 0015](./adr/0015-saved-views.md)).
- ~~**Blocked and sub-issue badges.** Show "blocked by" and sub-issue progress, read-only, from Linear relations and GitHub dependencies and sub-issues. The pull reads more fields for this, so check its cost against the rate limits and the 10 ms CPU limit.~~ Done: "Blocked" and "2/5" on rows and cards ([ADR 0018](./adr/0018-blocked-and-sub-issue-badges.md)).
- **Smaller improvements:**
  - ~~Natural-language dates, such as "tomorrow 9am", wherever a date is typed, starting with snooze.~~ Done: Snooze and Remind me read days, spans and dates in plain words, and read past a time of day.
  - ~~Recently viewed Issues first in the palette.~~ Done: the last 8 Issues whose details were opened, kept per browser.
  - ~~A stale badge on an Issue that has kept the same Status for N days. It needs the time the Status last changed.~~ Done: "Stale" on a Todo or In Progress Issue whose Status hasn't changed for 14 days ([ADR 0016](./adr/0016-stale-issues.md)).
  - ~~An end-of-day review of the Day Plan, next to carry-over.~~ Done: the Wrap-up on `⇧W` in Today, which moves what is left to tomorrow.
  - ~~A mark on Issues an agent changed through MCP.~~ Done: an agent's Status, assignee or Comment marks the Issue unread, with a diamond for a dot ([ADR 0017](./adr/0017-agent-changes-are-unread.md)).
- **Exit:** each morning, the Day Plan I build starts from what is due and what I can start, without opening a Provider to check.

## Backlog

These are planned but off the main roadmap: I can't use them every day or check an exit criterion right now. An item goes back on the roadmap, after the current milestone, when I need it every day. For a Provider, that means when I start working in it. The Provider interface stays ready for every Provider, and their facts stay in [Providers](./providers.md).

### Providers

- **Jira:** 3LO OAuth with one Connection per site. A shared token set across sites. JQL incremental pull. Status changes through transitions. Comments converted to and from ADF. **Exit:** a client's Jira issues sit next to Linear issues and I can move them through their workflow.
- **Trello:** OAuth 2.0 with PKCE. Boards as Sources, lists as Statuses, with a Status Category mapping UI. **Exit:** a friend's Trello board works next to everything else.
- **GitLab Issues:** OAuth 2.0 with PKCE, close to the GitHub Provider. Projects as Sources. Configurable statuses on paid tiers, open and closed on Free. Self-managed instances each need their own OAuth app.
- **ClickUp:** OAuth 2.0 without PKCE or refresh tokens. One pull per workspace, filtered by assignee and update time. Status types map to Status Categories.
- **Asana:** OAuth 2.0 with PKCE; one grant covers every workspace. Projects as Sources. Only done or not done, unless sections are mapped.
- **Plane:** OAuth 2.0. State groups map one to one onto Status Categories. The work-items API documents no update-time filter yet, and the limit is 60 requests a minute.

### Features

- **GitHub review requests:** pull requests that ask for my review, next to my Issues. It needs a decision first: a pull request isn't an Issue in the glossary, and the GitHub App asks only for the Issues permission.
- **Quick capture into Native:** forward an email (Cloudflare Email Workers) to create a Native Issue. Due dates on Native Issues would come with it.

## After v1

- Webhooks with Queues, Durable Objects for realtime, and polling kept as a safety net.
- SaaS: public sign-up, Workers Paid plan, billing, organizations.
