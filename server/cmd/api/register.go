package main

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/base64"
	"errors"
	"fmt"
	"net/http"
	"net/mail"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"github.com/go-sql-driver/mysql"
	"golang.org/x/crypto/argon2"
)

type registration struct {
	Username string `json:"username"`
	Email    string `json:"email"`
	Password string `json:"password"`
}

type registeredUser struct {
	ID        int64           `json:"id"`
	Username  string          `json:"username"`
	Email     string          `json:"email"`
	CreatedAt time.Time       `json:"createdAt"`
	Avatar    string          `json:"avatar,omitempty"`
	Settings  accountSettings `json:"settings"`
}

func register(db *sql.DB, secret []byte) gin.HandlerFunc {
	hashSlots := make(chan struct{}, 2)
	return func(c *gin.Context) {
		fail := func(status, code int, message string) {
			c.JSON(status, response{Code: code, Message: message})
		}
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 4096)
		var input registration
		if err := c.ShouldBindJSON(&input); err != nil {
			fail(http.StatusBadRequest, 40001, "注册信息格式不正确")
			return
		}
		input.Username = strings.TrimSpace(input.Username)
		input.Email = strings.TrimSpace(input.Email)
		email, err := mail.ParseAddress(input.Email)
		if utf8.RuneCountInString(input.Username) < 2 || utf8.RuneCountInString(input.Username) > 20 ||
			err != nil || email.Address != input.Email || len(input.Email) > 254 ||
			utf8.RuneCountInString(input.Password) < 6 || len(input.Password) > 256 {
			fail(http.StatusBadRequest, 40001, "请检查用户名、邮箱和密码")
			return
		}

		select {
		case hashSlots <- struct{}{}:
			defer func() { <-hashSlots }()
		default:
			fail(http.StatusTooManyRequests, 42901, "请求过多，请稍后再试")
			return
		}

		now := time.Now().UTC().Truncate(time.Millisecond)
		ctx, cancel := context.WithTimeout(c.Request.Context(), 3*time.Second)
		defer cancel()
		result, err := db.ExecContext(ctx,
			"INSERT INTO "+"`user`"+" (username, email, password_hash, created_at) VALUES (?, ?, ?, ?)",
			input.Username, input.Email, hashPassword(input.Password), now)
		if err != nil {
			var dbErr *mysql.MySQLError
			if errors.As(err, &dbErr) && dbErr.Number == 1062 {
				fail(http.StatusConflict, 40901, "用户名或邮箱已被使用")
				return
			}
			fail(http.StatusInternalServerError, 50001, "注册失败，请稍后重试")
			return
		}
		id, err := result.LastInsertId()
		if err != nil {
			fail(http.StatusInternalServerError, 50001, "无法读取新账号")
			return
		}

		token, err := issueToken(id, now, secret, 0)
		if err != nil {
			fail(http.StatusInternalServerError, 50001, "无法创建登录状态")
			return
		}
		c.JSON(http.StatusCreated, response{Data: gin.H{
			"token": token,
			"user":  registeredUser{ID: id, Username: input.Username, Email: input.Email, CreatedAt: now, Settings: defaultSettings()},
		}})
	}
}

func hashPassword(password string) string {
	salt := make([]byte, 16)
	rand.Read(salt)
	hash := argon2.IDKey([]byte(password), salt, 3, 64*1024, 2, 32)
	return fmt.Sprintf("$argon2id$v=%d$m=65536,t=3,p=2$%s$%s", argon2.Version,
		base64.RawStdEncoding.EncodeToString(salt), base64.RawStdEncoding.EncodeToString(hash))
}
