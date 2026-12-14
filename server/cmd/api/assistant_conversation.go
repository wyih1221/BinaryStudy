package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"strconv"

	"github.com/gin-gonic/gin"
)

const (
	assistantMessageLimit        = 2000
	assistantHistoryLimit        = 12
	assistantHistoryMessageLimit = 1000
	assistantSavedNoteLimit      = 4
)

var (
	errAssistantConversationMissing = errors.New("assistant conversation missing")
	errAssistantConversationChanged = errors.New("assistant conversation changed")
)

type assistantConversation struct {
	ID    int64  `json:"id"`
	Title string `json:"title"`
}

type assistantMessage struct {
	ID        int64           `json:"id"`
	Role      string          `json:"role"`
	Content   string          `json:"content"`
	NoteID    *int64          `json:"noteId,omitempty"`
	NoteTitle *string         `json:"noteTitle,omitempty"`
	NoteEdit  json.RawMessage `json:"noteEdit,omitempty"`
}

type assistantContextMessage struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

type assistantSavedNote struct {
	ID    int64  `json:"id"`
	Title string `json:"title"`
}

func assistantConversationRoutes(router *gin.Engine, db *sql.DB, secret []byte) {
	const path = "/api/assistant/conversations"
	router.POST(path+"/:id/messages/:messageId/note-edit", accountEndpoint(db, secret, assistantNoteEditAction(db)))
	router.GET(path, accountEndpoint(db, secret, func(c *gin.Context, ctx context.Context, owner, _ int64) error {
		rows, err := db.QueryContext(ctx, "SELECT id,title FROM assistant_conversation WHERE owner_id=? ORDER BY updated_at DESC,id DESC", owner)
		if err != nil {
			return err
		}
		defer rows.Close()
		items := []assistantConversation{}
		for rows.Next() {
			var item assistantConversation
			if err := rows.Scan(&item.ID, &item.Title); err != nil {
				return err
			}
			items = append(items, item)
		}
		if err := rows.Err(); err != nil {
			return err
		}
		c.JSON(http.StatusOK, response{Data: items})
		return nil
	}))
	router.POST(path, accountEndpoint(db, secret, func(c *gin.Context, ctx context.Context, owner, _ int64) error {
		conversation := assistantConversation{Title: "新会话"}
		result, err := db.ExecContext(ctx, "INSERT INTO assistant_conversation (owner_id,title,updated_at) VALUES (?,?,UTC_TIMESTAMP(3))", owner, conversation.Title)
		if err != nil {
			return err
		}
		conversation.ID, err = result.LastInsertId()
		if err != nil {
			return err
		}
		c.JSON(http.StatusCreated, response{Data: conversation})
		return nil
	}))
	router.GET(path+"/:id", accountEndpoint(db, secret, func(c *gin.Context, ctx context.Context, owner, _ int64) error {
		id := assistantConversationID(c)
		conversation, _, err := readAssistantConversation(ctx, db, owner, id)
		if errors.Is(err, errAssistantConversationMissing) {
			assistantConversationFailure(c, err)
			return nil
		}
		if err != nil {
			return err
		}
		rows, err := db.QueryContext(ctx, `SELECT m.id,m.role,m.content,m.note_id,m.note_title,m.note_edit
			FROM assistant_message m JOIN assistant_conversation s ON s.id=m.conversation_id
			WHERE s.id=? AND s.owner_id=? ORDER BY m.id`, id, owner)
		if err != nil {
			return err
		}
		defer rows.Close()
		messages := []assistantMessage{}
		for rows.Next() {
			var message assistantMessage
			var editJSON []byte
			if err := rows.Scan(&message.ID, &message.Role, &message.Content, &message.NoteID, &message.NoteTitle, &editJSON); err != nil {
				return err
			}
			message.NoteEdit = editJSON
			messages = append(messages, message)
		}
		if err := rows.Err(); err != nil {
			return err
		}
		c.JSON(http.StatusOK, response{Data: gin.H{"conversation": conversation, "messages": messages}})
		return nil
	}))
}

func assistantConversationID(c *gin.Context) int64 {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil {
		return 0
	}
	return id
}

func assistantConversationFailure(c *gin.Context, err error) {
	switch {
	case errors.Is(err, errAssistantConversationMissing):
		c.JSON(http.StatusNotFound, response{Code: 40431, Message: "会话不存在"})
	case errors.Is(err, errAssistantConversationChanged):
		c.JSON(http.StatusConflict, response{Code: 40931, Message: "会话已在其他页面更新，请刷新后重试"})
	default:
		accountFailure(c, err)
	}
}

func readAssistantConversation(ctx context.Context, db *sql.DB, owner, id int64) (assistantConversation, int64, error) {
	conversation := assistantConversation{ID: id}
	var revision int64
	err := db.QueryRowContext(ctx, "SELECT title,revision FROM assistant_conversation WHERE id=? AND owner_id=?", id, owner).
		Scan(&conversation.Title, &revision)
	if errors.Is(err, sql.ErrNoRows) {
		err = errAssistantConversationMissing
	}
	return conversation, revision, err
}

func readAssistantContext(ctx context.Context, db *sql.DB, owner, id int64) ([]assistantContextMessage, []assistantSavedNote, error) {
	history := []assistantContextMessage{}
	rows, err := db.QueryContext(ctx, `SELECT m.role,LEFT(m.content,?)
		FROM assistant_message m JOIN assistant_conversation s ON s.id=m.conversation_id
		WHERE s.id=? AND s.owner_id=? ORDER BY m.id DESC LIMIT ?`, assistantHistoryMessageLimit, id, owner, assistantHistoryLimit)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var message assistantContextMessage
		if err := rows.Scan(&message.Role, &message.Content); err != nil {
			return nil, nil, err
		}
		history = append(history, message)
	}
	if err := rows.Err(); err != nil {
		return nil, nil, err
	}
	slices.Reverse(history)

	notes := []assistantSavedNote{}
	noteRows, err := db.QueryContext(ctx, `SELECT n.id,n.title
		FROM assistant_message m JOIN assistant_conversation s ON s.id=m.conversation_id
		JOIN diary_entry n ON n.id=m.note_id AND n.owner_id=s.owner_id AND n.deleted_at IS NULL
		WHERE s.id=? AND s.owner_id=? AND m.created_note=TRUE ORDER BY m.id DESC LIMIT ?`, id, owner, assistantSavedNoteLimit)
	if err != nil {
		return nil, nil, err
	}
	defer noteRows.Close()
	for noteRows.Next() {
		var note assistantSavedNote
		if err := noteRows.Scan(&note.ID, &note.Title); err != nil {
			return nil, nil, err
		}
		notes = append(notes, note)
	}
	return history, notes, noteRows.Err()
}

func saveAssistantTurn(ctx context.Context, db *sql.DB, owner, version, revision int64, conversation assistantConversation, content string, reply assistantReply) (gin.H, error) {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var active int
	if err := tx.QueryRowContext(ctx, "SELECT 1 FROM "+userTable+" WHERE id=? AND session_version=? AND deleted_at IS NULL FOR UPDATE", owner, version).Scan(&active); err != nil {
		return nil, err
	}
	if revision == 0 {
		title := []rune(content)
		conversation.Title = string(title[:min(len(title), 60)])
	}
	result, err := tx.ExecContext(ctx, `UPDATE assistant_conversation SET title=?,revision=revision+1,updated_at=UTC_TIMESTAMP(3)
		WHERE id=? AND owner_id=? AND revision=?`, conversation.Title, conversation.ID, owner, revision)
	if err != nil {
		return nil, err
	}
	changed, err := result.RowsAffected()
	if err != nil {
		return nil, err
	}
	if changed == 0 {
		return nil, errAssistantConversationChanged
	}

	answer := assistantMessage{Role: "assistant", Content: reply.Message}
	if reply.Note != nil {
		saved, err := insertDiaryEntry(ctx, tx, owner, *reply.Note)
		if err != nil {
			return nil, err
		}
		answer.NoteID, answer.NoteTitle = &saved.ID, &saved.Title
	} else if reply.EditNote != nil {
		if err := previewAssistantNoteEdit(ctx, tx, owner, *reply.EditNote, &answer); err != nil {
			return nil, err
		}
	} else if openNoteID := reply.OpenNoteID; openNoteID != 0 {
		var title string
		err := tx.QueryRowContext(ctx, "SELECT title FROM diary_entry WHERE id=? AND owner_id=? AND deleted_at IS NULL", openNoteID, owner).Scan(&title)
		switch {
		case errors.Is(err, sql.ErrNoRows):
			answer.Content = "这篇笔记已不可打开。"
		case err != nil:
			return nil, err
		default:
			answer.NoteID, answer.NoteTitle = &openNoteID, &title
			answer.Content = "这篇笔记叫《" + title + "》。"
		}
	}

	messages := []assistantMessage{{Role: "user", Content: content}, answer}
	for i := range messages {
		message := &messages[i]
		var editJSON *string
		if len(message.NoteEdit) != 0 {
			encoded := string(message.NoteEdit)
			editJSON = &encoded
		}
		result, err := tx.ExecContext(ctx, `INSERT INTO assistant_message (conversation_id,role,content,note_id,note_title,created_note,note_edit)
			VALUES (?,?,?,?,?,?,?)`, conversation.ID, message.Role, message.Content, message.NoteID, message.NoteTitle, i == 1 && reply.Note != nil, editJSON)
		if err != nil {
			return nil, err
		}
		message.ID, err = result.LastInsertId()
		if err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return gin.H{"conversation": conversation, "messages": messages}, nil
}
