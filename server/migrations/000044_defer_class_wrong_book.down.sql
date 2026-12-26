ALTER TABLE study_submission
    DROP INDEX ix_submission_pending,
    DROP COLUMN wrong_book_pending;
