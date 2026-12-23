package main

import (
	"strings"
	"testing"
)

func TestValidatePaperSettings(t *testing.T) {
	valid := &practicePaperSettings{
		Description:   "  考前模拟测试  ",
		Tags:          []string{"408", "408", "数据结构", " "},
		PassPercent:   60,
		DefaultPoints: 2,
		Points:        map[string]int{"exam-2009-01": 5, "exam-2009-02": 0},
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
		{Points: map[string]int{"exam-2009-01": -1}},
		{GradingMode: "invalid"},
		{Description: strings.Repeat("字", 501)},
	}
	for i, tc := range invalidCases {
		if err := validatePaperSettings(tc); err == nil {
			t.Fatalf("case %d: expected validation error", i)
		}
	}
}
