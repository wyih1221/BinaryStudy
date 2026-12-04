ALTER TABLE user_setting
    ADD COLUMN practice_round_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL;

ALTER TABLE answer_record
    ADD COLUMN practice_round_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
    ADD KEY ix_practice_round_latest (user_id, practice_round_id, question_id, id);
