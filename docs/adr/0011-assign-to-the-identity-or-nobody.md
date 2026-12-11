# Change the assignee to the Identity or to nobody

**Status:** accepted

Padukan can change who an Issue is assigned to, but only to the Connection's **Identity** or to nobody. `a` opens a menu with two choices: Assign to me and Unassign. The Provider interface has one method for it, `setAssignee(connection, issue, "identity" | "nobody")`, and every Provider implements it.

Padukan stores no other person in a Provider. An Issue's assignee is `identity`, `someone` or `nobody`, seen from the Identity. This decision keeps it that way.

## Considered Options

- **Any member of the Source.** A filterable picker of everyone who can be assigned, read live like the Status options. It needs a new Provider read for people, stores or shows other people's names, and makes Padukan a team tool, which the product calls a non-goal.
- **A toggle on `a`, with no menu.** Simpler, but it can't unassign an Issue that someone else owns.

## Consequences

- Like changing Status, `a` acts on the Selection when there is one ([ADR 0010](./0010-status-change-on-a-selection.md)): one pick assigns every selected Issue to the Identity, or unassigns them all, and one message reports the batch.
- An Issue taken from someone else can't be undone, because Padukan doesn't know who they were. The confirmation then offers no Undo.
- GitHub allows several assignees. Assigning the Identity keeps the others; Unassign removes them all, so "nobody" means the same thing in every Provider.
- GitHub ignores an assignee change from a User who can't push to the repository, without an error. The GitHub Provider checks the returned Issue and answers `ProviderForbidden`, so the row reverts and the User sees why.
- Moving an Issue into or out of My Issues or Unassigned is now an Action, so the web app keeps those Views in step with the change before the list comes back.
