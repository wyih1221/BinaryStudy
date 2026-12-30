package main

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

func TestAssistantAttachmentAccess(t *testing.T) {
	db := isolatedDB(t)
	owner, other := fixtureUser(t, db), fixtureUser(t, db)
	router := gin.New()
	key := []byte("test")
	assistantAttachmentRoutes(router, db, key)
	const path = "/api/assistant/attachments"
	request := func(user int64, method, suffix, body string, status int) assistantReference {
		t.Helper()
		token, err := issueToken(user, time.Now(), key, 0)
		if err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest(method, path+suffix, strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer "+token)
		r := httptest.NewRecorder()
		router.ServeHTTP(r, req)
		var result struct{ Data assistantReference }
		if r.Code != status || json.Unmarshal(r.Body.Bytes(), &result) != nil {
			t.Fatalf("%d %.200s", r.Code, r.Body.String())
		}
		return result.Data
	}
	request(owner, "POST", "?name=big.txt", strings.Repeat("a", assistantFileMaxBytes+1), 400)
	for _, size := range []int{8001, 12001, 100000, 100001} {
		text := strings.Repeat("😀", size-7) + "[内容已截断]"
		if size > 100000 {
			request(owner, "POST", "?name=test.txt", text, 400)
			continue
		}
		ref := request(owner, "POST", "?name=test.txt", text, 200)
		if ref.Content != "" || ref.Chars != size || ref.Status != "ready" || len(ref.ID) != 32 {
			t.Fatalf("%+v", ref)
		}
		if request(owner, "GET", "/"+ref.ID, "", 200).Content != text {
			t.Fatal("preview differs")
		}
		request(other, "GET", "/"+ref.ID, "", 404)
		if _, err := resolveAssistantReferences(t.Context(), db, other, 0, []assistantReference{ref}); err == nil {
			t.Fatal("cross-user file")
		}
		grant := &assistantNoteGrant{owner: owner}
		q := attachmentQuery{ID: ref.ID, Limit: 701}
		if _, err := grant.readAttachment(t.Context(), db, q); err == nil {
			t.Fatal("unreferenced file")
		}
		grant.attachments = map[string]assistantReference{ref.ID: ref}
		var restored strings.Builder
		for q.Offset < size {
			part, err := grant.readAttachment(t.Context(), db, q)
			if err != nil || part.Start != q.Offset || part.End <= part.Start || part.End-part.Start > q.Limit {
				t.Fatal(err, part)
			}
			restored.WriteString(part.Text)
			q.Offset = part.End
		}
		if restored.String() != text {
			t.Fatal("chunk gap")
		}
	}
	if assistantMessageLimit != 50000 {
		t.Fatal(assistantMessageLimit)
	}
}

func TestAssistantAttachmentLifecycle(t *testing.T) {
	db := isolatedDB(t)
	owner := fixtureUser(t, db)
	ctx := t.Context()
	r, err := db.Exec("INSERT INTO assistant_conversation(owner_id,title,updated_at) VALUES(?,'附件',UTC_TIMESTAMP(3))", owner)
	if err != nil {
		t.Fatal(err)
	}
	id, err := r.LastInsertId()
	if err != nil {
		t.Fatal(err)
	}
	first, second := strings.Repeat("b", 32), strings.Repeat("c", 32)
	for _, key := range []string{first, second} {
		if _, err = db.Exec("INSERT INTO assistant_attachment VALUES(?,?,'试卷.txt','材料',2,'ready',UTC_TIMESTAMP(3)-INTERVAL 2 DAY)", key, owner); err != nil {
			t.Fatal(err)
		}
	}
	key := []byte("local")
	token, err := issueToken(owner, time.Now(), key, 0)
	if err != nil {
		t.Fatal(err)
	}
	router := gin.New()
	assistantAttachmentRoutes(router, db, key)
	for _, size := range []int{10000, 10001, 50000, 50001} {
		for _, count := range []int{10, 11} {
			refs := make([]assistantReference, count)
			for i := range refs {
				refs[i] = assistantReference{Kind: "file", ID: first}
			}
			body, err := json.Marshal(gin.H{"message": strings.Repeat("😀", size), "references": refs})
			if err != nil {
				t.Fatal(err)
			}
			c, _ := gin.CreateTestContext(httptest.NewRecorder())
			c.Request = httptest.NewRequest("POST", "/", strings.NewReader(string(body)))
			c.Request.Header.Set("Authorization", "Bearer "+token)
			c.Params = gin.Params{{Key: "id", Value: fmt.Sprint(id)}}
			_, ok := prepareAssistantRun(c, ctx, db, key, nil, false, nil)
			want := 503 // passed validation, model service deliberately disabled
			if size > 50000 || count > 10 {
				want = 400
			}
			if ok || c.Writer.Status() != want {
				t.Fatal(size, count, c.Writer.Status())
			}
		}
	}
	conversation, rev, err := readAssistantConversation(ctx, db, owner, id)
	if err != nil {
		t.Fatal(err)
	}
	ref, err := loadAttachment(ctx, db, owner, first, false)
	if err != nil {
		t.Fatal(err)
	}
	prep := &assistantPreparedRun{owner: owner, conversation: conversation, revision: rev, message: strings.Repeat("😀", 50000), references: []assistantReference{ref}}
	prep.activity.Date = "2026-12-30"
	if _, err = saveAssistantTurn(ctx, db, prep, assistantReply{Message: "收到"}); err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest("POST", "/api/assistant/attachments?name=new.txt", strings.NewReader("新资料"))
	req.Header.Set("Authorization", "Bearer "+token)
	res := httptest.NewRecorder()
	router.ServeHTTP(res, req)
	if res.Code != 200 {
		t.Fatal(res.Body.String())
	}
	var text string
	if err = db.QueryRow("SELECT content FROM assistant_message WHERE conversation_id=? AND role='user'", id).Scan(&text); err != nil || text != prep.message {
		t.Fatal(err, len(text))
	}
	if _, err = loadAttachment(ctx, db, owner, first, true); err != nil {
		t.Fatal(err)
	}
	if _, err = loadAttachment(ctx, db, owner, second, true); err != sql.ErrNoRows {
		t.Fatal("unreferenced attachment not cleaned", err)
	}
}
