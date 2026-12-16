package main

import (
	"strings"
	"testing"
)

func TestSanitizeConversationTitle(t *testing.T) {
	cases := []struct {
		in   string
		want string
	}{
		{"栈与队列区别", "栈与队列区别"},
		{"  《“栈与队列\n核心区别”。》！？  ", "栈与队列 核心区别"},
		{"   \t\n  ", ""},
		{strings.Repeat("字", 70), strings.Repeat("字", 60)},
	}
	for _, tc := range cases {
		if got := sanitizeConversationTitle(tc.in); got != tc.want {
			t.Fatalf("sanitizeConversationTitle(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}
}
