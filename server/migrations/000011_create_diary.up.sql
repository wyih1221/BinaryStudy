CREATE TABLE diary_entry (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    owner_id BIGINT NOT NULL,
    title VARCHAR(200) NOT NULL DEFAULT '',
    body MEDIUMTEXT NOT NULL,
    entry_date DATE NOT NULL,
    paper VARCHAR(16) NOT NULL DEFAULT 'cream',
    paper_color CHAR(7) NULL,
    mood VARCHAR(40) NOT NULL DEFAULT '',
    tags JSON NOT NULL,
    photos JSON NOT NULL,
    deleted_at DATETIME(3) NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    KEY ix_diary_entry_owner (owner_id, deleted_at, entry_date),
    CONSTRAINT fk_diary_entry_owner FOREIGN KEY (owner_id) REFERENCES `user` (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE diary_photo (
    id VARCHAR(40) NOT NULL PRIMARY KEY,
    owner_id BIGINT NOT NULL,
    content_type VARCHAR(64) NOT NULL,
    bytes MEDIUMBLOB NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    KEY ix_diary_photo_owner (owner_id),
    CONSTRAINT fk_diary_photo_owner FOREIGN KEY (owner_id) REFERENCES `user` (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
