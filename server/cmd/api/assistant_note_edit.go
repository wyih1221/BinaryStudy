package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"reflect"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
)

type assistantNoteEditInput struct {
	Date        *string               `json:"date"`
	EntryTime   *string               `json:"time"`
	ID          int64                 `json:"id"`
	Title       *string               `json:"title"`
	Body        *string               `json:"body"`
	BodyReplace *assistantBodyReplace `json:"body_replace"`
	Tags        *[]string             `json:"tags"`
	Mood        *string               `json:"mood"`
	Paper       *string               `json:"paper"`
	readAt      time.Time
}

type assistantBodyReplace struct {
	Old string `json:"old"`
	New string `json:"new"`
}

func (edit *assistantNoteEditInput) hasChanges() bool {
	return (edit.Body == nil || edit.BodyReplace == nil) &&
		(edit.Date != nil || edit.EntryTime != nil || edit.Title != nil || edit.Body != nil || edit.BodyReplace != nil || edit.Tags != nil || edit.Mood != nil || edit.Paper != nil)
}

type assistantNoteChange struct {
	Field  string          `json:"field"`
	Before json.RawMessage `json:"before"`
	After  json.RawMessage `json:"after"`
}

type assistantNoteEdit struct {
	Receipt  string                `json:"receipt,omitempty"`
	Snapshot string                `json:"snapshot,omitempty"`
	Status   string                `json:"status"`
	Changes  []assistantNoteChange `json:"changes"`
}

func assistantPaper(note diaryEntry) string {
	if note.PaperColor != "" {
		return note.PaperColor
	}
	return note.Paper
}

func readAssistantNoteForEdit(ctx context.Context, tx *sql.Tx, owner, id int64) (diaryEntry, error) {
	return scanDiaryEntry(tx.QueryRowContext(ctx, selectDiaryEntry+" WHERE id=? AND owner_id=? AND deleted_at IS NULL FOR UPDATE", id, owner))
}

func setAssistantPaper(value string, paper, color *string) {
	if diaryColorPattern.MatchString(value) {
		*color = strings.ToLower(value)
	} else {
		*paper, *color = value, ""
	}
}

func addAssistantNoteChange[T string | []string](edit *assistantNoteEdit, field string, before, after T) {
	if !reflect.DeepEqual(before, after) {
		oldJSON, _ := json.Marshal(before)
		newJSON, _ := json.Marshal(after)
		edit.Changes = append(edit.Changes, assistantNoteChange{field, oldJSON, newJSON})
	}
}

func previewAssistantNoteEdit(ctx context.Context, tx *sql.Tx, owner int64, input assistantNoteEditInput, answer *assistantMessage) error {
	note, err := readAssistantNoteForEdit(ctx, tx, owner, input.ID)
	if errors.Is(err, sql.ErrNoRows) {
		answer.Content = "这篇笔记已不可打开。"
		return nil
	}
	if err != nil {
		return err
	}
	answer.NoteID, answer.NoteTitle = &input.ID, &note.Title
	if !note.UpdatedAt.Equal(input.readAt) {
		answer.Content = "这篇笔记在读取后已更新，请重新发起修改。"
		return nil
	}
	proposed := diaryInput{Date: note.Date, Paper: note.Paper}
	if input.Date != nil {
		proposed.Date = *input.Date
	}
	if input.EntryTime != nil {
		proposed.EntryTime = *input.EntryTime
	}
	if input.Title != nil {
		proposed.Title = *input.Title
	}
	if input.Body != nil {
		if dropsNotePhoto(note.Body, *input.Body) {
			answer.Content = "改写缺少原有图片引用，未覆盖笔记。请保留图片或单独修改图片。"
			return nil
		}
		proposed.Body = *input.Body
	}
	if replacement := input.BodyReplace; replacement != nil {
		index := strings.Index(note.Body, replacement.Old)
		if replacement.Old == "" || index < 0 || strings.Contains(note.Body[index+1:], replacement.Old) {
			answer.Content = "原正文里没有找到唯一匹配的文字，请重新发起修改。"
			return nil
		}
		proposed.Body = strings.Replace(note.Body, replacement.Old, replacement.New, 1)
	}
	if input.Tags != nil {
		proposed.Tags = *input.Tags
	}
	if input.Mood != nil {
		proposed.Mood = *input.Mood
	}
	if input.Paper != nil {
		setAssistantPaper(*input.Paper, &proposed.Paper, &proposed.PaperColor)
	}
	if err := proposed.normalize(); err != nil {
		answer.Content = "无法预览修改。" + err.Error()
		return nil
	}
	snapshot, err := assistantNoteFingerprint(note)
	if err != nil {
		return err
	}
	edit := assistantNoteEdit{Status: "pending", Snapshot: snapshot}
	if input.Date != nil {
		addAssistantNoteChange(&edit, "date", note.Date, proposed.Date)
	}
	if input.EntryTime != nil {
		addAssistantNoteChange(&edit, "time", note.EntryTime, proposed.EntryTime)
	}
	if input.Title != nil {
		addAssistantNoteChange(&edit, "title", note.Title, proposed.Title)
	}
	if input.Body != nil || input.BodyReplace != nil {
		addAssistantNoteChange(&edit, "body", note.Body, proposed.Body)
	}
	if input.Tags != nil {
		addAssistantNoteChange(&edit, "tags", note.Tags, proposed.Tags)
	}
	if input.Mood != nil {
		addAssistantNoteChange(&edit, "mood", note.Mood, proposed.Mood)
	}
	if input.Paper != nil {
		addAssistantNoteChange(&edit, "paper", assistantPaper(note), assistantPaper(diaryEntry{Paper: proposed.Paper, PaperColor: proposed.PaperColor}))
	}
	if len(edit.Changes) == 0 {
		answer.Content = "这篇笔记已经是你要的内容。"
		return nil
	}
	answer.Content = "请确认这篇笔记的修改。"
	answer.NoteEdit, err = json.Marshal(edit)
	return err
}

func assistantNoteEditAction(db *sql.DB) accountAction {
	return func(c *gin.Context, ctx context.Context, owner, version int64) error {
		var input struct{ Action string }
		if !bindAccountInput(c, &input) {
			return nil
		}
		if input.Action != "confirm" && input.Action != "cancel" {
			badAccountInput(c, "请选择确认或取消修改")
			return nil
		}
		auditAssistantOperation(ctx, input.Action, "confirm", "cancel")
		messageID, _ := strconv.ParseInt(c.Param("messageId"), 10, 64)
		tx, err := db.BeginTx(ctx, nil)
		if err != nil {
			return err
		}
		defer tx.Rollback()
		var active int
		if err := tx.QueryRowContext(ctx, "SELECT 1 FROM "+userTable+" WHERE id=? AND session_version=? AND deleted_at IS NULL FOR UPDATE", owner, version).Scan(&active); err != nil {
			return err
		}
		message := assistantMessage{ID: messageID, Role: "assistant"}
		var noteID int64
		var editJSON []byte
		err = tx.QueryRowContext(ctx, `SELECT m.content,m.note_id,m.note_title,m.note_edit
			FROM assistant_message m JOIN assistant_conversation s ON s.id=m.conversation_id
			WHERE m.id=? AND s.id=? AND s.owner_id=? AND m.note_id IS NOT NULL AND m.note_edit IS NOT NULL FOR UPDATE`,
			messageID, assistantConversationID(c), owner).
			Scan(&message.Content, &noteID, &message.NoteTitle, &editJSON)
		if errors.Is(err, sql.ErrNoRows) {
			c.JSON(http.StatusNotFound, response{Code: 40431, Message: "笔记修改预览不存在"})
			return nil
		}
		if err != nil {
			return err
		}
		message.NoteID, message.NoteEdit = &noteID, editJSON
		if event := assistantAuditFromContext(ctx); event != nil {
			event.targetID("note", noteID, "")
		}
		var edit assistantNoteEdit
		if err := json.Unmarshal(editJSON, &edit); err != nil {
			return err
		}
		changed := edit.Status == "pending"
		if changed {
			if input.Action == "confirm" {
				title, err := applyAssistantNoteEdit(ctx, tx, owner, noteID, edit)
				if errors.Is(err, errAssistantNoteEditStale) || errors.Is(err, sql.ErrNoRows) {
					c.JSON(http.StatusConflict, response{Code: 40932, Message: "笔记已变更或不可用，请取消这次预览后重新发起修改"})
					return nil
				}
				if err != nil {
					return err
				}
				message.NoteTitle = &title
				message.Content, edit.Status = "已更新这篇笔记。", "applied"
			} else {
				message.Content, edit.Status = "已取消这次修改。", "cancelled"
			}
			if edit.Receipt != "" {
				message.Content = edit.Receipt + "\n\n" + message.Content
			}
			message.NoteEdit, err = json.Marshal(edit)
			if err != nil {
				return err
			}
			if _, err := tx.ExecContext(ctx, "UPDATE assistant_message SET content=?,note_title=?,note_edit=? WHERE id=?",
				message.Content, message.NoteTitle, string(message.NoteEdit), message.ID); err != nil {
				return err
			}
		}
		if changed {
			if err = assistantMessageChanged(ctx, tx, assistantConversationID(c), owner, messageID); err != nil {
				return err
			}
		}
		if err := tx.Commit(); err != nil {
			return err
		}
		if event := assistantAuditFromContext(ctx); event != nil {
			event.Result = "replayed"
			if changed {
				event.Result = edit.Status
			}
		}
		c.JSON(http.StatusOK, response{Data: message})
		return nil
	}
}

var errAssistantNoteEditStale = errors.New("the note changed after preview")

func applyAssistantChange[T string | []string](change assistantNoteChange, current *T) error {
	var before T
	if err := json.Unmarshal(change.Before, &before); err != nil {
		return err
	}
	if !reflect.DeepEqual(before, *current) {
		return errAssistantNoteEditStale
	}
	return json.Unmarshal(change.After, current)
}

func applyAssistantNoteEdit(ctx context.Context, tx *sql.Tx, owner, id int64, edit assistantNoteEdit) (string, error) {
	note, err := readAssistantNoteForEdit(ctx, tx, owner, id)
	if err != nil {
		return "", err
	}
	current, err := assistantNoteFingerprint(note)
	if err != nil {
		return "", err
	}
	if current != edit.Snapshot {
		return "", errAssistantNoteEditStale
	}
	for _, change := range edit.Changes {
		switch change.Field {
		case "date":
			err = applyAssistantChange(change, &note.Date)
		case "time":
			err = applyAssistantChange(change, &note.EntryTime)
		case "title":
			err = applyAssistantChange(change, &note.Title)
		case "body":
			err = applyAssistantChange(change, &note.Body)
		case "tags":
			err = applyAssistantChange(change, &note.Tags)
		case "mood":
			err = applyAssistantChange(change, &note.Mood)
		case "paper":
			paper := assistantPaper(note)
			err = applyAssistantChange(change, &paper)
			setAssistantPaper(paper, &note.Paper, &note.PaperColor)
		default:
			return "", errors.New("unknown note edit field")
		}
		if err != nil {
			return "", err
		}
	}
	tags, _ := json.Marshal(note.Tags)
	_, err = tx.ExecContext(ctx, `UPDATE diary_entry SET title=?,body=?,entry_date=?,entry_time=?,tags=?,mood=?,paper=?,paper_color=?,updated_at=UTC_TIMESTAMP(3)
		WHERE id=? AND owner_id=? AND deleted_at IS NULL`, note.Title, note.Body, note.Date, nullIfEmpty(note.EntryTime), tags, note.Mood, note.Paper, nullIfEmpty(note.PaperColor), id, owner)
	if err != nil {
		return "", err
	}
	saved, err := readAssistantNoteForEdit(ctx, tx, owner, id)
	if err != nil {
		return "", err
	}
	if !matchesAssistantNoteInput(saved, diaryInput{Title: note.Title, Body: note.Body, Date: note.Date,
		EntryTime: note.EntryTime, Tags: note.Tags, Mood: note.Mood, Paper: note.Paper, PaperColor: note.PaperColor}) {
		return "", errors.New("修改笔记回读不一致")
	}
	return saved.Title, nil
}
