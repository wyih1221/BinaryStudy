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

func TestAssistantToolAuthorization(t *testing.T) {
	dsn := os.Getenv("BS_ASSISTANT_AUTH_TEST_DSN")
	if dsn == "" {
		t.Skip("requires a migrated, isolated MySQL assistant authorization fixture")
	}
	readAudit := captureAssistantAudit(t)
	db, err := sql.Open("mysql", dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	ctx := t.Context()
	exec := func(query string, args ...any) sql.Result {
		t.Helper()
		result, err := db.ExecContext(ctx, query, args...)
		if err != nil {
			t.Fatal(err)
		}
		return result
	}
	secret := []byte("assistant-authorization-test-fixture")
	modelKey := make([]byte, 32)
	modelCredential, err := encryptAIKey(modelKey, "fixture-model-key")
	if err != nil {
		t.Fatal(err)
	}
	tools := new(assistantNoteTools)
	gateway := tools.handler(db)
	web := gin.New()
	classRoutes(web, db, secret)
	diaryRoutes(web, db, secret)
	scheduleRoutes(web, db, secret)
	focusRoutes(web, db, secret)
	fortuneRoutes(web, db, secret)
	mindMapRoutes(web, db, secret)
	assistantConversationRoutes(web, db, secret)
	request := func(handler http.Handler, token, method, path, body string, want int) string {
		t.Helper()
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		req.Header.Set("Content-Type", "application/json")
		res := httptest.NewRecorder()
		handler.ServeHTTP(res, req)
		if res.Code != want {
			t.Fatalf("%s %s: got %d, want %d (%s)", method, path, res.Code, want, res.Body.String())
		}
		return res.Body.String()
	}
	responseID := func(body string) int64 {
		t.Helper()
		var result struct{ Data struct{ ID int64 } }
		if err := json.Unmarshal([]byte(body), &result); err != nil || result.Data.ID < 1 {
			t.Fatalf("missing ID: %s (%v)", body, err)
		}
		return result.Data.ID
	}
	prepare := func(login string, conversation, model int64, want int) *assistantPreparedRun {
		t.Helper()
		res := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(res)
		body := fmt.Sprintf(`{"message":"查看我的资料","model":%q}`, fmt.Sprintf("%s%d", customAIModelIDPrefix, model))
		c.Request = httptest.NewRequest("POST", "/api/assistant/conversations", strings.NewReader(body))
		c.Request.Header.Set("Authorization", "Bearer "+login)
		c.Request.Header.Set("Content-Type", "application/json")
		c.Params = gin.Params{{Key: "id", Value: fmt.Sprint(conversation)}}
		prep, ok := prepareAssistantRun(c, ctx, db, secret, modelKey, true, tools)
		if res.Code != want || ok != (want == http.StatusOK) {
			t.Fatalf("prepare assistant turn: got %d, want %d (%s)", res.Code, want, res.Body.String())
		}
		return prep
	}
	type actor struct {
		id, conversation, model int64
		login, tool             string
		revoke                  func()
	}
	newActor := func(role string) actor {
		t.Helper()
		name := fmt.Sprintf("a-%d-%s", time.Now().UnixNano(), role)
		id, err := exec("INSERT INTO "+userTable+" (username,email,password_hash) VALUES (?,?,?)", name, name+"@example.test", "fixture").LastInsertId()
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() {
			if _, err := db.Exec("DELETE FROM "+userTable+" WHERE id=?", id); err != nil {
				t.Error(err)
			}
		})
		login, err := issueToken(id, time.Now(), secret, 0)
		if err != nil {
			t.Fatal(err)
		}
		conversation := responseID(request(web, login, "POST", "/api/assistant/conversations", "{}", http.StatusCreated))
		model, err := exec(`INSERT INTO user_ai_model (user_id,name,base_url,model_id,api_key_enc,enabled)
			VALUES (?,'Fixture','https://example.test/v1','fixture',?,TRUE)`, id, modelCredential).LastInsertId()
		if err != nil {
			t.Fatal(err)
		}
		prep := prepare(login, conversation, model, http.StatusOK)
		t.Cleanup(prep.revoke)
		var payload struct {
			NoteAccess struct{ Token string }
		}
		if err := json.Unmarshal(prep.payload, &payload); err != nil || payload.NoteAccess.Token == "" {
			t.Fatalf("assistant turn did not receive an internal grant: %v", err)
		}
		return actor{id: id, conversation: conversation, model: model, login: login, tool: payload.NoteAccess.Token, revoke: prep.revoke}
	}
	owner, helper, member, outsider := newActor("owner"), newActor("helper"), newActor("member"), newActor("outside")

	noteID := responseID(request(web, owner.login, "POST", "/api/diary/entries", `{"title":"private-test-note","body":"account-owned-content","paper":"cream","date":"2026-01-10"}`, http.StatusCreated))
	readNote := fmt.Sprintf(`{"operation":"read","id":%d,"fields":["body"]}`, noteID)
	if body := request(gateway, owner.tool, "POST", "/notes", readNote, http.StatusOK); !strings.Contains(body, "account-owned-content") {
		t.Fatalf("owner did not receive their note: %s", body)
	}
	request(gateway, outsider.tool, "POST", "/notes", readNote, http.StatusNotFound)
	search := `{"operation":"search","query":"private-test-note"}`
	if mine := request(gateway, owner.tool, "POST", "/notes", search, http.StatusOK); !strings.Contains(mine, "private-test-note") {
		t.Fatalf("owner search did not receive its note: %s", mine)
	}
	if theirs := request(gateway, outsider.tool, "POST", "/notes", search, http.StatusOK); !strings.Contains(theirs, `"notes":[]`) {
		t.Fatalf("search exposed another user's note: %s", theirs)
	}
	request(gateway, "", "POST", "/notes", readNote, http.StatusUnauthorized)
	prepare(outsider.login, owner.conversation, outsider.model, http.StatusNotFound)
	wrongConversation, _, revoke := tools.grant(outsider.id, 0, owner.conversation)
	defer revoke()
	request(gateway, wrongConversation, "POST", "/notes", readNote, http.StatusNotFound)

	mapID, err := insertPersonalMindMap(ctx, db, owner.id, "fixture map", "自定义", "", nil, defaultMindMapData("fixture map"))
	if err != nil {
		t.Fatal(err)
	}
	updateMap := fmt.Sprintf(`{"operation":"update_meta","id":%d,"title":"updated fixture"}`, mapID)
	request(gateway, owner.tool, "POST", "/mindmaps", updateMap, http.StatusOK)
	request(gateway, outsider.tool, "POST", "/mindmaps", fmt.Sprintf(`{"operation":"update_meta","id":%d,"title":"other account"}`, mapID), http.StatusNotFound)
	mapDetail := fmt.Sprintf(`{"operation":"detail","id":%d}`, mapID)
	if body := request(gateway, owner.tool, "POST", "/mindmaps", mapDetail, http.StatusOK); !strings.Contains(body, "updated fixture") {
		t.Fatalf("map owner did not receive the updated map: %s", body)
	}
	request(gateway, outsider.tool, "POST", "/mindmaps", mapDetail, http.StatusNotFound)
	second, _, closeSecond := tools.grant(owner.id, 0, owner.conversation)
	defer closeSecond()
	request(gateway, second, "POST", "/mindmaps", strings.Replace(updateMap, "updated fixture", "concurrent", 1), http.StatusOK)
	request(gateway, owner.tool, "POST", "/mindmaps", updateMap, http.StatusConflict)
	request(gateway, owner.tool, "POST", "/mindmaps", mapDetail, http.StatusOK)
	request(gateway, owner.tool, "POST", "/mindmaps", updateMap, http.StatusOK)
	mapURL := fmt.Sprintf("/api/mind-maps/%d", mapID)
	request(web, outsider.login, "DELETE", mapURL, "", http.StatusNotFound)
	request(web, owner.login, "DELETE", mapURL, "", http.StatusOK)

	const tableID = "deadbeef01234567"
	schedule := `{"revision":0,"document":{"active":"deadbeef01234567","tables":[{"id":"deadbeef01234567","name":"fixture-private-schedule","startDate":"2026-01-05","weeks":1,"periods":[{"start":"08:00","end":"08:45"}],"daysOff":[],"courses":[{"id":"deadbeef01234568","name":"fixture-private-course","color":"#334455","meetings":[{"day":6,"start":1,"end":1,"weeks":[1],"room":"fixture-private-room"}]}]}]}}`
	request(web, owner.login, "PUT", "/api/schedule", schedule, http.StatusOK)
	detail := fmt.Sprintf(`{"operation":"table_detail","table_id":%q}`, tableID)
	if mine := request(gateway, owner.tool, "POST", "/schedule", detail, http.StatusOK); !strings.Contains(mine, "fixture-private-schedule") {
		t.Fatalf("owner detail did not return schedule: %s", mine)
	}
	request(gateway, outsider.tool, "POST", "/schedule", detail, http.StatusBadRequest)
	calendar := `{"date":"2026-01-10"}`
	if mine := request(gateway, owner.tool, "POST", "/calendar", calendar, http.StatusOK); !strings.Contains(mine, "fixture-private-course") || !strings.Contains(mine, "private-test-note") {
		t.Fatalf("owner calendar omitted data: %s", mine)
	}
	if theirs := request(gateway, outsider.tool, "POST", "/calendar", calendar, http.StatusOK); strings.Contains(theirs, "fixture-private-course") || strings.Contains(theirs, "private-test-note") {
		t.Fatalf("calendar exposed another user's data: %s", theirs)
	}

	for _, tc := range []struct{ tool, body, resultKey, businessPath, marker string }{
		{"focus", `{"action":"create","label":"fixture-private-focus","plannedMinutes":25,"actualSeconds":120,"startedAt":"2026-01-01T10:00:00Z","status":"completed"}`, "session", "/api/focus/sessions", "fixture-private-focus"},
		{"fortune", `{"action":"draw","subject":"fixture-private-fortune","wish":"fixture-private-wish"}`, "draw", "/api/fortune/draws", "fixture-private-fortune"},
	} {
		path := "/" + tc.tool
		var created struct{ ID int64 }
		var result map[string]json.RawMessage
		if err := json.Unmarshal([]byte(request(gateway, owner.tool, "POST", path, tc.body, http.StatusOK)), &result); err != nil {
			t.Fatal(err)
		}
		if err := json.Unmarshal(result[tc.resultKey], &created); err != nil || created.ID < 1 {
			t.Fatalf("tool creation did not return ID: %v", err)
		}
		if body := request(gateway, owner.tool, "POST", path, `{"action":"list"}`, http.StatusOK); !strings.Contains(body, tc.marker) {
			t.Fatalf("owner list did not return record: %s", body)
		}
		if body := request(gateway, outsider.tool, "POST", path, `{"action":"list"}`, http.StatusOK); strings.Contains(body, tc.marker) {
			t.Fatalf("another user received a private record: %s", body)
		}
		url := fmt.Sprintf("%s/%d", tc.businessPath, created.ID)
		request(web, outsider.login, "DELETE", url, "", http.StatusNotFound)
		request(web, owner.login, "DELETE", url, "", http.StatusOK)
	}

	classID := responseID(request(web, owner.login, "POST", "/api/classes", `{"name":"Authorization fixture"}`, http.StatusCreated))
	t.Cleanup(func() {
		if _, err := db.Exec("DELETE FROM study_class WHERE id=?", classID); err != nil {
			t.Error(err)
		}
	})
	exec("INSERT INTO study_class_member (class_id,user_id,role) VALUES (?,?,'assistant'),(?,?,'member')", classID, helper.id, classID, member.id)
	classPath := fmt.Sprintf("/api/classes/%d", classID)
	request(web, outsider.login, "POST", classPath+"/join", "{}", http.StatusOK)
	classTool := func(token, operation string, want int) string {
		t.Helper()
		return request(gateway, token, "POST", "/classes", fmt.Sprintf(`{"operation":%q,"class_id":%d}`, operation, classID), want)
	}
	for _, tc := range []struct {
		name           string
		user           actor
		read, requests int
	}{
		{"owner", owner, http.StatusOK, http.StatusOK},
		{"assistant", helper, http.StatusOK, http.StatusOK},
		{"member", member, http.StatusOK, http.StatusForbidden},
		{"outsider", outsider, http.StatusForbidden, http.StatusForbidden},
	} {
		t.Run(tc.name, func(t *testing.T) {
			classTool(tc.user.tool, "detail", tc.read)
			classTool(tc.user.tool, "pending_requests", tc.requests)
			request(web, tc.user.login, "GET", classPath, "", tc.read)
			request(web, tc.user.login, "GET", classPath+"/requests", "", tc.requests)
		})
	}
	if body := request(gateway, outsider.tool, "POST", "/classes", `{"operation":"mine"}`, http.StatusOK); !strings.Contains(body, `"items":[]`) {
		t.Fatalf("non-member's own class list is not empty: %s", body)
	}
	if body := request(gateway, member.tool, "POST", "/classes", `{"operation":"mine"}`, http.StatusOK); !strings.Contains(body, "Authorization fixture") {
		t.Fatalf("member's class missing: %s", body)
	}
	request(web, owner.login, "PATCH", fmt.Sprintf("%s/members/%d", classPath, helper.id), `{"role":"member"}`, http.StatusOK)
	classTool(helper.tool, "pending_requests", http.StatusForbidden)
	classTool(helper.tool, "detail", http.StatusOK)
	leaderboard := fmt.Sprintf(`{"operation":"leaderboard","scope":"class","class_id":%d}`, classID)
	request(gateway, member.tool, "POST", "/stats", leaderboard, http.StatusOK)
	request(gateway, outsider.tool, "POST", "/stats", leaderboard, http.StatusForbidden)

	request(web, member.login, "DELETE", fmt.Sprintf("/api/assistant/conversations/%d", member.conversation), "", http.StatusOK)
	classTool(member.tool, "detail", http.StatusNotFound)
	outsider.revoke()
	classTool(outsider.tool, "mine", http.StatusUnauthorized)
	exec("UPDATE "+userTable+" SET session_version=session_version+1 WHERE id=?", owner.id)
	for _, resource := range assistantGatewayResources {
		request(gateway, owner.tool, "POST", "/"+resource, "{}", http.StatusUnauthorized)
	}
	request(web, owner.login, "GET", classPath, "", http.StatusUnauthorized)
	var allow, refuse bool
	events, rawAudit := readAudit()
	for _, e := range events {
		if e.Resource == "notes" && e.Operation == "read" && hasAssistantAuditTarget(e, "note", fmt.Sprint(noteID), "") {
			allow = allow || (e.ActorID == owner.id && e.ConversationID == owner.conversation && e.Status == 200 && e.TraceID != "")
			refuse = refuse || (e.ActorID == outsider.id && e.Status == 404 && e.Result == "not_found_or_denied")
		}
	}
	if !allow || !refuse {
		t.Fatalf("missing authorized or denied note audit: allowed=%v refused=%v", allow, refuse)
	}
	for _, secret := range []string{owner.login, owner.tool, "account-owned-content", "private-test-note", "fixture-private-wish", "fixture-private-focus", "fixture-private-room"} {
		if strings.Contains(rawAudit, secret) {
			t.Fatal("structured audit included credentials or private content")
		}
	}
}
