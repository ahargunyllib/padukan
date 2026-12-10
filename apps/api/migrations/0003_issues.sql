-- Padukan's copy of each Issue it syncs. The Provider owns the truth.
CREATE TABLE issue (
  id                    TEXT PRIMARY KEY,
  connection_id         TEXT NOT NULL REFERENCES connection (id) ON DELETE CASCADE,
  source_id             TEXT NOT NULL REFERENCES source (id) ON DELETE CASCADE,
  external_id           TEXT NOT NULL,
  key                   TEXT NOT NULL,
  title                 TEXT NOT NULL,
  url                   TEXT NOT NULL,
  status_external_id    TEXT NOT NULL,
  status_name           TEXT NOT NULL,
  status_category       TEXT NOT NULL,
  status_position       REAL NOT NULL,
  assignee_external_id  TEXT,
  assigned_to_me        INTEGER NOT NULL,
  priority              REAL,
  due_on                TEXT,
  external_updated_at   TEXT NOT NULL,
  synced_at             TEXT NOT NULL,
  removed               INTEGER NOT NULL DEFAULT 0,
  UNIQUE (connection_id, external_id)
);
CREATE INDEX issue_mine ON issue (assigned_to_me, status_category);
CREATE INDEX issue_source ON issue (source_id, status_category);
