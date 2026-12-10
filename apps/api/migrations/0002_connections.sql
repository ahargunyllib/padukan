-- One OAuth grant. It may back several Connections (Jira sites, GitHub
-- installations), so its tokens live here and not on the Connection.
CREATE TABLE credential (
  id                 TEXT PRIMARY KEY,
  user_id            TEXT NOT NULL REFERENCES users (id),
  provider           TEXT NOT NULL,
  access_token_enc   TEXT NOT NULL,
  refresh_token_enc  TEXT,
  token_expires_at   TEXT,
  -- Bumped on every token write; refresh uses it for compare-and-swap.
  token_version      INTEGER NOT NULL DEFAULT 0,
  status             TEXT NOT NULL DEFAULT 'active',
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
);
CREATE INDEX credential_user_id ON credential (user_id);

CREATE TABLE connection (
  id                    TEXT PRIMARY KEY,
  user_id               TEXT NOT NULL REFERENCES users (id),
  credential_id         TEXT REFERENCES credential (id),
  provider              TEXT NOT NULL,
  external_account_id   TEXT NOT NULL,
  label                 TEXT NOT NULL,
  display_name          TEXT NOT NULL,
  identity_external_id  TEXT NOT NULL,
  identity_name         TEXT NOT NULL,
  last_synced_at        TEXT,
  sync_cursor           TEXT,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL,
  UNIQUE (user_id, provider, external_account_id)
);
CREATE INDEX connection_credential_id ON connection (credential_id);

CREATE TABLE source (
  id             TEXT PRIMARY KEY,
  connection_id  TEXT NOT NULL REFERENCES connection (id) ON DELETE CASCADE,
  external_id    TEXT NOT NULL,
  kind           TEXT NOT NULL,
  name           TEXT NOT NULL,
  key            TEXT,
  followed       INTEGER NOT NULL DEFAULT 0,
  UNIQUE (connection_id, external_id)
);
