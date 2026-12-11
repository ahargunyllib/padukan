# Build GitHub against a fake, as Linear was

**Status:** proposed

M3 is built before the Padukan GitHub App exists. As with Linear ([ADR 0007](./0007-fake-linear-until-the-oauth-app-exists.md)), `GITHUB_PROVIDER` picks which GitHub the Worker talks to:

- `fake`: the real GitHub Provider code runs on top of a fake `HttpClient` (`packages/providers/src/github/github-fake.ts`). It answers GitHub's token endpoint, the REST endpoints and the GraphQL API that the Provider calls, from two sample accounts in `github-fixtures.ts`: a personal account and an organization, both with the app installed. Instead of GitHub's consent screen, it shows its own page at `/api/fake/github/consent`. PKCE is checked, refresh tokens rotate, and an unknown token gets 401 Bad credentials, the same as GitHub.
- `github`: the real GitHub. It needs `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`.

Unlike `LINEAR_PROVIDER`, `GITHUB_PROVIDER` may be unset, and then means `fake`. That keeps the deploy that adds GitHub from needing new settings first.

**Revisit when:** the GitHub App exists. Production then switches to `github`, and `fake` stays for local work and tests.

**Update 2026-12-11:** the GitHub App exists as `padukan-inbox`. Production switches to `github` once `GH_APP_CLIENT_ID`, `GH_APP_CLIENT_SECRET` and `GH_APP_PROVIDER=github` are set in the `production` environment.

## Considered Options

- **Create the GitHub App first.** Only the owner can create it, and the code can be built and tested without it.
- **Leave GitHub out of production until the app exists.** The web app would then need to know which Providers the Worker has, which is a new endpoint for a short-lived state.

## Consequences

- Until `GITHUB_PROVIDER=github` is set, production offers "Connect a GitHub account" and connects the fake's sample accounts.
- Connections made with the fake hold fake tokens. After switching to `github`, disconnect them and connect again.
- `/api/fake/github/consent` exists only while `GITHUB_PROVIDER=fake`.
