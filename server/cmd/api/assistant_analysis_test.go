package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

func TestAnalysisQueue(t *testing.T) {
	db := isolatedDB(t)
	owner, other := fixtureUser(t, db), fixtureUser(t, db)
	key := make([]byte, 32)
	secret := []byte("test")
	enc, err := encryptAIKey(key, "test")
	if err != nil {
		t.Fatal(err)
	}
	insert := func(q string, a ...any) int64 {
		t.Helper()
		r, e := db.Exec(q, a...)
		if e != nil {
			t.Fatal(e)
		}
		id, e := r.LastInsertId()
		if e != nil {
			t.Fatal(e)
		}
		return id
	}
	model := insert("INSERT INTO user_ai_model(user_id,name,base_url,model_id,api_key_enc) VALUES(?,'qa','http://localhost','qa',?)", owner, enc)
	conv := insert("INSERT INTO assistant_conversation(owner_id,title,updated_at) VALUES(?,'测试',UTC_TIMESTAMP(3))", owner)
	note := func(s string) int64 {
		return insert("INSERT INTO diary_entry(owner_id,title,body,entry_date,tags,photos) VALUES(?,'标题',?,CURDATE(),'[]','[]')", owner, s)
	}
	router := gin.New()
	analysisRoutes(router, db, secret, key, true)
	req := func(who int64, path string, body any, status int, out any) {
		t.Helper()
		method := "POST"
		if body == nil {
			method = "GET"
		}
		data, e := json.Marshal(body)
		if e != nil {
			t.Fatal(e)
		}
		r := httptest.NewRequest(method, "/api/assistant/analyses"+path, strings.NewReader(string(data)))
		token, e := issueToken(who, time.Now(), secret, 0)
		if e != nil {
			t.Fatal(e)
		}
		r.Header.Set("Authorization", "Bearer "+token)
		r.Header.Set("Content-Type", "application/json")
		res := httptest.NewRecorder()
		router.ServeHTTP(res, r)
		if res.Code != status {
			t.Fatalf("path=%s %d %.300s", path, res.Code, res.Body.String())
		}
		if out != nil {
			if e = json.Unmarshal(res.Body.Bytes(), &struct{ Data any }{out}); e != nil {
				t.Fatal(e)
			}
		}
	}
	input := gin.H{"goal": "逐篇提取标识", "model": fmt.Sprintf("custom:%d", model), "conversationId": conv}
	var quote analysisQuote
	req(owner, "/preview", input, 200, &quote)
	if quote.Total != 0 {
		t.Fatal(quote)
	}
	a := note(strings.Repeat("甲", 7000) + "末")
	b := note("乙")
	input["tokenBudget"] = 1
	var job analysisJob
	req(owner, "", input, 200, &job)
	path := fmt.Sprintf("/%d", job.ID)
	req(other, path, nil, 404, nil)
	req(other, path+"/report", nil, 404, nil)
	req(other, path+"/cancel", gin.H{}, 404, nil)
	var calls atomic.Int32
	analyze := func(ctx context.Context, m *resolvedAIModel, goal, title, text string, start int) analysisResult {
		calls.Add(1)
		return analysisResult{Findings: []analysisFinding{{Kind: "knowledge", Subject: "网络", Quote: string([]rune(text)[:1]), Summary: "提取", Start: start, End: start + 1}}, InputTokens: 10, OutputTokens: 4}
	}
	step := func() {
		t.Helper()
		if err := runAnalysisBatch(t.Context(), db, key, job.ID, analyze); err != nil {
			t.Fatal(err)
		}
		req(owner, path, nil, 200, &job)
	}
	step()
	if calls.Load() != 0 || job.Status != "paused" {
		t.Fatal(job)
	}
	req(owner, path+"/resume", gin.H{"tokenBudget": 500000}, 200, &job)
	note("新增")
	for i := 0; i < 6 && job.Status != "completed"; i++ {
		step()
	}
	if calls.Load() != 3 || job.Total != 2 || job.Processed != 2 || job.InputTokens != 30 || job.Status != "completed" {
		t.Fatal(calls.Load(), job)
	}
	req(owner, "/preview", input, 200, &quote)
	if quote.Cached != 2 || quote.Total != 3 {
		t.Fatal(quote)
	}
	input["force"] = true
	req(owner, "/preview", input, 200, &quote)
	if quote.Cached != 0 {
		t.Fatal(quote)
	}
	if _, err := db.Exec("UPDATE diary_entry SET body='新内容' WHERE id=?", a); err != nil {
		t.Fatal(err)
	}
	if err := deleteDiaryEntry(t.Context(), db, owner, b, false); err != nil {
		t.Fatal(err)
	}
	var report analysisReport
	req(owner, path+"/report", nil, 200, &report)
	if report.Job.Status != "partial" || report.Job.Failed != 2 || len(report.Groups) != 0 {
		t.Fatal(report)
	}
	for _, n := range report.Notes {
		if len(n.Findings) > 0 {
			t.Fatal("stale evidence")
		}
	}
	req(owner, path+"/retry", gin.H{}, 200, &job)
	for i := 0; i < 6 && job.Status != "partial"; i++ {
		step()
	}
	if job.Processed != 1 || job.Failed != 1 {
		t.Fatal(job)
	}
	// A cost cap must work independently of the token limit.
	input["tokenBudget"] = 0
	input["inputPrice"], input["outputPrice"], input["costBudget"] = 1, 2, 0.000001
	req(owner, "", input, 200, &job)
	path = fmt.Sprintf("/%d", job.ID)
	before := calls.Load()
	step()
	if job.Status != "paused" || before != calls.Load() {
		t.Fatal(job)
	}
	req(owner, path+"/resume", gin.H{"costBudget": 1}, 200, &job)
	req(owner, path+"/pause", gin.H{}, 200, &job)
	step()
	if before != calls.Load() {
		t.Fatal("dispatched while paused")
	}
	req(owner, path+"/resume", gin.H{}, 200, &job)
	// Delete during execution and verify only the remaining source is dispatched.
	if err := deleteDiaryEntry(t.Context(), db, owner, a, false); err != nil {
		t.Fatal(err)
	}
	step()
	if job.Processed != 1 || job.Failed != 1 || calls.Load() != before+1 {
		t.Fatal(job)
	}
	req(owner, path+"/cancel", gin.H{}, 200, &job)
	step()
	if job.Status != "cancelled" || calls.Load() != before+1 {
		t.Fatal(job)
	}
	if _, err := db.Exec("DELETE FROM assistant_conversation WHERE id=?", conv); err != nil {
		t.Fatal(err)
	}
	req(owner, path, nil, 404, nil)
}
