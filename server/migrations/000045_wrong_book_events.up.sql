ALTER TABLE wrong_book
    ADD COLUMN event_at DATETIME(3) NULL,
    ADD COLUMN source_key VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NULL,
    ADD COLUMN source_title VARCHAR(100) CHARACTER SET utf8mb4 NULL;

-- Old rows only identify the first collection time, not the last writer.
UPDATE wrong_book SET event_at=created_at;
