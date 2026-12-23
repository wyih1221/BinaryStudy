package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
)

type customOption struct {
	Key  string `json:"key"`
	Text string `json:"text"`
}

type customContent struct {
	Options         []customOption `json:"options,omitempty"`
	Answer          string         `json:"answer,omitempty"`
	Analysis        string         `json:"analysis"`
	ReferenceAnswer string         `json:"referenceAnswer,omitempty"`
	ScorePoints     []string       `json:"scorePoints,omitempty"`
	Topics          []string       `json:"topics"`
	Source          string         `json:"source,omitempty"`
}

type customQuestionInput struct {
	Type       string `json:"type"`
	Subject    string `json:"subject"`
	Difficulty int    `json:"difficulty"`
	Stem       string `json:"stem"`
	customContent
}

type customQuestion struct {
	ID int64 `json:"id"`
	customQuestionInput
	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
}

type customQuestionAction func(*gin.Context, context.Context, *sql.Tx, int64) (any, error)

type customInputError string

func (err customInputError) Error() string { return string(err) }

const selectCustomQuestion = "SELECT id,question_type,subject,difficulty,stem,content,created_at,updated_at FROM custom_question"

func customQuestionRoutes(router *gin.Engine, db *sql.DB, secret []byte) {
	router.GET("/api/me/questions", customQuestionEndpoint(db, secret, http.StatusOK, listCustomQuestions))
	router.GET("/api/me/questions/:id", customQuestionEndpoint(db, secret, http.StatusOK, readCustomQuestion))
	router.POST("/api/questions", customQuestionEndpoint(db, secret, http.StatusCreated, createCustomQuestion))
	router.PATCH("/api/questions/:id", customQuestionEndpoint(db, secret, http.StatusOK, updateCustomQuestion))
	router.DELETE("/api/questions/:id", customQuestionEndpoint(db, secret, http.StatusOK, deleteCustomQuestion))
}

func customQuestionEndpoint(db *sql.DB, secret []byte, status int, action customQuestionAction) gin.HandlerFunc {
	return func(c *gin.Context) {
		owner, version, ok := authenticate(c, secret)
		if !ok {
			unauthorized(c)
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
		defer cancel()
		tx, err := db.BeginTx(ctx, nil)
		if err != nil {
			customQuestionFailure(c, err)
			return
		}
		defer tx.Rollback()
		query := "SELECT 1 FROM " + userTable + " WHERE id=? AND session_version=? AND deleted_at IS NULL"
		if c.Request.Method != http.MethodGet {
			query += " FOR UPDATE"
		}
		var active int
		if err = tx.QueryRowContext(ctx, query, owner, version).Scan(&active); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				unauthorized(c)
			} else {
				customQuestionFailure(c, err)
			}
			return
		}
		data, err := action(c, ctx, tx, owner)
		if err == nil {
			err = tx.Commit()
		}
		if err != nil {
			customQuestionFailure(c, err)
			return
		}
		c.JSON(status, response{Data: data})
	}
}

func customQuestionFailure(c *gin.Context, err error) {
	var inputErr customInputError
	switch {
	case errors.As(err, &inputErr):
		badAccountInput(c, inputErr.Error())
	case errors.Is(err, sql.ErrNoRows):
		c.JSON(http.StatusNotFound, response{Code: 40401, Message: "题目不存在"})
	default:
		log.Printf("custom question operation: %v", err)
		c.JSON(http.StatusInternalServerError, response{Code: 50001, Message: "自建题库暂时无法操作，请稍后重试"})
	}
}

func normalizeCustomQuestion(q *customQuestionInput) error {
	q.Type = strings.TrimSpace(q.Type)
	q.Subject = strings.TrimSpace(q.Subject)
	q.Stem = strings.TrimSpace(q.Stem)
	q.Answer = strings.TrimSpace(q.Answer)
	q.Analysis = strings.TrimSpace(q.Analysis)
	q.ReferenceAnswer = strings.TrimSpace(q.ReferenceAnswer)
	q.Source = strings.TrimSpace(q.Source)
	switch q.Subject {
	case "数据结构", "计算机组成原理", "操作系统", "计算机网络":
	default:
		return customInputError("请选择 408 科目")
	}
	if q.Stem == "" || utf8.RuneCountInString(q.Stem) > 8000 ||
		utf8.RuneCountInString(q.Analysis) > 8000 || utf8.RuneCountInString(q.Source) > 500 || q.Difficulty < 1 || q.Difficulty > 5 {
		return customInputError("请检查题干、解析、来源或难度（1 至 5）")
	}
	if len(q.Topics) == 0 || len(q.Topics) > 20 {
		return customInputError("请填写 1 至 20 个知识点")
	}
	seen := map[string]bool{}
	for i, topic := range q.Topics {
		topic = strings.TrimSpace(topic)
		key := strings.ToLower(topic)
		if topic == "" || utf8.RuneCountInString(topic) > 64 || seen[key] {
			return customInputError("知识点不能为空、重复或超过 64 个字符")
		}
		seen[key] = true
		q.Topics[i] = topic
	}
	switch q.Type {
	case "choice":
		if len(q.Options) < 2 || len(q.Options) > 6 {
			return customInputError("单选题需要 2 至 6 个选项")
		}
		validAnswer := false
		for i, opt := range q.Options {
			expected := string('A' + rune(i))
			q.Options[i] = customOption{Key: strings.ToUpper(strings.TrimSpace(opt.Key)), Text: strings.TrimSpace(opt.Text)}
			if q.Options[i].Key != expected || q.Options[i].Text == "" || utf8.RuneCountInString(q.Options[i].Text) > 1000 {
				return customInputError("选项需按 A、B、C 等顺序填写且内容不能为空")
			}
			validAnswer = validAnswer || q.Options[i].Key == strings.ToUpper(q.Answer)
		}
		if !validAnswer {
			return customInputError("请选择一个有效的正确选项")
		}
		q.Answer = strings.ToUpper(q.Answer)
		q.ReferenceAnswer = ""
		q.ScorePoints = nil
	case "judge":
		q.Answer = strings.ToLower(q.Answer)
		if q.Answer != "true" && q.Answer != "false" {
			return customInputError("判断题答案需填写 true 或 false")
		}
		q.Options = nil
		q.ReferenceAnswer = ""
		q.ScorePoints = nil
	case "comprehensive":
		if q.ReferenceAnswer == "" || utf8.RuneCountInString(q.ReferenceAnswer) > 8000 || len(q.ScorePoints) == 0 || len(q.ScorePoints) > 30 {
			return customInputError("综合题需要参考答案和 1 至 30 个评分点")
		}
		for i, point := range q.ScorePoints {
			point = strings.TrimSpace(point)
			if point == "" || utf8.RuneCountInString(point) > 1000 {
				return customInputError("评分点不能为空或超过 1000 个字符")
			}
			q.ScorePoints[i] = point
		}
		q.Options = nil
		q.Answer = ""
	default:
		return customInputError("请选择单选、判断或综合题")
	}
	return nil
}

func decodeCustomQuestion(c *gin.Context, input *customQuestionInput) error {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 128<<10)
	decoder := json.NewDecoder(c.Request.Body)
	decoder.DisallowUnknownFields()
	// Decode into the loaded values for PATCH, so omitted fields are preserved.
	var body json.RawMessage
	if decoder.Decode(&body) != nil || len(body) == 0 || body[0] != '{' || decoder.Decode(new(any)) != io.EOF {
		return customInputError("请提交一个有效的题目 JSON 对象")
	}
	fields := json.NewDecoder(strings.NewReader(string(body)))
	fields.DisallowUnknownFields()
	if fields.Decode(input) != nil {
		return customInputError("题目字段或格式无效")
	}
	return normalizeCustomQuestion(input)
}

func scanCustomQuestion(row catalogScanner) (customQuestion, error) {
	var q customQuestion
	var content []byte
	err := row.Scan(&q.ID, &q.Type, &q.Subject, &q.Difficulty, &q.Stem, &content, &q.CreatedAt, &q.UpdatedAt)
	if err != nil {
		return q, err
	}
	err = json.Unmarshal(content, &q.customContent)
	return q, err
}

func customQuestionID(c *gin.Context) (int64, error) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id <= 0 {
		return 0, sql.ErrNoRows
	}
	return id, nil
}

func findCustomQuestion(ctx context.Context, tx *sql.Tx, owner, id int64) (customQuestion, error) {
	return scanCustomQuestion(tx.QueryRowContext(ctx, selectCustomQuestion+" WHERE owner_id=? AND id=?", owner, id))
}

func readCustomQuestion(c *gin.Context, ctx context.Context, tx *sql.Tx, owner int64) (any, error) {
	id, err := customQuestionID(c)
	if err != nil {
		return nil, err
	}
	return findCustomQuestion(ctx, tx, owner, id)
}

func createCustomQuestion(c *gin.Context, ctx context.Context, tx *sql.Tx, owner int64) (any, error) {
	var q customQuestionInput
	if err := decodeCustomQuestion(c, &q); err != nil {
		return nil, err
	}
	content, err := json.Marshal(q.customContent)
	if err != nil {
		return nil, err
	}
	result, err := tx.ExecContext(ctx, "INSERT INTO custom_question (owner_id,question_type,subject,difficulty,stem,content) VALUES (?,?,?,?,?,?)",
		owner, q.Type, q.Subject, q.Difficulty, q.Stem, content)
	if err != nil {
		return nil, err
	}
	id, err := result.LastInsertId()
	if err != nil {
		return nil, err
	}
	return findCustomQuestion(ctx, tx, owner, id)
}

func updateCustomQuestion(c *gin.Context, ctx context.Context, tx *sql.Tx, owner int64) (any, error) {
	id, err := customQuestionID(c)
	if err != nil {
		return nil, err
	}
	q, err := findCustomQuestion(ctx, tx, owner, id)
	if err != nil {
		return nil, err
	}
	if err = decodeCustomQuestion(c, &q.customQuestionInput); err != nil {
		return nil, err
	}
	content, err := json.Marshal(q.customContent)
	if err != nil {
		return nil, err
	}
	_, err = tx.ExecContext(ctx, "UPDATE custom_question SET question_type=?,subject=?,difficulty=?,stem=?,content=? WHERE owner_id=? AND id=?",
		q.Type, q.Subject, q.Difficulty, q.Stem, content, owner, id)
	if err != nil {
		return nil, err
	}
	return findCustomQuestion(ctx, tx, owner, id)
}

func deleteCustomQuestion(c *gin.Context, ctx context.Context, tx *sql.Tx, owner int64) (any, error) {
	id, err := customQuestionID(c)
	if err != nil {
		return nil, err
	}
	result, err := tx.ExecContext(ctx, "DELETE FROM custom_question WHERE owner_id=? AND id=?", owner, id)
	if err != nil {
		return nil, err
	}
	n, err := result.RowsAffected()
	if err == nil && n == 0 {
		return nil, sql.ErrNoRows
	}
	return nil, err
}

func listCustomQuestions(c *gin.Context, ctx context.Context, tx *sql.Tx, owner int64) (any, error) {
	return searchCustomQuestions(ctx, tx, owner, c.Request.URL.Query())
}

func searchCustomQuestions(ctx context.Context, tx *sql.Tx, owner int64, query url.Values) (any, error) {
	page, pageErr := strconv.Atoi(queryValue(query, "page", "1"))
	size, sizeErr := strconv.Atoi(queryValue(query, "pageSize", "10"))
	keyword := strings.TrimSpace(query.Get("keyword"))
	if pageErr != nil || sizeErr != nil || page < 1 || page > 100000 || size < 1 || size > 100 || utf8.RuneCountInString(keyword) > 100 {
		return nil, customInputError("请检查分页或搜索参数")
	}
	where := " WHERE owner_id=?"
	args := []any{owner}
	for _, filter := range []struct{ key, column string }{{"subject", "subject"}, {"type", "question_type"}} {
		if value := strings.TrimSpace(query.Get(filter.key)); value != "" {
			where += " AND " + filter.column + "=?"
			args = append(args, value)
		}
	}
	if value := query.Get("difficulty"); value != "" {
		difficulty, err := strconv.Atoi(value)
		if err != nil || difficulty < 1 || difficulty > 5 {
			return nil, customInputError("难度须为 1 至 5")
		}
		where += " AND difficulty=?"
		args = append(args, difficulty)
	}
	if topic := strings.TrimSpace(query.Get("topic")); topic != "" {
		where += " AND JSON_CONTAINS(content,JSON_QUOTE(?),'$.topics')"
		args = append(args, topic)
	}
	if keyword != "" {
		where += " AND LOCATE(?,CONCAT_WS(' ',stem,JSON_UNQUOTE(JSON_EXTRACT(content,'$.topics')),JSON_UNQUOTE(JSON_EXTRACT(content,'$.analysis'))))>0"
		args = append(args, keyword)
	}
	order := "DESC"
	switch queryValue(query, "sort", "newest") {
	case "newest":
	case "oldest":
		order = "ASC"
	default:
		return nil, customInputError("请选择有效的排序方式")
	}
	var total int
	if err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM custom_question"+where, args...).Scan(&total); err != nil {
		return nil, err
	}
	args = append(args, size, (page-1)*size)
	rows, err := tx.QueryContext(ctx, selectCustomQuestion+where+" ORDER BY id "+order+" LIMIT ? OFFSET ?", args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]customQuestion, 0, size)
	for rows.Next() {
		q, err := scanCustomQuestion(rows)
		if err != nil {
			return nil, fmt.Errorf("read custom question: %w", err)
		}
		items = append(items, q)
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	return gin.H{"items": items, "total": total, "hasMore": page*size < total}, nil
}
