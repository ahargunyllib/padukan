# Sync marks an Issue unread when someone else changes it

**Status:** accepted (the owner chose each option on 2026-12-11)

Amended by [ADR 0017](./0017-agent-changes-are-unread.md): a change an agent makes through MCP now marks its Issue unread.

An Issue is **Unread** when sync sees its Status, its assignee or a new Comment change since the User last read it. Read state is Padukan's own data, like a Day Plan. It is never written to a Provider, and Padukan never reads or changes a Provider's own notifications.

- **What counts as a change.** Sync already compares each pulled Issue with its stored copy. A different Status, a different assignee, or a newer newest Comment that the Identity didn't write marks the Issue unread. So does an Issue that comes into scope, such as a new Issue in a Followed Source or one newly assigned to the Identity. The first pull of a Connection, and the pull after following a Source, mark nothing.
- **What counts as seen.** An Action through Padukan, from the web app or MCP, never marks its Issue unread: the write-through result is stored as already seen. A Comment the Identity wrote never does either, wherever it was written, because the pull knows who wrote the newest Comment. A Status or assignee change the User makes in the Provider's own app does show as unread once, since Padukan can't tell who made it without reading each Issue's history.
- **Comments in the pull.** Each Provider's pull reads every Issue's newest Comment: its time and whether the Identity wrote it. Linear selects `comments(first: 1)` in the same request, and its filter also matches Issues with a Comment newer than the cursor, because Linear doesn't document whether a Comment moves `updatedAt`. GitHub moves `updated_at` on a new Comment (checked 2026-12-11), selects `comments(last: 1)` in its GraphQL request, and reads it for the assigned Issues from `GET /issues` in that same request. That costs no new subrequest, except when a page has assigned Issues and nothing else to read in GraphQL. Padukan stores only the newest Comment's time and whether the Identity wrote it, not its text.
- **Reading.** Opening an Issue's detail panel marks it read. `u` toggles read and unread on the focused Issue or, like `t`, on the Selection. It is also in the command palette and the right-click menu, and MCP has a `set_read` tool. Focusing a row with `j`/`k` doesn't mark it read.
- **Showing.** An unread Issue has a dot in every View. The filter menu has Unread and Read values, kept in the URL like the other filters. The sidebar shows how many Issues in My Issues are unread.

**Revisit when:** the User often sees their own Provider-side changes as unread and wants them hidden, or a Provider's webhooks arrive and can say who made each change.

## Considered Options

- **Only Padukan's Actions count as seen.** Simpler, but the User's own Comments written on GitHub would mark their Issues unread.
- **Read each changed Issue's history (Linear `history`, GitHub timeline) to find who changed it.** Exact, but one more subrequest per changed Issue, against the Free plan's 50 per request.
- **Use each Provider's notifications.** Linear has a `notifications` query, but GitHub's notifications API refuses GitHub App user tokens. Two Providers would need two different models.
- **A separate Updates View, like Linear's Inbox.** It would duplicate My Issues. The owner chose a dot, a filter value and a count.
- **Mark read on focus.** Fast to clear, but moving past a row with `j` would lose its mark.

## Consequences

- `issue` gains `unread`, `changed_at` (when sync last saw someone else change it), `last_comment_at` and `last_comment_mine`. Migration `0007` adds the columns; existing Issues start read.
- `Provider.pull`, `get` and every Action that returns an Issue carry its newest Comment. A Provider that can't read it reports none, and Padukan keeps the newest time it has seen.
- Opening the detail panel of an unread Issue costs one D1 write. A read Issue costs none.
- Snooze ([#47](https://github.com/ahargunyllib/padukan/issues/47)) can end on `changed_at`, and Needs reply ([#48](https://github.com/ahargunyllib/padukan/issues/48)) reads `last_comment_mine`.
