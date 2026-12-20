package main

import (
	"net/http"
	"strings"
	"testing"
)

func TestNormalizeConversationTitle(t *testing.T) {
	title, ok := normalizeConversationTitle("  新对话标题  ")
	if !ok || title != "新对话标题" {
		t.Fatalf("expected trimmed title, got %q ok=%v", title, ok)
	}
	if _, ok := normalizeConversationTitle("   "); ok {
		t.Fatal("expected blank title to fail")
	}
	if _, ok := normalizeConversationTitle(strings.Repeat("字", 61)); ok {
		t.Fatal("expected >60 rune title to fail")
	}
	if title, ok := normalizeConversationTitle(strings.Repeat("字", 60)); !ok || len([]rune(title)) != 60 {
		t.Fatalf("expected 60 rune title to pass, ok=%v", ok)
	}
}

func TestUniquePositiveIDs(t *testing.T) {
	got := uniquePositiveIDs([]int64{0, -3, 5, 2, 5, 9})
	want := []int64{5, 2, 9}
	if len(got) != len(want) {
		t.Fatalf("got %v, want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("got %v, want %v", got, want)
		}
	}
}

func TestParseSSEBlock(t *testing.T) {
	name, data := parseSSEBlock([]string{
		"event: delta",
		`data: {"content":"hello"}`,
	})
	if name != "delta" || string(data) != `{"content":"hello"}` {
		t.Fatalf("unexpected sse block: name=%q data=%q", name, string(data))
	}
	if name, data := parseSSEBlock([]string{"data: only"}); name != "" || data != nil {
		t.Fatalf("expected empty result for missing event, got %q %q", name, string(data))
	}
}

func TestMapAssistantErrorStatus(t *testing.T) {
	if msg := mapAssistantErrorStatus(502, http.StatusUnauthorized, "DeepSeek"); !strings.Contains(msg, "401") {
		t.Fatalf("expected 401 message, got %q", msg)
	}
	if msg := mapAssistantErrorStatus(http.StatusUnprocessableEntity, 0, "DeepSeek"); !strings.Contains(msg, "工具调用") {
		t.Fatalf("expected 422 message, got %q", msg)
	}
}
