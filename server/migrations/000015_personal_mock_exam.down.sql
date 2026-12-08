-- The previous schema cannot represent personal papers. This ALTER fails while they exist.
SET @mock_previous_fk_checks = @@SESSION.foreign_key_checks;
SET @mock_previous_sql_mode = @@SESSION.sql_mode;
SET SESSION foreign_key_checks = 0;
SET SESSION sql_mode = CONCAT_WS(',', NULLIF(@mock_previous_sql_mode, ''), 'STRICT_ALL_TABLES');

ALTER TABLE study_paper
    DROP CHECK chk_study_paper_scope,
    MODIFY COLUMN class_id BIGINT NOT NULL,
    MODIFY COLUMN kind ENUM('homework','exam') NOT NULL,
    DROP FOREIGN KEY fk_study_paper_owner,
    DROP KEY ix_study_paper_owner,
    DROP COLUMN owner_id;

SET SESSION sql_mode = @mock_previous_sql_mode;
SET SESSION foreign_key_checks = @mock_previous_fk_checks;
