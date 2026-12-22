SET NAMES utf8mb4;

UPDATE practice_question_detail
SET difficulty = '未标注'
WHERE exam_year = 2027
  AND exam_number BETWEEN 1 AND 47;
