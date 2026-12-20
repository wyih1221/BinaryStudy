package main

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"testing"
)

func TestLearningCreationDefersOverLimitNote(t *testing.T) {
	var input assistantLearningCreation
	if err := json.Unmarshal([]byte(`{"notes":[{"title":"复习计划","body":"测试笔记","paper":"cream","requested_tag_count":50}],"mind_maps":[{"title":"复习导图","subject":"数据结构"}]}`), &input); err != nil {
		t.Fatal(err)
	}
	for i := range maxDiaryTags {
		input.Notes[0].Tags = append(input.Notes[0].Tags, fmt.Sprintf("标签 %d", i+1))
	}
	plan, err := previewLearningCreation(context.Background(), nil, 1, &input, "2026-12-19")
	if err != nil {
		t.Fatal(err)
	}
	note, diagram := plan.Items[0], plan.Items[1]
	if note.Status != "deferred" || !strings.Contains(note.Reason, "50 个标签") || diagram.Status != "" {
		t.Fatalf("expected only the note to be deferred: %+v", plan.Items)
	}
	first := *plan
	first.Items = append([]assistantScheduleItem(nil), plan.Items...)
	if !previewReducedLearningNotes(&first) || first.Items[0].Status != "" || len(first.Retry) != 0 {
		t.Fatalf("expected the reduced note in the original preview: %+v", first)
	}
	plan.Status = "applied"
	plan.Items[1].Status = "succeeded"
	if !previewReducedLearningNotes(plan) || len(plan.Retry) != 1 || plan.Retry[0].Index != 0 ||
		len(plan.Retry[0].Note.Tags) != maxDiaryTags || plan.Items[1].Status != "succeeded" {
		t.Fatalf("expected a note-only preview after partial creation: %+v", plan)
	}
}
