CREATE TABLE course_schedule (
    owner_id BIGINT NOT NULL PRIMARY KEY,
    revision INT UNSIGNED NOT NULL DEFAULT 1,
    content JSON NOT NULL,
    CONSTRAINT fk_course_schedule_owner FOREIGN KEY (owner_id) REFERENCES `user` (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
