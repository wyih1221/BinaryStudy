package main

import (
	"context"
	"crypto/subtle"
	"database/sql"
	"encoding/base64"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"golang.org/x/crypto/argon2"
)

const userTable = "`user`"

type sessionClaims struct {
	jwt.RegisteredClaims
	Version int64 `json:"ver,omitempty"`
}

func issueToken(id int64, now time.Time, secret []byte, version int64) (string, error) {
	lifetime := 7 * 24 * time.Hour
	if localSessions {
		lifetime = 30 * 24 * time.Hour
	}
	return jwt.NewWithClaims(jwt.SigningMethodHS256, sessionClaims{Version: version, RegisteredClaims: jwt.RegisteredClaims{
		Subject:   strconv.FormatInt(id, 10),
		IssuedAt:  jwt.NewNumericDate(now),
		ExpiresAt: jwt.NewNumericDate(now.Add(lifetime)),
	}}).SignedString(secret)
}

func login(db *sql.DB, secret []byte) gin.HandlerFunc {
	slots := make(chan struct{}, 2)
	dummyHash := hashPassword("unused login timing placeholder")
	return func(c *gin.Context) {
		var input struct {
			Identifier string `json:"identifier"`
			Password   string `json:"password"`
		}
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 4096)
		err := c.ShouldBindJSON(&input)
		input.Identifier = strings.TrimSpace(input.Identifier)
		if err != nil || input.Identifier == "" || len(input.Identifier) > 254 || input.Password == "" || len(input.Password) > 256 {
			c.JSON(http.StatusBadRequest, response{Code: 40001, Message: "请检查账号和密码"})
			return
		}

		select {
		case slots <- struct{}{}:
			defer func() { <-slots }()
		default:
			c.JSON(http.StatusTooManyRequests, response{Code: 42901, Message: "请求过多，请稍后再试"})
			return
		}

		ctx, cancel := context.WithTimeout(c.Request.Context(), 3*time.Second)
		defer cancel()
		var user registeredUser
		var version int64
		passwordHash := dummyHash
		// Prefer the verified identifier namespace selected by an exact email match.
		err = db.QueryRowContext(ctx, "SELECT id, username, email, created_at, password_hash, session_version FROM "+userTable+
			" WHERE deleted_at IS NULL AND (email = ? OR username = ?) ORDER BY (email = ?) DESC LIMIT 1",
			input.Identifier, input.Identifier, input.Identifier).
			Scan(&user.ID, &user.Username, &user.Email, &user.CreatedAt, &passwordHash, &version)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			c.JSON(http.StatusInternalServerError, response{Code: 50001, Message: "登录失败，请稍后重试"})
			return
		}
		if !matchesPassword(input.Password, passwordHash) || err != nil {
			c.JSON(http.StatusUnauthorized, response{Code: 40101, Message: "账号或密码不正确"})
			return
		}

		token, err := issueToken(user.ID, time.Now().UTC(), secret, version)
		if err != nil {
			c.JSON(http.StatusInternalServerError, response{Code: 50001, Message: "无法创建登录状态"})
			return
		}
		user, err = readAccount(ctx, db, user.ID, version)
		if err != nil {
			accountFailure(c, err)
			return
		}
		c.JSON(http.StatusOK, response{Data: gin.H{"token": token, "user": user}})
	}
}

func currentUser(db *sql.DB, secret []byte) gin.HandlerFunc {
	return accountEndpoint(db, secret, nil)
}

func authenticate(c *gin.Context, secret []byte) (int64, int64, bool) {
	scheme, raw, ok := strings.Cut(c.GetHeader("Authorization"), " ")
	if !ok || !strings.EqualFold(scheme, "Bearer") {
		return 0, 0, false
	}
	claims := new(sessionClaims)
	_, err := jwt.ParseWithClaims(raw, claims, func(*jwt.Token) (any, error) { return secret, nil },
		jwt.WithValidMethods([]string{jwt.SigningMethodHS256.Alg()}), jwt.WithExpirationRequired())
	id, idErr := strconv.ParseInt(claims.Subject, 10, 64)
	valid := err == nil && idErr == nil && id > 0 && claims.Version >= 0
	if valid {
		if localSessions {
			renewed, err := issueToken(id, time.Now().UTC(), secret, claims.Version)
			if err != nil {
				_ = c.Error(err)
				return 0, 0, false
			}
			c.Header("Cache-Control", "no-store")
			c.Header("X-BinaryStudy-Session", renewed)
		}
		if event := assistantAuditFromContext(c.Request.Context()); event != nil {
			event.ActorID = id
		}
	}
	return id, claims.Version, valid
}

func unauthorized(c *gin.Context) {
	c.JSON(http.StatusUnauthorized, response{Code: 40102, Message: "请重新登录"})
}

func matchesPassword(password, encoded string) bool {
	parts := strings.Split(encoded, "$")
	if len(parts) != 6 || parts[0] != "" || parts[1] != "argon2id" ||
		parts[2] != "v=19" || parts[3] != "m=65536,t=3,p=2" {
		return false
	}
	salt, saltErr := base64.RawStdEncoding.DecodeString(parts[4])
	expected, hashErr := base64.RawStdEncoding.DecodeString(parts[5])
	if saltErr != nil || hashErr != nil || len(salt) != 16 || len(expected) != 32 {
		return false
	}
	actual := argon2.IDKey([]byte(password), salt, 3, 64*1024, 2, 32)
	return subtle.ConstantTimeCompare(actual, expected) == 1
}
