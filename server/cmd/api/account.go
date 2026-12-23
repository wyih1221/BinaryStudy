package main

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/base64"
	"errors"
	"image/jpeg"
	"net/http"
	"net/mail"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"github.com/go-sql-driver/mysql"
)

type accountSettings struct {
	Theme              string `json:"theme"`
	AssistantName      string `json:"assistantName"`
	WrongbookAuto      bool   `json:"wrongbookAuto"`
	StatsPublic        bool   `json:"statsPublic"`
	RankOptIn          bool   `json:"rankOptIn"`
	ActiveAIModel      string `json:"activeAIModel"`
	FocusMinutes       int    `json:"focusMinutes"`
	BreakMinutes       int    `json:"breakMinutes"`
	AutoExpandAnalysis bool   `json:"autoExpandAnalysis"`
}

const avatarPrefix = "data:image/jpeg;base64,"
const maxAvatarBytes = 60 * 1024

func defaultSettings() accountSettings {
	return accountSettings{Theme: "system", WrongbookAuto: true, StatsPublic: true, RankOptIn: true, FocusMinutes: 25, BreakMinutes: 5}
}

func readAccount(ctx context.Context, db *sql.DB, id, version int64) (registeredUser, error) {
	var user registeredUser
	var avatar []byte
	s := defaultSettings()
	err := db.QueryRowContext(ctx, "SELECT u.id,u.username,u.email,u.created_at,u.avatar_image,"+
		"COALESCE(s.theme,'system'),COALESCE(s.assistant_name,''),COALESCE(s.wrongbook_auto,1),"+
		"COALESCE(s.stats_public,1),COALESCE(s.rank_opt_in,1),COALESCE(s.active_ai_model,''),"+
		"COALESCE(s.focus_minutes,25),COALESCE(s.break_minutes,5),COALESCE(s.auto_expand_analysis,FALSE) FROM "+userTable+
		" u LEFT JOIN user_setting s ON s.user_id=u.id WHERE u.id=? AND u.session_version=? AND u.deleted_at IS NULL", id, version).
		Scan(&user.ID, &user.Username, &user.Email, &user.CreatedAt, &avatar, &s.Theme, &s.AssistantName, &s.WrongbookAuto, &s.StatsPublic, &s.RankOptIn, &s.ActiveAIModel, &s.FocusMinutes, &s.BreakMinutes, &s.AutoExpandAnalysis)
	if len(avatar) > 0 {
		user.Avatar = avatarPrefix + base64.StdEncoding.EncodeToString(avatar)
	}
	if _, ok := parseCustomAIModelID(s.ActiveAIModel); !ok {
		s.ActiveAIModel = ""
	}
	user.CreatedAt = user.CreatedAt.UTC()
	user.Settings = s
	return user, err
}

type accountAction func(*gin.Context, context.Context, int64, int64) error

func checkAccountSession(ctx context.Context, db interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}, owner, version int64) error {
	var active int
	return db.QueryRowContext(ctx, "SELECT 1 FROM "+userTable+" WHERE id=? AND session_version=? AND deleted_at IS NULL", owner, version).Scan(&active)
}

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
			err := checkAccountSession(ctx, db, id, version)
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
	return bindAccountInputLimit(c, input, 8192)
}

func bindAccountInputLimit(c *gin.Context, input any, limit int64) bool {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, limit)
	if c.ShouldBindJSON(input) != nil {
		badAccountInput(c, "请检查提交内容")
		return false
	}
	return true
}

func decodeAvatar(value string) ([]byte, error) {
	if value == "" {
		return nil, nil
	}
	encoded, ok := strings.CutPrefix(value, avatarPrefix)
	if !ok || len(encoded) > base64.StdEncoding.EncodedLen(maxAvatarBytes) {
		return nil, errors.New("invalid avatar encoding")
	}
	data, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil || len(data) > maxAvatarBytes {
		return nil, errors.New("invalid avatar size")
	}
	config, err := jpeg.DecodeConfig(bytes.NewReader(data))
	if err != nil || config.Width != 192 || config.Height != 192 {
		return nil, errors.New("invalid avatar dimensions")
	}
	if _, err := jpeg.Decode(bytes.NewReader(data)); err != nil {
		return nil, err
	}
	return data, nil
}

func accountRoutes(router *gin.Engine, db *sql.DB, secret []byte) {
	router.PUT("/api/me/avatar", accountEndpoint(db, secret, func(c *gin.Context, ctx context.Context, id, version int64) error {
		var input struct {
			Avatar *string `json:"avatar" binding:"required"`
		}
		if !bindAccountInputLimit(c, &input, int64(base64.StdEncoding.EncodedLen(maxAvatarBytes)+256)) {
			return nil
		}
		avatar, err := decodeAvatar(*input.Avatar)
		if err != nil {
			badAccountInput(c, "头像格式无效，请重新选择图片")
			return nil
		}
		_, err = db.ExecContext(ctx, "UPDATE "+userTable+
			" SET avatar_image=? WHERE id=? AND session_version=? AND deleted_at IS NULL", avatar, id, version)
		return err
	}))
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
			Theme              *string
			AssistantName      *string
			WrongbookAuto      *bool
			StatsPublic        *bool
			RankOptIn          *bool
			ActiveAIModel      *string
			FocusMinutes       *int
			BreakMinutes       *int
			AutoExpandAnalysis *bool
		}
		if !bindAccountInput(c, &input) {
			return nil
		}
		if input.Theme != nil && *input.Theme != "light" && *input.Theme != "dark" && *input.Theme != "system" {
			badAccountInput(c, "请选择有效主题")
			return nil
		}
		if input.FocusMinutes != nil && (*input.FocusMinutes < 1 || *input.FocusMinutes > 180) {
			badAccountInput(c, "默认专注时长须为 1 至 180 分钟")
			return nil
		}
		if input.BreakMinutes != nil && (*input.BreakMinutes < 1 || *input.BreakMinutes > 30) {
			badAccountInput(c, "默认休息时长须为 1 至 30 分钟")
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
		_, err := db.ExecContext(ctx, "INSERT INTO user_setting (user_id,theme,assistant_name,wrongbook_auto,stats_public,rank_opt_in,active_ai_model,focus_minutes,break_minutes,auto_expand_analysis) "+
			"SELECT id,COALESCE(?,'system'),COALESCE(?,''),COALESCE(?,1),COALESCE(?,1),COALESCE(?,1),COALESCE(?,''),COALESCE(?,25),COALESCE(?,5),COALESCE(?,FALSE) FROM "+userTable+
			" WHERE id=? AND session_version=? AND deleted_at IS NULL ON DUPLICATE KEY UPDATE "+
			"theme=COALESCE(?,user_setting.theme),assistant_name=COALESCE(?,assistant_name),wrongbook_auto=COALESCE(?,wrongbook_auto),"+
			"stats_public=COALESCE(?,stats_public),rank_opt_in=COALESCE(?,rank_opt_in),active_ai_model=COALESCE(?,active_ai_model),"+
			"focus_minutes=COALESCE(?,focus_minutes),break_minutes=COALESCE(?,break_minutes),auto_expand_analysis=COALESCE(?,auto_expand_analysis)",
			input.Theme, input.AssistantName, input.WrongbookAuto, input.StatsPublic, input.RankOptIn, input.ActiveAIModel, input.FocusMinutes, input.BreakMinutes, input.AutoExpandAnalysis, id, version,
			input.Theme, input.AssistantName, input.WrongbookAuto, input.StatsPublic, input.RankOptIn, input.ActiveAIModel, input.FocusMinutes, input.BreakMinutes, input.AutoExpandAnalysis)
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
			query = "UPDATE " + userTable + " SET deleted_at=UTC_TIMESTAMP(3),session_version=session_version+1,avatar_image=NULL WHERE id=? AND session_version=? AND deleted_at IS NULL"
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
