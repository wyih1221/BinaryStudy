ALTER TABLE study_paper
    MODIFY COLUMN class_id BIGINT NULL,
    MODIFY COLUMN kind ENUM('homework','exam','mock') NOT NULL,
    ADD COLUMN owner_id BIGINT NULL,
    ADD KEY ix_study_paper_owner (owner_id,id),
    ADD CONSTRAINT fk_study_paper_owner FOREIGN KEY (owner_id) REFERENCES `user`(id),
    ADD CONSTRAINT chk_study_paper_scope CHECK (
        (kind='mock' AND owner_id IS NOT NULL AND class_id IS NULL) OR
        (kind IN ('homework','exam') AND class_id IS NOT NULL AND owner_id IS NULL)
    );
