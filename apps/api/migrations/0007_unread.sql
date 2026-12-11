-- Read state: whether the User has seen what sync last saw change in an
-- Issue. Padukan's own data, never written to a Provider. See ADR 0012.
-- Issues that exist already start read.
ALTER TABLE issue ADD COLUMN unread INTEGER NOT NULL DEFAULT 0;

-- When sync last saw someone else change the Issue: its Status, its
-- assignee or a new Comment.
ALTER TABLE issue ADD COLUMN changed_at TEXT;

-- The newest Comment Padukan has seen: when, and whether the Identity
-- wrote it. Its text is never stored.
ALTER TABLE issue ADD COLUMN last_comment_at TEXT;
ALTER TABLE issue ADD COLUMN last_comment_mine INTEGER NOT NULL DEFAULT 0;
