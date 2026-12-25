# Architecture

## Stack (versions checked 2026-12-11)

| Layer | Choice | Version |
| --- | --- | --- |
| Language and runtime | TypeScript on Cloudflare Workers; Node 24 and pnpm through Vite+ for tooling |  |
| Core | `effect` | 4.2.1 |
| HTTP API | `effect/http-api` (`HttpApi`, `HttpApiGroup`, `HttpApiEndpoint`, `HttpApiBuilder`) | in `effect` |
| HTTP client (Providers) | `effect/http` (`HttpClient`, `FetchHttpClient`), and `effect/graphql` for Linear | in `effect` |
| Data | `effect/sql` (`SqlClient`, `SqlSchema`, `SqlModel`) with `@effect/sql-d1` | 4.2.1 |
| Crypto | `effect/crypto` (`Aead`, `Mac`) for token encryption and webhook signatures later | in `effect` |
| Web app | `effect/ui` (experimental since 4.2.0), built by Vite and served as the `api` Worker's Static Assets. See [ADR 0006](./adr/0006-web-app-in-effect-ui.md) | 4.2.1 |
| App login | Google OpenID Connect written in Effect (`effect/crypto`, `effect/http`), invite-only. See [ADR 0005](./adr/0005-google-sign-in-invite-only.md) | in `effect` |
| Infrastructure | `alchemy`, `@alchemy.run/cloudflare` | 2.0.0-beta.88 |
| Testing | `@effect/vitest` | 4.2.1 |
| Tooling | Vite+ (`vp`): Oxlint and Oxfmt with Ultracite, tsgo (`@effect/tsgo`), knip, Changesets | same as `home` and `tuntas` |

`effect/ui` is marked experimental. The M0 spike built a list with keyboard focus, a filterable menu and a command palette with it, and none of them fought the framework. [ADR 0006](./adr/0006-web-app-in-effect-ui.md) records the decision and the workarounds.

## Runtime topology (Free plan)

```
Browser (web app, static assets)
   │  HTTPS, same origin
   ▼
Worker "api"  ── HttpApi ──► D1 "padukan"
   │
   └── fetch ──► Linear / GitHub APIs
```

- **One Worker** serves the API, the OAuth callbacks and the static web app (Workers Static Assets: free and unlimited).
- **Routing.** A request for a file in `apps/web/dist` gets the file. The Worker runs first for `/health`, `/auth/*`, `/api/*`, `/mcp`, `/connections/*/authorize`, `/connections/*/install` and `/connections/*/callback`. Any other path gets the app's `index.html`, and the app routes on the client. JSON endpoints live under `/api/`.
- **Connecting.** `GET /connections/:provider/authorize` starts OAuth with PKCE and a signed `connect_state` cookie scoped to `/connections`. `GET /connections/:provider/callback` saves the Connection, its Identity and its Sources, then redirects to `/connections?connected=<id>` or `?connectError=<code>`. Connecting a workspace that is already connected refreshes its tokens and Identity instead of adding a second Connection. One GitHub grant reaches every account where the app is installed, so one callback can save several Connections. They share one Credential. A grant that reaches no account opens the Provider's install page when it has one (`Provider.installUrl`, GitHub), and otherwise redirects with `?connectError=no_account`. `:provider` is Linear or GitHub only. The Native Connection is never connected: sign-in makes it for every User, and it can't be disconnected.
- **MCP.** `POST /mcp` is Padukan's MCP server, for agents such as Claude Code. A client signs in with an Access Token as `Authorization: Bearer <token>`; without a valid one it gets 401. It speaks the sessionless MCP revision `2026-07-28` through Effect's `McpServer.layerHttpRequestScoped`, so each request runs on its own in whichever isolate answers it. Its tools call the same Stores and Actions as the HTTP handlers, so a new Action on an Issue also needs a tool in `apps/api/src/modules/mcp/tools.ts`. See [ADR 0009](./adr/0009-mcp-server-with-access-tokens.md).
- **Which Linear.** `LINEAR_PROVIDER=fake` runs the real Linear Provider over a fake `HttpClient` with sample workspaces; `linear` talks to Linear. See [ADR 0007](./adr/0007-fake-linear-until-the-oauth-app-exists.md).
- **Which GitHub.** `GITHUB_PROVIDER=fake` (the default) runs the real GitHub Provider over a fake `HttpClient` with two sample accounts; `github` talks to GitHub through the Padukan GitHub App. See [ADR 0008](./adr/0008-fake-github-until-the-github-app-exists.md).
- **One D1 database** holds app data, including Users and Sessions.
- **Custom domain:** `padukan.ahargunyllib.dev`. `workers.dev` is turned off.
- **One Cron Trigger** (`* * * * *`) syncs in the background and sends Notifications ([ADR 0019](./adr/0019-push-notifications.md)). Each run syncs at most one Connection, so it stays under the same limits as a request. See [Background sync and Notifications](#background-sync-and-notifications).
- **The web app is a PWA.** `apps/web/public` holds `manifest.webmanifest`, the icons and `sw.js`. The service worker caches nothing. It shows pushed Notifications and opens the Issue a tap names.
- **Not used in v1:** Queues, Durable Objects, KV. They are available on the Free plan; we add them only when webhooks or realtime arrive (see [ADR 0004](./adr/0004-polling-first-sync.md)).

### Alchemy stack (shape, not final code)

```ts
// apps/api/alchemy.run.ts
export default Stack(
  "padukan",
  { providers: Cloudflare.providers(), state: Cloudflare.state() },
  Effect.gen(function* () {
    const db = yield* Cloudflare.D1.Database("Db", {
      migrationsDir: "./migrations",
    });
    const app = yield* Api; // Cloudflare.Worker / Website.EffectUI bound to db + secrets
    return { url: app.url };
  })
);
```

Secrets go in Alchemy secrets and are bound to the Worker: Provider OAuth client ids and secrets, the token encryption key, the session and OAuth state signing keys, and the sign-in allowlist. The full list is in [releases](./engineering/releases.md#configuration).

## Repository layout

```
apps/
  web/                 effect/ui app, built by Vite into apps/web/dist
  api/                 alchemy.run.ts + Worker entry: HttpApi handlers, OAuth callbacks, repositories, migrations/
packages/
  domain/              Schemas and tagged errors: User, Issue, Connection, Source, Status
  api/                 The HttpApi definition, shared by the Worker and the web app
  providers/           Provider interface + linear/, github/ (Jira and Trello are in the roadmap's Backlog)
```

`packages/api` owns the `HttpApi` definition, so the web app gets a typed client from `HttpApiClient`, and Effect UI queries and Commands from `UiHttpApi`, with no code generation. Repositories live next to the module that uses them in `apps/api/src/modules/`, as `auth/store.ts` does, instead of a separate `packages/db`. The Native Provider is a repository over D1, so it lives there too, in `apps/api/src/modules/native/`.

## Call graph

Production:

```ts
HTTP handlers (HttpApiBuilder)
  → IssuesApi.list            reads D1 only
    → IssueRepo
  → SyncApi.syncConnection    pulls one Connection
    → SyncService
      → ConnectionRepo (tokens, cursor)
      → ProviderRegistry.get(provider)
        → LinearProvider | GitHubProvider | NativeProvider
          → TokenService.withFreshToken (refresh with CAS)
          → HttpClient
      → IssueRepo.upsertChanged
  → ActionsApi.refresh | setStatus | setAssignee | comment | create
    → ProviderRegistry.get(provider).<action>   (refresh calls get)
    → IssueRepo.upsert (write-through result)
  → DayPlansApi.get | set
    → DayPlans Store (day_plan_entry joined to issue)
  → AccessTokensApi.list | create | revoke
    → AccessTokens (access_token)
  → SavedViewsApi.list | create | delete
    → SavedViews Store (saved_view)
  → NotificationsApi.get | setSettings | addDevice | removeDevice | test
    → Notifications Store (push_device, notification_setting)
    → Notifier → WebPush → HttpClient (the Device's push service)

Cron Trigger (every minute)
  → Cron.fire
    → Notifications Store.dueConnection → SyncService (as above)
      → IssueRepo.upsertChanged returns the changes → Notifier.notify
    → Notifications Store.endedSnoozes → Notifier.notify

MCP (POST /mcp, McpServer.layerHttpRequestScoped)
  → Authenticate middleware: AccessTokens.verify, Allowlist.check → McpUser
  → tools: list_issues, get_issue, refresh_issue, set_status, add_comment, create_issue, …
    → the same IssueRepo, Actions, Sync and DayPlans Store as the HTTP handlers
```

Tests:

```ts
HTTP handlers
  → SyncService
    → ProviderRegistry.layerTest
      → LinearProvider.layerFake (recorded fixtures)
    → IssueRepo.layer
      → SqlClient (sqlite in-memory or local D1)
```

## The Provider interface

Every Provider, including Native, implements one Effect service shape. This is the most important seam in the codebase.

```ts
interface Provider {
  readonly id: "linear" | "github" | "native"; // "jira" and "trello" when they leave the Backlog
  readonly capabilities: Capabilities; // e.g. { comments: true, create: true, statusModel: "workflow" | "transitions" | "openClosed" | "lists" }
  readonly installUrl: Option<URL>; // GitHub: the app's install page. Others: none

  // Connection lifecycle
  authorizeUrl(state, pkce): Effect<URL>;
  exchangeCode(code, pkce): Effect<TokenSet>;
  refresh(tokens): Effect<TokenSet>;
  discover(tokens): Effect<ReadonlyArray<ConnectionDraft>>; // Linear: 1 workspace. Jira: N sites. GitHub: N installations.
  identity(conn): Effect<Identity>;

  // Read
  listSources(conn): Effect<ReadonlyArray<Source>>;
  pull(conn, scope, cursor): Effect<{ issues: ReadonlyArray<Issue>; mentioned: ReadonlyArray<Issue>; cursor }>; // incremental by updated time; each Issue carries its newest Comment's time and whether the Identity wrote it. `mentioned`: on the first page only, up to 50 Issues that mention the Identity, newest first
  get(conn, issue): Effect<Issue>; // one Issue as it is now, for a refresh
  statusOptions(conn, issue): Effect<ReadonlyArray<StatusOption>>; // Jira: live transitions
  detail(conn, issue): Effect<{ description; comments }>; // fetched live when the detail panel opens

  // Actions
  setStatus(conn, issue, option): Effect<Issue>;
  setAssignee(conn, issue, "identity" | "nobody"): Effect<Issue>; // Padukan knows no one else
  addComment(conn, issue, body): Effect<Comment>;
  createIssue(conn, source, input): Effect<Issue>;
}
```

Errors are tagged: `ProviderAuthExpired`, `ProviderRateLimited { retryAfter }`, `ProviderForbidden`, `ProviderNotFound`, `ProviderUnavailable`. The UI decides what to show from the tag. When a Connection gets `ProviderAuthExpired`, it is marked "needs reconnect".

## Data model (D1)

```
users                                        id, email, name, google_subject
sessions                                     id, token_hash (SHA-256), user_id, expires_at
access_token                                 id, user_id, name, token_hash (SHA-256), created_at, last_used_at (written at most hourly)

credential                                   one OAuth grant; may back several Connections
  id, user_id, provider
  access_token_enc, refresh_token_enc, token_expires_at, token_version
  status ("active" | "needs_reconnect")

connection
  id, user_id, credential_id (nullable for Native), provider
  external_account_id                           (Linear org id | Jira cloudId | GitHub account node id | Trello member id)
  label ("Work"), display_name
  identity_external_id, identity_name           ← who "me" is in this Connection
  last_synced_at, sync_cursor (json)
  background_sync_at (nullable)                ← when the Cron Trigger last tried it (ADR 0019)
  UNIQUE (user_id, provider, external_account_id)

source
  id, connection_id, external_id, kind ("team"|"project"|"repo"|"board"|"list"), name, followed (bool)

issue
  id, connection_id, source_id, external_id, key ("ENG-142"), title, url
  status_external_id, status_name, status_category, status_position
  assignee_external_id (nullable), assigned_to_me (bool), priority (nullable), due_on (nullable)
  external_updated_at, synced_at, removed (bool)
  unread (bool), changed_at (nullable)          ← read state, Padukan's own (ADR 0012)
  last_comment_at (nullable), last_comment_mine (bool)   ← the newest Comment's time and author, never its text
  snoozed (bool), snoozed_until (nullable)      ← a Snooze, Padukan's own (ADR 0013)
  mentioned (bool)                              ← it mentioned the Identity once, so it stays in scope (ADR 0014)
  status_changed_at (nullable)                  ← when sync saw its Status change, for stale (ADR 0016)
  agent_changed (bool)                          ← an agent changed it through MCP since the User read it (ADR 0017)
  blocked_by, sub_issues_closed (nullable), sub_issues_total (nullable)   ← read-only relation counts (ADR 0018)
  UNIQUE (connection_id, external_id)
  INDEX (assigned_to_me, status_category), INDEX (source_id, status_category)

status_map (planned, with Trello)           Trello lists → Status Category, user-editable
  source_id, status_external_id, status_category

native_issue                                 the Native Provider's own Issues (its truth; `issue` holds the copy)
  id, user_id, number (key P-<number>), title, notes (nullable), done (bool), assigned (bool)
  created_at, updated_at
  UNIQUE (user_id, number)

native_comment                               Comments on Native Issues only
  id, native_issue_id, body, created_at

day_plan_entry
  user_id, plan_date (YYYY-MM-DD, user's timezone), issue_id, position
  PRIMARY KEY (user_id, plan_date, issue_id)

saved_view                                   a Saved View (ADR 0015)
  id, user_id, name, base ("mine"|"unassigned"|"source"), source_id (nullable, ON DELETE CASCADE)
  filters (json), search, created_at
  INDEX (user_id)

push_device                                  a Device that gets Notifications (ADR 0019), at most 10 per User
  id, user_id, endpoint (UNIQUE), p256dh, auth, created_at
  INDEX (user_id)

notification_setting                         which reasons notify; no row means the defaults
  user_id (PRIMARY KEY), needs_reply, assigned, snooze_ended (default 1), changed (default 0)
```

- Comments from external Providers are **not** stored. They are fetched live when the detail panel opens, which keeps D1 writes low. The pull reads only each Issue's newest Comment: its time and whether the Identity wrote it ([ADR 0012](./adr/0012-unread-issues.md)).
- Tokens live in `credential`, not `connection`. One Jira grant covers several sites, and one GitHub user token covers several installations. Each site or installation is its own Connection, but they share one rotating refresh token. If that token were copied into each Connection row, the first refresh would invalidate all the other copies. A Linear Credential backs exactly one Connection.
- The Native Provider keeps its Issues in `native_issue` and `native_comment`. Sync copies them into `issue`, under a Connection with `provider = "native"` and no Credential, as it does for any Provider. `TokenService.withFreshToken` runs a Connection without a Credential with an empty token.
- `issue.url` is `NOT NULL`, so an Issue with no page in its Provider (Native) stores `''`, which the Issues store reads as no URL.
- The UI reads `assigned_to_me` (set at sync time from `identity_external_id`), so My Issues needs no join.
- A Day Plan's `plan_date` is the date in the browser's timezone; the Worker never guesses a timezone. Saving a plan replaces its rows in one D1 `batch`, at most 50 Issues, one statement per row. Disconnecting a Connection deletes its Issues, and `ON DELETE CASCADE` takes them out of every Day Plan.

## Sync (v1: pull only)

See [ADR 0004](./adr/0004-polling-first-sync.md).

1. **List endpoints read D1 only.** They are fast and cost very little CPU.
2. **The client drives freshness.** When the app opens, when the window gains focus, and then every 60 s while it is visible, the client calls `POST /api/connections/:id/sync`. Each Connection gets its own request, one after another. One request handles one Connection, which keeps each invocation under the 10 ms CPU and 50 subrequest limits.
3. **Pulls are incremental.** Each Provider pulls only Issues updated since `sync_cursor`, with a 2-minute overlap, oldest first. Linear also returns an Issue with a Comment newer than the cursor, since a Comment may not move its `updatedAt`. One request reads at most 3 pages of 50; the cursor moves to the newest Issue read, and the next poll continues from there. Once a pull reads to the end, the cursor also moves past the newest Comment it saw. Only rows whose `external_updated_at`, scope or newest Comment changed get an upsert. The first pull of a Connection skips finished Issues, so open ones fill in fast. Its cursor then goes back 90 days (`CLOSED_WINDOW`), and the next polls read the Issues closed since ([ADR 0020](./adr/0020-done-and-canceled-issues.md)).
4. **Scope:** Issues assigned to the Identity, plus every Issue in a Followed Source. Each pull also asks for open Issues D1 holds in scope (up to 90, under D1's 100 bound parameters; those outside Followed Sources first), so an Issue that was reassigned or moved comes back once and is marked `removed`. Archived or deleted Issues are marked `removed` too. Changed rows are written in one D1 `batch`.
5. **Following a Source** clears the Connection's `sync_cursor` and `last_synced_at`, and the web app syncs that Connection at once. The next pulls read the Connection's open Issues from the start, 3 pages per poll, so a large Source fills in over a few polls, and then the last 90 days of closed ones. **Unfollowing** marks the Source's Issues that aren't assigned to the Identity `removed`. Following it again revives the ones still open.
6. **Unread** ([ADR 0012](./adr/0012-unread-issues.md)). When the upsert sees a new Status, a new assignee, a newer Comment someone else wrote, or an Issue that came into scope, it marks the Issue unread. The first pull marks nothing, and neither does an Issue that comes into scope already Done or Canceled. An Action's own result leaves read state alone, and so does a Comment added through Padukan. A refresh (`r`) marks changes like a sync. Opening the detail panel or `u` marks Issues read with `POST /api/issues/read`. The same change ends a Snooze ([ADR 0013](./adr/0013-snooze-and-remind-me.md)): the upsert clears `snoozed` and `snoozed_until`. A date Snooze ends on its own: lists compare `snoozed_until` with the time in SQL, so nothing has to wake it. An ended date Snooze reads as unread, and `POST /api/issues/read` clears it.
7. **Mentions** ([ADR 0014](./adr/0014-needs-reply-and-mentions.md)). The first page of each pull also reads up to 50 Issues that mention the Identity: Linear in the same GraphQL request, GitHub with one more REST subrequest. They are stored with `mentioned = 1` and stay in scope, but don't move the cursor. Needs reply is computed in SQL from `mentioned`, `assigned_to_me` and the newest Comment.
8. **Skip if fresh.** If `last_synced_at` is under 30 s old, return immediately. This guards against several tabs and fast refocusing.
9. **Actions write through** ([ADR 0002](./adr/0002-provider-is-source-of-truth.md)): call the Provider, then upsert the returned Issue. No pending-mutation queue. A refresh (`r`) works the same way: `Provider.get` reads one Issue, and the upsert stores it, so it costs one subrequest instead of a pull.
10. **The client is optimistic.** A Status or assignee change patches the My Issues query the moment it is issued (`SetStatus` and `SetAssignee` declare the patch). If the Provider refuses, the patch drops, the row reverts, and a message offers Retry. A success offers Undo, which is the same Action back to the old Status or assignee. Taking someone else's Issue can't be undone, because Padukan doesn't know who they are. The detail panel's description and Comments, and the Status options, are read live from the Provider and never stored.

| Endpoint | Does |
| --- | --- |
| `GET /api/issues?view=mine` | My Issues, from D1 |
| `GET /api/issues?view=unassigned` | Unassigned: open Issues nobody owns in Followed Sources, from D1 |
| `GET /api/issues?view=source&source=:id` | One Source's open Issues, whoever owns them, from D1 |
| `GET /api/issues?view=…&closed=true` | Any of these Views, with its Done and Canceled Issues after the open ones: the 100 most recently updated (`CLOSED_LIMIT`) |
| `GET /api/issues?view=needsReply` | Needs reply: open, unsnoozed Issues that mention the Identity or are assigned to it, whose newest Comment isn't the Identity's, newest first, from D1 |
| `GET /api/issues?view=snoozed` | Snoozed: open snoozed Issues, soonest back first, from D1. The other views leave them out |
| `POST /api/connections/:id/sync` | Pulls one Connection |
| `GET /api/sources` | Every Source, with whether it is followed |
| `PATCH /api/sources/:id` | Follow or unfollow a Source |
| `GET /api/issues/:id/statuses` | The Statuses the Issue can move to (live) |
| `GET /api/issues/:id/detail` | Description and Comments (live) |
| `POST /api/issues/:id/refresh` | Read one Issue from its Provider, then store it |
| `POST /api/issues/read` | Mark Issues read or unread (up to 50). Padukan's own data |
| `PUT /api/issues/snooze` | Snooze Issues until an instant or until they change, or unsnooze them (up to 50). Padukan's own data |
| `POST /api/issues/:id/status` | Change Status, then store the result |
| `POST /api/issues/:id/assignee` | Assign to the Identity or to nobody, then store the result |
| `POST /api/issues/:id/comments` | Add a Comment |
| `POST /api/issues` | Create an Issue in a Source, assigned to the Identity |
| `GET /api/day-plans/:date` | One date's Day Plan, in order, with the unfinished Issues of the last Day Plan before it and the Issues due by then that it doesn't hold, from D1 |
| `PUT /api/day-plans/:date` | Replace one date's Day Plan with these Issues, in this order |
| `POST /api/day-plans/:date/add` | Add Issues to the end of that Day Plan, keeping the ones already in it; the Wrap-up moves unfinished Issues to tomorrow with it |
| `POST /api/day-plans/:date/remind` | Remind me: add Issues to the end of that Day Plan and snooze them until the date starts |
| `GET /api/access-tokens` | The User's Access Tokens, without their secrets |
| `POST /api/access-tokens` | Create an Access Token. The response is the only place its secret appears |
| `DELETE /api/access-tokens/:id` | Revoke an Access Token |
| `GET /api/notifications` | The server's VAPID public key, the User's Notification settings and how many Devices they have |
| `PUT /api/notifications/settings` | Choose which reasons notify |
| `POST /api/notifications/devices` | Add this browser's push subscription as a Device (at most 10) |
| `POST /api/notifications/devices/remove` | Forget a Device by its endpoint |
| `POST /api/notifications/test` | Send a test Notification to every Device |
| `POST /mcp` | The MCP server, signed in with an Access Token |

### Token refresh without races

Linear, Jira and Trello all **rotate** refresh tokens. If two requests refresh at the same time, one of them invalidates the other.

- `TokenService.withFreshToken` refreshes when the token has less than 5 minutes left. It writes the new token with `UPDATE credential … WHERE id = ? AND token_version = ?`.
- The loser of that compare-and-swap rereads the row and uses the winner's token.
- The Providers' reuse windows make this safe to retry: Linear 30 minutes, Jira 10 minutes.

## Background sync and Notifications

See [ADR 0019](./adr/0019-push-notifications.md).

1. **The Cron Trigger fires every minute.** It syncs the one Connection that waited longest, if it was last synced or tried over 270 s ago. Only Connections of Users with a Device count, and Native and Connections whose Credential needs reconnecting are skipped. With 5 Connections, each is synced about every 5 minutes. `background_sync_at` records the try, so a failing Connection doesn't block the others.
2. **The upsert reports why an Issue matters.** `upsertChanged` returns each change it marked unread, with its reasons: Needs reply, Assigned to you, Back from snooze, or Changed (assigned to the Identity). A first pull and an Action's own result report nothing. Every sync reports, whether the web app or the Cron Trigger started it.
3. **Ended Snoozes.** A date Snooze ends without a write, so each run also finds Snoozes that ended in the last minute, up to 50.
4. **The Notifier** keeps a change only if one of its reasons is turned on in the User's settings. Up to 3 changes get a Notification each. More get one summary. It sends to every Device, 4 at a time, encrypted with `aes128gcm` (RFC 8291) and signed with VAPID (RFC 8292), all through `effect/crypto`. A push service that answers 404 or 410 makes the Notifier forget that Device.
5. **Without VAPID keys** nothing is sent, and the Notifications page says the server isn't set up.

## Cloudflare Free budget

| Limit (Free) | Our usage | Notes |
| --- | --- | --- |
| 100k Worker requests/day | 1 user × 5 Connections × 1 poll/min × 10 h ≈ 3k, plus 1,440 Cron Trigger runs | Enough for ~25 heavy users. Move to Workers Paid ($5/mo) before charging anyone. |
| 5 Cron Triggers per account | 1 | One run syncs at most one Connection. With more Connections than 5 minutes hold, each waits longer. |
| **10 ms CPU per request** | Warm: 2–4 ms per sync. The first request in a new isolate: 28–116 ms on any path ([measurements](./engineering/cpu.md)). | Pull incremental deltas only, request few fields (Linear GraphQL selection, Jira `fields=`), one Connection per request. Cut the cold-isolate cost ([#15](https://github.com/ahargunyllib/padukan/issues/15)). |
| 50 subrequests per request | 1–5 per sync (pages + token refresh), plus one per Notification per Device | At most 3 messages a sync, and at most 10 Devices. |
| D1: 5M rows read, 100k rows written/day | Writes happen only on changed Issues | Don't store Comments. Don't rewrite unchanged rows. |
| D1: 500 MB per database | Tiny |  |
| Static Assets | Free, unlimited |  |

## Security

- Provider tokens are encrypted with AES-256-GCM (`effect/crypto` `Aead`) using `TOKEN_ENCRYPTION_KEY`. A sealed token is `v1.<nonce>.<ciphertext>`: each value has its own nonce, the version names the key so it can be rotated, and the Credential id is the additional data, so a token copied into another row does not open.
- OAuth `state` is signed and short-lived. PKCE is used wherever the Provider supports it (Linear, GitHub and Trello yes; Jira uses a client secret only).
- Ask for the smallest scopes that work (see [providers.md](./providers.md)).
- Every query is scoped by `user_id` from the session, or from the Access Token on `/mcp`. There is no endpoint that takes a `user_id`.
- An Access Token is 32 random bytes with a `pdk_` prefix. D1 holds only its SHA-256, and `/mcp` checks the Allowlist on every request, so removing an email locks out that User's Access Tokens too.

## Later (not v1)

- **Webhooks:** Linear, GitHub, Jira dynamic webhooks, Trello. A Queue would buffer webhook bursts and a Durable Object per Connection would serialize sync. Webhook handlers verify the signature and enqueue, nothing more.
- **Realtime:** push updates to open tabs over a Durable Object WebSocket.
- **SaaS:** organizations, billing (Stripe through `@alchemy.run/stripe`), usage limits.
