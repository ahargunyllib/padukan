# The Native tracker is just another Provider

Padukan's own tracker implements the same Provider interface as Linear and Jira, backed by D1, through an automatic per-user Connection. Views, Actions, the Day Plan and the keyboard model then need no special cases for "our own" Issues. The cost is that the Native tracker is limited to what the Provider interface can express, which suits a tracker that is meant to stay minimal.

**Revisit when:** the Native tracker needs a feature the Provider interface cannot express without special cases.

## Considered Options

- **A separate to-do feature with its own tables and UI.** Rejected: it would split every View and Action into two code paths.
