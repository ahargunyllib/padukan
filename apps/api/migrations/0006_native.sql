-- The Native tracker's Issues. The Native Provider owns them, as Linear owns
-- a Linear issue; `issue` holds Padukan's copy, which sync writes like any
-- other Provider's.
CREATE TABLE native_issue (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users (id),
  -- Shown as the key, such as P-12. Counts up per User.
  number      INTEGER NOT NULL,
  title       TEXT NOT NULL,
  notes       TEXT,
  done        INTEGER NOT NULL DEFAULT 0,
  -- Assigned to the User's Identity, or to nobody. There is no one else.
  assigned    INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  UNIQUE (user_id, number)
);
CREATE INDEX native_issue_updated ON native_issue (user_id, updated_at);

CREATE TABLE native_comment (
  id               TEXT PRIMARY KEY,
  native_issue_id  TEXT NOT NULL REFERENCES native_issue (id) ON DELETE CASCADE,
  body             TEXT NOT NULL,
  created_at       TEXT NOT NULL
);
CREATE INDEX native_comment_issue ON native_comment (native_issue_id, created_at);

-- Every User has one Native Connection, with no Credential, and one Source,
-- the "Personal" list. Sign-in makes them for new Users; these make them for
-- the Users who exist already. The ids are random UUIDs.
INSERT INTO connection (id, user_id, credential_id, provider, external_account_id,
  label, display_name, identity_external_id, identity_name, created_at, updated_at)
SELECT
  lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4'
    || substr(lower(hex(randomblob(2))), 2) || '-'
    || substr('89ab', 1 + (abs(random()) % 4), 1)
    || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))),
  id, NULL, 'native', id, 'Personal', 'Padukan', id, name,
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM users
WHERE true
ON CONFLICT (user_id, provider, external_account_id) DO NOTHING;

INSERT INTO source (id, connection_id, external_id, kind, name, key, followed)
SELECT
  lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4'
    || substr(lower(hex(randomblob(2))), 2) || '-'
    || substr('89ab', 1 + (abs(random()) % 4), 1)
    || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))),
  id, 'personal', 'list', 'Personal', 'P', 1
FROM connection
WHERE provider = 'native'
ON CONFLICT (connection_id, external_id) DO NOTHING;
