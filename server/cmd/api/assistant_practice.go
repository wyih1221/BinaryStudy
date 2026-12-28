package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"io"
	"net/http"
	"slices"
	"strings"
	"time"

	"binarystudy/server/exambank"
)

type assistantPracticeMistake struct {
	Type          string          `json:"type"`
	LatestCorrect *bool           `json:"latestCorrect"`
	ID            string          `json:"id"`
	Subject       string          `json:"subject"`
	Topics        json.RawMessage `json:"topics"`
	Stem          string          `json:"stem"`
	Options       json.RawMessage `json:"options"`
	Chosen        string          `json:"chosen"`
	Answer        string          `json:"answer"`
	Explanation   string          `json:"explanation"`
	AnsweredAt    time.Time       `json:"answeredAt"`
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

	tx, err := db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true, Isolation: sql.LevelRepeatableRead})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	args := []any{grant.owner, end.UTC()}
	objective, written := " AND r.created_at<=?", " AND a.submitted_at<=?"
	if !start.IsZero() {
		args = append(args, start.UTC())
		objective += " AND r.created_at>=?"
		written += " AND a.submitted_at>=?"
	}
	// Keep the last mistake and the latest outcome separate, including corrections.
	mistakes := []assistantPracticeMistake{}
	err = scanPracticeRows(ctx, tx, `WITH records AS (
		SELECT r.question_id,r.chosen,r.created_at,r.is_correct,
			FIRST_VALUE(r.is_correct) OVER (PARTITION BY r.question_id ORDER BY r.created_at DESC,r.id DESC) AS latest,
			ROW_NUMBER() OVER (PARTITION BY r.question_id,r.is_correct ORDER BY r.created_at DESC,r.id DESC) AS rn
		`+visibleObjectiveRecords+objective+`)
		SELECT r.question_id,d.subject,r.chosen,r.created_at,r.latest FROM records r
		JOIN practice_question_detail d ON d.question_id=r.question_id WHERE r.is_correct=0 AND r.rn=1`, func(rows *sql.Rows) error {
		var item assistantPracticeMistake
		if err := rows.Scan(&item.ID, &item.Subject, &item.Chosen, &item.AnsweredAt, &item.LatestCorrect); err != nil {
			return err
		}
		mistakes = append(mistakes, item)
		return nil
	}, args...)
	if err != nil {
		return nil, err
	}
	latest := map[string]*bool{}
	missed := map[string]bool{}
	ungraded := 0
	err = scanPracticeRows(ctx, tx, `SELECT w.question_id,d.subject,w.grade,a.submitted_at FROM practice_written_answer w
		JOIN practice_attempt a ON a.id=w.attempt_id JOIN practice_question_detail d ON d.question_id=w.question_id
		WHERE a.user_id=? AND a.submitted_at IS NOT NULL AND a.result_deleted_at IS NULL`+written+` ORDER BY a.submitted_at DESC,a.id DESC`, func(rows *sql.Rows) error {
		var item assistantPracticeMistake
		var grade []byte
		if err := rows.Scan(&item.ID, &item.Subject, &grade, &item.AnsweredAt); err != nil {
			return err
		}
		score, ok, err := writtenGradeStatus(grade)
		if err != nil {
			return err
		}
		if _, seen := latest[item.ID]; !seen {
			latest[item.ID] = ok
		}
		if ok == nil {
			ungraded++
		} else if !*ok && !missed[item.ID] {
			item.Chosen, item.LatestCorrect = score, latest[item.ID]
			missed[item.ID] = true
			mistakes = append(mistakes, item)
		}
		return nil
	}, args...)
	if err != nil {
		return nil, err
	}
	slices.SortFunc(mistakes, func(a, b assistantPracticeMistake) int {
		if order := b.AnsweredAt.Compare(a.AnsweredAt); order != 0 {
			return order
		}
		return strings.Compare(a.ID, b.ID)
	})
	counts := map[string]int{}
	for _, item := range mistakes {
		counts[item.Subject]++
	}
	result := learningPage(mistakes, input.Page, input.Limit)
	result["distinctBySubject"], result["period"], result["limit"] = counts, input.Period, input.Limit
	result["ungradedWrittenAttempts"] = ungraded
	result["scope"] = "范围内曾答错的不同题目，每题展示最后一次答错；latestCorrect 为范围内末次作答结果，null 为未判分。综合题按未满分计错，chosen 为得分。排除已删除轮次及未交卷的交卷后判分记录。"
	items := result["items"].([]assistantPracticeMistake)
	if len(items) == 0 {
		return result, nil
	}
	byID := map[string]*assistantPracticeMistake{}
	args = nil
	for i := range items {
		byID[items[i].ID] = &items[i]
		args = append(args, items[i].ID)
	}
	err = scanPracticeRows(ctx, tx, `SELECT q.id,d.question_type,
		COALESCE((SELECT JSON_ARRAYAGG(t.topic) FROM practice_question_topic t WHERE t.question_id=q.id),JSON_ARRAY()),d.stem,d.options,q.answer,d.explanation
		FROM practice_question q JOIN practice_question_detail d ON d.question_id=q.id WHERE q.id IN (?`+strings.Repeat(",?", len(items)-1)+")", func(rows *sql.Rows) error {
		var detail assistantPracticeMistake
		if err := rows.Scan(&detail.ID, &detail.Type, &detail.Topics, &detail.Stem, &detail.Options, &detail.Answer, &detail.Explanation); err != nil {
			return err
		}
		item := byID[detail.ID]
		item.Type, item.Topics, item.Stem, item.Options, item.Answer, item.Explanation = detail.Type, detail.Topics, detail.Stem, detail.Options, detail.Answer, detail.Explanation
		if content, ok := exambank.Lookup(item.ID); ok {
			item.Stem = content.Stem
			item.Explanation = content.Explanation
			item.Options, err = json.Marshal(struct {
				Options []exambank.Option `json:"options"`
			}{Options: content.Options})
			if err != nil {
				return err
			}
		}
		return nil
	}, args...)
	return result, err
}
