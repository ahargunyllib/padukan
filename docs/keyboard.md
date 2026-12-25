# Keyboard

Keyboard-first is a top priority. If an interaction can't be done from the keyboard, it isn't finished.

## Rules

1. **Everything is in the command palette** (`⌘K` / `Ctrl K`). Each palette entry shows its shortcut, which is how people learn the shortcuts. The palette also finds Issues: see [The command palette](#the-command-palette).
2. **Single keys act on the focused Issue.** There is always exactly one focused row and it is clearly visible. The exceptions are `s`, `a`, `t`, `u`, `b` and `⇧B`, which act on the Selection while there is one.
3. **Menus are filterable lists.** A menu (status, assignee, Connection, Source) opens with the current value highlighted. Type to filter, `↑`/`↓` or `j`/`k` to move, `Enter` to pick, `Esc` to close. Number keys `1`–`9` pick an item directly. `j`, `k` and the number keys act as keys only while the filter is empty; once you type, they are text, so `↑`/`↓` (or `Ctrl N`/`Ctrl P`) keep moving.
4. **Focus always comes back.** After an Action or when a menu closes, focus returns to the row it started from, even if the list re-sorted.
5. **Optimistic updates.** The row changes right away. If the Provider rejects the change, the row reverts and a message appears. The message has an undo or retry action reachable with the keyboard.
6. **Single-key shortcuts never fire inside text inputs.** `Esc` leaves an input. `⌘Enter` submits a form.
7. **Shortcuts are the same in every View.** A key never does different things in different Views.

## Shortcut map (v1)

Every key below is built.

### Global

| Keys | Does |
| --- | --- |
| `⌘K` | Command palette |
| `/` | Search Issues |
| `c` | Create Issue |
| `?` | Keyboard shortcuts |
| `g i` | Go to My Issues |
| `g u` | Go to Unassigned |
| `g t` | Go to Today |
| `g r` | Go to Needs reply |
| `g z` | Go to Snoozed |
| `g s` | Go to Sources (follow or unfollow) |
| `g c` | Go to Connections |
| `g m` | Go to MCP (Access Tokens) |
| `g n` | Go to Notifications |
| `f` | Filter by read or unread, Status Category, Status, Priority, Connection or Source |
| `v` | Switch between List and Board |
| `-` | Collapse the focused Issue's group (List) |

### On the focused Issue

| Keys | Does |
| --- | --- |
| `j` / `k`, `↓` / `↑` | Move focus |
| `h` / `l`, `←` / `→` | Move focus to the next column (Board only) |
| `Enter` | Open the detail panel (description and Comments). It marks the Issue read |
| `Esc` | Close the panel or menu, else clear the Selection |
| `s` | Change Status (of the Selection, if any) |
| `a` | Assign to me or unassign (the Selection, if any) |
| `m` | Write a Comment (`⌘Enter` sends it) |
| `t` | Add to or remove from today's Day Plan (the Selection, if any) |
| `u` | Mark read, or unread when already read (the Selection, if any: read when any of it is unread) |
| `b` | Snooze until Tomorrow, Next Monday, a typed date or until it changes; unsnooze when already snoozed (the Selection, if any) |
| `⇧B` | Remind me: add to a later date's Day Plan and snooze until then (the Selection, if any) |
| `o` | Open in Provider (new tab). A Native Issue has no page outside Padukan |
| `z` | Undo or retry the last Status or assignee change |
| `⌘C` | Copy the Issue link (its page in the Provider). With text selected on the page, `⌘C` copies the text instead |
| `r` | Refresh this Issue from its Provider now, without waiting for the next sync |

### Selecting several Issues

| Keys | Does |
| --- | --- |
| `x` | Select or deselect the focused Issue |
| `⇧X` | Select every Issue in the focused Issue's group, or deselect them all when the whole group is selected |
| `⇧J` / `⇧K`, `⇧↓` / `⇧↑` | Move focus and select from the last selected Issue to it |
| `Esc` | Clear the Selection |

While a Selection exists, `s`, `a`, `t`, `u`, `b` and `⇧B` act on all of it, and a bar at the bottom says how many are selected, with buttons for each and for clearing. Every other key still acts on the focused Issue. The Selection belongs to its View: a selected Issue that leaves the View, such as one moved to Done, drops out of it.

`s` on a Selection offers only the Statuses every selected Issue has, matched by name and Status Category, and moves each Issue to its own Provider's Status ([ADR 0010](./adr/0010-status-change-on-a-selection.md)). One message reports the whole change: `z` undoes all of it, or retries the Issues that failed. `a` on a Selection works the same way: one pick assigns every selected Issue to you, or unassigns them all.

### On the Sources page

| Keys                 | Does                                  |
| -------------------- | ------------------------------------- |
| `j` / `k`, `↓` / `↑` | Move focus                            |
| `Space`              | Follow or unfollow the focused Source |
| `Enter`              | Open the focused Source's View        |

### In Today

| Keys        | Does                                                |
| ----------- | --------------------------------------------------- |
| `⌥↑` / `⌥↓` | Move the Issue up or down in the Day Plan           |
| `⇧T`        | Carry over unfinished Issues from the last Day Plan |
| `⇧D`        | Plan every Issue under Due                          |
| `⇧W`        | Wrap up the day                                     |

Today is always a List in the Day Plan's own order, so `f`, `/` and `v` do nothing there. Under the plan, a **Due** group lists your open Issues due today or overdue that aren't planned. `j`/`k` reach them like the planned ones, `t` plans the focused one (or the Selection), and `⇧D` or the group's "Plan all" button plans them all.

`⇧W`, or "Wrap up" beside Today's date, opens the end-of-day review: what got Done today and what is unfinished. "Move to tomorrow" adds the unfinished Issues to the end of tomorrow's Day Plan; today's plan stays as it was, so tomorrow there is nothing left to carry over. It opens on that button, so `⇧W` then `Enter` wraps up the day. `Esc` or Close leaves without moving anything. Away from a Mac, `⌥` is `Alt`.

The Snooze and Remind me menus take a date typed in plain words as well as their choices: a day ("tomorrow", "fri", "next tue", "tue next week", "end of week"), a span ("in 3 days", "2w", "a month", "next month") or a date ("dec 20", "the 20th", "end of month", "2026-12-20"). A time of day, as in "tomorrow 9am", is read past, because a date Snooze ends at the start of that date where you are.

### With the pointer

Right-click an Issue, or press and hold it on a touch screen, to open its menu. The menu focuses the Issue and lists the Actions on it, each with its key: open details, change Status, change the assignee, write a Comment, add to or remove from Today, mark read or unread, snooze or unsnooze, Remind me, move up or down (in Today), open in its Provider, copy its link, refresh it from its Provider, select or deselect, select or deselect all in its group, and clear the Selection. With a Selection, change Status, change the assignee, Today, mark read or unread, Snooze and Remind me name how many Issues they act on. The detail panel has buttons for adding to Today, changing Status, changing the assignee and opening in the Provider; they act on the panel's own Issue, whatever is selected. Each does what its key does, so the keys are learned from the menu as from the palette.

Click an Issue with ⇧ to select every Issue from the focused one to it, or with ⌘ (Ctrl away from a Mac) to select or deselect just that one. In the List layout each row has a checkbox at its left, shown when the pointer rests on the row and on every row while a Selection exists. Clicking it selects or deselects that Issue without opening it, and ⇧-clicking it selects the range. Each group title has one too: like `⇧X`, it selects every Issue in the group, or deselects them all when the whole group is selected, and shows a dash when only some are. A collapsed group has no checkbox, since its Issues are out of reach.

Rest the mouse on an Issue for a moment to see a preview card: its whole title, Status, priority, owner, due date and the start of its description. The description is read from the Provider, so the card waits until the pointer rests. Buttons and links whose shortcut isn't shown, such as the sidebar's Views, show it in a tooltip. A touch never opens either.

### The command palette

`⌘K` opens the palette from anywhere, even from a text field. It lists its commands in groups:

- **Focused Issue**: the Actions on the focused Issue or the Selection. They show only in an Issues View, and "Move up", "Move down", "Carry over", "Plan every Issue due today or overdue" and "Wrap up the day" only in Today.
- **View**: filter, search, clear filters, "Save View…", "Show as Board", "Group by…", "Order by…", collapse the focused Issue's group and "Expand all groups". They show only in a View that filters, which is every Issues View but Today.
- **Go to**: every page, with its `g` shortcut, "Go to Source…" and "Go to <name>" for each Saved View.
- **General**: create an Issue, "Delete Saved View…", shortcut help and sign out.

A command that ends in "…" opens a page of choices in the palette: "Group by…" lists the groupings and opens on the current one, "Order by…" lists the orderings, and "Go to Source…" lists every Source, Followed Sources first. The page's name shows above the input. `Backspace` in the empty input goes back to the commands, and `Esc` closes the palette. Typing in the commands also finds what the pages hold, so "group prio" finds "Group by Priority" without opening the page.

Before anything is typed, the palette lists the Issues whose details you opened last in this browser, newest first, under **Recent**, above the commands. It keeps the last 8, in this browser only, like the Display. Typing one letter narrows them with the commands.

Once two letters are typed, the palette also searches the Issues Padukan keeps, in every Connection, and lists them under **Issues**, after the commands: each shows its key, title, Status and Source. An Issue matches when every typed word is in its title or its key. Open Issues come first, then Done and Canceled ones. The search waits for typing to pause, and the Issues already shown narrow as you type.

Pick an open Issue to open it: it is focused with its detail panel open. In an Issues View that holds it, it opens there, and any filter, search or collapsed group that hides it opens up. Anywhere else it opens in its Source's View. A link to a Source View with `?issue=<id>` opens that Issue the same way. A Done or Canceled Issue opens in its Source's View, filtered on its Status Category, since a View lists finished Issues only when a filter asks for them.

`/` still searches only the current View.

### Display and filters

The command palette also holds every display choice: "Show as List", "Show as Board", "Group by…" (which includes "Turn off grouping"), "Order by…", "Expand all groups", "Filter" and "Clear filters". The Group and Order pickers in the header open with `Enter` or `Space`, like a menu.

In a grouped List, each group's title is a button: click it, or `Tab` to it and press `Enter`, to collapse the group or open it again. `-` collapses the focused Issue's group. A collapsed group still shows its count, and `j`/`k` pass over its Issues, so focus moves to the next group and the group's Issues leave the Selection. Collapsed groups are part of the Display. A Board keeps every column open.

In the filter menu, `Enter` turns a value on or off and keeps the menu open, so several values can be picked in a row. `Esc` closes it. Status Category also offers Done and Canceled, which a View leaves out until one of them is on. They show no count until then.

"Save View", beside "Clear filters", or "Save View…" in the palette, names the filtered or searched View and keeps it as a Saved View. The dialog opens on the name, which `Enter` saves. Saved Views show in the sidebar under "Saved Views", where × deletes one, and in the palette. My Issues, Unassigned and a Source's View can be saved, once they have a Filter or a search.
