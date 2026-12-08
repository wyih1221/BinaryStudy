package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
)

type paperOption struct {
	Key     string   `json:"key"`
	Text    string   `json:"text"`
	Figures []string `json:"figures,omitempty"`
}

type paperQuestion struct {
	Type            string        `json:"type"`
	Stem            string        `json:"stem"`
	Options         []paperOption `json:"options,omitempty"`
	Figures         []string      `json:"figures,omitempty"`
	Points          int           `json:"points"`
	Answer          string        `json:"answer,omitempty"`
	Analysis        string        `json:"analysis,omitempty"`
	ReferenceAnswer string        `json:"referenceAnswer,omitempty"`
	ScorePoints     []string      `json:"scorePoints,omitempty"`
}

type studyPaper struct {
	ID              int64           `json:"id"`
	ClassID         *int64          `json:"classId,omitempty"`
	Title           string          `json:"title"`
	Kind            string          `json:"kind"`
	DueAt           time.Time       `json:"dueAt"`
	DurationMinutes int             `json:"durationMinutes"`
	AttemptLimit    int             `json:"attemptLimit"`
	ReleaseMode     string          `json:"releaseMode"`
	ShowAnalysis    bool            `json:"showAnalysis"`
	TotalOnly       bool            `json:"totalOnly"`
	TotalPoints     int             `json:"totalPoints"`
	Questions       []paperQuestion `json:"questions,omitempty"`
}

type paperSelection struct {
	OfficialID string `json:"officialId"`
	CustomID   int64  `json:"customId"`
	Points     int    `json:"points"`
}

type paperRandom struct {
	Subject    string
	Topic      string
	Count      int
	Points     int
	Strategies []string
}

func (r paperRandom) valid() bool {
	return r.Count >= 1 && r.Count <= 60 && r.Points >= 1 && r.Points <= 100
}

const studyPaperSelect = "SELECT id,class_id,title,kind,due_at,duration_minutes,attempt_limit,release_mode,show_analysis,total_only,total_points,questions FROM study_paper"

func paperRoutes(router *gin.Engine, db *sql.DB, secret []byte) {
	route := func(method, path string, status int, action studyAction) {
		router.Handle(method, path, studyEndpoint(db, secret, status, action))
	}
	route("GET", "/api/classes/:classID/papers", 200, listStudyPapers)
	route("POST", "/api/papers", 201, createStudyPaper)
	route("GET", "/api/papers/:paperID", 200, readStudyPaper)
	route("POST", "/api/papers/:paperID/submissions", 200, startStudySubmission)
	route("GET", "/api/papers/:paperID/submissions", 200, listStudySubmissions)
	route("GET", "/api/papers/:paperID/my-submissions", 200, listMyStudySubmissions)
	route("GET", "/api/submissions/:submissionID", 200, readStudySubmission)
	route("POST", "/api/submissions/:submissionID/answers", 200, saveStudyAnswer)
	route("POST", "/api/submissions/:submissionID/submit", 200, submitStudyAnswers)
	route("PATCH", "/api/submissions/:submissionID/grade", 200, gradeStudyAnswers)
}

func createStudyPaper(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	var in struct {
		ClassID         int64
		Title           string
		Kind            string
		DueAt           time.Time
		DurationMinutes int
		AttemptLimit    int
		ReleaseMode     string
		ShowAnalysis    bool
		TotalOnly       bool
		Questions       []paperSelection
		Random          *paperRandom
	}
	if err := readStudyJSON(c, &in, false); err != nil {
		return nil, err
	}
	in.Title = strings.TrimSpace(in.Title)
	if in.Title == "" || utf8.RuneCountInString(in.Title) > 100 || in.ClassID < 1 || !in.DueAt.After(time.Now()) || in.AttemptLimit < 1 || in.AttemptLimit > 10 ||
		(in.Kind != "homework" && in.Kind != "exam") || (in.ReleaseMode != "immediate" && in.ReleaseMode != "after_due") ||
		(in.Kind == "exam" && (in.DurationMinutes < 1 || in.DurationMinutes > 480)) ||
		(in.Kind == "homework" && in.DurationMinutes != 0) {
		return nil, invalidStudy("请检查任务标题、类型、截止时间、提交次数或出分规则")
	}
	if err := lockStudyClass(ctx, tx, in.ClassID); err != nil {
		return nil, err
	}
	role, err := studyRole(ctx, tx, in.ClassID, userID, true)
	if err != nil {
		return nil, err
	}
	if !managesClass(role) {
		return nil, forbiddenStudy()
	}
	if in.Random != nil {
		if len(in.Questions) > 0 || !in.Random.valid() {
			return nil, invalidStudy("请检查随机组题数量与分值")
		}
		criteria := officialQuestionCriteria{subject: strings.TrimSpace(in.Random.Subject), topic: strings.TrimSpace(in.Random.Topic)}
		in.Questions, err = selectOfficialQuestions(ctx, tx, in.ClassID, userID, criteria, in.Random.Count, in.Random.Points, in.Random.Strategies)
		if err != nil {
			return nil, err
		}
	}
	content, points, err := buildPaperSnapshot(ctx, tx, userID, in.Questions, false)
	if err != nil {
		return nil, err
	}
	result, err := tx.ExecContext(ctx, "INSERT INTO study_paper (class_id,title,kind,due_at,duration_minutes,attempt_limit,release_mode,show_analysis,total_only,questions,total_points) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
		in.ClassID, in.Title, in.Kind, in.DueAt.UTC(), in.DurationMinutes, in.AttemptLimit, in.ReleaseMode, in.ShowAnalysis, in.TotalOnly, content, points)
	if err != nil {
		return nil, err
	}
	id, err := result.LastInsertId()
	if err != nil {
		return nil, err
	}
	return findStudyPaper(ctx, tx, id)
}

func buildPaperSnapshot(ctx context.Context, tx *sql.Tx, userID int64, picks []paperSelection, objectiveOnly bool) ([]byte, int, error) {
	if len(picks) < 1 || len(picks) > 60 {
		return nil, 0, invalidStudy("请选 1 至 60 道题")
	}
	seen := make(map[paperSelection]bool, len(picks))
	points := 0
	questions := make([]paperQuestion, 0, len(picks))
	for _, pick := range picks {
		id := paperSelection{OfficialID: pick.OfficialID, CustomID: pick.CustomID}
		if seen[id] || pick.Points < 1 || pick.Points > 100 || (pick.OfficialID != "" && pick.CustomID != 0) || (pick.OfficialID == "" && pick.CustomID < 1) {
			return nil, 0, invalidStudy("题目重复、来源无效或分值不在 1 至 100")
		}
		seen[id] = true
		q, err := snapshotPaperQuestion(ctx, tx, userID, pick)
		if errors.Is(err, sql.ErrNoRows) {
			return nil, 0, invalidStudy("选中的题目不存在或不属于你")
		}
		if err != nil {
			return nil, 0, err
		}
		if objectiveOnly && q.Type == "comprehensive" {
			return nil, 0, invalidStudy("个人模考仅支持可自动判分的选择题和判断题")
		}
		questions = append(questions, q)
		points += q.Points
	}
	content, err := json.Marshal(questions)
	if err != nil {
		return nil, 0, err
	}
	if len(content) > 4<<20 {
		return nil, 0, invalidStudy("试卷题图过大，请减少题数")
	}
	return content, points, nil
}

func randomOfficialQuestions(ctx context.Context, tx *sql.Tx, criteria officialQuestionCriteria, count, points int) ([]paperSelection, error) {
	pool, args := criteria.query()
	rows, err := tx.QueryContext(ctx, "SELECT d.question_id"+pool+" ORDER BY RAND() LIMIT ?", append(args, count)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []paperSelection{}
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			return nil, err
		}
		items = append(items, paperSelection{OfficialID: id, Points: points})
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	if len(items) != count {
		return nil, invalidStudy("所选科目或知识点的题量不足")
	}
	return items, nil
}

func snapshotPaperQuestion(ctx context.Context, tx *sql.Tx, owner int64, pick paperSelection) (paperQuestion, error) {
	if pick.OfficialID != "" {
		q, err := scanCatalogQuestion(tx.QueryRowContext(ctx, catalogSelect+" WHERE q.id=? AND d.exam_year IS NOT NULL", pick.OfficialID))
		if err != nil {
			return paperQuestion{}, err
		}
		result := paperQuestion{Type: "choice", Stem: q.Stem, Figures: q.Figures, Points: pick.Points, Answer: q.Answer, Analysis: q.Explanation}
		err = json.Unmarshal(q.Options, &result.Options)
		return result, err
	}
	q, err := findCustomQuestion(ctx, tx, owner, pick.CustomID)
	if err != nil {
		return paperQuestion{}, err
	}
	result := paperQuestion{Type: q.Type, Stem: q.Stem, Points: pick.Points, Answer: q.Answer, Analysis: q.Analysis, ReferenceAnswer: q.ReferenceAnswer, ScorePoints: q.ScorePoints}
	for _, option := range q.Options {
		result.Options = append(result.Options, paperOption{Key: option.Key, Text: option.Text})
	}
	return result, nil
}

func scanStudyPaper(row catalogScanner) (studyPaper, error) {
	var p studyPaper
	var questions []byte
	err := row.Scan(&p.ID, &p.ClassID, &p.Title, &p.Kind, &p.DueAt, &p.DurationMinutes, &p.AttemptLimit, &p.ReleaseMode, &p.ShowAnalysis, &p.TotalOnly, &p.TotalPoints, &questions)
	if err == nil {
		err = json.Unmarshal(questions, &p.Questions)
	}
	p.DueAt = p.DueAt.UTC()
	return p, err
}

func findStudyPaper(ctx context.Context, tx *sql.Tx, id int64) (studyPaper, error) {
	return scanStudyPaper(tx.QueryRowContext(ctx, studyPaperSelect+" WHERE id=?", id))
}

func paperAccess(c *gin.Context, ctx context.Context, tx *sql.Tx, userID, id int64, manage bool) (studyPaper, string, error) {
	paper, err := findStudyPaper(ctx, tx, id)
	if err != nil {
		return paper, "", err
	}
	if paper.ClassID == nil {
		return paper, "", sql.ErrNoRows
	}
	lock := c.Request.Method != "GET"
	if lock {
		if err = lockStudyClass(ctx, tx, *paper.ClassID); err != nil {
			return paper, "", err
		}
	}
	role, err := studyRole(ctx, tx, *paper.ClassID, userID, lock)
	if err != nil {
		return paper, "", err
	}
	if role == "" || (manage && !managesClass(role)) {
		return paper, "", forbiddenStudy()
	}
	return paper, role, nil
}

func readStudyPaper(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	id, err := studyID(c, "paperID")
	if err != nil {
		return nil, err
	}
	p, role, err := paperAccess(c, ctx, tx, userID, id, false)
	if err != nil {
		return nil, err
	}
	if !managesClass(role) {
		hidePaperAnswers(p.Questions)
	}
	return p, nil
}

func hidePaperAnswers(questions []paperQuestion) {
	for i := range questions {
		q := &questions[i]
		q.Answer = ""
		q.Analysis = ""
		q.ReferenceAnswer = ""
		q.ScorePoints = nil
	}
}

func listStudyPapers(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	id, _, err := requireClass(c, ctx, tx, userID, false)
	if err != nil {
		return nil, err
	}
	page, err := studyPage(c)
	if err != nil {
		return nil, err
	}
	kind := c.Query("kind")
	status := c.Query("status")
	if kind != "" && kind != "exam" && kind != "homework" {
		return nil, invalidStudy("任务类型无效")
	}
	if status != "" && status != "open" && status != "closed" {
		return nil, invalidStudy("任务状态无效")
	}
	query := "SELECT id,title,kind,due_at,duration_minutes,attempt_limit,release_mode,show_analysis,total_only,total_points FROM study_paper WHERE class_id=?"
	args := []any{id}
	if kind != "" {
		query += " AND kind=?"
		args = append(args, kind)
	}
	if status == "open" {
		query += " AND due_at>UTC_TIMESTAMP()"
	} else if status == "closed" {
		query += " AND due_at<=UTC_TIMESTAMP()"
	}
	if status == "open" {
		query += " ORDER BY due_at ASC, id DESC"
	} else {
		query += " ORDER BY id DESC"
	}
	rows, err := tx.QueryContext(ctx, query+" LIMIT 21 OFFSET ?", append(args, (page-1)*20)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []studyPaper{}
	for rows.Next() {
		p := studyPaper{ClassID: &id}
		if err = rows.Scan(&p.ID, &p.Title, &p.Kind, &p.DueAt, &p.DurationMinutes, &p.AttemptLimit, &p.ReleaseMode, &p.ShowAnalysis, &p.TotalOnly, &p.TotalPoints); err != nil {
			return nil, err
		}
		p.DueAt = p.DueAt.UTC()
		items = append(items, p)
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	count := len(items)
	return gin.H{"items": items[:min(count, 20)], "hasMore": count > 20}, nil
}

func studyPage(c *gin.Context) (int, error) {
	page, err := strconv.Atoi(c.DefaultQuery("page", "1"))
	if err != nil || page < 1 || page > 10000 {
		return 0, invalidStudy("页码无效")
	}
	return page, nil
}
