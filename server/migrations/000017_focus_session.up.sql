CREATE TABLE focus_session (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    owner_id BIGINT NOT NULL,
    label VARCHAR(60) NOT NULL DEFAULT '',
    planned_minutes SMALLINT UNSIGNED NOT NULL,
    actual_seconds INT UNSIGNED NOT NULL,
    status ENUM('completed', 'stopped') NOT NULL DEFAULT 'completed',
    started_at DATETIME(3) NOT NULL,
    finished_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    KEY ix_focus_session_owner_finished (owner_id, finished_at DESC, id DESC),
    CONSTRAINT fk_focus_session_owner FOREIGN KEY (owner_id) REFERENCES `user` (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
