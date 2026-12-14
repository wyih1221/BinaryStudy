package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
)

type assistantNoteEditInput struct {
	ID    int64   `json:"id"`
	Title *string `json:"title"`
	Mood  *string `json:"mood"`
	Paper *string `json:"paper"`
}

func (edit *assistantNoteEditInput) normalize() bool {
	if edit.Title != nil {
		*edit.Title = strings.TrimSpace(*edit.Title)
		if utf8.RuneCountInString(*edit.Title) > 200 {
			return false
		}
	}
	if edit.Mood != nil {
		*edit.Mood = strings.TrimSpace(*edit.Mood)
		if utf8.RuneCountInString(*edit.Mood) > 40 {
			return false
		}
	}
	if edit.Paper != nil {
		switch *edit.Paper {
		case "cream", "rose", "blue", "mint":
		default:
			return false
		}
	}
	return edit.Title != nil || edit.Mood != nil || edit.Paper != nil
}

type assistantNoteChange struct {
	Field  string `json:"field"`
	Before string `json:"before"`
	After  string `json:"after"`
}

type assistantNoteEdit struct {
	Status  string                `json:"status"`
	Changes []assistantNoteChange `json:"changes"`
}

type assistantNoteMetadata struct {
	title, mood, paper, paperColor string
}

func (note assistantNoteMetadata) effectivePaper() string {
	if note.paperColor != "" {
		return note.paperColor
	}
	return note.paper
}

func readAssistantNoteMetadata(ctx context.Context, tx *sql.Tx, owner, id int64) (assistantNoteMetadata, error) {
	var note assistantNoteMetadata
	err := tx.QueryRowContext(ctx, `SELECT title,mood,paper,COALESCE(paper_color,'') FROM diary_entry
		WHERE id=? AND owner_id=? AND deleted_at IS NULL FOR UPDATE`, id, owner).
		Scan(&note.title, &note.mood, &note.paper, &note.paperColor)
	return note, err
}

func previewAssistantNoteEdit(ctx context.Context, tx *sql.Tx, owner int64, input assistantNoteEditInput, answer *assistantMessage) error {
	note, err := readAssistantNoteMetadata(ctx, tx, owner, input.ID)
	if errors.Is(err, sql.ErrNoRows) {
		answer.Content = "这篇笔记已不可打开。"
		return nil
	}
	if err != nil {
		return err
	}
	edit := assistantNoteEdit{Status: "pending"}
	for _, field := range []struct {
		name, before string
		after        *string
	}{
		{"title", note.title, input.Title},
		{"mood", note.mood, input.Mood},
		{"paper", note.effectivePaper(), input.Paper},
	} {
		if field.after != nil && field.before != *field.after {
			edit.Changes = append(edit.Changes, assistantNoteChange{field.name, field.before, *field.after})
		}
	}
	answer.NoteID, answer.NoteTitle = &input.ID, &note.title
	if len(edit.Changes) == 0 {
		answer.Content = "这篇笔记已经是你要的设置。"
		return nil
	}
	answer.Content = "请确认这篇笔记的修改。"
	answer.NoteEdit, err = json.Marshal(edit)
	return err
}

func assistantNoteEditAction(db *sql.DB) accountAction {
	return func(c *gin.Context, ctx context.Context, owner, _ int64) error {
		var input struct{ Action string }
		if !bindAccountInput(c, &input) {
			return nil
		}
		if input.Action != "confirm" && input.Action != "cancel" {
			badAccountInput(c, "请选择确认或取消修改")
			return nil
		}
		messageID, _ := strconv.ParseInt(c.Param("messageId"), 10, 64)
		tx, err := db.BeginTx(ctx, nil)
		if err != nil {
			return err
		}
		defer tx.Rollback()
		message := assistantMessage{ID: messageID, Role: "assistant"}
		var noteID int64
		var editJSON []byte
		err = tx.QueryRowContext(ctx, `SELECT m.content,m.note_id,m.note_title,m.note_edit
			FROM assistant_message m JOIN assistant_conversation s ON s.id=m.conversation_id
			WHERE m.id=? AND s.id=? AND s.owner_id=? AND m.note_edit IS NOT NULL FOR UPDATE`,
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
		var edit assistantNoteEdit
		if err := json.Unmarshal(editJSON, &edit); err != nil {
			return err
		}
		if edit.Status == "pending" {
			if input.Action == "confirm" {
				title, err := applyAssistantNoteEdit(ctx, tx, owner, noteID, edit.Changes)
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
			message.NoteEdit, err = json.Marshal(edit)
			if err != nil {
				return err
			}
			if _, err := tx.ExecContext(ctx, "UPDATE assistant_message SET content=?,note_title=?,note_edit=? WHERE id=?",
				message.Content, message.NoteTitle, string(message.NoteEdit), message.ID); err != nil {
				return err
			}
		}
		if err := tx.Commit(); err != nil {
			return err
		}
		c.JSON(http.StatusOK, response{Data: message})
		return nil
	}
}

var errAssistantNoteEditStale = errors.New("the note changed after preview")

func applyAssistantNoteEdit(ctx context.Context, tx *sql.Tx, owner, id int64, changes []assistantNoteChange) (string, error) {
	note, err := readAssistantNoteMetadata(ctx, tx, owner, id)
	if err != nil {
		return "", err
	}
	for _, change := range changes {
		switch change.Field {
		case "title":
			if note.title != change.Before {
				return "", errAssistantNoteEditStale
			}
			note.title = change.After
		case "mood":
			if note.mood != change.Before {
				return "", errAssistantNoteEditStale
			}
			note.mood = change.After
		case "paper":
			if note.effectivePaper() != change.Before {
				return "", errAssistantNoteEditStale
			}
			note.paper, note.paperColor = change.After, ""
		default:
			return "", errors.New("unknown note edit field")
		}
	}
	_, err = tx.ExecContext(ctx, `UPDATE diary_entry SET title=?,mood=?,paper=?,paper_color=?,updated_at=UTC_TIMESTAMP(3)
		WHERE id=? AND owner_id=? AND deleted_at IS NULL`, note.title, note.mood, note.paper, nullIfEmpty(note.paperColor), id, owner)
	return note.title, err
}
