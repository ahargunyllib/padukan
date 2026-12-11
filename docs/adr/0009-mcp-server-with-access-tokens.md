# An MCP server, signed in with Access Tokens first

**Status:** accepted

Padukan serves an MCP server at `POST /mcp`, so an agent such as Claude Code can read the User's Issues and act on them. It exposes the same surface as the web app: list Issues, read one with its Comments, change Status, add a Comment, create an Issue, and read or change a Day Plan. Every tool calls the same Stores and Actions as the HTTP handlers, so the Provider stays the source of truth ([ADR 0002](./0002-provider-is-source-of-truth.md)).

An MCP client signs in with an **Access Token**: a secret the User creates on the MCP page (`g m`) and sends as `Authorization: Bearer <token>`. Padukan keeps only its SHA-256, shows it once, and checks the Allowlist on every request, as it does for a Session. OAuth for MCP clients comes later ([#33](https://github.com/ahargunyllib/padukan/issues/33)).

## Considered Options

- **OAuth 2.1 now.** Padukan would become an authorization server: dynamic client registration, PKCE, a consent page and token endpoints, on top of Google sign-in. claude.ai connectors need it, but it is several times the code. It is the follow-up, not the start.
- **Read-only tools first.** Safer, but an agent that can't move an Issue or plan the day saves little.

## Consequences

- The server speaks the sessionless MCP revision `2026-07-28` only, through Effect's `McpServer.layerHttpRequestScoped`. Each request runs on its own, so it works whichever Worker isolate answers it. Older revisions keep sessions in the isolate's memory, which a Worker can't promise, so clients that only speak them can't connect. Claude Code speaks `2026-07-28`.
- `last_used_at` is written at most once an hour per token, to keep D1 writes low.
- Registering the tools adds about 1–6 ms to the first request in a new isolate, on every path ([CPU time per request](../engineering/cpu.md), [#15](https://github.com/ahargunyllib/padukan/issues/15)).
- A new Action on an Issue also needs a tool in `apps/api/src/modules/mcp/tools.ts`.
