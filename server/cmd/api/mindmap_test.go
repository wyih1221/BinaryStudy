package main

import (
	"encoding/json"
	"strings"
	"testing"
)

func checkUniqueMindMapNodeIDs(t *testing.T, key string, node mindElixirNode, seen map[string]bool) {
	t.Helper()
	if strings.TrimSpace(node.ID) == "" || strings.TrimSpace(node.Topic) == "" {
		t.Fatalf("official map %q has node with empty id or topic: %+v", key, node)
	}
	if seen[node.ID] {
		t.Fatalf("official map %q has duplicate node id %q", key, node.ID)
	}
	seen[node.ID] = true
	for _, child := range node.Children {
		checkUniqueMindMapNodeIDs(t, key, child, seen)
	}
}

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
		if strings.Contains(item.Title, "·") {
			t.Fatalf("official map %q title %q should not contain subject prefix", item.Key, item.Title)
		}
		if len(item.Tags) < 3 || item.Tags[0] != "408" || item.Tags[1] != item.Subject || item.Tags[2] != item.Title {
			t.Fatalf("official map %q tags = %v, want [408 %s %s]", item.Key, item.Tags, item.Subject, item.Title)
		}
		if _, err := validateMindMapData(item.Data); err != nil {
			t.Fatalf("official map %q has invalid data: %v", item.Key, err)
		}
		var doc mindElixirDoc
		if err := json.Unmarshal([]byte(item.Data), &doc); err != nil {
			t.Fatalf("official map %q unmarshal failed: %v", item.Key, err)
		}
		if doc.NodeData.Topic != item.Title {
			t.Fatalf("official map %q root topic = %q, want %q", item.Key, doc.NodeData.Topic, item.Title)
		}
		checkUniqueMindMapNodeIDs(t, item.Key, doc.NodeData, make(map[string]bool))
		if countMindMapNodes(item.Data) < 15 {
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
	defaultData, err := validateMindMapData(defaultMindMapData("测试导图"))
	if err != nil {
		t.Fatalf("expected defaultMindMapData to be valid, got %v", err)
	}
	if got := countMindMapNodes(defaultData); got != 1 {
		t.Fatalf("expected a new mind map to contain only the root, got %d nodes", got)
	}

	v2JSON := `{"version":2,"direction":2,"meta":{"canvasBg":"#fdfbf7"},"links":[{"id":"l1","fromId":"root","fromSide":"top","toId":"c1","toSide":"top","line":{"color":"#ef4444","width":2}}],"nodeData":{"id":"root","topic":"中心主题","expanded":false,"offset":{"x":120,"y":-60},"style":{"background":"#3d5bd8","color":"#ffffff","radius":999},"children":[{"id":"c1","topic":"分支一","direction":1,"note":"备注","hyperLink":"https://example.com","image":{"url":"https://example.com/a.png","height":96},"line":{"color":"#3b82f6","width":2,"shape":"elbow","dash":"dashed","arrow":"end","bend":"L"}}]}}`
	if _, err := validateMindMapData(v2JSON); err != nil {
		t.Fatalf("expected v2 mind map JSON to be valid, got %v", err)
	}
	if got := countMindMapNodes(v2JSON); got != 2 {
		t.Fatalf("expected v2 mind map node count 2, got %d", got)
	}

	tags, err := validateMindMapTags([]string{" 408 ", "#数据结构", "408", "", "绪论"})
	if err != nil {
		t.Fatalf("unexpected tag validation error: %v", err)
	}
	if len(tags) != 3 || tags[0] != "408" || tags[1] != "数据结构" || tags[2] != "绪论" {
		t.Fatalf("unexpected normalized tags: %v", tags)
	}
	if _, err := validateMindMapTags([]string{strings.Repeat("字", 31)}); err == nil {
		t.Fatalf("expected overlong tag to fail")
	}
}
