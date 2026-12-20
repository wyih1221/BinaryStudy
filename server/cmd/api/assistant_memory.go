package main

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"regexp"
	"strings"

	"github.com/gin-gonic/gin"
)

const memoryBytes = 128 << 10

type assistantFiles struct {
	Agents   string `json:"agents"`
	Memory   string `json:"memory"`
	Auto     bool   `json:"auto"`
	Revision int64  `json:"revision"`
}

func readAssistantFiles(ctx context.Context, db *sql.DB, owner int64) (assistantFiles, error) {
	var f assistantFiles
	err := db.QueryRowContext(ctx, `SELECT COALESCE(agents_md,''), COALESCE(memory_md,''),auto_memory,memory_revision FROM user_setting WHERE user_id=?`, owner).Scan(&f.Agents, &f.Memory, &f.Auto, &f.Revision)
	if errors.Is(err, sql.ErrNoRows) {
		return assistantFiles{Auto: true}, nil
	}
	return f, err
}

func assistantFileRoutes(router *gin.Engine, db *sql.DB, secret []byte) {
	const path = "/api/assistant/files"
	router.GET(path, accountEndpoint(db, secret, func(c *gin.Context, ctx context.Context, owner, _ int64) error {
		f, err := readAssistantFiles(ctx, db, owner)
		if err != nil {
			return err
		}
		c.JSON(http.StatusOK, response{Data: f})
		return nil
	}))
	router.PUT(path, accountEndpoint(db, secret, func(c *gin.Context, ctx context.Context, owner, version int64) error {
		var input struct {
			Agents   *string `json:"agents" binding:"required"`
			Memory   *string `json:"memory" binding:"required"`
			Auto     *bool   `json:"auto" binding:"required"`
			Revision *int64  `json:"revision" binding:"required"`
		}
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 1<<20)
		if c.ShouldBindJSON(&input) != nil || len(*input.Agents) > 32<<10 || len(*input.Memory) > memoryBytes {
			c.JSON(400, response{Code: 40031, Message: "请检查文件内容，AGENTS.md 上限 32 KiB，MEMORY.md 上限 128 KiB"})
			return nil
		}
		tx, err := db.BeginTx(ctx, nil)
		if err != nil {
			return err
		}
		defer tx.Rollback()
		var active int
		if err = tx.QueryRowContext(ctx, "SELECT 1 FROM "+userTable+" WHERE id=? AND session_version=? AND deleted_at IS NULL FOR UPDATE", owner, version).Scan(&active); err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, "INSERT INTO user_setting(user_id) VALUES(?) ON DUPLICATE KEY UPDATE user_id=user_id", owner); err != nil {
			return err
		}
		result, err := tx.ExecContext(ctx, `UPDATE user_setting SET agents_md=?,memory_md=?,auto_memory=?,memory_revision=memory_revision+1 WHERE user_id=? AND memory_revision=?`, *input.Agents, *input.Memory, *input.Auto, owner, *input.Revision)
		if err != nil {
			return err
		}
		n, err := result.RowsAffected()
		if err != nil {
			return err
		}
		if n == 0 {
			c.JSON(409, response{Code: 40932, Message: "记忆已更新，请先导出草稿，再重新打开设置"})
			return nil
		}
		if err = tx.Commit(); err != nil {
			return err
		}
		c.JSON(200, response{Data: assistantFiles{*input.Agents, *input.Memory, *input.Auto, *input.Revision + 1}})
		return nil
	}))
}

var memoryIntent = regexp.MustCompile(`^(?:请)?(记住|我的目标是|我的考研目标是|我偏好|我喜欢|我希望以后|以后请|我正在准备|我的薄弱点是)[：:，, ]*(.+)$`)
var privateMemory = regexp.MustCompile(`(?i)密码|密钥|令牌|api[ _-]?key|token|sk-|验证码|身份证|password|secret`)

const autoMarker = " <!-- auto -->"

// Keep manually written text intact. Only evict entries in the managed list.
func rememberMessage(memory, message string) string {
	parts := memoryIntent.FindStringSubmatch(strings.TrimSpace(message))
	if parts == nil || len(message) > 1024 || privateMemory.MatchString(message) || strings.ContainsAny(message, "？?\r\n") {
		return memory
	}
	entry := "- " + parts[1] + parts[2] + autoMarker
	if memory == "" {
		return entry
	}
	var lines []string
	size := len(memory) + len(entry) + 1
	for _, line := range strings.Split(memory, "\n") {
		if line == entry {
			return memory
		}
		if strings.HasSuffix(line, autoMarker) && strings.HasPrefix(parts[1], "我的") && strings.HasPrefix(line, "- "+parts[1]) {
			size -= len(line) + 1
			continue
		}
		lines = append(lines, line)
	}
	var kept []string
	for _, line := range lines {
		if size > memoryBytes && strings.HasSuffix(line, autoMarker) {
			size -= len(line) + 1
			continue
		}
		kept = append(kept, line)
	}
	if size > memoryBytes {
		return memory
	}
	return strings.Join(append(kept, entry), "\n")
}

// UTF-8 bytes plus framing conservatively bound input tokens without a model tokenizer.
func splitHistory(history []assistantContextMessage, used int) ([]assistantContextMessage, []assistantContextMessage) {
	return splitHistoryWithBudget(history, used, defaultAIContextWindow)
}

func splitHistoryWithBudget(history []assistantContextMessage, used, contextWindow int) ([]assistantContextMessage, []assistantContextMessage) {
	cw, _ := normalizeAIBudget(contextWindow, defaultAIMaxOutput)
	keepBytes := min(1600000, max(8000, cw*500000/defaultAIContextWindow))
	triggerBytes := min(2400000, max(12000, cw*800000/defaultAIContextWindow))
	cut := 0
	for i := len(history) - 1; i >= 0; i-- {
		used += len(history[i].Content) + 16
		if used > keepBytes && cut == 0 && history[i].Role == "user" {
			cut = min(i+2, len(history))
		}
		if used >= triggerBytes && cut > 0 {
			return history[:cut], history[cut:]
		}
	}
	return nil, history
}
