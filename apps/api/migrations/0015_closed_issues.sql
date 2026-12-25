-- Sync now reads Done and Canceled Issues from the last 90 days. A
-- Connection that synced before read only the ones that closed after it
-- connected, so its cursor goes back 90 days, and the next polls read the
-- rest. A cursor already older stays. The format matches
-- DateTime.formatIso, so the strings compare in time order.
UPDATE connection
SET sync_cursor = json_object(
  'since', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-90 days')
)
WHERE sync_cursor IS NOT NULL
  AND json_extract(sync_cursor, '$.since')
    > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-90 days');
