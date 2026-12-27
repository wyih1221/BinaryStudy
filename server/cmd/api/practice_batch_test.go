package main

import (
	"encoding/json"
	"fmt"
	"testing"
	"time"
)

func TestDeferredBatchWrites(t *testing.T) {
	db := isolatedDB(t)
	db.SetMaxOpenConns(1)
	call := fixtureAPI(t, db)
	counter := func(name string) int {
		var key string
		var n int
		if err := db.QueryRow("SHOW SESSION STATUS LIKE 'Com_"+name+"'").Scan(&key, &n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	ids := make([]string, 40)
	for i := range ids {
		ids[i] = fmt.Sprintf("exam-2019-%02d", i+1)
	}
	raw, err := json.Marshal(ids)
	if err != nil {
		t.Fatal(err)
	}
	for _, correct := range []bool{true, false} {
		user := fixtureUser(t, db)
		var paper practicePaper
		call(user, "POST", "/practice/papers", fmt.Sprintf(`{"title":"Batch","questionIds":%s,"settings":{"gradingMode":"after_submit"}}`, raw), 201, &paper)
		var attempt practiceAttempt
		call(user, "POST", "/practice/papers/"+paper.Key+"/attempts", "", 200, &attempt)
		if _, err := db.Exec(`INSERT INTO practice_answer_draft(user_id,attempt_id,question_id,submission_id,chosen,created_at)
 SELECT ?,?,id,UUID(),IF(?,answer,IF(answer='A','B','A')),UTC_TIMESTAMP(3)
 FROM practice_question WHERE JSON_CONTAINS(?,JSON_QUOTE(id))`, user, attempt.ID, correct, raw); err != nil {
			t.Fatal(err)
		}
		if correct {
			if _, err := db.Exec(`INSERT INTO wrong_book(user_id,question_id,chosen,created_at) SELECT user_id,question_id,'A',UTC_TIMESTAMP(3) FROM practice_answer_draft WHERE attempt_id=?`, attempt.ID); err != nil {
				t.Fatal(err)
			}
		}
		path := "/practice/attempts/" + attempt.ID + "/submit"
		if !correct {
			if _, err := db.Exec("CREATE TEMPORARY TABLE wrong_book(user_id BIGINT,question_id VARCHAR(64),chosen CHAR(1) CHECK(chosen='!'),created_at DATETIME(3),event_at DATETIME(3),source_key VARCHAR(32),source_title VARCHAR(100))"); err != nil {
				t.Fatal(err)
			}
			call(user, "POST", path, "", 500, nil)
			var drafts int
			if err := db.QueryRow("SELECT COUNT(*) FROM practice_answer_draft d JOIN practice_attempt a ON a.id=d.attempt_id WHERE a.id=? AND a.submitted_at IS NULL", attempt.ID).Scan(&drafts); err != nil || drafts != 40 {
				t.Fatalf("rollback: drafts=%d err=%v", drafts, err)
			}
			if _, err := db.Exec("DROP TEMPORARY TABLE wrong_book"); err != nil {
				t.Fatal(err)
			}
		}
		inserts, deletes := counter("insert")+counter("insert_select"), counter("delete")
		start := time.Now()
		call(user, "POST", path, "", 200, nil)
		elapsed := time.Since(start)
		inserts, deletes = counter("insert")+counter("insert_select")-inserts, counter("delete")-deletes
		t.Logf("correct=%t inserts=%d deletes=%d elapsed=%s", correct, inserts, deletes, elapsed)
		if inserts > 2 || deletes > 2 {
			t.Error("writes scale with question count")
		}
		call(user, "POST", path, "", 200, nil)
		var cleared, wrong int
		if err := db.QueryRow("SELECT (SELECT COUNT(*) FROM wrong_book_clear WHERE user_id=?),COUNT(*) FROM wrong_book WHERE user_id=?", user, user).Scan(&cleared, &wrong); err != nil || correct && (cleared != 40 || wrong != 0) || !correct && (cleared != 0 || wrong != 40) {
			t.Fatalf("cleared=%d wrong=%d err=%v", cleared, wrong, err)
		}
	}
}
