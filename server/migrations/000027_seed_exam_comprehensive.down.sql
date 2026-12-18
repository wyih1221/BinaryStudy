SET NAMES utf8mb4;

DELETE FROM `practice_question`
WHERE `id` REGEXP '^exam-[0-9]{4}-4[1-7]$';

ALTER TABLE `practice_question_detail`
    DROP INDEX `uq_practice_exam_number`,
    ADD UNIQUE KEY `uq_practice_exam_number` (`exam_year`, `exam_number`);
