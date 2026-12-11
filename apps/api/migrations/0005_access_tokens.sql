-- Access Tokens: secrets that let an MCP client act as a User. Only the
-- SHA-256 of a secret is kept, so a secret is shown once, when it is made.
CREATE TABLE access_token (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users (id),
  name          TEXT NOT NULL,
  token_hash    TEXT NOT NULL UNIQUE,
  created_at    TEXT NOT NULL,
  -- Updated at most once an hour, to keep D1 writes low.
  last_used_at  TEXT
);
CREATE INDEX access_token_user_id ON access_token (user_id);
