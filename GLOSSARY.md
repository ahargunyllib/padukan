# Padukan

One inbox over many issue trackers and accounts. The person using it reads and acts on their **Issues** without switching tools.

## People

**User**: A person who signs in to Padukan with Google. A **User** owns **Connections**, **Views** and **Day Plans**. _Avoid_: Account (that word belongs to **Providers**), member, customer

**Session**: One signed-in browser of a **User**. It lasts 30 days and renews while used. Signing out ends it. _Avoid_: Login, token

**Allowlist**: The emails allowed to sign in while Padukan is invite-only. _Avoid_: Whitelist, beta list

**Access Token**: A secret a **User** creates so an MCP client, such as Claude Code, can act as them through Padukan's MCP server. Padukan shows it once and keeps only its hash. Revoking it signs that client out. _Avoid_: API key, personal token, **Credential** (that is a grant to a **Provider**)

## Accounts and trackers

**Provider**: An issue tracker Padukan can talk to: Linear, GitHub, or the **Native** tracker. Jira and Trello are planned. _Avoid_: Integration, tool, platform

**Connection**: One authorized link between a user and one account in a **Provider**. Examples: one Linear workspace, one Jira site, one GitHub App installation, one Trello member. Two Linear workspaces are two **Connections**. _Avoid_: Account, integration, workspace, link

**Credential**: One authorization a user granted to Padukan in a **Provider**. A single **Credential** can back several **Connections**: one Jira grant covering several sites, or one GitHub sign-in covering several installations. _Avoid_: Token, auth, login

**Access**: Whether a **Connection**'s **Credential** still works: Active, or Needs reconnect. _Avoid_: Status (that is an **Issue**'s), health, state

**Identity**: Who the user is inside one **Connection**: their user id and display name in that **Provider**. "Assigned to me" always means assigned to the **Identity** of the **Connection** the **Issue** came from. _Avoid_: Me, viewer, profile

**Source**: A container of **Issues** inside a **Connection**: a Linear team, a Jira project, a GitHub repository, a Trello board, or a **Native** list. _Avoid_: Project (overloaded across Providers), board, repo, team

**Followed Source**: A **Source** the user chose to see beyond their own assigned **Issues**. _Avoid_: Subscribed, watched, pinned

## Work items

**Issue**: One unit of work as it exists in its **Provider**: a Linear issue, Jira issue, GitHub issue, Trello card, or **Native** item. Padukan holds a copy. The **Provider** owns the truth. _Avoid_: Task, ticket, card, item

**Status**: The exact workflow state an **Issue** has in its **Provider**, with the **Provider**'s own name, such as "In Review" or "QA". _Avoid_: State, column, list

**Status Category**: One of five fixed buckets every **Status** maps into: Backlog, Todo, In Progress, Done, Canceled. Used for grouping and filtering only, never for setting a **Status**. _Avoid_: Canonical status, normalized status

**Priority**: How urgent an **Issue** is in its **Provider**: Urgent, High, Medium, Low, or No priority. Padukan shows it and never changes it. _Avoid_: Importance, severity

**Comment**: A message on an **Issue**, owned by its **Provider**. _Avoid_: Note, reply

**Native**: Padukan's own minimal tracker. It is a **Provider** whose **Issues** live only in Padukan. It starts as a single list. _Avoid_: Local, personal, internal tracker

## Views and planning

**View**: A saved way of listing **Issues** across all **Connections**. The built-in **Views** are My Issues, Unassigned, Source, Today, Needs reply and Snoozed. _Avoid_: Filter, page, tab

**Saved View**: A **View** the **User** named and kept: a base **View** (My Issues, Unassigned or a **Source**), its **Filter** and its search. It is saved per **User**, shows in the sidebar and the command palette, and doesn't keep the **Display**. _Avoid_: Custom view, smart list, bookmark, favorite

**Display**: How a **View** is drawn: its layout (List or Board), what it is grouped by, what it is ordered by and which List groups are collapsed. It is saved per browser, not per **User**. _Avoid_: View settings, layout mode

**Filter**: A narrowing of a **View** to some values of **Status Category**, **Status**, **Priority**, **Connection** or **Source**. It lives in the URL. _Avoid_: Query, view

**My Issues**: The default **View**: open **Issues** assigned to the user's **Identity**, across every **Connection**. _Avoid_: Inbox, assigned

**Unassigned**: The **View** of open **Issues** in **Followed Sources** that no one is assigned to. _Avoid_: Triage, backlog

**Day Plan**: An ordered list of **Issues** the user commits to working on for one calendar date. It is Padukan's own data. It is never written back to a **Provider**. _Avoid_: Agenda, schedule, today list, focus list

**Today**: The **View** of today's **Day Plan**, in its order, each **Issue** with its live **Status**. "Today" is the date in the browser's timezone. _Avoid_: Daily view, planner

**Leftover**: The unfinished **Issues** of the last **Day Plan** before today that aren't in today's yet. Today offers to carry them over. _Avoid_: Backlog, rollover, spillover

**Wrap-up**: The end-of-day review of today's **Day Plan**: what got done and what is unfinished. It can add the unfinished **Issues** to tomorrow's **Day Plan**; today's stays as it was. _Avoid_: Shutdown, review, end of day

**Due**: The open **Issues** assigned to the **Identity** whose due date, as their **Provider** reports it, is today or earlier, and that aren't in today's **Day Plan** or snoozed. Today lists them under the plan, so they can be planned one by one or all at once. _Avoid_: Overdue, deadline, SLA

**Unread**: An **Issue** whose **Status**, assignee or **Comments** someone else changed since the **User** last read it, or that just came back from a **Snooze** on its date. A change an agent made through MCP marks it too, with a mark of its own. Opening its details or `u` reads it. Read state is Padukan's own data, like a **Day Plan**, and never reaches the **Provider**. _Avoid_: New, updated, seen

**Snooze**: Hiding an **Issue** from its **Views** until a date, or until it changes. Someone else changing its **Status**, its assignee or its **Comments** ends a **Snooze** early. Either way, the **Issue** comes back **Unread**. The Snoozed **View** lists snoozed **Issues** with when each comes back. A **Snooze** is Padukan's own data and never reaches the **Provider**. _Avoid_: Hide, defer, mute, archive

**Remind me**: Adding an **Issue** to the **Day Plan** of a later date and snoozing it until that date. _Avoid_: Reminder, follow-up, schedule

**Mention**: An **Issue** whose description or **Comments** name the **Identity** with `@`, as its **Provider** reports it. A mentioned **Issue** is in scope for sync from then on, even outside the **Identity**'s **Issues** and **Followed Sources**. _Avoid_: Tag, ping

**Notification**: A message Padukan pushes to the **User**'s **Devices** when an **Issue** needs them, even while the app is closed. Each **User** chooses which reasons notify: Needs reply, assigned to the **Identity**, back from a **Snooze**, or any change to an **Issue** assigned to the **Identity**. A **Notification** never reaches a **Provider**. _Avoid_: Alert, push, ping

**Device**: A browser or Home Screen app that the **User** turned **Notifications** on in. Padukan stores its push subscription, and a **User** has at most 10. _Avoid_: Subscription, client, endpoint

**Blocked**: An **Issue** that at least one open **Issue** blocks, read from its **Provider**: a Linear `blocks` relation or a GitHub dependency. Padukan shows it and never changes it. _Avoid_: Waiting, dependent

**Sub-issue**: An **Issue** under another **Issue** in its **Provider**. The parent shows how many of its sub-issues are closed. _Avoid_: Child, subtask, checklist

**Stale**: A Todo or In Progress **Issue** whose **Status** hasn't changed for 14 days. Sync records when it sees a **Status** change. Padukan's own data, never written to a **Provider**. _Avoid_: Old, idle, stuck

**Needs reply**: The **View** of open **Issues** waiting on the **User**'s **Comment**: those with a **Mention**, and those assigned to the **Identity** whose newest **Comment** someone else wrote. An **Issue** leaves it when the **User**'s **Comment** is the newest, when it is Done or Canceled, or while it is snoozed. _Avoid_: Inbox, waiting on me, to answer

**Selection**: The **Issues** of a **View** the user picked to act on together, with `x`, `⇧X` (a whole group), `⇧J`/`⇧K`, a checkbox or a click with ⇧ or ⌘. Changing **Status** or the assignee, adding to or taking out of **Today**, marking read or unread, **Snooze** and **Remind me** act on the whole **Selection**; everything else acts on the focused **Issue**. It belongs to one **View** and clears with `Esc`. _Avoid_: Bulk, batch, multi-select, checked

**Action**: Something the user does to an **Issue** that changes it in its **Provider**: change **Status**, change the assignee (to the **Identity** or to nobody), add a **Comment**, create an **Issue**. _Avoid_: Mutation, operation, command
