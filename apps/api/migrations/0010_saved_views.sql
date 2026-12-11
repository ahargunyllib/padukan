-- Saved Views (ADR 0015): a built-in View with a Filter and a search, saved
-- under a name, per User. `filters` is the JSON of the Filter's values per
-- field. A Source View's Saved View goes with its Source.
CREATE TABLE saved_view (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users (id),
  name        TEXT NOT NULL,
  base        TEXT NOT NULL,
  source_id   TEXT REFERENCES source (id) ON DELETE CASCADE,
  filters     TEXT NOT NULL,
  search      TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL
);
CREATE INDEX saved_view_user_id ON saved_view (user_id);
