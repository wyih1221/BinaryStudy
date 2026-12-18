package main

import (
	"strings"
	"testing"
	"unicode/utf8"
)

func TestValidatePaperSettings(t *testing.T) {
	valid := &practicePaperSettings{
		Description:   "  考前模拟测试  ",
		Tags:          []string{"408", "408", "数据结构", " "},
		PassPercent:   60,
		DefaultPoints: 2,
		Points:        map[string]int{"exam-2009-01": 5},
		Sections: []practicePaperSection{
			{ID: "sec-1", Title: " ", QuestionIDs: []string{"exam-2009-01"}},
		},
		ShuffleQuestions: true,
		ShuffleOptions:   true,
		GradingMode:      "after_submit",
	}
	if err := validatePaperSettings(valid); err != nil {
		t.Fatalf("unexpected error for valid settings: %v", err)
	}
	if valid.Description != "考前模拟测试" {
		t.Fatalf("expected trimmed description, got %q", valid.Description)
	}
	if len(valid.Tags) != 2 {
		t.Fatalf("expected 2 deduplicated tags, got %v", valid.Tags)
	}
	if valid.Sections[0].Title != "第 1 部分" {
		t.Fatalf("expected default section title, got %q", valid.Sections[0].Title)
	}

	invalidCases := []*practicePaperSettings{
		{PassPercent: 101},
		{DefaultPoints: -1},
		{Points: map[string]int{"exam-2009-01": 0}},
		{GradingMode: "invalid"},
		{Description: strings.Repeat("字", 501)},
	}
	for i, tc := range invalidCases {
		if err := validatePaperSettings(tc); err == nil {
			t.Fatalf("case %d: expected validation error", i)
		}
	}
}

func TestDuplicateTitle(t *testing.T) {
	if got := duplicateTitle("我的试卷"); got != "我的试卷（副本）" {
		t.Fatalf("got %q", got)
	}
	longTitle := strings.Repeat("测", 100)
	got := duplicateTitle(longTitle)
	if utf8.RuneCountInString(got) != 100 || !strings.HasSuffix(got, "（副本）") {
		t.Fatalf("unexpected truncated duplicate title: len=%d, title=%q", utf8.RuneCountInString(got), got)
	}
}
