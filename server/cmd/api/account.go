package main

import (
	"context"
	"database/sql"
	"encoding/base64"
	"errors"
	"net/http"
	"net/mail"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"github.com/go-sql-driver/mysql"
)

type accountSettings struct {
	Theme         string `json:"theme"`
	AssistantName string `json:"assistantName"`
	WrongbookAuto bool   `json:"wrongbookAuto"`
	StatsPublic   bool   `json:"statsPublic"`
	RankOptIn     bool   `json:"rankOptIn"`
	HasAIKey      bool   `json:"hasAIKey"`
	ActiveAIModel string `json:"activeAIModel"`
}

func defaultSettings() accountSettings {
	return accountSettings{Theme: "system", WrongbookAuto: true, StatsPublic: true, RankOptIn: true, ActiveAIModel: defaultAIModelID}
}

func readAccount(ctx context.Context, db *sql.DB, id, version int64) (registeredUser, error) {
	var user registeredUser
	s := defaultSettings()
	err := db.QueryRowContext(ctx, "SELECT u.id,u.username,u.email,u.created_at,"+
		"COALESCE(s.theme,'system'),COALESCE(s.assistant_name,''),COALESCE(s.wrongbook_auto,1),"+
		"COALESCE(s.stats_public,1),COALESCE(s.rank_opt_in,1),s.ai_key_enc IS NOT NULL,COALESCE(s.active_ai_model,'deepseek-flash') FROM "+userTable+
		" u LEFT JOIN user_setting s ON s.user_id=u.id WHERE u.id=? AND u.session_version=? AND u.deleted_at IS NULL", id, version).
		Scan(&user.ID, &user.Username, &user.Email, &user.CreatedAt, &s.Theme, &s.AssistantName, &s.WrongbookAuto, &s.StatsPublic, &s.RankOptIn, &s.HasAIKey, &s.ActiveAIModel)
	user.CreatedAt = user.CreatedAt.UTC()
	user.Settings = s
	return user, err
}

type accountAction func(*gin.Context, context.Context, int64, int64) error

func accountEndpoint(db *sql.DB, secret []byte, action accountAction) gin.HandlerFunc {
	return func(c *gin.Context) {
		id, version, ok := authenticate(c, secret)
		if !ok {
			unauthorized(c)
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
		defer cancel()
		if action != nil {
			var active int
			err := db.QueryRowContext(ctx, "SELECT 1 FROM "+userTable+" WHERE id=? AND session_version=? AND deleted_at IS NULL", id, version).Scan(&active)
			if err == nil {
				err = action(c, ctx, id, version)
			}
			if err != nil {
				accountFailure(c, err)
				return
			}
			if c.Writer.Written() {
				return
			}
		}
		user, err := readAccount(ctx, db, id, version)
		if err != nil {
			accountFailure(c, err)
			return
		}
		c.JSON(http.StatusOK, response{Data: user})
	}
}

func accountFailure(c *gin.Context, err error) {
	var dbErr *mysql.MySQLError
	switch {
	case errors.Is(err, sql.ErrNoRows):
		unauthorized(c)
	case errors.As(err, &dbErr) && dbErr.Number == 1062:
		c.JSON(http.StatusConflict, response{Code: 40901, Message: "用户名或邮箱已被使用"})
	default:
		c.JSON(http.StatusInternalServerError, response{Code: 50001, Message: "账号操作失败，请稍后重试"})
	}
}

func badAccountInput(c *gin.Context, message string) {
	c.JSON(http.StatusBadRequest, response{Code: 40001, Message: message})
}

func bindAccountInput(c *gin.Context, input any) bool {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 8192)
	if c.ShouldBindJSON(input) != nil {
		badAccountInput(c, "请检查提交内容")
		return false
	}
	return true
}

func accountRoutes(router *gin.Engine, db *sql.DB, secret []byte, keyConfig string) {
	router.PATCH("/api/me", accountEndpoint(db, secret, func(c *gin.Context, ctx context.Context, id, version int64) error {
		var input struct {
			Username *string
			Email    *string
		}
		if !bindAccountInput(c, &input) {
			return nil
		}
		if input.Username != nil {
			*input.Username = strings.TrimSpace(*input.Username)
			if n := utf8.RuneCountInString(*input.Username); n < 2 || n > 20 {
				badAccountInput(c, "用户名需要 2 至 20 个字符")
				return nil
			}
		}
		if input.Email != nil {
			*input.Email = strings.TrimSpace(*input.Email)
			addr, err := mail.ParseAddress(*input.Email)
			if err != nil || addr.Address != *input.Email || len(*input.Email) > 254 {
				badAccountInput(c, "请输入有效邮箱")
				return nil
			}
		}
		_, err := db.ExecContext(ctx, "UPDATE "+userTable+
			" SET username=COALESCE(?,username),email=COALESCE(?,email) WHERE id=? AND session_version=? AND deleted_at IS NULL",
			input.Username, input.Email, id, version)
		return err
	}))
	router.PATCH("/api/me/settings", accountEndpoint(db, secret, func(c *gin.Context, ctx context.Context, id, version int64) error {
		var input struct {
			Theme         *string
			AssistantName *string
			WrongbookAuto *bool
			StatsPublic   *bool
			RankOptIn     *bool
			ActiveAIModel *string
		}
		if !bindAccountInput(c, &input) {
			return nil
		}
		if input.Theme != nil && *input.Theme != "light" && *input.Theme != "dark" && *input.Theme != "system" {
			badAccountInput(c, "请选择有效主题")
			return nil
		}
		if input.AssistantName != nil {
			*input.AssistantName = strings.TrimSpace(*input.AssistantName)
			if utf8.RuneCountInString(*input.AssistantName) > 24 {
				badAccountInput(c, "助手名称最多 24 个字符")
				return nil
			}
		}
		if input.ActiveAIModel != nil {
			trimmed := strings.TrimSpace(*input.ActiveAIModel)
			if trimmed == "" {
				trimmed = defaultAIModelID
			}
			valid, err := isValidActiveAIModel(ctx, db, id, trimmed)
			if err != nil {
				return err
			}
			if !valid {
				badAccountInput(c, "所选模型不存在或已禁用")
				return nil
			}
			*input.ActiveAIModel = trimmed
		}
		_, err := db.ExecContext(ctx, "INSERT INTO user_setting (user_id,theme,assistant_name,wrongbook_auto,stats_public,rank_opt_in,active_ai_model) "+
			"SELECT id,COALESCE(?,'system'),COALESCE(?,''),COALESCE(?,1),COALESCE(?,1),COALESCE(?,1),COALESCE(?,'deepseek-flash') FROM "+userTable+
			" WHERE id=? AND session_version=? AND deleted_at IS NULL ON DUPLICATE KEY UPDATE "+
			"theme=COALESCE(?,user_setting.theme),assistant_name=COALESCE(?,assistant_name),wrongbook_auto=COALESCE(?,wrongbook_auto),"+
			"stats_public=COALESCE(?,stats_public),rank_opt_in=COALESCE(?,rank_opt_in),active_ai_model=COALESCE(?,active_ai_model)",
			input.Theme, input.AssistantName, input.WrongbookAuto, input.StatsPublic, input.RankOptIn, input.ActiveAIModel, id, version,
			input.Theme, input.AssistantName, input.WrongbookAuto, input.StatsPublic, input.RankOptIn, input.ActiveAIModel)
		return err
	}))
	key, _ := base64.StdEncoding.DecodeString(keyConfig)
	router.PUT("/api/me/ai", accountEndpoint(db, secret, func(c *gin.Context, ctx context.Context, id, version int64) error {
		var input struct{ Key *string }
		if !bindAccountInput(c, &input) {
			return nil
		}
		if input.Key == nil || len(*input.Key) > 1024 {
			badAccountInput(c, "请输入有效的 API Key")
			return nil
		}
		var encrypted []byte
		if value := strings.TrimSpace(*input.Key); value != "" {
			if len(key) != 32 {
				c.JSON(http.StatusServiceUnavailable, response{Code: 50302, Message: "服务端尚未配置 AI Key 加密密钥"})
				return nil
			}
			var err error
			encrypted, err = encryptAIKey(key, value)
			if err != nil {
				return err
			}
		}
		_, err := db.ExecContext(ctx, "INSERT INTO user_setting (user_id,ai_key_enc) SELECT id,? FROM "+userTable+
			" WHERE id=? AND session_version=? AND deleted_at IS NULL ON DUPLICATE KEY UPDATE ai_key_enc=?", encrypted, id, version, encrypted)
		return err
	}))
	slots := make(chan struct{}, 2)
	router.PUT("/api/me/password", accountEndpoint(db, secret, credentialChange(db, slots, false)))
	router.DELETE("/api/me", accountEndpoint(db, secret, credentialChange(db, slots, true)))
}

func credentialChange(db *sql.DB, slots chan struct{}, destroy bool) accountAction {
	return func(c *gin.Context, ctx context.Context, id, version int64) error {
		var input struct {
			CurrentPassword string
			NewPassword     string
		}
		if !bindAccountInput(c, &input) {
			return nil
		}
		if input.CurrentPassword == "" || len(input.CurrentPassword) > 256 ||
			(!destroy && (utf8.RuneCountInString(input.NewPassword) < 6 || len(input.NewPassword) > 256)) {
			badAccountInput(c, "请检查密码，新密码至少 6 个字符")
			return nil
		}
		select {
		case slots <- struct{}{}:
			defer func() { <-slots }()
		default:
			c.JSON(http.StatusTooManyRequests, response{Code: 42901, Message: "请求过多，请稍后再试"})
			return nil
		}
		var hash string
		err := db.QueryRowContext(ctx, "SELECT password_hash FROM "+userTable+
			" WHERE id=? AND session_version=? AND deleted_at IS NULL", id, version).Scan(&hash)
		if err != nil {
			return err
		}
		if !matchesPassword(input.CurrentPassword, hash) {
			badAccountInput(c, "当前密码不正确")
			return nil
		}
		query := "UPDATE " + userTable + " SET password_hash=?,session_version=session_version+1 WHERE id=? AND session_version=? AND deleted_at IS NULL"
		var args []any
		if destroy {
			query = "UPDATE " + userTable + " SET deleted_at=UTC_TIMESTAMP(3),session_version=session_version+1 WHERE id=? AND session_version=? AND deleted_at IS NULL"
			args = []any{id, version}
		} else {
			args = []any{hashPassword(input.NewPassword), id, version}
		}
		tx, err := db.BeginTx(ctx, nil)
		if err != nil {
			return err
		}
		defer tx.Rollback()
		result, err := tx.ExecContext(ctx, query, args...)
		if err != nil {
			return err
		}
		affected, err := result.RowsAffected()
		if err != nil {
			return err
		}
		if affected == 0 {
			return sql.ErrNoRows
		}
		if destroy {
			if _, err = tx.ExecContext(ctx, "DELETE FROM user_ai_model WHERE user_id=?", id); err != nil {
				return err
			}
			if _, err = tx.ExecContext(ctx, "DELETE FROM user_setting WHERE user_id=?", id); err != nil {
				return err
			}
		}
		if err = tx.Commit(); err != nil {
			return err
		}
		c.JSON(http.StatusOK, response{})
		return nil
	}
}
