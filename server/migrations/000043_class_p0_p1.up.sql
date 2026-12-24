ALTER TABLE study_class
  ADD COLUMN invite_code VARCHAR(12) NULL,
  ADD COLUMN auto_approve TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN archived_at DATETIME(3) NULL;

UPDATE study_class
SET invite_code = UPPER(SUBSTRING(MD5(CONCAT('bs-', id, '-', created_at)), 1, 6))
WHERE invite_code IS NULL OR invite_code = '';

ALTER TABLE study_class
  MODIFY COLUMN invite_code VARCHAR(12) NOT NULL,
  ADD UNIQUE KEY uq_study_class_invite_code (invite_code);

ALTER TABLE study_submission
  ADD COLUMN feedbacks JSON NULL,
  ADD COLUMN returned_at DATETIME(3) NULL,
  ADD COLUMN return_reason VARCHAR(300) NOT NULL DEFAULT '';

CREATE TABLE study_class_announcement (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  class_id BIGINT NOT NULL,
  author_id BIGINT NOT NULL,
  title VARCHAR(120) NOT NULL,
  content TEXT NOT NULL,
  pinned TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  KEY ix_study_announcement_class (class_id, pinned DESC, id DESC),
  CONSTRAINT fk_study_announcement_class FOREIGN KEY (class_id) REFERENCES study_class(id) ON DELETE CASCADE,
  CONSTRAINT fk_study_announcement_author FOREIGN KEY (author_id) REFERENCES `user`(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE study_class_reminder (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  class_id BIGINT NOT NULL,
  paper_id BIGINT NOT NULL,
  target_user_id BIGINT NOT NULL,
  created_by BIGINT NOT NULL,
  message VARCHAR(200) NOT NULL,
  read_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_study_reminder_paper_user (paper_id, target_user_id),
  KEY ix_study_reminder_user (target_user_id, read_at, id DESC),
  CONSTRAINT fk_study_reminder_class FOREIGN KEY (class_id) REFERENCES study_class(id) ON DELETE CASCADE,
  CONSTRAINT fk_study_reminder_paper FOREIGN KEY (paper_id) REFERENCES study_paper(id) ON DELETE CASCADE,
  CONSTRAINT fk_study_reminder_target FOREIGN KEY (target_user_id) REFERENCES `user`(id) ON DELETE CASCADE,
  CONSTRAINT fk_study_reminder_creator FOREIGN KEY (created_by) REFERENCES `user`(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE study_class_checkin_task (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  class_id BIGINT NOT NULL,
  title VARCHAR(120) NOT NULL,
  description VARCHAR(500) NOT NULL DEFAULT '',
  subject VARCHAR(40) NOT NULL DEFAULT '',
  target_count INT NOT NULL DEFAULT 1,
  question_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  created_by BIGINT NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ix_study_checkin_task_class (class_id, id DESC),
  CONSTRAINT fk_study_checkin_task_class FOREIGN KEY (class_id) REFERENCES study_class(id) ON DELETE CASCADE,
  CONSTRAINT fk_study_checkin_task_creator FOREIGN KEY (created_by) REFERENCES `user`(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE study_class_checkin_log (
  task_id BIGINT NOT NULL,
  user_id BIGINT NOT NULL,
  checkin_date DATE NOT NULL,
  completed_count INT NOT NULL DEFAULT 1,
  note VARCHAR(300) NOT NULL DEFAULT '',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (task_id, user_id, checkin_date),
  KEY ix_study_checkin_log_date (task_id, checkin_date),
  CONSTRAINT fk_study_checkin_log_task FOREIGN KEY (task_id) REFERENCES study_class_checkin_task(id) ON DELETE CASCADE,
  CONSTRAINT fk_study_checkin_log_user FOREIGN KEY (user_id) REFERENCES `user`(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE study_class_resource (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  class_id BIGINT NOT NULL,
  shared_by BIGINT NOT NULL,
  kind ENUM('note','mindmap','question') NOT NULL,
  source_id BIGINT NOT NULL,
  title VARCHAR(200) NOT NULL,
  summary VARCHAR(500) NOT NULL DEFAULT '',
  snapshot LONGTEXT NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ix_study_resource_class (class_id, kind, id DESC),
  CONSTRAINT fk_study_resource_class FOREIGN KEY (class_id) REFERENCES study_class(id) ON DELETE CASCADE,
  CONSTRAINT fk_study_resource_sharer FOREIGN KEY (shared_by) REFERENCES `user`(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE study_class_discussion (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  class_id BIGINT NOT NULL,
  paper_id BIGINT NULL,
  question_no INT NULL,
  author_id BIGINT NOT NULL,
  title VARCHAR(150) NOT NULL,
  content TEXT NOT NULL,
  pinned TINYINT(1) NOT NULL DEFAULT 0,
  resolved TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  KEY ix_study_discussion_class (class_id, pinned DESC, id DESC),
  CONSTRAINT fk_study_discussion_class FOREIGN KEY (class_id) REFERENCES study_class(id) ON DELETE CASCADE,
  CONSTRAINT fk_study_discussion_paper FOREIGN KEY (paper_id) REFERENCES study_paper(id) ON DELETE SET NULL,
  CONSTRAINT fk_study_discussion_author FOREIGN KEY (author_id) REFERENCES `user`(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE study_class_comment (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  discussion_id BIGINT NOT NULL,
  author_id BIGINT NOT NULL,
  content TEXT NOT NULL,
  is_featured TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ix_study_comment_discussion (discussion_id, id),
  CONSTRAINT fk_study_comment_discussion FOREIGN KEY (discussion_id) REFERENCES study_class_discussion(id) ON DELETE CASCADE,
  CONSTRAINT fk_study_comment_author FOREIGN KEY (author_id) REFERENCES `user`(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
