CREATE TABLE mind_map (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    owner_id BIGINT NULL,
    is_official TINYINT(1) NOT NULL DEFAULT 0,
    official_key VARCHAR(64) NULL,
    subject VARCHAR(40) NOT NULL DEFAULT '自定义',
    chapter VARCHAR(64) NOT NULL DEFAULT '',
    title VARCHAR(100) NOT NULL,
    sort_order INT NOT NULL DEFAULT 0,
    data LONGTEXT NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    UNIQUE KEY uk_mind_map_official_key (official_key),
    KEY ix_mind_map_owner_updated (owner_id, updated_at DESC, id DESC),
    KEY ix_mind_map_official_sort (is_official, sort_order, id),
    CONSTRAINT fk_mind_map_owner FOREIGN KEY (owner_id) REFERENCES `user` (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
