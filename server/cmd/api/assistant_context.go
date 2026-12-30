package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"strconv"
	"strings"
	"unicode/utf8"

	"binarystudy/server/exambank"
)

type assistantQuestion struct {
	catalogQuestion
	ContextImages []assistantImage `json:"contextImages,omitempty"`
	ImageGap      string           `json:"imageGap,omitempty"`
}

func assistantQuestionDetail(row catalogScanner) (assistantQuestion, error) {
	q, err := scanCatalogQuestion(row)
	if err != nil {
		return assistantQuestion{}, err
	}
	material := paperQuestion{OfficialID: q.ID, Stem: q.Stem}
	if err := includeStudyMaterial(&material); err != nil {
		return assistantQuestion{}, err
	}
	q.Stem = material.Stem
	result := assistantQuestion{catalogQuestion: q}
	paths := exambank.ImagePaths(q.Stem)
	if source, ok := exambank.Lookup(q.ID); ok {
		for _, option := range source.Options {
			paths = append(paths, exambank.ImagePaths(option.Text)...)
		}
	}
	result.ContextImages, err = writtenGradeImages(paths, exambank.ImagePaths(q.Explanation))
	if err != nil || len(q.Figures) > 0 {
		result.ImageGap = "题图缺失或格式不支持，无法核实依赖图片的内容。"
	}
	return result, nil
}

// Site references are identifiers, never client-provided snapshots of private data.
func resolveAssistantReferences(ctx context.Context, db *sql.DB, owner, version int64, input []assistantReference) ([]assistantReference, error) {
	if len(input) == 0 {
		return nil, nil
	}
	if err := verifyAssistantOwner(ctx, db, owner, version); err != nil {
		return nil, err
	}
	var refs []assistantReference
	seen := map[[2]string]bool{}
	for _, raw := range input {
		ref := assistantReference{Kind: raw.Kind, ID: strings.TrimSpace(raw.ID)}
		key := [2]string{ref.Kind, ref.ID}
		if seen[key] {
			continue
		}
		seen[key] = true
		id, parseErr := strconv.ParseInt(ref.ID, 10, 64)
		if (ref.Kind == "note" || ref.Kind == "mindmap") && (parseErr != nil || id <= 0) {
			return nil, diaryInputError("引用标识无效，请重新选择")
		}
		var err error
		switch ref.Kind {
		case "file":
			if raw.Content != "" || raw.ID != ref.ID {
				return nil, diaryInputError("请重新上传附件")
			}
			ref, err = loadAttachment(ctx, db, owner, ref.ID, false)
			if err != nil {
				return nil, err
			}
			refs = append(refs, ref)
			continue
		case "note":
			err = db.QueryRowContext(ctx, "SELECT title,body FROM diary_entry"+assistantNoteOwner+" AND id=?",
				owner, version, id).Scan(&ref.Title, &ref.Content)
			if err == nil && ref.Title == "" {
				ref.Title = "无标题笔记"
			}
		case "mindmap":
			detail, readErr := readMindMapDetail(ctx, db, owner, id)
			if readErr != nil {
				return nil, readErr
			}
			_, root, parseErr := mmParseRawDoc(detail.Data)
			if parseErr != nil {
				return nil, parseErr
			}
			remaining := 500
			outline, truncated := mmBuildOutline(root, 0, 32, &remaining)
			if truncated {
				return nil, diaryInputError("导图过大，无法完整引用，请缩小范围")
			}
			data, encodeErr := json.Marshal(outline)
			if encodeErr != nil {
				return nil, encodeErr
			}
			ref.Title, ref.Content = detail.Title, string(data)
		case "mistake":
			q, readErr := assistantQuestionDetail(db.QueryRowContext(ctx, catalogSelect+
				" JOIN wrong_book w ON w.question_id=q.id WHERE w.user_id=? AND q.id=?", owner, ref.ID))
			if readErr != nil {
				return nil, readErr
			}
			if q.ImageGap != "" {
				return nil, diaryInputError(q.ImageGap)
			}
			data, encodeErr := json.Marshal(q.catalogQuestion)
			if encodeErr != nil {
				return nil, encodeErr
			}
			ref.Title = strings.Join(strings.Fields(q.Stem), " ")
			if title := []rune(ref.Title); len(title) > 36 {
				ref.Title = string(title[:36]) + "…"
			}
			ref.Content, ref.ContextImages = string(data), q.ContextImages
		default:
			return nil, diaryInputError("不支持的引用类型")
		}
		if err != nil {
			return nil, err
		}
		if ref.Title == "" || strings.TrimSpace(ref.Content) == "" {
			return nil, diaryInputError("引用资料为空，请重新选择")
		}
		if utf8.RuneCountInString(ref.Content) > 12000 {
			return nil, diaryInputError("引用资料过长，无法完整读取，请缩小范围")
		}
		if title := []rune(ref.Title); len(title) > 120 {
			ref.Title = string(title[:120])
		}
		refs = append(refs, ref)
	}
	return refs, nil
}
