SET NAMES utf8mb4;

UPDATE `practice_question_detail`
SET `difficulty` = '未标注'
WHERE `question_id` REGEXP '^exam-[0-9]{4}-4[1-7]$';
