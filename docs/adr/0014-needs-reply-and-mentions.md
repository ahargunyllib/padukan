# Needs reply lists the Issues waiting on the User's Comment

**Status:** accepted (the owner chose each option on 2026-12-11)

**Needs reply** is a View of the open Issues where someone is waiting on the User: an Issue that **mentions** the Identity, or an Issue assigned to the Identity whose newest Comment someone else wrote. Like read state ([ADR 0012](./0012-unread-issues.md)) and Snooze ([ADR 0013](./0013-snooze-and-remind-me.md)), it is computed from Padukan's own copy and never written to a Provider.

- **Where mentions come from.** The pull's first page also reads the Issues that mention the Identity. Linear reads them from its `notifications` query in the same GraphQL request as the Issues, keeping only `issueMention` and `issueCommentMention`. GitHub reads `GET /issues?filter=mentioned`. Both read at most 50 per pull, newest first, and only those newer than the cursor after the first pull. Padukan reads Linear notifications but never marks them read or changes them.
- **Mentions are in scope.** An Issue that mentions the Identity is stored even when it isn't assigned to the Identity and its Source isn't Followed. It stays in scope once it has mentioned the Identity, so sync keeps updating it. Mentioned Issues don't move the sync cursor, because they aren't part of the paged Issues.
- **When an Issue clears.** It leaves Needs reply when the User's Comment is its newest, wherever the User wrote it, because the pull knows who wrote each Issue's newest Comment. It also leaves when it is Done or Canceled, and while it is snoozed. A Snooze is how the User dismisses an Issue without replying.
- **The View.** `g r`, the sidebar and the command palette open Needs reply. It lists the Issues newest Comment first, in one list with no grouping, like Today. It has the same Actions and keys as every other View.

**Revisit when:** a User wants to dismiss an Issue for good rather than snooze it, more than 50 mentions arrive between two polls, or a Provider's webhooks arrive and can push mentions.

## Considered Options

- **Only assigned Issues with someone else's newest Comment.** No new reads, but it misses being asked a question on someone else's Issue, which is the main case.
- **GitHub notifications.** GitHub's notifications API refuses GitHub App user tokens (ADR 0012), so GitHub reads `filter=mentioned` on `GET /issues` instead.
- **Search the Comments for `@name`.** It would need every Comment, not only the newest, and each Provider writes mentions differently.
- **A Dismiss Action.** Snooze already hides an Issue until it changes, so Needs reply adds no Action of its own.
- **Group Needs reply by Source or Status.** The owner chose one list, newest Comment first, like an inbox.

## Consequences

- `issue` gains `mentioned`. Migration `0009` adds the column. Unfollowing a Source keeps its mentioned Issues.
- `GET /api/issues` gains the `needsReply` View, and MCP's `list_issues` takes it too.
- Linear's mentions cost no subrequest: they come in the pull's first request. GitHub's cost one REST subrequest per pull, and their newest Comments come in the GraphQL request the pull already makes. A sync stays well under the Free plan's 50 subrequests.
- The 50-mention limit is per pull. A User mentioned more than 50 times between two polls misses the oldest of them, unless they are also assigned to the Identity or in a Followed Source.
