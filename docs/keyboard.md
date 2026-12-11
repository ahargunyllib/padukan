# Keyboard

Keyboard-first is a top priority. If an interaction can't be done from the keyboard, it isn't finished.

## Rules

1. **Everything is in the command palette** (`⌘K` / `Ctrl K`). Each palette entry shows its shortcut, which is how people learn the shortcuts.
2. **Single keys act on the focused Issue.** There is always exactly one focused row and it is clearly visible.
3. **Menus are filterable lists.** A menu (status, Connection, Source) opens with the current value highlighted. Type to filter, `↑`/`↓` or `j`/`k` to move, `Enter` to pick, `Esc` to close. Number keys `1`–`9` pick an item directly. `j`, `k` and the number keys act as keys only while the filter is empty; once you type, they are text, so `↑`/`↓` (or `Ctrl N`/`Ctrl P`) keep moving.
4. **Focus always comes back.** After an Action or when a menu closes, focus returns to the row it started from, even if the list re-sorted.
5. **Optimistic updates.** The row changes right away. If the Provider rejects the change, the row reverts and a message appears. The message has an undo or retry action reachable with the keyboard.
6. **Single-key shortcuts never fire inside text inputs.** `Esc` leaves an input. `⌘Enter` submits a form.
7. **Shortcuts are the same in every View.** A key never does different things in different Views.

## Shortcut map (v1)

Built so far: `⌘K`, `?`, `/`, `c`, `f`, `v`, `g i`, `g u`, `g t`, `g s`, `g c`, `g m`, `j`/`k`, `h`/`l`, `Enter`, `Esc`, `s`, `m`, `t`, `o`, `z`, `Space` on the Sources page, and `⌥↑`/`⌥↓` and `⇧T` in Today. `⌘C` and `r` are not built yet.

### Global

| Keys  | Does                                                              |
| ----- | ----------------------------------------------------------------- |
| `⌘K`  | Command palette                                                   |
| `/`   | Search Issues                                                     |
| `c`   | Create Issue                                                      |
| `?`   | Shortcut help                                                     |
| `g i` | Go to My Issues                                                   |
| `g u` | Go to Unassigned                                                  |
| `g t` | Go to Today                                                       |
| `g s` | Go to Sources (follow or unfollow)                                |
| `g c` | Go to Connections                                                 |
| `g m` | Go to MCP (Access Tokens)                                         |
| `f`   | Filter by Status Category, Status, Priority, Connection or Source |
| `v`   | Switch between List and Board                                     |

### On the focused Issue

| Keys                 | Does                                             |
| -------------------- | ------------------------------------------------ |
| `j` / `k`, `↓` / `↑` | Move focus                                       |
| `h` / `l`, `←` / `→` | Move focus to the next column (Board only)       |
| `Enter`              | Open the detail panel (description and Comments) |
| `Esc`                | Close the panel or menu                          |
| `s`                  | Change Status                                    |
| `m`                  | Write a Comment (`⌘Enter` sends it)              |
| `t`                  | Add to or remove from today's Day Plan           |
| `o`                  | Open in Provider (new tab)                       |
| `z`                  | Undo or retry the last Status change             |
| `⌘C`                 | Copy the Issue link                              |
| `r`                  | Refresh this Issue from its Provider             |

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

Today is always a List in the Day Plan's own order, so `f`, `/` and `v` do nothing there. Away from a Mac, `⌥` is `Alt`.

### With the pointer

Right-click an Issue, or press and hold it on a touch screen, to open its menu. The menu focuses the Issue and lists the Actions on it, each with its key: open details, change Status, write a Comment, add to or remove from Today, move up or down (in Today), and open in its Provider. The detail panel has buttons for adding to Today, changing Status and opening in the Provider. Each does what its key does, so the keys are learned from the menu as from the palette.

Rest the mouse on an Issue for a moment to see a preview card: its whole title, Status, priority, owner, due date and the start of its description. The description is read from the Provider, so the card waits until the pointer rests. Buttons and links whose shortcut isn't shown, such as the sidebar's Views, show it in a tooltip. A touch never opens either.

### Display and filters

The command palette also holds every display choice: "Show as List", "Show as Board", "Group by …", "Turn off grouping", "Order by …", "Filter" and "Clear filters". The Group and Order pickers in the header open with `Enter` or `Space`, like a menu.

In the filter menu, `Enter` turns a value on or off and keeps the menu open, so several values can be picked in a row. `Esc` closes it.

## Open questions

- Should "assign to me" be `a`? It is outside v1 scope, but reserve the key now.
- Bulk actions with `x` to select several Issues: reserve the key, decide later.
