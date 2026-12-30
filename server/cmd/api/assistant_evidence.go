package main

import (
	"context"
	"database/sql"
	"strings"
	"time"
)

type studyEvidence struct {
	Date       string `json:"date"`
	NoteID     int64  `json:"noteId,omitempty"`
	Title      string `json:"title,omitempty"`
	QuestionID string `json:"questionId,omitempty"`
	Stem       string `json:"stem,omitempty"`
	RecordID   int64  `json:"recordId,omitempty"`
	Correct    *bool  `json:"correct,omitempty"`
}

// Evidence is a dated sample. Wrong-book membership is not an additional attempt.
func learningEvidence(ctx context.Context, tx *sql.Tx, owner int64, today time.Time, q learningQuery) (any, error) {
	keyword := strings.TrimSpace(q.Keyword)
	if keyword == "" {
		return nil, invalidStudy("请提供学情关键词")
	}
	end := today
	var err error
	if q.To != "" {
		end, err = time.ParseInLocation(time.DateOnly, q.To, statsLocation)
		if err != nil {
			return nil, invalidStudy("截止日期无效")
		}
	}
	start := end.AddDate(0, 0, -29)
	if q.From != "" {
		start, err = time.ParseInLocation(time.DateOnly, q.From, statsLocation)
		if err != nil || start.After(end) {
			return nil, invalidStudy("起始日期无效")
		}
	}
	from, to := start.Format(time.DateOnly), end.Format(time.DateOnly)
	result := map[string]any{"keyword": keyword, "fromDate": from, "toDate": to, "sampleLimit": 10}
	truncated := []string{}
	for _, kind := range []string{"notes", "attempts", "wrong"} {
		query := `SELECT DATE_FORMAT(entry_date,'%Y-%m-%d'),id,title
 FROM diary_entry WHERE owner_id=? AND deleted_at IS NULL AND entry_date BETWEEN ? AND ?
 AND (INSTR(title,?)>0 OR INSTR(body,?)>0 OR JSON_CONTAINS(tags,JSON_QUOTE(?)))
 ORDER BY entry_date DESC,id DESC LIMIT 11`
		args := []any{owner, from, to, keyword, keyword, keyword}
		if kind != "notes" {
			table, date, fields, order := "answer_record", "a.created_at", ",a.id,a.is_correct", "a.id"
			if kind == "wrong" {
				table, date, fields, order = "wrong_book", "COALESCE(a.event_at,a.created_at)", "", "a.question_id"
			}
			query = `SELECT DATE_FORMAT(TIMESTAMPADD(HOUR,8,` + date + `),'%Y-%m-%d'),a.question_id,LEFT(d.stem,180)` + fields +
				` FROM ` + table + ` a JOIN practice_question_detail d ON d.question_id=a.question_id
 WHERE a.user_id=? AND ` + date + `>=? AND ` + date + `<?
 AND (CONVERT(a.question_id USING utf8mb4)=? OR INSTR(d.stem,?)>0 OR INSTR(d.subject,?)>0
 OR EXISTS(SELECT 1 FROM practice_question_topic t WHERE t.question_id=a.question_id AND INSTR(t.topic,?)>0))
 ORDER BY ` + date + " DESC," + order + " DESC LIMIT 11"
			args = []any{owner, start.UTC(), end.AddDate(0, 0, 1).UTC(), keyword, keyword, keyword, keyword}
		}
		rows, e := tx.QueryContext(ctx, query, args...)
		if e != nil {
			return nil, e
		}
		items := []studyEvidence{}
		for rows.Next() {
			if len(items) == 10 {
				truncated = append(truncated, kind)
				break
			}
			var item studyEvidence
			switch kind {
			case "notes":
				e = rows.Scan(&item.Date, &item.NoteID, &item.Title)
			case "wrong":
				e = rows.Scan(&item.Date, &item.QuestionID, &item.Stem)
			case "attempts":
				e = rows.Scan(&item.Date, &item.QuestionID, &item.Stem, &item.RecordID, &item.Correct)
			}
			if e != nil {
				rows.Close()
				return nil, e
			}
			items = append(items, item)
		}
		if e = rows.Close(); e != nil {
			return nil, e
		}
		if e = rows.Err(); e != nil {
			return nil, e
		}
		result[kind] = items
	}
	result["truncated"] = truncated
	return result, nil
}
