# Product

## The problem

Work is spread across trackers and accounts: a work Linear workspace, a personal Linear workspace, a client's Jira, a friend's Trello, and GitHub issues on side projects. Knowing "what should I work on now" means opening each one, often in a different browser profile. Small actions like moving an issue to In Progress or replying to a comment cost a context switch every time.

## Who it is for

1. **Me first.** A developer working across 3 to 6 **Connections** who wants one place to see and act on their work.
2. **Then other people like me (SaaS).** Freelancers, agency developers and people with a day job plus side projects. Anyone whose work does not live in a single tracker.

## What it does

### See

- **My Issues** (default): every open **Issue** assigned to you, across every **Connection**. Grouped by **Status Category** by default.
- **Unassigned**: open **Issues** in your **Followed Sources** that nobody owns yet. This covers work that is coming your way but is not assigned yet.
- **Source**: everything in one **Followed Source**, including other people's issues.
- **Today**: your **Day Plan**.
- **Needs reply**: open **Issues** that mention you, and your **Issues** whose newest **Comment** someone else wrote, newest first. Your **Comment** clears an **Issue**, and so do Done, Canceled and a **Snooze**.
- **Snoozed**: the **Issues** you snoozed, soonest back first, each with when it comes back.
- Every **Issue** row shows its **Connection** label (for example "Work · Linear") and its real **Status** name.
- **Unread.** An **Issue** whose **Status**, assignee or **Comments** someone else changed since you last read it has a dot, in every **View**. The sidebar counts the unread **Issues** in My Issues, and the filter menu has Unread and Read. Opening an **Issue**'s details reads it; `u` marks it, or the **Selection**, read or unread. Your own changes through Padukan and your own **Comments** never mark it. A change an agent makes through MCP does: its dot turns into a diamond. Nothing reaches the **Provider**.
- **Blocked and sub-issues.** An **Issue** that an open **Issue** blocks says "Blocked", and an **Issue** with sub-issues shows how many are closed ("2/5"). Both come from Linear and GitHub and are read-only. Native **Issues** have neither.
- **Stale.** A Todo or In Progress **Issue** whose **Status** hasn't changed for 14 days says "Stale", with the date its **Status** last changed. Nothing reaches the **Provider**.
- **Snooze and Remind me.** `b` hides an **Issue**, or the **Selection**, from its **Views** until Tomorrow, Next Monday, a date typed in plain words ("next tue", "in 2 weeks", "end of month"), or until it changes. It comes back **Unread** on its date, and earlier if someone else changes it. `⇧B` adds it to a later date's **Day Plan** and snoozes it until that morning. `b` in Snoozed brings an **Issue** back. Nothing reaches the **Provider**.
- Filter by read or unread, **Status Category**, **Status**, **Priority**, **Connection** or **Source**. Search by title or key. A **View** lists open **Issues**; filter on Done or Canceled to see finished ones, the 100 most recently updated ([ADR 0020](./adr/0020-done-and-canceled-issues.md)). Filters live in the URL, so a filtered list can be bookmarked. "Save View" keeps a filtered or searched My Issues, Unassigned or **Source** **View** under a name, as a **Saved View** in the sidebar and the palette, on every device.
- Find an **Issue** from the command palette by title or key, across every **Connection**. It opens with its details. A Done or Canceled one opens in its **Source**'s **View**, filtered on its **Status Category**. Before you type, the palette lists the last **Issues** you opened, so getting back to one takes a keystroke or two.
- Show a **View** as a List or a Board. Group it by **Status Category**, **Status**, **Priority**, **Connection** or **Source**, or not at all. Order it by **Status**, **Priority**, last update, due date, key or title. Collapse a List's groups down to their titles. The **Display** is saved per browser.
- Long lists show 50 **Issues** at a time, with "Show more".
- Descriptions and **Comments** are rendered as Markdown.
- **Connection page**: one **Connection**'s open **Issues** per **Status Category**, its **Sources**, its **Identity** and last sync, with Sync now, Rename and Disconnect.

### Act

- **Change status.** The menu shows the **Provider**'s real options: a Linear team's workflow states, GitHub's Open, Closed, Not planned and Duplicate, or Native's Todo and Done.
- **Change assignee.** Assign an **Issue** to your **Identity**, or to nobody. Padukan knows no one else in a **Provider**, so it can't hand an **Issue** to a teammate. On GitHub, assigning yourself keeps the other assignees, and unassigning removes them all.
- **Comment.** Read the thread and add a **Comment**.
- **Create an issue.** Pick a **Connection** and **Source** (remembering the last one you used), type a title and an optional description, and save. The new **Issue** is assigned to your **Identity**, so it shows up in My Issues.
- **Open in Provider.** One key opens the original **Issue**, as an escape hatch for anything Padukan doesn't support. `⌘C` copies its link.
- **Refresh one Issue.** `r` reads the **Issue** from its **Provider** now, without waiting for the next sync.
- **Act on several at once.** Select **Issues** with `x` or their checkboxes, then change their **Status** or assignee, or add them to **Today**, together. Only the **Statuses** every selected **Issue** shares are offered.

### Plan

- Add any **Issue** to today's **Day Plan** with one key, then reorder it with the keyboard.
- When you open Today, the unfinished **Issues** of the last **Day Plan** (yesterday's, or Friday's on a Monday) are offered to carry over.
- At the end of the day, `⇧W` reviews today's **Day Plan**: what got done, and what is left. One button moves what is left to tomorrow's **Day Plan**, so the next morning starts from it.
- Under the plan, Today lists your open **Issues** that are due today or overdue and aren't planned yet, overdue first. `t` plans one, and `⇧D` or "Plan all" plans them all. Linear SLAs don't count as due dates.
- A **Day Plan** shows each **Issue**'s live **Status**, so "done" comes from the **Provider** and never has to be ticked twice.

### Agents

- An MCP client, such as Claude Code, can do what the web app does: list Issues, read one with its Comments, refresh one from its Provider, mark Issues read or unread, change Status or assignee, comment, create an Issue, and read or change a Day Plan.
- It signs in with an **Access Token** made on the MCP page (`g m`). Each token can be revoked on its own.

### Notifications

- Padukan installs as an app. On an iPhone, open it in Safari, then Share → Add to Home Screen. On a computer, use the browser's install button.
- On the Notifications page (`g n`), turn **Notifications** on for this **Device**. On an iPhone this works only in the app opened from the Home Screen (iOS 16.4 or later).
- Choose what notifies: an **Issue** that needs your reply, one newly assigned to you, one back from a **Snooze**, and, off at first, any change to an **Issue** assigned to you. The choice applies to every **Device**.
- Padukan checks each **Connection** about every 5 minutes, even while no tab is open. Tapping a **Notification** opens the **Issue** in its **Source**.

### Native tracker

- One list of personal items, "Personal": title, optional notes, Todo or Done, and **Comments**. Create one with `c`, like any other **Issue**.
- They appear in My Issues and can go into a **Day Plan**, like any other **Issue**.
- Every **User** has it. There is nothing to connect, and it can't be disconnected.
- A **Native** **Issue** has no page outside Padukan, so "Open in Provider" is off for it.

## Principles

1. **Keyboard first.** Every **Action** and every navigation works without a mouse and is listed in the command palette. Every **Action** on an **Issue** also works with the pointer, from its right-click menu. See [keyboard.md](./keyboard.md).
2. **The Provider is the truth.** Padukan never invents statuses, fields or workflows. If a **Provider** cannot do something, Padukan does not pretend it can.
3. **Fast before complete.** Lists render from Padukan's copy right away. Fresh data arrives quietly in the background.
4. **Small surface.** Status, assignee, comment, create and plan. Everything else is "open in Provider".

## Non-goals for now

- Editing descriptions, labels, priority, estimates, cycles or sprints. Assigning anyone other than yourself.
- Moving or syncing **Issues** between **Providers**.
- Calendar time-blocking (Sunsama, Akiflow and Morgen already do this).
- Team features: shared **Views**, organizations, roles.
- Realtime collaboration and webhooks. Refreshing on focus, a short poll and a background sync about every 5 minutes are enough for v1.
- Native mobile apps. The web app works on a phone and installs as an app.

## Competitive notes (checked Dec 2026)

- **Sunsama** and **Akiflow** pull from Linear, Jira, GitHub and Trello, but they are daily planners first. Issue **Actions** are partial: Sunsama can't change GitHub status or comment on Linear, and Akiflow maps status to done/undone only.
- **Morgen** reads Linear only. **Motion** relies on Zapier.
- **Universal Inbox** (open source) covers GitHub and Linear. **Linear Priority Inbox** covers Linear only.
- **Our angle:** an issue-native inbox where you act on the **Provider**'s real workflow, with a lightweight **Day Plan** on top. We don't try to be a calendar.

## Success for v1 (personal use)

- I stop opening Linear and GitHub to find out what to work on.
- Changing a status or adding a comment takes 3 keystrokes or fewer after the **Issue** is focused.
- Everything runs on the Cloudflare Free plan at no cost.
