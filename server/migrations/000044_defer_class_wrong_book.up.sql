ALTER TABLE study_submission
    ADD COLUMN wrong_book_pending BOOLEAN NOT NULL DEFAULT FALSE,
    ADD INDEX ix_submission_pending (wrong_book_pending, user_id, paper_id);
