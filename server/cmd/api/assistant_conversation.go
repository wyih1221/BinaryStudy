package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
)

const assistantMessageLimit = 50000

var (
	errAssistantConversationMissing = errors.New("assistant conversation missing")
	errAssistantConversationChanged = errors.New("assistant conversation changed")
	errAssistantMessageMissing      = errors.New("assistant message missing")
)

type assistantConversation struct {
	ID        int64  `json:"id"`
	Title     string `json:"title"`
	UpdatedAt string `json:"updatedAt,omitempty"`
}

type assistantToolStep struct {
	Tool       string `json:"tool,omitempty"`
	Label      string `json:"label"`
	DurationMs int64  `json:"durationMs,omitempty"`
}

type assistantProcessStep struct {
	Kind       string `json:"kind"`
	Status     string `json:"status,omitempty"`
	Content    string `json:"-"`
	Thinking   string `json:"thinking,omitempty"`
	Tool       string `json:"tool,omitempty"`
	Label      string `json:"label,omitempty"`
	DurationMs int64  `json:"durationMs,omitempty"`
}

// Keep internal review and repair events out of both live and saved conversations.
func (step assistantProcessStep) visible() bool {
	if step.Kind == "reasoning" {
		return step.Thinking != "" && step.DurationMs > 0
	}
	if step.Kind != "phase" && step.Kind != "tool" {
		return false
	}
	if step.Kind != "phase" || step.Status == "blocked" || step.Status == "failed" ||
		(step.Tool == "scope" && step.Status == "skipped") {
		return true
	}
	switch step.Tool {
	case "draft", "evidence", "review", "repair", "recheck", "write", "selection", "replan", "scope", "research":
		return false
	}
	return step.Tool == "plan" || step.Status != "warning"
}

func publicProcessSteps(steps []assistantProcessStep) []assistantProcessStep {
	var result []assistantProcessStep
	for _, step := range steps {
		if step.visible() {
			result = append(result, step)
		}
	}
	return result
}

type assistantReference struct {
	Chars         int              `json:"chars,omitempty"`
	Status        string           `json:"status,omitempty"`
	ContextImages []assistantImage `json:"contextImages,omitempty"`
	Kind          string           `json:"kind"`
	ID            string           `json:"id"`
	Title         string           `json:"title"`
	Content       string           `json:"content,omitempty"`
}

type assistantImage struct {
	Name    string `json:"name,omitempty"`
	DataURL string `json:"dataUrl"`
}

type assistantMessageMeta struct {
	MemoryRevision int64  `json:"memoryRevision,omitempty"`
	TurnID         string `json:"turnId,omitempty"`
	AnalysisID     int64  `json:"analysisId,omitempty"`
	ClientResult   string `json:"clientResult,omitempty"`
	assistantMessageImages

	ReasoningMs  int64                  `json:"reasoningMs,omitempty"`
	ToolSteps    []assistantToolStep    `json:"toolSteps,omitempty"`
	ProcessSteps []assistantProcessStep `json:"processSteps,omitempty"`
	CreatedAt    string                 `json:"createdAt,omitempty"`
	Suggestions  []string               `json:"suggestions,omitempty"`
	References   []assistantReference   `json:"references,omitempty"`
}

type assistantMessage struct {
	TurnID          string                    `json:"turnId,omitempty"`
	AnalysisID      int64                     `json:"analysisId,omitempty"`
	ClientPending   bool                      `json:"clientPending,omitempty"`
	ClientResult    string                    `json:"clientResult,omitempty"`
	ID              int64                     `json:"id"`
	Role            string                    `json:"role"`
	Content         string                    `json:"content"`
	NoteID          *int64                    `json:"noteId,omitempty"`
	CreatedNote     bool                      `json:"createdNote,omitempty"`
	NoteTitle       *string                   `json:"noteTitle,omitempty"`
	NoteEdit        json.RawMessage           `json:"noteEdit,omitempty"`
	RenamePlan      *assistantRenamePlan      `json:"renamePlan,omitempty"`
	ScheduleChanges *assistantScheduleChanges `json:"scheduleChanges,omitempty"`

	ReasoningMs  int64                  `json:"reasoningMs,omitempty"`
	ToolSteps    []assistantToolStep    `json:"toolSteps,omitempty"`
	ProcessSteps []assistantProcessStep `json:"processSteps,omitempty"`
	CreatedAt    string                 `json:"createdAt,omitempty"`
	Suggestions  []string               `json:"suggestions,omitempty"`
	References   []assistantReference   `json:"references,omitempty"`
	Images       []assistantImage       `json:"images,omitempty"`
}

type assistantContextMessage struct {
	ImageCount int              `json:"imageCount,omitempty"`
	ID         int64            `json:"-"`
	Role       string           `json:"role"`
	Content    string           `json:"content"`
	Images     []assistantImage `json:"images,omitempty"`
}

func assistantConversationRoutes(router *gin.Engine, db *sql.DB, secret []byte) {
	const path = "/api/assistant/conversations"
	router.POST(path+"/:id/messages/:messageId/note-edit", auditAssistantConfirmation("note", accountEndpoint(db, secret, assistantNoteEditAction(db))))
	router.POST(path+"/:id/messages/:messageId/title-rename", auditAssistantConfirmation("title_rename", accountEndpoint(db, secret, assistantRenameAction(db))))
	router.POST(path+"/:id/messages/:messageId/schedule-changes", auditAssistantConfirmation("change_plan", accountEndpoint(db, secret, assistantScheduleChangeAction(db))))
	router.POST(path+"/:id/messages/:messageId/client-result", accountEndpoint(db, secret, func(c *gin.Context, ctx context.Context, owner, _ int64) error {
		var input struct{ Status string }
		if !bindAccountInput(c, &input) {
			return nil
		}
		label := map[string]string{"cancelled": "已取消，未执行", "success": "执行成功", "failed": "执行失败", "partial": "部分操作失败", "download": "已发起下载，请检查浏览器下载记录", "started": "已启动计时", "paused": "已暂停计时", "resumed": "已恢复计时", "busy": "未启动，已有计时或正在保存", "inactive": "未暂停，没有运行中的计时", "running": "未恢复，没有暂停中的计时", "duration": "未启动，时长超出范围"}[input.Status]
		mid, err := strconv.ParseInt(c.Param("messageId"), 10, 64)
		if err != nil || mid <= 0 || label == "" {
			badAccountInput(c, "无效的本机回执")
			return nil
		}
		result := "原设备回报：" + label + "。"
		res, err := db.ExecContext(ctx, `UPDATE assistant_conversation s JOIN assistant_message m ON s.id=m.conversation_id
 SET m.meta=JSON_SET(m.meta,'$.clientResult',?),s.context_summary=IF(s.summary_through>=m.id,NULL,s.context_summary),s.summary_through=IF(s.summary_through>=m.id,0,s.summary_through),s.revision=s.revision+1
 WHERE s.id=? AND s.owner_id=? AND m.id=? AND m.role='assistant' AND JSON_UNQUOTE(JSON_EXTRACT(m.meta,'$.clientResult')) IN (?,?,?)`, result, assistantConversationID(c), owner, mid, pendingDeviceResult, "原设备回报：执行失败。", "原设备回报：部分操作失败。")
		if err != nil {
			return err
		}
		n, err := res.RowsAffected()
		if err != nil {
			return err
		}
		if n == 0 {
			badAccountInput(c, "找不到对应的设备操作")
			return nil
		}
		c.JSON(http.StatusOK, response{Data: gin.H{"clientResult": result}})
		return nil
	}))
	router.GET(path, accountEndpoint(db, secret, func(c *gin.Context, ctx context.Context, owner, _ int64) error {
		rows, err := db.QueryContext(ctx, "SELECT id,title,updated_at FROM assistant_conversation WHERE owner_id=? ORDER BY updated_at DESC,id DESC", owner)
		if err != nil {
			return err
		}
		defer rows.Close()
		items := []assistantConversation{}
		for rows.Next() {
			var item assistantConversation
			var updatedAt time.Time
			if err := rows.Scan(&item.ID, &item.Title, &updatedAt); err != nil {
				return err
			}
			item.UpdatedAt = updatedAt.UTC().Format(time.RFC3339)
			items = append(items, item)
		}
		if err := rows.Err(); err != nil {
			return err
		}
		c.JSON(http.StatusOK, response{Data: items})
		return nil
	}))
	router.POST(path, accountEndpoint(db, secret, func(c *gin.Context, ctx context.Context, owner, _ int64) error {
		conversation := assistantConversation{
			Title:     "新会话",
			UpdatedAt: time.Now().UTC().Format(time.RFC3339),
		}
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

		limit, e := strconv.Atoi(c.DefaultQuery("limit", "0"))
		before, b := strconv.ParseInt(c.DefaultQuery("before", "0"), 10, 64)
		if e != nil || b != nil || limit < 0 || limit > 100 || before < 0 {
			badAccountInput(c, "无效的分页参数")
			return nil
		}
		query := `SELECT m.id,m.role,m.content,m.note_id,m.note_title,m.note_edit,m.meta,m.created_note
 FROM assistant_message m JOIN assistant_conversation s ON s.id=m.conversation_id WHERE s.id=? AND s.owner_id=?`
		args := []any{id, owner}
		if before > 0 {
			query += " AND m.id<?"
			args = append(args, before)
		}
		query += " ORDER BY m.id DESC"
		if limit > 0 {
			query += " LIMIT ?"
			args = append(args, limit+1)
		}
		rows, err := db.QueryContext(ctx, query, args...)
		if err != nil {
			return err
		}
		defer rows.Close()
		messages := []assistantMessage{}
		for rows.Next() {
			var message assistantMessage
			var editJSON []byte
			var metaJSON []byte
			if err := rows.Scan(&message.ID, &message.Role, &message.Content, &message.NoteID, &message.NoteTitle, &editJSON, &metaJSON, &message.CreatedNote); err != nil {
				return err
			}
			if len(metaJSON) != 0 {
				var meta assistantMessageMeta
				if err := json.Unmarshal(metaJSON, &meta); err != nil {
					return err
				}
				message.TurnID, message.ClientResult = meta.TurnID, meta.ClientResult
				message.AnalysisID = meta.AnalysisID
				message.ClientPending = meta.ClientResult == pendingDeviceResult
				message.ReasoningMs = meta.ReasoningMs
				message.ToolSteps = meta.ToolSteps
				message.ProcessSteps = publicProcessSteps(meta.ProcessSteps)
				message.CreatedAt = meta.CreatedAt
				message.Suggestions = meta.Suggestions
				message.References = meta.References
				message.Images = meta.Images
			}
			if len(editJSON) != 0 && message.NoteID == nil {
				var header struct{ Kind string }
				if err := json.Unmarshal(editJSON, &header); err != nil {
					return err
				}
				if header.Kind == scheduleChangesKind {
					message.ScheduleChanges = &assistantScheduleChanges{}
					if err := json.Unmarshal(editJSON, message.ScheduleChanges); err != nil {
						return err
					}
				} else {
					message.RenamePlan = &assistantRenamePlan{}
					if err := json.Unmarshal(editJSON, message.RenamePlan); err != nil {
						return err
					}
				}
			} else {
				message.NoteEdit = editJSON
			}
			messages = append(messages, message)
		}
		if err := rows.Err(); err != nil {
			return err
		}
		hasMore := limit > 0 && len(messages) > limit
		if hasMore {
			messages[limit] = assistantMessage{}
			messages = messages[:limit:limit]
		}
		slices.Reverse(messages)
		data := gin.H{"conversation": conversation, "messages": messages, "hasMore": hasMore}
		if before == 0 {
			pending, err := db.QueryContext(ctx, `SELECT receipts FROM assistant_turn
                WHERE conversation_id=? AND state<>'saved' AND receipts IS NOT NULL`, id)
			if err != nil {
				return err
			}
			defer pending.Close()
			var receipts []string
			for pending.Next() {
				var detail string
				if err := pending.Scan(&detail); err != nil {
					return err
				}
				receipts = append(receipts, detail)
			}
			if err := pending.Err(); err != nil {
				return err
			}
			if len(receipts) > 0 {
				data["unpairedReceipts"] = receipts
			}
		}
		c.JSON(http.StatusOK, response{Data: data})
		return nil
	}))
	router.PATCH(path+"/:id", accountEndpoint(db, secret, func(c *gin.Context, ctx context.Context, owner, _ int64) error {
		id := assistantConversationID(c)
		var input struct{ Title string }
		if !bindAccountInput(c, &input) {
			return nil
		}
		title, ok := normalizeConversationTitle(input.Title)
		if !ok {
			badAccountInput(c, "对话名称需为 1 至 60 个字符")
			return nil
		}
		if _, _, err := readAssistantConversation(ctx, db, owner, id); err != nil {
			assistantConversationFailure(c, err)
			return nil
		}
		if _, err := db.ExecContext(ctx, "UPDATE assistant_conversation SET title=?,updated_at=UTC_TIMESTAMP(3) WHERE id=? AND owner_id=?", title, id, owner); err != nil {
			return err
		}
		c.JSON(http.StatusOK, response{Data: assistantConversation{ID: id, Title: title}})
		return nil
	}))
	router.DELETE(path+"/:id", accountEndpoint(db, secret, func(c *gin.Context, ctx context.Context, owner, _ int64) error {
		id := assistantConversationID(c)
		result, err := db.ExecContext(ctx, "DELETE FROM assistant_conversation WHERE id=? AND owner_id=?", id, owner)
		if err != nil {
			return err
		}
		affected, err := result.RowsAffected()
		if err != nil {
			return err
		}
		if affected == 0 {
			assistantConversationFailure(c, errAssistantConversationMissing)
			return nil
		}
		c.JSON(http.StatusOK, response{Data: gin.H{"deleted": true}})
		return nil
	}))
	router.DELETE(path, accountEndpoint(db, secret, func(c *gin.Context, ctx context.Context, owner, _ int64) error {
		var input struct {
			IDs []int64 `json:"ids"`
			All bool    `json:"all"`
		}
		if !bindAccountInput(c, &input) {
			return nil
		}
		if input.All {
			result, err := db.ExecContext(ctx, "DELETE FROM assistant_conversation WHERE owner_id=?", owner)
			if err != nil {
				return err
			}
			affected, _ := result.RowsAffected()
			c.JSON(http.StatusOK, response{Data: gin.H{"deleted": affected}})
			return nil
		}
		ids := uniquePositiveIDs(input.IDs)
		if len(ids) == 0 {
			badAccountInput(c, "请选择要删除的对话")
			return nil
		}
		if len(ids) > 200 {
			badAccountInput(c, "每次最多删除 200 条对话")
			return nil
		}
		placeholders := strings.TrimSuffix(strings.Repeat("?,", len(ids)), ",")
		args := make([]any, 0, len(ids)+1)
		args = append(args, owner)
		for _, id := range ids {
			args = append(args, id)
		}
		result, err := db.ExecContext(ctx, "DELETE FROM assistant_conversation WHERE owner_id=? AND id IN ("+placeholders+")", args...)
		if err != nil {
			return err
		}
		affected, _ := result.RowsAffected()
		c.JSON(http.StatusOK, response{Data: gin.H{"deleted": affected}})
		return nil
	}))
}

func normalizeConversationTitle(raw string) (string, bool) {
	title := strings.TrimSpace(raw)
	count := utf8.RuneCountInString(title)
	return title, count >= 1 && count <= 60
}

func uniquePositiveIDs(ids []int64) []int64 {
	seen := make(map[int64]struct{}, len(ids))
	result := make([]int64, 0, len(ids))
	for _, id := range ids {
		if id <= 0 {
			continue
		}
		if _, ok := seen[id]; ok {
			continue
		}
		seen[id] = struct{}{}
		result = append(result, id)
	}
	return result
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
	case errors.Is(err, errAssistantMessageMissing):
		c.JSON(http.StatusNotFound, response{Code: 40432, Message: "要重发的消息不存在"})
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

func readAssistantContext(ctx context.Context, db *sql.DB, owner, id, afterID, beforeID int64) ([]assistantContextMessage, error) {
	history := []assistantContextMessage{}
	query := `SELECT m.id,m.role,m.content,JSON_UNQUOTE(JSON_EXTRACT(m.meta,'$.clientResult')),JSON_LENGTH(m.meta,'$.images')
		FROM assistant_message m JOIN assistant_conversation s ON s.id=m.conversation_id
		WHERE s.id=? AND s.owner_id=? AND m.id>?`
	args := []any{id, owner, afterID}
	if beforeID > 0 {
		query += " AND m.id<?"
		args = append(args, beforeID)
	}
	query += " ORDER BY m.id"
	rows, err := db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var message assistantContextMessage
		var device *string
		var count *int
		if err := rows.Scan(&message.ID, &message.Role, &message.Content, &device, &count); err != nil {
			return nil, err
		}
		if device != nil {
			message.Content += "\n" + *device
		}
		if count != nil {
			message.ImageCount = *count
		}
		history = append(history, message)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	return history, nil
}

func sanitizeConversationTitle(raw string) string {
	text := strings.NewReplacer("\r", " ", "\n", " ", "\t", " ").Replace(raw)
	text = strings.Join(strings.Fields(text), " ")
	for {
		trimmed := strings.Trim(text, "\"'“”‘’「」『』《》 ")
		trimmed = strings.TrimRight(trimmed, "。！？!?.,，；;:： ")
		if trimmed == text {
			break
		}
		text = trimmed
	}
	runes := []rune(text)
	if len(runes) > 60 {
		return strings.TrimSpace(string(runes[:60]))
	}
	return text
}

const pendingDeviceResult = "原设备尚未回报执行结果，刷新不会自动重试。"
const pendingNoteStatus = "笔记已生成，保存待确认。"

func saveAssistantTurn(ctx context.Context, db *sql.DB, prep *assistantPreparedRun, reply assistantReply) (gin.H, error) {
	started := time.Now()
	owner, version, revision := prep.owner, prep.version, prep.revision
	conversation, content := prep.conversation, prep.message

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
		if candidate := sanitizeConversationTitle(reply.Title); candidate != "" {
			conversation.Title = candidate
		} else {
			title := []rune(content)
			conversation.Title = string(title[:min(len(title), 60)])
		}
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

	if prep.turnID != "" {
		// The final message and the claim commit together. A stopped turn can
		// only append a receipt for an earlier direct write after revocation.
		receiptOnly := prep.grant != nil && prep.grant.closed && prep.grant.receiptSummary() != ""
		res, err := tx.ExecContext(ctx, `UPDATE assistant_turn SET state='saved',receipts=NULL
            WHERE conversation_id=? AND turn_id=? AND (state='running' OR (state='stopped' AND ?))`, conversation.ID, prep.turnID, receiptOnly)
		if err != nil {
			return nil, err
		}
		if n, err := res.RowsAffected(); err != nil || n != 1 {
			return nil, errAssistantConversationChanged
		}
	}
	if reply.SummarySkipped {
		prep.through = 0
	}
	if prep.through > 0 {
		if prep.through > 0 && (strings.TrimSpace(reply.Summary) == "" || len(reply.Summary) > 65535) {
			return nil, errors.New("invalid conversation summary")
		}
		if _, err = tx.ExecContext(ctx, "UPDATE assistant_conversation SET context_summary=?,summary_through=? WHERE id=? AND owner_id=?", reply.Summary, prep.through, conversation.ID, owner); err != nil {
			return nil, err
		}
	}
	var memoryRevision int64
	if prep.files.Auto && (prep.grant == nil || !prep.grant.readOnly) {
		memory := rememberMessage(prep.files.Memory, content)
		if memory != prep.files.Memory {
			if prep.files.Revision == 0 {
				if _, err = tx.ExecContext(ctx, "INSERT INTO user_setting(user_id) VALUES(?) ON DUPLICATE KEY UPDATE user_id=user_id", owner); err != nil {
					return nil, err
				}
			}
			changed, err := tx.ExecContext(ctx, "UPDATE user_setting SET memory_md=?,memory_revision=memory_revision+1 WHERE user_id=? AND memory_revision=? AND auto_memory=1", memory, owner, prep.files.Revision)
			if err != nil {
				return nil, err
			}
			if n, err := changed.RowsAffected(); err != nil {
				return nil, err
			} else if n == 0 {
				reply.Message += "\n\n记忆设置已变化，本轮偏好未保存。"
			} else if rememberMessage("", content) != "" {
				memoryRevision = prep.files.Revision + 1
			}
		}
	}
	nowISO := time.Now().UTC().Format(time.RFC3339)
	answer := assistantMessage{
		Role:         "assistant",
		Content:      reply.Message,
		TurnID:       prep.turnID,
		ReasoningMs:  reply.ReasoningMs,
		ToolSteps:    reply.ToolSteps,
		ProcessSteps: publicProcessSteps(reply.ProcessSteps),
		CreatedAt:    nowISO,
		Suggestions:  reply.Suggestions,
	}
	creation := reply.LearningCreation
	writePreviewResult := "previewed"
	if creation == nil && reply.Note != nil && !prep.autoExecute {
		creation = &assistantLearningCreation{Notes: []assistantLearningNote{{diaryInput: *reply.Note}}}
	}
	if reply.NoteWrite != nil {
		answer.ScheduleChanges, err = previewAssistantNoteWrite(ctx, tx, owner, *reply.NoteWrite, prep.activity.Date)
		var invalid diaryInputError
		switch {
		case errors.Is(err, sql.ErrNoRows):
			answer.Content = "有笔记不可访问，未生成写入预览。"
			writePreviewResult = "not_found_or_denied"
		case errors.As(err, &invalid):
			answer.Content = "无法生成预览。" + invalid.Error()
			writePreviewResult = "invalid"
		case err != nil:
			return nil, err
		case answer.ScheduleChanges == nil:
			answer.Content = "没有符合条件的笔记。"
			writePreviewResult = "no_targets"
		default:
			answer.Content = "请核对笔记改动范围，确认后才会执行。"
		}
	} else if len(reply.PaperWrites) != 0 {
		answer.ScheduleChanges, err = previewAssistantPaperWrites(ctx, tx, owner, reply.PaperWrites)
		if err != nil {
			return nil, err
		}
		answer.Content = paperPreviewMessage(answer.ScheduleChanges)
		if creation != nil {
			combined, err := previewLearningCreation(ctx, tx, owner, creation, prep.activity.Date)
			if err != nil {
				return nil, err
			}
			for _, item := range answer.ScheduleChanges.Items {
				item.Index = len(combined.Items)
				combined.Items = append(combined.Items, item)
			}
			answer.ScheduleChanges = combined
			answer.Content += " 请一并核对下方学习任务，确认后逐项创建。"
		}
		summary := reply.PaperScope
		if reply.KeepStudyAnswer {
			summary = reply.Message
		}
		if summary != "" {
			answer.ScheduleChanges.StudyAnswer = summary
			answer.Content = summary + "\n\n" + answer.Content
		}
	} else if creation != nil {
		answer.ScheduleChanges, err = previewLearningCreation(ctx, tx, owner, creation, prep.activity.Date)
		if err != nil {
			return nil, err
		}
		answer.Content = "这是批量创建预览。请核对笔记、思维导图和课程内容，确认后才会保存。"
		if reply.Note != nil {
			answer.ScheduleChanges.SingleNote = true
			answer.Content = pendingNoteStatus
		}
		if noteMessage := deferredLearningNoteMessage(answer.ScheduleChanges); noteMessage != "" {
			answer.Content = noteMessage
		}
	} else if len(reply.ScheduleChanges) != 0 {
		answer.ScheduleChanges, err = previewScheduleChanges(ctx, tx, owner, reply.ScheduleChanges)
		if err != nil {
			return nil, err
		}
		answer.Content = "请查看课表改动预览，确认后才会保存。"
	} else if reply.Rename != nil {
		answer.RenamePlan, err = previewAssistantRename(ctx, tx, owner, *reply.Rename)
		if err != nil {
			return nil, err
		}
		if answer.RenamePlan == nil {
			answer.Content = "没有找到可改名的匹配标题。"
			writePreviewResult = "no_targets_or_denied"
		} else {
			answer.Content = fmt.Sprintf("已找到 %d 个匹配标题。查看预览并确认后才会修改。", len(answer.RenamePlan.Items))
		}
	} else if reply.Note != nil {
		saved, err := insertDiaryEntry(ctx, tx, owner, *reply.Note)
		if err != nil {
			return nil, err
		}
		if !matchesAssistantNoteInput(saved, *reply.Note) {
			return nil, errors.New("新建笔记回读不一致")
		}
		answer.NoteID, answer.NoteTitle = &saved.ID, &saved.Title
		answer.Content = "已保存学习笔记。"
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
		}
	}

	if reply.KeepStudyAnswer && len(reply.PaperWrites) == 0 && reply.LearningCreation != nil && answer.ScheduleChanges != nil {
		answer.ScheduleChanges.StudyAnswer = reply.Message
		answer.Content = reply.Message + "\n\n" + answer.Content
	}
	if reply.KeepStudyAnswer && reply.Note != nil {
		answer.Content = reply.Message + "\n\n" + answer.Content
	}
	if prep.autoExecute && !paperPreviewOnly(prep.message) && answer.ScheduleChanges != nil && answer.ScheduleChanges.canAutoExecute() {
		changed, err := advanceScheduleChanges(ctx, tx, owner, "confirm", &answer)
		if err != nil {
			return nil, err
		}
		if changed {
			answer.ScheduleChanges.Revision++
		}
	}
	if prep.autoExecute && answer.RenamePlan != nil {
		answer.Content, err = answer.RenamePlan.confirm(ctx, tx, owner)
		if err != nil {
			return nil, err
		}
		answer.RenamePlan.Revision++
	}
	if prep.autoExecute && answer.NoteID != nil && len(answer.NoteEdit) != 0 {
		var edit assistantNoteEdit
		if err := json.Unmarshal(answer.NoteEdit, &edit); err != nil {
			return nil, err
		}
		if edit.Status == "pending" {
			title, err := applyAssistantNoteEdit(ctx, tx, owner, *answer.NoteID, edit)
			if err != nil && !errors.Is(err, errAssistantNoteEditStale) && !errors.Is(err, sql.ErrNoRows) {
				return nil, err
			}
			if err == nil {
				answer.NoteTitle = &title
				answer.Content, edit.Status = "已更新这篇笔记。", "applied"
				answer.NoteEdit, err = json.Marshal(edit)
				if err != nil {
					return nil, err
				}
			}
		}
	}

	if prep.grant != nil {
		if receipt := prep.grant.receiptSummary(); receipt != "" {
			answer.Content = receipt + "\n\n" + answer.Content
			if answer.RenamePlan != nil {
				answer.RenamePlan.Receipt = receipt
			}
			if len(answer.NoteEdit) > 0 {
				var edit assistantNoteEdit
				if err := json.Unmarshal(answer.NoteEdit, &edit); err != nil {
					return nil, err
				}
				edit.Receipt = receipt
				answer.NoteEdit, err = json.Marshal(edit)
				if err != nil {
					return nil, err
				}
			}
			if plan := answer.ScheduleChanges; plan != nil && !plan.SingleNote {
				plan.StudyAnswer = strings.TrimSpace(receipt + "\n\n" + plan.StudyAnswer)
			}
		}
	}
	if len(reply.Plan)+len(reply.SchedulePlan)+len(reply.MindMapPlan)+len(reply.UtilityPlan) > 0 {
		answer.ClientResult = pendingDeviceResult
		answer.ClientPending = true
	}
	messages := []assistantMessage{{Role: "user", Content: content, CreatedAt: nowISO, References: prep.references, Images: prep.images}, answer}
	for i := range messages {
		message := &messages[i]
		var editJSON *string
		if len(message.NoteEdit) != 0 {
			encoded := string(message.NoteEdit)
			editJSON = &encoded
		} else if message.RenamePlan != nil || message.ScheduleChanges != nil {
			// Message-scoped confirmations are stored alongside single-note previews.
			var plan any = message.RenamePlan
			if message.ScheduleChanges != nil {
				plan = message.ScheduleChanges
			}
			encoded, err := json.Marshal(plan)
			if err != nil {
				return nil, err
			}
			raw := string(encoded)
			editJSON = &raw
		}
		var metaJSON *string
		if len(message.ToolSteps) > 0 || len(message.ProcessSteps) > 0 || message.CreatedAt != "" || len(message.Suggestions) > 0 || len(message.References) > 0 || len(message.Images) > 0 {
			imageMeta := assistantMessageImages{Images: message.Images}
			if len(message.Images) > 0 && message.Role == "user" {
				imageMeta.Destination = prep.imageDestination
			}
			encoded, err := json.Marshal(assistantMessageMeta{
				MemoryRevision:         memoryRevision,
				assistantMessageImages: imageMeta,
				TurnID:                 message.TurnID,
				ClientResult:           message.ClientResult,
				ReasoningMs:            message.ReasoningMs,
				ToolSteps:              message.ToolSteps,
				ProcessSteps:           message.ProcessSteps,
				CreatedAt:              message.CreatedAt,
				Suggestions:            message.Suggestions,
				References:             message.References,
			})
			if err != nil {
				return nil, err
			}
			raw := string(encoded)
			metaJSON = &raw
			memoryRevision = 0 // Only the user's message is the source.
		}
		message.CreatedNote = i == 1 && reply.Note != nil && message.NoteID != nil
		result, err := tx.ExecContext(ctx, `INSERT INTO assistant_message (conversation_id,role,content,note_id,note_title,created_note,note_edit,meta)
			VALUES (?,?,?,?,?,?,?,?)`, conversation.ID, message.Role, message.Content, message.NoteID, message.NoteTitle, message.CreatedNote, editJSON, metaJSON)
		if err != nil {
			return nil, err
		}
		message.ID, err = result.LastInsertId()
		if err != nil {
			return nil, err
		}
		for _, ref := range message.References {
			if ref.Kind == "file" {
				if _, err = tx.ExecContext(ctx, "INSERT INTO assistant_message_attachment(message_id,attachment_id) VALUES(?,?)", message.ID, ref.ID); err != nil {
					return nil, err
				}
			}
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	prep.saved = true
	saved := messages[1]
	if reply.Note != nil || reply.NoteWrite != nil || reply.EditNote != nil || reply.OpenNoteID != 0 || reply.Rename != nil || saved.ScheduleChanges != nil ||
		len(reply.Plan)+len(reply.SchedulePlan)+len(reply.MindMapPlan)+len(reply.UtilityPlan) > 0 {
		event := &assistantAuditEvent{Source: "turn", Resource: "change_plan", ActorID: owner, ConversationID: conversation.ID, MessageID: saved.ID, Operation: "preview"}
		if prep.grant != nil {
			event.TraceID = prep.grant.traceID
		}
		result := writePreviewResult
		switch {
		case reply.Note != nil && saved.NoteID != nil:
			event.Operation, result = "create_note", "applied"
		case reply.OpenNoteID != 0:
			event.Resource, event.Operation, result = "note", "open_saved_note", "succeeded"
			if saved.NoteID == nil {
				result = "not_found_or_denied"
				event.targetID("note", reply.OpenNoteID, result)
			}
		case reply.EditNote != nil && len(saved.NoteEdit) > 0:
			var edit assistantNoteEdit
			if json.Unmarshal(saved.NoteEdit, &edit) == nil && edit.Status == "applied" {
				event.Operation, result = "edit_note", "applied"
			}
		case saved.ScheduleChanges != nil && saved.ScheduleChanges.Status == "applied":
			event.Operation, result = "apply_plan", "processed"
		case saved.RenamePlan != nil && saved.RenamePlan.Status == "applied":
			event.Operation, result = "apply_rename", "processed"
		case len(reply.Plan)+len(reply.SchedulePlan)+len(reply.MindMapPlan)+len(reply.UtilityPlan) > 0:
			event.Resource = "client_plan"
		}
		auditAssistantPlan(event, saved, result)
		if reply.NoteWrite != nil && saved.ScheduleChanges == nil {
			for _, id := range reply.NoteWrite.IDs {
				event.targetID("note", id, result)
			}
		}
		for i, request := range reply.PaperWrites {
			if saved.ScheduleChanges != nil && i < len(saved.ScheduleChanges.Items) && saved.ScheduleChanges.Items[i].PaperTarget == nil {
				event.targetKey("paper", request.Key, saved.ScheduleChanges.Items[i].Status)
			}
		}
		event.finish(http.StatusOK, started)
	}
	return gin.H{"conversation": conversation, "messages": messages}, nil
}
