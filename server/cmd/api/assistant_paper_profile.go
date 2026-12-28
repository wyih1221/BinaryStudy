package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"time"

	"binarystudy/server/exambank"
)

type paperHistory struct {
	Attempts int  `json:"attempts"`
	Wrong    int  `json:"wrong"`
	Ungraded int  `json:"ungraded"`
	Favorite bool `json:"favorite"`
	Saved    bool `json:"saved"`
}

type profileQuestion struct {
	Type    string   `json:"type,omitempty"`
	Level   string   `json:"level,omitempty"`
	Subject string   `json:"subject"`
	Topics  []string `json:"topics"`
}

type assistantPaperProfile struct {
	LastLimit    *int                        `json:"lastLimit,omitempty"`
	History      map[string]*paperHistory    `json:"history"`
	Catalog      map[string]*profileQuestion `json:"catalog"`
	Recent       []string                    `json:"recent,omitempty"`
	RecentPapers [][]string                  `json:"recentPapers,omitempty"`
}

const visibleObjectiveRecords = `FROM answer_record r LEFT JOIN practice_attempt a ON a.id=r.practice_round_id AND a.user_id=r.user_id
		WHERE r.user_id=? AND (a.id IS NULL OR (a.result_deleted_at IS NULL AND
			(a.submitted_at IS NOT NULL OR COALESCE(JSON_UNQUOTE(JSON_EXTRACT(a.settings,'$.gradingMode')),'instant')<>'after_submit')))`

// Count every visible practice attempt once, before joining questions to their topics.
func paperProfile(ctx context.Context, tx *sql.Tx, owner int64, query learningQuery) (*assistantPaperProfile, error) {
	args := []any{owner}
	objective, written := "", ""
	bounded := query.From != "" || query.To != ""
	if bounded {
		start, end, err := (mistakeQuery{Period: "range", From: query.From, To: query.To}).bounds(time.Now())
		if err != nil {
			return nil, err
		}
		args = append(args, start.UTC(), end.UTC())
		objective = " AND r.created_at BETWEEN ? AND ?"
		written = " AND a.submitted_at BETWEEN ? AND ?"
	}
	p := &assistantPaperProfile{History: map[string]*paperHistory{}, Catalog: map[string]*profileQuestion{}}
	history := func(id string) *paperHistory {
		if p.History[id] == nil {
			p.History[id] = &paperHistory{}
		}
		return p.History[id]
	}
	rows, err := tx.QueryContext(ctx, `SELECT r.question_id,COUNT(*),SUM(r.is_correct=0)
		`+visibleObjectiveRecords+objective+` GROUP BY r.question_id`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		var h paperHistory
		if err := rows.Scan(&id, &h.Attempts, &h.Wrong); err != nil {
			return nil, err
		}
		p.History[id] = &h
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	rows, err = tx.QueryContext(ctx, `SELECT w.question_id,w.grade FROM practice_written_answer w
		JOIN practice_attempt a ON a.id=w.attempt_id WHERE a.user_id=? AND a.submitted_at IS NOT NULL AND a.result_deleted_at IS NULL`+written, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		var grade []byte
		if err := rows.Scan(&id, &grade); err != nil {
			return nil, err
		}
		_, ok, err := writtenGradeStatus(grade)
		if err != nil {
			return nil, err
		}
		h := history(id)
		h.Attempts++
		if ok == nil {
			h.Ungraded++
		} else if !*ok {
			h.Wrong++
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if !bounded {
		favorites, err := practiceFavorites(ctx, tx, owner)
		if err != nil {
			return nil, err
		}
		for _, id := range favorites {
			history(id).Favorite = true
		}
		rows, err = tx.QueryContext(ctx, "SELECT question_id FROM wrong_book WHERE user_id=?", owner)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		for rows.Next() {
			var id string
			if err := rows.Scan(&id); err != nil {
				return nil, err
			}
			history(id).Saved = true
		}
		if err := rows.Err(); err != nil {
			return nil, err
		}
		events, _, err := pendingStudyWrongs(ctx, tx, owner, false)
		if err != nil {
			return nil, err
		}
		events, err = filterStudyWrongs(ctx, tx, events, false)
		if err != nil {
			return nil, err
		}
		for _, event := range events {
			history(event.questionID).Saved = true
		}
	}
	// The newest paper also supplies the duration when a user asks to reuse it.
	rows, err = tx.QueryContext(ctx, "SELECT question_ids,time_limit_minutes FROM practice_paper WHERE user_id=? ORDER BY id DESC LIMIT 50", owner)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var raw []byte
		var ids []string
		var duration *int
		if err := rows.Scan(&raw, &duration); err != nil {
			return nil, err
		}
		if err := json.Unmarshal(raw, &ids); err != nil {
			return nil, err
		}
		if len(p.RecentPapers) == 0 {
			p.LastLimit = duration
		}
		if len(p.RecentPapers) < 10 {
			p.Recent = append(p.Recent, ids...)
		}
		p.RecentPapers = append(p.RecentPapers, ids)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	rows, err = tx.QueryContext(ctx, `SELECT d.question_id,d.subject,d.question_type,d.difficulty,t.topic FROM practice_question_detail d
		LEFT JOIN practice_question_topic t ON t.question_id=d.question_id WHERE `+catalogScope+" ORDER BY d.question_id,t.topic")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var id, subject, kind, level string
		var topic sql.NullString
		if err := rows.Scan(&id, &subject, &kind, &level, &topic); err != nil {
			return nil, err
		}
		if kind == "综合题" && exambank.WrittenPartCount(id) == 0 {
			continue
		}
		if p.Catalog[id] == nil {
			p.Catalog[id] = &profileQuestion{Subject: subject, Topics: []string{}}
			if query.IncludeAttributes {
				p.Catalog[id].Type = kind
				p.Catalog[id].Level = level
			}
		}
		if topic.Valid {
			p.Catalog[id].Topics = append(p.Catalog[id].Topics, topic.String)
		}
	}
	return p, rows.Err()
}
