package main

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
	"unicode/utf8"
)

type assistantNoteWriteInput struct {
	readVersions map[int64]time.Time
	Scope        string   `json:"scope"`
	Action       string   `json:"action"`
	IDs          []int64  `json:"ids,omitempty"`
	Query        string   `json:"query,omitempty"`
	MatchDate    string   `json:"match_date,omitempty"`
	Title        *string  `json:"title,omitempty"`
	Body         *string  `json:"body,omitempty"`
	Append       string   `json:"append,omitempty"`
	Date         *string  `json:"date,omitempty"`
	Time         *string  `json:"time,omitempty"`
	Mood         *string  `json:"mood,omitempty"`
	Paper        *string  `json:"paper,omitempty"`
	Tags         []string `json:"tags"`
	AddTags      []string `json:"add_tags,omitempty"`
	RemoveTags   []string `json:"remove_tags,omitempty"`
	Photo        string   `json:"photo,omitempty"`
}

type assistantNoteWriteTarget struct {
	ID       int64  `json:"id"`
	Snapshot string `json:"snapshot"`
}

func assistantNoteFingerprint(note diaryEntry) (string, error) {
	data, err := json.Marshal(note)
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("%x", sha256.Sum256(data)), nil
}

func dropsNotePhoto(before, after string) bool {
	for _, token := range diaryTokenPattern.FindAllString(before, -1) {
		if !strings.Contains(after, token) {
			return true
		}
	}
	return false
}

func (request assistantNoteWriteInput) proposed(note diaryEntry) (diaryInput, error) {
	if request.Body != nil && dropsNotePhoto(note.Body, *request.Body) {
		return diaryInput{}, diaryInputError("改写缺少原有图片引用，请保留图片或单独修改图片")
	}
	input := diaryInput{Title: note.Title, Body: note.Body, Date: note.Date, EntryTime: note.EntryTime,
		Paper: note.Paper, PaperColor: note.PaperColor, Mood: note.Mood, Tags: note.Tags, Photos: note.Photos}
	for _, field := range []struct{ from, to *string }{
		{request.Title, &input.Title}, {request.Body, &input.Body}, {request.Date, &input.Date},
		{request.Time, &input.EntryTime}, {request.Mood, &input.Mood},
	} {
		if field.from != nil {
			*field.to = *field.from
		}
	}
	if request.Append != "" {
		if input.Body != "" {
			input.Body += "\n\n"
		}
		input.Body += request.Append
	}
	if request.Paper != nil {
		setAssistantPaper(*request.Paper, &input.Paper, &input.PaperColor)
	}
	if request.Tags != nil {
		input.Tags = request.Tags
	}
	input.Tags = uniqueDiaryTags(append(slices.Clone(input.Tags), request.AddTags...))
	input.Tags = slices.DeleteFunc(input.Tags, func(tag string) bool { return slices.Contains(request.RemoveTags, tag) })
	if strings.TrimSpace(input.Title) == "" && strings.TrimSpace(input.Body) == "" && len(input.Photos) == 0 {
		return input, diaryInputError("请提供标题或正文")
	}
	err := input.normalize()
	return input, err
}

func matchesAssistantNoteInput(note diaryEntry, input diaryInput) bool {
	return note.Title == input.Title && note.Body == input.Body && note.Date == input.Date && note.EntryTime == input.EntryTime &&
		note.Mood == input.Mood && note.Paper == input.Paper && note.PaperColor == input.PaperColor && slices.Equal(note.Tags, input.Tags)
}

func previewAssistantNoteWrite(ctx context.Context, tx *sql.Tx, owner int64, request assistantNoteWriteInput, today string) (*assistantScheduleChanges, error) {
	plan := &assistantScheduleChanges{Kind: scheduleChangesKind, Status: "pending", WriteKind: "notes", NoteWrite: &request}
	if request.Action == "create" {
		input, err := request.proposed(diaryEntry{Date: today, Paper: "cream"})
		if err != nil {
			return nil, err
		}
		plan.NoteWrite = nil
		plan.Items = []assistantScheduleItem{{Label: "新建笔记 · " + input.Title, After: input.Date, Detail: input.Body, Note: &input}}
		return plan, nil
	}
	keyword := strings.ToLower(strings.TrimSpace(request.Query))
	preview := func(note diaryEntry) error {
		if (note.DeletedAt != nil) != (request.Scope == "deleted") || (request.MatchDate != "" && note.Date != request.MatchDate) ||
			(keyword != "" && !slices.ContainsFunc(append([]string{note.Title, note.Body}, note.Tags...), func(value string) bool {
				return strings.Contains(strings.ToLower(value), keyword)
			})) {
			return nil
		}
		if request.readVersions != nil && !note.UpdatedAt.Equal(request.readVersions[note.ID]) {
			return diaryInputError("笔记已变化，请重新读取后修改")
		}
		snapshot, err := assistantNoteFingerprint(note)
		if err != nil {
			return err
		}
		title := note.Title
		if title == "" {
			title = "未命名笔记"
		}
		item := assistantScheduleItem{Index: len(plan.Items), Before: fmt.Sprintf("%s · 笔记 #%d", note.Date, note.ID),
			NoteTarget: &assistantNoteWriteTarget{ID: note.ID, Snapshot: snapshot}}
		switch request.Action {
		case "edit":
			input, err := request.proposed(note)
			if err != nil {
				item.Status, item.Reason = "failed", err.Error()
			} else if matchesAssistantNoteInput(note, input) {
				item.Status, item.Reason = "skipped", "已符合目标"
			}
			item.Label = "编辑笔记 · " + title
			item.After = fmt.Sprintf("%s · %s · 标签 %s", input.Title, input.Date, strings.Join(input.Tags, "、"))
			if request.Body != nil {
				item.Detail = fmt.Sprintf("替换正文后共 %d 字：\n%s", utf8.RuneCountInString(input.Body), assistantNoteExcerpt(input.Body))
			} else if request.Append != "" {
				item.Detail = "追加正文：\n" + assistantNoteExcerpt(request.Append)
			}
		case "delete":
			item.Label, item.After = "删除笔记 · "+title, "移入最近删除"
		case "restore":
			item.Label, item.After = "恢复笔记 · "+title, "恢复到我的笔记"
		case "purge":
			item.Label, item.After = "永久删除笔记 · "+title, "移除正文及附图，无法恢复"
		}
		plan.Items = append(plan.Items, item)
		return nil
	}
	if len(request.IDs) > 0 {
		for _, id := range uniquePositiveIDs(request.IDs) {
			note, err := readDiaryEntry(ctx, tx, owner, id)
			if err != nil {
				return nil, err
			}
			if err := preview(note); err != nil {
				return nil, err
			}
		}
	} else if err := scanDiaryEntries(ctx, tx, owner, request.Scope, "", 0, preview); err != nil {
		return nil, err
	}
	if len(plan.Items) == 0 {
		return nil, nil
	}
	return plan, nil
}

func assistantNoteExcerpt(text string) string {
	runes := []rune(text)
	if len(runes) <= 300 {
		return text
	}
	return string(runes[:300]) + "…"
}

func applyAssistantNoteWrite(ctx context.Context, tx *sql.Tx, owner int64, request *assistantNoteWriteInput, item *assistantScheduleItem) error {
	target := item.NoteTarget
	note, err := scanDiaryEntry(tx.QueryRowContext(ctx, selectDiaryEntry+" WHERE id=? AND owner_id=? FOR UPDATE", target.ID, owner))
	if errors.Is(err, sql.ErrNoRows) {
		item.Status, item.Reason = "failed", "笔记已不可访问"
		return nil
	}
	if err != nil {
		return err
	}
	fingerprint, err := assistantNoteFingerprint(note)
	if err != nil {
		return err
	}
	if fingerprint != target.Snapshot {
		item.Status, item.Reason = "failed", "笔记在预览后已改变，请重新发起"
		return nil
	}
	switch request.Action {
	case "edit":
		input, err := request.proposed(note)
		if err != nil {
			return err
		}
		saved, err := updateDiaryEntry(ctx, tx, owner, note.ID, input)
		if err != nil {
			return err
		}
		if !matchesAssistantNoteInput(saved, input) {
			return errors.New("编辑笔记回读不一致")
		}
		item.URL = fmt.Sprintf("/notes/%d", note.ID)
	case "restore":
		saved, err := restoreDiaryEntry(ctx, tx, owner, note.ID)
		if err != nil {
			return err
		}
		if saved.DeletedAt != nil {
			return errors.New("笔记恢复回读不一致")
		}
		item.URL = fmt.Sprintf("/notes/%d", note.ID)
	case "delete", "purge":
		permanent := request.Action == "purge"
		if err := deleteDiaryEntry(ctx, tx, owner, note.ID, permanent); err != nil {
			return err
		}
		saved, err := readDiaryEntry(ctx, tx, owner, note.ID)
		if permanent && !errors.Is(err, sql.ErrNoRows) || !permanent && (err != nil || saved.DeletedAt == nil) {
			return errors.New("笔记删除回读不一致")
		}
		if !permanent {
			item.URL = fmt.Sprintf("/notes/deleted/%d", note.ID)
		}
	}
	item.Status = "succeeded"
	return nil
}

func parseAssistantNoteWrite(raw json.RawMessage) (*assistantNoteWriteInput, error) {
	if len(raw) == 0 {
		return nil, nil
	}
	var request assistantNoteWriteInput
	if err := json.Unmarshal(raw, &request); err != nil {
		return nil, err
	}
	if request.Scope == "draft" || request.Action == "list" {
		return nil, nil
	}
	if request.Scope != "active" && request.Scope != "deleted" ||
		request.Scope == "active" && !slices.Contains([]string{"create", "edit", "delete"}, request.Action) ||
		request.Scope == "deleted" && !slices.Contains([]string{"restore", "purge"}, request.Action) {
		return nil, diaryInputError("笔记操作无效")
	}
	if request.Action != "create" && len(uniquePositiveIDs(request.IDs)) == 0 && strings.TrimSpace(request.Query) == "" && request.MatchDate == "" {
		return nil, diaryInputError("请先选定要操作的笔记，不能省略目标")
	}
	if request.Photo != "" {
		if request.Action != "create" && (request.Action != "edit" || len(uniquePositiveIDs(request.IDs)) == 0 || request.Body != nil || request.Tags != nil) {
			return nil, diaryInputError("请按 ID 单独选择照片操作目标")
		}
		return nil, nil
	}
	if request.MatchDate != "" {
		if _, err := time.Parse(time.DateOnly, request.MatchDate); err != nil {
			return nil, diaryInputError("目标日期无效")
		}
	}
	return &request, nil
}
