---
"api": minor
---

Mark stale Issues. A Todo or In Progress Issue whose Status hasn't changed for 14 days says "Stale" on its row and card, and the preview and the detail panel say since when. Sync records when it sees a Status change. Issues already synced count from this release. MCP's `list_issues` and `get_issue` return `staleSince`.
