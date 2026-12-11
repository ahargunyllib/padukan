-- An Issue that mentions the Identity stays in scope and can need a reply
-- (ADR 0014).
ALTER TABLE issue ADD COLUMN mentioned INTEGER NOT NULL DEFAULT 0;
