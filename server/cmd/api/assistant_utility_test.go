package main

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"errors"
	"io"
	"strings"
	"sync"
	"testing"
	"time"
)

type stubQueryResult struct {
	cols []string
	rows [][]driver.Value
}

type stubDBHandler struct {
	mu      sync.Mutex
	queries []string
	execs   []string
	onQuery func(query string, args []driver.NamedValue) (stubQueryResult, error)
	onExec  func(query string, args []driver.NamedValue) (int64, error)
}

var (
	stubDriversMu sync.Mutex
	stubDrivers   = map[string]*stubDBHandler{}
)

type stubDriver struct{}

func init() {
	sql.Register("utilitystub", stubDriver{})
}

func openStubDB(t *testing.T, handler *stubDBHandler) *sql.DB {
	t.Helper()
	name := t.Name()
	stubDriversMu.Lock()
	stubDrivers[name] = handler
	stubDriversMu.Unlock()
	t.Cleanup(func() {
		stubDriversMu.Lock()
		delete(stubDrivers, name)
		stubDriversMu.Unlock()
	})
	db, err := sql.Open("utilitystub", name)
	if err != nil {
		t.Fatalf("sql.Open: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })
	return db
}

func (stubDriver) Open(name string) (driver.Conn, error) {
	stubDriversMu.Lock()
	h := stubDrivers[name]
	stubDriversMu.Unlock()
	if h == nil {
		return nil, errors.New("missing stub handler")
	}
	return &stubConn{h: h}, nil
}

type stubConn struct{ h *stubDBHandler }

func (c *stubConn) Prepare(string) (driver.Stmt, error) { return nil, errors.New("not used") }
func (c *stubConn) Close() error                       { return nil }
func (c *stubConn) Begin() (driver.Tx, error)          { return nil, errors.New("not used") }

func (c *stubConn) QueryContext(_ context.Context, query string, args []driver.NamedValue) (driver.Rows, error) {
	c.h.mu.Lock()
	c.h.queries = append(c.h.queries, query)
	c.h.mu.Unlock()
	res, err := c.h.onQuery(query, args)
	if err != nil {
		return nil, err
	}
	return &stubRows{cols: res.cols, rows: res.rows}, nil
}

func (c *stubConn) ExecContext(_ context.Context, query string, args []driver.NamedValue) (driver.Result, error) {
	c.h.mu.Lock()
	c.h.execs = append(c.h.execs, query)
	c.h.mu.Unlock()
	id, err := c.h.onExec(query, args)
	if err != nil {
		return nil, err
	}
	return stubResultWithID{id: id}, nil
}

type stubResultWithID struct{ id int64 }

func (r stubResultWithID) LastInsertId() (int64, error) { return r.id, nil }
func (r stubResultWithID) RowsAffected() (int64, error) { return 1, nil }

func (c *stubConn) Exec(query string, args []driver.Value) (driver.Result, error) {
	return nil, errors.New("not used")
}

type stubRows struct {
	cols []string
	rows [][]driver.Value
	idx  int
}

func (r *stubRows) Columns() []string { return r.cols }
func (r *stubRows) Close() error      { return nil }
func (r *stubRows) Next(dest []driver.Value) error {
	if r.idx >= len(r.rows) {
		return io.EOF
	}
	copy(dest, r.rows[r.idx])
	r.idx++
	return nil
}

// Wrap ExecContext to return LastInsertId when needed.
type stubConnWithID struct{ *stubConn }

type stubDriverWithID struct{}

func init() {
	sql.Register("utilitystub2", stubDriverWithID{})
}

func (stubDriverWithID) Open(name string) (driver.Conn, error) {
	stubDriversMu.Lock()
	h := stubDrivers[name]
	stubDriversMu.Unlock()
	if h == nil {
		return nil, errors.New("missing stub handler")
	}
	return &stubConnWithID{&stubConn{h: h}}, nil
}

func (c *stubConnWithID) ExecContext(_ context.Context, query string, args []driver.NamedValue) (driver.Result, error) {
	c.h.mu.Lock()
	c.h.execs = append(c.h.execs, query)
	c.h.mu.Unlock()
	id, err := c.h.onExec(query, args)
	if err != nil {
		return nil, err
	}
	return stubResultWithID{id: id}, nil
}

func openStubDB2(t *testing.T, handler *stubDBHandler) *sql.DB {
	t.Helper()
	name := t.Name()
	stubDriversMu.Lock()
	stubDrivers[name] = handler
	stubDriversMu.Unlock()
	t.Cleanup(func() {
		stubDriversMu.Lock()
		delete(stubDrivers, name)
		stubDriversMu.Unlock()
	})
	db, err := sql.Open("utilitystub2", name)
	if err != nil {
		t.Fatalf("sql.Open: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })
	return db
}

func TestHandleAssistantFortuneListAndDraw(t *testing.T) {
	now := time.Date(2026, 12, 15, 10, 0, 0, 0, time.UTC)
	handler := &stubDBHandler{
		onQuery: func(query string, args []driver.NamedValue) (stubQueryResult, error) {
			switch {
			case strings.Contains(query, "SELECT 1 FROM "+userTable):
				return stubQueryResult{cols: []string{"1"}, rows: [][]driver.Value{{int64(1)}}}, nil
			case strings.Contains(query, "SELECT COUNT(*) FROM fortune_draw WHERE owner_id=? AND lot_level=?"):
				return stubQueryResult{cols: []string{"c"}, rows: [][]driver.Value{{int64(1)}}}, nil
			case strings.Contains(query, "SELECT COUNT(*) FROM fortune_draw WHERE owner_id=?"):
				return stubQueryResult{cols: []string{"c"}, rows: [][]driver.Value{{int64(3)}}}, nil
			case strings.Contains(query, "SELECT id,subject,wish,lot_no,drawn_at FROM fortune_draw"):
				return stubQueryResult{
					cols: []string{"id", "subject", "wish", "lot_no", "drawn_at"},
					rows: [][]driver.Value{{int64(11), "考研", "顺利上岸", int64(1), now}},
				}, nil
			default:
				return stubQueryResult{}, errors.New("unexpected query: " + query)
			}
		},
		onExec: func(query string, args []driver.NamedValue) (int64, error) {
			if strings.Contains(query, "INSERT INTO fortune_draw") {
				return 12, nil
			}
			return 0, errors.New("unexpected exec: " + query)
		},
	}
	db := openStubDB2(t, handler)
	grant := &assistantNoteGrant{owner: 7, version: 2}

	res, err := handleAssistantFortune(context.Background(), db, grant, strings.NewReader(`{"action":"list","level":"上上签"}`))
	if err != nil {
		t.Fatalf("list err: %v", err)
	}
	out := res.(map[string]any)
	if out["total"] != 1 || out["totalAll"] != 3 {
		t.Fatalf("unexpected totals: %+v", out)
	}

	drawRes, err := handleAssistantFortune(context.Background(), db, grant, strings.NewReader(`{"action":"draw","subject":"英语","wish":"六级高分"}`))
	if err != nil {
		t.Fatalf("draw err: %v", err)
	}
	drawOut := drawRes.(map[string]any)
	if drawOut["totalAll"] != 3 {
		t.Fatalf("unexpected draw totalAll: %+v", drawOut)
	}

	_, err = handleAssistantFortune(context.Background(), db, grant, strings.NewReader(`{"action":"list","level":"无效等级"}`))
	var fortErr fortuneInputError
	if !errors.As(err, &fortErr) {
		t.Fatalf("expected fortuneInputError, got %v", err)
	}
}

func TestHandleAssistantFocusListAndCreate(t *testing.T) {
	now := time.Now().UTC()
	handler := &stubDBHandler{
		onQuery: func(query string, args []driver.NamedValue) (stubQueryResult, error) {
			switch {
			case strings.Contains(query, "SELECT 1 FROM "+userTable):
				return stubQueryResult{cols: []string{"1"}, rows: [][]driver.Value{{int64(1)}}}, nil
			case strings.Contains(query, "SELECT status,actual_seconds,finished_at FROM focus_session"):
				return stubQueryResult{
					cols: []string{"status", "actual_seconds", "finished_at"},
					rows: [][]driver.Value{{"completed", int64(1500), now}},
				}, nil
			case strings.Contains(query, "SELECT COUNT(*) FROM focus_session"):
				return stubQueryResult{cols: []string{"c"}, rows: [][]driver.Value{{int64(1)}}}, nil
			case strings.Contains(query, "SELECT id,label,planned_minutes,actual_seconds,status,started_at,finished_at FROM focus_session"):
				return stubQueryResult{
					cols: []string{"id", "label", "planned_minutes", "actual_seconds", "status", "started_at", "finished_at"},
					rows: [][]driver.Value{{int64(21), "高数刷题", int64(25), int64(1500), "completed", now.Add(-25 * time.Minute), now}},
				}, nil
			default:
				return stubQueryResult{}, errors.New("unexpected query: " + query)
			}
		},
		onExec: func(query string, args []driver.NamedValue) (int64, error) {
			if strings.Contains(query, "INSERT INTO focus_session") {
				return 22, nil
			}
			return 0, errors.New("unexpected exec: " + query)
		},
	}
	db := openStubDB2(t, handler)
	grant := &assistantNoteGrant{owner: 7, version: 2}

	res, err := handleAssistantFocus(context.Background(), db, grant, strings.NewReader(`{"action":"list","range":"all"}`))
	if err != nil {
		t.Fatalf("list err: %v", err)
	}
	out := res.(map[string]any)
	if out["total"] != 1 {
		t.Fatalf("unexpected total: %+v", out)
	}

	createRes, err := handleAssistantFocus(context.Background(), db, grant, strings.NewReader(`{"action":"create","label":"英语阅读","plannedMinutes":25,"actualSeconds":1500,"status":"completed"}`))
	if err != nil {
		t.Fatalf("create err: %v", err)
	}
	session := createRes.(map[string]any)["session"].(focusSession)
	if session.ID != 22 || session.Label != "英语阅读" {
		t.Fatalf("unexpected session: %+v", session)
	}

	_, err = handleAssistantFocus(context.Background(), db, grant, strings.NewReader(`{"action":"create","label":"太短","plannedMinutes":25,"actualSeconds":30,"status":"completed"}`))
	var focusErr focusInputError
	if !errors.As(err, &focusErr) {
		t.Fatalf("expected focusInputError, got %v", err)
	}
}
