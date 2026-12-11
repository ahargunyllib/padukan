# Snooze hides an Issue until a date or a change, and Remind me plans it

**Status:** accepted (the owner chose each option on 2026-12-11)

A **Snooze** hides an Issue from My Issues, Unassigned and its Source's View until a date, or until it changes. **Remind me** adds an Issue to a later date's Day Plan and snoozes it until that date. Both are Padukan's own data, like a Day Plan and read state, and never reach a Provider.

- **Keys.** `b` snoozes the focused Issue or the Selection. It opens a menu: Tomorrow, Next Monday, Until it changes, or a typed date such as "fri" or "dec 20". `⇧B` is Remind me, with the same menu except Until it changes. `h` was ruled out because it already moves between Board columns, and a key never does different things in different Views. Both are in the command palette and the right-click menu, and MCP has `snooze_issues`, `unsnooze_issues` and `remind_me`.
- **When it comes back.** A date Snooze ends at the start of that date in the User's timezone. The browser turns the date into that instant, so the Worker compares instants and never needs the User's timezone. A Snooze also ends early when sync marks the Issue Unread ([ADR 0012](./0012-unread-issues.md)): someone else changed its Status or its assignee, or wrote a Comment. "Until it changes" is a Snooze with no date that only a change ends. An Issue that comes back on its date comes back **Unread**, with a dot and in the count, so it stands out that morning. Reading it, by opening its details or with `u`, clears the dot like any other. Unsnoozing it by hand with `b` brings it back read.
- **Finding it again.** The Snoozed View (`g z`, the sidebar and the palette) lists the open snoozed Issues, soonest first, each with when it comes back. `b` on a snoozed Issue unsnoozes it, so `b` in the Snoozed View brings Issues back.
- **Day Plans ignore Snooze.** Today and every Day Plan show their Issues whether or not they are snoozed, because a plan is an explicit list. So Remind me shows the Issue in that date's Day Plan, and the same morning it comes back to the other Views.

**Revisit when:** a User wants a time of day, not only a date, wants a snoozed Issue to stay hidden through its own changes, or finds the dot on Issues back from a Snooze noisy.

## Considered Options

- **Snooze in the Provider.** Linear has its own snooze for notifications, but GitHub has nothing like it, and Snooze must work for every Provider the same way.
- **A separate Reminders list.** Remind me reuses the Day Plan instead, so planning a day already shows what comes back on it.
- **Hide snoozed Issues only in the browser.** The Worker filters them instead, so MCP clients and every browser agree.
- **Store the date and let the browser decide when it has passed.** Each list would then need the browser's date, and MCP clients would see different answers. An instant needs no timezone on the Worker.
- **Come back as it was on its date.** Remind me already puts the Issue in that date's Day Plan, but a plain Snooze would come back among the other rows with nothing to mark it. The owner chose the dot.
- **A dedicated date picker for "a date…".** Typing a date into the menu keeps the keyboard where it is, as the filter menu does.

## Consequences

- `issue` gains `snoozed` and `snoozed_until`. Migration `0008` adds the columns. A Snooze is active while `snoozed = 1` and `snoozed_until` is empty or later than now. Lists compare in SQL, so there is no job that wakes Issues up. An ended date Snooze reads as unread in SQL too, and marking the Issue read clears the ended Snooze in the same statement.
- Sync clears the Snooze in the same write that marks an Issue Unread, so a change costs no extra D1 write.
- `GET /api/issues` gains the `snoozed` View. `PUT /api/issues/snooze` snoozes or unsnoozes up to 50 Issues in one statement. `POST /api/day-plans/:date/remind` replaces that Day Plan, then snoozes the Issues: two D1 writes and two reads, for up to 50 Issues.
