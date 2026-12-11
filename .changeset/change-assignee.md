---
"api": minor
---

Change an Issue's assignee. Press `a` on an Issue, or on a Selection to change all of it, or pick "Change assignee…" from its right-click menu, the detail panel or the command palette, then choose Assign to me or Unassign. The row changes at once; if the Provider refuses, it reverts and a message offers Retry (`z`). On GitHub, assigning yourself keeps the other assignees and unassigning removes them all; a repository you can't push to refuses the change. The detail panel now shows who owns the Issue, and MCP clients get a `set_assignee` tool. Padukan can't assign anyone other than you.
