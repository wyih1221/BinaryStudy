CREATE TABLE assistant_practice_coach (
    paper_id BIGINT NOT NULL PRIMARY KEY,
    subject VARCHAR(32) NOT NULL,
    chapter VARCHAR(100) NOT NULL,
    baseline_question_ids JSON NOT NULL,
    missed_count INT UNSIGNED NOT NULL,
    attempted_count INT UNSIGNED NOT NULL,
    FOREIGN KEY (paper_id) REFERENCES practice_paper (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
