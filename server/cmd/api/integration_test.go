package main

import (
	"crypto/rand"
	"database/sql"
	"encoding/json"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/go-sql-driver/mysql"
)

func TestDatabaseUsesUTC(t *testing.T) {
	dsn := os.Getenv("BS_ASSISTANT_AUTH_TEST_DSN")
	if dsn == "" {
		t.Skip("requires an isolated MySQL database")
	}
	cfg, err := mysql.ParseDSN(dsn)
	if err != nil {
		t.Fatal(err)
	}
	cfg.Loc, err = time.LoadLocation("Asia/Shanghai")
	if err != nil {
		t.Fatal(err)
	}
	db, err := openDatabase(cfg.FormatDSN())
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var stamp time.Time
	if err := db.QueryRow("SELECT CAST('2026-12-27 00:01:00' AS DATETIME)").Scan(&stamp); err != nil {
		t.Fatal(err)
	}
	if stamp.Format(time.RFC3339) != "2026-12-27T00:01:00Z" {
		t.Fatalf("unexpected time: %s", stamp)
	}
}

func isolatedDB(t *testing.T) *sql.DB {
	t.Helper()
	dsn := os.Getenv("BS_ASSISTANT_AUTH_TEST_DSN")
	if dsn == "" {
		t.Skip("requires an isolated, migrated MySQL database")
	}
	db, err := openDatabase(dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	return db
}

func fixtureAPI(t *testing.T, db *sql.DB) func(int64, string, string, string, int, any) {
	t.Helper()
	secret := []byte("local-integration-test")
	router := gin.New()
	classRoutes(router, db, secret)
	classExtrasRoutes(router, db, secret)
	studyInviteRoutes(router, db, secret)
	paperRoutes(router, db, secret)
	router.POST("/api/submissions/:submissionID/ai-grade", studySubmissionAIGradeEndpoint(db, secret, nil, false))
	practiceRoutes(router, db, secret)
	practicePaperRoutes(router, db, secret)
	diaryRoutes(router, db, secret)
	focusRoutes(router, db, secret)
	return func(user int64, method, path, body string, status int, data any) {
		t.Helper()
		token, err := issueToken(user, time.Now(), secret, 0)
		if err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest(method, "/api"+path, strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", "application/json")
		res := httptest.NewRecorder()
		router.ServeHTTP(res, req)
		if res.Code != status {
			t.Fatalf("%s %s: got %d, want %d (%s)", method, path, res.Code, status, res.Body.String())
		}
		if data != nil {
			if err := json.Unmarshal(res.Body.Bytes(), &struct{ Data any }{data}); err != nil {
				t.Fatal(err)
			}
		}
	}
}

func fixtureUser(t *testing.T, db *sql.DB) int64 {
	t.Helper()
	name := "fixture-" + rand.Text()
	result, err := db.ExecContext(t.Context(), "INSERT INTO "+userTable+" (username,email,password_hash) VALUES (?,?,?)", name, name+"@example.test", "fixture")
	if err != nil {
		t.Fatal(err)
	}
	id, err := result.LastInsertId()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if _, err := db.Exec("DELETE FROM "+userTable+" WHERE id=?", id); err != nil {
			t.Error(err)
		}
	})
	return id
}
