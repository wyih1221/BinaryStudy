package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"runtime"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

func TestAssistantCompressedConfirmationAndShortcut(t *testing.T) {
	db := isolatedDB(t)
	owner := fixtureUser(t, db)
	ctx := t.Context()
	secret := []byte("local")
	token, err := issueToken(owner, time.Now(), secret, 0)
	must := func(e error) {
		t.Helper()
		if e != nil {
			t.Fatal(e)
		}
	}
	must(err)
	r, err := db.Exec("INSERT INTO assistant_conversation(owner_id,title,updated_at) VALUES(?,'compressed',UTC_TIMESTAMP(3))", owner)
	must(err)
	id, err := r.LastInsertId()
	must(err)
	router := gin.New()
	assistantConversationRoutes(router, db, secret)
	path := fmt.Sprintf("/api/assistant/conversations/%d/messages", id)
	request := func(suffix string, body any) *http.Request {
		data, e := json.Marshal(body)
		must(e)
		req := httptest.NewRequest("POST", path+suffix, bytes.NewReader(data))
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", "application/json")
		return req
	}
	attachment := strings.Repeat("a", 32)
	_, err = db.Exec("INSERT INTO assistant_attachment VALUES(?,?, 'a.txt','参考内容',4,'ready',UTC_TIMESTAMP(3))", attachment, owner)
	must(err)
	for _, suffix := range []string{"", "/stream"} {
		for _, auto := range []bool{false, true} {
			for _, punct := range []string{"", "。", "!"} {
				for _, command := range []string{"去掉所有笔记和思维导图标题「旧」前缀", "将课表「秋」里的课程「A」改名为「B」"} {
					input := gin.H{"message": command + punct, "autoExecute": auto}
					for _, attached := range []bool{false, true} {
						if attached {
							input["references"] = []gin.H{{"kind": "file", "id": attachment}}
						}
						c, _ := gin.CreateTestContext(httptest.NewRecorder())
						c.Params = gin.Params{{Key: "id", Value: fmt.Sprint(id)}}
						c.Request = request(suffix, input)
						prep, ok := prepareAssistantRun(c, ctx, db, secret, nil, false, nil)
						if attached {
							if ok || c.Writer.Status() != 503 {
								t.Fatalf("attachment bypassed model: %d", c.Writer.Status())
							}
						} else if !ok || prep.autoExecute != auto || prep.localRename == nil && len(prep.localScheduleChanges) == 0 {
							t.Fatal("shortcut mismatch", command)
						}
					}
				}
			}
		}
	}
	for _, action := range []string{"cancel", "confirm", "skip:0", "retry"} {
		c, rev, e := readAssistantConversation(ctx, db, owner, id)
		must(e)
		prep := &assistantPreparedRun{owner: owner, conversation: c, revision: rev, message: "预览"}
		prep.activity.Date = "2026-12-28"
		var reply assistantReply
		must(json.Unmarshal([]byte(`{"message":"预览","paperWrites":[{"operation":"create","title":"A","timeLimitMinutes":30,"questionIds":["exam-2009-01"]},{"operation":"create","title":"B","questionIds":["exam-2009-02"]}]}`), &reply))
		if action == "skip:0" {
			reply = assistantReply{Message: "预览"}
			must(json.Unmarshal([]byte(`{"learningCreation":{"notes":[{"title":"A","body":"示例","paper":"cream"},{"title":"B","body":"示例","paper":"cream"}]}}`), &reply))
		}
		data, p, e := validateAndSaveAssistantReply(ctx, db, prep, reply)
		must(e)
		if p != "" {
			t.Fatal(p)
		}
		mid := data["messages"].([]assistantMessage)[1].ID
		if action == "retry" {
			_, e = db.Exec("UPDATE assistant_message SET note_edit=? WHERE id=?", `{"kind":"schedule","status":"applied","items":[{"index":0,"status":"succeeded"},{"index":1,"status":"failed","request":{"operation":"create_table","table_name":"秋季"}}]}`, mid)
			must(e)
		}
		_, e = db.Exec("UPDATE assistant_conversation SET context_summary='待确认',summary_through=? WHERE id=?", mid, id)
		must(e)
		for range 2 {
			w := httptest.NewRecorder()
			router.ServeHTTP(w, request(fmt.Sprintf("/%d/schedule-changes", mid), gin.H{"action": action, "revision": 0}))
			if w.Code != 200 {
				t.Fatal(action, w.Code, w.Body.String())
			}
		}
		if action == "retry" {
			var retried int
			must(db.QueryRow("SELECT JSON_LENGTH(note_edit,'$.retry') FROM assistant_message WHERE id=?", mid).Scan(&retried))
			if retried != 1 {
				t.Fatal("expected retry of failed item only")
			}
		}
		var n int
		must(db.QueryRow("SELECT COUNT(*) FROM assistant_conversation WHERE id=? AND summary_through=0 AND COALESCE(context_summary,'')='' AND revision=?", id, rev+2).Scan(&n))
		if n != 1 {
			t.Fatal("stale summary or replay", action)
		}
	}
	var timed int
	must(db.QueryRow("SELECT COUNT(*) FROM practice_paper WHERE user_id=? AND ((title='A' AND time_limit_minutes=30) OR (title='B' AND time_limit_minutes IS NULL))", owner).Scan(&timed))
	if timed != 2 {
		t.Fatal("per-paper time limits", timed)
	}
	var count int
	must(db.QueryRow("SELECT COUNT(*) FROM practice_paper WHERE user_id=?", owner).Scan(&count))
	if count != 2 {
		t.Fatal("replayed write", count)
	}
}

func TestAssistantMemoryRevision(t *testing.T) {
	db := isolatedDB(t)
	owner := fixtureUser(t, db)
	ctx := t.Context()
	r, e := db.Exec("INSERT INTO assistant_conversation(owner_id,title,updated_at) VALUES(?,'memory',UTC_TIMESTAMP(3))", owner)
	if e != nil {
		t.Fatal(e)
	}
	id, e := r.LastInsertId()
	if e != nil {
		t.Fatal(e)
	}
	for i := range 3 {
		files, e := readAssistantFiles(ctx, db, owner)
		if e != nil {
			t.Fatal(e)
		}
		c, rev, e := readAssistantConversation(ctx, db, owner, id)
		if e != nil {
			t.Fatal(e)
		}
		prep := &assistantPreparedRun{owner: owner, conversation: c, revision: rev, message: "我偏好详细解析", files: files}
		if i == 1 {
			prep.message = "我偏好简短回答"
			if _, e = db.Exec("UPDATE user_setting SET memory_md='手工内容',memory_revision=memory_revision+1,auto_memory=0 WHERE user_id=?", owner); e != nil {
				t.Fatal(e)
			}
		}
		if _, e = saveAssistantTurn(ctx, db, prep, assistantReply{Message: "收到"}); e != nil {
			t.Fatal(e)
		}
		after, e := readAssistantFiles(ctx, db, owner)
		if e != nil {
			t.Fatal(e)
		}
		if i == 0 && !strings.Contains(after.Memory, "详细解析") || i > 0 && after.Memory != "手工内容" {
			t.Fatalf("memory lost at %d", i)
		}
		sources, err := memorySources(ctx, db, owner, after)
		if err != nil {
			t.Fatal(err)
		}
		if i == 0 {
			duplicate := after
			duplicate.Memory += "\n" + after.Memory
			if copied, err := memorySources(ctx, db, owner, duplicate); err != nil || len(copied) != 0 {
				t.Fatal(copied, err)
			}
			if len(sources) != 1 || sources[0].ConversationID != id || sources[0].MessageID == 0 || sources[0].Line != 0 || sources[0].Content != prep.message {
				t.Fatal(sources)
			}
			if foreign, err := memorySources(ctx, db, fixtureUser(t, db), after); err != nil || len(foreign) != 0 {
				t.Fatal(foreign, err)
			}
		} else if len(sources) != 0 {
			t.Fatal(sources)
		}
	}
}

func TestAssistantHistoryImageOrder(t *testing.T) {
	dest := assistantImageDestination{ConfigID: "m"}
	images := []assistantImage{}
	for i := 1; i <= 6; i++ {
		images = append(images, assistantImage{DataURL: fmt.Sprint(i)})
	}
	history := []assistantContextMessage{{ID: 1, Role: "user"}, {ID: 2, Role: "user"}}
	err := attachRecentAssistantImages(history, dest, func(int64) (assistantMessageImages, error) {
		return assistantMessageImages{Images: images, Destination: &dest}, nil
	})
	if err != nil || !slices.Equal(history[1].Images, images) || history[0].ImageCount != 6 || len(history[0].Images) != 0 {
		t.Fatalf("partial or renumbered images: %+v %v", history, err)
	}
}

func TestAssistantHistoryPagesAndReceipts(t *testing.T) {
	db := isolatedDB(t)
	owner := fixtureUser(t, db)
	secret := []byte("history-test")
	router := gin.New()
	assistantConversationRoutes(router, db, secret)
	must := func(e error) {
		t.Helper()
		if e != nil {
			t.Fatal(e)
		}
	}
	token, e := issueToken(owner, time.Now(), secret, 0)
	must(e)
	row, e := db.Exec("INSERT INTO assistant_conversation(owner_id,title,updated_at) VALUES(?,'page',UTC_TIMESTAMP(3))", owner)
	must(e)
	id, e := row.LastInsertId()
	must(e)
	path := fmt.Sprintf("/api/assistant/conversations/%d", id)
	call := func(method, suffix, body string, code int) []byte {
		t.Helper()
		req := httptest.NewRequest(method, path+suffix, strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		if w.Code != code || strings.Contains(w.Body.String(), "privateReasoning") {
			t.Fatalf("%s status=%d", suffix, w.Code)
		}
		return w.Body.Bytes()
	}
	meta := `{"reasoning":"privateReasoning","processSteps":[{"kind":"reasoning","content":"privateReasoning"}],"images":[{"dataUrl":"data:image/png;base64,` + strings.Repeat("A", 4096) + `"},{"dataUrl":"data:image/png;base64,` + strings.Repeat("B", 4096) + `"}]}`
	answer := `{"clientResult":"` + pendingDeviceResult + `","turnId":"turn-test","reasoning":"privateReasoning"}`
	var ids []int64
	for _, n := range []int{20, 200, 1000} {
		tx, e := db.Begin()
		must(e)
		for len(ids) < n {
			role, raw := "user", meta
			if len(ids)%2 == 1 {
				role, raw = "assistant", answer
			}
			res, e := tx.Exec("INSERT INTO assistant_message(conversation_id,role,content,meta) VALUES(?,?,?,?)", id, role, "test", raw)
			must(e)
			mid, e := res.LastInsertId()
			must(e)
			ids = append(ids, mid)
		}
		must(tx.Commit())
		cursor := ids[n-11]
		_, e = db.Exec("UPDATE assistant_conversation SET context_summary='earlier',summary_through=? WHERE id=?", cursor, id)
		must(e)
		for _, stage := range []string{"before", "after"} {
			if stage == "after" {
				call("POST", fmt.Sprintf("/messages/%d/client-result", ids[n-1]), `{"status":"cancelled"}`, 200)
			}
			var through int64
			must(db.QueryRow("SELECT summary_through FROM assistant_conversation WHERE id=?", id).Scan(&through))
			start := time.Now()
			recent, err := readAssistantContext(t.Context(), db, owner, id, through, 0)
			must(err)
			if through != cursor || len(recent) != 10 || recent[0].ImageCount != 2 || stage == "after" && !strings.Contains(recent[9].Content, "已取消") {
				t.Fatal(stage, through, len(recent))
			}
			t.Logf("receipt %s history=%d read=%d elapsed=%s", stage, n, len(recent), time.Since(start))
		}
		for _, q := range []string{"", "?limit=20"} {
			runtime.GC()
			var start, end runtime.MemStats
			runtime.ReadMemStats(&start)
			begin := time.Now()
			raw := call("GET", q, "", 200)
			elapsed := time.Since(begin)
			runtime.ReadMemStats(&end)
			t.Logf("messages=%d query=%q bytes=%d handler=%v allocated=%d", n, q, len(raw), elapsed, end.TotalAlloc-start.TotalAlloc)
		}
	}
	mid := ids[1]
	route := fmt.Sprintf("/messages/%d/client-result", mid)
	call("POST", route, `{"status":"privateReasoning"}`, 400)
	call("POST", route, `{"status":"failed"}`, 200)
	call("POST", route, `{"status":"success"}`, 200)
	call("POST", route, `{"status":"failed"}`, 400)
	history, e := readAssistantContext(context.Background(), db, owner, id, 0, ids[2])
	must(e)
	if len(history) != 2 || history[0].ImageCount != 2 || !strings.Contains(history[1].Content, "执行成功") {
		t.Fatal("device result or image count lost")
	}
	for remaining := len(ids); remaining > 0; {
		q := "?limit=20"
		if remaining < len(ids) {
			q += fmt.Sprintf("&before=%d", ids[remaining])
		}
		var page struct {
			Data struct {
				Messages []assistantMessage
				HasMore  bool
			}
		}
		must(json.Unmarshal(call("GET", q, "", 200), &page))
		if len(page.Data.Messages) != 20 || page.Data.HasMore != (remaining > 20) {
			t.Fatal("pagination boundary")
		}
		remaining -= 20
		for i, msg := range page.Data.Messages {
			if msg.ID != ids[remaining+i] || msg.Role == "assistant" && msg.TurnID != "turn-test" || msg.ID == mid && !strings.Contains(msg.ClientResult, "执行成功") {
				t.Fatalf("unexpected page at %d", remaining+i)
			}
		}
	}
}
