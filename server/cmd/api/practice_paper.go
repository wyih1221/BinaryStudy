package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"math/rand/v2"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
)

type practicePaper struct {
	Key              string `json:"key"`
	Title            string `json:"title"`
	Count            int    `json:"count"`
	TimeLimitMinutes *int   `json:"timeLimitMinutes"`
	Editable         bool   `json:"editable"`
}

type practiceAttemptSummary struct {
	ID          string `json:"id"`
	PaperKey    string `json:"paperKey"`
	Count       int    `json:"count"`
	StartedAt   int64  `json:"startedAt"`
	SubmittedAt *int64 `json:"submittedAt"`
	Done        int    `json:"done"`
	Correct     int    `json:"correct"`
}

type practiceAttempt struct {
	practiceRound
	Paper       practicePaper `json:"paper"`
	QuestionIDs []string      `json:"questionIds"`
	Position    int           `json:"position"`
	Submitted   bool          `json:"submitted"`
	DeadlineAt  *int64        `json:"deadlineAt"`
}

func practicePaperRoutes(router *gin.Engine, db *sql.DB, secret []byte) {
	router.GET("/api/practice/papers", studyEndpoint(db, secret, http.StatusOK, listPracticePapers))
	router.POST("/api/practice/papers", studyEndpoint(db, secret, http.StatusCreated, createPracticePaper))
	router.GET("/api/practice/papers/:key", studyEndpoint(db, secret, http.StatusOK, getPracticePaper))
	router.PATCH("/api/practice/papers/:key", studyEndpoint(db, secret, http.StatusOK, updatePracticePaper))
	router.POST("/api/practice/papers/:key/attempts", studyEndpoint(db, secret, http.StatusOK, openPracticeAttempt))
	router.GET("/api/practice/attempts/:id", studyEndpoint(db, secret, http.StatusOK, getPracticeAttempt))
	router.PATCH("/api/practice/attempts/:id", studyEndpoint(db, secret, http.StatusOK, movePracticeAttempt))
	router.POST("/api/practice/attempts/:id/submit", studyEndpoint(db, secret, http.StatusOK, finishPracticeAttempt))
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
	all := practicePaper{Key: "all", Title: "全部题目"}
	years, mine := []practicePaper{}, []practicePaper{}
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
		return nil
	})
	if err != nil {
		return nil, err
	}
	err = scanPracticeRows(ctx, tx, "SELECT p.id,p.title,JSON_LENGTH(p.question_ids),p.time_limit_minutes,"+
		"NOT EXISTS(SELECT 1 FROM practice_attempt a WHERE a.user_id=p.user_id AND a.paper_key=CONCAT('mine-',p.id)) "+
		"FROM practice_paper p WHERE p.user_id=? ORDER BY p.id DESC", func(rows *sql.Rows) error {
		var id int64
		var paper practicePaper
		if err := rows.Scan(&id, &paper.Title, &paper.Count, &paper.TimeLimitMinutes, &paper.Editable); err != nil {
			return err
		}
		paper.Key = fmt.Sprintf("mine-%d", id)
		mine = append(mine, paper)
		return nil
	}, userID)
	if err != nil {
		return nil, err
	}
	err = scanPracticeRows(ctx, tx, "SELECT a.id,a.paper_key,JSON_LENGTH(a.question_ids),a.started_at,a.submitted_at,COUNT(r.id),COUNT(IF(r.is_correct,1,NULL)) "+
		"FROM practice_attempt a LEFT JOIN answer_record r ON r.user_id=a.user_id AND r.practice_round_id=a.id "+
		"WHERE a.user_id=? AND a.result_deleted_at IS NULL GROUP BY a.id ORDER BY a.started_at DESC,a.id DESC", func(rows *sql.Rows) error {
		var attempt practiceAttemptSummary
		var started time.Time
		var submitted sql.NullTime
		if err := rows.Scan(&attempt.ID, &attempt.PaperKey, &attempt.Count, &started, &submitted, &attempt.Done, &attempt.Correct); err != nil {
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
	return gin.H{"all": all, "years": years, "mine": mine, "attempts": attempts}, err
}

func practiceCatalogIDs(ctx context.Context, tx *sql.Tx, year int) ([]string, bool, error) {
	var ids []string
	choicesOnly := true
	query := "SELECT d.question_id,d.question_type FROM practice_question_detail d WHERE d.question_type<>'综合题' AND "
	var args []any
	if year == 0 {
		query += catalogScope + " ORDER BY d.sort_order,d.question_id"
	} else {
		query += "d.exam_year=? ORDER BY d.exam_number,d.sort_order,d.question_id"
		args = append(args, year)
	}
	err := scanPracticeRows(ctx, tx, query, func(rows *sql.Rows) error {
		var id, kind string
		if err := rows.Scan(&id, &kind); err != nil {
			return err
		}
		ids = append(ids, id)
		choicesOnly = choicesOnly && kind == "单选题"
		return nil
	}, args...)
	return ids, choicesOnly, err
}

func createPracticePaper(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	var input struct {
		Title       string
		QuestionIDs []string
		RandomCount int
	}
	if err := readStudyJSON(c, &input, false); err != nil {
		return nil, err
	}
	input.Title = strings.TrimSpace(input.Title)
	if n := utf8.RuneCountInString(input.Title); n == 0 || n > 100 {
		return nil, invalidStudy("请填写 1 至 100 字的试卷名称")
	}
	if len(input.QuestionIDs) == 0 || input.RandomCount < 0 || input.RandomCount > len(input.QuestionIDs) {
		return nil, invalidStudy("请检查组卷题量")
	}
	if err := validateCatalogQuestionIDs(ctx, tx, input.QuestionIDs); err != nil {
		return nil, err
	}
	ids := input.QuestionIDs
	if input.RandomCount > 0 {
		rand.Shuffle(len(ids), func(i, j int) { ids[i], ids[j] = ids[j], ids[i] })
		ids = ids[:input.RandomCount]
	}
	questionIDs, err := json.Marshal(ids)
	if err != nil {
		return nil, err
	}
	result, err := tx.ExecContext(ctx, "INSERT INTO practice_paper (user_id,title,question_ids) VALUES (?,?,?)", userID, input.Title, questionIDs)
	if err != nil {
		return nil, err
	}
	id, err := result.LastInsertId()
	return practicePaper{Key: fmt.Sprintf("mine-%d", id), Title: input.Title, Count: len(ids), Editable: true}, err
}

func validateCatalogQuestionIDs(ctx context.Context, tx *sql.Tx, questionIDs []string) error {
	catalog, _, err := practiceCatalogIDs(ctx, tx, 0)
	if err != nil {
		return err
	}
	allowed := make(map[string]bool, len(catalog))
	for _, id := range catalog {
		allowed[id] = true
	}
	for _, id := range questionIDs {
		if !allowed[id] {
			return invalidStudy("题目不存在或重复，请重新选题")
		}
		delete(allowed, id)
	}
	return nil
}

func getPracticePaper(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	key := c.Param("key")
	if _, ok := personalPracticePaperID(key); !ok {
		return nil, sql.ErrNoRows
	}
	paper, ids, err := loadPracticePaper(ctx, tx, userID, key)
	if err != nil {
		return nil, err
	}
	var practiced bool
	if err := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM practice_attempt WHERE user_id=? AND paper_key=?)",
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
		"questionIds":      ids,
	}, nil
}

func updatePracticePaper(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	key := c.Param("key")
	id, ok := personalPracticePaperID(key)
	if !ok {
		return nil, sql.ErrNoRows
	}
	var input struct {
		Title            *string
		QuestionIDs      []string
		Count            json.RawMessage
		TimeLimitMinutes json.RawMessage
	}
	if err := readStudyJSON(c, &input, false); err != nil {
		return nil, err
	}
	if input.Title == nil && input.QuestionIDs == nil && input.Count == nil && input.TimeLimitMinutes == nil {
		return nil, invalidStudy("请选择要修改的试卷设置")
	}
	var nextTitle string
	if input.Title != nil {
		nextTitle = strings.TrimSpace(*input.Title)
		if n := utf8.RuneCountInString(nextTitle); n == 0 || n > 100 {
			return nil, invalidStudy("请填写 1 至 100 字的试卷名称")
		}
	}
	if input.QuestionIDs != nil {
		if len(input.QuestionIDs) == 0 {
			return nil, invalidStudy("请至少保留 1 道题目")
		}
		if err := validateCatalogQuestionIDs(ctx, tx, input.QuestionIDs); err != nil {
			return nil, err
		}
	}
	var count *int
	if input.Count != nil && (json.Unmarshal(input.Count, &count) != nil || count == nil || *count < 1) {
		return nil, invalidStudy("题目数量必须为正整数")
	}
	var minutes *int
	if input.TimeLimitMinutes != nil && (json.Unmarshal(input.TimeLimitMinutes, &minutes) != nil ||
		(minutes != nil && (*minutes < 1 || *minutes > 300))) {
		return nil, invalidStudy("限时分钟数必须为 1 至 300 的整数")
	}
	// Match the lock order in openPracticeAttempt so a concurrent start sees the saved paper.
	var active int64
	if err := tx.QueryRowContext(ctx, "SELECT id FROM "+userTable+" WHERE id=? FOR UPDATE", userID).Scan(&active); err != nil {
		return nil, err
	}
	paper, ids, err := loadPracticePaper(ctx, tx, userID, key)
	if err != nil {
		return nil, err
	}
	var practiced bool
	if err := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM practice_attempt WHERE user_id=? AND paper_key=?)",
		userID, key).Scan(&practiced); err != nil {
		return nil, err
	}
	if practiced {
		return nil, conflictStudy("此试卷已有练习记录，无法编辑")
	}
	if input.Title != nil {
		paper.Title = nextTitle
	}
	if input.QuestionIDs != nil {
		ids = input.QuestionIDs
	} else if count != nil && *count != len(ids) {
		if *count > len(ids) {
			catalog, _, err := practiceCatalogIDs(ctx, tx, 0)
			if err != nil {
				return nil, err
			}
			if *count > len(catalog) {
				return nil, invalidStudy(fmt.Sprintf("题目数量不能超过 %d 题", max(len(ids), len(catalog))))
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
	raw, err := json.Marshal(ids)
	if err != nil {
		return nil, err
	}
	_, err = tx.ExecContext(ctx, "UPDATE practice_paper SET title=?,question_ids=?,time_limit_minutes=? WHERE id=? AND user_id=?",
		paper.Title, raw, paper.TimeLimitMinutes, id, userID)
	paper.Count, paper.Editable = len(ids), true
	return paper, err
}

func personalPracticePaperID(key string) (int64, bool) {
	value, ok := strings.CutPrefix(key, "mine-")
	id, err := strconv.ParseInt(value, 10, 64)
	return id, ok && err == nil && id > 0 && strconv.FormatInt(id, 10) == value
}

func loadPracticePaper(ctx context.Context, tx *sql.Tx, userID int64, key string) (practicePaper, []string, error) {
	paper := practicePaper{Key: key}
	if id, ok := personalPracticePaperID(key); ok {
		var raw []byte
		err := tx.QueryRowContext(ctx, "SELECT title,question_ids,time_limit_minutes FROM practice_paper WHERE user_id=? AND id=?", userID, id).
			Scan(&paper.Title, &raw, &paper.TimeLimitMinutes)
		if err != nil {
			return paper, nil, err
		}
		var ids []string
		err = json.Unmarshal(raw, &ids)
		paper.Count = len(ids)
		return paper, ids, err
	}
	year := 0
	if key == "all" {
		paper.Title = "全部题目"
	} else {
		value, ok := strings.CutPrefix(key, "year-")
		var err error
		year, err = strconv.Atoi(value)
		if !ok || err != nil || year < 1 || year > 9999 || strconv.Itoa(year) != value {
			return paper, nil, sql.ErrNoRows
		}
	}
	ids, choicesOnly, err := practiceCatalogIDs(ctx, tx, year)
	if year != 0 {
		paper.Title = yearPracticeTitle(year, choicesOnly)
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
	raw, err := json.Marshal(ids)
	if err != nil {
		return nil, err
	}
	if err = tx.QueryRowContext(ctx, "SELECT UUID()").Scan(&id); err != nil {
		return nil, err
	}
	_, err = tx.ExecContext(ctx, "INSERT INTO practice_attempt (id,user_id,paper_key,paper_title,question_ids,started_at,time_limit_minutes) VALUES (?,?,?,?,?,UTC_TIMESTAMP(3),?)",
		id, userID, key, paper.Title, raw, paper.TimeLimitMinutes)
	return gin.H{"id": id}, err
}

func getPracticeAttempt(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	attempt := practiceAttempt{practiceRound: practiceRound{ID: c.Param("id")}}
	var raw []byte
	var started time.Time
	err := tx.QueryRowContext(ctx, "SELECT paper_key,paper_title,question_ids,position,submitted_at IS NOT NULL,started_at,time_limit_minutes FROM practice_attempt "+
		"WHERE id=? AND user_id=? AND result_deleted_at IS NULL",
		attempt.ID, userID).Scan(&attempt.Paper.Key, &attempt.Paper.Title, &raw, &attempt.Position, &attempt.Submitted, &started, &attempt.Paper.TimeLimitMinutes)
	if err != nil {
		return nil, err
	}
	if err = json.Unmarshal(raw, &attempt.QuestionIDs); err != nil {
		return nil, err
	}
	attempt.Paper.Count = len(attempt.QuestionIDs)
	if minutes := attempt.Paper.TimeLimitMinutes; minutes != nil {
		deadline := started.Add(time.Duration(*minutes) * time.Minute).UnixMilli()
		attempt.DeadlineAt = &deadline
	}
	attempt.Answers, err = readPracticeAnswers(ctx, tx, userID, &attempt.ID)
	return attempt, err
}

func lockPracticeAttempt(ctx context.Context, tx *sql.Tx, userID int64, id string) (raw []byte, submitted bool, err error) {
	err = tx.QueryRowContext(ctx, "SELECT question_ids,submitted_at IS NOT NULL FROM practice_attempt "+
		"WHERE id=? AND user_id=? AND result_deleted_at IS NULL FOR UPDATE", id, userID).
		Scan(&raw, &submitted)
	return
}

func validatePracticeAnswerRound(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64, id, questionID string) error {
	var submitted, included, expired bool
	err := tx.QueryRowContext(ctx, "SELECT submitted_at IS NOT NULL,JSON_CONTAINS(question_ids,JSON_QUOTE(?)),"+
		"COALESCE(TIMESTAMPADD(MINUTE,time_limit_minutes,started_at)<=UTC_TIMESTAMP(3),FALSE) "+
		"FROM practice_attempt WHERE id=? AND user_id=? FOR UPDATE", questionID, id, userID).Scan(&submitted, &included, &expired)
	if errors.Is(err, sql.ErrNoRows) {
		legacy, err := readActivePracticeRound(ctx, tx, userID)
		if err == nil && (!legacy.Valid || legacy.String != id) {
			c.JSON(http.StatusConflict, response{Code: 40903, Message: "练习轮次不存在，请刷新后继续"})
		}
		return err
	}
	if err != nil {
		return err
	}
	if !included {
		badAccountInput(c, "题目不在本轮试卷中")
		return nil
	}
	if !submitted && expired {
		c.JSON(http.StatusConflict, response{Code: 40903, Message: "练习时间已到，请交卷查看结果"})
		return nil
	}
	var alreadyAnswered bool
	err = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM answer_record WHERE user_id=? AND practice_round_id=? AND question_id=?)",
		userID, id, questionID).Scan(&alreadyAnswered)
	if err == nil && (submitted || alreadyAnswered) {
		c.JSON(http.StatusConflict, response{Code: 40903, Message: "本轮已交卷或该题已作答，请刷新查看"})
	}
	return err
}

func movePracticeAttempt(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	var input struct{ Position *int }
	if err := readStudyJSON(c, &input, false); err != nil {
		return nil, err
	}
	id := c.Param("id")
	raw, submitted, err := lockPracticeAttempt(ctx, tx, userID, id)
	if err != nil {
		return nil, err
	}
	if submitted {
		return nil, conflictStudy("此轮练习已交卷")
	}
	var ids []string
	if err = json.Unmarshal(raw, &ids); err != nil {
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
	_, submitted, err := lockPracticeAttempt(ctx, tx, userID, id)
	if err != nil {
		return nil, err
	}
	if !submitted {
		_, err = tx.ExecContext(ctx, "UPDATE practice_attempt SET submitted_at=UTC_TIMESTAMP(3) WHERE id=?", id)
	}
	return gin.H{"submitted": true}, err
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
