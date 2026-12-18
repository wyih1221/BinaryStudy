SET NAMES utf8mb4;

UPDATE `practice_question_detail`
SET `explanation` = '参考答案待补充。'
WHERE `question_id` REGEXP '^exam-[0-9]{4}-4[1-7]$';
