ALTER TABLE user_setting ADD COLUMN practice_grading_model VARCHAR(64) NOT NULL DEFAULT '';

CREATE TABLE practice_written_answer (
    attempt_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    question_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    parts JSON NOT NULL,
    grade JSON NULL,
    grading_until DATETIME(3) NULL,
    PRIMARY KEY (attempt_id, question_id),
    FOREIGN KEY (attempt_id) REFERENCES practice_attempt (id) ON DELETE CASCADE
) ENGINE=InnoDB;
