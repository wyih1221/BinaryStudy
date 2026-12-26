package main

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

func TestDeferredPracticeKeepsOnlyFinalAnswers(t *testing.T) {
	dsn := os.Getenv("BS_ASSISTANT_AUTH_TEST_DSN")
	if dsn == "" {
		t.Skip("requires an isolated MySQL database with the practice migrations")
	}
	db, err := sql.Open("mysql", dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	name := fmt.Sprintf("mock-exam-%d", time.Now().UnixNano())
	row, err := db.ExecContext(t.Context(), "INSERT INTO "+userTable+" (username,email,password_hash) VALUES (?,?,?)", name, name+"@example.test", "fixture")
	if err != nil {
		t.Fatal(err)
	}
	owner, err := row.LastInsertId()
	if err != nil {
		t.Fatal(err)
	}
	defer db.Exec("DELETE FROM "+userTable+" WHERE id=?", owner)
	secret := []byte("practice-draft-fixture")
	token, err := issueToken(owner, time.Now(), secret, 0)
	if err != nil {
		t.Fatal(err)
	}
	router := gin.New()
	router.GET("/api/me", currentUser(db, secret))
	accountRoutes(router, db, secret)
	practiceRoutes(router, db, secret)
	practicePaperRoutes(router, db, secret)
	call := func(method, path, body string, status int, out any) {
		t.Helper()
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", "application/json")
		res := httptest.NewRecorder()
		router.ServeHTTP(res, req)
		if res.Code != status {
			t.Fatalf("%s %s: want %d, got %d %s", method, path, status, res.Code, res.Body.String())
		}
		if out != nil {
			if err := json.Unmarshal(res.Body.Bytes(), &struct{ Data any }{Data: out}); err != nil {
				t.Fatal(err)
			}
		}
	}
	var user registeredUser
	call("GET", "/api/me", "", 200, &user)
	if user.Settings.AutoExpandAnalysis {
		t.Fatal("analysis preference enabled by default")
	}
	call("PATCH", "/api/me/settings", `{"autoExpandAnalysis":true}`, 200, &user)
	if !user.Settings.AutoExpandAnalysis {
		t.Fatal("analysis preference was not saved")
	}

	var paper practicePaper
	call("POST", "/api/practice/papers", `{"title":"Mock exam","questionIds":["exam-2009-02","exam-2010-01","exam-2027-41"],"settings":{"gradingMode":"after_submit","autoExpandAnalysis":false}}`, 201, &paper)
	var attempt practiceAttempt
	call("POST", "/api/practice/papers/"+paper.Key+"/attempts", "", 200, &attempt)
	path := "/api/practice/attempts/" + attempt.ID
	call("GET", path, "", 200, &attempt)
	var detailed struct {
		QuestionIDs []string          `json:"questionIds"`
		Questions   []catalogQuestion `json:"questions"`
	}
	call("GET", path+"?includeQuestions=true", "", 200, &detailed)
	if len(detailed.Questions) != len(attempt.QuestionIDs) || len(detailed.QuestionIDs) != len(attempt.QuestionIDs) {
		t.Fatalf("expected question details for each question in the attempt")
	}
	for index, id := range attempt.QuestionIDs {
		if detailed.Questions[index].ID != id || detailed.QuestionIDs[index] != id {
			t.Fatalf("question details are out of order at index %d", index)
		}
	}
	answer := func(question, pick string, sequence, status int) {
		t.Helper()
		var result struct{ Result practiceChange }
		call("POST", "/api/answers", fmt.Sprintf(`{"questionId":%q,"pick":%q,"submissionId":"00000000-0000-0000-0000-%012d","roundId":%q}`,
			question, pick, sequence, attempt.ID), status, &result)
		if result.Result.OK || result.Result.AddedToWrong || result.Result.RemovedFromWrong {
			t.Fatalf("draft response exposed grading: %+v", result.Result)
		}
	}
	first, second := "exam-2009-02", "exam-2010-01"
	answer(first, "C", 1, 200)
	answer(first, "A", 2, 200)
	answer(first, "C", 1, 200)
	answer(second, "A", 3, 200)
	answer(second, "D", 4, 200)
	call("PUT", path+"/written/exam-2027-41", `{"parts":["idea",""],"base":[]}`, 200, nil)
	call("GET", path, "", 200, &attempt)
	if attempt.Submitted || attempt.Answers[first].Pick != "A" || attempt.Answers[second].Pick != "D" || attempt.Answers[second].OK != nil {
		t.Fatalf("incorrect in-progress state: %+v", attempt.Answers)
	}
	if settings := attempt.Paper.Settings; settings == nil || settings.AutoExpandAnalysis == nil || *settings.AutoExpandAnalysis {
		t.Fatalf("explicit paper preference did not survive snapshot: %+v", settings)
	}
	var papers struct{ Attempts []practiceAttemptSummary }
	call("GET", "/api/practice/papers", "", 200, &papers)
	if len(papers.Attempts) != 1 || papers.Attempts[0].Done != 3 || papers.Attempts[0].ChoiceDone != 0 || papers.Attempts[0].Correct != 0 {
		t.Fatalf("incorrect in-progress summary: %+v", papers.Attempts)
	}
	var practice practiceSnapshot
	call("GET", "/api/me/practice", "", 200, &practice)
	if len(practice.Answers) != 0 || len(practice.Wrong) != 0 {
		t.Fatalf("draft answers reached study records: %+v", practice)
	}
	for range 2 {
		call("POST", path+"/submit", "", 200, &attempt)
		if !attempt.Submitted || attempt.Answers[first].OK == nil || *attempt.Answers[first].OK || attempt.Answers[second].OK == nil || !*attempt.Answers[second].OK {
			t.Fatalf("only the last picks should be graded: %+v", attempt.Answers)
		}
	}
	answer(first, "C", 5, 409)
	call("GET", "/api/practice/papers", "", 200, &papers)
	if len(papers.Attempts) != 1 || papers.Attempts[0].Done != 3 || papers.Attempts[0].ChoiceDone != 2 || papers.Attempts[0].Correct != 1 {
		t.Fatalf("incorrect final summary: %+v", papers.Attempts)
	}
	call("GET", "/api/me/practice", "", 200, &practice)
	if len(practice.Wrong) != 1 || practice.Wrong[0].ID != first || practice.Wrong[0].Pick != "A" {
		t.Fatalf("only final wrong answers should enter the wrong book: %+v", practice.Wrong)
	}
}
