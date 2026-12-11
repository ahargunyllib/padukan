# Providers

Facts checked against official docs on 2026-12-10. Recheck before building each Provider, because these APIs change.

## Status Category mapping

| Provider | Provider status model | → Status Category |
| --- | --- | --- |
| Linear | `WorkflowState.type` | `triage`, `backlog` → Backlog · `unstarted` → Todo · `started` → In Progress · `completed` → Done · `canceled`, `duplicate` → Canceled |
| Jira | `status.statusCategory.key` | `new` → Todo · `indeterminate` → In Progress · `done` → Done (Jira has no Backlog/Canceled category; a user override per Source can come later) |
| GitHub | `state` + `state_reason` | open → Todo · closed + `completed` → Done · closed + `not_planned` → Canceled. Native issue statuses (public preview since 2026-11-23) map directly once GA. |
| Trello | The list the card is in | Guess from the list name (e.g. "Doing" → In Progress, "Done" → Done), then let the user fix it in `status_map`. Archived card → Canceled. |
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
- Pull (built in M1, Followed Sources added in M2, schema checked 2026-12-11): `issues(first: 50, after, includeArchived: true, sort: [{ updatedAt: { order: Ascending } }], filter: { or: [{ assignee: { id: { eq: $identity } } }, { team: { id: { in: $followed } } }, { id: { in: $tracked } }], updatedAt: { gt: $since } })`. Oldest first, so the cursor can move to the last Issue of any page. `$followed` holds the Followed Sources' team ids and is left out when empty. `$tracked` brings back an Issue once after it is reassigned or moved, so it can leave scope. Fields next to `or` are ANDed with it ([filtering](https://linear.app/developers/filtering)). The first pull has no `updatedAt` and skips `completed`, `canceled` and `duplicate` states instead. `archivedAt` or `trashed` means the Issue is gone. `priority` 0 means no priority.
- Workspace: `organization { id name }`. Its `id` is the Connection's external account id.
- Followed Sources share the pull above through its `team` branch, so one request covers every Source of a Connection.
- Statuses: `team.states` → `WorkflowState { id name type position }`.
- Actions:
  - Change status: `issueUpdate(id, { stateId })`.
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

## GitHub Issues (M4)

**Auth: GitHub App** (not an OAuth App)

- It can request only the Issues permission (read & write) plus Metadata.
- User tokens last 8 h and refresh tokens 6 months.
- **One installation (user or org) = one Connection.** A user token only sees accounts where the app is installed.

**API**

- Identity: `GET /user`.
- My issues: `GET /issues?filter=assigned&state=open&since=…`. Drop results that have a `pull_request` key.
- Followed repos: `GET /repos/{o}/{r}/issues?since=…`.
- Status: `PATCH /repos/{o}/{r}/issues/{n}` with `state` and `state_reason`. Watch for native issue statuses reaching GA. Projects v2 status can be updated through REST since 2025-09.
- Comment: `POST …/issues/{n}/comments`. Create: `POST /repos/{o}/{r}/issues`.

**Rate limits**

- 5,000 requests/h per user.
- Secondary limits: about 80 content-creating requests/min and 500/h.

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

## Native (M6)

- There is one Native Connection per user. It is created automatically and has no tokens.
- v1 has one Source ("Personal") and Issues with a title, optional notes and Todo/Done.
- It implements the same Provider interface, backed by D1 ([ADR 0003](./adr/0003-native-tracker-is-a-provider.md)).
