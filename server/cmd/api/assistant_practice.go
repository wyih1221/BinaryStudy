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

func handleAssistantPracticeMistakes(ctx context.Context, db *sql.DB, grant *assistantNoteGrant, body io.ReadCloser, now time.Time) (any, error) {
	var input struct {
		Period string `json:"period"`
	}
	decoder := json.NewDecoder(http.MaxBytesReader(nil, body, 1024))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&input); err != nil || (input.Period != "recent" && input.Period != "today" && input.Period != "last30") {
		return nil, diaryInputError("错题查询范围无效")
	}
	auditAssistantOperation(ctx, input.Period, "recent", "today", "last30")
	if err := verifyAssistantOwner(ctx, db, grant.owner, grant.version); err != nil {
		return nil, err
	}

	filter := "user_id=? AND is_correct=0"
	args := []any{grant.owner}
	if input.Period == "today" || input.Period == "last30" {
		local := now.In(statsLocation)
		start := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, statsLocation)
		if input.Period == "last30" {
			filter += " AND created_at>=? AND created_at<=?"
			args = append(args, start.AddDate(0, 0, -29).UTC(), now.UTC())
		} else {
			filter += " AND created_at>=? AND created_at<?"
			args = append(args, start.UTC(), start.AddDate(0, 0, 1).UTC())
		}
	}
	result := map[string]any{"period": input.Period, "limit": 5}
	if input.Period == "last30" {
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
		ORDER BY r.created_at DESC,r.id DESC LIMIT 5`, args...)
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
	return result, nil
}
