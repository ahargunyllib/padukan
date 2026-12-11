-- When sync last saw the Issue's Status change. A Todo or In Progress
-- Issue whose Status hasn't changed for 14 days is stale. Padukan's own
-- data, never written to a Provider. See ADR 0016.
ALTER TABLE issue ADD COLUMN status_changed_at TEXT;

-- Issues that exist already count from the day this migration runs. The
-- format matches DateTime.formatIso, so the strings compare in time order.
UPDATE issue SET status_changed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');
