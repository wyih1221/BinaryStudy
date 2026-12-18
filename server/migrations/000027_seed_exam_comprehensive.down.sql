SET NAMES utf8mb4;

DELETE FROM `practice_question`
WHERE `id` REGEXP '^exam-[0-9]{4}-4[1-7]$';
