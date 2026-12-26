CREATE TABLE wrong_book_clear (
    user_id BIGINT NOT NULL,
    question_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    cleared_at DATETIME(3) NOT NULL,
    PRIMARY KEY (user_id, question_id),
    FOREIGN KEY (user_id) REFERENCES `user`(id) ON DELETE CASCADE,
    FOREIGN KEY (question_id) REFERENCES practice_question(id) ON DELETE CASCADE
);

-- Previously removed rows have no timestamp. Correct answers can be recovered.
INSERT INTO wrong_book_clear (user_id, question_id, cleared_at)
SELECT user_id, question_id, MAX(created_at)
FROM answer_record WHERE is_correct=1 GROUP BY user_id, question_id;
