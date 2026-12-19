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
