package main

import (
	"strings"
	"testing"
)

func TestOfficialMindMapsIntegrity(t *testing.T) {
	if len(officialMindMaps) != 25 {
		t.Fatalf("expected 25 official 408 chapter maps, got %d", len(officialMindMaps))
	}
	seenKeys := make(map[string]bool)
	subjectCounts := make(map[string]int)

	for _, item := range officialMindMaps {
		if item.Key == "" || seenKeys[item.Key] {
			t.Fatalf("duplicate or empty official key %q", item.Key)
		}
		seenKeys[item.Key] = true
		subjectCounts[item.Subject]++

		if strings.TrimSpace(item.Title) == "" || strings.TrimSpace(item.Chapter) == "" {
			t.Fatalf("official map %q missing title or chapter", item.Key)
		}
		if _, err := validateMindMapData(item.Data); err != nil {
			t.Fatalf("official map %q has invalid data: %v", item.Key, err)
		}
		if countMindMapNodes(item.Data) < 8 {
			t.Fatalf("official map %q has too few nodes (%d)", item.Key, countMindMapNodes(item.Data))
		}
	}

	expectedSubjects := map[string]int{
		"数据结构":    8,
		"计算机组成原理": 6,
		"操作系统":    5,
		"计算机网络":   6,
	}
	for subject, want := range expectedSubjects {
		if subjectCounts[subject] != want {
			t.Fatalf("subject %q count = %d, want %d", subject, subjectCounts[subject], want)
		}
	}
}

func TestValidateMindMapInput(t *testing.T) {
	if _, _, _, err := validateMindMapMeta("  ", "数据结构", ""); err == nil {
		t.Fatalf("expected empty title to fail")
	}
	title, subject, chapter, err := validateMindMapMeta(" 我的树专题 ", "", " 第5章 ")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if title != "我的树专题" || subject != "自定义" || chapter != "第5章" {
		t.Fatalf("unexpected normalized values: (%q, %q, %q)", title, subject, chapter)
	}

	if _, err := validateMindMapData("{not json}"); err == nil {
		t.Fatalf("expected invalid JSON to fail")
	}
	if _, err := validateMindMapData(defaultMindMapData("测试导图")); err != nil {
		t.Fatalf("expected defaultMindMapData to be valid, got %v", err)
	}
}
