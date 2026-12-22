ALTER TABLE assistant_practice_coach RENAME COLUMN chapter TO topic;
ALTER TABLE custom_question DROP COLUMN chapter;
ALTER TABLE practice_question_detail DROP COLUMN chapter;
