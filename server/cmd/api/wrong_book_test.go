package main

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"
)

func TestWrongBookEventOrder(t *testing.T) {
	db := isolatedDB(t)
	call := fixtureAPI(t, db)
	teacher, student := fixtureUser(t, db), fixtureUser(t, db)
	var class struct{ ID int64 }
	call(teacher, "POST", "/classes", `{"name":"event","autoApprove":true}`, 201, &class)
	path := fmt.Sprintf("/classes/%d", class.ID)
	defer call(teacher, "DELETE", path, "", 200, nil)
	call(student, "POST", path+"/join", "{}", 200, nil)
	var paper studyPaper
	call(teacher, "POST", "/papers", fmt.Sprintf(`{"title":"event paper","kind":"homework","classId":%d,"dueAt":%q,"attemptLimit":1,"releaseMode":"immediate","questions":[{"officialId":"exam-2009-02","points":10}]}`, class.ID, time.Now().Add(time.Hour).Format(time.RFC3339)), 201, &paper)
	wrong := strings.ReplaceAll("ABCD", paper.Questions[0].Answer, "")
	personal := func(i int) {
		call(student, "POST", "/answers", fmt.Sprintf(`{"questionId":"exam-2009-02","pick":%q,"submissionId":"00000000-0000-0000-0000-00000000000%d"}`, wrong[i:i+1], i), 200, nil)
	}
	var first, latest int64
	check := func(i int, key, title string) {
		t.Helper()
		var snapshot practiceSnapshot
		call(student, "GET", "/me/practice", "", 200, &snapshot)
		if len(snapshot.Wrong) != 1 {
			t.Fatalf("wrong: %+v", snapshot.Wrong)
		}
		w := snapshot.Wrong[0]
		if first == 0 {
			first = w.At
		}
		if w.At != first || w.Pick != wrong[i:i+1] || w.Source == nil || w.Source.Key != key || w.Source.Title != title || w.EventAt < latest || w.EventAt == 0 {
			t.Fatalf("wrong: %+v source=%+v", w, w.Source)
		}
		latest = w.EventAt
	}
	personal(0)
	check(0, "single", "单题练习")
	var sub studySubmission
	call(student, "POST", fmt.Sprintf("/papers/%d/submissions", paper.ID), "", 200, &sub)
	base := fmt.Sprintf("/submissions/%d", sub.ID)
	call(student, "POST", base+"/answers", fmt.Sprintf(`{"question":1,"answer":%q,"base":[""]}`, wrong[1:2]), 200, nil)
	call(student, "POST", base+"/submit", "", 200, &sub)
	check(1, fmt.Sprintf("class:%d", paper.ID), paper.Title)
	if sub.SubmittedAt == nil || latest != sub.SubmittedAt.UnixMilli() {
		t.Fatal("wrong class event time")
	}
	personal(2)
	check(2, "single", "单题练习")
	var synced struct{ Added int }
	call(student, "POST", base+"/sync-wrongbook", "", 200, &synced)
	if synced.Added != 0 {
		t.Fatalf("older event changed %d rows", synced.Added)
	}
	check(2, "single", "单题练习")
}

func TestDelayedWrongBookBatch(t *testing.T) {
	db := isolatedDB(t)
	db.SetMaxOpenConns(1)
	teacher, student := fixtureUser(t, db), fixtureUser(t, db)
	call := fixtureAPI(t, db)
	var class struct{ ID int64 }
	call(teacher, "POST", "/classes", `{"name":"batch","autoApprove":true}`, 201, &class)
	defer call(teacher, "DELETE", fmt.Sprintf("/classes/%d", class.ID), "", 200, nil)
	call(student, "POST", fmt.Sprintf("/classes/%d/join", class.ID), "{}", 200, nil)
	for year := 2009; year < 2022; year++ {
		var questions []string
		for i := 1; i <= 40; i++ {
			questions = append(questions, fmt.Sprintf(`{"officialId":"exam-%d-%02d","points":1}`, year, i))
		}
		var paper studyPaper
		call(teacher, "POST", "/papers", fmt.Sprintf(`{"title":"pending","kind":"homework","classId":%d,"dueAt":%q,"attemptLimit":1,"releaseMode":"after_due","questions":[%s]}`, class.ID, time.Now().Add(time.Hour).Format(time.RFC3339), strings.Join(questions, ",")), 201, &paper)
		answers := map[int]string{}
		for i, q := range paper.Questions {
			answers[i+1] = strings.ReplaceAll("ABCD", q.Answer, "")[:1]
		}
		raw, err := json.Marshal(answers)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(`INSERT INTO study_submission(paper_id,user_id,attempt_no,started_at,expires_at,submitted_at,answers,wrong_book_pending)
            VALUES(?,?,1,UTC_TIMESTAMP(3)-INTERVAL 1 HOUR,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3),?,1)`, paper.ID, student, raw); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := db.Exec("UPDATE study_paper SET due_at=UTC_TIMESTAMP(3) WHERE class_id=?", class.ID); err != nil {
		t.Fatal(err)
	}
	// Reject the final question in batch two after the first 500 writes.
	if _, err := db.Exec("CREATE TEMPORARY TABLE wrong_book(user_id BIGINT, question_id VARCHAR(64), chosen CHAR(1), created_at DATETIME(3), event_at DATETIME(3), source_key VARCHAR(32), source_title VARCHAR(100)) ENGINE=InnoDB"); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec("ALTER TABLE wrong_book ADD CHECK(question_id <> 'exam-2021-40')"); err != nil {
		t.Fatal(err)
	}
	call(student, "GET", "/me/practice", "", 500, nil)
	var written, pending int
	if err := db.QueryRow("SELECT (SELECT COUNT(*) FROM wrong_book), COUNT(*) FROM study_submission WHERE user_id=? AND wrong_book_pending=1", student).Scan(&written, &pending); err != nil || written != 0 || pending != 13 {
		t.Fatalf("rollback: written=%d pending=%d err=%v", written, pending, err)
	}
	if _, err := db.Exec("DROP TEMPORARY TABLE wrong_book"); err != nil {
		t.Fatal(err)
	}
	counter := func(name string) int {
		var key string
		var count int
		if err := db.QueryRow("SHOW SESSION STATUS LIKE '"+name+"'").Scan(&key, &count); err != nil {
			t.Fatal(err)
		}
		return count
	}
	for _, want := range [][2]int{{2, 1}, {0, 0}} {
		inserts, updates := counter("Com_insert"), counter("Com_update")
		var snapshot practiceSnapshot
		call(student, "GET", "/me/practice", "", 200, &snapshot)
		got := [2]int{counter("Com_insert") - inserts, counter("Com_update") - updates}
		if len(snapshot.Wrong) != 520 || got != want {
			t.Fatalf("wrong=%d statements=%v want=%v", len(snapshot.Wrong), got, want)
		}
	}
}

func TestExpiredWrongBookBatch(t *testing.T) {
	for _, size := range []int{20, 100, 300} {
		t.Run(fmt.Sprint(size), func(t *testing.T) {
			db := isolatedDB(t)
			db.SetMaxOpenConns(1)
			call := fixtureAPI(t, db)
			teacher := fixtureUser(t, db)
			var class struct{ ID int64 }
			call(teacher, "POST", "/classes", `{"name":"expired"}`, 201, &class)
			defer call(teacher, "DELETE", fmt.Sprintf("/classes/%d", class.ID), "", 200, nil)
			var questions []string
			for i := 1; i <= 40; i++ {
				questions = append(questions, fmt.Sprintf(`{"officialId":"exam-2009-%02d","points":1}`, i))
			}
			var paper studyPaper
			call(teacher, "POST", "/papers", fmt.Sprintf(`{"title":"expired","kind":"homework","classId":%d,"dueAt":%q,"attemptLimit":1,"releaseMode":"immediate","questions":[%s]}`, class.ID, time.Now().Add(time.Hour).Format(time.RFC3339), strings.Join(questions, ",")), 201, &paper)
			answers := map[int]string{}
			for i, q := range paper.Questions {
				answers[i+1] = strings.ReplaceAll("ABCD", q.Answer, "")[:1]
			}
			raw, err := json.Marshal(answers)
			if err != nil {
				t.Fatal(err)
			}
			for i := 0; i < size; i++ {
				user := fixtureUser(t, db)
				if _, err := db.Exec("INSERT INTO study_class_member(class_id,user_id,role) VALUES(?,?,'member')", class.ID, user); err != nil {
					t.Fatal(err)
				}
				if _, err := db.Exec(`INSERT INTO study_submission(paper_id,user_id,attempt_no,started_at,expires_at,answers) VALUES(?,?,1,UTC_TIMESTAMP(3)-INTERVAL 1 HOUR,UTC_TIMESTAMP(3),?)`, paper.ID, user, raw); err != nil {
					t.Fatal(err)
				}
			}
			base := fmt.Sprintf("/papers/%d", paper.ID)
			inserts := func() int {
				var name string
				var count int
				if err := db.QueryRow("SHOW SESSION STATUS LIKE 'Com_insert'").Scan(&name, &count); err != nil {
					t.Fatal(err)
				}
				return count
			}
			if size == 20 {
				if _, err := db.Exec("CREATE TEMPORARY TABLE wrong_book(user_id BIGINT,question_id VARCHAR(64),chosen CHAR(1) CHECK(chosen='!'),created_at DATETIME(3),event_at DATETIME(3),source_key VARCHAR(32),source_title VARCHAR(100))"); err != nil {
					t.Fatal(err)
				}
				call(teacher, "GET", base+"/submissions", "", 500, nil)
				if _, err := db.Exec("DROP TEMPORARY TABLE wrong_book"); err != nil {
					t.Fatal(err)
				}
				var n int
				if err := db.QueryRow("SELECT COUNT(*) FROM study_submission WHERE paper_id=? AND submitted_at IS NOT NULL", paper.ID).Scan(&n); err != nil || n != 0 {
					t.Fatalf("partial settlement=%d err=%v", n, err)
				}
			}
			for _, want := range []int{(size*40 + 499) / 500, 0} {
				var roster struct {
					Items   []json.RawMessage
					HasMore bool
				}
				before := inserts()
				start := time.Now()
				call(teacher, "GET", base+"/submissions?page=1", "", 200, &roster)
				elapsed := time.Since(start)
				if len(roster.Items) != 20 || roster.HasMore != (size > 20) {
					t.Fatalf("unexpected roster: items=%d hasMore=%v", len(roster.Items), roster.HasMore)
				}
				got := inserts() - before
				t.Logf("%d students: %d inserts in %v", size, got, elapsed)
				if got != want {
					t.Fatalf("want %d inserts", want)
				}
			}
			if size == 100 {
				if _, err := db.Exec("UPDATE study_submission SET submitted_at=NULL,score=NULL,grades=NULL WHERE paper_id=?", paper.ID); err != nil {
					t.Fatal(err)
				}
				db.SetMaxOpenConns(2)
				t.Run("concurrent", func(t *testing.T) {
					for _, action := range []string{"/submissions", "/analytics"} {
						t.Run(action[1:], func(t *testing.T) { t.Parallel(); fixtureAPI(t, db)(teacher, "GET", base+action, "", 200, nil) })
					}
				})
			}
			var count int
			if err := db.QueryRow("SELECT COUNT(*) FROM study_submission s JOIN wrong_book w ON w.user_id=s.user_id WHERE s.paper_id=? AND s.score=0 AND w.event_at=s.submitted_at", paper.ID).Scan(&count); err != nil || count != size*40 {
				t.Fatalf("wrong count=%d err=%v", count, err)
			}
		})
	}
}
