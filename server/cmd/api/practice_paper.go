package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"math/rand/v2"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"binarystudy/server/exambank"
	"github.com/gin-gonic/gin"
)

type practicePaperSection struct {
	ID          string   `json:"id"`
	Title       string   `json:"title"`
	QuestionIDs []string `json:"questionIds"`
}

type practicePaperSettings struct {
	Description        string                 `json:"description,omitempty"`
	Tags               []string               `json:"tags,omitempty"`
	PassPercent        int                    `json:"passPercent,omitempty"`
	DefaultPoints      int                    `json:"defaultPoints,omitempty"`
	Points             map[string]int         `json:"points,omitempty"`
	Sections           []practicePaperSection `json:"sections,omitempty"`
	ShuffleQuestions   bool                   `json:"shuffleQuestions,omitempty"`
	ShuffleOptions     bool                   `json:"shuffleOptions,omitempty"`
	GradingMode        string                 `json:"gradingMode,omitempty"`
	ShowQuestionTags   *bool                  `json:"showQuestionTags,omitempty"`
	ProvideAnalysis    *bool                  `json:"provideAnalysis,omitempty"`
	AutoExpandAnalysis *bool                  `json:"autoExpandAnalysis,omitempty"`
}

type practicePaper struct {
	Key              string                 `json:"key"`
	Title            string                 `json:"title"`
	Count            int                    `json:"count"`
	TimeLimitMinutes *int                   `json:"timeLimitMinutes"`
	Editable         bool                   `json:"editable"`
	Settings         *practicePaperSettings `json:"settings,omitempty"`
}

type practiceAttemptSummary struct {
	ID          string `json:"id"`
	PaperKey    string `json:"paperKey"`
	Round       int    `json:"round"`
	Count       int    `json:"count"`
	StartedAt   int64  `json:"startedAt"`
	SubmittedAt *int64 `json:"submittedAt"`
	Done        int    `json:"done"`
	ChoiceDone  int    `json:"choiceDone"`
	Correct     int    `json:"correct"`
}

type practiceAttempt struct {
	practiceRound
	Paper       practicePaper                    `json:"paper"`
	QuestionIDs []string                         `json:"questionIds"`
	Position    int                              `json:"position"`
	Submitted   bool                             `json:"submitted"`
	ServerNow   int64                            `json:"serverNow"`
	DeadlineAt  *int64                           `json:"deadlineAt"`
	Written     map[string]practiceWrittenAnswer `json:"written,omitempty"`
}

func practicePaperRoutes(router *gin.Engine, db *sql.DB, secret []byte) {
	router.GET("/api/practice/papers", studyEndpoint(db, secret, http.StatusOK, listPracticePapers))
	router.POST("/api/practice/papers", studyEndpoint(db, secret, http.StatusCreated, createPracticePaper))
	router.GET("/api/practice/papers/:key", studyEndpoint(db, secret, http.StatusOK, getPracticePaper))
	router.PATCH("/api/practice/papers/:key", studyEndpoint(db, secret, http.StatusOK, updatePracticePaper))
	router.DELETE("/api/practice/papers/:key", studyEndpoint(db, secret, http.StatusOK, deletePracticePaper))
	router.POST("/api/practice/papers/:key/attempts", studyEndpoint(db, secret, http.StatusOK, openPracticeAttempt))
	router.GET("/api/practice/attempts/:id", studyEndpoint(db, secret, http.StatusOK, getPracticeAttempt))
	router.PATCH("/api/practice/attempts/:id", studyEndpoint(db, secret, http.StatusOK, movePracticeAttempt))
	router.POST("/api/practice/attempts/:id/submit", studyEndpoint(db, secret, http.StatusOK, finishPracticeAttempt))
	router.PUT("/api/practice/attempts/:id/written/:question", studyEndpoint(db, secret, http.StatusOK, savePracticeWrittenAnswer))
	router.DELETE("/api/practice/attempts/:id", studyEndpoint(db, secret, http.StatusOK, deletePracticeResult))
}

func yearPracticeTitle(year int, choicesOnly bool) string {
	title := fmt.Sprintf("%d 年真题", year)
	if choicesOnly {
		title += " · 选择题"
	}
	return title
}

func listPracticePapers(_ *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	return readPracticePapers(ctx, tx, userID)
}

func readPracticePapers(ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	all := practicePaper{Key: "all", Title: "全部题目"}
	comprehensiveAll := practicePaper{Key: "comprehensive-all", Title: "全部综合题"}
	years, mine := []practicePaper{}, []practicePaper{}
	mixedYears, comprehensiveYears := []practicePaper{}, []practicePaper{}
	mixedCounts := make(map[int]int)
	attempts := []practiceAttemptSummary{}
	if err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM practice_question_detail d WHERE d.question_type<>'综合题' AND "+catalogScope).Scan(&all.Count); err != nil {
		return nil, err
	}
	err := scanPracticeRows(ctx, tx, "SELECT exam_year,COUNT(*),MIN(question_type='单选题') FROM practice_question_detail WHERE exam_year IS NOT NULL AND question_type<>'综合题' GROUP BY exam_year ORDER BY exam_year DESC", func(rows *sql.Rows) error {
		var year int
		var choicesOnly bool
		var paper practicePaper
		if err := rows.Scan(&year, &paper.Count, &choicesOnly); err != nil {
			return err
		}
		paper.Key, paper.Title = fmt.Sprintf("year-%d", year), yearPracticeTitle(year, choicesOnly)
		years = append(years, paper)
		mixedCounts[year] = paper.Count
		return nil
	})
	if err != nil {
		return nil, err
	}
	writtenByYear := make(map[int]int)
	err = scanPracticeRows(ctx, tx, "SELECT d.exam_year,d.question_id,("+catalogScope+") FROM practice_question_detail d WHERE d.question_type='综合题'", func(rows *sql.Rows) error {
		var year sql.NullInt64
		var id string
		var inCatalog bool
		if err := rows.Scan(&year, &id, &inCatalog); err != nil {
			return err
		}
		if exambank.WrittenPartCount(id) > 0 {
			if year.Valid {
				writtenByYear[int(year.Int64)]++
			}
			if inCatalog {
				comprehensiveAll.Count++
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	for year, count := range writtenByYear {
		mixedCounts[year] += count
		comprehensiveYears = append(comprehensiveYears, practicePaper{
			Key: fmt.Sprintf("comprehensive-year-%d", year), Title: fmt.Sprintf("%d 年真题 · 综合题", year), Count: count,
		})
	}
	for year, count := range mixedCounts {
		mixedYears = append(mixedYears, practicePaper{
			Key: fmt.Sprintf("mixed-year-%d", year), Title: yearPracticeTitle(year, false), Count: count,
		})
	}
	for _, papers := range [][]practicePaper{mixedYears, comprehensiveYears} {
		slices.SortFunc(papers, func(a, b practicePaper) int { return strings.Compare(b.Key, a.Key) })
	}
	err = scanPracticeRows(ctx, tx, "SELECT p.id,p.title,JSON_LENGTH(p.question_ids),p.time_limit_minutes,p.settings,"+
		"NOT EXISTS(SELECT 1 FROM practice_attempt a WHERE a.user_id=p.user_id AND a.paper_key=CONCAT('mine-',p.id) AND a.result_deleted_at IS NULL) "+
		"FROM practice_paper p WHERE p.user_id=? ORDER BY p.id DESC", func(rows *sql.Rows) error {
		var id int64
		var rawSettings []byte
		var paper practicePaper
		if err := rows.Scan(&id, &paper.Title, &paper.Count, &paper.TimeLimitMinutes, &rawSettings, &paper.Editable); err != nil {
			return err
		}
		settings, err := unmarshalPaperSettings(rawSettings)
		if err != nil {
			return err
		}
		paper.Settings = settings
		paper.Key = fmt.Sprintf("mine-%d", id)
		mine = append(mine, paper)
		return nil
	}, userID)
	if err != nil {
		return nil, err
	}
	// Number attempts before hiding deleted results so existing result links stay stable.
	err = scanPracticeRows(ctx, tx, "WITH rounds AS (SELECT id,ROW_NUMBER() OVER (PARTITION BY paper_key ORDER BY started_at,id) AS round_no "+
		"FROM practice_attempt WHERE user_id=?) "+
		"SELECT a.id,a.paper_key,rounds.round_no,JSON_LENGTH(a.question_ids),a.started_at,a.submitted_at,COUNT(r.id)+"+
		"(SELECT COUNT(*) FROM practice_written_answer w WHERE w.attempt_id=a.id)+"+
		"(SELECT COUNT(DISTINCT d.question_id) FROM practice_answer_draft d WHERE d.attempt_id=a.id "+
		"AND NOT EXISTS (SELECT 1 FROM answer_record prev WHERE prev.user_id=d.user_id AND prev.practice_round_id=d.attempt_id AND prev.question_id=d.question_id)),"+
		"COUNT(r.id),IF(a.submitted_at IS NULL AND JSON_UNQUOTE(JSON_EXTRACT(a.settings,'$.gradingMode'))='after_submit',0,COUNT(IF(r.is_correct,1,NULL))) "+
		"FROM rounds JOIN practice_attempt a ON a.id=rounds.id LEFT JOIN answer_record r ON r.user_id=a.user_id AND r.practice_round_id=a.id "+
		"WHERE a.result_deleted_at IS NULL GROUP BY a.id,rounds.round_no ORDER BY a.started_at DESC,a.id DESC", func(rows *sql.Rows) error {
		var attempt practiceAttemptSummary
		var started time.Time
		var submitted sql.NullTime
		if err := rows.Scan(&attempt.ID, &attempt.PaperKey, &attempt.Round, &attempt.Count, &started, &submitted, &attempt.Done, &attempt.ChoiceDone, &attempt.Correct); err != nil {
			return err
		}
		attempt.StartedAt = started.UnixMilli()
		if submitted.Valid {
			at := submitted.Time.UnixMilli()
			attempt.SubmittedAt = &at
		}
		attempts = append(attempts, attempt)
		return nil
	}, userID)
	mixedAll := practicePaper{Key: "mixed-all", Title: "全部题目", Count: all.Count + comprehensiveAll.Count}
	return gin.H{"all": all, "years": years, "mixedAll": mixedAll, "mixedYears": mixedYears, "comprehensiveAll": comprehensiveAll,
		"comprehensiveYears": comprehensiveYears, "mine": mine, "attempts": attempts}, err
}

func practiceCatalogIDs(ctx context.Context, tx *sql.Tx, year int, includeWritten bool) ([]string, bool, error) {
	var ids []string
	choicesOnly := true
	query := "SELECT d.question_id,d.question_type FROM practice_question_detail d WHERE "
	if !includeWritten {
		query += "d.question_type<>'综合题' AND "
	}
	var args []any
	if year == 0 {
		query += catalogScope + " ORDER BY d.sort_order,d.question_id"
	} else {
		// Some years restart numbering at 1 for written questions.
		query += "d.exam_year=? ORDER BY d.question_type='综合题',d.exam_number,d.sort_order,d.question_id"
		args = append(args, year)
	}
	err := scanPracticeRows(ctx, tx, query, func(rows *sql.Rows) error {
		var id, kind string
		if err := rows.Scan(&id, &kind); err != nil {
			return err
		}
		if kind == "综合题" && exambank.WrittenPartCount(id) == 0 {
			return nil
		}
		ids = append(ids, id)
		choicesOnly = choicesOnly && kind == "单选题"
		return nil
	}, args...)
	return ids, choicesOnly, err
}

func createPracticePaper(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	var input struct {
		Title            string
		QuestionIDs      []string
		RandomCount      int
		TimeLimitMinutes json.RawMessage
		Settings         json.RawMessage
	}
	if err := readStudyJSON(c, &input, false); err != nil {
		return nil, err
	}
	input.Title = strings.TrimSpace(input.Title)
	if err := new(paperCatalog).validateNew(ctx, tx, input.Title, input.QuestionIDs, input.RandomCount); err != nil {
		return nil, err
	}
	minutes, settings, err := practicePaperOptions(input.TimeLimitMinutes, input.Settings)
	if err != nil {
		return nil, err
	}
	if err := validatePaperSections(settings, input.QuestionIDs, input.RandomCount); err != nil {
		return nil, err
	}
	ids := input.QuestionIDs
	if input.RandomCount > 0 {
		rand.Shuffle(len(ids), func(i, j int) { ids[i], ids[j] = ids[j], ids[i] })
		ids = ids[:input.RandomCount]
	}
	return insertPracticePaperWithOptions(ctx, tx, userID, input.Title, ids, minutes, settings)
}

func insertPracticePaper(ctx context.Context, tx *sql.Tx, userID int64, title string, ids []string) (practicePaper, error) {
	return insertPracticePaperWithOptions(ctx, tx, userID, title, ids, nil, nil)
}

func (c *paperCatalog) validateNew(ctx context.Context, tx *sql.Tx, title string, ids []string, randomCount int) error {
	if n := utf8.RuneCountInString(title); n == 0 || n > 100 {
		return invalidStudy("请填写 1 至 100 字的试卷名称")
	}
	if len(ids) == 0 || randomCount < 0 || randomCount > len(ids) {
		return invalidStudy("请检查组卷题量")
	}
	return c.validate(ctx, tx, ids)
}

func practicePaperOptions(timeInput, settingsInput json.RawMessage) (*int, *practicePaperSettings, error) {
	var minutes *int
	if timeInput != nil && (json.Unmarshal(timeInput, &minutes) != nil || (minutes != nil && (*minutes < 1 || *minutes > 300))) {
		return nil, nil, invalidStudy("限时分钟数必须为 1 至 300 的整数")
	}
	settings, err := unmarshalPaperSettings(settingsInput)
	if err != nil {
		return nil, nil, invalidStudy("试卷设置格式无效")
	}
	if err := validatePaperSettings(settings); err != nil {
		return nil, nil, err
	}
	return minutes, settings, nil
}

func insertPracticePaperWithOptions(ctx context.Context, tx *sql.Tx, userID int64, title string, ids []string, minutes *int, settings *practicePaperSettings) (practicePaper, error) {
	questionIDs, err := json.Marshal(ids)
	if err != nil {
		return practicePaper{}, err
	}
	var rawSettings any
	if settings != nil {
		b, err := json.Marshal(settings)
		if err != nil {
			return practicePaper{}, err
		}
		rawSettings = b
	}
	result, err := tx.ExecContext(ctx, "INSERT INTO practice_paper (user_id,title,question_ids,time_limit_minutes,settings) VALUES (?,?,?,?,?)", userID, title, questionIDs, minutes, rawSettings)
	if err != nil {
		return practicePaper{}, err
	}
	id, err := result.LastInsertId()
	return practicePaper{
		Key:              fmt.Sprintf("mine-%d", id),
		Title:            title,
		Count:            len(ids),
		TimeLimitMinutes: minutes,
		Editable:         true,
		Settings:         settings,
	}, err
}

// A catalog belongs to one batch and transaction.
type paperCatalog struct {
	ids     []string
	allowed map[string]bool
}

func (c *paperCatalog) load(ctx context.Context, tx *sql.Tx) error {
	if c.allowed != nil {
		return nil
	}
	catalog, _, err := practiceCatalogIDs(ctx, tx, 0, true)
	if err != nil {
		return err
	}
	c.ids = catalog
	c.allowed = make(map[string]bool, len(catalog))
	for _, id := range catalog {
		c.allowed[id] = true
	}
	return nil
}

func (c *paperCatalog) validate(ctx context.Context, tx *sql.Tx, questionIDs []string) error {
	if err := c.load(ctx, tx); err != nil {
		return err
	}
	seen := make(map[string]bool, len(questionIDs))
	for _, id := range questionIDs {
		if !c.allowed[id] || seen[id] {
			return invalidStudy("题目不存在或重复，请重新选题")
		}
		seen[id] = true
	}
	return nil
}

func validatePaperSections(settings *practicePaperSettings, ids []string, randomCount int) error {
	if settings == nil || len(settings.Sections) == 0 {
		return nil
	}
	if randomCount != 0 {
		return invalidStudy("随机抽题不能同时指定固定分节")
	}
	for _, section := range settings.Sections {
		n := len(section.QuestionIDs)
		if n == 0 || n > len(ids) || !slices.Equal(ids[:n], section.QuestionIDs) {
			return invalidStudy("每节至少一道题，分节题号须按试卷顺序完整覆盖题单，不能重复或添加题号")
		}
		ids = ids[n:]
	}
	if len(ids) > 0 {
		return invalidStudy("分节遗漏了试卷中的题目")
	}
	return nil
}

func unmarshalPaperSettings(raw []byte) (*practicePaperSettings, error) {
	trimmed := strings.TrimSpace(string(raw))
	if trimmed == "" || trimmed == "null" {
		return nil, nil
	}
	var s practicePaperSettings
	if err := json.Unmarshal(raw, &s); err != nil {
		return nil, err
	}
	return &s, nil
}

func validatePaperSettings(s *practicePaperSettings) error {
	if s == nil {
		return nil
	}
	s.Description = strings.TrimSpace(s.Description)
	if utf8.RuneCountInString(s.Description) > 500 {
		return invalidStudy("试卷说明不能超过 500 字")
	}
	if len(s.Tags) > 10 {
		return invalidStudy("试卷标签最多 10 个")
	}
	seenTags := make(map[string]bool, len(s.Tags))
	cleanedTags := make([]string, 0, len(s.Tags))
	for _, t := range s.Tags {
		t = strings.TrimSpace(t)
		if t == "" || seenTags[t] {
			continue
		}
		if utf8.RuneCountInString(t) > 24 {
			return invalidStudy("单个标签不能超过 24 字")
		}
		seenTags[t] = true
		cleanedTags = append(cleanedTags, t)
	}
	s.Tags = cleanedTags
	if s.PassPercent < 0 || s.PassPercent > 100 {
		return invalidStudy("及格线百分比必须为 0 至 100 的整数")
	}
	if s.DefaultPoints < 0 || s.DefaultPoints > 100 {
		return invalidStudy("默认分值必须为 0 至 100 的整数")
	}
	for qid, pts := range s.Points {
		if pts < 0 || pts > 100 {
			return invalidStudy(fmt.Sprintf("题目 %s 分值必须为 0 至 100 的整数", qid))
		}
	}
	if s.GradingMode != "" && s.GradingMode != "instant" && s.GradingMode != "after_submit" {
		return invalidStudy("无效的判分模式")
	}
	for i := range s.Sections {
		s.Sections[i].Title = strings.TrimSpace(s.Sections[i].Title)
		if s.Sections[i].Title == "" {
			s.Sections[i].Title = fmt.Sprintf("第 %d 部分", i+1)
		} else if utf8.RuneCountInString(s.Sections[i].Title) > 60 {
			return invalidStudy("分节标题不能超过 60 字")
		}
	}
	return nil
}

func getPracticePaper(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	return readPersonalPracticePaper(ctx, tx, userID, c.Param("key"))
}

func readPersonalPracticePaper(ctx context.Context, tx *sql.Tx, userID int64, key string) (any, error) {
	if _, ok := personalPracticePaperID(key); !ok {
		return nil, sql.ErrNoRows
	}
	paper, ids, err := loadPracticePaper(ctx, tx, userID, key)
	if err != nil {
		return nil, err
	}
	var practiced bool
	if err := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM practice_attempt WHERE user_id=? AND paper_key=? AND result_deleted_at IS NULL)",
		userID, key).Scan(&practiced); err != nil {
		return nil, err
	}
	paper.Editable = !practiced
	return gin.H{
		"key":              paper.Key,
		"title":            paper.Title,
		"count":            paper.Count,
		"timeLimitMinutes": paper.TimeLimitMinutes,
		"editable":         paper.Editable,
		"settings":         paper.Settings,
		"questionIds":      ids,
	}, nil
}

func deletePracticePaper(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	return gin.H{"deleted": true}, removePersonalPracticePaper(ctx, tx, userID, c.Param("key"))
}

func removePersonalPracticePaper(ctx context.Context, tx *sql.Tx, userID int64, key string) error {
	id, ok := personalPracticePaperID(key)
	if !ok {
		return sql.ErrNoRows
	}
	res, err := tx.ExecContext(ctx, "DELETE FROM practice_paper WHERE id=? AND user_id=?", id, userID)
	if err != nil {
		return err
	}
	affected, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if affected == 0 {
		return sql.ErrNoRows
	}
	return nil
}

type practicePaperUpdate struct {
	Title            *string         `json:"title"`
	QuestionIDs      []string        `json:"questionIds"`
	Count            json.RawMessage `json:"count"`
	TimeLimitMinutes json.RawMessage `json:"timeLimitMinutes"`
	Settings         json.RawMessage `json:"settings"`
}

func updatePracticePaper(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	key := c.Param("key")
	if _, ok := personalPracticePaperID(key); !ok {
		return nil, sql.ErrNoRows
	}
	var input practicePaperUpdate
	if err := readStudyJSON(c, &input, false); err != nil {
		return nil, err
	}
	// Match the lock order in openPracticeAttempt so a concurrent start sees the saved paper.
	var active int64
	if err := tx.QueryRowContext(ctx, "SELECT id FROM "+userTable+" WHERE id=? FOR UPDATE", userID).Scan(&active); err != nil {
		return nil, err
	}
	paper, ids, err := new(paperCatalog).resolveUpdate(ctx, tx, userID, key, input)
	if err != nil {
		return nil, err
	}
	return paper, storePracticePaperUpdate(ctx, tx, userID, paper, ids)
}

func (c *paperCatalog) resolveUpdate(ctx context.Context, tx *sql.Tx, userID int64, key string, input practicePaperUpdate) (practicePaper, []string, error) {
	if input.Title == nil && input.QuestionIDs == nil && input.Count == nil && input.TimeLimitMinutes == nil && input.Settings == nil {
		return practicePaper{}, nil, invalidStudy("请选择要修改的试卷设置")
	}
	var nextTitle string
	if input.Title != nil {
		nextTitle = strings.TrimSpace(*input.Title)
		if n := utf8.RuneCountInString(nextTitle); n == 0 || n > 100 {
			return practicePaper{}, nil, invalidStudy("请填写 1 至 100 字的试卷名称")
		}
	}
	if input.QuestionIDs != nil {
		if len(input.QuestionIDs) == 0 {
			return practicePaper{}, nil, invalidStudy("请至少保留 1 道题目")
		}
		if err := c.validate(ctx, tx, input.QuestionIDs); err != nil {
			return practicePaper{}, nil, err
		}
	}
	var nextSettings *practicePaperSettings
	hasSettings := input.Settings != nil
	if hasSettings {
		parsed, err := unmarshalPaperSettings(input.Settings)
		if err != nil {
			return practicePaper{}, nil, invalidStudy("试卷设置格式无效")
		}
		if err := validatePaperSettings(parsed); err != nil {
			return practicePaper{}, nil, err
		}
		nextSettings = parsed
	}
	var count *int
	if input.Count != nil && (json.Unmarshal(input.Count, &count) != nil || count == nil || *count < 1) {
		return practicePaper{}, nil, invalidStudy("题目数量必须为正整数")
	}
	var minutes *int
	if input.TimeLimitMinutes != nil && (json.Unmarshal(input.TimeLimitMinutes, &minutes) != nil ||
		(minutes != nil && (*minutes < 1 || *minutes > 300))) {
		return practicePaper{}, nil, invalidStudy("限时分钟数必须为 1 至 300 的整数")
	}
	paper, ids, err := loadPracticePaper(ctx, tx, userID, key)
	if err != nil {
		return practicePaper{}, nil, err
	}
	var practiced bool
	if err := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM practice_attempt WHERE user_id=? AND paper_key=? AND result_deleted_at IS NULL)",
		userID, key).Scan(&practiced); err != nil {
		return practicePaper{}, nil, err
	}
	if practiced {
		return practicePaper{}, nil, conflictStudy("此试卷已有练习记录，无法编辑")
	}
	if input.Title != nil {
		paper.Title = nextTitle
	}
	if input.QuestionIDs != nil {
		ids = input.QuestionIDs
	} else if count != nil && *count != len(ids) {
		if *count > len(ids) {
			if err := c.load(ctx, tx); err != nil {
				return practicePaper{}, nil, err
			}
			catalog := c.ids
			if *count > len(catalog) {
				return practicePaper{}, nil, invalidStudy(fmt.Sprintf("题目数量不能超过 %d 题", max(len(ids), len(catalog))))
			}
			seen := make(map[string]bool, len(ids))
			for _, id := range ids {
				seen[id] = true
			}
			for _, id := range catalog {
				if !seen[id] {
					ids = append(ids, id)
				}
				if len(ids) == *count {
					break
				}
			}
		}
		ids = ids[:*count]
	}
	if input.TimeLimitMinutes != nil {
		paper.TimeLimitMinutes = minutes
	}
	if hasSettings {
		paper.Settings = nextSettings
	}
	if err := validatePaperSections(paper.Settings, ids, 0); err != nil {
		return practicePaper{}, nil, err
	}
	paper.Count, paper.Editable = len(ids), true
	return paper, ids, nil
}

func storePracticePaperUpdate(ctx context.Context, tx *sql.Tx, userID int64, paper practicePaper, ids []string) error {
	id, ok := personalPracticePaperID(paper.Key)
	if !ok {
		return sql.ErrNoRows
	}
	raw, err := json.Marshal(ids)
	if err != nil {
		return err
	}
	var rawSettings any
	if paper.Settings != nil {
		b, err := json.Marshal(paper.Settings)
		if err != nil {
			return err
		}
		rawSettings = b
	}
	_, err = tx.ExecContext(ctx, "UPDATE practice_paper SET title=?,question_ids=?,time_limit_minutes=?,settings=? WHERE id=? AND user_id=?",
		paper.Title, raw, paper.TimeLimitMinutes, rawSettings, id, userID)
	return err
}

func personalPracticePaperID(key string) (int64, bool) {
	value, ok := strings.CutPrefix(key, "mine-")
	id, err := strconv.ParseInt(value, 10, 64)
	return id, ok && err == nil && id > 0 && strconv.FormatInt(id, 10) == value
}

func loadPracticePaper(ctx context.Context, tx *sql.Tx, userID int64, key string) (practicePaper, []string, error) {
	paper := practicePaper{Key: key}
	if value, ok := strings.CutPrefix(key, "comprehensive-"); ok {
		return loadComprehensivePaper(ctx, tx, paper, value)
	}
	if id, ok := personalPracticePaperID(key); ok {
		var raw, rawSettings []byte
		err := tx.QueryRowContext(ctx, "SELECT title,question_ids,time_limit_minutes,settings FROM practice_paper WHERE user_id=? AND id=?", userID, id).
			Scan(&paper.Title, &raw, &paper.TimeLimitMinutes, &rawSettings)
		if err != nil {
			return paper, nil, err
		}
		var ids []string
		if err = json.Unmarshal(raw, &ids); err != nil {
			return paper, nil, err
		}
		settings, err := unmarshalPaperSettings(rawSettings)
		if err != nil {
			return paper, nil, err
		}
		paper.Settings = settings
		paper.Count = len(ids)
		return paper, ids, nil
	}
	year := 0
	mixed := strings.HasPrefix(key, "mixed-")
	if key == "all" || key == "mixed-all" {
		paper.Title = "全部题目"
	} else {
		value, ok := strings.CutPrefix(strings.TrimPrefix(key, "mixed-"), "year-")
		var err error
		year, err = strconv.Atoi(value)
		if !ok || err != nil || year < 1 || year > 9999 || strconv.Itoa(year) != value {
			return paper, nil, sql.ErrNoRows
		}
	}
	ids, choicesOnly, err := practiceCatalogIDs(ctx, tx, year, mixed)
	if year != 0 {
		paper.Title = yearPracticeTitle(year, !mixed && choicesOnly)
	}
	paper.Count = len(ids)
	return paper, ids, err
}

func openPracticeAttempt(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	key := c.Param("key")
	var active int64
	if err := tx.QueryRowContext(ctx, "SELECT id FROM "+userTable+" WHERE id=? FOR UPDATE", userID).Scan(&active); err != nil {
		return nil, err
	}
	var id string
	err := tx.QueryRowContext(ctx, "SELECT id FROM practice_attempt WHERE user_id=? AND active_paper_key=?", userID, key).Scan(&id)
	if err == nil {
		return gin.H{"id": id}, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	paper, ids, err := loadPracticePaper(ctx, tx, userID, key)
	if err != nil {
		return nil, err
	}
	if len(ids) == 0 {
		return nil, invalidStudy("这套试卷暂无题目")
	}
	attemptIDs := append([]string(nil), ids...)
	if paper.Settings != nil && paper.Settings.ShuffleQuestions && len(attemptIDs) > 1 {
		rand.Shuffle(len(attemptIDs), func(i, j int) { attemptIDs[i], attemptIDs[j] = attemptIDs[j], attemptIDs[i] })
	}
	raw, err := json.Marshal(attemptIDs)
	if err != nil {
		return nil, err
	}
	var rawSettings any
	if paper.Settings != nil {
		b, err := json.Marshal(paper.Settings)
		if err != nil {
			return nil, err
		}
		rawSettings = b
	}
	if err = tx.QueryRowContext(ctx, "SELECT UUID()").Scan(&id); err != nil {
		return nil, err
	}
	_, err = tx.ExecContext(ctx, "INSERT INTO practice_attempt (id,user_id,paper_key,paper_title,question_ids,started_at,time_limit_minutes,settings) VALUES (?,?,?,?,?,UTC_TIMESTAMP(3),?,?)",
		id, userID, key, paper.Title, raw, paper.TimeLimitMinutes, rawSettings)
	return gin.H{"id": id}, err
}

func getPracticeAttempt(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	attempt, err := readPracticeAttempt(ctx, tx, userID, c.Param("id"))
	if err != nil || c.Query("includeQuestions") != "true" {
		return attempt, err
	}
	questions, err := readPracticeAttemptQuestions(ctx, tx, attempt.QuestionIDs)
	if err != nil {
		return nil, err
	}
	return struct {
		*practiceAttempt
		Questions []catalogQuestion `json:"questions"`
	}{attempt, questions}, nil
}

func readPracticeAttemptQuestions(ctx context.Context, tx *sql.Tx, ids []string) ([]catalogQuestion, error) {
	questions := make([]catalogQuestion, 0, len(ids))
	if len(ids) == 0 {
		return questions, nil
	}
	args := make([]any, len(ids))
	for i, id := range ids {
		args[i] = id
	}
	byID := make(map[string]catalogQuestion, len(ids))
	err := scanPracticeRows(ctx, tx, catalogSelect+" WHERE q.id IN (?"+strings.Repeat(",?", len(ids)-1)+")", func(rows *sql.Rows) error {
		question, err := scanCatalogQuestion(rows)
		if err == nil {
			byID[question.ID] = question
		}
		return err
	}, args...)
	if err != nil {
		return nil, err
	}
	for _, id := range ids {
		question, ok := byID[id]
		if !ok {
			return nil, sql.ErrNoRows
		}
		questions = append(questions, question)
	}
	return questions, nil
}

func readPracticeAttempt(ctx context.Context, tx *sql.Tx, userID int64, id string) (*practiceAttempt, error) {
	attempt := practiceAttempt{practiceRound: practiceRound{ID: id}}
	var raw, rawSettings []byte
	var started time.Time
	err := tx.QueryRowContext(ctx, "SELECT paper_key,paper_title,question_ids,position,submitted_at IS NOT NULL,started_at,time_limit_minutes,settings FROM practice_attempt "+
		"WHERE id=? AND user_id=? AND result_deleted_at IS NULL",
		attempt.ID, userID).Scan(&attempt.Paper.Key, &attempt.Paper.Title, &raw, &attempt.Position, &attempt.Submitted, &started, &attempt.Paper.TimeLimitMinutes, &rawSettings)
	if err != nil {
		return nil, err
	}
	if err = json.Unmarshal(raw, &attempt.QuestionIDs); err != nil {
		return nil, err
	}
	settings, err := unmarshalPaperSettings(rawSettings)
	if err != nil {
		return nil, err
	}
	attempt.Paper.Settings = settings
	attempt.Paper.Count = len(attempt.QuestionIDs)
	if strings.HasPrefix(attempt.Paper.Key, "mixed-year-") {
		attempt.Paper.Title = strings.TrimSuffix(attempt.Paper.Title, " · 全部")
	}
	if minutes := attempt.Paper.TimeLimitMinutes; minutes != nil {
		deadline := started.Add(time.Duration(*minutes) * time.Minute).UnixMilli()
		attempt.DeadlineAt = &deadline
		attempt.ServerNow = time.Now().UnixMilli()
	}
	attempt.Answers, err = readPracticeAnswers(ctx, tx, userID, &attempt.ID)
	if err == nil && !attempt.Submitted && settings != nil && settings.GradingMode == "after_submit" {
		for questionID, answer := range attempt.Answers {
			answer.OK = nil
			attempt.Answers[questionID] = answer
		}
		err = scanPracticeRows(ctx, tx, "SELECT d.question_id,d.chosen,d.created_at FROM practice_answer_draft d "+
			"JOIN (SELECT MAX(id) AS id FROM practice_answer_draft WHERE attempt_id=? GROUP BY question_id) latest ON latest.id=d.id",
			func(rows *sql.Rows) error {
				var questionID, chosen string
				var at time.Time
				if err := rows.Scan(&questionID, &chosen, &at); err != nil {
					return err
				}
				attempt.Answers[questionID] = practiceAnswer{Pick: chosen, At: at.UTC().UnixMilli()}
				return nil
			}, attempt.ID)
	}
	if err == nil && slices.ContainsFunc(attempt.QuestionIDs, func(id string) bool {
		return exambank.WrittenPartCount(id) > 0
	}) {
		attempt.Written, err = readPracticeWrittenAnswers(ctx, tx, attempt.ID)
	}
	return &attempt, err
}

func lockOpenPracticeAttempt(ctx context.Context, tx *sql.Tx, userID int64, id string) ([]string, error) {
	var raw []byte
	var submitted bool
	var deadline sql.NullTime
	err := tx.QueryRowContext(ctx, "SELECT question_ids,submitted_at IS NOT NULL,TIMESTAMPADD(MINUTE,time_limit_minutes,started_at) FROM practice_attempt "+
		"WHERE id=? AND user_id=? AND result_deleted_at IS NULL FOR UPDATE", id, userID).
		Scan(&raw, &submitted, &deadline)
	if err != nil {
		return nil, err
	}
	if submitted {
		return nil, conflictStudy("此轮练习已交卷")
	}
	if deadline.Valid && !time.Now().Before(deadline.Time) {
		return nil, conflictStudy("练习时间已到，请交卷查看结果")
	}
	var ids []string
	if err = json.Unmarshal(raw, &ids); err != nil {
		return nil, err
	}
	return ids, nil
}

func validatePracticeAnswerRound(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64, id, questionID string) (bool, error) {
	var submitted, included, expired, deferred bool
	err := tx.QueryRowContext(ctx, "SELECT submitted_at IS NOT NULL,JSON_CONTAINS(question_ids,JSON_QUOTE(?)),"+
		"COALESCE(TIMESTAMPADD(MINUTE,time_limit_minutes,started_at)<=UTC_TIMESTAMP(3),FALSE),"+
		"COALESCE(JSON_UNQUOTE(JSON_EXTRACT(settings,'$.gradingMode')),'instant')='after_submit' "+
		"FROM practice_attempt WHERE id=? AND user_id=? AND result_deleted_at IS NULL FOR UPDATE", questionID, id, userID).
		Scan(&submitted, &included, &expired, &deferred)
	if errors.Is(err, sql.ErrNoRows) {
		legacy, err := readActivePracticeRound(ctx, tx, userID)
		if err == nil && (!legacy.Valid || legacy.String != id) {
			c.JSON(http.StatusConflict, response{Code: 40903, Message: "练习轮次不存在，请刷新后继续"})
		}
		return false, err
	}
	if err != nil {
		return false, err
	}
	if !included {
		badAccountInput(c, "题目不在本轮试卷中")
		return false, nil
	}
	if submitted {
		c.JSON(http.StatusConflict, response{Code: 40903, Message: "本轮已交卷，请刷新查看"})
		return false, nil
	}
	if expired {
		c.JSON(http.StatusConflict, response{Code: 40903, Message: "练习时间已到，请交卷查看结果"})
		return false, nil
	}
	if deferred {
		return true, nil
	}
	var alreadyAnswered bool
	err = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM answer_record WHERE user_id=? AND practice_round_id=? AND question_id=?)",
		userID, id, questionID).Scan(&alreadyAnswered)
	if err == nil && alreadyAnswered {
		c.JSON(http.StatusConflict, response{Code: 40903, Message: "本轮已交卷或该题已作答，请刷新查看"})
	}
	return false, err
}

func movePracticeAttempt(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	var input struct{ Position *int }
	if err := readStudyJSON(c, &input, false); err != nil {
		return nil, err
	}
	id := c.Param("id")
	ids, err := lockOpenPracticeAttempt(ctx, tx, userID, id)
	if err != nil {
		return nil, err
	}
	if input.Position == nil || *input.Position < 0 || *input.Position >= len(ids) {
		return nil, invalidStudy("题号超出本轮范围")
	}
	_, err = tx.ExecContext(ctx, "UPDATE practice_attempt SET position=? WHERE id=?", *input.Position, id)
	return gin.H{"position": *input.Position}, err
}

func finishPracticeAttempt(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	id := c.Param("id")
	var submitted bool
	var gradingMode string
	var source practiceWrongSource
	var deadline sql.NullTime
	err := tx.QueryRowContext(ctx,
		"SELECT submitted_at IS NOT NULL,TIMESTAMPADD(MINUTE,time_limit_minutes,started_at),paper_key,paper_title, COALESCE(JSON_UNQUOTE(JSON_EXTRACT(settings,'$.gradingMode')),'instant') "+
			"FROM practice_attempt WHERE id=? AND user_id=? AND result_deleted_at IS NULL FOR UPDATE",
		id, userID,
	).Scan(&submitted, &deadline, &source.Key, &source.Title, &gradingMode)
	if err != nil {
		return nil, err
	}
	if !submitted {
		now := time.Now().UTC().Truncate(time.Millisecond)
		if c.Query("automatic") == "true" {
			if !deadline.Valid {
				return nil, invalidStudy("此轮练习未设置时限")
			}
			if now.Before(deadline.Time) {
				return gin.H{"submitted": false, "remainingMs": deadline.Time.Sub(now).Milliseconds()}, nil
			}
		}
		if _, err = tx.ExecContext(ctx, "UPDATE practice_attempt SET submitted_at=? WHERE id=?", now, id); err != nil {
			return nil, err
		}
		if gradingMode == "after_submit" {
			if err = finalizePracticeDrafts(ctx, tx, userID, id, now); err != nil {
				return nil, err
			}
			var auto bool
			if err = tx.QueryRowContext(ctx, "SELECT COALESCE((SELECT wrongbook_auto FROM user_setting WHERE user_id=?),1)", userID).Scan(&auto); err != nil {
				return nil, err
			}
			var cleared []any
			var wrongs []wrongBookEvent
			err = scanPracticeRows(ctx, tx,
				"SELECT r.question_id,r.chosen,r.is_correct FROM answer_record r "+
					"JOIN (SELECT MAX(id) AS id FROM answer_record WHERE user_id=? AND practice_round_id=? GROUP BY question_id) latest ON latest.id=r.id ORDER BY r.question_id",
				func(rows *sql.Rows) error {
					var questionID, chosen string
					var correct bool
					if err := rows.Scan(&questionID, &chosen, &correct); err != nil {
						return err
					}
					if correct {
						cleared = append(cleared, questionID)
					} else if auto {
						wrongs = append(wrongs, wrongBookEvent{userID, questionID, chosen, now, source})
					}
					return nil
				}, userID, id)
			if err != nil {
				return nil, err
			}
			for len(cleared) > 0 {
				n := min(wrongBatchSize, len(cleared))
				if _, err = clearPracticeWrongs(ctx, tx, userID, cleared[:n]); err != nil {
					return nil, err
				}
				cleared = cleared[n:]
			}
			for len(wrongs) > 0 {
				n := min(wrongBatchSize, len(wrongs))
				if _, err = writeWrongEvents(ctx, tx, wrongs[:n]); err != nil {
					return nil, err
				}
				wrongs = wrongs[n:]
			}
		}
	}
	answers, err := readPracticeAnswers(ctx, tx, userID, &id)
	if err != nil {
		return nil, err
	}
	written, err := readPracticeWrittenAnswers(ctx, tx, id)
	if err != nil {
		return nil, err
	}
	return gin.H{"submitted": true, "answers": answers, "written": written}, nil
}

func finalizePracticeDrafts(ctx context.Context, tx *sql.Tx, userID int64, id string, at time.Time) error {
	// In-progress papers created before the draft table may already have a recorded choice.
	if _, err := tx.ExecContext(ctx, "DELETE r FROM answer_record r JOIN practice_answer_draft d "+
		"ON d.attempt_id=r.practice_round_id AND d.question_id=r.question_id AND d.user_id=r.user_id "+
		"WHERE r.user_id=? AND r.practice_round_id=?", userID, id); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, "INSERT INTO answer_record (user_id, question_id, submission_id, chosen, is_correct, created_at, practice_round_id) "+
		"SELECT d.user_id,d.question_id,d.submission_id,d.chosen,d.chosen=q.answer,?,d.attempt_id "+
		"FROM practice_answer_draft d JOIN practice_question q ON q.id=d.question_id "+
		"JOIN (SELECT MAX(id) AS id FROM practice_answer_draft WHERE attempt_id=? GROUP BY question_id) latest ON latest.id=d.id",
		at, id); err != nil {
		return err
	}
	_, err := tx.ExecContext(ctx, "DELETE FROM practice_answer_draft WHERE attempt_id=?", id)
	return err
}

func deletePracticeResult(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	result, err := tx.ExecContext(ctx, "UPDATE practice_attempt SET result_deleted_at=UTC_TIMESTAMP(3) "+
		"WHERE id=? AND user_id=? AND submitted_at IS NOT NULL AND result_deleted_at IS NULL", c.Param("id"), userID)
	if err != nil {
		return nil, err
	}
	changed, err := result.RowsAffected()
	if err != nil {
		return nil, err
	}
	if changed == 0 {
		return nil, sql.ErrNoRows
	}
	return gin.H{"deleted": true}, nil
}
