package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"binarystudy/server/exambank"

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
	OfficialID      string        `json:"officialId,omitempty"`
	Subject         string        `json:"subject,omitempty"`
	Topic           string        `json:"topic,omitempty"`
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
	route("PATCH", "/api/papers/:paperID", 200, updateStudyPaper)
	route("GET", "/api/papers/:paperID/analytics", 200, readStudyPaperAnalytics)
	route("POST", "/api/papers/:paperID/submissions", 200, startStudySubmission)
	route("GET", "/api/papers/:paperID/submissions", 200, listStudySubmissions)
	route("GET", "/api/papers/:paperID/my-submissions", 200, listMyStudySubmissions)
	route("GET", "/api/submissions/:submissionID", 200, readStudySubmission)
	route("POST", "/api/submissions/:submissionID/answers", 200, saveStudyAnswer)
	route("POST", "/api/submissions/:submissionID/submit", 200, submitStudyAnswers)
	route("PATCH", "/api/submissions/:submissionID/grade", 200, gradeStudyAnswers)
	route("POST", "/api/submissions/:submissionID/return", 200, returnStudySubmission)
	route("POST", "/api/submissions/:submissionID/sync-wrongbook", 200, syncSubmissionWrongBook)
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

func updateStudyPaper(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	id, err := studyID(c, "paperID")
	if err != nil {
		return nil, err
	}
	paper, _, err := paperAccess(c, ctx, tx, userID, id, true)
	if err != nil {
		return nil, err
	}
	var in struct {
		Title        *string
		DueAt        *time.Time
		AttemptLimit *int
		ReleaseMode  *string
		ShowAnalysis *bool
		TotalOnly    *bool
	}
	if err = readStudyJSON(c, &in, false); err != nil {
		return nil, err
	}
	if in.Title != nil {
		t := strings.TrimSpace(*in.Title)
		if t == "" || utf8.RuneCountInString(t) > 100 {
			return nil, invalidStudy("任务标题须为 1 至 100 字")
		}
		paper.Title = t
	}
	oldDue := paper.DueAt
	if in.DueAt != nil {
		if in.DueAt.Before(oldDue) {
			return nil, invalidStudy("已发布任务的截止时间只能延后")
		}
		paper.DueAt = in.DueAt.UTC()
	}
	if in.AttemptLimit != nil {
		if *in.AttemptLimit < 1 || *in.AttemptLimit > 10 {
			return nil, invalidStudy("提交次数须在 1 至 10 之间")
		}
		paper.AttemptLimit = *in.AttemptLimit
	}
	if in.ReleaseMode != nil {
		if *in.ReleaseMode != "immediate" && *in.ReleaseMode != "after_due" {
			return nil, invalidStudy("出分时机无效")
		}
		paper.ReleaseMode = *in.ReleaseMode
	}
	if in.ShowAnalysis != nil {
		paper.ShowAnalysis = *in.ShowAnalysis
	}
	if in.TotalOnly != nil {
		paper.TotalOnly = *in.TotalOnly
	}
	_, err = tx.ExecContext(ctx, "UPDATE study_paper SET title=?,due_at=?,attempt_limit=?,release_mode=?,show_analysis=?,total_only=? WHERE id=?",
		paper.Title, paper.DueAt, paper.AttemptLimit, paper.ReleaseMode, paper.ShowAnalysis, paper.TotalOnly, id)
	if err != nil {
		return nil, err
	}
	if paper.DueAt.After(oldDue) {
		// Only extend attempts still running against the old class deadline.
		_, err = tx.ExecContext(ctx, `UPDATE study_submission
			SET expires_at=IF(?=0,?,LEAST(CAST(? AS DATETIME(3)),DATE_ADD(started_at,INTERVAL ? MINUTE)))
			WHERE paper_id=? AND submitted_at IS NULL AND expires_at=? AND expires_at>UTC_TIMESTAMP(3)`,
			paper.DurationMinutes, paper.DueAt, paper.DueAt, paper.DurationMinutes, id, oldDue)
		if err != nil {
			return nil, err
		}
	}
	return paper, nil
}

func buildPaperSnapshot(ctx context.Context, tx *sql.Tx, userID int64, picks []paperSelection, objectiveOnly bool) ([]byte, int, error) {
	if len(picks) < 1 || len(picks) > 60 {
		return nil, 0, invalidStudy("请选 1 至 60 道题")
	}
	seen := make(map[paperSelection]bool, len(picks))
	var officialIDs []string
	customArgs := []any{userID}
	for _, pick := range picks {
		id := paperSelection{OfficialID: pick.OfficialID, CustomID: pick.CustomID}
		if seen[id] || pick.Points < 1 || pick.Points > 100 || (pick.OfficialID != "" && pick.CustomID != 0) || (pick.OfficialID == "" && pick.CustomID < 1) {
			return nil, 0, invalidStudy("题目重复、来源无效或分值不在 1 至 100")
		}
		seen[id] = true
		if pick.OfficialID != "" {
			officialIDs = append(officialIDs, pick.OfficialID)
		} else {
			customArgs = append(customArgs, pick.CustomID)
		}
	}
	official, err := readPracticeAttemptQuestions(ctx, tx, officialIDs)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, 0, invalidStudy("选中的题目不存在或不属于你")
	}
	if err != nil {
		return nil, 0, err
	}
	custom := make(map[int64]customQuestion)
	if len(customArgs) > 1 {
		query := selectCustomQuestion + " WHERE owner_id=? AND id IN (?" + strings.Repeat(",?", len(customArgs)-2) + ")"
		err = scanPracticeRows(ctx, tx, query, func(rows *sql.Rows) error {
			q, err := scanCustomQuestion(rows)
			if err == nil {
				custom[q.ID] = q
			}
			return err
		}, customArgs...)
		if err != nil {
			return nil, 0, err
		}
	}
	points := 0
	questions := make([]paperQuestion, 0, len(picks))
	for _, pick := range picks {
		var q paperQuestion
		if pick.OfficialID != "" {
			if official[0].Year == nil {
				return nil, 0, invalidStudy("选中的题目不存在或不属于你")
			}
			q, err = snapshotOfficialQuestion(official[0])
			if err != nil {
				return nil, 0, err
			}
			official = official[1:]
		} else {
			item, ok := custom[pick.CustomID]
			if !ok {
				return nil, 0, invalidStudy("选中的题目不存在或不属于你")
			}
			q = snapshotCustomQuestion(item)
		}
		q.Points = pick.Points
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

// Published papers from before shared material was included need it on read too.
func includeStudyMaterial(q *paperQuestion) error {
	const heading = "**第 45 题公共材料**\n\n"
	if q.OfficialID != "exam-2019-46" || strings.HasPrefix(q.Stem, heading) {
		return nil
	}
	prior, ok := exambank.Lookup("exam-2019-45")
	material, _, found := strings.Cut(prior.Stem, "请回答下列问题")
	if !ok || !found {
		return errors.New("2019 年第 46 题缺少公共材料")
	}
	q.Stem = heading + strings.TrimSpace(material) + "\n\n**第 46 题**\n\n" + q.Stem
	return nil
}

func snapshotOfficialQuestion(q catalogQuestion) (paperQuestion, error) {
	result := paperQuestion{
		Type:       "choice",
		Stem:       q.Stem,
		Figures:    q.Figures,
		OfficialID: q.ID,
		Subject:    q.Subject,
		Answer:     q.Answer,
		Analysis:   q.Explanation,
	}
	if q.Type == "综合题" {
		result.Type = "comprehensive"
		if err := includeStudyMaterial(&result); err != nil {
			return paperQuestion{}, err
		}
	}
	if err := json.Unmarshal(q.Options, &result.Options); err != nil {
		return paperQuestion{}, err
	}
	var topics []string
	if err := json.Unmarshal(q.Topics, &topics); err != nil {
		return paperQuestion{}, err
	}
	if len(topics) > 0 {
		result.Topic = topics[0]
	}
	return result, nil
}

func snapshotCustomQuestion(q customQuestion) paperQuestion {
	result := paperQuestion{
		Type:            q.Type,
		Stem:            q.Stem,
		Subject:         q.Subject,
		Answer:          q.Answer,
		Analysis:        q.Analysis,
		ReferenceAnswer: q.ReferenceAnswer,
		ScorePoints:     q.ScorePoints,
	}
	if len(q.Topics) > 0 {
		result.Topic = q.Topics[0]
	}
	for _, option := range q.Options {
		result.Options = append(result.Options, paperOption{Key: option.Key, Text: option.Text})
	}
	return result
}

func scanStudyPaper(row catalogScanner) (studyPaper, error) {
	var p studyPaper
	var questions []byte
	err := row.Scan(&p.ID, &p.ClassID, &p.Title, &p.Kind, &p.DueAt, &p.DurationMinutes, &p.AttemptLimit, &p.ReleaseMode, &p.ShowAnalysis, &p.TotalOnly, &p.TotalPoints, &questions)
	if err == nil {
		err = json.Unmarshal(questions, &p.Questions)
		if err == nil {
			for i := range p.Questions {
				if err = includeStudyMaterial(&p.Questions[i]); err != nil {
					return p, err
				}
			}
		}
	}
	p.DueAt = p.DueAt.UTC()
	return p, err
}

func findStudyPaper(ctx context.Context, tx *sql.Tx, id int64) (studyPaper, error) {
	return scanStudyPaper(tx.QueryRowContext(ctx, studyPaperSelect+" WHERE id=?", id))
}

func paperAccess(c *gin.Context, ctx context.Context, tx *sql.Tx, userID, id int64, manage bool) (studyPaper, string, error) {
	lock := c.Request.Method != "GET"
	if lock {
		var classID int64
		if err := tx.QueryRowContext(ctx, "SELECT id FROM study_class WHERE id=(SELECT class_id FROM study_paper WHERE id=?) FOR UPDATE", id).Scan(&classID); err != nil {
			return studyPaper{}, "", err
		}
	}
	paper, err := findStudyPaper(ctx, tx, id)
	if err != nil {
		return paper, "", err
	}
	if paper.ClassID == nil {
		return paper, "", sql.ErrNoRows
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

func readStudyPaperAnalytics(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	id, err := studyID(c, "paperID")
	if err != nil {
		return nil, err
	}
	paper, _, err := paperAccess(c, ctx, tx, userID, id, true)
	if err != nil {
		return nil, err
	}
	if err := settleExpiredSubmissions(ctx, tx, paper, nil); err != nil {
		return nil, err
	}
	memberRows, err := tx.QueryContext(ctx,
		"SELECT m.user_id, u.username FROM study_class_member m JOIN "+userTable+" u ON u.id=m.user_id AND u.deleted_at IS NULL WHERE m.class_id=? AND m.role='member' ORDER BY m.user_id",
		*paper.ClassID)
	if err != nil {
		return nil, err
	}
	type memberInfo struct {
		ID       int64
		Username string
	}
	var members []memberInfo
	for memberRows.Next() {
		var m memberInfo
		if err = memberRows.Scan(&m.ID, &m.Username); err != nil {
			memberRows.Close()
			return nil, err
		}
		members = append(members, m)
	}
	memberRows.Close()
	if err = memberRows.Err(); err != nil {
		return nil, err
	}

	subRows, err := tx.QueryContext(ctx,
		"SELECT user_id, attempt_no, answers, grades, score FROM study_submission WHERE paper_id=? AND submitted_at IS NOT NULL AND returned_at IS NULL ORDER BY user_id, attempt_no DESC",
		id)
	if err != nil {
		return nil, err
	}
	type latestSub struct {
		Answers map[int]string
		Grades  map[int]int
		Score   *int
	}
	latestByUser := make(map[int64]latestSub)
	for subRows.Next() {
		var uid int64
		var attempt int
		var ansRaw, grdRaw []byte
		var score *int
		if err = subRows.Scan(&uid, &attempt, &ansRaw, &grdRaw, &score); err != nil {
			subRows.Close()
			return nil, err
		}
		if _, exists := latestByUser[uid]; exists {
			continue
		}
		var ls latestSub
		if err = json.Unmarshal(ansRaw, &ls.Answers); err != nil {
			subRows.Close()
			return nil, err
		}
		if len(grdRaw) > 0 {
			if err = json.Unmarshal(grdRaw, &ls.Grades); err != nil {
				subRows.Close()
				return nil, err
			}
		}
		ls.Score = score
		latestByUser[uid] = ls
	}
	subRows.Close()
	if err = subRows.Err(); err != nil {
		return nil, err
	}

	unsubmitted := []gin.H{}
	var scores []int
	gradedCount := 0
	buckets := []gin.H{
		{"label": "<60%", "count": 0},
		{"label": "60-69%", "count": 0},
		{"label": "70-79%", "count": 0},
		{"label": "80-89%", "count": 0},
		{"label": "90-100%", "count": 0},
	}
	bucketCounts := make([]int, 5)
	for _, m := range members {
		ls, ok := latestByUser[m.ID]
		if !ok {
			unsubmitted = append(unsubmitted, gin.H{"userId": m.ID, "username": m.Username})
			continue
		}
		if ls.Score != nil {
			gradedCount++
			scores = append(scores, *ls.Score)
			pct := 0.0
			if paper.TotalPoints > 0 {
				pct = float64(*ls.Score) * 100.0 / float64(paper.TotalPoints)
			}
			switch {
			case pct < 60:
				bucketCounts[0]++
			case pct < 70:
				bucketCounts[1]++
			case pct < 80:
				bucketCounts[2]++
			case pct < 90:
				bucketCounts[3]++
			default:
				bucketCounts[4]++
			}
		}
	}
	for i := range bucketCounts {
		buckets[i]["count"] = bucketCounts[i]
	}

	var avgScore, maxScore, minScore *float64
	if len(scores) > 0 {
		sum := 0
		mn, mx := scores[0], scores[0]
		for _, s := range scores {
			sum += s
			if s < mn {
				mn = s
			}
			if s > mx {
				mx = s
			}
		}
		avg := math.Round(float64(sum)*10/float64(len(scores))) / 10
		mnf, mxf := float64(mn), float64(mx)
		avgScore, minScore, maxScore = &avg, &mnf, &mxf
	}

	type topicAgg struct {
		Subject string
		Topic   string
		Total   int
		Wrong   int
	}
	topicMap := make(map[string]*topicAgg)
	questionStats := make([]gin.H, 0, len(paper.Questions))
	for i, q := range paper.Questions {
		num := i + 1
		answered, correct, wrong, graded := 0, 0, 0, 0
		scoreSum := 0
		for _, member := range members {
			ls, exists := latestByUser[member.ID]
			if !exists {
				continue
			}
			ans := strings.TrimSpace(ls.Answers[num])
			if ans != "" {
				answered++
			}
			if g, ok := ls.Grades[num]; ok {
				graded++
				scoreSum += g
				if g >= q.Points && q.Points > 0 {
					correct++
				} else {
					wrong++
				}
			}
		}
		errRate := 0.0
		if graded > 0 {
			errRate = math.Round(float64(wrong)*1000/float64(graded)) / 10
		}
		var qAvg *float64
		if graded > 0 {
			v := math.Round(float64(scoreSum)*10/float64(graded)) / 10
			qAvg = &v
		}
		questionStats = append(questionStats, gin.H{
			"number":          num,
			"type":            q.Type,
			"stem":            q.Stem,
			"subject":         q.Subject,
			"topic":           q.Topic,
			"points":          q.Points,
			"officialId":      q.OfficialID,
			"answeredCount":   answered,
			"correctCount":    correct,
			"wrongCount":      wrong,
			"gradedCount":     graded,
			"errorRate":       errRate,
			"avgScore":        qAvg,
			"answer":          q.Answer,
			"analysis":        q.Analysis,
			"referenceAnswer": q.ReferenceAnswer,
			"scorePoints":     q.ScorePoints,
		})
		if q.Subject != "" || q.Topic != "" {
			key := q.Subject + "\x00" + q.Topic
			agg := topicMap[key]
			if agg == nil {
				agg = &topicAgg{Subject: q.Subject, Topic: q.Topic}
				topicMap[key] = agg
			}
			agg.Total += graded
			agg.Wrong += wrong
		}
	}

	weakTopics := make([]gin.H, 0, len(topicMap))
	type weakItem struct {
		Subject   string
		Topic     string
		Total     int
		Wrong     int
		ErrorRate float64
	}
	var wi []weakItem
	for _, agg := range topicMap {
		if agg.Total == 0 {
			continue
		}
		wi = append(wi, weakItem{
			Subject:   agg.Subject,
			Topic:     agg.Topic,
			Total:     agg.Total,
			Wrong:     agg.Wrong,
			ErrorRate: math.Round(float64(agg.Wrong)*1000/float64(agg.Total)) / 10,
		})
	}
	sort.Slice(wi, func(i, j int) bool {
		if wi[i].ErrorRate != wi[j].ErrorRate {
			return wi[i].ErrorRate > wi[j].ErrorRate
		}
		if wi[i].Wrong != wi[j].Wrong {
			return wi[i].Wrong > wi[j].Wrong
		}
		if wi[i].Subject != wi[j].Subject {
			return wi[i].Subject < wi[j].Subject
		}
		return wi[i].Topic < wi[j].Topic
	})
	for _, item := range wi {
		weakTopics = append(weakTopics, gin.H{
			"subject":   item.Subject,
			"topic":     item.Topic,
			"total":     item.Total,
			"wrong":     item.Wrong,
			"errorRate": item.ErrorRate,
		})
	}

	return gin.H{
		"paperId":        paper.ID,
		"title":          paper.Title,
		"memberCount":    len(members),
		"submittedCount": len(members) - len(unsubmitted),
		"gradedCount":    gradedCount,
		"totalPoints":    paper.TotalPoints,
		"avgScore":       avgScore,
		"maxScore":       maxScore,
		"minScore":       minScore,
		"unsubmitted":    unsubmitted,
		"scoreBuckets":   buckets,
		"questionStats":  questionStats,
		"weakTopics":     weakTopics,
	}, nil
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
