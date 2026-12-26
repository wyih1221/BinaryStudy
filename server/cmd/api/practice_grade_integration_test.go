package main

import (
	"crypto/rand"
	"fmt"
	"testing"
	"time"
)

func TestMixedYearQuestionOrder(t *testing.T) {
	db := isolatedDB(t)
	tx, err := db.BeginTx(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	for year := 2009; year <= 2027; year++ {
		ids, _, err := practiceCatalogIDs(t.Context(), tx, year, true)
		if err != nil || len(ids) != 47 {
			t.Fatalf("%d: got %d questions: %v", year, len(ids), err)
		}
		for i, id := range ids {
			if want := fmt.Sprintf("exam-%d-%02d", year, i+1); id != want {
				t.Errorf("position %d: got %s, want %s", i+1, id, want)
			}
		}
	}
}

func TestTimedPracticeKeepsOnlyConfirmedAnswers(t *testing.T) {
	db := isolatedDB(t)
	owner := fixtureUser(t, db)
	call := fixtureAPI(t, db)
	var paper practicePaper
	call(owner, "POST", "/practice/papers", `{"title":"time limit","timeLimitMinutes":1,"questionIds":["exam-2027-41","exam-2009-02"]}`, 201, &paper)
	var attempt practiceAttempt
	call(owner, "POST", "/practice/papers/"+paper.Key+"/attempts", "", 200, &attempt)
	path := "/practice/attempts/" + attempt.ID
	answer := path + "/written/exam-2027-41"
	call(owner, "PUT", answer, `{"parts":["confirmed",""],"base":[]}`, 200, nil)
	var current []string
	call(owner, "PUT", answer, `{"parts":["stale",""],"base":[]}`, 409, &current)
	if len(current) != 2 || current[0] != "confirmed" {
		t.Fatalf("wrong conflict response: %v", current)
	}
	call(owner, "PUT", answer, `{"parts":["",""],"base":[]}`, 409, nil)
	call(owner, "PUT", answer, `{"parts":["confirmed",""],"base":[]}`, 200, nil)
	call(owner, "PUT", answer, `{"parts":["",""],"base":["confirmed",""]}`, 200, nil)
	call(owner, "PUT", answer, `{"parts":["stale",""],"base":["confirmed",""]}`, 409, nil)
	call(owner, "PUT", answer, `{"parts":["confirmed",""],"base":[]}`, 200, nil)
	if _, err := db.Exec("UPDATE practice_attempt SET started_at=UTC_TIMESTAMP(3)-INTERVAL 1 MINUTE WHERE id=?", attempt.ID); err != nil {
		t.Fatal(err)
	}
	call(owner, "PUT", answer, `{"parts":["too late",""]}`, 409, nil)
	call(owner, "PUT", answer, `{"parts":["",""]}`, 409, nil)
	call(owner, "PATCH", path, `{"position":1}`, 409, nil)
	for range 2 {
		var result practiceAttempt
		call(owner, "POST", path+"/submit", "", 200, &result)
		parts := result.Written["exam-2027-41"].Parts
		if !result.Submitted || len(parts) != 2 || parts[0] != "confirmed" {
			t.Fatalf("wrong final answers: %+v", result)
		}
	}
}

func TestWrittenGradeTransaction(t *testing.T) {
	db := isolatedDB(t)
	db.SetMaxOpenConns(1)
	owner := fixtureUser(t, db)
	call := fixtureAPI(t, db)
	const q = "exam-2025-41"
	lease := time.Now().UTC().Add(time.Minute).Truncate(time.Millisecond)
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := db.ExecContext(t.Context(), sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	create := func(n int) string {
		t.Helper()
		id := rand.Text()
		exec(`INSERT INTO practice_attempt(id,user_id,paper_key,paper_title,question_ids,submitted_at)
			VALUES (?,?,'test','fixture',JSON_ARRAY(?),DATE_ADD('2026-01-01',INTERVAL ? SECOND))`, id, owner, q, n)
		exec(`INSERT INTO practice_written_answer(attempt_id,question_id,parts,grading_until) VALUES (?,?,JSON_ARRAY('x'),?)`, id, q, lease)
		return id
	}
	save := func(id string, score int) error {
		return persistWrittenGrade(t.Context(), db, owner, 0, id, q, lease, practiceWrittenGrade{Score: &score, MaxScore: 10})
	}
	check := func(want *bool, wrong int) {
		t.Helper()
		var snapshot practiceSnapshot
		call(owner, "GET", "/me/practice", "", 200, &snapshot)
		var history struct{ Items []practiceQuestionHistoryItem }
		call(owner, "GET", "/me/practice/questions/"+q+"/history", "", 200, &history)
		if len(history.Items) == 0 || len(snapshot.Answers) != 1 || len(snapshot.Wrong) != wrong {
			t.Fatalf("inconsistent history/snapshot: %+v %+v", history, snapshot)
		}
		for _, got := range []*bool{history.Items[0].OK, snapshot.Answers[q].OK} {
			if (got == nil) != (want == nil) || got != nil && *got != *want {
				t.Fatalf("grade mismatch: %+v", snapshot)
			}
		}
	}
	first := create(1)
	check(nil, 0)
	// Shadow the wrong book on this test connection only. A rejected insert must roll the grade back.
	exec(`CREATE TEMPORARY TABLE wrong_book(user_id BIGINT,question_id VARCHAR(64),chosen CHAR(1) CHECK(chosen<>''),created_at DATETIME(3),event_at DATETIME(3),source_key VARCHAR(32),source_title VARCHAR(100))`)
	if err := save(first, 3); err == nil {
		t.Fatal("wrong book failure ignored")
	}
	exec("DROP TEMPORARY TABLE wrong_book")
	check(nil, 0)
	if err := save(first, 3); err != nil {
		t.Fatal(err)
	}
	check(new(false), 1)
	if err := save(first, 10); err == nil {
		t.Fatal("accepted stale lease")
	}
	check(new(false), 1)
	older, latest := create(2), create(3)
	if err := save(latest, 10); err != nil {
		t.Fatal(err)
	}
	if err := save(older, 2); err != nil {
		t.Fatal(err)
	}
	check(new(true), 0)
	exec("INSERT INTO user_setting (user_id,wrongbook_auto) VALUES (?,false) ON DUPLICATE KEY UPDATE wrongbook_auto=false", owner)
	if err := save(create(4), 2); err != nil {
		t.Fatal(err)
	}
	check(new(false), 0)
	pending := create(5)
	exec("UPDATE practice_written_answer SET grade=JSON_OBJECT('parts',JSON_ARRAY(JSON_OBJECT('feedback','comment'))) WHERE attempt_id=?", pending)
	check(nil, 0)
}
