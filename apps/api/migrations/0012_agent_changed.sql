-- An Issue an agent changed through MCP: its Status, its assignee or a
-- Comment. It is unread too, and reading it clears both. Padukan's own
-- data, never written to a Provider. See ADR 0017.
ALTER TABLE issue ADD COLUMN agent_changed INTEGER NOT NULL DEFAULT 0;
