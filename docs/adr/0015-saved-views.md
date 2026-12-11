# Saved Views keep a filtered View per User

**Status:** accepted (the owner chose each option on 2026-12-11)

A **Saved View** is a named View the User made from a built-in one. It keeps three things: its base View (My Issues, Unassigned or one Source), its Filter and its search. It lives in D1, per User, so it is the same in every browser. The Display stays per browser, as it was.

- **What it saves.** Only My Issues, Unassigned and a Source's View can be saved, and only with a Filter or a search to keep. Today, Needs reply and Snoozed have no Filter, so they have nothing to save. A Saved View doesn't keep its Display: it shows in the Display the browser already uses.
- **How it opens.** A Saved View is a link to its base View's URL with its Filter and search in the query. It has no route of its own. The sidebar marks it as current when the URL matches it exactly.
- **Where it shows.** The sidebar lists the Saved Views under "Saved Views", oldest first. The palette has "Go to <name>" for each one, "Save View…" in a View with a Filter or a search, and "Delete Saved View…". A "Save View" button sits beside "Clear filters". Saving acts on the View, not on an Issue, so it has no key and no entry in the Issue's right-click menu.
- **Limits.** A User keeps at most 30 Saved Views. A name has 1 to 40 characters and needn't be unique. A Saved View of a Source goes when the Source goes: unfollowing keeps it, disconnecting the Connection deletes it.
- **No rename or edit.** To change a Saved View, save the View again under a new name and delete the old one.

**Revisit when:** a User wants a Saved View to keep its Display, wants to share one, or wants to reorder the sidebar.

## Considered Options

- **Per browser, in localStorage.** No Worker change, but a Saved View made on the laptop wouldn't show on the phone. The owner chose D1.
- **Save the Display too.** The Display is per browser on purpose, so the owner kept it out of the Saved View.
- **Bookmarks only.** Filters already live in the URL, so a browser bookmark works today. It doesn't show in the sidebar or the palette.

## Consequences

- Migration `0010` adds `saved_view`. `ON DELETE CASCADE` on `source_id` deletes a Source's Saved Views with its Source.
- The Worker gains `GET /api/saved-views`, `POST /api/saved-views` and `DELETE /api/saved-views/:id`. Each is one or two D1 queries, well inside the 10 ms CPU limit.
- MCP doesn't list Saved Views. An agent filters with `list_issues` directly.
