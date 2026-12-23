package main

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

func TestPracticeCoachLifecycle(t *testing.T) {
	dsn := os.Getenv("BS_ASSISTANT_AUTH_TEST_DSN")
	if password := os.Getenv("BS_COACH_FIXTURE_PASSWORD"); dsn == "" && password != "" {
		dsn = "root:" + password + "@tcp(127.0.0.1:3397)/coach_test?parseTime=true"
	}
	if dsn == "" {
		t.Skip("requires the isolated MySQL coach fixture")
	}
	db, err := sql.Open("mysql", dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	ctx := t.Context()
	exec := func(query string, args ...any) sql.Result {
		result, err := db.ExecContext(ctx, query, args...)
		if err != nil {
			t.Fatal(err)
		}
		return result
	}
	newOwner := func(suffix string) int64 {
		name := fmt.Sprintf("coach-test-%d-%s", time.Now().UnixNano(), suffix)
		id, err := exec("INSERT INTO "+userTable+" (username,email,password_hash) VALUES (?,?,?)", name, name+"@example.test", "fixture").LastInsertId()
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	owner, other := newOwner("owner"), newOwner("other")
	defer db.Exec("DELETE FROM "+userTable+" WHERE id IN (?,?)", owner, other)
	for _, id := range []string{"exam-2009-02", "exam-2010-01", "exam-2009-33"} {
		exec(`INSERT INTO answer_record (user_id,question_id,submission_id,chosen,is_correct,created_at)
			VALUES (?,?,UUID(),'A',0,UTC_TIMESTAMP(3))`, owner, id)
	}
	coach := func(userID int64, operation string) coachSnapshot {
		result, err := handleAssistantPracticeCoach(ctx, db, &assistantNoteGrant{owner: userID},
			io.NopCloser(strings.NewReader(fmt.Sprintf(`{"operation":%q}`, operation))))
		if err != nil {
			t.Fatal(err)
		}
		return result.(coachSnapshot)
	}
	baseline := coach(owner, "inspect")
	if target := baseline.Target; target == nil || target.Topic != "入栈出栈序列" || target.Missed != 2 {
		t.Fatalf("wrong diagnosis: %+v", target)
	}
	paper := coach(owner, "create").Latest
	if paper == nil || len(paper.Questions) != 2 {
		t.Fatalf("missing practice paper: %+v", paper)
	}
	if retry := coach(owner, "create").Latest; retry == nil || retry.PaperKey != paper.PaperKey {
		t.Fatalf("retry created a different paper: %+v", retry)
	}
	if private := coach(other, "inspect"); private.Latest != nil || private.Target != nil {
		t.Fatalf("another account received private data: %+v", private)
	}

	secret := []byte("coach-fixture")
	router := gin.New()
	practicePaperRoutes(router, db, secret)
	practiceRoutes(router, db, secret)
	call := func(method, path, body string, out any) {
		token, err := issueToken(owner, time.Now(), secret, 0)
		if err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", "application/json")
		response := httptest.NewRecorder()
		router.ServeHTTP(response, req)
		if response.Code != 200 {
			t.Fatalf("%s %s: %d %s", method, path, response.Code, response.Body.String())
		}
		if out != nil {
			payload := struct{ Data any }{Data: out}
			if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
				t.Fatal(err)
			}
		}
	}
	var attempt struct{ ID string }
	call("POST", "/api/practice/papers/"+paper.PaperKey+"/attempts", "", &attempt)
	call("POST", "/api/answers", fmt.Sprintf(`{"questionId":"exam-2009-02","pick":"C","submissionId":"00000000-0000-0000-0000-000000000001","roundId":%q}`, attempt.ID), nil)
	call("POST", "/api/answers", fmt.Sprintf(`{"questionId":"exam-2010-01","pick":"D","submissionId":"00000000-0000-0000-0000-000000000002","roundId":%q}`, attempt.ID), nil)
	call("POST", "/api/practice/attempts/"+attempt.ID+"/submit", "", nil)

	after := coach(owner, "inspect")
	if last := after.Latest; last == nil || !last.Reviewed || last.Compared != 2 || last.Correct != 2 {
		t.Fatalf("wrong reassessment: %+v", last)
	}
	if target := after.Target; target == nil || target.Topic != "OSI模型" {
		t.Fatalf("recommendation did not adapt to new answers: %+v", target)
	}
}
