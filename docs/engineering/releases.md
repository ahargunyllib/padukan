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

Adding a required name is a breaking change for the deploy: put `!` in the pull request title and set the value before merging.

### Linear OAuth app

1. Create the app at `https://linear.app/settings/api/applications/new`, with two redirect URIs:
   - `https://padukan.ahargunyllib.dev/connections/linear/callback`
   - `http://localhost:3100/connections/linear/callback`
2. Turn on **Public**, so every workspace can authorize it, not only the one that created it. See [Provider facts](../providers.md#linear-m1).
3. Set `LINEAR_CLIENT_ID`, `LINEAR_CLIENT_SECRET` and `LINEAR_PROVIDER=linear` in the `production` environment, then run `gh workflow run deploy-api.yml`.
4. Disconnect any Connections made with the fake. Their tokens do not work against the real Linear.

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
