ALTER TABLE user_setting ADD COLUMN auto_expand_analysis BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE practice_answer_draft (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    attempt_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    question_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    submission_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    chosen CHAR(1) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    created_at DATETIME(3) NOT NULL,
    UNIQUE KEY uq_practice_draft_submission (user_id, submission_id),
    KEY ix_practice_draft_latest (attempt_id, question_id, id),
    FOREIGN KEY (attempt_id) REFERENCES practice_attempt (id) ON DELETE CASCADE,
    FOREIGN KEY (question_id) REFERENCES practice_question (id)
) ENGINE=InnoDB;
