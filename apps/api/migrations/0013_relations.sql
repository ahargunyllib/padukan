-- What blocks an Issue and how far its sub-issues are, read-only from the
-- Provider. See ADR 0018. Existing Issues start with none, until sync reads
-- them again.
ALTER TABLE issue ADD COLUMN blocked_by INTEGER NOT NULL DEFAULT 0;

-- Its sub-issues: how many are closed, of how many. Both NULL when it has
-- none.
ALTER TABLE issue ADD COLUMN sub_issues_closed INTEGER;
ALTER TABLE issue ADD COLUMN sub_issues_total INTEGER;
