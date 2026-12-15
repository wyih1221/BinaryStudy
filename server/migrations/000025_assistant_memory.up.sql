ALTER TABLE user_setting
    ADD agents_md TEXT NULL,
    ADD memory_md MEDIUMTEXT NULL,
    ADD auto_memory BOOLEAN NOT NULL DEFAULT TRUE,
    ADD memory_revision BIGINT NOT NULL DEFAULT 0;

ALTER TABLE assistant_conversation
    ADD context_summary TEXT NULL,
    ADD summary_through BIGINT NOT NULL DEFAULT 0;
