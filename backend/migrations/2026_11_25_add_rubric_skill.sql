-- Apply once to an existing database before deploying the rubric-skill schema.
-- Existing mission_id values are retained; there is no one-to-one mission-to-skill conversion.
ALTER TABLE skills ADD COLUMN rubric_skill VARCHAR(100) NULL;
