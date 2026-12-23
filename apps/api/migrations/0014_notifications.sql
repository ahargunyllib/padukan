-- Notifications (ADR 0019). A Device is one browser's push subscription:
-- the push service's endpoint and the keys that encrypt each message for
-- it. One endpoint belongs to one User.
CREATE TABLE push_device (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users (id),
  endpoint    TEXT NOT NULL UNIQUE,
  p256dh      TEXT NOT NULL,
  auth        TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX push_device_user_id ON push_device (user_id);

-- Which reasons the User wants Notifications for. A User without a row has
-- the defaults: all but every change.
CREATE TABLE notification_setting (
  user_id       TEXT PRIMARY KEY REFERENCES users (id),
  needs_reply   INTEGER NOT NULL DEFAULT 1,
  assigned      INTEGER NOT NULL DEFAULT 1,
  snooze_ended  INTEGER NOT NULL DEFAULT 1,
  changed       INTEGER NOT NULL DEFAULT 0
);

-- When the cron last tried to sync the Connection, even if the sync failed,
-- so one failing Connection doesn't keep the cron from the others.
ALTER TABLE connection ADD COLUMN background_sync_at TEXT;
