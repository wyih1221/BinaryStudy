CREATE TABLE assistant_turn (
    conversation_id BIGINT NOT NULL,
    turn_id VARBINARY(128) NOT NULL,
    state ENUM('running','stopped','saved') NOT NULL,
    receipts TEXT NULL,
    PRIMARY KEY (conversation_id, turn_id),
    CONSTRAINT fk_assistant_turn_conversation FOREIGN KEY (conversation_id)
        REFERENCES assistant_conversation (id) ON DELETE CASCADE
) ENGINE=InnoDB;

INSERT INTO assistant_turn (conversation_id, turn_id, state)
SELECT DISTINCT conversation_id, CAST(JSON_UNQUOTE(JSON_EXTRACT(meta, '$.turnId')) AS BINARY), 'saved'
FROM assistant_message
WHERE role = 'assistant' AND OCTET_LENGTH(JSON_UNQUOTE(JSON_EXTRACT(meta, '$.turnId'))) BETWEEN 1 AND 128;
