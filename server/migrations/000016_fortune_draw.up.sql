CREATE TABLE fortune_draw (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    owner_id BIGINT NOT NULL,
    subject VARCHAR(40) NOT NULL DEFAULT '',
    wish VARCHAR(120) NOT NULL,
    lot_no TINYINT UNSIGNED NOT NULL,
    lot_level VARCHAR(16) NOT NULL,
    lot_title VARCHAR(40) NOT NULL,
    drawn_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    KEY ix_fortune_draw_owner_drawn (owner_id, drawn_at DESC, id DESC),
    KEY ix_fortune_draw_owner_level (owner_id, lot_level, drawn_at DESC),
    CONSTRAINT fk_fortune_draw_owner FOREIGN KEY (owner_id) REFERENCES `user` (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
