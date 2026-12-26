package main

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
)

type stubHistoryDriver struct {
	rows [][]driver.Value
}

func (d *stubHistoryDriver) Open(string) (driver.Conn, error) {
	return &stubHistoryConn{drv: d}, nil
}

type stubHistoryConn struct {
	drv *stubHistoryDriver
}

func (c *stubHistoryConn) Prepare(string) (driver.Stmt, error) { return nil, nil }
func (c *stubHistoryConn) Close() error                       { return nil }
func (c *stubHistoryConn) Begin() (driver.Tx, error)          { return nil, nil }

func (c *stubHistoryConn) QueryContext(_ context.Context, query string, _ []driver.NamedValue) (driver.Rows, error) {
	if strings.Contains(query, "FROM "+userTable) {
		return &stubHistoryRows{
			cols: []string{"1"},
			data: [][]driver.Value{{int64(1)}},
		}, nil
	}
	if strings.Contains(query, "FROM practice_written_answer") {
		return &stubHistoryRows{
			cols: []string{"grade", "submitted_at", "paper_title"},
			data: nil,
		}, nil
	}
	return &stubHistoryRows{
		cols: []string{"chosen", "is_correct", "created_at", "paper_title"},
		data: c.drv.rows,
	}, nil
}

type stubHistoryRows struct {
	cols []string
	data [][]driver.Value
	idx  int
}

func (r *stubHistoryRows) Columns() []string { return r.cols }
func (r *stubHistoryRows) Close() error      { return nil }
func (r *stubHistoryRows) Next(dest []driver.Value) error {
	if r.idx >= len(r.data) {
		return io.EOF
	}
	copy(dest, r.data[r.idx])
	r.idx++
	return nil
}

func makeTestJWT(secret []byte, userID int64, version int64) string {
	tok := jwt.NewWithClaims(jwt.SigningMethodHS256, sessionClaims{
		Version: version,
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   strconv.FormatInt(userID, 10),
			ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
		},
	})
	signed, _ := tok.SignedString(secret)
	return signed
}

func TestQuestionHistoryEndpoint(t *testing.T) {
	gin.SetMode(gin.TestMode)
	secret := []byte("test-secret-key-32-bytes-minimum!!")
	drv := &stubHistoryDriver{}
	sql.Register("stub_question_history", drv)

	db, err := sql.Open("stub_question_history", "")
	if err != nil {
		t.Fatalf("sql.Open: %v", err)
	}
	defer db.Close()

	router := gin.New()
	router.GET("/api/me/practice/questions/:qid/history", questionHistoryEndpoint(db, secret))

	// 1. 未登录返回 401
	req := httptest.NewRequest(http.MethodGet, "/api/me/practice/questions/exam-2009-03/history", nil)
	w := httptest.NewRecorder()
	router.ServeHTTP(w, req)
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated status = %d, want 401", w.Code)
	}

	token := makeTestJWT(secret, 42, 1)

	// 2. 无历史记录返回空数组
	drv.rows = nil
	req = httptest.NewRequest(http.MethodGet, "/api/me/practice/questions/exam-2009-03/history", nil)
	req.Header.Set("Authorization", "Bearer "+token)
	w = httptest.NewRecorder()
	router.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("empty status = %d, want 200", w.Code)
	}
	var emptyResp struct {
		Data struct {
			Items []practiceQuestionHistoryItem `json:"items"`
		} `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &emptyResp); err != nil {
		t.Fatalf("unmarshal empty: %v", err)
	}
	if emptyResp.Data.Items == nil || len(emptyResp.Data.Items) != 0 {
		t.Fatalf("got %+v, want non-nil empty slice", emptyResp.Data.Items)
	}

	// 3. 多条历史记录正确映射来源与时间戳
	t1 := time.Date(2026, 12, 18, 10, 0, 0, 0, time.UTC)
	t2 := time.Date(2026, 12, 17, 9, 30, 0, 0, time.UTC)
	drv.rows = [][]driver.Value{
		{"D", true, t1, nil},
		{"B", false, t2, "2009 年 408 真题"},
	}
	req = httptest.NewRequest(http.MethodGet, "/api/me/practice/questions/exam-2009-03/history", nil)
	req.Header.Set("Authorization", "Bearer "+token)
	w = httptest.NewRecorder()
	router.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("rows status = %d, want 200", w.Code)
	}
	var listResp struct {
		Data struct {
			Items []practiceQuestionHistoryItem `json:"items"`
		} `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &listResp); err != nil {
		t.Fatalf("unmarshal list: %v", err)
	}
	if len(listResp.Data.Items) != 2 {
		t.Fatalf("len = %d, want 2", len(listResp.Data.Items))
	}
	first := listResp.Data.Items[0]
	second := listResp.Data.Items[1]
	if first.Pick != "D" || first.OK == nil || !*first.OK || first.Source != "单题练习" || first.At != t1.UnixMilli() {
		t.Fatalf("unexpected first item: %+v", first)
	}
	if second.Pick != "B" || second.OK == nil || *second.OK || second.Source != "2009 年 408 真题" || second.At != t2.UnixMilli() {
		t.Fatalf("unexpected second item: %+v", second)
	}
}
