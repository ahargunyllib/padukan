# A Status change on a Selection offers only the Statuses every Issue shares

**Status:** accepted

`s` on a **Selection** loads each selected Issue's Statuses from its Provider and offers only the ones every Issue has: the same name (in any case) in the same Status Category. Each Issue then moves to its own Provider's Status of that name. When the Issues share nothing, such as a Linear Issue and a GitHub Issue, the menu says so and asks for a Selection from one Source. Padukan never guesses a Status, so the Provider stays the source of truth ([ADR 0002](./0002-provider-is-source-of-truth.md)).

Each Issue's Statuses are their own request, cached for 5 minutes and shared with the one-Issue menu, and each change is its own request. No request grows with the size of the Selection, so each stays inside the Free plan's limits.

**Revisit when:** people often select Issues from Providers whose Statuses share no names, and ask to move them together anyway.

## Considered Options

- **Only within one Source.** Simpler, but it refuses two Linear teams that both have "Done", which share a workflow in practice.
- **By Status Category.** Pick "Done", and each Issue moves to its Provider's first Done Status. Rejected: it guesses, which is what [ADR 0002](./0002-provider-is-source-of-truth.md) rules out. A Jira project with "Done" and "Won't Do" would get whichever comes first.
