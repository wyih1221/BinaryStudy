package main

import (
	"strings"
	"testing"
)

func TestPreferenceDimensions(t *testing.T) {
	remembered := rememberMessage("手动内容", "我喜欢详细解析")
	remembered = rememberMessage(remembered, "我偏好用简短变量名写代码")
	remembered = rememberMessage(rememberMessage(remembered, "我喜欢中文回答"), "我偏好英文回答")
	if strings.Contains(remembered, "中文回答") || !strings.Contains(remembered, "英文回答") || !strings.Contains(remembered, "详细解析") {
		t.Fatal(remembered)
	}
	if strings.Contains(rememberMessage(remembered, "请忘记我偏好英文回答"), "英文回答") {
		t.Fatal("preference retained")
	}
}

func TestMemoryRetention(t *testing.T) {
	if got := rememberMessage(rememberMessage("手写", "请记住：我想练树"), "请忘记：我想练树"); got != "手写" {
		t.Fatal(got)
	}
	manual := "# 我的学习计划\n- 练习树"
	old := rememberMessage(manual, "我的目标是120分")
	if !strings.Contains(old, "120分") || rememberMessage(old, "我的目标是120分") != old {
		t.Fatal(old)
	}
	updated := rememberMessage(old, "我的目标是130分")
	if !strings.HasPrefix(updated, manual) || strings.Contains(updated, "120分") || !strings.Contains(updated, "130分") {
		t.Fatal(updated)
	}
	for _, s := range []string{"请记住我的 API Key 是 abc", "我喜欢什么？", "解释一下队列", "记住第一行\n第二行"} {
		if rememberMessage(updated, s) != updated {
			t.Fatal(s)
		}
	}
	brief := rememberMessage(rememberMessage(manual, "我偏好详细解析"), "我偏好简短回答")
	if strings.Contains(brief, "详细") || !strings.Contains(brief, "简短") || rememberMessage(brief, "记住这次用详细解析") != brief || !strings.HasPrefix(brief, manual) {
		t.Fatal(brief)
	}
	full := strings.Repeat("a", memoryBytes)
	if rememberMessage(full, "我喜欢举例") != full {
		t.Fatal("overwrote manual memory")
	}
	mixed := full[:memoryBytes-len(old)] + old
	next := rememberMessage(mixed, "我偏好图解")
	if len(next) > memoryBytes || !strings.Contains(next, "图解") || strings.Contains(next, "120分") || !strings.Contains(next, manual) {
		t.Fatal("eviction")
	}
}

func TestHistoryBudget(t *testing.T) {
	var history []assistantContextMessage
	for i := 0; i < 50; i++ {
		history = append(history, assistantContextMessage{Role: "user", Content: "问题"}, assistantContextMessage{Role: "assistant", Content: strings.Repeat("a", 10000)})
	}
	if old, recent := splitHistory(history, 0); len(old) != 0 || len(recent) != 100 {
		t.Fatal("unexpected truncation")
	}
	old, recent := splitHistory(append(history, history...), 0)
	if len(old)+len(recent) != 200 || len(recent) != 98 || old[len(old)-1].Role != "assistant" || recent[0].Role != "user" {
		t.Fatal(len(old), len(recent))
	}
}
