---
"api": minor
---

Connect several Linear workspaces as Connections. Each one keeps its Identity, encrypted tokens and Sources, and refreshes its token with compare-and-swap. The new Connections page (`g c`) connects, renames and disconnects them. Until the Linear OAuth app exists, production runs a fake Linear with two sample workspaces (`LINEAR_PROVIDER=fake`). New required config: `TOKEN_ENCRYPTION_KEY`, `LINEAR_PROVIDER`, `LINEAR_REDIRECT_URI`.
