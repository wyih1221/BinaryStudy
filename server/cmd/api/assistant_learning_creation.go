package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
)

type assistantLearningMap struct {
	Title    string              `json:"title"`
	Subject  string              `json:"subject"`
	Chapter  string              `json:"chapter"`
	Tags     []string            `json:"tags"`
	Branches []mindMapBranchSpec `json:"branches"`
}

type assistantLearningCreation struct {
	Notes    []assistantLearningNote    `json:"notes"`
	MindMaps []assistantLearningMap     `json:"mind_maps"`
	Courses  []assistantScheduleRequest `json:"courses"`
}

type assistantLearningNote struct {
	diaryInput
	RequestedTagCount int `json:"requested_tag_count"`
}

type assistantMapDraft struct {
	Title   string   `json:"title"`
	Subject string   `json:"subject"`
	Chapter string   `json:"chapter"`
	Tags    []string `json:"tags"`
	Data    string   `json:"data"`
}

func prepareLearningMap(input assistantLearningMap) (assistantMapDraft, error) {
	title, subject, chapter, err := validateMindMapMeta(input.Title, input.Subject, input.Chapter)
	if err != nil {
		return assistantMapDraft{}, err
	}
	tags, err := validateMindMapTags(input.Tags)
	if err != nil {
		return assistantMapDraft{}, err
	}
	data := defaultMindMapData(title)
	if len(input.Branches) > 0 {
		children, err := mmBuildBranchNodes(input.Branches, true)
		if err != nil {
			return assistantMapDraft{}, err
		}
		raw, err := json.Marshal(map[string]any{"direction": 2, "nodeData": map[string]any{
			"id": "root", "topic": title, "children": children,
		}})
		if err != nil {
			return assistantMapDraft{}, err
		}
		data, err = validateMindMapData(string(raw))
		if err != nil {
			return assistantMapDraft{}, err
		}
	}
	return assistantMapDraft{Title: title, Subject: subject, Chapter: chapter, Tags: tags, Data: data}, nil
}

func previewLearningCreation(ctx context.Context, tx *sql.Tx, owner int64, input *assistantLearningCreation, today string) (*assistantScheduleChanges, error) {
	plan := &assistantScheduleChanges{Kind: scheduleChangesKind, Status: "pending", Creation: true,
		RequiresConfirmation: len(input.Notes) > 0 && len(input.Notes)+len(input.MindMaps)+len(input.Courses) > 1}
	for _, proposed := range input.Notes {
		note := proposed.diaryInput
		item := assistantScheduleItem{Index: len(plan.Items), Label: "新建笔记 · " + note.Title}
		note.Tags = uniqueDiaryTags(note.Tags)
		requested := max(proposed.RequestedTagCount, len(note.Tags))
		note.Tags = note.Tags[:min(len(note.Tags), maxDiaryTags)]
		if note.Date == "" {
			note.Date = today
		}
		setAssistantPaper(note.Paper, &note.Paper, &note.PaperColor)
		switch err := note.normalize(); {
		case err != nil:
			item.Status, item.Reason = "failed", err.Error()
		case strings.TrimSpace(note.Title) == "" || strings.TrimSpace(note.Body) == "":
			item.Status, item.Reason = "failed", "笔记标题和正文不能为空"
		default:
			item.Note = &note
			item.After = fmt.Sprintf("%d 个标签：%s", len(note.Tags), strings.Join(note.Tags, "、"))
			item.Detail = note.Body
			if requested > maxDiaryTags {
				item.Status = "deferred"
				item.Reason = fmt.Sprintf("要求 %d 个标签，超过每篇笔记 %d 个的上限。笔记暂未创建。", requested, maxDiaryTags)
			}
		}
		plan.Items = append(plan.Items, item)
	}
	for _, input := range input.MindMaps {
		item := assistantScheduleItem{Index: len(plan.Items), Label: "新建思维导图 · " + input.Title}
		draft, err := prepareLearningMap(input)
		if err != nil {
			item.Status, item.Reason = "failed", err.Error()
		} else {
			item.NewMap = &draft
			item.After = fmt.Sprintf("%s，共 %d 个节点", draft.Subject, countMindMapNodes(draft.Data))
			for _, branch := range input.Branches {
				item.Detail += "• " + branch.Topic + "\n"
			}
		}
		plan.Items = append(plan.Items, item)
	}
	if len(input.Courses) > 0 {
		courses, err := previewScheduleChanges(ctx, tx, owner, input.Courses)
		if err != nil {
			return nil, err
		}
		for _, item := range courses.Items {
			item.Index = len(plan.Items)
			plan.Items = append(plan.Items, item)
		}
	}
	return plan, nil
}

func previewReducedLearningNotes(plan *assistantScheduleChanges) bool {
	if !plan.Creation || plan.Status == "cancelled" || len(plan.Retry) != 0 {
		return false
	}
	changed := false
	for i, item := range plan.Items {
		if item.Status != "deferred" || item.Note == nil {
			continue
		}
		item.Status, item.Reason = "", ""
		if plan.Status == "pending" {
			plan.Items[i] = item
		} else {
			plan.Retry = append(plan.Retry, item)
		}
		changed = true
	}
	return changed
}

func deferredLearningNoteMessage(plan *assistantScheduleChanges) string {
	var notesDeferred, maps, courses int
	for _, item := range plan.Items {
		switch {
		case item.Status == "deferred":
			notesDeferred++
		case item.Status == "succeeded" && item.NewMap != nil:
			maps++
		case item.Status == "succeeded" && item.Request.Operation == "add_course":
			courses++
		}
	}
	if notesDeferred == 0 {
		return ""
	}
	if plan.Status == "pending" {
		return "笔记标签超过 30 个的上限，暂未加入创建项目。你可以先确认其余项目，也可以减少标签后一起创建。"
	}
	var completed []string
	if maps > 0 {
		completed = append(completed, fmt.Sprintf("%d 张思维导图", maps))
	}
	if courses > 0 {
		completed = append(completed, fmt.Sprintf("%d 门课程", courses))
	}
	message := ""
	if len(completed) > 0 {
		message = "已创建并核对 " + strings.Join(completed, "和") + "。"
	}
	return message + "超出标签上限的笔记还没有创建。要减少标签后补建吗？"
}

func applyLearningCreationItem(ctx context.Context, tx *sql.Tx, owner int64, item *assistantScheduleItem) error {
	if item.Note != nil {
		saved, err := insertDiaryEntry(ctx, tx, owner, *item.Note)
		if err != nil {
			return err
		}
		if saved.Title != item.Note.Title || !slices.Equal(saved.Tags, item.Note.Tags) {
			return fmt.Errorf("新建笔记回读不一致")
		}
		item.URL = fmt.Sprintf("/notes/%d", saved.ID)
	} else {
		draft := item.NewMap
		id, err := insertPersonalMindMap(ctx, tx, owner, draft.Title, draft.Subject, draft.Chapter, draft.Tags, draft.Data)
		if err != nil {
			return err
		}
		var title string
		if err := tx.QueryRowContext(ctx, "SELECT title FROM mind_map WHERE id=? AND owner_id=? AND is_official=0", id, owner).Scan(&title); err != nil {
			return err
		}
		if title != draft.Title {
			return fmt.Errorf("新建导图回读不一致")
		}
		item.URL = fmt.Sprintf("/mind-map/%d", id)
	}
	item.Status = "succeeded"
	return nil
}
