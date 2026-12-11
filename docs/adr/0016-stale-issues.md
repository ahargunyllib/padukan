# A stale Issue kept the same Status for 14 days

**Status:** accepted (the owner chose each option on 2026-12-11)

A **stale** Issue is a Todo or In Progress Issue whose Status hasn't changed for 14 days. Rows, Board cards, the preview card and the detail panel mark it. Like read state ([ADR 0012](./0012-unread-issues.md)), it is computed from Padukan's own copy and never written to a Provider.

- **What counts.** Only Todo and In Progress. A Backlog Issue may wait for months on purpose, and a Done or Canceled one is finished. N is fixed at 14 days, with no setting.
- **When the Status changed.** Sync doesn't read a Status history. It records the time it sees an Issue's Status change, from a pull or from an Action written through. An Issue that existed before the migration counts from the day the migration ran. An Issue that sync sees for the first time counts from its last update in the Provider. That is never earlier than its last Status change, so a new Issue is never marked stale too early.
- **Where it is decided.** The Worker decides, in the query that lists Issues. An Issue carries `staleSince`, the time its Status last changed, only while it is stale. The browser shows "Stale", and "Same Status since <date>" in the tooltip, the preview and the panel.

**Revisit when:** a User wants another number of days, wants a Filter for stale Issues, or a Provider's Status history becomes cheap to read.

## Considered Options

- **Read the Status history from each Provider.** Exact from the first day, but it costs a request per Issue, which a pull can't afford on the Free plan.
- **Use the Provider's last update.** No new column, but any Comment or edit would reset the count, so an Issue that is talked about but never moves would never look stale.
- **Include Backlog.** The owner kept stale to open work that has started or is next.

## Consequences

- Migration `0011` adds `issue.status_changed_at` and sets it to the migration's time for every Issue.
- `Issue` gains `staleSince`. `GET /api/issues`, the Day Plan and MCP's `list_issues` and `get_issue` return it.
- A pull writes one more column in the rows it already writes. It adds no request and no row.
