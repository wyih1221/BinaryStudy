CREATE TABLE practice_question (
    id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
    choices JSON NOT NULL,
    answer CHAR(1) CHARACTER SET ascii COLLATE ascii_bin NOT NULL
) ENGINE=InnoDB;

INSERT INTO practice_question (id, choices, answer) VALUES
    ('ds-tree-200', '["A","B","C","D"]', 'C'),
    ('ds-graph-7', '["A","B","C","D"]', 'B'),
    ('co-comp-8bit', '["A","B","C","D"]', 'B'),
    ('co-cache-16', '["A","B","C","D"]', 'B'),
    ('os-schedule-hunger', '["A","B","C","D"]', 'B'),
    ('cn-tcp-seq', '["A","B","C","D"]', 'B'),
    ('ds-quicksort-worst', '["A","B","C","D"]', 'C'),
    ('cn-subnet-26', '["A","B","C","D"]', 'C');

CREATE TABLE answer_record (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    question_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    submission_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    chosen CHAR(1) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    is_correct BOOLEAN NOT NULL,
    created_at DATETIME(3) NOT NULL,
    UNIQUE KEY uq_practice_submission (user_id, submission_id),
    KEY ix_practice_latest (user_id, question_id, id),
    FOREIGN KEY (user_id) REFERENCES `user` (id) ON DELETE CASCADE,
    FOREIGN KEY (question_id) REFERENCES practice_question (id)
) ENGINE=InnoDB;

CREATE TABLE wrong_book (
    user_id BIGINT NOT NULL,
    question_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    chosen CHAR(1) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    created_at DATETIME(3) NOT NULL,
    PRIMARY KEY (user_id, question_id),
    FOREIGN KEY (user_id) REFERENCES `user` (id) ON DELETE CASCADE,
    FOREIGN KEY (question_id) REFERENCES practice_question (id)
) ENGINE=InnoDB;

CREATE TABLE favorite (
    user_id BIGINT NOT NULL,
    question_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (user_id, question_id),
    FOREIGN KEY (user_id) REFERENCES `user` (id) ON DELETE CASCADE,
    FOREIGN KEY (question_id) REFERENCES practice_question (id)
) ENGINE=InnoDB;
