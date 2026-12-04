DROP TABLE practice_question_topic;
ALTER TABLE practice_question_detail
    DROP INDEX uq_practice_exam_number,
    DROP COLUMN exam_year,
    DROP COLUMN exam_number,
    DROP COLUMN source_url;
