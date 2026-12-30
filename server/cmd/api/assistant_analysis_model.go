package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"
)

type analysisFinding struct {
	Subject string `json:"subject"`
	Kind    string `json:"kind"`
	Summary string `json:"summary"`
	Quote   string `json:"quote"`
	Start   int    `json:"start"`
	End     int    `json:"end"`
}

type analysisResult struct {
	Findings        []analysisFinding `json:"findings"`
	InputTokens     int               `json:"inputTokens"`
	OutputTokens    int               `json:"outputTokens"`
	ReasoningTokens int               `json:"reasoningTokens"`
	Estimated       bool              `json:"estimated"`
	Retryable       bool              `json:"retryable"`
	Error           string            `json:"error"`
}

// Split on UTF-8 byte budgets, but persist half-open Unicode code point ranges.
func analysisRanges(text string, window, maxOutput int) [][2]int {
	limit := min(18000, (window-min(1024, maxOutput)-1500)*2)
	if limit <= 0 || maxOutput <= 0 {
		return nil
	}
	var ranges [][2]int
	start := 0
	for len(text) > 0 {
		end := min(limit, len(text))
		if end < len(text) {
			if newline := strings.LastIndexByte(text[:end], '\n'); newline >= 0 {
				end = newline + 1
			} else {
				for end > 0 && !utf8.RuneStart(text[end]) {
					end--
				}
				if end == 0 {
					return nil
				}
			}
		}
		next := start + utf8.RuneCountInString(text[:end])
		ranges = append(ranges, [2]int{start, next})
		text, start = text[end:], next
	}
	return ranges
}

func analysisReserve(goal, title, text string, maxOutput int) (int, int) {
	// Mirror the Agent's JSON escaping and byte estimate, plus prompt and safety allowances.
	var body bytes.Buffer
	encoder := json.NewEncoder(&body)
	encoder.SetEscapeHTML(false)
	if err := encoder.Encode(map[string]string{"goal": goal, "title": title, "text": text}); err != nil {
		panic(err)
	}
	return (body.Len()+2)/3 + 650 + 128, min(1024, maxOutput)
}

func requestNoteAnalysis(ctx context.Context, model *resolvedAIModel, goal, title, text string, start int) analysisResult {
	client := &http.Client{Timeout: 3 * time.Minute, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	return sendNoteAnalysis(ctx, client, model, goal, title, text, start)
}

func sendNoteAnalysis(ctx context.Context, client *http.Client, model *resolvedAIModel, goal, title, text string, start int) analysisResult {
	if ctx.Err() != nil {
		return analysisResult{Error: "笔记分析已取消或超时"}
	}
	if model == nil || model.ContextWindow <= 0 || model.MaxOutputTokens <= 0 || len(model.apiKey) == 0 {
		return analysisResult{Error: "笔记分析模型配置不完整"}
	}
	input, output := analysisReserve(goal, title, text, model.MaxOutputTokens)
	if input+output > model.ContextWindow {
		return analysisResult{Error: "笔记分块超过模型上下文预算，请缩小分块或调整模型"}
	}
	body, err := json.Marshal(map[string]any{
		"model": model.ModelID, "baseUrl": model.BaseURL, "contextWindow": model.ContextWindow, "maxOutputTokens": model.MaxOutputTokens,
		"goal": goal, "title": title, "text": text,
	})
	if err != nil {
		return analysisResult{Error: "笔记分析请求编码失败"}
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "http://127.0.0.1:8000/v7/note-analysis", bytes.NewReader(body))
	if err != nil {
		return analysisResult{Error: "无法创建笔记分析请求"}
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+string(model.apiKey))
	res, err := client.Do(req)
	if err != nil {
		if ctx.Err() == context.Canceled {
			return analysisResult{Error: "笔记分析已取消"}
		}
		return analysisResult{Error: "笔记分析服务连接失败或超时", Retryable: true}
	}
	defer res.Body.Close()
	const limit = 128 << 10
	data, err := io.ReadAll(io.LimitReader(res.Body, limit+1))
	if err != nil {
		return analysisResult{Error: "笔记分析响应读取中断", Retryable: ctx.Err() != context.Canceled}
	}
	var result analysisResult
	if len(data) > limit || json.Unmarshal(data, &result) != nil {
		if res.StatusCode == http.StatusOK {
			return analysisResult{Error: "笔记分析响应格式无效"}
		}
		result = analysisResult{}
	}
	if result.InputTokens < 0 || result.OutputTokens < 0 || result.ReasoningTokens < 0 || result.ReasoningTokens > result.OutputTokens {
		return analysisResult{Error: "笔记分析用量无效"}
	}
	if res.StatusCode != http.StatusOK {
		code := res.StatusCode
		result.Findings = nil
		result.Retryable = code == 408 || code == 429 || code >= 500
		result.Error = fmt.Sprintf("笔记分析服务请求失败（HTTP %d）", code)
		if code == 429 {
			result.Error = "笔记分析服务限流，请稍后重试"
		}
		if code == 401 || code == 403 {
			result.Error = "笔记分析服务鉴权失败，请检查模型配置"
		}
		return result
	}
	if result.Error != "" {
		result.Findings = nil
		return result
	}
	result.Retryable = false
	if len(result.Findings) == 0 || result.InputTokens == 0 || result.OutputTokens == 0 {
		result.Findings = nil
		result.Error = "笔记分析结果缺少证据或用量"
		return result
	}
	source := []rune(text)
	for i := range result.Findings {
		f := &result.Findings[i]
		validKind := false
		switch f.Kind {
		case "knowledge", "question", "error", "resolved", "inference":
			validKind = true
		}
		if !validKind || strings.TrimSpace(f.Subject) == "" || strings.TrimSpace(f.Summary) == "" || strings.TrimSpace(f.Quote) == "" || start < 0 || f.Start < 0 || f.End <= f.Start || f.End > len(source) || string(source[f.Start:f.End]) != f.Quote {
			result.Findings = nil
			result.Error = "笔记分析结果格式无效或引文与原文不符"
			return result
		}
		f.Start += start
		f.End += start
	}
	return result
}
