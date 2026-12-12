CREATE TABLE practice_paper (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    title VARCHAR(100) NOT NULL,
    question_ids JSON NOT NULL,
    KEY ix_practice_paper_user (user_id, id),
    FOREIGN KEY (user_id) REFERENCES `user` (id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE practice_attempt (
    id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
    user_id BIGINT NOT NULL,
    paper_key VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    paper_title VARCHAR(100) NOT NULL,
    question_ids JSON NOT NULL,
    position INT UNSIGNED NOT NULL DEFAULT 0,
    started_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    submitted_at DATETIME(3) NULL,
    active_paper_key VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin
        GENERATED ALWAYS AS (IF(submitted_at IS NULL, paper_key, NULL)) STORED,
    UNIQUE KEY uq_practice_attempt_active (user_id, active_paper_key),
    KEY ix_practice_attempt_history (user_id, started_at, id),
    FOREIGN KEY (user_id) REFERENCES `user` (id) ON DELETE CASCADE
) ENGINE=InnoDB;
