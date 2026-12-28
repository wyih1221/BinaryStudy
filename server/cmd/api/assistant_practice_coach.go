package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"slices"
	"time"
)

type coachTarget struct {
	Subject   string   `json:"subject"`
	Topic     string   `json:"topic"`
	Attempted int      `json:"attempted"`
	Missed    int      `json:"missed"`
	Questions []string `json:"questions"`
}

type coachPractice struct {
	coachTarget
	PaperKey string `json:"paperKey"`
	Reviewed bool   `json:"reviewed"`
	Compared int    `json:"compared"`
	Correct  int    `json:"correct"`
}

type coachSnapshot struct {
	Latest   *coachPractice `json:"latest"`
	Target   *coachTarget   `json:"target"`
	Previous *coachPractice `json:"previous,omitempty"`
}

func handleAssistantPracticeCoach(ctx context.Context, db *sql.DB, grant *assistantNoteGrant, body io.ReadCloser) (any, error) {
	var input struct {
		Operation string `json:"operation"`
	}
	decoder := json.NewDecoder(http.MaxBytesReader(nil, body, 1024))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&input); err != nil || (input.Operation != "inspect" && input.Operation != "create") {
		return nil, diaryInputError("复练操作无效")
	}
	auditAssistantOperation(ctx, input.Operation, "inspect", "create")
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	query := "SELECT 1 FROM " + userTable + " WHERE id=? AND session_version=? AND deleted_at IS NULL"
	if input.Operation == "create" {
		if grant.readOnly {
			return nil, diaryInputError("重新生成不能创建复练")
		}
		query += " FOR UPDATE"
	}
	var authorized int
	if err = tx.QueryRowContext(ctx, query, grant.owner, grant.version).Scan(&authorized); err != nil {
		return nil, err
	}
	snapshot, err := readCoachSnapshot(ctx, tx, grant.owner)
	if err != nil {
		return nil, err
	}
	if input.Operation == "inspect" || snapshot.Target == nil {
		if event := assistantAuditFromContext(ctx); event != nil {
			if snapshot.Latest != nil {
				event.targetKey("paper", snapshot.Latest.PaperKey, "")
			}
			if input.Operation == "create" {
				event.Result = "no_change"
			}
		}
		return snapshot, nil
	}

	target := snapshot.Target
	paper, err := insertPracticePaper(ctx, tx, grant.owner, "学习教练 · 错题复练", target.Questions)
	if err != nil {
		return nil, err
	}
	if err := saveCoachBaseline(ctx, tx, paper.Key, target); err != nil {
		return nil, err
	}
	saved, err := readAssistantPaperState(ctx, tx, grant.owner, paper.Key)
	if err != nil {
		return nil, err
	}
	if saved.Paper.Title != paper.Title || !slices.Equal(saved.QuestionIDs, target.Questions) {
		return nil, errors.New("复练试卷回读不一致")
	}
	if err = tx.Commit(); err != nil {
		return nil, err
	}
	if event := assistantAuditFromContext(ctx); event != nil {
		event.targetKey("paper", paper.Key, "applied")
	}
	return coachSnapshot{
		Latest:   &coachPractice{coachTarget: *target, PaperKey: paper.Key},
		Previous: snapshot.Latest,
	}, nil
}

func saveCoachBaseline(ctx context.Context, tx *sql.Tx, key string, target *coachTarget) error {
	paperID, ok := personalPracticePaperID(key)
	if !ok {
		return fmt.Errorf("invalid coach paper key %q", key)
	}
	baseline, err := json.Marshal(target.Questions)
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO assistant_practice_coach
		(paper_id,subject,topic,baseline_question_ids,missed_count,attempted_count) VALUES (?,?,?,?,?,?)`,
		paperID, target.Subject, target.Topic, baseline, target.Missed, target.Attempted)
	return err
}

func readCoachSnapshot(ctx context.Context, tx *sql.Tx, owner int64) (coachSnapshot, error) {
	snapshot := coachSnapshot{}
	var last coachPractice
	var baseline []byte
	var paperID int64
	err := tx.QueryRowContext(ctx, `
		SELECT p.id,c.subject,c.topic,c.baseline_question_ids,c.missed_count,c.attempted_count
		FROM practice_paper p JOIN assistant_practice_coach c ON c.paper_id=p.id
		WHERE p.user_id=? ORDER BY p.id DESC LIMIT 1`, owner).
		Scan(&paperID, &last.Subject, &last.Topic, &baseline, &last.Missed, &last.Attempted)
	if err == nil {
		last.PaperKey = fmt.Sprintf("mine-%d", paperID)
		if err = json.Unmarshal(baseline, &last.Questions); err != nil {
			return snapshot, err
		}
		snapshot.Latest = &last
		var attemptID string
		err = tx.QueryRowContext(ctx, `SELECT id FROM practice_attempt
			WHERE user_id=? AND paper_key=? AND submitted_at IS NOT NULL AND result_deleted_at IS NULL
			ORDER BY submitted_at DESC,id DESC LIMIT 1`, owner, last.PaperKey).Scan(&attemptID)
		if errors.Is(err, sql.ErrNoRows) {
			return snapshot, nil
		}
		if err != nil {
			return snapshot, err
		}
		answers, err := readPracticeAnswers(ctx, tx, owner, &attemptID)
		if err != nil {
			return snapshot, err
		}
		last.Reviewed = true
		for _, id := range last.Questions {
			if answer, answered := answers[id]; answered && answer.OK != nil {
				last.Compared++
				if *answer.OK {
					last.Correct++
				}
			}
		}
	} else if !errors.Is(err, sql.ErrNoRows) {
		return snapshot, err
	}
	snapshot.Target, err = diagnoseCoachTarget(ctx, tx, owner)
	return snapshot, err
}

func diagnoseCoachTarget(ctx context.Context, tx *sql.Tx, owner int64) (*coachTarget, error) {
	// Use the same 30 local calendar days as mistake review.
	now := time.Now()
	rows, err := tx.QueryContext(ctx, `
		SELECT d.subject,t.topic,r.question_id,r.is_correct
		FROM answer_record r
		JOIN (SELECT MAX(id) AS id FROM answer_record WHERE user_id=?
			AND created_at>=? AND created_at<=? GROUP BY question_id) recent ON recent.id=r.id
		JOIN practice_question_detail d ON d.question_id=r.question_id
		JOIN practice_question_topic t ON t.question_id=d.question_id
		WHERE d.question_type<>'综合题' AND `+catalogScope+`
		ORDER BY r.id DESC,t.topic`, owner, studyDay(now).AddDate(0, 0, -29).UTC(), now.UTC())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	type topicKey struct{ subject, topic string }
	byTopic := make(map[topicKey]*coachTarget)
	var ordered []*coachTarget
	for rows.Next() {
		var key topicKey
		var id string
		var correct bool
		if err := rows.Scan(&key.subject, &key.topic, &id, &correct); err != nil {
			return nil, err
		}
		target := byTopic[key]
		if target == nil {
			target = &coachTarget{Subject: key.subject, Topic: key.topic}
			byTopic[key] = target
			ordered = append(ordered, target)
		}
		target.Attempted++
		if !correct {
			target.Missed++
			if len(target.Questions) < 6 {
				target.Questions = append(target.Questions, id)
			}
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	var best *coachTarget
	for _, target := range ordered {
		if target.Missed > 0 && (best == nil || target.Missed > best.Missed) {
			best = target
		}
	}
	return best, nil
}
