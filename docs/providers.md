# Providers

Facts checked against official docs on 2026-12-10, and GitHub, GitLab, ClickUp, Asana and Plane on 2026-12-11. Recheck before building each Provider, because these APIs change.

## Status Category mapping

| Provider | Provider status model | → Status Category |
| --- | --- | --- |
| Linear | `WorkflowState.type` | `triage`, `backlog` → Backlog · `unstarted` → Todo · `started` → In Progress · `completed` → Done · `canceled`, `duplicate` → Canceled |
| Jira | `status.statusCategory.key` | `new` → Todo · `indeterminate` → In Progress · `done` → Done (Jira has no Backlog/Canceled category; a user override per Source can come later) |
| GitHub | `state` + `state_reason` | open → Todo ("Open") · closed + `completed` → Done ("Closed") · closed + `not_planned` → Canceled ("Not planned") · closed + `duplicate` → Canceled ("Duplicate"). Issue statuses (public preview since 2026-11-23) map directly once GA. |
| Trello | The list the card is in | Guess from the list name (e.g. "Doing" → In Progress, "Done" → Done), then let the user fix it in `status_map`. Archived card → Canceled. |
| GitLab | `state`, or a work item status on Premium and Ultimate | Free: opened → Todo · closed → Done. Paid status categories: Triage → Backlog · To do → Todo · In progress → In Progress · Done → Done · Canceled → Canceled |
| ClickUp | Status `type` per List | `open` → Todo · `custom` → In Progress · `done`, `closed` → Done (no Canceled) |
| Asana | `completed` | incomplete → Todo · completed → Done. Sections could map to more, like Trello lists |
| Plane | State `group` | `backlog` → Backlog · `unstarted` → Todo · `started` → In Progress · `completed` → Done · `cancelled` → Canceled |
| Native | Own field | Todo · Done (v1) |

---

## Linear (M1)

**Auth: OAuth 2.0 with PKCE**

- Authorize: `https://linear.app/oauth/authorize`. Token: `https://api.linear.app/oauth/token`. Revoke: `https://api.linear.app/oauth/revoke`.
- Tokens:
  - Access tokens last **24 h**.
  - Refresh tokens last **30 days**, rotate on every use, and are **not** extended by API use.
  - A lost refresh response can be retried with the same refresh token within 30 minutes.
- Scopes: `read`, `write`. Optional narrower scopes: `issues:create`, `comments:create`. Use `actor=user` so Actions appear as the user.
- **One grant covers one workspace.** Send `prompt=consent` so the user can pick another workspace when adding a second Linear Connection.
- **The OAuth app must be Public** to connect any workspace other than the one that created it. A private app only works in its own workspace. Anywhere else, Linear's consent page says "Could not find OAuth client with clientId …". Turn on Public in the app's settings at `https://linear.app/settings/api/applications`. The client ID and secret stay the same.

**API**

- GraphQL at `https://api.linear.app/graphql`.
- Identity: `viewer { id name }`.
- Pull (built in M1, Followed Sources added in M2, schema checked 2026-12-11): `issues(first: 50, after, includeArchived: true, sort: [{ updatedAt: { order: Ascending } }], filter: { or: [{ assignee: { id: { eq: $identity } } }, { team: { id: { in: $followed } } }, { id: { in: $tracked } }], updatedAt: { gt: $since } })`. Oldest first, so the cursor can move to the last Issue of any page. `$followed` holds the Followed Sources' team ids and is left out when empty. `$tracked` brings back an Issue once after it is reassigned or moved, so it can leave scope. Fields next to `or` are ANDed with it ([filtering](https://linear.app/developers/filtering)). The first pull has no `updatedAt` and skips `completed`, `canceled` and `duplicate` states instead. The pulls after it read closed Issues from 90 days back ([ADR 0020](./adr/0020-done-and-canceled-issues.md)). `archivedAt` or `trashed` means the Issue is gone. `priority` 0 means no priority.
- Workspace: `organization { id name }`. Its `id` is the Connection's external account id.
- Followed Sources share the pull above through its `team` branch, so one request covers every Source of a Connection.
- One Issue, for refreshing it: `issue(id) { … }` with the pull's fields. An unknown id answers an "Entity not found" error → `ProviderNotFound`.
- Newest Comment (checked 2026-12-11, for unread Issues, [ADR 0012](./adr/0012-unread-issues.md)): every Issue selection includes `comments(first: 1) { nodes { createdAt user { id } } }`. The schema says connections list "newest first with `first` and oldest first with `last`". A bot's or integration's Comment has no `user`. Linear doesn't document whether a new Comment moves `Issue.updatedAt` (the schema says only "last meaningfully updated"), so after the first pull the filter is `{ <scope>, and: [{ or: [{ updatedAt: { gt } }, { comments: { some: { createdAt: { gt } } } }] }] }`. The nested `comments(first: 1)` adds about 2 complexity points per Issue: each object is 1 point, each property 0.1, and a connection multiplies its children by `first` ([rate limiting](https://linear.app/developers/rate-limiting)).
- Notifications (checked 2026-12-11, for later): the `notifications` query works with the `read` scope. `IssueNotification` has `type` (seen: `issueCommentMention`, `issueAssignedToYou`, `issueStatusChanged`, `issueUnassignedFromYou`; the schema also names `issueMention` and `issueNewComment`), `readAt`, `snoozedUntilAt`, `issue` and `comment`. A notification's `updatedAt` moves when it is read, so poll by `createdAt`. Padukan neither reads nor changes Linear's notifications for unread state.
- Mentions (checked 2026-12-11 against the public `schema.graphql`, for Needs reply, [ADR 0014](./adr/0014-needs-reply-and-mentions.md)): the pull's first page adds `mentions: notifications(first: 50, filter: $mentions) { nodes { ... on IssueNotification { issue { … } } } }` to the Issues query, with `NotificationFilter { type: { in: ["issueMention", "issueCommentMention"] }, createdAt: { gt } }` (no `createdAt` on the first pull). `notifications` lists newest first, and `IssueNotification.issue` is non-null. It costs no extra request. Padukan only reads these notifications.
- Blocked and sub-issues (checked 2026-12-11 against the public `schema.graphql`, for the M7 badges, [ADR 0018](./adr/0018-blocked-and-sub-issue-badges.md)):
  - `Issue.inverseRelations` lists "Relations whose target is this issue. For a blocks relation, the source issue blocks this issue."
  - `IssueRelation.type` is `blocks`, `duplicate`, `related` or the deprecated `similar`.
  - `Issue.children` lists "The issue's direct sub-issues that you can access."
  - `Issue` has no count or summary for either.
  - Every Issue selection except a mention's adds `children(first: 25) { nodes { state { type } } } inverseRelations(first: 10) { nodes { type issue { state { type } } } }`. That costs about 85 complexity points per Issue, by the formula above.
  - Blocked counts the `blocks` relations whose `issue` isn't `completed`, `canceled` or `duplicate`.
- Statuses: `team.states` → `WorkflowState { id name type position }`.
- Actions:
  - Change status: `issueUpdate(id, { stateId })`.
  - Change assignee: `issueUpdate(id, { assigneeId })`, with the Identity's id or `null` to unassign. A Linear Issue has one assignee, so assigning replaces the one before.
  - Comment: `commentCreate`.
  - Create: `issueCreate({ teamId, title, description, assigneeId })`. Padukan assigns the new Issue to the Identity, so it shows up in My Issues.
- Errors: HTTP 401 or `AUTHENTICATION_ERROR` → `ProviderAuthExpired`; `RATELIMITED` → `ProviderRateLimited`; `FORBIDDEN` → `ProviderForbidden`; "not found" → `ProviderNotFound`. On the token endpoint, `invalid_grant` means the grant is gone → `ProviderAuthExpired`.

**Rate limits**

- 5,000 requests/h and 2M complexity points/h per user.
- A single query can cost at most 10k complexity.
- Keep `first` small (e.g. 50) and select few fields.
- A 429 returns `RATELIMITED` with `Retry-After`.

**Webhooks (later)**

- Configured on the OAuth app and created for each workspace that authorizes it.
- Signature: `Linear-Signature` header, HMAC-SHA256 of the raw body. Reject a `Linear-Timestamp` more than 1 minute off.
- Retries after 1 min, 1 h and 6 h.

## Jira Cloud (deferred)

**Auth: OAuth 2.0 (3LO)**

- Authorize: `https://auth.atlassian.com/authorize?audience=api.atlassian.com&prompt=consent`. Token: `https://auth.atlassian.com/oauth/token`.
- Tokens:
  - Add the `offline_access` scope to get refresh tokens.
  - Refresh tokens rotate, expire after 90 days of inactivity, and can be reused for 10 minutes.
  - The access token lifetime comes from `expires_in` (usually 1 h).
- PKCE is not documented for Jira, so keep the client secret on the server.
- Scopes: `read:jira-work`, `write:jira-work`, `read:jira-user`, `offline_access`. Later, `manage:jira-webhook`.
- **One grant can cover several sites.** `GET https://api.atlassian.com/oauth/token/accessible-resources` returns them. Each site (`cloudId`) becomes its own **Connection**, and they all share one `credential` row (see the data model).
- Don't parse the token's `scope` claim (changelog 2026-12-10). Use introspection.

**API**

- Base: `https://api.atlassian.com/ex/jira/{cloudId}/rest/api/3/`.
- Identity: `GET /myself` → `accountId`.
- Search: `POST /search/jql` with bounded JQL, e.g. `assignee = currentUser() AND updated >= "-5m" ORDER BY updated`. It pages with `nextPageToken` and always needs `fields=` (otherwise it returns ids only). The old `/search` endpoint has been removed.
- Status: `GET /issue/{key}/transitions` → menu options; `POST /issue/{key}/transitions` to apply one. Transitions with required screen fields can't be done inline, so offer "Open in Jira" for those.
- Comments use ADF (Atlassian Document Format), not Markdown. Convert plain text to ADF paragraphs.

**Rate limits (points-based, enforced since 2026-03-02)**

- Each request costs 1 point plus 1 per object returned. Default 65k points/h for each app.
- Per-issue writes: 20 per 2 s and 100 per 30 s.

**Webhooks (later)**

- Dynamic webhooks expire after 30 days, so they need a cron job to refresh them. Max 5 per app per user per site.
- They are authenticated with a JWT signed with the client secret.
- For apps that aren't public, delivery has to be explicitly turned on for other users.

## GitHub Issues (M3)

Checked against GitHub's docs and changelog on 2026-12-11.

**Auth: a GitHub App** (not an OAuth App)

- It asks for one repository permission, Issues (read and write). Metadata (read) comes with every app. No webhook.
- Padukan acts with **user access tokens**: the app's access intersected with the User's. A user token only sees repositories where the app is installed and the User has access.
- Authorize: `https://github.com/login/oauth/authorize` with `client_id`, `redirect_uri`, `state` and PKCE (`code_challenge`, S256 only; supported since 2025-07-14). Token: `POST https://github.com/login/oauth/access_token` with `Accept: application/json`, sending `client_id`, `client_secret`, `code`, `redirect_uri` and `code_verifier`.
- Tokens, with "Expire user authorization tokens" on:
  - Access tokens last **8 h**. Refresh tokens last **6 months**.
  - Refreshing (`grant_type=refresh_token`) **rotates** the refresh token and ends the old access token. No reuse window is documented, so the compare-and-swap refresh in `TokenService` matters.
  - GitHub requires expiring tokens for apps registered from 2027-01-05.
- Token errors come as an `error` field: `bad_verification_code` for a bad or expired code (documented), `bad_refresh_token` for a bad refresh token (seen in practice, not documented). Padukan reads any `bad_*` as `ProviderAuthExpired`.
- **One grant covers every installation the User can reach.** `GET /user/installations` lists them. Each installation's account (a user or an organization) becomes its own **Connection**, and they all share one `credential` row. The Connection's external account id is the account's `node_id`, which stays the same if the app is reinstalled.
- Installing and authorizing are separate steps. Someone who authorizes before installing the app anywhere gets no accounts, so Padukan sends them to the install page, `https://github.com/apps/{GITHUB_APP_SLUG}/installations/new`. Without a slug it says to install the app first (`no_account`). The app's Setup URL points at `/connections/github/authorize`, so installing it on any account comes back and connects it. Authorizing an app you already authorized skips GitHub's consent screen. So connecting again only reconnects the accounts the app is already on. To add an account or organization, or to change which repositories the app sees, the Connections page links to `/connections/github/install`, which opens the install page (or connects, without a slug).

**API**

- REST at `https://api.github.com` with `Accept: application/vnd.github+json`, `X-GitHub-Api-Version: 2026-03-10` and a `User-Agent` (required). GraphQL at `https://api.github.com/graphql`.
- Identity: GraphQL `viewer { id login name }`. The Identity's external id is the user's node id; the name falls back to the login.
- Sources: `GET /user/installations/{installation_id}/repositories` (Metadata read, user tokens only, 100 per page). Repositories with Issues turned off are skipped. A Source's external id is the repository's node id.
- Pull, one page across three streams, each read oldest first:
  - **Assigned to the Identity:** `GET /issues?filter=assigned&state=all&sort=updated&direction=asc&since=…&per_page=50`. It spans every installation, so items from other accounts are dropped, and so are pull requests (they carry a `pull_request` key). The first pull uses `state=open`. Paging by page number is unsafe while `sort=updated` reorders the list, so the next page moves `since` up to the last Issue read instead.
  - **Followed Sources:** one GraphQL request with one alias per repository: `node(id) { ... on Repository { issues(first: 25, after, orderBy: { field: UPDATED_AT, direction: ASC }, filterBy: { since, states }) } }`.
  - **Tracked Issues:** `nodes(ids: $tracked)` in the same GraphQL request. A deleted Issue answers `null` with a `NOT_FOUND` error, which is ignored. An Issue now owned by another account was transferred, and counts as gone. A deleted Issue can't be detected this way and stays in Padukan until its Connection is removed.
  - The streams page on their own, so a page returns Issues only up to the earliest point where a stream with more to read stopped (the watermark). A stream that read past it starts again from it on the next page. That keeps every page oldest first across streams, as the sync cursor needs.
  - `since` includes its own second in both APIs, so the Issue at the cursor comes back once more. Unchanged Issues aren't written again.
- Status: `closeIssue(input: { issueId, stateReason: COMPLETED | NOT_PLANNED })` and `reopenIssue`. Closing as a duplicate needs the original Issue, so "Duplicate" is shown but not offered.
- One Issue, for refreshing it: GraphQL `node(id) { ... on Issue { … } }` with the pull's fields. `null` or a node that isn't an Issue → `ProviderNotFound`. Unlike a pull, this tells a deleted Issue apart.
- Detail: GraphQL `node(id) { ... on Issue { body comments(last: 100) } }`. A Comment whose author was deleted shows as "ghost".
- Newest Comment (checked 2026-12-11, for unread Issues, [ADR 0012](./adr/0012-unread-issues.md)): a new Comment moves the Issue's `updated_at` to the Comment's time (seen on public Issues). Every GraphQL Issue selection includes `comments(last: 1) { nodes { createdAt author { ... on User { id } } } }`; a bot's author isn't a `User`, so it has no id. `GET /issues` has only a `comments` count, so the pull asks for the assigned Issues' newest Comment with `latest: nodes(ids: …)` in its GraphQL request. That adds a request only when a page has assigned Issues and nothing else to read in GraphQL. GraphQL cost is the connections' `first`/`last` sum over 100 ([rate limits](https://docs.github.com/en/graphql/overview/rate-limits-and-query-limits-for-the-graphql-api)), so 25 Issues per repository add 25 to the sum.
- Notifications (checked 2026-12-11): `GET /notifications` "does not work with GitHub App user access tokens, GitHub App installation access tokens, or fine-grained personal access tokens" ([notifications](https://docs.github.com/en/rest/activity/notifications)), and GraphQL has no notifications. Mentions have to come from Issues instead: `GET /issues?filter=mentioned` (user tokens, no permission needed, only where the app is installed), `mentioned` on `GET /repos/{owner}/{repo}/issues`, and GraphQL `IssueFilters.mentioned`. Search (`mentions:`) works too but allows only 30 requests a minute.
- Mentions in the pull ([ADR 0014](./adr/0014-needs-reply-and-mentions.md)): the first page of each pull calls `GET /issues?filter=mentioned&sort=updated&direction=desc&per_page=50`, with `state=open` on the first pull and `state=all&since=<cursor>` after it. That is one more REST subrequest per pull. The mentioned Issues' newest Comments come through the same `latest: nodes(ids: …)` GraphQL alias as the assigned Issues.
- Assignee (checked 2026-12-11): `addAssigneesToAssignable(input: { assignableId, assigneeIds: [Identity] })` assigns the Identity and keeps the other assignees. Unassign reads the Issue's assignees, then removes them all with `removeAssigneesFromAssignable`; the docs don't say that an empty `assigneeIds` on `updateIssue` clears them. GitHub ignores an assignee change from a User who can't push to the repository ([REST docs](https://docs.github.com/en/rest/issues/assignees)), so Padukan checks the returned Issue and answers `ProviderForbidden` when nothing changed.
- Comment: `addComment(input: { subjectId, body })`. Create: `createIssue(input: { repositoryId, title, body, assigneeIds: [Identity] })`. GitHub silently drops the assignee when the User can't push to the repository, and the new Issue then doesn't show in My Issues.
- GitHub has no priority or due date for Issues. Issue types and issue fields are GA but not used.
- Errors: 401 → `ProviderAuthExpired`. 403 or 429 with `x-ratelimit-remaining: 0` or `retry-after` → `ProviderRateLimited` (wait `retry-after`, else until `x-ratelimit-reset`). Other 403 → `ProviderForbidden`. 404 and 410 → `ProviderNotFound`. GraphQL `type`: `RATE_LIMITED`, `FORBIDDEN`, `NOT_FOUND`.

**Rate limits**

- 5,000 REST requests/h and 5,000 GraphQL points/h per user (15,000 and 10,000 for apps owned by an Enterprise Cloud organization).
- Secondary limits: 100 concurrent requests, 900 REST points/min, 80 content-creating requests/min and 500/h.
- Search (`GET /search/issues`) allows only 30 requests/min, caps results at 1,000, and doesn't document how fresh its index is. Padukan doesn't use it for sync.

**Issue statuses (watch for GA)**

- Public preview since 2026-11-23, rolling out gradually: Backlog, Todo, In progress, In review, Done, Not planned, Duplicate. REST issues carry `status`; GraphQL has `Issue.status` and `setIssueStatus`. Once GA, map their category to the Status Category and offer them in the Status menu.

**Sub-issues and dependencies (for M7 badges)**

- Sub-issues and issue types have been GA since 2025-04-09. Dependencies (blocked by, blocking) have been GA since 2025-08-21, with `is:blocked` search and an API.
- GraphQL (checked 2026-12-11, [ADR 0018](./adr/0018-blocked-and-sub-issue-badges.md)):
  - `Issue.subIssuesSummary: SubIssuesSummary!` has `total`, `completed` and `percentCompleted`.
  - `Issue.issueDependenciesSummary: IssueDependenciesSummary!` has `blockedBy` ("Count of issues this issue is blocked by"), `totalBlockedBy` ("open and closed"), `blocking` and `totalBlocking`.
  - The docs don't say outright that `blockedBy` counts only open Issues. Padukan reads it that way, by contrast with `totalBlockedBy`.
  - Both are objects, not connections, so they add no points. Every GraphQL Issue selection reads `subIssuesSummary { total completed } issueDependenciesSummary { blockedBy }`.
- REST: the Issues in `GET /issues` carry `sub_issues_summary { total completed percent_completed }` and `issue_dependencies_summary { blocked_by blocking total_blocked_by total_blocking }` (API version `2026-03-10`), so the assigned stream needs no extra request.

**Webhooks (later)**

- One app-level webhook for every installation.
- Signature: `X-Hub-Signature-256` (HMAC-SHA256).
- **GitHub does not retry failed deliveries automatically.** Keep the polling safety net even after webhooks arrive.

## Trello (deferred)

**Auth: OAuth 2.0 (3LO), GA since 2026-09-15**

- It goes through `auth.atlassian.com`, the same as Jira, with **PKCE S256 required**.
- Access tokens last 1 h. Refresh tokens last 90 days and are single-use.
- Granular scopes: `read:board:trello`, `write:board:trello`, etc.
- Don't use the legacy key + token flow.

**API**

- Followed Sources = boards.
- Cards assigned to me = cards where my member id is in `idMembers`.
- Change status = move the card to another list (`PUT /1/cards/{id}` with `idList`).
- Comment: `POST /1/cards/{id}/actions/comments`.

**Rate limits**

- 100 requests per 10 s per token and 300 per 10 s per API key.

**Webhooks (later)**

- One webhook per model (board).
- When the webhook is created, Trello sends a HEAD request to the callback, which must return 200.
- Signature: `X-Trello-Webhook`, base64 HMAC-SHA1 of the body concatenated with the callback URL.

## GitLab Issues (backlog)

Checked against GitLab's docs on 2026-12-11.

- **Auth:** OAuth 2.0 with PKCE. Access tokens last 2 h; refresh tokens rotate on every use. One grant covers everything the User can see on one instance. A self-managed instance has its own base URL and needs its own OAuth app.
- **Pull:** `GET /issues?scope=assigned_to_me&updated_after=…&order_by=updated_at&sort=asc`. Followed Sources (projects): `GET /projects/:id/issues`, with keyset pagination. GraphQL is also available.
- **Status:** Free has only opened and closed. Premium and Ultimate have configurable statuses (GA in 18.4) in five fixed categories; Done and Canceled close the Issue. Setting one goes through the GraphQL work item status widget (exact input not checked).
- **Actions:** `assignee_ids` for the assignee, notes in Markdown for Comments, and create.
- **Rate limits (gitlab.com):** Free allows 5,000 requests/h and 100/min; Premium 15,000/h and 1,250/min.
- **Webhooks (later):** `X-Gitlab-Token` is a plain shared token. GitLab 19.0 added an HMAC-SHA256 `webhook-signature` header, GA in 19.1; older self-managed instances lack it.

## ClickUp (backlog)

Checked against ClickUp's docs on 2026-12-11.

- **Auth:** OAuth 2.0 with no PKCE documented. Access tokens don't expire, and there are no refresh tokens. The User picks one or more workspaces in one grant; each could be a Connection sharing one Credential.
- **Pull:** one call per workspace: `GET /v2/team/{team_id}/task?assignees[]=…&date_updated_gt=…&order_by=updated&include_closed=true`, 100 per page.
- **Status:** custom per List, each with a type (`open`, `custom`, `done`, `closed`; recheck the values). No Canceled.
- **Actions:** status, assignees, Comments (`comment_text`, or Markdown) and create.
- **Rate limits:** 100 requests/min per token on Free, Unlimited and Business; more on higher plans.
- **Webhooks (later):** `X-Signature`, HMAC-SHA256 hex.

## Asana (backlog)

Checked against Asana's docs on 2026-12-11.

- **Auth:** OAuth 2.0; PKCE optional for web apps. Access tokens last 1 h; refresh tokens are long-lived. New apps register granular scopes. One grant covers every workspace of the User.
- **Pull:** `GET /tasks?assignee=me&workspace=…&modified_since=…`, one call per workspace, offset tokens, 100 per page.
- **Status:** only `completed`. Sections and custom fields carry anything richer.
- **Actions:** `completed`, assignee, Comments (stories, `text` or a limited `html_text`) and create.
- **Rate limits:** 150 requests/min on free plans, 1,500 on paid plans; search is 60/min.
- **Webhooks (later):** an `X-Hook-Secret` handshake, then `X-Hook-Signature` (HMAC-SHA256). Workspace-level webhooks don't carry task events.

## Plane (backlog)

Checked against Plane's docs on 2026-12-11.

- **Auth:** OAuth 2.0 user tokens (authorization code with refresh token; the example shows a 24 h access token). PKCE isn't documented, nor whether one grant covers several workspaces. A self-hosted instance has its own base URL; OAuth there isn't checked.
- **Pull:** `GET /api/v1/workspaces/{slug}/projects/{id}/work-items/` with cursor pagination (100 per page). It documents no assignee or `updated_at` filter, so the pull would read each Followed project with `order_by=-updated_at` and stop at the cursor. An `updated_at` filter fix (PR #9514) has reached only the preview branch. Recheck before building.
- **Status:** each state has a `group` that maps one to one onto Status Categories.
- **Actions:** status, assignees, create, and Comments as `comment_html` or `comment_json` (no Markdown).
- **Rate limits:** 60 requests/min per key, tight for a pull per project.
- **Webhooks (later):** `X-Plane-Signature`, HMAC-SHA256 hex of the body.

## Other Providers checked

Checked 2026-12-11, and none of them is in the backlog. Height shut down on 2025-09-24. monday.com caps API calls per day (200 on Free), which rules out a 60 s poll. Shortcut has no OAuth. Azure DevOps OAuth takes no new apps, and its replacement, Microsoft Entra ID, doesn't support personal Microsoft accounts yet.

## Native (M5)

- There is one Native Connection per User. It has no Credential: its external account id and its Identity are the User's id. Sign-in makes it for a new User, and migration `0006` made it for the Users before M5. It can't be disconnected.
- v1 has one Source, the "Personal" list (external id `personal`, key `P`), followed from the start. Its Issues have a title, optional notes and Todo/Done, keyed `P-1`, `P-2`, … per User.
- It implements the same Provider interface, backed by D1 ([ADR 0003](./adr/0003-native-tracker-is-a-provider.md)). The Native Provider owns `native_issue` and `native_comment`, as Linear owns its issues; sync copies them into `issue` like any other Provider's. The code is in `apps/api/src/modules/native/`, next to the other repositories.
- Statuses: Todo (Todo category) and Done (Done category). The first pull skips Done Issues.
- Assignee: the Identity or nobody. An unassigned Native Issue leaves My Issues and shows in Unassigned, because the list is followed.
- A Native Issue has no URL, so "Open in Provider" is off for it.
- Sign-in methods (`authorizeUrl`, `exchangeCode`, `refresh`, `discover`, `identity`) are never called: the connect routes accept only Linear and GitHub.
