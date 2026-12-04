SET NAMES utf8mb4;

ALTER TABLE practice_question_detail
    ADD COLUMN exam_year SMALLINT UNSIGNED NULL,
    ADD COLUMN exam_number TINYINT UNSIGNED NULL,
    ADD COLUMN source_url VARCHAR(512) NULL,
    ADD UNIQUE KEY uq_practice_exam_number (exam_year, exam_number);

CREATE TABLE practice_question_topic (
    question_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    topic VARCHAR(64) NOT NULL,
    PRIMARY KEY (question_id, topic),
    KEY ix_practice_topic (topic, question_id),
    FOREIGN KEY (question_id) REFERENCES practice_question_detail (question_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

INSERT INTO practice_question_topic (question_id, topic) VALUES
    ('ds-tree-200','二叉树'), ('ds-graph-7','图'),
    ('co-comp-8bit','补码'), ('co-cache-16','Cache'),
    ('os-schedule-hunger','进程调度'), ('cn-tcp-seq','TCP'),
    ('ds-quicksort-worst','快速排序'), ('cn-subnet-26','子网划分');
