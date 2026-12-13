ALTER TABLE practice_paper ADD COLUMN time_limit_minutes SMALLINT UNSIGNED NULL;
ALTER TABLE practice_attempt
    ADD COLUMN time_limit_minutes SMALLINT UNSIGNED NULL,
    ADD KEY ix_practice_attempt_paper (user_id, paper_key);
