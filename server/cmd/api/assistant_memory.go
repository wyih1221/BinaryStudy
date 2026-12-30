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

type memorySource struct {
	Line           int    `json:"line"`
	ConversationID int64  `json:"conversationId"`
	MessageID      int64  `json:"messageId"`
	Title          string `json:"title"`
	Content        string `json:"content"`
}

// Resolve only successful writes to still-present automatic lines. Older
// unmarked conversations cannot establish provenance, even for identical text.
func memorySources(ctx context.Context, db *sql.DB, owner int64, files assistantFiles) ([]memorySource, error) {
	lines := make(map[string]int)
	for i, line := range strings.Split(files.Memory, "\n") {
		if strings.HasSuffix(line, autoMarker) {
			if _, exists := lines[line]; exists {
				lines[line] = -1 // Copied lines have no unique source.
			} else {
				lines[line] = i
			}
		}
	}
	sources := []memorySource{}
	if len(lines) == 0 {
		return sources, nil
	}
	rows, err := db.QueryContext(ctx, `SELECT c.id,m.id,c.title,m.content FROM assistant_conversation c
		JOIN assistant_message m ON m.conversation_id=c.id
		WHERE c.owner_id=? AND m.role='user' AND m.meta->>'$.memoryRevision' BETWEEN 1 AND ?
		ORDER BY m.id DESC`, owner, files.Revision)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var s memorySource
		if err = rows.Scan(&s.ConversationID, &s.MessageID, &s.Title, &s.Content); err != nil {
			return nil, err
		}
		line := rememberMessage("", s.Content)
		if index, ok := lines[line]; ok && index >= 0 {
			s.Line = index
			sources = append(sources, s)
			delete(lines, line)
			if len(lines) == 0 {
				break
			}
		}
	}
	return sources, rows.Err()
}

func assistantFileRoutes(router *gin.Engine, db *sql.DB, secret []byte) {
	const path = "/api/assistant/files"
	router.GET(path, accountEndpoint(db, secret, func(c *gin.Context, ctx context.Context, owner, _ int64) error {
		f, err := readAssistantFiles(ctx, db, owner)
		if err != nil {
			return err
		}
		sources, err := memorySources(ctx, db, owner, f)
		if err != nil {
			return err
		}
		c.Header("Cache-Control", "private, no-store")
		c.JSON(http.StatusOK, response{Data: struct {
			assistantFiles
			Sources []memorySource `json:"sources"`
		}{f, sources}})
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

func assistantMessageChanged(ctx context.Context, tx *sql.Tx, conversationID, owner, messageID int64) error {
	_, err := tx.ExecContext(ctx, "UPDATE assistant_conversation SET revision=revision+1,updated_at=UTC_TIMESTAMP(3),context_summary=IF(summary_through>=?,'',context_summary),summary_through=IF(summary_through>=?,0,summary_through) WHERE id=? AND owner_id=?", messageID, messageID, conversationID, owner)
	return err
}

var memoryIntent = regexp.MustCompile(`^(?:请)?(记住|我的目标是|我的考研目标是|我偏好|我喜欢|我希望以后|以后请|我正在准备|我的薄弱点是)[：:，, ]*(.+)$`)
var privateMemory = regexp.MustCompile(`(?i)密码|密钥|令牌|api[ _-]?key|token|sk-|验证码|身份证|password|secret`)

var temporaryMemory = regexp.MustCompile("这次|本次|这道题|仅限|只在|这回|本轮|今天|暂时|这一次")
var languagePreference = regexp.MustCompile("(中文|英文|英语|汉语)(回答|回复|作答|输出|讲解|解释|交流|沟通|$)")
var codeStyle = regexp.MustCompile("变量名|代码|命名|函数名")
var answerStyle = regexp.MustCompile("详细|简短|精简|简洁|简略|扼要|详尽|展开讲|少说|长答案|短答案")

func memoryCategory(entry string) string {
	if codeStyle.MatchString(entry) {
		return entry
	}
	if languagePreference.MatchString(entry) {
		return "回答语言"
	}
	if answerStyle.MatchString(entry) {
		return "详略"
	}
	for _, prefix := range []string{"我的目标是", "我的考研目标是", "我的薄弱点是", "我正在准备"} {
		if strings.HasPrefix(entry, prefix) {
			return prefix
		}
	}
	return entry
}

const autoMarker = " <!-- auto -->"

// Keep manually written text intact. Only evict entries in the managed list.
func rememberMessage(memory, message string) string {
	message = strings.TrimSpace(message)
	if strings.HasPrefix(message, "忘记") || strings.HasPrefix(message, "请忘记") {
		target := strings.TrimLeft(strings.TrimPrefix(strings.TrimPrefix(message, "请"), "忘记"), "：:，, ")
		var kept []string
		for _, line := range strings.Split(memory, "\n") {
			if line != "- "+target+autoMarker && line != "- 记住"+target+autoMarker {
				kept = append(kept, line)
			}
		}
		return strings.Join(kept, "\n")
	}
	parts := memoryIntent.FindStringSubmatch(message)
	if parts == nil || temporaryMemory.MatchString(message) || len(message) > 1024 || privateMemory.MatchString(message) || strings.ContainsAny(message, "？?\r\n") {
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
		if strings.HasSuffix(line, autoMarker) && memoryCategory(strings.TrimSuffix(strings.TrimPrefix(line, "- "), autoMarker)) == memoryCategory(parts[1]+parts[2]) {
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
	cw := contextWindow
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
