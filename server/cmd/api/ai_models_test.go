package main

import (
	"crypto/rand"
	"strings"
	"testing"
)

func TestEncryptDecryptAIKeyRoundTrip(t *testing.T) {
	key := make([]byte, 32)
	if _, err := rand.Read(key); err != nil {
		t.Fatal(err)
	}
	plain := "sk-test-1234567890"
	enc, err := encryptAIKey(key, plain)
	if err != nil {
		t.Fatalf("encrypt failed: %v", err)
	}
	if string(enc) == plain {
		t.Fatal("encrypted value must not equal plaintext")
	}
	got, err := decryptAIKey(key, enc)
	if err != nil {
		t.Fatalf("decrypt failed: %v", err)
	}
	if string(got) != plain {
		t.Fatalf("got %q, want %q", string(got), plain)
	}
	if _, err := encryptAIKey([]byte("short"), plain); err == nil {
		t.Fatal("expected error for invalid key length")
	}
}

func TestValidateAIModelBaseURL(t *testing.T) {
	validCases := []struct {
		in   string
		want string
	}{
		{"https://api.openai.com/v1/", "https://api.openai.com/v1"},
		{"http://localhost:11434/v1", "http://localhost:11434/v1"},
		{"https://example.com/v1/chat/completions", "https://example.com/v1/chat/completions"},
	}
	for _, tc := range validCases {
		got, err := validateAIModelBaseURL(tc.in)
		if err != nil || got != tc.want {
			t.Fatalf("validate(%q) = (%q, %v), want (%q, nil)", tc.in, got, err, tc.want)
		}
	}
	for _, bad := range []string{"", "ftp://example.com", "api.openai.com/v1", "https://", "https://" + strings.Repeat("a", 260) + ".com"} {
		if _, err := validateAIModelBaseURL(bad); err == nil {
			t.Fatalf("expected error for %q", bad)
		}
	}
}

func TestParseCustomAIModelID(t *testing.T) {
	if id, ok := parseCustomAIModelID("custom:42"); !ok || id != 42 {
		t.Fatalf("got (%d, %v), want (42, true)", id, ok)
	}
	for _, bad := range []string{"", "deepseek-flash", "custom:", "custom:0", "custom:-3", "custom:abc"} {
		if _, ok := parseCustomAIModelID(bad); ok {
			t.Fatalf("expected false for %q", bad)
		}
	}
}

func TestSplitHistoryWithBudgetScales(t *testing.T) {
	var history []assistantContextMessage
	for i := 0; i < 40; i++ {
		history = append(history,
			assistantContextMessage{Role: "user", Content: "问题"},
			assistantContextMessage{Role: "assistant", Content: strings.Repeat("x", 1500)},
		)
	}
	// With default 128k window, ~60KB fits without compaction.
	if old, recent := splitHistoryWithBudget(history, 0, 128000); len(old) != 0 || len(recent) != 80 {
		t.Fatalf("128k unexpected split: old=%d recent=%d", len(old), len(recent))
	}
	// With small 4096 window, triggerBytes scales down so older turns are compacted.
	if old, recent := splitHistoryWithBudget(history, 0, 4096); len(old) == 0 || len(old)+len(recent) != 80 {
		t.Fatalf("4k expected compaction: old=%d recent=%d", len(old), len(recent))
	}
}

func TestMapAssistantErrorStatusProviderName(t *testing.T) {
	msg := mapAssistantErrorStatus(502, 401, "OpenRouter")
	if !strings.Contains(msg, "OpenRouter") || strings.Contains(msg, "DeepSeek") {
		t.Fatalf("unexpected error message: %s", msg)
	}
	fallback := mapAssistantErrorStatus(502, 429, "")
	if !strings.Contains(fallback, "DeepSeek") {
		t.Fatalf("expected default provider name in %s", fallback)
	}
}
