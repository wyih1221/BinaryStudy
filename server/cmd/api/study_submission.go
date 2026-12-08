package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
)

type studySubmission struct {
	ID          int64          `json:"id"`
	PaperID     int64          `json:"paperId"`
	UserID      int64          `json:"userId"`
	Attempt     int            `json:"attempt"`
	StartedAt   time.Time      `json:"startedAt"`
	ExpiresAt   time.Time      `json:"expiresAt"`
	SubmittedAt *time.Time     `json:"submittedAt,omitempty"`
	Answers     map[int]string `json:"answers"`
	Grades      map[int]int    `json:"grades,omitempty"`
	Score       *int           `json:"score,omitempty"`
}

type studyAnswerInput struct {
	Question int
	Answer   string
}

const studySubmissionSelect = "SELECT id,paper_id,user_id,attempt_no,started_at,expires_at,submitted_at,answers,grades,score FROM study_submission"

func scanStudySubmission(row catalogScanner) (studySubmission, error) {
	var s studySubmission
	var answers, grades []byte
	err := row.Scan(&s.ID, &s.PaperID, &s.UserID, &s.Attempt, &s.StartedAt, &s.ExpiresAt, &s.SubmittedAt, &answers, &grades, &s.Score)
	if err != nil {
		return s, err
	}
	if err = json.Unmarshal(answers, &s.Answers); err != nil {
		return s, err
	}
	if len(grades) > 0 {
		err = json.Unmarshal(grades, &s.Grades)
	}
	s.StartedAt = s.StartedAt.UTC()
	s.ExpiresAt = s.ExpiresAt.UTC()
	if s.SubmittedAt != nil {
		at := s.SubmittedAt.UTC()
		s.SubmittedAt = &at
	}
	return s, err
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
		// Commit the timed-out attempt and let the client explicitly start another.
		return submissionView(previous, paper, false, now), nil
	}
	if !now.Before(paper.DueAt) || previous.Attempt >= paper.AttemptLimit {
		return nil, conflictStudy("已到截止时间或已用完提交次数")
	}
	expires := paper.DueAt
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
		if s.SubmittedAt == nil {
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
	var in studyAnswerInput
	if err = readStudyJSON(c, &in, false); err != nil {
		return nil, err
	}
	if s.SubmittedAt != nil || !time.Now().Before(s.ExpiresAt) {
		return nil, conflictStudy("本次作答已结束")
	}
	err = writeStudyAnswer(ctx, tx, paper, &s, in)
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

func finishStudySubmission(ctx context.Context, tx *sql.Tx, paper studyPaper, s *studySubmission, now time.Time) error {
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
	_, err = tx.ExecContext(ctx, "UPDATE study_submission SET submitted_at=?,grades=?,score=? WHERE id=?", s.SubmittedAt, raw, s.Score, s.ID)
	return err
}

func gradeStudyAnswers(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	s, paper, _, err := submissionAccess(c, ctx, tx, userID, true)
	if err != nil {
		return nil, err
	}
	now := time.Now().UTC()
	if now.Before(paper.DueAt) {
		return nil, conflictStudy("截止后才能批改综合题")
	}
	if s.SubmittedAt == nil {
		if err = finishStudySubmission(ctx, tx, paper, &s, now); err != nil {
			return nil, err
		}
	}
	var in struct{ Grades map[int]int }
	if err = readStudyJSON(c, &in, false); err != nil {
		return nil, err
	}
	if len(in.Grades) == 0 {
		return nil, invalidStudy("请填写至少一道综合题的分数")
	}
	for number, grade := range in.Grades {
		if number < 1 || number > len(paper.Questions) {
			return nil, invalidStudy("评分题号无效")
		}
		q := paper.Questions[number-1]
		if q.Type != "comprehensive" || s.Answers[number] == "" || grade < 0 || grade > q.Points {
			return nil, invalidStudy("只能批改已作答的综合题，分数须在题目分值内")
		}
		s.Grades[number] = grade
	}
	if err = writeStudyGrades(ctx, tx, paper, &s); err != nil {
		return nil, err
	}
	return submissionView(s, paper, true, now), nil
}

func submissionView(s studySubmission, paper studyPaper, admin bool, now time.Time) gin.H {
	visible := s.SubmittedAt != nil && (admin || paper.ReleaseMode == "immediate" || !now.Before(paper.DueAt))
	state := "in_progress"
	if s.SubmittedAt != nil {
		state = "submitted"
	}
	if visible && s.Score != nil {
		state = "graded"
	}
	scorePoints := paper.TotalPoints
	result := gin.H{"id": s.ID, "paperId": s.PaperID, "userId": s.UserID, "attempt": s.Attempt, "status": state,
		"startedAt": s.StartedAt, "expiresAt": s.ExpiresAt, "submittedAt": s.SubmittedAt, "answers": s.Answers, "totalPoints": scorePoints}
	if visible {
		result["score"] = s.Score
		if admin || !paper.TotalOnly {
			result["grades"] = s.Grades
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
	if _, _, err = paperAccess(c, ctx, tx, userID, id, true); err != nil {
		return nil, err
	}
	page, err := studyPage(c)
	if err != nil {
		return nil, err
	}
	rows, err := tx.QueryContext(ctx, "SELECT s.id,s.user_id,u.username,s.attempt_no,s.started_at,s.expires_at,s.submitted_at,s.score FROM study_submission s JOIN "+userTable+" u ON u.id=s.user_id WHERE s.paper_id=? ORDER BY s.id DESC LIMIT 21 OFFSET ?", id, (page-1)*20)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []gin.H{}
	now := time.Now()
	for rows.Next() {
		var s studySubmission
		var username string
		if err = rows.Scan(&s.ID, &s.UserID, &username, &s.Attempt, &s.StartedAt, &s.ExpiresAt, &s.SubmittedAt, &s.Score); err != nil {
			return nil, err
		}
		status := "in_progress"
		switch {
		case s.Score != nil:
			status = "graded"
		case s.SubmittedAt != nil:
			status = "submitted"
		case !now.Before(s.ExpiresAt):
			status = "expired"
		}
		items = append(items, gin.H{"id": s.ID, "userId": s.UserID, "username": username, "attempt": s.Attempt, "status": status, "score": s.Score, "submittedAt": s.SubmittedAt})
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	count := len(items)
	return gin.H{"items": items[:min(count, 20)], "hasMore": count > 20}, nil
}

func listMyStudySubmissions(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	id, err := studyID(c, "paperID")
	if err != nil {
		return nil, err
	}
	if _, _, err = paperAccess(c, ctx, tx, userID, id, false); err != nil {
		return nil, err
	}
	rows, err := tx.QueryContext(ctx, "SELECT id,attempt_no,expires_at,submitted_at FROM study_submission WHERE paper_id=? AND user_id=? ORDER BY attempt_no DESC", id, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []gin.H{}
	for rows.Next() {
		var id int64
		var attempt int
		var expiry time.Time
		var submitted *time.Time
		if err = rows.Scan(&id, &attempt, &expiry, &submitted); err != nil {
			return nil, err
		}
		items = append(items, gin.H{"id": id, "attempt": attempt, "expiresAt": expiry.UTC(), "submittedAt": submitted})
	}
	return items, rows.Err()
}
