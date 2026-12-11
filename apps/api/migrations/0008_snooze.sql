-- A Snooze (ADR 0013): snoozed_until is an ISO instant, or NULL for
-- "until it changes". Sync clears both when someone else changes the Issue.
ALTER TABLE issue ADD COLUMN snoozed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE issue ADD COLUMN snoozed_until TEXT;
