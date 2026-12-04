CREATE TABLE custom_question (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    owner_id BIGINT NOT NULL,
    question_type ENUM('choice', 'judge', 'comprehensive') NOT NULL,
    subject VARCHAR(32) NOT NULL,
    chapter VARCHAR(100) NOT NULL,
    difficulty TINYINT UNSIGNED NOT NULL,
    stem TEXT NOT NULL,
    content JSON NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    KEY ix_custom_question_owner (owner_id, id),
    CONSTRAINT chk_custom_question_difficulty CHECK (difficulty BETWEEN 1 AND 5),
    FOREIGN KEY (owner_id) REFERENCES `user` (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
