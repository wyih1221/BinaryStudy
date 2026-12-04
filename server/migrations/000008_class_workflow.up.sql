CREATE TABLE study_class (
 id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
 name VARCHAR(100) NOT NULL,
 description VARCHAR(500) NOT NULL,
 created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE study_class_member (
 class_id BIGINT NOT NULL,
 user_id BIGINT NOT NULL,
 role ENUM('owner','assistant','member') NOT NULL,
 PRIMARY KEY (class_id,user_id),
 KEY ix_study_class_user (user_id,class_id),
 FOREIGN KEY (class_id) REFERENCES study_class(id) ON DELETE CASCADE,
 FOREIGN KEY (user_id) REFERENCES `user`(id)
) ENGINE=InnoDB;

CREATE TABLE study_class_join (
 id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
 class_id BIGINT NOT NULL,
 user_id BIGINT NOT NULL,
 status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
 created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 UNIQUE KEY uq_study_class_join (class_id,user_id),
 KEY ix_study_class_pending (class_id,status,id),
 FOREIGN KEY (class_id) REFERENCES study_class(id) ON DELETE CASCADE,
 FOREIGN KEY (user_id) REFERENCES `user`(id)
) ENGINE=InnoDB;

CREATE TABLE study_class_link (
 token_hash BINARY(32) NOT NULL PRIMARY KEY,
 class_id BIGINT NOT NULL,
 expires_at DATETIME(3) NOT NULL,
 FOREIGN KEY (class_id) REFERENCES study_class(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE study_paper (
 id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
 class_id BIGINT NOT NULL,
 title VARCHAR(100) NOT NULL,
 kind ENUM('homework','exam') NOT NULL,
 due_at DATETIME(3) NOT NULL,
 duration_minutes SMALLINT UNSIGNED NOT NULL,
 attempt_limit TINYINT UNSIGNED NOT NULL,
 release_mode ENUM('immediate','after_due') NOT NULL,
 show_analysis BOOLEAN NOT NULL,
 total_only BOOLEAN NOT NULL,
 questions JSON NOT NULL,
 total_points SMALLINT UNSIGNED NOT NULL,
 created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 KEY ix_study_paper_class (class_id,id),
 FOREIGN KEY (class_id) REFERENCES study_class(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE study_submission (
 id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
 paper_id BIGINT NOT NULL,
 user_id BIGINT NOT NULL,
 attempt_no TINYINT UNSIGNED NOT NULL,
 started_at DATETIME(3) NOT NULL,
 expires_at DATETIME(3) NOT NULL,
 submitted_at DATETIME(3) NULL,
 answers JSON NOT NULL,
 grades JSON NULL,
 score SMALLINT UNSIGNED NULL,
 UNIQUE KEY uq_study_submission_attempt (paper_id,user_id,attempt_no),
 FOREIGN KEY (paper_id) REFERENCES study_paper(id),
 FOREIGN KEY (user_id) REFERENCES `user`(id)
) ENGINE=InnoDB;

CREATE TABLE study_class_invite (
 id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
 class_id BIGINT NOT NULL,
 user_id BIGINT NOT NULL,
 invited_by BIGINT NOT NULL,
 status ENUM('pending','accepted','declined') NOT NULL DEFAULT 'pending',
 created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 UNIQUE KEY uq_study_class_invite (class_id,user_id),
 KEY ix_study_class_inbox (user_id,status,id),
 FOREIGN KEY (class_id) REFERENCES study_class(id) ON DELETE CASCADE,
 FOREIGN KEY (user_id) REFERENCES `user`(id),
 FOREIGN KEY (invited_by) REFERENCES `user`(id)
) ENGINE=InnoDB;
