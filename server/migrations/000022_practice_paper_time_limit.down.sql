ALTER TABLE practice_attempt
    DROP KEY ix_practice_attempt_paper,
    DROP COLUMN time_limit_minutes;
ALTER TABLE practice_paper DROP COLUMN time_limit_minutes;
