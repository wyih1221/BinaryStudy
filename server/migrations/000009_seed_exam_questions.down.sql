-- 回滚时保留题库数据：answer_record / wrong_book / favorite 对题目是 RESTRICT，
-- 强行删除会连带影响用户作答记录，因此这里不做删除。
SELECT 1;
