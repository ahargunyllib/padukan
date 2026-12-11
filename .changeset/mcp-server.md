---
"api": minor
---

Use Padukan from an agent. Padukan now runs an MCP server at `/mcp`, so Claude Code can list your Issues, read one with its Comments, change its Status, comment, create an Issue, and read or change a Day Plan, all as you. On the new MCP page (`g m`), create an Access Token and copy the `claude mcp add` command it shows; the token is shown once, and each token can be revoked on its own. The server speaks the sessionless MCP revision 2026-07-28. OAuth sign-in for MCP clients, which claude.ai connectors need, comes next. New D1 migration: `0005_access_tokens.sql`.
