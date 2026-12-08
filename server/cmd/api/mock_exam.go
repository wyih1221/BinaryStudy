package main

import (
	"context"
	"database/sql"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
)

type mockExamOperation int

const (
	mockExamRead mockExamOperation = iota
	mockExamSave
	mockExamSubmit
)

func mockExamRoutes(router *gin.Engine, db *sql.DB, secret []byte) {
	router.POST("/api/mock-exams", studyEndpoint(db, secret, http.StatusCreated, createMockExam))
	router.GET("/api/mock-exams", studyEndpoint(db, secret, http.StatusOK, listMockExams))
	router.GET("/api/mock-exams/:examID", studyEndpoint(db, secret, http.StatusOK, mockExamAttempt(mockExamRead)))
	router.POST("/api/mock-exams/:examID/answers", studyEndpoint(db, secret, http.StatusOK, mockExamAttempt(mockExamSave)))
	router.POST("/api/mock-exams/:examID/submit", studyEndpoint(db, secret, http.StatusOK, mockExamAttempt(mockExamSubmit)))
}

func createMockExam(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	var in struct {
		Title           string
		DurationMinutes int
		Questions       []paperSelection
		Random          *paperRandom
		WrongOnly       bool
	}
	if err := readStudyJSON(c, &in, false); err != nil {
		return nil, err
	}
	in.Title = strings.TrimSpace(in.Title)
	if in.Title == "" || utf8.RuneCountInString(in.Title) > 100 || in.DurationMinutes < 1 || in.DurationMinutes > 480 {
		return nil, invalidStudy("请填写模考标题，限时须为 1 至 480 分钟")
	}
	if in.WrongOnly && in.Random == nil {
		return nil, invalidStudy("错题组卷须设置随机组题参数")
	}
	if in.Random != nil {
		if len(in.Questions) > 0 || !in.Random.valid() {
			return nil, invalidStudy("请检查随机组题数量与分值")
		}
		criteria := officialQuestionCriteria{subject: strings.TrimSpace(in.Random.Subject), topic: strings.TrimSpace(in.Random.Topic)}
		if in.WrongOnly {
			criteria.wrongOwner = userID
		}
		picks, err := selectOfficialQuestions(ctx, tx, 0, userID, criteria, in.Random.Count, in.Random.Points, in.Random.Strategies)
		if err != nil {
			return nil, err
		}
		in.Questions = picks
	}
	content, points, err := buildPaperSnapshot(ctx, tx, userID, in.Questions, true)
	if err != nil {
		return nil, err
	}
	started := time.Now().UTC().Truncate(time.Millisecond)
	expires := started.Add(time.Duration(in.DurationMinutes) * time.Minute)
	result, err := tx.ExecContext(ctx, "INSERT INTO study_paper (owner_id,title,kind,due_at,duration_minutes,attempt_limit,release_mode,show_analysis,total_only,questions,total_points) "+
		"VALUES (?,?,'mock',?,?,1,'immediate',TRUE,FALSE,?,?)", userID, in.Title, expires, in.DurationMinutes, content, points)
	if err != nil {
		return nil, err
	}
	paperID, err := result.LastInsertId()
	if err != nil {
		return nil, err
	}
	result, err = tx.ExecContext(ctx, "INSERT INTO study_submission (paper_id,user_id,attempt_no,started_at,expires_at,answers) "+
		"VALUES (?,?,1,?,?,JSON_OBJECT())", paperID, userID, started, expires)
	if err != nil {
		return nil, err
	}
	submissionID, err := result.LastInsertId()
	if err != nil {
		return nil, err
	}
	paper, err := findStudyPaper(ctx, tx, paperID)
	if err != nil {
		return nil, err
	}
	attempt := studySubmission{ID: submissionID, PaperID: paperID, UserID: userID, Attempt: 1, StartedAt: started, ExpiresAt: expires, Answers: map[int]string{}}
	return mockExamView(paper, attempt, started), nil
}

func loadMockExam(ctx context.Context, tx *sql.Tx, userID, id int64) (studyPaper, studySubmission, error) {
	paper, err := scanStudyPaper(tx.QueryRowContext(ctx, studyPaperSelect+" WHERE id=? AND owner_id=? AND kind='mock'", id, userID))
	if err != nil {
		return paper, studySubmission{}, err
	}
	attempt, err := scanStudySubmission(tx.QueryRowContext(ctx, studySubmissionSelect+" WHERE paper_id=? AND user_id=? AND attempt_no=1 FOR UPDATE", id, userID))
	return paper, attempt, err
}

func mockExamAttempt(operation mockExamOperation) studyAction {
	return func(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
		id, err := studyID(c, "examID")
		if err != nil {
			return nil, err
		}
		var input studyAnswerInput
		if operation == mockExamSave {
			if err := readStudyJSON(c, &input, false); err != nil {
				return nil, err
			}
		}
		paper, attempt, err := loadMockExam(ctx, tx, userID, id)
		if err != nil {
			return nil, err
		}
		now := time.Now().UTC()
		if attempt.SubmittedAt == nil {
			switch {
			case operation == mockExamSubmit || !now.Before(attempt.ExpiresAt):
				err = finishStudySubmission(ctx, tx, paper, &attempt, now)
			case operation == mockExamSave:
				err = writeStudyAnswer(ctx, tx, paper, &attempt, input)
			}
			if err != nil {
				return nil, err
			}
		}
		return mockExamView(paper, attempt, now), nil
	}
}

type mockExamSummary struct {
	ID             int64      `json:"id"`
	Title          string     `json:"title"`
	TotalPoints    int        `json:"totalPoints"`
	StartedAt      time.Time  `json:"startedAt"`
	ExpiresAt      time.Time  `json:"expiresAt"`
	SubmittedAt    *time.Time `json:"submittedAt"`
	Score          *int       `json:"score"`
	ElapsedSeconds *int64     `json:"elapsedSeconds"`
}

func (summary *mockExamSummary) setSubmitted(at *time.Time, score *int) {
	if at == nil {
		return
	}
	submitted := at.UTC()
	elapsed := int64(submitted.Sub(summary.StartedAt) / time.Second)
	summary.SubmittedAt, summary.Score, summary.ElapsedSeconds = &submitted, score, &elapsed
}

func mockExamView(paper studyPaper, attempt studySubmission, now time.Time) gin.H {
	summary := mockExamSummary{ID: paper.ID, Title: paper.Title, TotalPoints: paper.TotalPoints, StartedAt: attempt.StartedAt, ExpiresAt: attempt.ExpiresAt}
	summary.setSubmitted(attempt.SubmittedAt, attempt.Score)
	result := gin.H{"exam": summary, "answers": attempt.Answers, "serverNow": now}
	if attempt.SubmittedAt != nil {
		missed := []int{}
		for index := range paper.Questions {
			if attempt.Grades[index+1] == 0 {
				missed = append(missed, index+1)
			}
		}
		result["grades"] = attempt.Grades
		result["wrongQuestions"] = missed
	} else {
		hidePaperAnswers(paper.Questions)
	}
	result["questions"] = paper.Questions
	return result
}

func listMockExams(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	page, err := studyPage(c)
	if err != nil {
		return nil, err
	}
	rows, err := tx.QueryContext(ctx, "SELECT p.id,p.title,p.total_points,s.started_at,s.expires_at,s.submitted_at,s.score "+
		"FROM study_paper p JOIN study_submission s ON s.paper_id=p.id AND s.user_id=p.owner_id AND s.attempt_no=1 "+
		"WHERE p.owner_id=? AND p.kind='mock' ORDER BY p.id DESC LIMIT 21 OFFSET ?", userID, (page-1)*20)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []mockExamSummary{}
	for rows.Next() {
		var item mockExamSummary
		var submitted *time.Time
		var score *int
		if err := rows.Scan(&item.ID, &item.Title, &item.TotalPoints, &item.StartedAt, &item.ExpiresAt, &submitted, &score); err != nil {
			return nil, err
		}
		item.StartedAt, item.ExpiresAt = item.StartedAt.UTC(), item.ExpiresAt.UTC()
		item.setSubmitted(submitted, score)
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	hasMore := len(items) > 20
	items = items[:min(len(items), 20)]
	now := time.Now().UTC()
	for i := range items {
		item := &items[i]
		if item.SubmittedAt == nil && !now.Before(item.ExpiresAt) {
			paper, attempt, err := loadMockExam(ctx, tx, userID, item.ID)
			if err != nil {
				return nil, err
			}
			if attempt.SubmittedAt == nil {
				if err := finishStudySubmission(ctx, tx, paper, &attempt, now); err != nil {
					return nil, err
				}
			}
			item.setSubmitted(attempt.SubmittedAt, attempt.Score)
		}
	}
	return gin.H{"items": items, "hasMore": hasMore}, nil
}
