# Show what blocks an Issue and its sub-issues, read-only

**Status:** accepted (the owner accepted it on 2026-12-11)

An Issue shows "Blocked" when an open Issue blocks it, and its sub-issue progress ("2/5") when it has sub-issues. Both are read from the Provider and stored on Padukan's copy. Padukan never changes a relation.

- **What sync reads.**
  - **Linear** has no counts, so every Issue selection except a mention's reads `children(first: 25) { nodes { state { type } } }` and `inverseRelations(first: 10) { nodes { type issue { state { type } } } }`.
    - Blocked counts the `blocks` relations whose source isn't completed, canceled or a duplicate.
    - A sub-issue counts as closed when it is completed, canceled or a duplicate.
  - **GitHub** reads `subIssuesSummary { total completed }` and `issueDependenciesSummary { blockedBy }` in GraphQL. It reads `sub_issues_summary` and `issue_dependencies_summary` from `GET /issues`.
  - **Native** has no relations, so it shows neither.
- **What it stores.** Three columns: how many open Issues block it, and how many sub-issues are closed, of how many. A pull that didn't read them, such as Linear's mentions, keeps what is stored.
- **What it shows.** Rows and Board cards show "Blocked" and "2/5". The tooltip and a screen reader get the words: "Blocked by 2 open Issues", "2 of 5 sub-issues closed". The preview card and the detail panel say the same.

**Revisit when:**

- A User wants to see which Issues block one, or to filter by Blocked.
- A Linear Issue often has more than 25 sub-issues or 10 relations.
- Webhooks arrive and can tell Padukan when a blocker or a sub-issue closes.

## Considered Options

- **Read relations only in the detail panel.** It costs nothing per pull, but a row couldn't say what can be started now, which is the point.
- **Store every relation as rows.** It would let a later View list the blockers, but it costs a D1 write per relation on every change. Counts are enough for a badge.
- **Read Linear's `relations` too.** They say what this Issue blocks, not what blocks it, so the badge doesn't need them.

## Consequences

- Migration `0013` adds `issue.blocked_by`, `sub_issues_closed` and `sub_issues_total`. Existing Issues show nothing until sync reads them again.
- **Counts can go stale.** A blocker closing, or a sub-issue closing, may not move the Issue's own `updatedAt`. So the badge can lag until the Issue changes or the User refreshes it with `r`.
- **Linear caps:** it reads at most 25 sub-issues and 10 inverse relations per Issue. An Issue with more shows a count of the first ones only.
- **Linear cost:** by Linear's published formula, the selection adds about 85 complexity points per Issue. That is about 4,500 per 50-Issue page, and about 5,000 for a whole request with the mentions. This is an estimate, not a measurement. It is under the 10,000 a query may cost, and one poll a minute stays well under 2M points an hour.
- **GitHub cost:** the summaries are objects, not connections, so they cost no GraphQL points and no subrequest.
- **CPU:** a Linear page carries up to 1,750 more small nodes to decode. Its effect on the 10 ms CPU limit isn't measured yet.
