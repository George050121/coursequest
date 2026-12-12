-- Apply once to an existing database before deploying the saved-revisit schema.
-- A review from before this change has no citations; the API then sends an empty list.
ALTER TABLE reviews ADD COLUMN revisit JSON NULL;
