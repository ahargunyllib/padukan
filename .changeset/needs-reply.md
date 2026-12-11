---
"api": minor
---

See which Issues are waiting on your reply. The new Needs reply View (`g r`, in the sidebar and the palette) lists the open Issues that mention you, and the Issues assigned to you whose newest Comment someone else wrote, newest first. Padukan now pulls the Issues that mention you, from Linear's notifications and GitHub's `filter=mentioned`, even outside your Followed Sources. An Issue leaves the View when your Comment is the newest, when it is Done or Canceled, or while it is snoozed. The MCP server's `list_issues` takes the `needsReply` view too.
