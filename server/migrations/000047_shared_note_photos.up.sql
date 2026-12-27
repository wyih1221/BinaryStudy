ALTER TABLE diary_photo
    ADD COLUMN resource_id BIGINT NULL,
    ADD CONSTRAINT fk_diary_photo_resource FOREIGN KEY (resource_id)
        REFERENCES study_class_resource(id) ON DELETE CASCADE;
