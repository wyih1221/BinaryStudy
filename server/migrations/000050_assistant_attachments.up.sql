ALTER TABLE assistant_message MODIFY content MEDIUMTEXT NOT NULL;

-- Each upload creates an immutable version. Offsets count Unicode code points.
CREATE TABLE assistant_attachment (
    id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    owner_id BIGINT NOT NULL,
    title VARCHAR(200) NOT NULL,
    body MEDIUMTEXT NOT NULL,
    chars INT UNSIGNED NOT NULL,
    status ENUM('ready') NOT NULL,
    created_at DATETIME(3) NOT NULL,
    KEY ix_attachment_owner (owner_id, created_at),
    CONSTRAINT fk_attachment_owner FOREIGN KEY (owner_id) REFERENCES `user` (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE assistant_message_attachment (
    message_id BIGINT NOT NULL,
    attachment_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    PRIMARY KEY (message_id, attachment_id),
    CONSTRAINT fk_attachment_message FOREIGN KEY (message_id) REFERENCES assistant_message (id) ON DELETE CASCADE,
    CONSTRAINT fk_message_attachment FOREIGN KEY (attachment_id) REFERENCES assistant_attachment (id) ON DELETE CASCADE
) ENGINE=InnoDB;
