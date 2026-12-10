# The Provider is the source of truth; Actions write through

Padukan's copy of an Issue is a cache. Every Action calls the Provider first. Padukan stores only what the Provider returns, and shows the Provider's real Statuses rather than an invented common workflow. Status Categories exist only for grouping and filtering. This avoids a two-way sync engine and its conflicts, and means a user's Jira workflow rules and Linear automations keep working.

**Revisit when:** users ask to act on Issues while offline, or a Provider's write API becomes too slow for an optimistic UI.

## Considered Options

- **A unified status model that Padukan sets, mapped to each Provider** (the Akiflow done/undone style). Rejected: it loses meaning (Jira transitions, Linear's custom states) and confuses users when the mapping is wrong.
- **An offline-first local write queue with later reconciliation.** Rejected for v1: it adds a lot of complexity for little benefit in an always-online web app. The UI is optimistic and reverts on failure.
