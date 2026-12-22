SET NAMES utf8mb4;

-- 简单：直接判断或短计算。中等：分步推导、模拟或结合多个基础概念。
-- 较难：抽象对应、多阶段推演或跨知识点综合应用。
START TRANSACTION;

UPDATE practice_question_detail
SET difficulty = '简单'
WHERE exam_year = 2027
  AND exam_number IN (1, 6, 9, 10, 13, 15, 20, 23, 27, 28, 33, 40);

UPDATE practice_question_detail
SET difficulty = '中等'
WHERE exam_year = 2027
  AND exam_number IN (
    2, 3, 4, 7, 8, 11, 12, 14, 16, 17, 18, 19, 21,
    24, 25, 26, 29, 30, 31, 32, 36, 38, 39, 41, 44, 46
  );

UPDATE practice_question_detail
SET difficulty = '较难'
WHERE exam_year = 2027
  AND exam_number IN (5, 22, 34, 35, 37, 42, 43, 45, 47);

COMMIT;
