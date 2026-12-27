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

func TestAssistantNoteAndPaperWriteLifecycle(t *testing.T) {
	dsn := os.Getenv("BS_ASSISTANT_AUTH_TEST_DSN")
	if dsn == "" {
		t.Skip("requires a migrated, isolated MySQL fixture")
	}
	readAudit := captureAssistantAudit(t)
	db, err := sql.Open("mysql", dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	ctx := t.Context()
	secret := []byte("assistant-write-test-signing-key")
	web := gin.New()
	assistantConversationRoutes(web, db, secret)
	diaryRoutes(web, db, secret)
	practicePaperRoutes(web, db, secret)
	type actor struct {
		owner, conversation int64
		token               string
	}
	newActor := func() actor {
		t.Helper()
		name := fmt.Sprintf("write-fixture-%d", time.Now().UnixNano())
		result, err := db.ExecContext(ctx, "INSERT INTO "+userTable+" (username,email,password_hash) VALUES (?,?,?)", name, name+"@example.test", "fixture")
		if err != nil {
			t.Fatal(err)
		}
		id, err := result.LastInsertId()
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _, _ = db.Exec("DELETE FROM "+userTable+" WHERE id=?", id) })
		result, err = db.ExecContext(ctx, "INSERT INTO assistant_conversation (owner_id,title,updated_at) VALUES (?,'fixture',UTC_TIMESTAMP(3))", id)
		if err != nil {
			t.Fatal(err)
		}
		conversation, err := result.LastInsertId()
		if err != nil {
			t.Fatal(err)
		}
		token, err := issueToken(id, time.Now(), secret, 0)
		if err != nil {
			t.Fatal(err)
		}
		return actor{owner: id, conversation: conversation, token: token}
	}
	owner, outsider := newActor(), newActor()
	call := func(who actor, method, path, body string, status int, out any) {
		t.Helper()
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer "+who.token)
		req.Header.Set("Content-Type", "application/json")
		res := httptest.NewRecorder()
		web.ServeHTTP(res, req)
		if res.Code != status {
			t.Fatalf("%s %s: got %d, want %d: %s", method, path, res.Code, status, res.Body.String())
		}
		if out != nil {
			if err := json.Unmarshal(res.Body.Bytes(), &struct{ Data any }{Data: out}); err != nil {
				t.Fatal(err)
			}
		}
	}
	messageWithMode := func(who actor, reply assistantReply, autoExecute bool) assistantMessage {
		t.Helper()
		conversation, revision, err := readAssistantConversation(ctx, db, who.owner, who.conversation)
		if err != nil {
			t.Fatal(err)
		}
		prep := &assistantPreparedRun{owner: who.owner, conversation: conversation, revision: revision, autoExecute: autoExecute, message: "验收写操作"}
		prep.activity.Date = "2026-12-23"
		reply.Message = "已准备写操作"
		data, problem, err := validateAndSaveAssistantReply(ctx, db, prep, reply)
		if err != nil || problem != "" {
			t.Fatalf("prepare plan: %s %v", problem, err)
		}
		messages := data["messages"].([]assistantMessage)
		return messages[len(messages)-1]
	}
	message := func(who actor, reply assistantReply) assistantMessage {
		t.Helper()
		return messageWithMode(who, reply, true)
	}
	confirm := func(who, owner actor, pending assistantMessage, action string, status int) assistantMessage {
		t.Helper()
		var result assistantMessage
		path := fmt.Sprintf("/api/assistant/conversations/%d/messages/%d/schedule-changes", owner.conversation, pending.ID)
		call(who, "POST", path, fmt.Sprintf(`{"action":%q,"revision":%d}`, action, pending.ScheduleChanges.Revision), status, &result)
		return result
	}
	makeNote := func(title string) diaryEntry {
		var entry diaryEntry
		call(owner, "POST", "/api/diary/entries", fmt.Sprintf(`{"title":%q,"body":"original","date":"2026-12-23","paper":"cream"}`, title), http.StatusCreated, &entry)
		return entry
	}
	a, b := makeNote("Fixture note A"), makeNote("Fixture note B")
	notePlan := func(who actor, scope, action string, ids string, fields string) assistantMessage {
		return messageWithMode(who, assistantReply{Plan: json.RawMessage(fmt.Sprintf(`{"scope":%q,"action":%q,"ids":[%s]%s}`, scope, action, ids, fields))}, false)
	}
	ids := fmt.Sprintf("%d,%d", a.ID, b.ID)
	pending := notePlan(owner, "active", "edit", ids, `,"append":"fixture append","add_tags":["review"]`)
	if pending.ScheduleChanges.Status != "pending" || len(pending.ScheduleChanges.Items) != 2 {
		t.Fatalf("wanted a two-target preview with automatic execution off: %+v", pending.ScheduleChanges)
	}
	confirm(outsider, owner, pending, "confirm", http.StatusNotFound)
	if forbidden := notePlan(outsider, "active", "delete", fmt.Sprint(a.ID), ""); forbidden.ScheduleChanges != nil || !strings.Contains(forbidden.Content, "不可访问") {
		t.Fatalf("another user obtained a preview: %+v", forbidden)
	}
	for _, id := range []int64{a.ID, b.ID} {
		var entry diaryEntry
		call(owner, "GET", fmt.Sprintf("/api/diary/entries/%d", id), "", http.StatusOK, &entry)
		if entry.Body != "original" {
			t.Fatal("preview mutated note")
		}
	}
	applied := confirm(owner, owner, pending, "confirm", http.StatusOK)
	replay := confirm(owner, owner, pending, "confirm", http.StatusOK)
	if applied.ScheduleChanges.Status != "applied" || replay.ScheduleChanges.Revision != applied.ScheduleChanges.Revision {
		t.Fatalf("confirmation did not replay the durable receipt: %+v %+v", applied, replay)
	}
	for _, id := range []int64{a.ID, b.ID} {
		var entry diaryEntry
		call(owner, "GET", fmt.Sprintf("/api/diary/entries/%d", id), "", http.StatusOK, &entry)
		if strings.Count(entry.Body, "fixture append") != 1 || len(entry.Tags) != 1 || entry.Tags[0] != "review" {
			t.Fatalf("note was not updated exactly once: %+v", entry)
		}
	}
	stale := notePlan(owner, "active", "delete", fmt.Sprint(a.ID), "")
	mixed := notePlan(owner, "active", "edit", ids, `,"append":"partial fixture"`)
	var current diaryEntry
	call(owner, "GET", fmt.Sprintf("/api/diary/entries/%d", a.ID), "", http.StatusOK, &current)
	call(owner, "PATCH", fmt.Sprintf("/api/diary/entries/%d", a.ID), fmt.Sprintf(`{"baseUpdatedAt":%q,"title":"Changed outside assistant","body":"original","date":"2026-12-23","paper":"cream"}`, current.UpdatedAt.Format(time.RFC3339Nano)), http.StatusOK, nil)
	if item := confirm(owner, owner, stale, "confirm", http.StatusOK).ScheduleChanges.Items[0]; item.Status != "failed" {
		t.Fatalf("stale delete applied: %+v", item)
	}
	for range 2 {
		result := confirm(owner, owner, mixed, "confirm", http.StatusOK)
		if !strings.Contains(result.Content, "成功 1 项，失败 1 项") || len(result.ScheduleChanges.Retry) != 0 {
			t.Fatal(result.Content)
		}
	}
	call(owner, "GET", fmt.Sprintf("/api/diary/entries/%d", b.ID), "", http.StatusOK, &current)
	if strings.Count(current.Body, "partial fixture") != 1 {
		t.Fatal("partial success replayed")
	}
	deletion := message(owner, assistantReply{Plan: json.RawMessage(fmt.Sprintf(`{"scope":"active","action":"delete","ids":[%s]}`, ids))})
	if deletion.ScheduleChanges.Status != "applied" {
		t.Fatal("batch note deletion should execute automatically")
	}
	confirm(owner, owner, deletion, "confirm", http.StatusOK)
	var deleted struct{ Items []diaryEntry }
	call(owner, "GET", "/api/diary/entries?scope=deleted", "", http.StatusOK, &deleted)
	if len(deleted.Items) != 2 {
		t.Fatalf("deleted list did not show both notes: %+v", deleted.Items)
	}
	confirm(owner, owner, notePlan(owner, "deleted", "restore", fmt.Sprint(a.ID), ""), "confirm", http.StatusOK)
	confirm(owner, owner, notePlan(owner, "deleted", "purge", fmt.Sprint(b.ID), ""), "confirm", http.StatusOK)
	call(owner, "GET", fmt.Sprintf("/api/diary/entries/%d", b.ID), "", http.StatusNotFound, nil)
	var restored diaryEntry
	call(owner, "GET", fmt.Sprintf("/api/diary/entries/%d", a.ID), "", http.StatusOK, &restored)
	if restored.DeletedAt != nil {
		t.Fatalf("restored note still deleted: %+v", restored)
	}
	createNote := notePlan(owner, "active", "create", "", `,"title":"Fixture assistant note","body":"New note"`)
	if createNote.ScheduleChanges.Status != "pending" {
		t.Fatal("note creation was not previewed")
	}
	createdNote := confirm(owner, owner, createNote, "confirm", http.StatusOK)
	if again := confirm(owner, owner, createNote, "confirm", http.StatusOK); again.ScheduleChanges.Items[0].URL != createdNote.ScheduleChanges.Items[0].URL {
		t.Fatal("note creation retry returned a different entry")
	}
	var active struct{ Items []diaryEntry }
	call(owner, "GET", "/api/diary/entries?scope=active", "", http.StatusOK, &active)
	if len(active.Items) != 2 || active.Items[0].Title != "Fixture assistant note" {
		t.Fatalf("assistant note did not persist once: %+v", active.Items)
	}
	paperTitle := "Fixture practice paper"
	createPaper := assistantPaperRequest{Operation: "create", practicePaperUpdate: practicePaperUpdate{
		Title: &paperTitle, QuestionIDs: []string{"exam-2009-01", "exam-2009-02"}, TimeLimitMinutes: json.RawMessage("25"),
	}}
	paperPlan := messageWithMode(owner, assistantReply{PaperWrites: []assistantPaperRequest{createPaper}}, false)
	if paperPlan.ScheduleChanges.Status != "pending" {
		t.Fatal("paper creation should wait for confirmation with automatic execution off")
	}
	confirm(outsider, owner, paperPlan, "confirm", http.StatusNotFound)
	paperResult := confirm(owner, owner, paperPlan, "confirm", http.StatusOK)
	paperReplay := confirm(owner, owner, paperPlan, "confirm", http.StatusOK)
	paperURL := paperResult.ScheduleChanges.Items[0].URL
	if paperURL == "" || paperReplay.ScheduleChanges.Items[0].URL != paperURL {
		t.Fatalf("paper creation replay returned different results: %+v %+v", paperResult, paperReplay)
	}
	key := strings.TrimPrefix(paperURL, "/practice/papers/")
	var papers struct{ Mine []practicePaper }
	call(owner, "GET", "/api/practice/papers", "", http.StatusOK, &papers)
	if len(papers.Mine) != 1 || papers.Mine[0].Key != key {
		t.Fatalf("paper was not created exactly once: %+v", papers.Mine)
	}
	foreign := message(outsider, assistantReply{PaperWrites: []assistantPaperRequest{{Operation: "delete", Key: key}}})
	if foreign.ScheduleChanges.Items[0].Status != "failed" || foreign.ScheduleChanges.Items[0].PaperTarget != nil {
		t.Fatalf("foreign paper was authorized: %+v", foreign.ScheduleChanges)
	}
	updatedTitle := "Fixture updated paper"
	edit := message(owner, assistantReply{PaperWrites: []assistantPaperRequest{{Operation: "edit", Key: key, practicePaperUpdate: practicePaperUpdate{
		Title: &updatedTitle, Count: json.RawMessage("1"), TimeLimitMinutes: json.RawMessage("null"),
	}}}})
	if edit.ScheduleChanges.Status != "applied" || edit.ScheduleChanges.Items[0].Status != "succeeded" {
		t.Fatal("single-paper edit should execute automatically")
	}
	var updated practicePaper
	call(owner, "GET", "/api/practice/papers/"+key, "", http.StatusOK, &updated)
	if updated.Title != updatedTitle || updated.Count != 1 || updated.TimeLimitMinutes != nil {
		t.Fatalf("web did not observe paper edit: %+v", updated)
	}
	call(owner, "POST", "/api/practice/papers/"+key+"/duplicate", "", http.StatusNotFound, nil)
	deletePlan := message(owner, assistantReply{PaperWrites: []assistantPaperRequest{{Operation: "delete", Key: key}}})
	if deletePlan.ScheduleChanges.Status != "applied" || deletePlan.ScheduleChanges.Items[0].Status != "succeeded" {
		t.Fatal("paper deletion should execute automatically")
	}
	confirm(owner, owner, deletePlan, "confirm", http.StatusOK)
	call(owner, "GET", "/api/practice/papers/"+key, "", http.StatusNotFound, nil)
	call(owner, "GET", "/api/practice/papers", "", http.StatusOK, &papers)
	if len(papers.Mine) != 0 {
		t.Fatalf("unexpected papers after deletion: %+v", papers.Mine)
	}
	batch := message(owner, assistantReply{PaperWrites: []assistantPaperRequest{createPaper, createPaper}})
	if batch.ScheduleChanges.Status != "applied" || batch.ScheduleChanges.Items[0].Status != "succeeded" || batch.ScheduleChanges.Items[1].Status != "succeeded" {
		t.Fatal("batch creation should execute automatically")
	}
	events, rawAudit := readAudit()
	var denied, appliedAudit, replayAudit, foreignPreview bool
	for _, event := range events {
		if event.Source == "confirmation" && event.MessageID == pending.ID && event.ConversationID == owner.conversation {
			denied = denied || (event.ActorID == outsider.owner && event.Status == 404 && event.Result == "not_found_or_denied")
			if event.ActorID == owner.owner && hasAssistantAuditTarget(event, "note", fmt.Sprint(a.ID), "succeeded") {
				appliedAudit = appliedAudit || event.Result == "applied"
				replayAudit = replayAudit || event.Result == "stale_or_replayed"
			}
		}
		foreignPreview = foreignPreview || (event.Source == "turn" && event.MessageID == foreign.ID && event.ActorID == outsider.owner && hasAssistantAuditTarget(event, "paper", key, "failed"))
	}
	if !denied || !appliedAudit || !replayAudit || !foreignPreview || strings.Contains(rawAudit, "fixture append") || strings.Contains(rawAudit, updatedTitle) {
		t.Fatalf("missing or unsafe write audit: denied=%t applied=%t replayed=%t foreignPreview=%t", denied, appliedAudit, replayAudit, foreignPreview)
	}
}
