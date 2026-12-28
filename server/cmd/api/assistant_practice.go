package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"io"
	"net/http"
	"time"

	"binarystudy/server/exambank"
)

type assistantPracticeMistake struct {
	ID          string          `json:"id"`
	Subject     string          `json:"subject"`
	Topics      json.RawMessage `json:"topics"`
	Stem        string          `json:"stem"`
	Options     json.RawMessage `json:"options"`
	Chosen      string          `json:"chosen"`
	Answer      string          `json:"answer"`
	Explanation string          `json:"explanation"`
	AnsweredAt  time.Time       `json:"answeredAt"`
}

type mistakeQuery struct {
	Period string `json:"period"`
	From   string `json:"from_date"`
	To     string `json:"to_date"`
	Page   int    `json:"page"`
	Limit  int    `json:"limit"`
}

func studyDay(now time.Time) time.Time {
	local := now.In(statsLocation)
	return time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, statsLocation)
}

func (q mistakeQuery) bounds(now time.Time) (time.Time, time.Time, error) {
	invalid := diaryInputError("错题查询范围无效")
	if q.Period != "range" && (q.From != "" || q.To != "") {
		return time.Time{}, time.Time{}, invalid
	}
	today := studyDay(now)
	switch q.Period {
	case "recent":
		return time.Time{}, now, nil
	case "today":
		return today, now, nil
	case "last30":
		return today.AddDate(0, 0, -29), now, nil
	case "range":
		start, e1 := time.ParseInLocation(time.DateOnly, q.From, statsLocation)
		end, e2 := time.ParseInLocation(time.DateOnly, q.To, statsLocation)
		if e1 == nil && e2 == nil && !end.Before(start) {
			end = end.AddDate(0, 0, 1).Add(-time.Millisecond)
			if end.After(now) {
				end = now
			}
			return start, end, nil
		}
	}
	return time.Time{}, time.Time{}, invalid
}

func handleAssistantPracticeMistakes(ctx context.Context, db *sql.DB, grant *assistantNoteGrant, body io.ReadCloser, now time.Time) (any, error) {
	input := mistakeQuery{Page: 1, Limit: 5}
	decoder := json.NewDecoder(http.MaxBytesReader(nil, body, 1024))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&input); err != nil || input.Page < 1 || input.Page > 100000 || input.Limit < 1 || input.Limit > 20 {
		return nil, diaryInputError("错题查询参数无效")
	}
	start, end, err := input.bounds(now)
	if err != nil {
		return nil, err
	}
	auditAssistantOperation(ctx, input.Period, "recent", "today", "last30", "range")
	if err := verifyAssistantOwner(ctx, db, grant.owner, grant.version); err != nil {
		return nil, err
	}

	filter := "user_id=? AND is_correct=0"
	args := []any{grant.owner}
	if !start.IsZero() {
		filter += " AND created_at>=?"
		args = append(args, start.UTC())
	}
	filter += " AND created_at<=?"
	args = append(args, end.UTC())
	offset := (input.Page - 1) * input.Limit
	result := map[string]any{"period": input.Period, "limit": input.Limit, "page": input.Page}
	total := 0
	{
		rows, err := db.QueryContext(ctx, `SELECT d.subject,COUNT(DISTINCT r.question_id)
			FROM answer_record r JOIN practice_question_detail d ON d.question_id=r.question_id
			WHERE `+filter+` GROUP BY d.subject`, args...)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		counts := map[string]int{}
		for rows.Next() {
			var subject string
			var count int
			if err := rows.Scan(&subject, &count); err != nil {
				return nil, err
			}
			counts[subject] = count
			total += count
		}
		if err := rows.Err(); err != nil {
			return nil, err
		}
		result["distinctBySubject"] = counts
	}
	rows, err := db.QueryContext(ctx, `
		SELECT r.question_id,d.subject,
		COALESCE((SELECT JSON_ARRAYAGG(t.topic) FROM practice_question_topic t WHERE t.question_id=r.question_id),JSON_ARRAY()),d.stem,d.options,r.chosen,q.answer,d.explanation,r.created_at
		FROM answer_record r
		JOIN (SELECT MAX(id) AS id FROM answer_record WHERE `+filter+` GROUP BY question_id) latest ON latest.id=r.id
		JOIN practice_question q ON q.id=r.question_id
		JOIN practice_question_detail d ON d.question_id=q.id
		ORDER BY r.created_at DESC,r.id DESC LIMIT ? OFFSET ?`, append(args, input.Limit, offset)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := []assistantPracticeMistake{}
	for rows.Next() {
		var item assistantPracticeMistake
		if err := rows.Scan(&item.ID, &item.Subject, &item.Topics, &item.Stem, &item.Options, &item.Chosen, &item.Answer, &item.Explanation, &item.AnsweredAt); err != nil {
			return nil, err
		}
		if content, ok := exambank.Lookup(item.ID); ok {
			item.Stem = content.Stem
			item.Explanation = content.Explanation
			item.Options, err = json.Marshal(struct {
				Options []exambank.Option `json:"options"`
			}{Options: content.Options})
			if err != nil {
				return nil, err
			}
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	result["items"] = items
	result["total"] = total
	result["hasMore"] = offset+len(items) < total
	return result, nil
}
