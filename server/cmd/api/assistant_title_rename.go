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
	Receipt  string                 `json:"receipt,omitempty"`
	Status   string                 `json:"status"`
	Items    []assistantRenameItem  `json:"items"`
	Prefix   string                 `json:"prefix,omitempty"`
	Revision int                    `json:"revision"`
	Retry    []assistantRenameRetry `json:"retry,omitempty"`
}

type assistantRenameRetry struct {
	Index int `json:"index"`
	assistantRenameItem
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
	plan := &assistantRenamePlan{Status: "pending", Prefix: prefix}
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

func (plan *assistantRenamePlan) previewRetry(ctx context.Context, tx *sql.Tx, owner int64) error {
	for index, previous := range plan.Items {
		if previous.Status != "failed" {
			continue
		}
		if plan.Prefix == "" {
			if oldPrefix, ok := strings.CutSuffix(strings.TrimSpace(previous.Before), previous.After); ok {
				plan.Prefix = strings.TrimSpace(oldPrefix)
			}
		}
		next := assistantRenameRetry{Index: index, assistantRenameItem: previous}
		table, available, err := renameTable(previous.Kind)
		if err != nil {
			return err
		}
		var title string
		err = tx.QueryRowContext(ctx, "SELECT title FROM "+table+" WHERE id=? AND owner_id=? AND "+available,
			previous.ID, owner).Scan(&title)
		switch {
		case errors.Is(err, sql.ErrNoRows):
			next.Reason = "记录已删除或不可访问，本次无法重试"
		case err != nil:
			return err
		default:
			next.assistantRenameItem = rebaseAssistantRenameItem(previous, plan.Prefix, title)
		}
		plan.Retry = append(plan.Retry, next)
	}
	return nil
}

func rebaseAssistantRenameItem(previous assistantRenameItem, prefix, title string) assistantRenameItem {
	next := assistantRenameItem{ID: previous.ID, Kind: previous.Kind, Before: title, After: title}
	rest, hasPrefix := strings.CutPrefix(title, prefix)
	switch {
	case prefix == "":
		next.Status, next.Reason = "failed", "无法确认原前缀，请重新发起改名"
	case !hasPrefix:
		next.Status, next.Reason = "skipped", "当前标题已无该前缀，无需修改"
	case strings.TrimSpace(rest) == "":
		next.Status, next.Reason = "failed", "去掉前缀后标题会为空"
	default:
		next.After = strings.TrimSpace(rest)
	}
	return next
}

func (plan *assistantRenamePlan) confirm(ctx context.Context, tx *sql.Tx, owner int64) (string, error) {
	if len(plan.Retry) == 0 {
		for i := range plan.Items {
			if err := applyAssistantRenameItem(ctx, tx, owner, &plan.Items[i]); err != nil {
				return "", err
			}
		}
	} else {
		for _, item := range plan.Retry {
			if item.Status == "" {
				if err := applyAssistantRenameItem(ctx, tx, owner, &item.assistantRenameItem); err != nil {
					return "", err
				}
			} else if item.Status == "skipped" {
				// Recheck the observation without writing: the prefix may have reappeared.
				table, available, err := renameTable(item.Kind)
				if err != nil {
					return "", err
				}
				var title string
				err = tx.QueryRowContext(ctx, "SELECT title FROM "+table+" WHERE id=? AND owner_id=? AND "+available+" FOR UPDATE",
					item.ID, owner).Scan(&title)
				switch {
				case errors.Is(err, sql.ErrNoRows):
					item.Status, item.Reason = "failed", "记录已删除或不可访问"
				case err != nil:
					return "", err
				case title != item.Before:
					item.Status, item.Reason = "failed", "标题在重新预览后已改变，请重新预览"
				}
			}
			plan.Items[item.Index] = item.assistantRenameItem
		}
		plan.Retry = nil
	}
	plan.Status = "applied"
	succeeded, skipped := 0, 0
	for _, item := range plan.Items {
		switch item.Status {
		case "succeeded":
			succeeded++
		case "skipped":
			skipped++
		}
	}
	summary := fmt.Sprintf("已逐项回读核对。成功 %d 项，失败 %d 项。", succeeded, len(plan.Items)-succeeded-skipped)
	if skipped > 0 {
		summary += fmt.Sprintf("无需修改 %d 项。", skipped)
	}
	return summary, nil
}

func assistantRenameAction(db *sql.DB) accountAction {
	return func(c *gin.Context, ctx context.Context, owner, version int64) error {
		var input struct {
			Action   string
			Revision int
		}
		if !bindAccountInput(c, &input) {
			return nil
		}
		if input.Action != "confirm" && input.Action != "cancel" && input.Action != "retry" {
			badAccountInput(c, "请选择确认、取消或重新预览改名")
			return nil
		}
		auditAssistantOperation(ctx, input.Action, "confirm", "cancel", "retry")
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
			WHERE m.id=? AND s.id=? AND s.owner_id=? AND m.note_id IS NULL AND m.note_edit IS NOT NULL
			AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(m.note_edit,'$.kind')),'')<>'schedule' FOR UPDATE`,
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
		changed := false
		pending := plan.Status == "pending" || len(plan.Retry) > 0
		if input.Revision == plan.Revision {
			switch {
			case pending && input.Action == "cancel":
				if len(plan.Retry) > 0 {
					plan.Retry = nil
				} else {
					plan.Status, message.Content = "cancelled", "已取消批量改名。"
				}
				changed = true
			case pending && input.Action == "confirm":
				message.Content, err = plan.confirm(ctx, tx, owner)
				if err != nil {
					return err
				}
				changed = true
			case plan.Status == "applied" && !pending && input.Action == "retry":
				if err := plan.previewRetry(ctx, tx, owner); err != nil {
					return err
				}
				changed = len(plan.Retry) > 0
			}
		}
		if changed {
			if plan.Receipt != "" && !strings.HasPrefix(message.Content, plan.Receipt) {
				message.Content = plan.Receipt + "\n\n" + message.Content
			}
			plan.Revision++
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
		result := "no_change"
		if changed {
			result = "processed"
		} else if input.Revision != plan.Revision {
			result = "stale_or_replayed"
		}
		auditAssistantPlan(assistantAuditFromContext(ctx), message, result)
		c.JSON(http.StatusOK, response{Data: message})
		return nil
	}
}
