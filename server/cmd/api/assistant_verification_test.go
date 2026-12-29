package main

import (
	"crypto/rand"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

func checkStaleNote(t *testing.T, db *sql.DB, owner int64) {
	t.Helper()
	tx, err := db.BeginTx(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	var input assistantNoteEditInput
	if err := tx.QueryRow("SELECT id,updated_at FROM diary_entry WHERE owner_id=?", owner).Scan(&input.ID, &input.readAt); err != nil {
		t.Fatal(err)
	}
	title := "新标题"
	input.Title = &title
	var answer assistantMessage
	if err := previewAssistantNoteEdit(t.Context(), tx, owner, input, &answer); err != nil {
		t.Fatal(err)
	}
	var edit assistantNoteEdit
	if err := json.Unmarshal(answer.NoteEdit, &edit); err != nil {
		t.Fatal(err, answer.Content)
	}
	if _, err := tx.Exec("UPDATE diary_entry SET body='changed' WHERE id=?", input.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := applyAssistantNoteEdit(t.Context(), tx, owner, input.ID, edit); !errors.Is(err, errAssistantNoteEditStale) {
		t.Fatal("stale preview", err)
	}
}

func TestWriteReceiptAfterLostResponse(t *testing.T) {
	db := isolatedDB(t)
	owner := fixtureUser(t, db)
	row, err := db.Exec("INSERT INTO assistant_conversation(owner_id,title,updated_at) VALUES (?,'receipt',UTC_TIMESTAMP(3))", owner)
	if err != nil {
		t.Fatal(err)
	}
	id, err := row.LastInsertId()
	if err != nil {
		t.Fatal(err)
	}
	tools := new(assistantNoteTools)
	gateway := tools.handler(db)
	token, _, revoke := tools.grant(owner, 0, id)
	post := func(path string, want int) string {
		t.Helper()
		req := httptest.NewRequest("POST", path, strings.NewReader(`{"action":"create","label":"receipt","plannedMinutes":25,"actualSeconds":120,"startedAt":"2026-01-01T10:00:00Z","status":"completed"}`))
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("X-Assistant-Write", "test")
		res := httptest.NewRecorder()
		gateway.ServeHTTP(res, req)
		if res.Code != want {
			t.Fatalf("%s %d %s", path, res.Code, res.Body)
		}
		return res.Body.String()
	}
	original := post("/focus", 200)
	if got := post("/write-receipt", 200); got != original || !strings.Contains(got, `"actualSeconds":120`) {
		t.Fatal(got)
	}
	post("/focus", 409)
	revoke()
	post("/write-receipt", 401)
	var count int
	if err := db.QueryRow("SELECT COUNT(*) FROM focus_session WHERE owner_id=?", owner).Scan(&count); err != nil || count != 1 {
		t.Fatal(count, err)
	}
}

type gradeTransport func(*http.Request) (*http.Response, error)

func (f gradeTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestReviewedGradeRetryAndConcurrentSubmission(t *testing.T) {
	db := isolatedDB(t)
	owner := fixtureUser(t, db)
	secret, key := []byte("test"), make([]byte, 32)
	token, err := issueToken(owner, time.Now(), secret, 0)
	if err != nil {
		t.Fatal(err)
	}
	enc, err := encryptAIKey(key, "fixture")
	if err != nil {
		t.Fatal(err)
	}
	exec := func(query string, args ...any) sql.Result {
		t.Helper()
		result, err := db.Exec(query, args...)
		if err != nil {
			t.Fatal(err)
		}
		return result
	}
	model, err := exec("INSERT INTO user_ai_model(user_id,name,base_url,model_id,api_key_enc,enabled) VALUES (?,'Selected','https://example.test/v1','selected',?,TRUE)", owner, enc).LastInsertId()
	if err != nil {
		t.Fatal(err)
	}
	exec("INSERT INTO user_setting(user_id,practice_grading_model) VALUES(?,?)", owner, fmt.Sprintf("%s%d", customAIModelIDPrefix, model))
	id := rand.Text()
	const q = "exam-2025-41"
	exec("INSERT INTO practice_attempt(id,user_id,paper_key,paper_title,question_ids,submitted_at) VALUES (?,?,'test','fixture',JSON_ARRAY(?),UTC_TIMESTAMP(3))", id, owner, q)
	exec("INSERT INTO practice_written_answer(attempt_id,question_id,parts) VALUES (?,?,JSON_ARRAY('a','b','c'))", id, q)
	endpoint := practiceWrittenGradeEndpoint(db, secret, key, true)
	submit := func(want int) string {
		t.Helper()
		res := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(res)
		c.Params = gin.Params{{Key: "id", Value: id}, {Key: "question", Value: q}}
		c.Request = httptest.NewRequest("POST", "/", nil)
		c.Request.Header.Set("Authorization", "Bearer "+token)
		endpoint(c)
		if res.Code != want {
			t.Fatalf("got %d want %d %s", res.Code, want, res.Body)
		}
		return res.Body.String()
	}
	old := http.DefaultTransport
	defer func() { http.DefaultTransport = old }()
	calls := 0
	http.DefaultTransport = gradeTransport(func(r *http.Request) (*http.Response, error) {
		calls++
		if calls > 2 {
			t.Fatal("duplicate grading")
		}
		var input struct {
			Model            string
			SupportsThinking *bool
		}
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil || input.Model != "selected" || input.SupportsThinking == nil {
			t.Fatal(input, err)
		}
		submit(409)
		data := `{"parts":[{"number":1,"score":4,"maxScore":4,"feedback":"等价"},{"number":2,"score":7,"maxScore":7,"feedback":"正确"},{"number":3,"score":2,"maxScore":2,"feedback":"正确"}]}`
		if calls == 2 {
			data = strings.Replace(data, "{", `{"reviewedParts":[1,2,3],`, 1)
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(data))}, nil
	})
	submit(502)
	for range 2 {
		body := submit(200)
		if !strings.Contains(body, "等价") || !strings.Contains(body, `"score":13`) {
			t.Fatal(body)
		}
	}
	if calls != 2 {
		t.Fatal(calls)
	}
}
