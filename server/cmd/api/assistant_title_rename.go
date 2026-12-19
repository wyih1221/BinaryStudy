package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
)

type assistantRenameInput struct {
	Prefix     string  `json:"prefix"`
	NoteIDs    []int64 `json:"note_ids"`
	MindMapIDs []int64 `json:"mind_map_ids"`
	all        bool
}

type assistantRenameItem struct {
	ID     int64  `json:"id"`
	Kind   string `json:"kind"`
	Before string `json:"before"`
	After  string `json:"after"`
	Status string `json:"status,omitempty"`
	Reason string `json:"reason,omitempty"`
}

type assistantRenamePlan struct {
	Status string                `json:"status"`
	Items  []assistantRenameItem `json:"items"`
}

const renameScope = `所有(?:正式)?笔记和(?:个人)?思维导图(?:的)?标题(?:前面|开头)?的?`

var explicitTitleRename = regexp.MustCompile(`^(?:请)?(?:(?:去掉|移除)` + renameScope + `(.+)前缀|(?:把|将)` + renameScope + `(.+)前缀(?:去掉|移除))[。！!]?$`)
var explicitTitlePrefix = regexp.MustCompile(`^(?:「([^「」]+)」|“([^“”]+)”|【[^【】]+】)$`)

func explicitAssistantRename(message string) *assistantRenameInput {
	// Only intercept explicit account-wide prefix commands. Contextual requests use the model tool.
	command := explicitTitleRename.FindStringSubmatch(message)
	if command == nil {
		return nil
	}
	match := explicitTitlePrefix.FindStringSubmatch(strings.TrimSpace(command[1] + command[2]))
	if match == nil {
		return nil
	}
	prefix := match[0]
	for _, quoted := range match[1:] {
		if quoted != "" {
			prefix = quoted
		}
	}
	return &assistantRenameInput{Prefix: prefix, all: true}
}

func renameTable(kind string) (string, string, error) {
	switch kind {
	case "note":
		return "diary_entry", "deleted_at IS NULL", nil
	case "mind_map":
		return "mind_map", "is_official=0", nil
	default:
		return "", "", fmt.Errorf("unknown rename kind: %q", kind)
	}
}

func previewAssistantRename(ctx context.Context, tx *sql.Tx, owner int64, input assistantRenameInput) (*assistantRenamePlan, error) {
	prefix := strings.TrimSpace(input.Prefix)
	if prefix == "" {
		return nil, diaryInputError("请指定要去掉的标题前缀")
	}
	plan := &assistantRenamePlan{Status: "pending"}
	for _, scope := range []struct {
		kind string
		ids  []int64
	}{{"note", input.NoteIDs}, {"mind_map", input.MindMapIDs}} {
		ids := uniquePositiveIDs(scope.ids)
		if !input.all && len(ids) == 0 {
			continue
		}
		table, available, err := renameTable(scope.kind)
		if err != nil {
			return nil, err
		}
		query := "SELECT id,title FROM " + table + " WHERE owner_id=? AND " + available
		args := []any{owner}
		if !input.all {
			query += " AND id IN (?" + strings.Repeat(",?", len(ids)-1) + ")"
			for _, id := range ids {
				args = append(args, id)
			}
		}
		// INSTR treats '%' and '_' literally, and HasPrefix enforces the exact case.
		query += " AND INSTR(title,?)=1 ORDER BY id"
		if err := scanPracticeRows(ctx, tx, query, func(rows *sql.Rows) error {
			item := assistantRenameItem{Kind: scope.kind}
			if err := rows.Scan(&item.ID, &item.Before); err != nil {
				return err
			}
			if strings.HasPrefix(item.Before, prefix) {
				item.After = strings.TrimSpace(strings.TrimPrefix(item.Before, prefix))
				if item.After != "" {
					plan.Items = append(plan.Items, item)
				}
			}
			return nil
		}, append(args, prefix)...); err != nil {
			return nil, err
		}
	}
	if len(plan.Items) == 0 {
		return nil, nil
	}
	return plan, nil
}

func applyAssistantRenameItem(ctx context.Context, tx *sql.Tx, owner int64, item *assistantRenameItem) error {
	table, available, err := renameTable(item.Kind)
	if err != nil {
		return err
	}
	where := " WHERE id=? AND owner_id=? AND " + available
	var title string
	read := "SELECT title FROM " + table + where
	err = tx.QueryRowContext(ctx, read+" FOR UPDATE", item.ID, owner).Scan(&title)
	switch {
	case errors.Is(err, sql.ErrNoRows):
		item.Status, item.Reason = "failed", "记录已删除或不可访问"
		return nil
	case err != nil:
		return err
	case title == item.After:
		item.Status, item.Reason = "succeeded", "回读确认已是目标标题"
		return nil
	case title != item.Before:
		item.Status, item.Reason = "failed", "标题在预览后已改变，请重新预览"
		return nil
	}
	if _, err = tx.ExecContext(ctx, "UPDATE "+table+" SET title=?,updated_at=UTC_TIMESTAMP(3)"+where, item.After, item.ID, owner); err != nil {
		return err
	}
	if err = tx.QueryRowContext(ctx, read, item.ID, owner).Scan(&title); err != nil {
		return err
	}
	if title != item.After {
		return fmt.Errorf("rename readback mismatch for %s %d", item.Kind, item.ID)
	}
	item.Status = "succeeded"
	return nil
}

func assistantRenameAction(db *sql.DB) accountAction {
	return func(c *gin.Context, ctx context.Context, owner, version int64) error {
		var input struct{ Action string }
		if !bindAccountInput(c, &input) {
			return nil
		}
		if input.Action != "confirm" && input.Action != "cancel" {
			badAccountInput(c, "请选择确认或取消改名")
			return nil
		}
		messageID, _ := strconv.ParseInt(c.Param("messageId"), 10, 64)
		conversationID := assistantConversationID(c)
		tx, err := db.BeginTx(ctx, nil)
		if err != nil {
			return err
		}
		defer tx.Rollback()
		var active int
		if err = tx.QueryRowContext(ctx, "SELECT 1 FROM "+userTable+" WHERE id=? AND session_version=? AND deleted_at IS NULL FOR UPDATE", owner, version).Scan(&active); err != nil {
			return err
		}
		message := assistantMessage{ID: messageID, Role: "assistant"}
		var raw []byte
		err = tx.QueryRowContext(ctx, `SELECT m.content,m.note_edit
			FROM assistant_message m JOIN assistant_conversation s ON s.id=m.conversation_id
			WHERE m.id=? AND s.id=? AND s.owner_id=? AND m.note_id IS NULL AND m.note_edit IS NOT NULL FOR UPDATE`,
			messageID, conversationID, owner).Scan(&message.Content, &raw)
		if errors.Is(err, sql.ErrNoRows) {
			c.JSON(http.StatusNotFound, response{Code: 40431, Message: "批量改名预览不存在"})
			return nil
		}
		if err != nil {
			return err
		}
		var plan assistantRenamePlan
		if err := json.Unmarshal(raw, &plan); err != nil {
			return err
		}
		message.RenamePlan = &plan
		if plan.Status == "pending" {
			if input.Action == "cancel" {
				plan.Status, message.Content = "cancelled", "已取消批量改名。"
			} else {
				succeeded := 0
				for i := range plan.Items {
					if err := applyAssistantRenameItem(ctx, tx, owner, &plan.Items[i]); err != nil {
						return err
					}
					if plan.Items[i].Status == "succeeded" {
						succeeded++
					}
				}
				plan.Status = "applied"
				message.Content = fmt.Sprintf("已逐项回读核对。成功 %d 项，失败 %d 项。", succeeded, len(plan.Items)-succeeded)
			}
			encoded, err := json.Marshal(plan)
			if err != nil {
				return err
			}
			if _, err := tx.ExecContext(ctx, "UPDATE assistant_message SET content=?,note_edit=? WHERE id=?", message.Content, string(encoded), messageID); err != nil {
				return err
			}
			if _, err := tx.ExecContext(ctx, "UPDATE assistant_conversation SET revision=revision+1,updated_at=UTC_TIMESTAMP(3) WHERE id=? AND owner_id=?", conversationID, owner); err != nil {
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
