# Show Done and Canceled Issues, and sync them back 90 days

**Status:** accepted (the owner asked for it on 2026-12-25)

A View lists open Issues. Until now it never showed Done or Canceled ones, and sync read them only when they closed after the Connection connected. A finished Issue could only open in its Provider, so a finished Native Issue had nowhere to open at all.

- **What a View shows.** The Status Category filter offers Done and Canceled in every View that filters. A View with neither on lists open Issues, as before. With one on, it lists those Issues, and with Todo on too, both.
- **What the Worker sends.** `GET /api/issues` adds the View's Done and Canceled Issues only with `closed=true`, after the open ones. It sends the 100 most recently updated (`CLOSED_LIMIT`), so the response stays small however many Issues a Source has closed. Until a filter asks, the filter menu shows Done and Canceled without a count.
- **The palette.** A Done or Canceled Issue opens in its Source's View, filtered on its Status Category, with its detail panel open. It no longer opens in its Provider.
- **What sync reads.** The first pull still reads open Issues only, so a large Source fills in fast. When it ends, the cursor goes back 90 days (`CLOSED_WINDOW`), and the next polls read every Issue updated since, closed ones too. Migration `0015` moves every existing Connection's cursor back the same way.
- **Unread.** An Issue that comes into scope already Done or Canceled is stored read, and no Notification tells of it. An open Issue that someone moves to Done is still marked unread.

**Revisit when:**

- A User wants a finished Issue older than 90 days, or older than the 100 a View lists.
- D1 storage or the daily write budget gets tight: every closed Issue stays in `issue`.

## Considered Options

- **Open a finished Issue in the detail panel only.** It fixes Native Issues, but a View still never lists what was done.
- **Pull all closed history.** A busy repository has thousands of closed Issues. That costs a D1 write each, up to a fifth of the Free plan's daily writes for one large Source, and the open Issues would wait behind them.
- **Send closed Issues with every list.** Every poll would carry them, in Views that don't show them.

## Consequences

- The 90 days and the 100 Issues are defaults chosen with this change. They are constants in `sync.ts` and `store.ts`.
- Re-reading 90 days costs a few more polls after a first pull or a follow. Unchanged open Issues come back but get no write.
- An Issue assigned to the User that was created and closed between two polls no longer marks itself unread or notifies.
