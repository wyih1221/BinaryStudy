package main

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
)

type focusSession struct {
	ID             int64     `json:"id"`
	Label          string    `json:"label"`
	PlannedMinutes int       `json:"plannedMinutes"`
	ActualSeconds  int       `json:"actualSeconds"`
	Status         string    `json:"status"`
	StartedAt      time.Time `json:"startedAt"`
	FinishedAt     time.Time `json:"finishedAt"`
}

type focusDailyStat struct {
	Date    string `json:"date"`
	Seconds int    `json:"seconds"`
	Count   int    `json:"count"`
}

type focusStats struct {
	TodayCount   int              `json:"todayCount"`
	TodaySeconds int              `json:"todaySeconds"`
	WeekSeconds  int              `json:"weekSeconds"`
	RecordCount  int              `json:"recordCount"`
	TotalCount   int              `json:"totalCount"`
	TotalSeconds int              `json:"totalSeconds"`
	StreakDays   int              `json:"streakDays"`
	Daily        []focusDailyStat `json:"daily"`
}

type focusInput struct {
	Label          string `json:"label"`
	PlannedMinutes int    `json:"plannedMinutes"`
	ActualSeconds  int    `json:"actualSeconds"`
	Status         string `json:"status"`
	StartedAt      string `json:"startedAt"`
	FinishedAt     string `json:"finishedAt"`
}

type focusInputError string

func (err focusInputError) Error() string { return string(err) }

type focusSummaryRow struct {
	Status        string
	ActualSeconds int
	FinishedAt    time.Time
}

func focusRoutes(router *gin.Engine, db *sql.DB, secret []byte) {
	router.GET("/api/focus/sessions", focusEndpoint(db, secret, http.StatusOK, focusList))
	router.POST("/api/focus/sessions", auditAssistantBusinessWrite("focus_session", "create", focusEndpoint(db, secret, http.StatusCreated, focusCreate)))
	router.DELETE("/api/focus/sessions/:id", auditAssistantBusinessWrite("focus_session", "delete", focusEndpoint(db, secret, http.StatusOK, focusDelete)))
}

func focusEndpoint(db *sql.DB, secret []byte, status int, action diaryAction) gin.HandlerFunc {
	return func(c *gin.Context) {
		owner, version, ok := authenticate(c, secret)
		if !ok {
			unauthorized(c)
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 8*time.Second)
		defer cancel()
		var active int
		err := db.QueryRowContext(ctx, "SELECT 1 FROM "+userTable+" WHERE id=? AND session_version=? AND deleted_at IS NULL", owner, version).Scan(&active)
		if err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				unauthorized(c)
			} else {
				focusFailure(c, err)
			}
			return
		}
		data, err := action(c, ctx, db, owner)
		if err != nil {
			focusFailure(c, err)
			return
		}
		if c.Writer.Written() {
			return
		}
		c.JSON(status, response{Data: data})
	}
}

func focusFailure(c *gin.Context, err error) {
	var inputErr focusInputError
	switch {
	case errors.As(err, &inputErr):
		c.JSON(http.StatusBadRequest, response{Code: 40001, Message: inputErr.Error()})
	case errors.Is(err, sql.ErrNoRows):
		c.JSON(http.StatusNotFound, response{Code: 40401, Message: "专注记录不存在"})
	default:
		c.JSON(http.StatusInternalServerError, response{Code: 50001, Message: "专注记录操作失败，请稍后重试"})
	}
}

func parseTZOffset(raw string) time.Duration {
	if strings.TrimSpace(raw) == "" {
		return -480 * time.Minute
	}
	mins, err := strconv.Atoi(strings.TrimSpace(raw))
	if err != nil || mins < -840 || mins > 840 {
		return -480 * time.Minute
	}
	return time.Duration(mins) * time.Minute
}

func localDayStartUTC(nowUTC time.Time, tzOffset time.Duration) time.Time {
	localNow := nowUTC.UTC().Add(-tzOffset)
	localMidnight := time.Date(localNow.Year(), localNow.Month(), localNow.Day(), 0, 0, 0, 0, time.UTC)
	return localMidnight.Add(tzOffset)
}

func validateFocusInput(input focusInput, nowUTC time.Time) (string, int, int, string, time.Time, error) {
	label := strings.TrimSpace(input.Label)
	if utf8.RuneCountInString(label) > 60 {
		return "", 0, 0, "", time.Time{}, focusInputError("专注内容最多 60 个字")
	}
	if input.PlannedMinutes < 1 || input.PlannedMinutes > 180 {
		return "", 0, 0, "", time.Time{}, focusInputError("计划时长需在 1 到 180 分钟之间")
	}
	if input.ActualSeconds < 60 {
		return "", 0, 0, "", time.Time{}, focusInputError("专注满 1 分钟才可记入记录")
	}
	if input.ActualSeconds > 10800 {
		return "", 0, 0, "", time.Time{}, focusInputError("单次专注不能超过 180 分钟")
	}
	status := strings.TrimSpace(input.Status)
	if status == "" {
		status = "completed"
		if input.ActualSeconds < input.PlannedMinutes*60 {
			status = "stopped"
		}
	}
	if status != "completed" && status != "stopped" {
		return "", 0, 0, "", time.Time{}, focusInputError("专注状态不对")
	}
	startedAt := nowUTC.UTC().Add(-time.Duration(input.ActualSeconds) * time.Second)
	if strings.TrimSpace(input.StartedAt) != "" {
		parsed, err := time.Parse(time.RFC3339, strings.TrimSpace(input.StartedAt))
		if err != nil {
			return "", 0, 0, "", time.Time{}, focusInputError("开始时间格式不对")
		}
		startedAt = parsed.UTC()
		if startedAt.Year() < 1000 || startedAt.After(nowUTC) {
			return "", 0, 0, "", time.Time{}, focusInputError("开始时间无效或晚于当前时间")
		}
	}
	return label, input.PlannedMinutes, input.ActualSeconds, status, startedAt, nil
}

func computeFocusStats(rows []focusSummaryRow, nowUTC time.Time, tzOffset time.Duration) focusStats {
	localNow := nowUTC.UTC().Add(-tzOffset)
	todayDate := time.Date(localNow.Year(), localNow.Month(), localNow.Day(), 0, 0, 0, 0, time.UTC)
	todayKey := todayDate.Format("2006-01-02")

	dailyMap := make(map[string]*focusDailyStat)
	stats := focusStats{
		RecordCount: len(rows),
		Daily:       make([]focusDailyStat, 7),
	}
	for i := 0; i < 7; i++ {
		day := todayDate.AddDate(0, 0, i-6)
		key := day.Format("2006-01-02")
		stats.Daily[i] = focusDailyStat{Date: key}
		dailyMap[key] = &stats.Daily[i]
	}

	activeDays := make(map[string]bool)
	for _, row := range rows {
		stats.TotalSeconds += row.ActualSeconds
		dayKey := row.FinishedAt.UTC().Add(-tzOffset).Format("2006-01-02")
		bucket := dailyMap[dayKey]
		if bucket != nil {
			bucket.Seconds += row.ActualSeconds
			stats.WeekSeconds += row.ActualSeconds
		}
		if row.Status != "completed" {
			continue
		}
		stats.TotalCount++
		activeDays[dayKey] = true
		if bucket != nil {
			bucket.Count++
		}
	}

	stats.TodaySeconds = dailyMap[todayKey].Seconds
	stats.TodayCount = dailyMap[todayKey].Count
	cursor := todayDate
	if !activeDays[todayKey] {
		cursor = todayDate.AddDate(0, 0, -1)
	}
	for activeDays[cursor.Format("2006-01-02")] {
		stats.StreakDays++
		cursor = cursor.AddDate(0, 0, -1)
	}

	return stats
}

func readFocusStats(ctx context.Context, db *sql.DB, owner int64, nowUTC time.Time, tzOffset time.Duration) (focusStats, error) {
	statRows, err := db.QueryContext(ctx, "SELECT status,actual_seconds,finished_at FROM focus_session WHERE owner_id=?", owner)
	if err != nil {
		return focusStats{}, err
	}
	defer statRows.Close()
	var allSummary []focusSummaryRow
	for statRows.Next() {
		var row focusSummaryRow
		if err := statRows.Scan(&row.Status, &row.ActualSeconds, &row.FinishedAt); err != nil {
			return focusStats{}, err
		}
		allSummary = append(allSummary, row)
	}
	if err := statRows.Err(); err != nil {
		return focusStats{}, err
	}
	return computeFocusStats(allSummary, nowUTC, tzOffset), nil
}

func focusList(c *gin.Context, ctx context.Context, db *sql.DB, owner int64) (any, error) {
	page := 1
	if raw := strings.TrimSpace(c.Query("page")); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil || parsed < 1 {
			return nil, focusInputError("页码不对")
		}
		page = parsed
	}
	pageSize := 10
	if raw := strings.TrimSpace(c.Query("pageSize")); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil || parsed < 1 || parsed > 50 {
			return nil, focusInputError("每页条数需在 1 到 50 之间")
		}
		pageSize = parsed
	}
	rng := strings.TrimSpace(c.DefaultQuery("range", "all"))
	switch rng {
	case "all", "today", "7d", "30d":
	default:
		return nil, focusInputError("时间范围筛选不对")
	}
	keyword := strings.TrimSpace(c.Query("keyword"))
	tzOffset := parseTZOffset(c.Query("tzOffset"))
	nowUTC := time.Now().UTC()
	todayStartUTC := localDayStartUTC(nowUTC, tzOffset)

	stats, err := readFocusStats(ctx, db, owner, nowUTC, tzOffset)
	if err != nil {
		return nil, err
	}

	where := " WHERE owner_id=?"
	args := []any{owner}
	switch rng {
	case "today":
		where += " AND finished_at>=?"
		args = append(args, todayStartUTC)
	case "7d":
		where += " AND finished_at>=?"
		args = append(args, todayStartUTC.AddDate(0, 0, -6))
	case "30d":
		where += " AND finished_at>=?"
		args = append(args, todayStartUTC.AddDate(0, 0, -29))
	}
	if keyword != "" {
		where += " AND INSTR(label, ?)>0"
		args = append(args, keyword)
	}

	var total int
	if err := db.QueryRowContext(ctx, "SELECT COUNT(*) FROM focus_session"+where, args...).Scan(&total); err != nil {
		return nil, err
	}

	offset := (page - 1) * pageSize
	queryArgs := append(append([]any{}, args...), pageSize, offset)
	rows, err := db.QueryContext(ctx,
		"SELECT id,label,planned_minutes,actual_seconds,status,started_at,finished_at FROM focus_session"+where+" ORDER BY finished_at DESC, id DESC LIMIT ? OFFSET ?",
		queryArgs...,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := make([]focusSession, 0, pageSize)
	for rows.Next() {
		var item focusSession
		if err := rows.Scan(&item.ID, &item.Label, &item.PlannedMinutes, &item.ActualSeconds, &item.Status, &item.StartedAt, &item.FinishedAt); err != nil {
			return nil, err
		}
		item.StartedAt = item.StartedAt.UTC()
		item.FinishedAt = item.FinishedAt.UTC()
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	return gin.H{
		"items":    items,
		"total":    total,
		"page":     page,
		"pageSize": pageSize,
		"hasMore":  offset+len(items) < total,
		"stats":    stats,
	}, nil
}

func focusCreate(c *gin.Context, ctx context.Context, db *sql.DB, owner int64) (any, error) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 64<<10)
	var input focusInput
	if err := c.ShouldBindJSON(&input); err != nil {
		return nil, focusInputError("请检查提交内容")
	}
	return saveFocusSession(c, ctx, db, owner, input, nil)
}

func saveFocusSession(c *gin.Context, ctx context.Context, db *sql.DB, owner int64, input focusInput, grant *assistantNoteGrant) (any, error) {
	nowUTC := time.Now().UTC()
	label, plannedMinutes, actualSeconds, status, startedAt, err := validateFocusInput(input, nowUTC)
	if err != nil {
		return nil, err
	}

	finishedAt := nowUTC
	if input.FinishedAt != "" {
		finishedAt, err = time.Parse(time.RFC3339, input.FinishedAt)
		if err != nil || finishedAt.After(nowUTC) || finishedAt.Sub(startedAt) < time.Duration(actualSeconds)*time.Second {
			return nil, focusInputError("结束时间与本次专注时长不符")
		}
	}
	startedAt = startedAt.Truncate(time.Millisecond)
	tx, err := db.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	// A restored timer and its retries share an exact start timestamp, even across browser tabs.
	var id int64
	if strings.TrimSpace(input.StartedAt) != "" {
		var active int
		if err := tx.QueryRowContext(ctx, "SELECT 1 FROM "+userTable+" WHERE id=? AND deleted_at IS NULL FOR UPDATE", owner).Scan(&active); err != nil {
			return nil, err
		}
		err = tx.QueryRowContext(ctx, "SELECT id FROM focus_session WHERE owner_id=? AND started_at=? ORDER BY id LIMIT 1", owner, startedAt).Scan(&id)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return nil, err
		}
	}
	if id == 0 {
		result, err := tx.ExecContext(ctx,
			"INSERT INTO focus_session (owner_id,label,planned_minutes,actual_seconds,status,started_at,finished_at) VALUES (?,?,?,?,?,?,?)",
			owner, label, plannedMinutes, actualSeconds, status, startedAt, finishedAt.UTC().Truncate(time.Millisecond))
		if err != nil {
			return nil, err
		}
		id, err = result.LastInsertId()
		if err != nil {
			return nil, err
		}
	}

	var session focusSession
	err = tx.QueryRowContext(ctx,
		"SELECT id,label,planned_minutes,actual_seconds,status,started_at,finished_at FROM focus_session WHERE id=? AND owner_id=?",
		id, owner,
	).Scan(&session.ID, &session.Label, &session.PlannedMinutes, &session.ActualSeconds, &session.Status, &session.StartedAt, &session.FinishedAt)
	if err != nil {
		return nil, err
	}
	if session.Label != label || session.PlannedMinutes != plannedMinutes || session.ActualSeconds != actualSeconds ||
		session.Status != status || (input.FinishedAt != "" && !session.FinishedAt.Equal(finishedAt.Truncate(time.Millisecond))) {
		if c == nil {
			return nil, focusInputError("同一开始时间已有不同的专注记录")
		}
		c.JSON(http.StatusConflict, response{Code: 40905, Message: "同一开始时间已有不同的专注记录", Data: gin.H{"session": session}})
		return nil, nil
	}
	if err := grant.recordWrite(ctx, tx, "专注记录", id); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	if event := assistantAuditFromContext(ctx); event != nil {
		event.targetID("focus_session", id, "applied")
	}
	session.StartedAt = session.StartedAt.UTC()
	session.FinishedAt = session.FinishedAt.UTC()

	return gin.H{"session": session}, nil
}

func focusDelete(c *gin.Context, ctx context.Context, db *sql.DB, owner int64) (any, error) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id <= 0 {
		return nil, sql.ErrNoRows
	}
	result, err := db.ExecContext(ctx, "DELETE FROM focus_session WHERE id=? AND owner_id=?", id, owner)
	if err != nil {
		return nil, err
	}
	if changed, _ := result.RowsAffected(); changed == 0 {
		return nil, sql.ErrNoRows
	}
	return gin.H{"id": id}, nil
}
