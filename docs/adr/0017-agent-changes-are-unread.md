# An agent's change through MCP marks the Issue unread

**Status:** accepted (the owner chose each option on 2026-12-11)

This amends [ADR 0012](./0012-unread-issues.md). An Action through Padukan used to count as seen, whether it came from the web app or from MCP. Now a change an agent makes through MCP marks its Issue **Unread** with an agent mark, so the User sees what the agent did. An Action from the web app still counts as seen.

- **What counts.** Three MCP tools: `set_status`, `set_assignee` and `add_comment`. Reading tools don't count. Neither do `set_read`, `create_issue`, Snooze or Day Plan changes, because they don't change an existing Issue in its Provider.
- **One mark, inside Unread.** The agent's change joins Unread instead of a View of its own. The Unread filter, the count beside My Issues and `u` all include it. The dot turns into a diamond, so the mark doesn't rest on color alone, and a screen reader hears "Unread, changed by an agent". The preview card says "Changed by an agent".
- **Reading.** Opening the Issue's details or `u` reads it, and clears the agent's mark with it. A later change by someone else, seen by sync, keeps the Issue unread but drops the agent's mark, because the newest change is no longer the agent's.
- **Snooze.** An agent's change doesn't end a Snooze. The agent works for the User, and ADR 0013 ends a Snooze only on someone else's change.

**Revisit when:** a User runs several agents and wants to know which one changed an Issue, or wants an agent's changes kept apart from Unread.

## Considered Options

- **A separate "Changed by agents" View.** It would keep agent changes apart from other people's, but it would be one more list to clear each morning. The owner chose to join Unread.
- **A badge that stays until dismissed.** It would need its own key and Action. Reading already clears Unread, so the mark clears with it.
- **Mark every MCP tool call.** Snoozing or planning an Issue doesn't change it in the Provider, so there is nothing new to read.

## Consequences

- Migration `0012` adds `issue.agent_changed`. Existing Issues start without the mark.
- `Issue` gains `changedByAgent`, which is true only while the Issue is unread.
- Each of the three MCP tools costs one more D1 write. The web app's Actions cost nothing more.
