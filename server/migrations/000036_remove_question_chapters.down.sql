SET NAMES utf8mb4;

ALTER TABLE practice_question_detail ADD COLUMN chapter VARCHAR(100) NOT NULL DEFAULT '';
UPDATE practice_question_detail d
SET d.chapter = COALESCE(
    (SELECT MIN(t.topic) FROM practice_question_topic t
     WHERE t.question_id = d.question_id AND t.topic NOT IN ('待分类', '综合应用题')),
    '未分类'
);
ALTER TABLE practice_question_detail ALTER COLUMN chapter DROP DEFAULT;

ALTER TABLE custom_question ADD COLUMN chapter VARCHAR(100) NOT NULL DEFAULT '';
ALTER TABLE custom_question ALTER COLUMN chapter DROP DEFAULT;
ALTER TABLE assistant_practice_coach RENAME COLUMN topic TO chapter;
