package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"io"
	"strings"
	"time"
)

type assistantFortuneRequest struct {
	Action   string `json:"action"`
	Level    string `json:"level,omitempty"`
	Keyword  string `json:"keyword,omitempty"`
	Page     int    `json:"page,omitempty"`
	PageSize int    `json:"pageSize,omitempty"`
	Subject  string `json:"subject,omitempty"`
	Wish     string `json:"wish,omitempty"`
}

type assistantFocusRequest struct {
	FinishedAt     string `json:"finishedAt,omitempty"`
	Action         string `json:"action"`
	Range          string `json:"range,omitempty"`
	Keyword        string `json:"keyword,omitempty"`
	TZOffset       string `json:"tzOffset,omitempty"`
	Page           int    `json:"page,omitempty"`
	PageSize       int    `json:"pageSize,omitempty"`
	Label          string `json:"label,omitempty"`
	PlannedMinutes int    `json:"plannedMinutes,omitempty"`
	ActualSeconds  int    `json:"actualSeconds,omitempty"`
	Status         string `json:"status,omitempty"`
	StartedAt      string `json:"startedAt,omitempty"`
}

func handleAssistantFortune(ctx context.Context, db *sql.DB, grant *assistantNoteGrant, body io.Reader) (any, error) {
	var req assistantFortuneRequest
	decoder := json.NewDecoder(io.LimitReader(body, 16*1024))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&req); err != nil {
		return nil, fortuneInputError("请求格式无效")
	}
	auditAssistantOperation(ctx, req.Action, "list", "draw")
	if err := verifyAssistantOwner(ctx, db, grant.owner, grant.version); err != nil {
		return nil, err
	}

	switch req.Action {
	case "list":
		page := req.Page
		if page < 1 {
			page = 1
		}
		pageSize := req.PageSize
		if pageSize < 1 {
			pageSize = 10
		} else if pageSize > 20 {
			pageSize = 20
		}
		level := strings.TrimSpace(req.Level)
		if level != "" && !fortuneLevels[level] {
			return nil, fortuneInputError("签运等级无效")
		}
		keyword := strings.TrimSpace(req.Keyword)

		var totalAll int
		if err := db.QueryRowContext(ctx, "SELECT COUNT(*) FROM fortune_draw WHERE owner_id=?", grant.owner).Scan(&totalAll); err != nil {
			return nil, err
		}

		where := " WHERE owner_id=?"
		args := []any{grant.owner}
		if level != "" {
			where += " AND lot_level=?"
			args = append(args, level)
		}
		if keyword != "" {
			where += " AND (INSTR(wish, ?)>0 OR INSTR(subject, ?)>0 OR INSTR(lot_title, ?)>0)"
			args = append(args, keyword, keyword, keyword)
		}

		var total int
		if err := db.QueryRowContext(ctx, "SELECT COUNT(*) FROM fortune_draw"+where, args...).Scan(&total); err != nil {
			return nil, err
		}

		offset := (page - 1) * pageSize
		queryArgs := append(append([]any{}, args...), pageSize, offset)
		rows, err := db.QueryContext(ctx, "SELECT id,subject,wish,lot_no,drawn_at FROM fortune_draw"+where+" ORDER BY drawn_at DESC, id DESC LIMIT ? OFFSET ?", queryArgs...)
		if err != nil {
			return nil, err
		}
		defer rows.Close()

		items := make([]fortuneDraw, 0, pageSize)
		for rows.Next() {
			var id int64
			var subject, wish string
			var lotNo int
			var drawnAt time.Time
			if err := rows.Scan(&id, &subject, &wish, &lotNo, &drawnAt); err != nil {
				return nil, err
			}
			items = append(items, fortuneDrawFromRow(id, subject, wish, lotNo, drawnAt))
		}
		if err := rows.Err(); err != nil {
			return nil, err
		}

		return map[string]any{
			"items":    items,
			"total":    total,
			"totalAll": totalAll,
			"page":     page,
			"pageSize": pageSize,
			"hasMore":  offset+len(items) < total,
		}, nil

	case "draw":
		if grant.readOnly {
			return nil, diaryInputError("重新生成不能执行写入操作")
		}
		subject, wish, err := validateFortuneInput(fortuneInput{Subject: req.Subject, Wish: req.Wish})
		if err != nil {
			return nil, err
		}
		lot, err := pickFortuneLot()
		if err != nil {
			return nil, err
		}
		nowUTC := time.Now().UTC().Truncate(time.Millisecond)
		result, err := db.ExecContext(ctx,
			"INSERT INTO fortune_draw (owner_id,subject,wish,lot_no,lot_level,lot_title,drawn_at) VALUES (?,?,?,?,?,?,?)",
			grant.owner, subject, wish, lot.LotNo, lot.Level, lot.Title, nowUTC,
		)
		if err != nil {
			return nil, err
		}
		id, err := result.LastInsertId()
		if err != nil {
			return nil, err
		}
		if event := assistantAuditFromContext(ctx); event != nil {
			event.targetID("fortune_draw", id, "applied")
		}
		var totalAll int
		if err := db.QueryRowContext(ctx, "SELECT COUNT(*) FROM fortune_draw WHERE owner_id=?", grant.owner).Scan(&totalAll); err != nil {
			return nil, err
		}
		return map[string]any{
			"draw":     fortuneDrawFromRow(id, subject, wish, lot.LotNo, nowUTC),
			"totalAll": totalAll,
		}, nil

	default:
		return nil, fortuneInputError("未知抽签操作")
	}
}

func handleAssistantFocus(ctx context.Context, db *sql.DB, grant *assistantNoteGrant, body io.Reader) (any, error) {
	var req assistantFocusRequest
	decoder := json.NewDecoder(io.LimitReader(body, 16*1024))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&req); err != nil {
		return nil, focusInputError("请求格式无效")
	}
	auditAssistantOperation(ctx, req.Action, "list", "create")
	if err := verifyAssistantOwner(ctx, db, grant.owner, grant.version); err != nil {
		return nil, err
	}

	switch req.Action {
	case "list":
		page := req.Page
		if page < 1 {
			page = 1
		}
		pageSize := req.PageSize
		if pageSize < 1 {
			pageSize = 10
		} else if pageSize > 20 {
			pageSize = 20
		}
		rangeName := strings.TrimSpace(req.Range)
		if rangeName == "" {
			rangeName = "all"
		}
		switch rangeName {
		case "all", "today", "7d", "30d":
		default:
			return nil, focusInputError("时间范围无效")
		}
		keyword := strings.TrimSpace(req.Keyword)
		tzOffset := parseTZOffset(req.TZOffset)
		nowUTC := time.Now().UTC()

		stats, err := readFocusStats(ctx, db, grant.owner, nowUTC, tzOffset)
		if err != nil {
			return nil, err
		}

		where := " WHERE owner_id=?"
		args := []any{grant.owner}
		todayStart := localDayStartUTC(nowUTC, tzOffset)
		switch rangeName {
		case "today":
			where += " AND finished_at>=?"
			args = append(args, todayStart)
		case "7d":
			where += " AND finished_at>=?"
			args = append(args, todayStart.AddDate(0, 0, -6))
		case "30d":
			where += " AND finished_at>=?"
			args = append(args, todayStart.AddDate(0, 0, -29))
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
		rows, err := db.QueryContext(ctx, "SELECT id,label,planned_minutes,actual_seconds,status,started_at,finished_at FROM focus_session"+where+" ORDER BY finished_at DESC, id DESC LIMIT ? OFFSET ?", queryArgs...)
		if err != nil {
			return nil, err
		}
		defer rows.Close()

		items := make([]focusSession, 0, pageSize)
		for rows.Next() {
			var item focusSession
			var startedAt, finishedAt time.Time
			if err := rows.Scan(&item.ID, &item.Label, &item.PlannedMinutes, &item.ActualSeconds, &item.Status, &startedAt, &finishedAt); err != nil {
				return nil, err
			}
			item.StartedAt = startedAt.UTC()
			item.FinishedAt = finishedAt.UTC()
			items = append(items, item)
		}
		if err := rows.Err(); err != nil {
			return nil, err
		}

		return map[string]any{
			"items":    items,
			"total":    total,
			"page":     page,
			"pageSize": pageSize,
			"hasMore":  offset+len(items) < total,
			"stats":    stats,
		}, nil

	case "create":
		if grant.readOnly {
			return nil, diaryInputError("重新生成不能执行写入操作")
		}
		nowUTC := time.Now().UTC().Truncate(time.Millisecond)
		label, plannedMinutes, actualSeconds, status, startedAt, err := validateFocusInput(focusInput{
			Label:          req.Label,
			PlannedMinutes: req.PlannedMinutes,
			ActualSeconds:  req.ActualSeconds,
			Status:         req.Status,
			StartedAt:      req.StartedAt,
		}, nowUTC)
		if err != nil {
			return nil, err
		}
		if req.StartedAt != "" || req.FinishedAt != "" {
			if req.StartedAt == "" {
				return nil, focusInputError("补记结束时间时需要开始时间")
			}
			if req.FinishedAt == "" {
				req.FinishedAt = startedAt.Add(time.Duration(actualSeconds) * time.Second).Format(time.RFC3339Nano)
			}
			return saveFocusSession(nil, ctx, db, grant.owner, focusInput{Label: label, PlannedMinutes: plannedMinutes, ActualSeconds: actualSeconds, Status: status, StartedAt: req.StartedAt, FinishedAt: req.FinishedAt})
		}
		result, err := db.ExecContext(ctx,
			"INSERT INTO focus_session (owner_id,label,planned_minutes,actual_seconds,status,started_at,finished_at) VALUES (?,?,?,?,?,?,?)",
			grant.owner, label, plannedMinutes, actualSeconds, status, startedAt.UTC().Truncate(time.Millisecond), nowUTC,
		)
		if err != nil {
			return nil, err
		}
		id, err := result.LastInsertId()
		if err != nil {
			return nil, err
		}
		if event := assistantAuditFromContext(ctx); event != nil {
			event.targetID("focus_session", id, "applied")
		}
		return map[string]any{
			"session": focusSession{
				ID:             id,
				Label:          label,
				PlannedMinutes: plannedMinutes,
				ActualSeconds:  actualSeconds,
				Status:         status,
				StartedAt:      startedAt.UTC(),
				FinishedAt:     nowUTC.UTC(),
			},
		}, nil

	default:
		return nil, focusInputError("未知专注操作")
	}
}
