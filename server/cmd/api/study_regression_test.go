package main

import (
	"encoding/json"
	"fmt"
	"io"
	"strings"
	"testing"
	"time"
)

func TestClassInviteAndJoinAgree(t *testing.T) {
	db := isolatedDB(t)
	call := fixtureAPI(t, db)
	teacher := fixtureUser(t, db)
	var class struct{ ID int64 }
	call(teacher, "POST", "/classes", `{"name":"invitation fixture"}`, 201, &class)
	path := fmt.Sprintf("/classes/%d", class.ID)
	defer call(teacher, "DELETE", path, "", 200, nil)
	for _, method := range []string{"invitation", "approval", "automatic"} {
		student := fixtureUser(t, db)
		var invitation struct{ ID int64 }
		call(student, "POST", path+"/join", "{}", 200, nil)
		call(teacher, "POST", path+"/invitations", fmt.Sprintf(`{"userId":%d}`, student), 201, &invitation)
		switch method {
		case "invitation":
			call(student, "POST", fmt.Sprintf("/me/class-invitations/%d", invitation.ID), `{"accept":true}`, 200, nil)
		case "approval":
			var requests []struct{ ID int64 }
			call(teacher, "GET", path+"/requests", "", 200, &requests)
			if len(requests) != 1 {
				t.Fatalf("pending requests: %v", requests)
			}
			call(teacher, "POST", fmt.Sprintf("%s/requests/%d", path, requests[0].ID), `{"approve":true}`, 200, nil)
		case "automatic":
			call(teacher, "PATCH", path, `{"autoApprove":true}`, 200, nil)
			call(student, "POST", path+"/join", "{}", 200, nil)
		}
		var pending struct{ Items []struct{ ID int64 } }
		call(student, "GET", "/me/class-invitations", "", 200, &pending)
		var members int
		err := db.QueryRow(`SELECT COUNT(*) FROM study_class_member m
			JOIN study_class_join j USING (class_id,user_id) JOIN study_class_invite i USING (class_id,user_id)
			WHERE m.class_id=? AND m.user_id=? AND j.status='approved' AND i.status='accepted'`, class.ID, student).Scan(&members)
		if err != nil || members != 1 || len(pending.Items) != 0 {
			t.Errorf("%s: members with both records closed=%d, outstanding invitations=%v, err=%v", method, members, pending.Items, err)
		}
	}
}

func TestArchivedClassDoesNotAdmitPendingMembers(t *testing.T) {
	db := isolatedDB(t)
	call := fixtureAPI(t, db)
	teacher, student := fixtureUser(t, db), fixtureUser(t, db)
	var class struct{ ID int64 }
	call(teacher, "POST", "/classes", `{"name":"archived"}`, 201, &class)
	path := fmt.Sprintf("/classes/%d", class.ID)
	defer call(teacher, "DELETE", path, "", 200, nil)
	call(student, "POST", path+"/join", "{}", 200, nil)
	var invitation struct{ ID int64 }
	call(teacher, "POST", path+"/invitations", fmt.Sprintf(`{"userId":%d}`, student), 201, &invitation)
	var requests []struct{ ID int64 }
	call(teacher, "GET", path+"/requests", "", 200, &requests)
	if len(requests) != 1 {
		t.Fatalf("pending: %+v", requests)
	}
	call(teacher, "PATCH", path, `{"archived":true}`, 200, nil)
	respond := fmt.Sprintf("/me/class-invitations/%d", invitation.ID)
	call(student, "POST", respond, `{"accept":true}`, 409, nil)
	call(teacher, "POST", fmt.Sprintf("%s/requests/%d", path, requests[0].ID), `{"approve":true}`, 409, nil)
	call(teacher, "POST", path+"/invitations", fmt.Sprintf(`{"userId":%d}`, student), 409, nil)
	call(teacher, "PATCH", path, `{"archived":false}`, 200, nil)
	call(student, "POST", respond, `{"accept":true}`, 200, nil)
}

func TestClassJoinDeadlineAndAnalytics(t *testing.T) {
	db := isolatedDB(t)
	call := fixtureAPI(t, db)
	teacher, first, second, third := fixtureUser(t, db), fixtureUser(t, db), fixtureUser(t, db), fixtureUser(t, db)
	var class struct {
		ID         int64
		InviteCode string
	}
	call(teacher, "POST", "/classes", `{"name":"deadline fixture"}`, 201, &class)
	path := fmt.Sprintf("/classes/%d", class.ID)
	defer call(teacher, "DELETE", path, "", 200, nil)
	var link struct{ Token string }
	call(teacher, "POST", path+"/invite-link", "", 201, &link)
	for _, student := range []int64{first, second, third} {
		call(student, "POST", path+"/join", "{}", 200, nil)
	}
	call(teacher, "PATCH", path, `{"autoApprove":true}`, 200, nil)
	call(first, "POST", path+"/join", "{}", 200, nil)
	call(second, "POST", path+"/join", fmt.Sprintf(`{"token":%q}`, link.Token), 200, nil)
	call(third, "POST", "/classes/join-by-code", fmt.Sprintf(`{"code":%q}`, class.InviteCode), 200, nil)
	var requests []struct{ ID int64 }
	call(teacher, "GET", path+"/requests", "", 200, &requests)
	if len(requests) != 0 {
		t.Errorf("members still listed as pending: %v", requests)
	}
	var pending int
	if err := db.QueryRow("SELECT COUNT(*) FROM study_class_join WHERE class_id=? AND status='pending'", class.ID).Scan(&pending); err != nil || pending != 0 {
		t.Errorf("pending after joining: %d, %v", pending, err)
	}
	due := time.Now().UTC().Truncate(time.Second).Add(10 * time.Minute)
	extended := due.Add(time.Hour)
	for _, kind := range []string{"exam", "homework"} {
		duration := 0
		if kind == "exam" {
			duration = 30
		}
		var paper studyPaper
		call(teacher, "POST", "/papers", fmt.Sprintf(`{"title":"deadline","kind":%q,"classId":%d,"dueAt":%q,"durationMinutes":%d,"attemptLimit":2,"releaseMode":"immediate","questions":[{"officialId":"exam-2009-02","points":10}]}`, kind, class.ID, due.Format(time.RFC3339), duration), 201, &paper)
		p := fmt.Sprintf("/papers/%d", paper.ID)
		var active, done, fresh studySubmission
		call(first, "POST", p+"/submissions", "", 200, &active)
		call(second, "POST", p+"/submissions", "", 200, &done)
		sub := func(id int64) string { return fmt.Sprintf("/submissions/%d", id) }
		call(second, "POST", sub(done.ID)+"/submit", "", 200, nil)
		for _, earlier := range []time.Time{due.Add(-time.Minute), time.Now().Add(-time.Minute)} {
			call(teacher, "PATCH", p, fmt.Sprintf(`{"dueAt":%q}`, earlier.Format(time.RFC3339)), 400, nil)
		}
		var unchanged studyPaper
		call(teacher, "GET", p, "", 200, &unchanged)
		if !unchanged.DueAt.Equal(due) {
			t.Fatal("deadline changed after rejected edit")
		}
		call(teacher, "PATCH", p, fmt.Sprintf(`{"dueAt":%q}`, extended.Format(time.RFC3339)), 200, nil)
		call(first, "GET", sub(active.ID), "", 200, &active)
		call(second, "GET", sub(done.ID), "", 200, &done)
		call(third, "POST", p+"/submissions", "", 200, &fresh)
		for _, s := range []studySubmission{active, fresh} {
			want := extended
			if kind == "exam" {
				want = s.StartedAt.Add(30 * time.Minute)
			}
			if !s.ExpiresAt.Equal(want) {
				t.Errorf("%s deadline %v, want %v", kind, s.ExpiresAt, want)
			}
		}
		if !done.ExpiresAt.Equal(due) || done.SubmittedAt == nil {
			t.Fatal("changed a submitted attempt")
		}
		call(first, "POST", sub(active.ID)+"/answers", fmt.Sprintf(`{"question":1,"answer":%q,"base":[""]}`, paper.Questions[0].Answer), 200, nil)
		var current []string
		call(first, "POST", sub(active.ID)+"/answers", `{"question":1,"answer":"","base":[""]}`, 409, &current)
		if len(current) != 1 || current[0] != paper.Questions[0].Answer {
			t.Fatalf("wrong conflict response: %v", current)
		}
		call(first, "POST", sub(active.ID)+"/submit", "", 200, nil)
		memberPath := fmt.Sprintf("%s/members/%d", path, second)
		call(teacher, "PATCH", memberPath, `{"role":"assistant"}`, 200, nil)
		var stats struct {
			MemberCount, SubmittedCount, GradedCount, AvgScore int
			QuestionStats                                      []struct{ GradedCount, CorrectCount, WrongCount int }
			Unsubmitted                                        []struct{ UserID int64 }
		}
		call(teacher, "GET", p+"/analytics", "", 200, &stats)
		if stats.MemberCount != 2 || stats.SubmittedCount != 1 || stats.GradedCount != 1 || stats.AvgScore != 10 || len(stats.QuestionStats) != 1 || stats.QuestionStats[0].GradedCount != 1 || stats.QuestionStats[0].WrongCount != 0 || len(stats.Unsubmitted) != 1 || stats.Unsubmitted[0].UserID != third {
			t.Errorf("inconsistent analytics: %+v", stats)
		}
		call(teacher, "PATCH", memberPath, `{"role":"member"}`, 200, nil)
	}
}

func TestClosedBrowserSubmissions(t *testing.T) {
	db := isolatedDB(t)
	call := fixtureAPI(t, db)
	teacher, student, waiting := fixtureUser(t, db), fixtureUser(t, db), fixtureUser(t, db)
	var class struct{ ID int64 }
	call(teacher, "POST", "/classes", `{"name":"expiry","autoApprove":true}`, 201, &class)
	path := fmt.Sprintf("/classes/%d", class.ID)
	defer call(teacher, "DELETE", path, "", 200, nil)
	for _, member := range []int64{student, waiting} {
		call(member, "POST", path+"/join", "{}", 200, nil)
	}
	var lastPaper string
	for _, entry := range []string{"analytics", "submissions?export=all", "my-submissions", "remind"} {
		t.Run(entry, func(t *testing.T) {
			call := fixtureAPI(t, db)
			var paper studyPaper
			call(teacher, "POST", "/papers", fmt.Sprintf(`{"title":"away","kind":"exam","durationMinutes":1,"classId":%d,"dueAt":%q,"attemptLimit":2,"releaseMode":"immediate","questions":[{"officialId":"exam-2009-02","points":10}]}`, class.ID, time.Now().Add(time.Hour).Format(time.RFC3339)), 201, &paper)
			p := fmt.Sprintf("/papers/%d", paper.ID)
			lastPaper = p
			var attempt studySubmission
			call(student, "POST", p+"/submissions", "", 200, &attempt)
			sub := fmt.Sprintf("/submissions/%d", attempt.ID)
			call(teacher, "PATCH", sub+"/grade", `{"comments":{"1":"early"}}`, 409, nil)
			call(teacher, "POST", p+"/remind", fmt.Sprintf(`{"userIds":[%d]}`, student), 200, nil)
			call(student, "POST", sub+"/answers", fmt.Sprintf(`{"question":1,"answer":%q,"base":[""]}`, paper.Questions[0].Answer), 200, nil)
			if _, err := db.Exec("UPDATE study_submission SET started_at=UTC_TIMESTAMP(3)-INTERVAL 61 SECOND,expires_at=UTC_TIMESTAMP(3)-INTERVAL 1 SECOND WHERE id=?", attempt.ID); err != nil {
				t.Fatal(err)
			}
			switch entry {
			case "remind":
				var sent struct{ RemindedCount int }
				call(teacher, "POST", p+"/remind", fmt.Sprintf(`{"userIds":[%d,%d,%d]}`, student, waiting, waiting), 200, &sent)
				if sent.RemindedCount != 1 {
					t.Errorf("reminded a student with an expired attempt: %+v", sent)
				}
			case "my-submissions":
				call(student, "GET", p+"/"+entry, "", 200, nil)
			default:
				call(teacher, "GET", p+"/"+entry, "", 200, nil)
			}
			var done bool
			if err := db.QueryRow("SELECT submitted_at IS NOT NULL AND submitted_at=expires_at AND score=10 FROM study_submission WHERE id=?", attempt.ID).Scan(&done); err != nil || !done {
				t.Fatalf("expiry not settled from %s: %v", entry, err)
			}
			var stats struct{ SubmittedCount, GradedCount, AvgScore int }
			call(teacher, "GET", p+"/analytics", "", 200, &stats)
			if stats.SubmittedCount != 1 || stats.GradedCount != 1 || stats.AvgScore != 10 {
				t.Fatalf("incorrect score: %+v", stats)
			}
			var notices struct{ Reminders []struct{ PaperID int64 } }
			call(student, "GET", "/me/class-notices", "", 200, &notices)
			if len(notices.Reminders) > 0 {
				t.Fatalf("stale reminders: %+v", notices.Reminders)
			}
			var reminded struct{ RemindedCount int }
			call(teacher, "POST", p+"/remind", fmt.Sprintf(`{"userIds":[%d]}`, student), 200, &reminded)
			if reminded.RemindedCount != 0 {
				t.Error("reminded after submission")
			}
			call(teacher, "POST", sub+"/return", `{"reason":"redo"}`, 200, nil)
			call(teacher, "PATCH", sub+"/grade", `{"comments":{"1":"stale"}}`, 409, nil)
			call(teacher, "POST", sub+"/ai-grade", `{"question":1}`, 409, nil)
			call(teacher, "POST", sub+"/return", `{"reason":"replace"}`, 409, nil)
			call(teacher, "GET", p+"/analytics", "", 200, &stats)
			if stats.SubmittedCount != 0 || stats.GradedCount != 0 {
				t.Errorf("returned work counted: %+v", stats)
			}
			call(student, "POST", p+"/submissions", "", 200, &attempt)
			call(student, "POST", fmt.Sprintf("/submissions/%d/submit", attempt.ID), "", 200, nil)
			call(teacher, "GET", p+"/analytics", "", 200, &stats)
			if stats.SubmittedCount != 1 || stats.AvgScore != 0 {
				t.Errorf("redo score: %+v", stats)
			}
		})
	}
	call(student, "DELETE", fmt.Sprintf("%s/members/%d", path, student), "", 200, nil)
	var stats struct{ MemberCount, SubmittedCount int }
	call(teacher, "GET", lastPaper+"/analytics", "", 200, &stats)
	if stats.MemberCount != 1 || stats.SubmittedCount != 0 {
		t.Fatalf("former member counted: %+v", stats)
	}
}

func TestClassWrongBookFailureRollsBackSubmission(t *testing.T) {
	db := isolatedDB(t)
	db.SetMaxOpenConns(1)
	call := fixtureAPI(t, db)
	teacher, student := fixtureUser(t, db), fixtureUser(t, db)
	var class struct{ ID int64 }
	call(teacher, "POST", "/classes", `{"name":"sync","autoApprove":true}`, 201, &class)
	path := fmt.Sprintf("/classes/%d", class.ID)
	defer call(teacher, "DELETE", path, "", 200, nil)
	call(student, "POST", path+"/join", "{}", 200, nil)
	var paper studyPaper
	call(teacher, "POST", "/papers", fmt.Sprintf(`{"title":"sync","kind":"homework","classId":%d,"dueAt":%q,"attemptLimit":1,"releaseMode":"immediate","questions":[{"officialId":"exam-2009-02","points":10}]}`, class.ID, time.Now().Add(time.Hour).Format(time.RFC3339)), 201, &paper)
	var attempt studySubmission
	call(student, "POST", fmt.Sprintf("/papers/%d/submissions", paper.ID), "", 200, &attempt)
	sub := fmt.Sprintf("/submissions/%d", attempt.ID)
	wrong := "A"
	if paper.Questions[0].Answer == wrong {
		wrong = "B"
	}
	call(student, "POST", sub+"/answers", fmt.Sprintf(`{"question":1,"answer":%q,"base":[""]}`, wrong), 200, nil)
	if _, err := db.Exec(`CREATE TEMPORARY TABLE wrong_book(user_id BIGINT,question_id VARCHAR(64),chosen CHAR(1) CHECK(chosen='!'),created_at DATETIME(3),event_at DATETIME(3),source_key VARCHAR(32),source_title VARCHAR(100))`); err != nil {
		t.Fatal(err)
	}
	call(student, "POST", sub+"/submit", "", 500, nil)
	if _, err := db.Exec("DROP TEMPORARY TABLE wrong_book"); err != nil {
		t.Fatal(err)
	}
	call(student, "GET", sub, "", 200, &attempt)
	if attempt.SubmittedAt != nil || attempt.Answers[1] != wrong {
		t.Fatal("failed submission was committed or saved answer was lost")
	}
	call(student, "POST", sub+"/submit", "", 200, &attempt)
	call(student, "POST", sub+"/submit", "", 200, nil)
	call(student, "POST", sub+"/sync-wrongbook", "", 200, nil)
	var chosen string
	if err := db.QueryRow("SELECT chosen FROM wrong_book WHERE user_id=? AND question_id='exam-2009-02'", student).Scan(&chosen); err != nil || chosen != wrong || attempt.SubmittedAt == nil {
		t.Fatalf("incorrect result on retry: chosen=%q, submitted=%v, err=%v", chosen, attempt.SubmittedAt, err)
	}
}

func TestStudentFeedbackContainsOnlyTeacherComments(t *testing.T) {
	now := time.Now()
	score := 3
	s := studySubmission{SubmittedAt: &now, Feedbacks: map[int]studyQuestionFeedback{
		1: {Comment: "teacher", AIScore: &score, AIFeedback: "draft", AIModel: "model"},
		2: {AIFeedback: "draft only"},
	}}
	p := studyPaper{ReleaseMode: "immediate"}
	view := submissionView(s, p, false, now)
	feedback := view["feedbacks"].(map[int]studyQuestionFeedback)
	if len(feedback) != 1 || feedback[1] != (studyQuestionFeedback{Comment: "teacher"}) {
		t.Fatal(feedback)
	}
	admin := submissionView(s, p, true, now)["feedbacks"].(map[int]studyQuestionFeedback)
	if len(admin) != 2 || admin[1].AIScore == nil || admin[1].AIFeedback != "draft" {
		t.Fatal(admin)
	}
	p.TotalOnly = true
	if submissionView(s, p, false, now)["feedbacks"] != nil {
		t.Fatal("total only included feedback")
	}
	p.TotalOnly = false
	p.ReleaseMode = "after_due"
	p.DueAt = now.Add(time.Hour)
	if submissionView(s, p, false, now)["feedbacks"] != nil {
		t.Fatal("premature feedback")
	}
}

func TestClassWrongBookRelease(t *testing.T) {
	db := isolatedDB(t)
	db.SetMaxOpenConns(1)
	teacher := fixtureUser(t, db)
	call := fixtureAPI(t, db)
	var class struct{ ID int64 }
	call(teacher, "POST", "/classes", `{"name":"release","autoApprove":true}`, 201, &class)
	path := fmt.Sprintf("/classes/%d", class.ID)
	defer call(teacher, "DELETE", path, "", 200, nil)
	for _, scenario := range []string{"delayed", "total", "manual", "returned", "existing", "timeout", "correct", "corrected", "removed"} {
		student := fixtureUser(t, db)
		t.Run(scenario, func(t *testing.T) {
			call := fixtureAPI(t, db)
			call(student, "POST", path+"/join", "{}", 200, nil)
			mode := "after_due"
			if scenario == "total" {
				mode = "immediate"
			}
			const qid = "exam-2009-02"
			var paper studyPaper
			call(teacher, "POST", "/papers", fmt.Sprintf(`{"title":"release","kind":"homework","classId":%d,"dueAt":%q,"attemptLimit":1,"releaseMode":%q,"totalOnly":%t,"showAnalysis":true,"questions":[{"officialId":%q,"points":10}]}`, class.ID, time.Now().Add(time.Hour).Format(time.RFC3339), mode, scenario == "total", qid), 201, &paper)
			var attempt studySubmission
			call(student, "POST", fmt.Sprintf("/papers/%d/submissions", paper.ID), "", 200, &attempt)
			sub := fmt.Sprintf("/submissions/%d", attempt.ID)
			exec := func(query string, args ...any) {
				t.Helper()
				if _, err := db.Exec(query, args...); err != nil {
					t.Fatal(err)
				}
			}
			if scenario == "manual" {
				exec("INSERT INTO user_setting(user_id,wrongbook_auto) VALUES (?,0) ON DUPLICATE KEY UPDATE wrongbook_auto=0", student)
			}
			if scenario == "existing" {
				exec("INSERT INTO wrong_book(user_id,question_id,chosen,created_at) VALUES (?,?,'D',UTC_TIMESTAMP(3))", student, qid)
			}
			wrong := "A"
			if paper.Questions[0].Answer == wrong {
				wrong = "B"
			}
			if scenario == "correct" {
				wrong = paper.Questions[0].Answer
			}
			call(student, "POST", sub+"/answers", fmt.Sprintf(`{"question":1,"answer":%q,"base":[""]}`, wrong), 200, nil)
			if scenario == "timeout" {
				exec("UPDATE study_submission SET expires_at=UTC_TIMESTAMP(3) WHERE id=?", attempt.ID)
				call(student, "GET", sub, "", 200, nil)
			} else {
				call(student, "POST", sub+"/submit", "", 200, nil)
			}
			if scenario == "returned" {
				call(teacher, "POST", sub+"/return", "{}", 200, nil)
			}
			if scenario == "corrected" {
				call(student, "POST", "/answers", fmt.Sprintf(`{"questionId":%q,"pick":%q,"submissionId":"00000000-0000-0000-0000-000000000007"}`, qid, paper.Questions[0].Answer), 200, nil)
			}
			if scenario == "removed" {
				exec("INSERT INTO wrong_book(user_id,question_id,chosen,created_at) VALUES (?,?,'D',UTC_TIMESTAMP(3))", student, qid)
				call(student, "DELETE", "/wrongbook/"+qid, "", 200, nil)
			}
			assistantCount := func(want int) {
				t.Helper()
				result, err := queryAssistantLearning(t.Context(), db, &assistantNoteGrant{owner: student}, "practice", io.NopCloser(strings.NewReader(`{"operation":"wrongbook"}`)))
				if err != nil {
					t.Fatal(err)
				}
				data := result.(map[string]any)
				if data["total"] != want {
					t.Fatalf("assistant total %v, want %d", data["total"], want)
				}
				if want == 1 {
					item := data["items"].([]learningQuestionRow)[0].Wrong
					if item.Pick != wrong || item.Source == nil || item.Source.Key != fmt.Sprintf("class:%d", paper.ID) {
						t.Fatalf("wrong assistant source: %+v", item)
					}
				}
			}
			if scenario == "delayed" {
				assistantCount(0)
			}
			var view map[string]any
			call(student, "GET", sub, "", 200, &view)
			if view["grades"] != nil || view["analysis"] != nil || (view["score"] != nil) != (scenario == "total") {
				t.Fatalf("incorrect release: %v", view)
			}
			check := func(want string) {
				t.Helper()
				var snapshot practiceSnapshot
				call(student, "GET", "/me/practice", "", 200, &snapshot)
				if want == "" && len(snapshot.Wrong) == 0 {
					return
				}
				if len(snapshot.Wrong) != 1 || snapshot.Wrong[0].Pick != want || snapshot.Wrong[0].ID != qid {
					t.Fatalf("wrong book: %+v, want %q", snapshot.Wrong, want)
				}
			}
			if scenario == "existing" {
				check("D")
			} else {
				check("")
			}
			var hidden any
			call(student, "POST", sub+"/sync-wrongbook", "", 409, &hidden)
			if hidden != nil {
				t.Fatalf("sync revealed hidden results: %v", hidden)
			}
			exec("UPDATE study_paper SET due_at=UTC_TIMESTAMP(3) WHERE id=?", paper.ID)
			checkSync := func(eligible, added int) {
				t.Helper()
				var result map[string]int
				call(student, "POST", sub+"/sync-wrongbook", "", 200, &result)
				if len(result) != 2 || result["eligible"] != eligible || result["added"] != added {
					t.Fatalf("sync returned %v, want eligible=%d added=%d", result, eligible, added)
				}
			}
			switch scenario {
			case "corrected", "removed":
				assistantCount(0)
				check("")
				checkSync(1, 1)
				check(wrong)
				// A new class mistake after the clear remains eligible.
				call(student, "DELETE", "/wrongbook/"+qid, "", 200, nil)
				exec("UPDATE wrong_book_clear SET cleared_at=UTC_TIMESTAMP(3)-INTERVAL 1 HOUR WHERE user_id=? AND question_id=?", student, qid)
				exec("UPDATE study_submission SET wrong_book_pending=1 WHERE id=?", attempt.ID)
				assistantCount(1)
				check(wrong)
				return
			case "correct":
				checkSync(0, 0)
				check("")
				return
			case "total", "returned":
				assistantCount(0)
				check("")
				call(student, "POST", sub+"/sync-wrongbook", "", 409, nil)
				return
			case "manual":
				assistantCount(0)
				check("")
				checkSync(1, 1)
				checkSync(1, 0)
			case "delayed":
				assistantCount(1)
				var pending bool
				if err := db.QueryRow("SELECT wrong_book_pending FROM study_submission WHERE id=?", attempt.ID).Scan(&pending); err != nil || !pending {
					t.Fatal("read-only assistant consumed pending submission", err)
				}
				exec("CREATE TEMPORARY TABLE wrong_book(user_id BIGINT,question_id VARCHAR(64),chosen CHAR(1) CHECK(chosen='!'),created_at DATETIME(3),event_at DATETIME(3),source_key VARCHAR(32),source_title VARCHAR(100))")
				call(student, "GET", "/me/practice", "", 500, nil)
				exec("DROP TEMPORARY TABLE wrong_book")
			}
			check(wrong)
			if scenario == "delayed" {
				assistantCount(1)
			}
			call(student, "DELETE", "/wrongbook/"+qid, "", 200, nil)
			check("")
		})
	}
}

func TestStudyRosterExport(t *testing.T) {
	db := isolatedDB(t)
	call := fixtureAPI(t, db)
	teacher, student := fixtureUser(t, db), fixtureUser(t, db)
	var class struct{ ID int64 }
	call(teacher, "POST", "/classes", `{"name":"roster","autoApprove":true}`, 201, &class)
	path := fmt.Sprintf("/classes/%d", class.ID)
	defer call(teacher, "DELETE", path, "", 200, nil)
	call(student, "POST", path+"/join", "{}", 200, nil)
	var paper studyPaper
	call(teacher, "POST", "/papers", fmt.Sprintf(`{"title":"roster","kind":"homework","classId":%d,"dueAt":%q,"attemptLimit":10,"releaseMode":"immediate","questions":[{"officialId":"exam-2009-02","points":10}]}`, class.ID, time.Now().Add(time.Hour).Format(time.RFC3339)), 201, &paper)
	list := fmt.Sprintf("/papers/%d/submissions", paper.ID)
	call(student, "GET", list+"?export=all", "", 403, nil)
	for n := 0; n <= 41; n++ {
		if n > 0 {
			if _, err := db.Exec(`INSERT INTO study_submission(paper_id,user_id,attempt_no,started_at,expires_at,submitted_at,answers,returned_at)
				VALUES (?,?,?,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3),UTC_TIMESTAMP(3),JSON_OBJECT(),UTC_TIMESTAMP(3))`, paper.ID, student, n); err != nil {
				t.Fatal(err)
			}
		}
		if n != 0 && n != 20 && n != 21 && n != 41 {
			continue
		}
		var page struct {
			Items   []struct{ Attempt int }
			HasMore bool
		}
		call(teacher, "GET", list+"?page=1", "", 200, &page)
		if len(page.Items) != min(n, 20) || page.HasMore != (n > 20) {
			t.Fatalf("broken roster pagination at %d", n)
		}
		call(teacher, "GET", list+"?export=all", "", 200, &page)
		if len(page.Items) != n || page.HasMore {
			t.Fatalf("incomplete export at %d", n)
		}
		for i, row := range page.Items {
			if row.Attempt != n-i {
				t.Fatalf("unexpected attempt %d at index %d", row.Attempt, i)
			}
		}
	}
}

func TestStudyPaperBatchQueries(t *testing.T) {
	db := isolatedDB(t)
	owner, other := fixtureUser(t, db), fixtureUser(t, db)
	tx, err := db.BeginTx(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	result, err := tx.Exec("INSERT INTO custom_question (owner_id,question_type,subject,difficulty,stem,content) VALUES (?,'judge','数据结构',2,'custom',JSON_OBJECT('answer','true','topics',JSON_ARRAY('栈')))", owner)
	if err != nil {
		t.Fatal(err)
	}
	custom, err := result.LastInsertId()
	if err != nil {
		t.Fatal(err)
	}
	selectCount := func() int {
		var label string
		var n int
		if err := tx.QueryRow("SHOW SESSION STATUS LIKE 'Com_select'").Scan(&label, &n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	for _, n := range []int{1, 20, 60} {
		var picks []paperSelection
		for i := 0; i < n; i++ {
			picks = append(picks, paperSelection{OfficialID: fmt.Sprintf("exam-%d-%02d", 2009+i/40, 40-i%40), Points: i + 1})
		}
		before := selectCount()
		start := time.Now()
		data, points, err := buildPaperSnapshot(t.Context(), tx, owner, picks, false)
		elapsed := time.Since(start)
		if err != nil || points != n*(n+1)/2 {
			t.Fatalf("snapshot: %v, points %d", err, points)
		}
		queries := selectCount() - before
		t.Logf("%d questions: %d SELECTs in %v", n, queries, elapsed)
		if queries != 1 {
			t.Errorf("expected one SELECT, got %d", queries)
		}
		var got []paperQuestion
		if err = json.Unmarshal(data, &got); err != nil || len(got) != n {
			t.Fatal(err, len(got))
		}
		for i, q := range got {
			if q.OfficialID != picks[i].OfficialID || q.Points != i+1 {
				t.Fatal("changed original order or marks")
			}
		}
	}
	c := paperSelection{CustomID: custom, Points: 3}
	o := paperSelection{OfficialID: "exam-2009-02", Points: 2}
	before := selectCount()
	data, _, err := buildPaperSnapshot(t.Context(), tx, owner, []paperSelection{c, o}, false)
	var got []paperQuestion
	if err != nil || selectCount()-before != 2 || json.Unmarshal(data, &got) != nil || len(got) != 2 || got[0].Topic != "栈" || got[0].Answer != "true" || got[1].OfficialID != o.OfficialID {
		t.Fatalf("mixed sources: %v %s", err, data)
	}
	for _, picks := range [][]paperSelection{{o, o}, {c, c}, {{OfficialID: "missing", Points: 1}}, {c}} {
		if _, _, err = buildPaperSnapshot(t.Context(), tx, other, picks, false); err == nil {
			t.Error("accepted invalid picks", picks)
		}
	}
}
