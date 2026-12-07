-- 回滚：官方真题难度恢复为未标注

SET NAMES utf8mb4;

UPDATE practice_question_detail
SET difficulty = '未标注'
WHERE exam_year IS NOT NULL;
