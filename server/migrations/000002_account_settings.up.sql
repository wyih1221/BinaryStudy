ALTER TABLE `user` ADD COLUMN session_version BIGINT NOT NULL DEFAULT 0;

CREATE TABLE user_setting (
    user_id BIGINT NOT NULL PRIMARY KEY,
    theme ENUM('system', 'light', 'dark') NOT NULL DEFAULT 'system',
    assistant_name VARCHAR(24) NOT NULL DEFAULT '',
    wrongbook_auto BOOLEAN NOT NULL DEFAULT TRUE,
    stats_public BOOLEAN NOT NULL DEFAULT TRUE,
    rank_opt_in BOOLEAN NOT NULL DEFAULT TRUE,
    ai_key_enc VARBINARY(1052) NULL,
    FOREIGN KEY (user_id) REFERENCES `user` (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
