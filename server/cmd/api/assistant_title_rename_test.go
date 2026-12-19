package main

import "testing"

func TestExplicitAssistantRenameRequiresClearScopeAndPrefix(t *testing.T) {
	for _, message := range []string{
		"去掉所有笔记和个人思维导图标题的「【测试】」前缀",
		"请把所有正式笔记和个人思维导图标题前面的【测试】前缀去掉。",
	} {
		if input := explicitAssistantRename(message); input == nil || input.Prefix != "【测试】" || !input.all {
			t.Errorf("expected explicit prefix preview for %q: %+v", message, input)
		}
	}
	for _, message := range []string{
		"不要去掉所有笔记和个人思维导图标题的「【测试】」前缀",
		"去掉这篇笔记和这张思维导图标题的「【测试】」前缀",
		"去掉所有笔记和个人思维导图标题的【测试】【样例】前缀",
		"对的，去掉",
	} {
		if input := explicitAssistantRename(message); input != nil {
			t.Errorf("should not expand ambiguous scope for %q: %+v", message, input)
		}
	}
}

func TestAssistantRenameRetryUsesCurrentTitle(t *testing.T) {
	previous := assistantRenameItem{ID: 42, Kind: "note", Before: "【测试】 旧标题", After: "旧标题", Status: "failed"}
	for _, tc := range []struct {
		name, prefix, current, after, status string
	}{
		{"use latest title", "【测试】", "【测试】 新标题", "新标题", ""},
		{"keep manual title", "【测试】", "手工标题", "手工标题", "skipped"},
		{"prefix inside title", "【测试】", "例题【测试】", "例题【测试】", "skipped"},
		{"empty title", "【测试】", "【测试】", "【测试】", "failed"},
		{"missing legacy prefix", "", "新标题", "新标题", "failed"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			item := rebaseAssistantRenameItem(previous, tc.prefix, tc.current)
			if item.ID != previous.ID || item.Kind != previous.Kind || item.Before != tc.current ||
				item.After != tc.after || item.Status != tc.status {
				t.Fatalf("unexpected retry preview %+v", item)
			}
		})
	}
}
