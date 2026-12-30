package main

import (
	"crypto/sha256"
	"encoding/json"
	"strings"
	"testing"
	"time"
)

func TestAssistantResumeRequiresSameRequestAndSingleUse(t *testing.T) {
	var store assistantResumeStore
	key := assistantResumeKey{93, 2, 1, "previous"}
	input := []byte("read-only task")
	entry := &assistantResume{revision: 4, fingerprint: sha256.Sum256(input), stages: make(map[string]json.RawMessage)}
	entry.checkpoint([]byte(`{"2":{"ids":["a"],"papers":[{}]}}`))
	entry.delivered(&assistantScheduleChanges{Items: []assistantScheduleItem{{PaperTarget: &assistantPaperWriteTarget{}, Status: "succeeded", URL: "/practice/papers/mine-42"}}})
	store.put(key, entry)
	if store.take(key, 4, input) != nil || store.take(key, 5, []byte("write")) != nil ||
		store.take(assistantResumeKey{94, 2, 1, "previous"}, 5, input) != nil {
		t.Fatal("accepted changed session, revision or task")
	}
	got := store.take(key, 5, input)
	if got == nil || !strings.Contains(string(got.stages["2"]), "mine-42") || !strings.Contains(string(got.stages["2"]), `"delivered":true`) || store.take(key, 5, input) != nil {
		t.Fatal("lost receipt or accepted a replay")
	}
	store.put(key, entry)
	entry.expires = time.Now().Add(-time.Minute)
	if store.take(key, 5, input) != nil {
		t.Fatal("accepted expired checkpoint")
	}
}

func TestPendingReviewDoesNotConsumeReceiptsOrStageCapacity(t *testing.T) {
	entry := assistantResume{stages: make(map[string]json.RawMessage)}
	for _, key := range []string{"1", "2", "3", "4", "5", "6", "7", "8", "9", "10"} {
		entry.checkpoint([]byte(`{"` + key + `":{"review":{}}}`))
	}
	entry.delivered(nil)
	if strings.Contains(string(entry.stages["1"]), "delivered") {
		t.Fatal("pending draft marked delivered")
	}
	entry.checkpoint([]byte(`{"1":{"text":"approved"}}`))
	if entry.incomplete || !strings.Contains(string(entry.stages["1"]), "approved") {
		t.Fatal("could not replace draft with completed stage")
	}
}

func TestAssistantStudyReceiptRequiresReadback(t *testing.T) {
	plan := assistantScheduleChanges{Status: "applied", StudyAnswer: "已准备预览，尚未保存。\n| 试卷 | 已生成预览，待确认 |",
		Items: []assistantScheduleItem{{Status: "succeeded"}, {Status: "failed"}}}
	if text := plan.studyReceipt(); strings.Contains(text, "待确认") || strings.Contains(text, "已创建") {
		t.Fatal(text)
	}
	plan.Items[1].Status = "succeeded"
	if !strings.Contains(plan.studyReceipt(), "已创建") {
		t.Fatal("missing readback")
	}
	plan.Status = "cancelled"
	if !strings.Contains(plan.studyReceipt(), "已取消") {
		t.Fatal("missing cancellation")
	}
}
