-- Apply once to an existing MySQL database, after deploying this schema change.
-- MySQL's plain DATETIME is DATETIME(0): it rounds a stored timestamp to the whole second, so two
-- rows written in the same second tie on created_at. DATETIME(6) keeps microseconds.
ALTER TABLE users       MODIFY created_at   DATETIME(6) NOT NULL;
ALTER TABLE courses     MODIFY created_at   DATETIME(6) NOT NULL;
ALTER TABLE enrollments MODIFY joined_at    DATETIME(6) NOT NULL;
ALTER TABLE materials   MODIFY uploaded_at  DATETIME(6) NOT NULL;
ALTER TABLE attempts    MODIFY created_at   DATETIME(6) NOT NULL;
ALTER TABLE attempts    MODIFY submitted_at DATETIME(6) NULL;
ALTER TABLE reviews     MODIFY created_at   DATETIME(6) NOT NULL;
ALTER TABLE overrides   MODIFY created_at   DATETIME(6) NOT NULL;
ALTER TABLE flags       MODIFY created_at   DATETIME(6) NOT NULL;
