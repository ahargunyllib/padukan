---
"api": minor
---

Copy an Issue's link and refresh one Issue from the keyboard. `⌘C` (Ctrl C away from a Mac) copies the focused Issue's link, its page in the Provider; with text selected on the page, it copies the text as usual. `r` reads the focused Issue from its Provider now and updates its row, detail panel and Statuses, without waiting for the next sync. Both are in the command palette and the Issue's right-click menu. A Native Issue has no link to copy, and an Issue deleted in its Provider says so on refresh. MCP clients get a `refresh_issue` tool.
