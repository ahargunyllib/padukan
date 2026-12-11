---
"api": minor
---

Search Issues from the command palette. Press `⌘K` (`Ctrl K` away from a Mac) and type at least two letters: under the matching commands, the palette lists Issues from every Connection that hold every word you typed in their title or key, open ones first, with each Issue's Status and Source. Pick an open Issue to open it with its detail panel: in the View you are in when that View holds it, clearing filters and search that hide it, and in its Source's View otherwise. A Done or Canceled Issue opens in its Provider. The palette now groups its commands under Focused Issue, View, Go to and General, and offers only the ones that work on the current page. "Group by…", "Order by…" and the new "Go to Source…" open a page of choices inside the palette; `Backspace` goes back.

Two fixes: a change saved in the same instant as the one before it, such as assigning and unassigning an Issue within one second on GitHub, no longer leaves Padukan's copy of the Issue out of date, and Comments on a Native Issue made in the same instant keep their order.
