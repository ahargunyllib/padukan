# Build Linear against a fake that production can run

**Status:** accepted

M1 is built and deployed before a Linear OAuth app exists. `LINEAR_PROVIDER` picks which Linear the Worker talks to:

- `fake`: the real Linear Provider code runs on top of a fake `HttpClient` (`packages/providers/src/linear/linear-fake.ts`). It answers Linear's token endpoint and GraphQL API from two sample workspaces in `linear-fixtures.ts`. Instead of Linear's consent screen, it shows its own page at `/api/fake/linear/consent`, where you pick one of the sample workspaces. PKCE is checked, refresh tokens rotate, and an unknown token gets `AUTHENTICATION_ERROR`, the same as Linear.
- `linear`: the real Linear. It needs `LINEAR_CLIENT_ID` and `LINEAR_CLIENT_SECRET`.

Only the HTTP layer is fake. GraphQL documents, response decoding, error mapping, token encryption, compare-and-swap refresh, sync and Actions all run the code that real Linear will use. Tests use the same fake.

**Revisit when:** the real Linear OAuth app is configured. Production then switches to `linear`, and `fake` stays for local work and tests.

**Update 2026-12-11:** the OAuth app exists, and production runs `LINEAR_PROVIDER=linear`. `fake` stays the default for local work and tests.

## Considered Options

- **Wait for the OAuth app before deploying M1.** Rejected: every pull request deploys, and M1 is several pull requests. Each one would ship code that production could not run.
- **A separate fake `Provider` implementation.** Rejected: it would skip the decoding and error mapping, which is exactly what can break against the real API.
- **Recording real responses.** Not possible without an OAuth app. The fixtures follow Linear's public GraphQL schema (checked 2026-12-11) instead.

## Consequences

- The fake keeps its data in memory, one copy per Worker isolate. When the isolate restarts, the sample data starts over. Changes made through Padukan stay in D1, because Padukan keeps its own copy of each Issue.
- Connections made with the fake hold fake tokens. After switching to `linear`, disconnect them and connect real workspaces.
- `/api/fake/linear/consent` exists only while `LINEAR_PROVIDER=fake`.
