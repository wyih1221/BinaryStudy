CREATE TABLE assistant_conversation (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    owner_id BIGINT NOT NULL,
    title VARCHAR(60) NOT NULL,
    revision BIGINT NOT NULL DEFAULT 0,
    updated_at DATETIME(3) NOT NULL,
    KEY ix_assistant_conversation_owner (owner_id, updated_at, id),
    CONSTRAINT fk_assistant_conversation_owner FOREIGN KEY (owner_id) REFERENCES `user` (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE assistant_message (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    conversation_id BIGINT NOT NULL,
    role ENUM('user', 'assistant') NOT NULL,
    content TEXT NOT NULL,
    note_id BIGINT NULL,
    note_title VARCHAR(200) NULL,
    created_note BOOLEAN NOT NULL DEFAULT FALSE,
    KEY ix_assistant_message_conversation (conversation_id, id),
    KEY ix_assistant_message_created_note (conversation_id, created_note, id),
    CONSTRAINT fk_assistant_message_conversation FOREIGN KEY (conversation_id) REFERENCES assistant_conversation (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
