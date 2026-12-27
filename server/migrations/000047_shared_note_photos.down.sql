ALTER TABLE diary_photo
    DROP FOREIGN KEY fk_diary_photo_resource,
    DROP COLUMN resource_id;
