ALTER TABLE answer_record
    DROP KEY ix_practice_round_latest,
    DROP COLUMN practice_round_id;

ALTER TABLE user_setting DROP COLUMN practice_round_id;
