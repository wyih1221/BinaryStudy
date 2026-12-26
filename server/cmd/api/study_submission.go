package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"binarystudy/server/exambank"
	"github.com/gin-gonic/gin"
)

type studyQuestionFeedback struct {
	Comment    string `json:"comment,omitempty"`
	AIScore    *int   `json:"aiScore,omitempty"`
	AIFeedback string `json:"aiFeedback,omitempty"`
	AIModel    string `json:"aiModel,omitempty"`
}

type studySubmission struct {
	ID           int64                         `json:"id"`
	PaperID      int64                         `json:"paperId"`
	UserID       int64                         `json:"userId"`
	Attempt      int                           `json:"attempt"`
	StartedAt    time.Time                     `json:"startedAt"`
	ExpiresAt    time.Time                     `json:"expiresAt"`
	SubmittedAt  *time.Time                    `json:"submittedAt,omitempty"`
	ReturnedAt   *time.Time                    `json:"returnedAt,omitempty"`
	ReturnReason string                        `json:"returnReason,omitempty"`
	Answers      map[int]string                `json:"answers"`
	Grades       map[int]int                   `json:"grades,omitempty"`
	Feedbacks    map[int]studyQuestionFeedback `json:"feedbacks,omitempty"`
	Score        *int                          `json:"score,omitempty"`
}

type studyAnswerInput struct {
	Question int
	Answer   string
}

const studySubmissionSelect = "SELECT id,paper_id,user_id,attempt_no,started_at,expires_at,submitted_at,answers,grades,feedbacks,returned_at,return_reason,score FROM study_submission"

func scanStudySubmission(row catalogScanner) (studySubmission, error) {
	var s studySubmission
	var answers, grades, feedbacks []byte
	err := row.Scan(&s.ID, &s.PaperID, &s.UserID, &s.Attempt, &s.StartedAt, &s.ExpiresAt, &s.SubmittedAt, &answers, &grades, &feedbacks, &s.ReturnedAt, &s.ReturnReason, &s.Score)
	if err != nil {
		return s, err
	}
	if err = json.Unmarshal(answers, &s.Answers); err != nil {
		return s, err
	}
	if len(grades) > 0 {
		if err = json.Unmarshal(grades, &s.Grades); err != nil {
			return s, err
		}
	}
	if len(feedbacks) > 0 {
		if err = json.Unmarshal(feedbacks, &s.Feedbacks); err != nil {
			return s, err
		}
	}
	s.StartedAt = s.StartedAt.UTC()
	s.ExpiresAt = s.ExpiresAt.UTC()
	if s.SubmittedAt != nil {
		at := s.SubmittedAt.UTC()
		s.SubmittedAt = &at
	}
	if s.ReturnedAt != nil {
		at := s.ReturnedAt.UTC()
		s.ReturnedAt = &at
	}
	return s, nil
}

func findStudySubmission(ctx context.Context, tx *sql.Tx, id int64, lock bool) (studySubmission, error) {
	query := studySubmissionSelect + " WHERE id=?"
	if lock {
		query += " FOR UPDATE"
	}
	return scanStudySubmission(tx.QueryRowContext(ctx, query, id))
}

func startStudySubmission(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	paperID, err := studyID(c, "paperID")
	if err != nil {
		return nil, err
	}
	paper, role, err := paperAccess(c, ctx, tx, userID, paperID, false)
	if err != nil {
		return nil, err
	}
	if role != "member" {
		return nil, forbiddenStudy()
	}
	now := time.Now().UTC().Truncate(time.Millisecond)
	previous, err := scanStudySubmission(tx.QueryRowContext(ctx, studySubmissionSelect+" WHERE paper_id=? AND user_id=? ORDER BY attempt_no DESC LIMIT 1 FOR UPDATE", paperID, userID))
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	if err == nil && previous.SubmittedAt == nil {
		if now.Before(previous.ExpiresAt) {
			return submissionView(previous, paper, false, now), nil
		}
		if err = finishStudySubmission(ctx, tx, paper, &previous, now); err != nil {
			return nil, err
		}
		return submissionView(previous, paper, false, now), nil
	}
	var countedAttempts int
	if err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM study_submission WHERE paper_id=? AND user_id=? AND returned_at IS NULL", paperID, userID).Scan(&countedAttempts); err != nil {
		return nil, err
	}
	hasReturned := previous.ReturnedAt != nil
	if (!now.Before(paper.DueAt) && !hasReturned) || countedAttempts >= paper.AttemptLimit {
		return nil, conflictStudy("已到截止时间或已用完提交次数")
	}
	expires := paper.DueAt
	if !expires.After(now) {
		expires = now.Add(7 * 24 * time.Hour)
	}
	if paper.Kind == "exam" {
		limit := now.Add(time.Duration(paper.DurationMinutes) * time.Minute)
		if limit.Before(expires) {
			expires = limit
		}
	}
	result, err := tx.ExecContext(ctx, "INSERT INTO study_submission (paper_id,user_id,attempt_no,started_at,expires_at,answers) VALUES (?,?,?,?,?,JSON_OBJECT())",
		paperID, userID, previous.Attempt+1, now, expires)
	if err != nil {
		return nil, err
	}
	id, err := result.LastInsertId()
	if err != nil {
		return nil, err
	}
	s, err := findStudySubmission(ctx, tx, id, false)
	if err != nil {
		return nil, err
	}
	return submissionView(s, paper, false, now), nil
}

func submissionAccess(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64, manage bool) (studySubmission, studyPaper, bool, error) {
	id, err := studyID(c, "submissionID")
	if err != nil {
		return studySubmission{}, studyPaper{}, false, err
	}
	s, err := findStudySubmission(ctx, tx, id, false)
	if err != nil {
		return s, studyPaper{}, false, err
	}
	paper, role, err := paperAccess(c, ctx, tx, userID, s.PaperID, manage)
	if err != nil {
		return s, paper, false, err
	}
	admin := managesClass(role)
	if s.UserID != userID && (!admin || (!manage && c.Request.Method != "GET")) {
		return s, paper, admin, sql.ErrNoRows
	}
	if c.Request.Method != "GET" {
		s, err = findStudySubmission(ctx, tx, id, true)
	}
	if err == nil && manage && s.ReturnedAt != nil {
		return s, paper, admin, conflictStudy("这份答卷已打回，不能再修改")
	}
	return s, paper, admin, err
}

func readStudySubmission(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	s, paper, admin, err := submissionAccess(c, ctx, tx, userID, false)
	if err != nil {
		return nil, err
	}
	now := time.Now().UTC()
	if s.SubmittedAt == nil && !now.Before(s.ExpiresAt) {
		if err = lockStudyClass(ctx, tx, *paper.ClassID); err != nil {
			return nil, err
		}
		role, err := studyRole(ctx, tx, *paper.ClassID, userID, true)
		if err != nil {
			return nil, err
		}
		admin = managesClass(role)
		if role == "" || (s.UserID != userID && !admin) {
			return nil, forbiddenStudy()
		}
		s, err = findStudySubmission(ctx, tx, s.ID, true)
		if err != nil {
			return nil, err
		}
		if s.SubmittedAt == nil && !now.Before(s.ExpiresAt) {
			if err = finishStudySubmission(ctx, tx, paper, &s, now); err != nil {
				return nil, err
			}
		}
	}
	if s.UserID != userID && s.SubmittedAt == nil {
		return nil, sql.ErrNoRows
	}
	return submissionView(s, paper, admin, now), nil
}

func saveStudyAnswer(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	s, paper, _, err := submissionAccess(c, ctx, tx, userID, false)
	if err != nil {
		return nil, err
	}
	if s.SubmittedAt != nil || !time.Now().Before(s.ExpiresAt) {
		return nil, conflictStudy("本次作答已结束")
	}
	var in struct {
		studyAnswerInput
		Base []string
	}
	if err = readStudyJSON(c, &in, false); err != nil {
		return nil, err
	}
	if s.SubmittedAt != nil || !time.Now().Before(s.ExpiresAt) {
		return nil, conflictStudy("本次作答已结束")
	}
	current := s.Answers[in.Question]
	if (len(in.Base) != 1 || current != in.Base[0]) && current != strings.TrimSpace(in.Answer) {
		return nil, answerConflict{current}
	}
	err = writeStudyAnswer(ctx, tx, paper, &s, in.studyAnswerInput)
	return submissionView(s, paper, false, time.Now()), err
}

func writeStudyAnswer(ctx context.Context, tx *sql.Tx, paper studyPaper, s *studySubmission, in studyAnswerInput) error {
	if in.Question < 1 || in.Question > len(paper.Questions) {
		return invalidStudy("题号无效")
	}
	answer := strings.TrimSpace(in.Answer)
	q := paper.Questions[in.Question-1]
	if answer != "" {
		switch q.Type {
		case "choice":
			valid := false
			for _, opt := range q.Options {
				valid = valid || answer == opt.Key
			}
			if !valid {
				return invalidStudy("选项无效")
			}
		case "judge":
			if answer != "true" && answer != "false" {
				return invalidStudy("判断题答案无效")
			}
		case "comprehensive":
			if utf8.RuneCountInString(answer) > 8000 {
				return invalidStudy("答案不得超过 8000 字")
			}
		}
	}
	if answer == "" {
		delete(s.Answers, in.Question)
	} else {
		s.Answers[in.Question] = answer
	}
	raw, err := json.Marshal(s.Answers)
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, "UPDATE study_submission SET answers=? WHERE id=?", raw, s.ID)
	return err
}

func submitStudyAnswers(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	s, paper, _, err := submissionAccess(c, ctx, tx, userID, false)
	if err != nil {
		return nil, err
	}
	now := time.Now().UTC()
	if s.SubmittedAt == nil {
		if err = finishStudySubmission(ctx, tx, paper, &s, now); err != nil {
			return nil, err
		}
	}
	return submissionView(s, paper, false, now), nil
}

// A closed browser cannot send a final request. Settle saved work before reporting who submitted.
func settleExpiredSubmissions(ctx context.Context, tx *sql.Tx, paper studyPaper, student *int64) error {
	now := time.Now().UTC()
	query := studySubmissionSelect + " WHERE paper_id=? AND submitted_at IS NULL AND expires_at<=?"
	args := []any{paper.ID, now}
	if student != nil {
		query += " AND user_id=?"
		args = append(args, *student)
	}
	var expired []*studySubmission
	err := scanPracticeRows(ctx, tx, query+" ORDER BY id FOR UPDATE", func(row *sql.Rows) error {
		s, err := scanStudySubmission(row)
		if err != nil {
			return err
		}
		expired = append(expired, &s)
		return nil
	}, args...)
	if err != nil {
		return err
	}
	return finishStudyBatch(ctx, tx, paper, expired, now)
}

func finishStudySubmission(ctx context.Context, tx *sql.Tx, paper studyPaper, s *studySubmission, now time.Time) error {
	return finishStudyBatch(ctx, tx, paper, []*studySubmission{s}, now)
}

func finishStudyBatch(ctx context.Context, tx *sql.Tx, paper studyPaper, submissions []*studySubmission, now time.Time) error {
	if len(submissions) == 0 {
		return nil
	}
	disabled := map[int64]bool{}
	if !paper.TotalOnly {
		ids := make([]any, len(submissions))
		for i, s := range submissions {
			ids[i] = s.UserID
		}
		query := "SELECT user_id FROM user_setting WHERE wrongbook_auto=0 AND user_id IN (" + strings.TrimSuffix(strings.Repeat("?,", len(ids)), ",") + ")"
		err := scanPracticeRows(ctx, tx, query, func(rows *sql.Rows) error {
			var id int64
			if err := rows.Scan(&id); err != nil {
				return err
			}
			disabled[id] = true
			return nil
		}, ids...)
		if err != nil {
			return err
		}
	}
	var events []wrongBookEvent
	for _, s := range submissions {
		if err := scoreStudySubmission(ctx, tx, paper, s, now); err != nil {
			return err
		}
		if paper.TotalOnly || disabled[s.UserID] {
			continue
		}
		if !paper.scoresReleased(now) {
			if _, err := tx.ExecContext(ctx, "UPDATE study_submission SET wrong_book_pending=1 WHERE id=?", s.ID); err != nil {
				return err
			}
			continue
		}
		events = appendSubmissionWrongs(events, paper, s)
		for len(events) >= wrongBatchSize {
			if err := writeStudyWrongs(ctx, tx, events[:wrongBatchSize]); err != nil {
				return err
			}
			events = events[wrongBatchSize:]
		}
	}
	return writeStudyWrongs(ctx, tx, events)
}

func scoreStudySubmission(ctx context.Context, tx *sql.Tx, paper studyPaper, s *studySubmission, now time.Time) error {
	submitted := now.UTC().Truncate(time.Millisecond)
	if s.ExpiresAt.Before(submitted) {
		submitted = s.ExpiresAt
	}
	s.SubmittedAt = &submitted
	s.Grades = map[int]int{}
	for index, q := range paper.Questions {
		number := index + 1
		answer := s.Answers[number]
		switch {
		case answer == "":
			s.Grades[number] = 0
		case q.Type == "comprehensive":
			continue
		case answer == q.Answer:
			s.Grades[number] = q.Points
		default:
			s.Grades[number] = 0
		}
	}
	return writeStudyGrades(ctx, tx, paper, s)
}

func (paper studyPaper) scoresReleased(now time.Time) bool {
	return paper.ReleaseMode == "immediate" || !now.Before(paper.DueAt)
}

const wrongBatchSize = 500

// Only automatic imports respect a later correction or removal. A student can
// still explicitly re-add the question from a released submission.
func filterStudyWrongs(ctx context.Context, tx *sql.Tx, events []wrongBookEvent, lock bool) ([]wrongBookEvent, error) {
	type key struct {
		user     int64
		question string
	}
	kept := events[:0]
	for len(events) > 0 {
		batch := events[:min(len(events), wrongBatchSize)]
		events = events[len(batch):]
		args := make([]any, 0, 2*len(batch))
		for _, event := range batch {
			args = append(args, event.userID, event.questionID)
		}
		query := "SELECT user_id,question_id,cleared_at FROM wrong_book_clear WHERE (user_id,question_id) IN (" + strings.TrimSuffix(strings.Repeat("(?,?),", len(batch)), ",") + ")"
		if lock {
			query += " FOR SHARE"
		}
		cleared := make(map[key]time.Time)
		err := scanPracticeRows(ctx, tx, query, func(rows *sql.Rows) error {
			var k key
			var at time.Time
			if err := rows.Scan(&k.user, &k.question, &at); err != nil {
				return err
			}
			cleared[k] = utcWall(at)
			return nil
		}, args...)
		if err != nil {
			return nil, err
		}
		for _, event := range batch {
			if event.at.After(cleared[key{event.userID, event.questionID}]) {
				kept = append(kept, event)
			}
		}
	}
	return kept, nil
}

func writeStudyWrongs(ctx context.Context, tx *sql.Tx, events []wrongBookEvent) error {
	events, err := filterStudyWrongs(ctx, tx, events, true)
	if err != nil {
		return err
	}
	for len(events) > 0 {
		n := min(wrongBatchSize, len(events))
		if _, err := writeWrongEvents(ctx, tx, events[:n]); err != nil {
			return err
		}
		events = events[n:]
	}
	return nil
}

func pendingStudyWrongs(ctx context.Context, tx *sql.Tx, owner int64, lock bool) ([]wrongBookEvent, []int64, error) {
	query := `SELECT s.id,s.answers,s.submitted_at,p.id,p.title,p.questions FROM study_submission s
        JOIN study_paper p ON p.id=s.paper_id
        WHERE s.user_id=? AND s.wrong_book_pending=1 AND s.returned_at IS NULL
        AND p.total_only=0 AND (p.release_mode='immediate' OR p.due_at<=UTC_TIMESTAMP(3))
        ORDER BY s.submitted_at,s.id`
	if lock {
		query += " FOR UPDATE"
	}
	var events []wrongBookEvent
	var ids []int64
	err := scanPracticeRows(ctx, tx, query, func(rows *sql.Rows) error {
		submission := studySubmission{UserID: owner}
		var paper studyPaper
		var answers, questions []byte
		if err := rows.Scan(&submission.ID, &answers, &submission.SubmittedAt, &paper.ID, &paper.Title, &questions); err != nil {
			return err
		}
		if err := json.Unmarshal(answers, &submission.Answers); err != nil {
			return err
		}
		if err := json.Unmarshal(questions, &paper.Questions); err != nil {
			return err
		}
		events = appendSubmissionWrongs(events, paper, &submission)
		ids = append(ids, submission.ID)
		return nil
	}, owner)
	return events, ids, err
}

func releaseStudyWrongBook(ctx context.Context, tx *sql.Tx, owner int64) error {
	events, ids, err := pendingStudyWrongs(ctx, tx, owner, true)
	if err != nil {
		return err
	}
	if err := writeStudyWrongs(ctx, tx, events); err != nil {
		return err
	}
	for len(ids) > 0 {
		n := min(len(ids), wrongBatchSize)
		args := []any{owner}
		for _, id := range ids[:n] {
			args = append(args, id)
		}
		if _, err := tx.ExecContext(ctx, "UPDATE study_submission SET wrong_book_pending=0 WHERE user_id=? AND id IN ("+strings.Repeat("?,", n-1)+"?)", args...); err != nil {
			return err
		}
		ids = ids[n:]
	}
	return nil
}

func appendSubmissionWrongs(events []wrongBookEvent, paper studyPaper, s *studySubmission) []wrongBookEvent {
	source := practiceWrongSource{Key: fmt.Sprintf("class:%d", paper.ID), Title: paper.Title}
	for index, q := range paper.Questions {
		if q.OfficialID == "" || q.Type != "choice" {
			continue
		}
		number := index + 1
		chosen := strings.TrimSpace(s.Answers[number])
		if chosen == "" || chosen == q.Answer || len(chosen) > 1 {
			continue
		}
		events = append(events, wrongBookEvent{s.UserID, q.OfficialID, chosen, *s.SubmittedAt, source})
	}
	return events
}

func syncReleasedWrongBook(ctx context.Context, tx *sql.Tx, paper studyPaper, s *studySubmission) (gin.H, error) {
	// Manual sync reports changed questions, whereas MySQL counts updated rows twice.
	events := appendSubmissionWrongs(nil, paper, s)
	added := 0
	for _, event := range events {
		res, err := writeWrongEvents(ctx, tx, []wrongBookEvent{event})
		if err != nil {
			return nil, err
		}
		n, err := res.RowsAffected()
		if err != nil {
			return nil, err
		}
		if n > 0 {
			added++
		}
	}
	if _, err := tx.ExecContext(ctx, "UPDATE study_submission SET wrong_book_pending=0 WHERE id=?", s.ID); err != nil {
		return nil, err
	}
	return gin.H{"eligible": len(events), "added": added}, nil
}

func syncSubmissionWrongBook(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	s, paper, _, err := submissionAccess(c, ctx, tx, userID, false)
	if err != nil {
		return nil, err
	}
	if s.UserID != userID {
		return nil, forbiddenStudy()
	}
	if s.SubmittedAt == nil {
		return nil, conflictStudy("交卷后才能同步错题本")
	}
	if s.ReturnedAt != nil || paper.TotalOnly || !paper.scoresReleased(time.Now()) {
		return nil, conflictStudy("当前答卷不支持同步逐题结果")
	}
	return syncReleasedWrongBook(ctx, tx, paper, &s)
}

func writeStudyGrades(ctx context.Context, tx *sql.Tx, paper studyPaper, s *studySubmission) error {
	if len(s.Grades) == len(paper.Questions) {
		total := 0
		for _, grade := range s.Grades {
			total += grade
		}
		s.Score = &total
	}
	raw, err := json.Marshal(s.Grades)
	if err != nil {
		return err
	}
	var fbRaw any
	if len(s.Feedbacks) > 0 {
		encoded, err := json.Marshal(s.Feedbacks)
		if err != nil {
			return err
		}
		fbRaw = encoded
	}
	_, err = tx.ExecContext(ctx, "UPDATE study_submission SET submitted_at=?,grades=?,feedbacks=?,score=? WHERE id=?", s.SubmittedAt, raw, fbRaw, s.Score, s.ID)
	return err
}

func gradeStudyAnswers(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	s, paper, _, err := submissionAccess(c, ctx, tx, userID, true)
	if err != nil {
		return nil, err
	}
	now := time.Now().UTC()
	if s.SubmittedAt == nil {
		if now.Before(s.ExpiresAt) {
			return nil, conflictStudy("学生尚未交卷，不能提前评分")
		}
		if err = finishStudySubmission(ctx, tx, paper, &s, now); err != nil {
			return nil, err
		}
	}
	var in struct {
		Grades   map[int]int
		Comments map[int]string
	}
	if err = readStudyJSON(c, &in, false); err != nil {
		return nil, err
	}
	if len(in.Grades) == 0 && len(in.Comments) == 0 {
		return nil, invalidStudy("请填写至少一道题的分数或评语")
	}
	for number, grade := range in.Grades {
		if number < 1 || number > len(paper.Questions) {
			return nil, invalidStudy("评分题号无效")
		}
		q := paper.Questions[number-1]
		if q.Type != "comprehensive" || s.Answers[number] == "" || grade < 0 || grade > q.Points {
			return nil, invalidStudy("只能批改已作答的综合题，分数须在题目分值内")
		}
		if s.Grades == nil {
			s.Grades = map[int]int{}
		}
		s.Grades[number] = grade
	}
	if len(in.Comments) > 0 {
		if s.Feedbacks == nil {
			s.Feedbacks = map[int]studyQuestionFeedback{}
		}
		for number, comment := range in.Comments {
			if number < 1 || number > len(paper.Questions) {
				return nil, invalidStudy("评语题号无效")
			}
			trimmed := strings.TrimSpace(comment)
			if utf8.RuneCountInString(trimmed) > 1000 {
				return nil, invalidStudy("评语最多 1000 字")
			}
			fb := s.Feedbacks[number]
			fb.Comment = trimmed
			s.Feedbacks[number] = fb
		}
	}
	if err = writeStudyGrades(ctx, tx, paper, &s); err != nil {
		return nil, err
	}
	return submissionView(s, paper, true, now), nil
}

func returnStudySubmission(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	s, paper, _, err := submissionAccess(c, ctx, tx, userID, true)
	if err != nil {
		return nil, err
	}
	if s.SubmittedAt == nil {
		return nil, conflictStudy("只能打回已提交的答卷")
	}
	var in struct{ Reason string }
	if err = readStudyJSON(c, &in, true); err != nil {
		return nil, err
	}
	reason := strings.TrimSpace(in.Reason)
	if utf8.RuneCountInString(reason) > 300 {
		return nil, invalidStudy("打回原因最多 300 字")
	}
	now := time.Now().UTC().Truncate(time.Millisecond)
	s.ReturnedAt = &now
	s.ReturnReason = reason
	_, err = tx.ExecContext(ctx, "UPDATE study_submission SET returned_at=?,return_reason=?,wrong_book_pending=0 WHERE id=?", now, reason, s.ID)
	if err != nil {
		return nil, err
	}
	return submissionView(s, paper, true, now), nil
}

func studySubmissionAIGradeEndpoint(db *sql.DB, secret, key []byte, enabled bool) gin.HandlerFunc {
	client := &http.Client{Timeout: 95 * time.Second}
	return func(c *gin.Context) {
		actor, version, ok := authenticate(c, secret)
		if !ok {
			unauthorized(c)
			return
		}
		var in struct{ Question int }
		if err := readStudyJSON(c, &in, false); err != nil {
			writeStudyError(c, err)
			return
		}
		ctx, cancel := context.WithTimeout(context.WithoutCancel(c.Request.Context()), 100*time.Second)
		defer cancel()

		loadTarget := func(tx *sql.Tx) (studySubmission, studyPaper, bool) {
			if err := checkAccountSession(ctx, tx, actor, version); err != nil {
				if errors.Is(err, sql.ErrNoRows) {
					unauthorized(c)
				} else {
					writeStudyError(c, err)
				}
				return studySubmission{}, studyPaper{}, false
			}
			s, paper, _, err := submissionAccess(c, ctx, tx, actor, true)
			if err != nil {
				writeStudyError(c, err)
				return s, paper, false
			}
			if s.SubmittedAt == nil {
				writeStudyError(c, conflictStudy("只能对已提交的答卷使用 AI 判分"))
				return s, paper, false
			}
			return s, paper, true
		}
		tx, err := db.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
		if err != nil {
			writeStudyError(c, err)
			return
		}
		defer tx.Rollback()
		s, paper, ok := loadTarget(tx)
		if !ok {
			return
		}
		if in.Question < 1 || in.Question > len(paper.Questions) {
			writeStudyError(c, invalidStudy("题号无效"))
			return
		}
		q := paper.Questions[in.Question-1]
		studentAnswer := strings.TrimSpace(s.Answers[in.Question])
		if q.Type != "comprehensive" || studentAnswer == "" {
			writeStudyError(c, invalidStudy("只能对已作答的综合题使用 AI 判分"))
			return
		}
		var selected string
		if err = tx.QueryRowContext(ctx, "SELECT COALESCE(practice_grading_model,'') FROM user_setting WHERE user_id=?", actor).Scan(&selected); err != nil && !errors.Is(err, sql.ErrNoRows) {
			writeStudyError(c, err)
			return
		}
		if err = tx.Commit(); err != nil {
			writeStudyError(c, err)
			return
		}

		if selected == "" {
			writeStudyError(c, invalidStudy("请先在设置中选择默认 AI 判题模型"))
			return
		}
		model, ok := resolveUserAIModel(c, ctx, db, key, actor, selected, enabled)
		if !ok {
			return
		}
		ref := strings.TrimSpace(q.ReferenceAnswer)
		if q.Analysis != "" {
			if ref != "" {
				ref += "\n\n解析：\n"
			}
			ref += q.Analysis
		}
		criteria := "请对照参考答案与评分要点给出得分和简洁评语。"
		if len(q.ScorePoints) > 0 {
			criteria = strings.Join(q.ScorePoints, "；")
		}
		eq := exambank.Question{Stem: q.Stem, Explanation: ref}
		rubric := []writtenRubricPart{{MaxScore: q.Points, Criteria: criteria}}
		grade, err := requestWrittenGrade(ctx, client, model, eq, []string{studentAnswer}, rubric)
		if err != nil {
			c.JSON(http.StatusBadGateway, response{Code: 50202, Message: err.Error()})
			return
		}
		part := grade.Parts[0]

		tx2, err := db.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
		if err != nil {
			writeStudyError(c, err)
			return
		}
		defer tx2.Rollback()
		// The teacher's role or the submission can change while the model is running.
		s, paper, ok = loadTarget(tx2)
		if !ok {
			return
		}
		if s.Feedbacks == nil {
			s.Feedbacks = map[int]studyQuestionFeedback{}
		}
		fb := s.Feedbacks[in.Question]
		fb.AIScore = part.Score
		fb.AIFeedback = part.Feedback
		fb.AIModel = grade.Model
		s.Feedbacks[in.Question] = fb
		encoded, err := json.Marshal(s.Feedbacks)
		if err != nil {
			writeStudyError(c, err)
			return
		}
		if _, err = tx2.ExecContext(ctx, "UPDATE study_submission SET feedbacks=? WHERE id=?", encoded, s.ID); err != nil {
			writeStudyError(c, err)
			return
		}
		if err = tx2.Commit(); err != nil {
			writeStudyError(c, err)
			return
		}
		c.JSON(http.StatusOK, response{Data: submissionView(s, paper, true, time.Now().UTC())})
	}
}

func submissionView(s studySubmission, paper studyPaper, admin bool, now time.Time) gin.H {
	visible := s.SubmittedAt != nil && (admin || paper.scoresReleased(now))
	state := "in_progress"
	if s.ReturnedAt != nil {
		state = "returned"
	} else if s.SubmittedAt != nil {
		state = "submitted"
	}
	if s.ReturnedAt == nil && visible && s.Score != nil {
		state = "graded"
	}
	scorePoints := paper.TotalPoints
	result := gin.H{
		"id":           s.ID,
		"paperId":      s.PaperID,
		"userId":       s.UserID,
		"attempt":      s.Attempt,
		"status":       state,
		"startedAt":    s.StartedAt,
		"expiresAt":    s.ExpiresAt,
		"submittedAt":  s.SubmittedAt,
		"returnedAt":   s.ReturnedAt,
		"returnReason": s.ReturnReason,
		"answers":      s.Answers,
		"totalPoints":  scorePoints,
	}
	if visible {
		result["score"] = s.Score
		if admin || !paper.TotalOnly {
			result["grades"] = s.Grades
			feedbacks := s.Feedbacks
			if !admin {
				feedbacks = make(map[int]studyQuestionFeedback)
				for number, feedback := range s.Feedbacks {
					if feedback.Comment != "" {
						feedbacks[number] = studyQuestionFeedback{Comment: feedback.Comment}
					}
				}
			}
			if len(feedbacks) > 0 {
				result["feedbacks"] = feedbacks
			}
			if admin || paper.ShowAnalysis {
				analysis := map[int]gin.H{}
				for index, q := range paper.Questions {
					analysis[index+1] = gin.H{"answer": q.Answer, "analysis": q.Analysis, "referenceAnswer": q.ReferenceAnswer, "scorePoints": q.ScorePoints}
				}
				result["analysis"] = analysis
			}
		}
	}
	return result
}

func listStudySubmissions(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	id, err := studyID(c, "paperID")
	if err != nil {
		return nil, err
	}
	paper, _, err := paperAccess(c, ctx, tx, userID, id, true)
	if err != nil {
		return nil, err
	}
	page, err := studyPage(c)
	if err != nil {
		return nil, err
	}
	if err := settleExpiredSubmissions(ctx, tx, paper, nil); err != nil {
		return nil, err
	}
	export := c.Query("export") == "all"
	query := "SELECT s.id,s.user_id,u.username,s.attempt_no,s.started_at,s.expires_at,s.submitted_at,s.returned_at,s.return_reason,s.score FROM study_submission s JOIN " + userTable + " u ON u.id=s.user_id WHERE s.paper_id=? ORDER BY s.id DESC"
	args := []any{id}
	if !export {
		query += " LIMIT 21 OFFSET ?"
		args = append(args, (page-1)*20)
	}
	rows, err := tx.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []gin.H{}
	now := time.Now()
	for rows.Next() {
		var s studySubmission
		var username string
		if err = rows.Scan(&s.ID, &s.UserID, &username, &s.Attempt, &s.StartedAt, &s.ExpiresAt, &s.SubmittedAt, &s.ReturnedAt, &s.ReturnReason, &s.Score); err != nil {
			return nil, err
		}
		status := "in_progress"
		switch {
		case s.ReturnedAt != nil:
			status = "returned"
		case s.Score != nil:
			status = "graded"
		case s.SubmittedAt != nil:
			status = "submitted"
		case !now.Before(s.ExpiresAt):
			status = "expired"
		}
		items = append(items, gin.H{"id": s.ID, "userId": s.UserID, "username": username, "attempt": s.Attempt, "status": status, "score": s.Score, "submittedAt": s.SubmittedAt, "returnedAt": s.ReturnedAt, "returnReason": s.ReturnReason})
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	count := len(items)
	if !export && count > 20 {
		return gin.H{"items": items[:20], "hasMore": true}, nil
	}
	return gin.H{"items": items, "hasMore": false}, nil
}

func listMyStudySubmissions(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	id, err := studyID(c, "paperID")
	if err != nil {
		return nil, err
	}
	paper, _, err := paperAccess(c, ctx, tx, userID, id, false)
	if err != nil {
		return nil, err
	}
	if err := settleExpiredSubmissions(ctx, tx, paper, &userID); err != nil {
		return nil, err
	}
	rows, err := tx.QueryContext(ctx, "SELECT id,attempt_no,expires_at,submitted_at,returned_at,return_reason FROM study_submission WHERE paper_id=? AND user_id=? ORDER BY attempt_no DESC", id, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []gin.H{}
	for rows.Next() {
		var id int64
		var attempt int
		var expiry time.Time
		var submitted, returned *time.Time
		var returnReason string
		if err = rows.Scan(&id, &attempt, &expiry, &submitted, &returned, &returnReason); err != nil {
			return nil, err
		}
		item := gin.H{"id": id, "attempt": attempt, "expiresAt": expiry.UTC(), "submittedAt": submitted, "returnReason": returnReason}
		if returned != nil {
			item["returnedAt"] = returned.UTC()
		}
		items = append(items, item)
	}
	return items, rows.Err()
}
