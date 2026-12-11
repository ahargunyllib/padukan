-- A Day Plan: the Issues a User commits to for one calendar date, in order.
-- It is Padukan's own data and is never written back to a Provider.
CREATE TABLE day_plan_entry (
  user_id    TEXT NOT NULL REFERENCES users (id),
  -- YYYY-MM-DD in the User's timezone, as the browser sees it.
  plan_date  TEXT NOT NULL,
  issue_id   TEXT NOT NULL REFERENCES issue (id) ON DELETE CASCADE,
  position   INTEGER NOT NULL,
  PRIMARY KEY (user_id, plan_date, issue_id)
);
