package main

import (
	"fmt"
	"strings"
	"testing"
	"time"
)

func TestDiaryRejectsStaleEdits(t *testing.T) {
	db := isolatedDB(t)
	user := fixtureUser(t, db)
	call := fixtureAPI(t, db)
	var original, saved, current diaryEntry
	call(user, "POST", "/diary/entries", `{"title":"V1","body":"V1","date":"2026-12-26","paper":"cream"}`, 201, &original)
	path := fmt.Sprintf("/diary/entries/%d", original.ID)
	edit := func(base time.Time, body string) string {
		return fmt.Sprintf(`{"title":"note","body":%q,"date":"2026-12-26","paper":"cream","baseUpdatedAt":%q}`, body, base.Format(time.RFC3339Nano))
	}
	call(user, "PATCH", path, edit(original.UpdatedAt, "V2"), 200, &saved)
	call(user, "PATCH", path, edit(original.UpdatedAt, "stale"), 409, &current)
	if current.Body != "V2" || !saved.UpdatedAt.After(original.UpdatedAt) {
		t.Fatal("incorrect conflict version")
	}
	call(user, "PATCH", path, `{"title":"legacy","date":"2026-12-26","paper":"cream"}`, 409, nil)
	call(user, "GET", path, "", 200, &current)
	if current.Body != "V2" {
		t.Fatal("stale write persisted")
	}
	call(user, "PATCH", path, edit(saved.UpdatedAt, "V3"), 200, nil)
}

func TestPracticeAutoSubmitChecksServerDeadline(t *testing.T) {
	db := isolatedDB(t)
	user := fixtureUser(t, db)
	call := fixtureAPI(t, db)
	var paper practicePaper
	call(user, "POST", "/practice/papers", `{"title":"timed","questionIds":["exam-2009-02"],"timeLimitMinutes":30}`, 201, &paper)
	for _, manual := range []bool{false, true} {
		var a practiceAttempt
		call(user, "POST", "/practice/papers/"+paper.Key+"/attempts", "", 200, &a)
		path := "/practice/attempts/" + a.ID
		call(user, "GET", path, "", 200, &a)
		if a.DeadlineAt == nil || a.ServerNow <= 0 || *a.DeadlineAt <= a.ServerNow {
			t.Fatal("missing server clock")
		}
		var result struct {
			Submitted   bool
			RemainingMs int64
		}
		call(user, "POST", path+"/submit?automatic=true", "", 200, &result)
		if result.Submitted || result.RemainingMs <= 0 || result.RemainingMs > 1800000 {
			t.Fatal(result)
		}
		call(user, "GET", path, "", 200, &a)
		if a.Submitted {
			t.Fatal("premature submission")
		}
		if manual {
			call(user, "POST", path+"/submit", "", 200, &result)
		} else {
			if _, err := db.Exec("UPDATE practice_attempt SET started_at=UTC_TIMESTAMP(3)-INTERVAL 31 MINUTE WHERE id=?", a.ID); err != nil {
				t.Fatal(err)
			}
			call(user, "POST", path+"/submit?automatic=true", "", 200, &result)
		}
		if !result.Submitted {
			t.Fatal("missing submission")
		}
		call(user, "POST", path+"/submit?automatic=true", "", 200, nil)
	}
}

func TestStudySharedMaterial(t *testing.T) {
	db := isolatedDB(t)
	owner, student := fixtureUser(t, db), fixtureUser(t, db)
	call := fixtureAPI(t, db)
	var class struct{ ID int64 }
	call(owner, "POST", "/classes", `{"name":"material","autoApprove":true}`, 201, &class)
	base := fmt.Sprintf("/classes/%d", class.ID)
	defer call(owner, "DELETE", base, "", 200, nil)
	call(student, "POST", base+"/join", "{}", 200, nil)
	for _, prefix := range []string{"", `{"officialId":"exam-2019-45","points":10},`} {
		var paper studyPaper
		call(owner, "POST", "/papers", fmt.Sprintf(`{"title":"shared","kind":"homework","classId":%d,"dueAt":%q,"attemptLimit":1,"releaseMode":"immediate","questions":[%s{"officialId":"exam-2019-46","points":10}]}`, class.ID, time.Now().Add(time.Hour).Format(time.RFC3339), prefix), 201, &paper)
		check := func() {
			var view studyPaper
			call(student, "GET", fmt.Sprintf("/papers/%d", paper.ID), "", 200, &view)
			q := view.Questions[len(view.Questions)-1]
			if strings.Count(q.Stem, "00401025") != 1 || !strings.Contains(q.Stem, "0040104A") || strings.Contains(q.Stem, "计算f(10)") || q.Analysis != "" {
				t.Fatalf("unexpected material %s", q.Stem)
			}
		}
		check()
		if _, err := db.Exec("UPDATE study_paper SET questions=JSON_SET(questions,?,?) WHERE id=?", fmt.Sprintf("$[%d].stem", len(paper.Questions)-1), "legacy", paper.ID); err != nil {
			t.Fatal(err)
		}
		check()
	}
}
