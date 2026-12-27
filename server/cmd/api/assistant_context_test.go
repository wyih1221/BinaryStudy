package main

import (
	"database/sql"
	"errors"
	"io"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
)

func TestAssistantReferenceOwnership(t *testing.T) {
	db := isolatedDB(t)
	owner, other := fixtureUser(t, db), fixtureUser(t, db)
	exec := func(query string, args ...any) string {
		t.Helper()
		result, err := db.Exec(query, args...)
		if err != nil {
			t.Fatal(err)
		}
		id, err := result.LastInsertId()
		if err != nil {
			t.Fatal(err)
		}
		return strconv.FormatInt(id, 10)
	}
	note := exec("INSERT INTO diary_entry(owner_id,title,body,entry_date,tags,photos) VALUES (?,'最新标题',?,CURDATE(),'[]','[]')", owner, strings.Repeat("新", 3500))
	mind := exec(`INSERT INTO mind_map(owner_id,title,tags,data) VALUES (?,'我的导图','[]','{"nodeData":{"id":"root","topic":"网络"}}')`, owner)
	exec("INSERT INTO wrong_book(user_id,question_id,chosen,created_at) VALUES (?,'exam-2009-01','A',UTC_TIMESTAMP(3))", owner)
	input := []assistantReference{
		{Kind: "note", ID: note, Title: "过期", Content: "伪造正文"},
		{Kind: "mindmap", ID: mind, Content: "伪造大纲"},
		{Kind: "mistake", ID: "exam-2009-01", Content: "伪造题干"},
	}
	for _, ref := range input {
		if result, err := resolveAssistantReferences(t.Context(), db, other, 0, []assistantReference{ref}); !errors.Is(err, sql.ErrNoRows) || result != nil {
			t.Fatalf("cross-account %s: %v", ref.Kind, err)
		}
	}
	refs, err := resolveAssistantReferences(t.Context(), db, owner, 0, append(input, input[0]))
	if err != nil || len(refs) != 3 || refs[0].Title != "最新标题" || len([]rune(refs[0].Content)) != 3500 ||
		!strings.Contains(refs[1].Content, "网络") || !strings.Contains(refs[2].Content, "exam-2009-01") {
		t.Fatalf("authorized snapshot: %v", err)
	}
	exec("UPDATE diary_entry SET deleted_at=UTC_TIMESTAMP(3) WHERE id=?", note)
	if _, err := resolveAssistantReferences(t.Context(), db, owner, 0, input[:1]); !errors.Is(err, sql.ErrNoRows) {
		t.Fatalf("deleted note: %v", err)
	}
	exec("UPDATE "+userTable+" SET session_version=session_version+1 WHERE id=?", owner)
	if result, err := resolveAssistantReferences(t.Context(), db, owner, 0, input[1:]); err == nil || result != nil {
		t.Fatal("revoked session read references")
	}
}

func TestAssistantQuestionMaterials(t *testing.T) {
	db := isolatedDB(t)
	owner := fixtureUser(t, db)
	tools := new(assistantNoteTools)
	created, err := db.Exec("INSERT INTO assistant_conversation(owner_id,title,updated_at) VALUES (?,'context',UTC_TIMESTAMP(3))", owner)
	if err != nil {
		t.Fatal(err)
	}
	conversation, err := created.LastInsertId()
	if err != nil {
		t.Fatal(err)
	}
	token, grant, revoke := tools.grant(owner, 0, conversation)
	defer revoke()
	detail := func(id string) assistantQuestion {
		t.Helper()
		body := io.NopCloser(strings.NewReader(`{"operation":"detail","scope":"official","id":"` + id + `"}`))
		data, err := queryAssistantLearning(t.Context(), db, grant, "questions", body)
		if err != nil {
			t.Fatal(err)
		}
		return data.(assistantQuestion)
	}
	shared := detail("exam-2019-46")
	if !strings.Contains(shared.Stem, "第 45 题公共材料") || !strings.Contains(shared.Stem, "第 46 题") {
		t.Fatal("missing prerequisite")
	}
	images := detail("exam-2009-44").ContextImages
	if len(images) != 2 || !strings.HasSuffix(images[0].Name, "stem-1.png") || !strings.HasSuffix(images[1].Name, "stem-2.png") {
		t.Fatal("incorrect image sequence")
	}
	handler := tools.handler(db)
	for _, status := range []int{200, 401} {
		req := httptest.NewRequest("POST", "/questions", strings.NewReader(`{"operation":"detail","id":"exam-2019-46"}`))
		req.Header.Set("Authorization", "Bearer "+token)
		recorder := httptest.NewRecorder()
		handler.ServeHTTP(recorder, req)
		if recorder.Code != status || strings.Contains(recorder.Body.String(), "公共材料") != (status == 200) {
			t.Fatalf("expected %d, got %d", status, recorder.Code)
		}
		revoke()
	}
}
