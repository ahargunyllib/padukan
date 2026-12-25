# Releases

How a change gets from a branch to production, how it gets a version, and how to undo it.

## The flow

```text
branch → pull request → CI (Ready, Secret scan, PR title) → squash merge to main
  main → CI → deploy-api.yml: alchemy deploy --stage prod
  main → release.yml: update the "chore: version packages" pull request
         merge it → api@x.y.z tag + GitHub Release (deploys nothing new)
```

- **Every green push to `main` deploys production.** There is no staging and no approval.
- **A version marks what has shipped. It never decides what ships.** Merging the version pull request only bumps `version`, writes `CHANGELOG.md`, and creates tags.

| Workflow | Runs on | Does |
| --- | --- | --- |
| `ci.yml` | every pull request, every push to `main` | **Ready:** `vp run ready` (format, lint, types, unused code, tests) and the append-only migration check. **Secret scan:** TruffleHog over the full history. |
| `pr-title.yml` | pull request opened, edited, or pushed | Checks the title format |
| `deploy-api.yml` | CI finishing green on `main`; manual dispatch | Builds `apps/web`, then deploys `apps/api` with Alchemy to `padukan.ahargunyllib.dev`. The Worker serves the web app as Static Assets |
| `release.yml` | every push to `main` | Keeps the version pull request up to date; tags and releases when it merges |

Set the repository's `main` ruleset to require **Ready**, **Secret scan** and **PR title**, and to allow squash merge only.

## Configuration

The Worker reads these at deploy time. Production values live in the GitHub environment `production`, which only `main` can use. For local work, copy `apps/api/.env.example` to `apps/api/.env`.

| Name | Kind | What it is |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | secret | Lets Alchemy deploy the Worker and D1 |
| `CLOUDFLARE_ACCOUNT_ID` | variable | The Cloudflare account to deploy to |
| `GOOGLE_CLIENT_ID` | variable | Google OAuth web client |
| `GOOGLE_CLIENT_SECRET` | secret | Google OAuth web client |
| `GOOGLE_REDIRECT_URI` | variable | `https://padukan.ahargunyllib.dev/auth/google/callback` |
| `SESSION_SIGNING_KEY` | secret | Signs the `session_token` cookie. Changing it signs everyone out |
| `OAUTH_STATE_SIGNING_KEY` | secret | Signs the short-lived `oauth_state` cookie |
| `USER_ALLOWLIST` | secret | Comma-separated emails that may sign in. Missing or empty means nobody can |
| `SESSION_TTL`, `SESSION_UPDATE_AGE` | optional | Default 30 days and 1 day |
| `TOKEN_ENCRYPTION_KEY` | secret | 32 random bytes, base64 (`openssl rand -base64 32`). Encrypts Provider tokens in D1. Changing it means reconnecting every Connection |
| `LINEAR_PROVIDER` | variable | `fake` (sample workspaces, see [ADR 0007](../adr/0007-fake-linear-until-the-oauth-app-exists.md)) or `linear` |
| `LINEAR_REDIRECT_URI` | variable | `https://padukan.ahargunyllib.dev/connections/linear/callback` |
| `LINEAR_CLIENT_ID` | variable | Linear OAuth app. Needed only when `LINEAR_PROVIDER=linear`. See [Linear OAuth app](#linear-oauth-app) |
| `LINEAR_CLIENT_SECRET` | secret | Linear OAuth app. Needed only when `LINEAR_PROVIDER=linear` |
| `GITHUB_PROVIDER` | variable `GH_APP_PROVIDER` | `fake` (sample accounts, see [ADR 0008](../adr/0008-fake-github-until-the-github-app-exists.md)) or `github`. Unset means `fake` |
| `GITHUB_REDIRECT_URI` | variable `GH_APP_REDIRECT_URI` | `https://padukan.ahargunyllib.dev/connections/github/callback`. Unset means that path on the origin of `LINEAR_REDIRECT_URI` |
| `GITHUB_APP_SLUG` | variable `GH_APP_SLUG` | `padukan-inbox`. Connecting before the app is installed anywhere opens its install page. Unset means Padukan explains it instead |
| `GITHUB_CLIENT_ID` | variable `GH_APP_CLIENT_ID` | The Padukan GitHub App. Needed only when `GITHUB_PROVIDER=github`. See [GitHub App](#github-app) |
| `GITHUB_CLIENT_SECRET` | secret `GH_APP_CLIENT_SECRET` | The Padukan GitHub App. Needed only when `GITHUB_PROVIDER=github` |
| `VAPID_PUBLIC_KEY` | variable, optional | The Web Push public key, base64url. Unset means Notifications are off. See [Notification keys](#notification-keys) |
| `VAPID_PRIVATE_KEY` | secret, optional | The Web Push private key, base64url. Changing the pair makes every Device turn Notifications on again |
| `VAPID_SUBJECT` | variable, optional | A `mailto:` or `https:` URL push services can contact. Default `https://padukan.ahargunyllib.dev` |

GitHub Actions doesn't allow variable or secret names that start with `GITHUB_`, so the GitHub App's values are stored as `GH_APP_*` in the `production` environment. `deploy-api.yml` passes them to the Worker under the names above.

Adding a required name is a breaking change for the deploy: put `!` in the pull request title and set the value before merging.

### Notification keys

Notifications need one VAPID key pair ([ADR 0019](../adr/0019-push-notifications.md)). Make it once with `pnpm dlx web-push generate-vapid-keys`. Set the public key as the variable `VAPID_PUBLIC_KEY` and the private key as the secret `VAPID_PRIVATE_KEY`, in `production` and in `apps/api/.env`. Keep the pair: a new one makes every Device turn Notifications on again.

### Linear OAuth app

1. Create the app at `https://linear.app/settings/api/applications/new`, with two redirect URIs:
   - `https://padukan.ahargunyllib.dev/connections/linear/callback`
   - `http://localhost:3100/connections/linear/callback`
2. Turn on **Public**, so every workspace can authorize it, not only the one that created it. See [Provider facts](../providers.md#linear-m1).
3. Set `LINEAR_CLIENT_ID`, `LINEAR_CLIENT_SECRET` and `LINEAR_PROVIDER=linear` in the `production` environment, then run `gh workflow run deploy-api.yml`.
4. Disconnect any Connections made with the fake. Their tokens do not work against the real Linear.

### GitHub App

Padukan reads GitHub through a GitHub App, not an OAuth App, so it can ask for the Issues permission alone. See [Provider facts](../providers.md#github-issues-m3).

The app is **Padukan Inbox** (`padukan-inbox`), settings at `https://github.com/settings/apps/padukan-inbox`. App names are unique across GitHub, and `padukan` belongs to someone else.

1. Create the app at `https://github.com/settings/apps/new`, or check the existing one against this list:
   - **Callback URLs:** `https://padukan.ahargunyllib.dev/connections/github/callback` and `http://localhost:3100/connections/github/callback`.
   - **Expire user authorization tokens:** on. Tokens last 8 hours and refresh tokens 6 months.
   - **Request user authorization (OAuth) during installation:** off.
   - **Setup URL:** `https://padukan.ahargunyllib.dev/connections/github/authorize`, with **Redirect on update** on. Installing the app on another account then comes back to Padukan and connects it.
   - **Webhook:** off.
   - **Repository permissions:** Issues, read and write. Metadata, read-only, is added for you. Nothing else.
   - **Where can this GitHub App be installed?** Any account. With "Only on this account", no organization can install it, and its Issues never reach Padukan.
2. Generate a client secret. Set `GH_APP_CLIENT_ID`, `GH_APP_CLIENT_SECRET` and `GH_APP_PROVIDER=github` in the `production` environment, then run `gh workflow run deploy-api.yml`.
3. Install the app on your account and on each organization whose Issues you want, at `https://github.com/apps/padukan-inbox/installations/new`. Each account where it is installed becomes one Connection.
4. Disconnect any GitHub Connections made with the fake. Their tokens do not work against the real GitHub.

## A pull request is done when it has

1. The code, and the tests it needs.
2. The docs it affects: product, glossary, ADRs, Provider facts, this file.
3. **A changeset** (below).
4. **A title** in the format below. The title becomes the commit message on `main`.

## Pull request titles

`type(scope)!: what is different afterwards, in plain words`

- Types: `feat`, `fix`, `perf`, `refactor`, `test`, `docs`, `build`, `ci`, `chore`, `revert`.
- The scope is optional: the area, such as `linear`, `jira`, `sync`, `keyboard`, `api`.
- `!` means someone outside the pull request must act, such as setting a new secret before the deploy.
- Example: `feat(linear): change an Issue's Status from the keyboard`.

## Changesets

Run `vp run changeset` and pick the app that changed.

| Change | Bump |
| --- | --- |
| Breaking (`!` in the title) | major. While the app is `0.x`, pick minor: major jumps to `1.0.0` |
| New behavior someone can see | minor |
| A fix, or a performance gain | patch |
| Docs, tests, refactor, CI, chore | an empty changeset: `vp run changeset --empty` |

- Write the summary for someone who uses Padukan: what changed for them, not which files moved.
- Internal packages get no versions. Describe their changes in the changeset of the app that ships them, and list them under `ignore` in `.changeset/config.json`. The `web` app ships inside the `api` Worker, so its changes go in the `api` changeset too.

## Migrations

Alchemy applies D1 migrations during the deploy, **before** the new Worker starts. For a moment, the old code runs on the new schema.

- **Append-only.** A merged migration is never edited, renamed, or deleted. CI fails if one is. Fix it with a new migration.
- **Additive.** A migration adds tables, columns, or indexes that the old code ignores.
- **Expand, then contract.** To rename or remove something, ship it in two deploys.
- **Reverting code does not revert the schema.** A revert must still run on the newest schema.

## Database protection

The D1 database carries `RemovalPolicy.protect()` in `apps/api/src/worker.ts`. A deploy that would replace or delete it fails before it changes anything. This starts with the first deploy that has the policy.

- **Stack names are shared.** Alchemy tells stacks apart by stack name and stage within one Cloudflare account. Padukan's is `Api`, stage `prod`. Another project must not deploy a stack with that name and stage to the same account: each deploy would replace the other's resources.
- **Old Alchemy versions ignore it.** The check exists from `2.0.0-beta.86`. An older version still replaces the database.
- **To replace or delete it on purpose,** deploy without `protect()` first, then make the change.

## Undo

- **Rollback:** revert the pull request on `main` (`revert: …`). For a faster fix, run `deploy-api.yml` manually with the SHA of the last good commit, then open the revert pull request.
- **Hotfix:** fix it on `main`. There are no release branches.
- **Restore data:** use D1 Time Travel. It covers any minute in the last 7 days on the Free plan and overwrites the database in place. Run `pnpm dlx wrangler d1 time-travel restore <database> --timestamp=<unix-timestamp>` and keep the bookmark it prints.

## Configuration and secrets

They live in the GitHub environment `production`. Alchemy reads them during the deploy and stores them in the Worker as secrets. Local development keeps its own `apps/api/.env`.

| Name | Kind | What |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | secret | Deploy access to Cloudflare and Alchemy's state store |
| `CLOUDFLARE_ACCOUNT_ID` | variable | The Cloudflare account to deploy to |

The full list is in [Configuration](#configuration) above. Add a new value there, in `production` and in `.env` **before** the pull request that reads it merges. Otherwise that deploy fails at startup.

`release.yml` opens the version pull request with the default `GITHUB_TOKEN`. A pull request opened that way starts no workflows, so its required checks never report: merge it with the ruleset's admin bypass.

## Until release flags exist

Anything merged is live. Keep unfinished work unreachable: no route, no link, no UI, or keep it on a short-lived branch.
