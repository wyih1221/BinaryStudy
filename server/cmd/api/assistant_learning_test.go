package main

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

func TestAssistantLearningQueries(t *testing.T) {
	dsn := os.Getenv("BS_ASSISTANT_AUTH_TEST_DSN")
	if dsn == "" {
		t.Skip("requires a migrated, isolated MySQL fixture")
	}
	db, err := sql.Open("mysql", dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	exec := func(query string, args ...any) int64 {
		t.Helper()
		result, err := db.ExecContext(t.Context(), query, args...)
		if err != nil {
			t.Fatal(err)
		}
		id, err := result.LastInsertId()
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	secret := []byte("isolated-query-test-signing-key")
	tools := new(assistantNoteTools)
	gateway := tools.handler(db)
	web := gin.New()
	customQuestionRoutes(web, db, secret)
	practiceRoutes(web, db, secret)
	practicePaperRoutes(web, db, secret)
	diaryRoutes(web, db, secret)
	statsRoutes(web, db, secret)
	classRoutes(web, db, secret)
	createActor := func() (owner int64, session, tool string) {
		name := fmt.Sprintf("q-%d", time.Now().UnixNano())
		owner = exec("INSERT INTO "+userTable+" (username,email,password_hash) VALUES (?,?,?)", name, name+"@example.test", "fixture")
		t.Cleanup(func() { _, _ = db.Exec("DELETE FROM "+userTable+" WHERE id=?", owner) })
		conversation := exec("INSERT INTO assistant_conversation(owner_id,title,updated_at) VALUES (?,'fixture',UTC_TIMESTAMP(3))", owner)
		session, err := issueToken(owner, time.Now(), secret, 0)
		if err != nil {
			t.Fatal(err)
		}
		tool, _, revoke := tools.grant(owner, 0, conversation)
		t.Cleanup(revoke)
		return owner, session, tool
	}
	owner, session, tool := createActor()
	_, _, other := createActor()
	call := func(handler http.Handler, token, method, path, body string, status int) string {
		t.Helper()
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", "application/json")
		res := httptest.NewRecorder()
		handler.ServeHTTP(res, req)
		if res.Code != status {
			t.Fatalf("%s %s (%s): got %d, want %d: %s", method, path, body, res.Code, status, res.Body.String())
		}
		return strings.TrimSpace(res.Body.String())
	}
	api := func(method, path, body string, status int) string {
		t.Helper()
		var result struct{ Data json.RawMessage }
		if err := json.Unmarshal([]byte(call(web, session, method, path, body, status)), &result); err != nil {
			t.Fatal(err)
		}
		return string(result.Data)
	}
	var questionID string
	if err := db.QueryRowContext(t.Context(), `SELECT question_id FROM practice_question_topic
		GROUP BY question_id HAVING COUNT(*)>1 ORDER BY question_id LIMIT 1`).Scan(&questionID); err != nil {
		t.Fatal(err)
	}
	exec(`INSERT INTO answer_record(user_id,question_id,submission_id,chosen,is_correct,created_at)
		VALUES (?,?,UUID(),'A',0,UTC_TIMESTAMP(3))`, owner, questionID)
	exec(`INSERT INTO wrong_book(user_id,question_id,chosen,created_at) VALUES (?,?,'A',UTC_TIMESTAMP(3))`, owner, questionID)
	evidence := func(token, keyword, dates string) map[string][]studyEvidence {
		t.Helper()
		body := fmt.Sprintf(`{"operation":"evidence","keyword":%q%s}`, keyword, dates)
		var res struct{ Notes, Attempts, Wrong []studyEvidence }
		if err := json.Unmarshal([]byte(call(gateway, token, "POST", "/stats", body, 200)), &res); err != nil {
			t.Fatal(err)
		}
		return map[string][]studyEvidence{"notes": res.Notes, "attempts": res.Attempts, "wrong": res.Wrong}
	}
	sample := evidence(tool, questionID, "")
	if len(sample["attempts"]) != 1 || len(sample["wrong"]) != 1 || *sample["attempts"][0].Correct || sample["wrong"][0].QuestionID != questionID {
		t.Fatal(sample)
	}
	if otherSample := evidence(other, questionID, ""); len(otherSample["attempts"])+len(otherSample["wrong"]) != 0 {
		t.Fatal(otherSample)
	}
	if past := evidence(tool, questionID, `,"to_date":"2000-01-01"`); len(past["attempts"])+len(past["wrong"]) != 0 {
		t.Fatal(past)
	}
	note := exec(`INSERT INTO diary_entry(owner_id,title,body,entry_date,paper,mood,tags,photos,created_at,updated_at)
		VALUES (?,'Fixture note','body','2026-12-22','cream','',JSON_ARRAY('fixture'),JSON_ARRAY(),UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))`, owner)
	custom := api("POST", "/api/questions", `{"type":"judge","subject":"数据结构","difficulty":2,"stem":"Fixture custom","topics":["栈"],"answer":"true","analysis":"fixture"}`, http.StatusCreated)
	if notes := evidence(tool, "Fixture", `,"from_date":"2026-12-22","to_date":"2026-12-22"`)["notes"]; len(notes) != 1 || notes[0].NoteID != note {
		t.Fatal(notes)
	}
	evidence(tool, "二叉树", "")
	var customID struct{ ID int64 }
	if err := json.Unmarshal([]byte(custom), &customID); err != nil || customID.ID == 0 {
		t.Fatalf("custom question missing: %s", custom)
	}
	for _, tc := range []struct{ path, body, webPath string }{
		{"/questions", fmt.Sprintf(`{"operation":"detail","scope":"custom","id":"%d"}`, customID.ID), fmt.Sprintf("/api/me/questions/%d", customID.ID)},
		{"/stats", `{"operation":"summary"}`, "/api/stats/summary"},
		{"/stats", `{"operation":"heatmap","days":7}`, "/api/stats/heatmap?days=7"},
		{"/stats", `{"operation":"weak"}`, "/api/stats/weak"},
		{"/stats", `{"operation":"leaderboard","metric":"count"}`, "/api/leaderboard?metric=count"},
	} {
		got := call(gateway, tool, "POST", tc.path, tc.body, http.StatusOK)
		if want := api("GET", tc.webPath, "", http.StatusOK); got != want {
			t.Errorf("%s: got %s, want %s", tc.webPath, got, want)
		}
	}
	call(gateway, tool, "POST", "/questions", `{"operation":"list","scope":"official","years":[2009],"types":["选择题"],"page":2}`, http.StatusOK)
	call(gateway, tool, "POST", "/questions", `{"operation":"list","scope":"custom","keyword":"Fixture"}`, http.StatusOK)
	var paper practicePaper
	if raw := api("POST", "/api/practice/papers", `{"title":"Fixture paper","questionIds":["exam-2009-02"]}`, http.StatusCreated); json.Unmarshal([]byte(raw), &paper) != nil || paper.Key == "" {
		t.Fatalf("personal paper missing: %s", raw)
	}
	for _, tc := range []struct {
		keyword    string
		page, want int
	}{{"Fixture paper", 1, 1}, {"no-such-title", 1, 0}, {"Fixture paper", 999, 0}} {
		var result struct {
			Items []practicePaper
			Page  int
		}
		raw := call(gateway, tool, "POST", "/practice", fmt.Sprintf(`{"operation":"papers","keyword":%q,"page":%d}`, tc.keyword, tc.page), http.StatusOK)
		if json.Unmarshal([]byte(raw), &result) != nil || result.Page != tc.page || len(result.Items) != tc.want || tc.want == 1 && result.Items[0].Key != paper.Key {
			t.Fatal(raw)
		}
	}
	if mine := call(gateway, tool, "POST", "/practice", fmt.Sprintf(`{"operation":"paper","id":%q}`, paper.Key), http.StatusOK); mine != api("GET", "/api/practice/papers/"+paper.Key, "", http.StatusOK) {
		t.Errorf("personal paper contents differ from web: %s", mine)
	}
	call(gateway, other, "POST", "/practice", fmt.Sprintf(`{"operation":"paper","id":%q}`, paper.Key), http.StatusNotFound)
	var summary struct{ TotalCount int }
	if raw := api("GET", "/api/stats/summary", "", http.StatusOK); json.Unmarshal([]byte(raw), &summary) != nil || summary.TotalCount != 1 {
		t.Fatalf("one answer with multiple topics counted incorrectly: %s", raw)
	}
	for _, operation := range []string{"records", "wrongbook"} {
		body := fmt.Sprintf(`{"operation":%q}`, operation)
		mine := call(gateway, tool, "POST", "/practice", body, http.StatusOK)
		if !strings.Contains(mine, questionID) {
			t.Errorf("%s omitted the recorded question: %s", operation, mine)
		}
		if theirs := call(gateway, other, "POST", "/practice", body, http.StatusOK); !strings.Contains(theirs, `"items":[]`) {
			t.Errorf("%s disclosed another user's data: %s", operation, theirs)
		}
	}
	call(gateway, other, "POST", "/questions", fmt.Sprintf(`{"operation":"detail","scope":"custom","id":"%d"}`, customID.ID), http.StatusNotFound)
	if mine := call(gateway, tool, "POST", "/note-list", `{"scope":"active","tag":"fixture"}`, http.StatusOK); !strings.Contains(mine, "Fixture note") {
		t.Errorf("note list omitted the matching note: %s", mine)
	}
	if theirs := call(gateway, other, "POST", "/note-list", `{"scope":"active"}`, http.StatusOK); !strings.Contains(theirs, `"items":[]`) {
		t.Errorf("note list disclosed another user's data: %s", theirs)
	}
	call(gateway, other, "POST", "/notes", fmt.Sprintf(`{"operation":"read","id":%d}`, note), http.StatusNotFound)
	api("DELETE", fmt.Sprintf("/api/diary/entries/%d", note), "", http.StatusOK)
	if trash := call(gateway, tool, "POST", "/notes", fmt.Sprintf(`{"operation":"read","scope":"deleted","id":%d,"fields":["body"]}`, note), http.StatusOK); !strings.Contains(trash, `"body":"body"`) {
		t.Errorf("deleted note details missing: %s", trash)
	}
	call(gateway, other, "POST", "/notes", fmt.Sprintf(`{"operation":"read","scope":"deleted","id":%d}`, note), http.StatusNotFound)
}
