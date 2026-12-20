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
	Notes    []diaryInput               `json:"notes"`
	MindMaps []assistantLearningMap     `json:"mind_maps"`
	Courses  []assistantScheduleRequest `json:"courses"`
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
	plan := &assistantScheduleChanges{Kind: scheduleChangesKind, Status: "pending", Creation: true}
	for _, note := range input.Notes {
		item := assistantScheduleItem{Index: len(plan.Items), Label: "新建笔记 · " + note.Title}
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
