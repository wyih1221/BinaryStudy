package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
)

func TestAnalysisRanges(t *testing.T) {
	for _, tc := range []struct {
		text                         string
		window, output, limit, first int
	}{
		{"甲\n乙😄一", 2016, 512, 8, 2},
		{strings.Repeat("😄", 4501), 128000, 4096, 18000, 4500},
		{strings.Repeat("界", 1049), 4096, 4096, 3144, 1048},
	} {
		runes := []rune(tc.text)
		spans := analysisRanges(tc.text, tc.window, tc.output)
		if len(spans) == 0 || spans[0][1] != tc.first {
			t.Fatalf("ranges %v", spans)
		}
		next := 0
		for _, span := range spans {
			if span[0] != next || span[1] <= next || span[1] > len(runes) || len(string(runes[next:span[1]])) > tc.limit {
				t.Fatalf("invalid span %v", span)
			}
			next = span[1]
		}
		if next != len(runes) {
			t.Fatalf("truncated at %d", next)
		}
	}
	if len(analysisRanges("", 4096, 512)) != 0 || len(analysisRanges("😄", 2013, 512)) != 0 {
		t.Fatal("empty or insufficient window")
	}
	input, output := analysisReserve("目标", "标题", "😄", 2048)
	more, small := analysisReserve("目标", "标题", strings.Repeat("\n", 3000), 512)
	if output != 1024 || small != 512 || input < 778 || more < input+1900 {
		t.Fatalf("reserve %d/%d %d/%d", input, output, more, small)
	}
}

func TestRequestNoteAnalysis(t *testing.T) {
	model := &resolvedAIModel{aiModelConfig: aiModelConfig{ModelID: "model", BaseURL: "https://example.org", ContextWindow: 4096, MaxOutputTokens: 2048}, apiKey: []byte("test-key")}
	const okBody = `{"findings":[{"subject":"网络","kind":"question","summary":"为什么","quote":"😄甲","start":1,"end":3}],"inputTokens":300,"outputTokens":81,"reasoningTokens":31,"estimated":true}`
	for _, tc := range []struct {
		name   string
		status int
		body   string
		retry  bool
		input  int
	}{
		{"ok", 200, okBody, false, 300},
		{"mismatch", 200, strings.Replace(okBody, "😄甲", "😄乙", 1), false, 300},
		{"partial", 200, strings.Replace(okBody, `],`, `,{"subject":"网络","kind":"error","summary":"错误","quote":"虚构","start":0,"end":2}],`, 1), false, 300},
		{"negative", 200, strings.Replace(okBody, `"start":1`, `"start":-1`, 1), false, 300},
		{"overflow", 200, strings.Replace(okBody, `"end":3`, `"end":4`, 1), false, 300},
		{"bad kind", 200, strings.Replace(okBody, "question", "fact", 1), false, 300},
		{"empty", 200, `{"findings":[]}`, false, 0},
		{"malformed", 200, "{", false, 0},
		{"retryable", 200, `{"error":"限流","retryable":true,"inputTokens":13}`, true, 13},
		{"denied", 401, "Unauthorized", false, 0},
		{"limited", 429, "Too many requests", true, 0},
		{"timeout", 504, "", true, 0},
		{"network", 0, "", true, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			calls := 0
			client := &http.Client{Transport: gradeTransport(func(req *http.Request) (*http.Response, error) {
				calls++
				if req.Method != "POST" || req.URL.String() != "http://127.0.0.1:8000/v7/note-analysis" || req.Header.Get("Authorization") != "Bearer test-key" {
					t.Fatal("wrong request")
				}
				var payload map[string]any
				if json.NewDecoder(req.Body).Decode(&payload) != nil || len(payload) != 7 || payload["model"] != "model" || payload["baseUrl"] != model.BaseURL || payload["goal"] != "目标" || payload["title"] != "标题" || payload["text"] != "乙😄甲" || payload["contextWindow"] != 4096.0 || payload["maxOutputTokens"] != 2048.0 {
					t.Fatal(payload)
				}
				if tc.status == 0 {
					return nil, errors.New("network test-key")
				}
				return &http.Response{StatusCode: tc.status, Body: io.NopCloser(strings.NewReader(tc.body))}, nil
			})}
			result := sendNoteAnalysis(t.Context(), client, model, "目标", "标题", "乙😄甲", 19)
			if calls != 1 || result.InputTokens != tc.input || result.Retryable != tc.retry || strings.Contains(result.Error, "test-key") {
				t.Fatalf("%d calls: %+v", calls, result)
			}
			if tc.name == "ok" {
				if result.Error != "" || len(result.Findings) != 1 || result.Findings[0].Start != 20 || result.Findings[0].End != 22 || result.OutputTokens != 81 || result.ReasoningTokens != 31 || !result.Estimated {
					t.Fatal(result)
				}
			} else if result.Error == "" || len(result.Findings) != 0 {
				t.Fatal(result)
			}
		})
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if r := requestNoteAnalysis(ctx, model, "目标", "标题", "正文", 0); r.Error == "" || r.Retryable {
		t.Fatal(r)
	}
	client := &http.Client{Transport: gradeTransport(func(*http.Request) (*http.Response, error) {
		t.Fatal("oversized input was dispatched")
		return nil, nil
	})}
	if r := sendNoteAnalysis(t.Context(), client, model, "目标", "标题", strings.Repeat("甲", 5000), 0); !strings.Contains(r.Error, "预算") || r.Retryable {
		t.Fatal(r)
	}
}
