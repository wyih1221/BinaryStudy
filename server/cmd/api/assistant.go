package main

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
)

type assistantActivity struct {
	Date         string `json:"date"`
	Answers      int    `json:"answers"`
	Correct      int    `json:"correct"`
	FocusCount   int    `json:"focusCount"`
	FocusSeconds int    `json:"focusSeconds"`
}

type assistantReply struct {
	Message    string                  `json:"message"`
	Note       *diaryInput             `json:"note,omitempty"`
	OpenNoteID int64                   `json:"openNoteId,omitempty"`
	EditNote   *assistantNoteEditInput `json:"editNote,omitempty"`
}

func assistantRoutes(router *gin.Engine, db *sql.DB, secret []byte, keyConfig string, enabled bool) error {
	assistantConversationRoutes(router, db, secret)
	key, _ := base64.StdEncoding.DecodeString(keyConfig)
	var noteTools *assistantNoteTools
	if enabled && len(key) == 32 {
		var err error
		noteTools, err = startAssistantNoteTools(db)
		if err != nil {
			return err
		}
	}
	client := &http.Client{Timeout: 85 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	}}
	for _, route := range []struct {
		path string
		test bool
	}{{"/api/assistant/conversations/:id/messages", false}, {"/api/ai/test-key", true}} {
		router.POST(route.path, func(c *gin.Context) {
			owner, version, ok := authenticate(c, secret)
			if !ok {
				unauthorized(c)
				return
			}
			ctx, cancel := context.WithTimeout(c.Request.Context(), 90*time.Second)
			defer cancel()
			var encrypted []byte
			err := db.QueryRowContext(ctx, "SELECT s.ai_key_enc FROM "+userTable+
				" u LEFT JOIN user_setting s ON s.user_id=u.id WHERE u.id=? AND u.session_version=? AND u.deleted_at IS NULL", owner, version).Scan(&encrypted)
			if err != nil {
				accountFailure(c, err)
				return
			}
			var conversation assistantConversation
			var revision int64
			if !route.test {
				conversation, revision, err = readAssistantConversation(ctx, db, owner, assistantConversationID(c))
				if err != nil {
					assistantConversationFailure(c, err)
					return
				}
			}
			if !enabled || len(key) != 32 {
				c.JSON(http.StatusServiceUnavailable, response{Code: 50302, Message: "助手服务尚未启用"})
				return
			}
			if len(encrypted) == 0 {
				badAccountInput(c, "请先在设置中保存 DeepSeek API Key")
				return
			}
			block, err := aes.NewCipher(key)
			if err != nil {
				accountFailure(c, err)
				return
			}
			aead, err := cipher.NewGCMWithRandomNonce(block)
			if err != nil {
				accountFailure(c, err)
				return
			}
			apiKey, err := aead.Open(nil, nil, encrypted, nil)
			if err != nil {
				badAccountInput(c, "无法读取已保存的 API Key，请在设置中重新保存")
				return
			}
			var input struct{ Message string }
			var activity assistantActivity
			history := []assistantContextMessage{}
			if !route.test {
				if !bindAccountInput(c, &input) {
					return
				}
				input.Message = strings.TrimSpace(input.Message)
				if length := utf8.RuneCountInString(input.Message); length == 0 || length > assistantMessageLimit {
					badAccountInput(c, "请输入 1 至 2000 个字符")
					return
				}
				history, err = readAssistantContext(ctx, db, owner, conversation.ID)
				if err != nil {
					assistantConversationFailure(c, err)
					return
				}
				activity, err = readAssistantActivity(ctx, db, owner, time.Now())
				if err != nil {
					accountFailure(c, err)
					return
				}
			}
			run := gin.H{"message": input.Message, "history": history, "activity": activity, "test": route.test}
			var grant *assistantNoteGrant
			if !route.test {
				token, scope, revoke := noteTools.grant(owner, version, conversation.ID)
				defer revoke()
				grant = scope
				run["noteAccess"] = gin.H{"port": noteTools.port, "token": token}
			}
			payload, err := json.Marshal(run)
			if err != nil {
				accountFailure(c, err)
				return
			}
			req, err := http.NewRequestWithContext(ctx, http.MethodPost, "http://127.0.0.1:8000/v4/run", bytes.NewReader(payload))
			if err != nil {
				accountFailure(c, err)
				return
			}
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("Authorization", "Bearer "+string(apiKey))
			res, err := client.Do(req)
			if err != nil {
				c.JSON(http.StatusBadGateway, response{Code: 50201, Message: "助手服务连接失败，请检查 Agent 是否已启动"})
				return
			}
			defer res.Body.Close()
			if res.StatusCode == http.StatusNotFound {
				c.JSON(http.StatusBadGateway, response{Code: 50202, Message: "Agent 版本过旧，请重启本地 Agent 服务"})
				return
			}
			if res.StatusCode != http.StatusOK {
				message := assistantErrorMessage(res)
				c.JSON(http.StatusBadGateway, response{Code: 50202, Message: message})
				return
			}
			var reply assistantReply
			if err := json.NewDecoder(io.LimitReader(res.Body, 2<<20)).Decode(&reply); err != nil || strings.TrimSpace(reply.Message) == "" {
				c.JSON(http.StatusBadGateway, response{Code: 50202, Message: "助手返回了无效结果"})
				return
			}
			if route.test {
				c.JSON(http.StatusOK, response{Data: gin.H{"message": reply.Message}})
				return
			}
			var note *diaryInput
			if reply.Note != nil {
				note = &diaryInput{Title: reply.Note.Title, Body: reply.Note.Body, Paper: reply.Note.Paper, Date: activity.Date}
				if err := note.normalize(); err != nil || note.Title == "" || strings.TrimSpace(note.Body) == "" || reply.OpenNoteID != 0 || reply.EditNote != nil {
					c.JSON(http.StatusBadGateway, response{Code: 50202, Message: "助手生成的笔记有误，请重试"})
					return
				}
			}
			if reply.OpenNoteID != 0 {
				if _, read := grant.reads.Load(reply.OpenNoteID); !read {
					c.JSON(http.StatusBadGateway, response{Code: 50202, Message: "助手返回了无效的笔记引用"})
					return
				}
			}
			if edit := reply.EditNote; edit != nil {
				updated, read := grant.reads.Load(edit.ID)
				if reply.OpenNoteID != 0 || !read || !edit.hasChanges() {
					c.JSON(http.StatusBadGateway, response{Code: 50202, Message: "助手返回了无效的笔记修改，请重试"})
					return
				}
				edit.readAt = updated.(time.Time)
			}
			reply.Note = note
			data, err := saveAssistantTurn(ctx, db, owner, version, revision, conversation, input.Message, reply)
			if err != nil {
				assistantConversationFailure(c, err)
				return
			}
			c.JSON(http.StatusOK, response{Data: data})
		})
	}
	return nil
}

func assistantErrorMessage(res *http.Response) string {
	var payload struct {
		Detail struct {
			UpstreamStatus int `json:"upstreamStatus"`
		} `json:"detail"`
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 4096)).Decode(&payload); err == nil {
		switch status := payload.Detail.UpstreamStatus; status {
		case http.StatusUnauthorized:
			return "DeepSeek 鉴权失败（HTTP 401），请核对并重新保存官方 API Key"
		case http.StatusForbidden:
			return "DeepSeek 请求被拒绝（HTTP 403），请检查账户权限或网络代理"
		case http.StatusPaymentRequired:
			return "DeepSeek API 余额不足（HTTP 402），请在开放平台查看余额"
		case http.StatusTooManyRequests:
			return "DeepSeek 请求达到限额（HTTP 429），请稍后重试"
		default:
			if status >= 300 && status <= 599 {
				return fmt.Sprintf("DeepSeek 请求失败（HTTP %d）", status)
			}
		}
	}
	if res.StatusCode == http.StatusUnprocessableEntity {
		return "模型没有返回有效的工具调用结果，请重试"
	}
	return "模型连接失败或响应无效，请稍后重试"
}

func readAssistantActivity(ctx context.Context, db *sql.DB, owner int64, now time.Time) (assistantActivity, error) {
	local := now.In(statsLocation)
	today := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, statsLocation)
	start, end := today.UTC(), today.AddDate(0, 0, 1).UTC()
	activity := assistantActivity{Date: today.Format(time.DateOnly)}
	err := db.QueryRowContext(ctx, "SELECT COUNT(*),COALESCE(SUM(is_correct),0) FROM answer_record WHERE user_id=? AND created_at>=? AND created_at<?",
		owner, start, end).Scan(&activity.Answers, &activity.Correct)
	if err != nil {
		return activity, err
	}
	err = db.QueryRowContext(ctx, "SELECT COUNT(*),COALESCE(SUM(actual_seconds),0) FROM focus_session WHERE owner_id=? AND finished_at>=? AND finished_at<?",
		owner, start, end).Scan(&activity.FocusCount, &activity.FocusSeconds)
	return activity, err
}
