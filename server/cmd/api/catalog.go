package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"unicode/utf8"

	"binarystudy/server/exambank"

	"github.com/gin-gonic/gin"
)

type catalogQuestion struct {
	sortOrder   int
	ID          string          `json:"id"`
	Subject     string          `json:"subject"`
	Type        string          `json:"type"`
	Level       string          `json:"level"`
	Stem        string          `json:"stem"`
	Options     json.RawMessage `json:"options"`
	Figures     []string        `json:"figures,omitempty"`
	Answer      string          `json:"answer"`
	Explanation string          `json:"ai"`
	Topics      json.RawMessage `json:"topics"`
	Year        *int            `json:"year,omitempty"`
	Number      *int            `json:"number,omitempty"`
	SourceURL   *string         `json:"sourceUrl,omitempty"`

	WrittenParts     int  `json:"writtenParts,omitempty"`
	WrittenGradeable bool `json:"writtenGradeable,omitempty"`
}

const catalogSelect = "SELECT q.id,d.subject,d.question_type,d.difficulty,d.stem,d.options,q.answer,d.explanation,d.exam_year,d.exam_number,d.source_url,d.sort_order," +
	"COALESCE((SELECT JSON_ARRAYAGG(t.topic) FROM practice_question_topic t WHERE t.question_id=q.id),JSON_ARRAY()) " +
	"FROM practice_question q JOIN practice_question_detail d ON d.question_id=q.id"

const catalogScope = "(d.exam_year IS NOT NULL OR NOT EXISTS (SELECT 1 FROM practice_question_detail WHERE exam_year IS NOT NULL))"

type catalogScanner interface {
	Scan(...any) error
}

func scanCatalogQuestion(row catalogScanner) (catalogQuestion, error) {
	var q catalogQuestion
	var options, topics []byte
	err := row.Scan(&q.ID, &q.Subject, &q.Type, &q.Level, &q.Stem, &options, &q.Answer, &q.Explanation, &q.Year, &q.Number, &q.SourceURL, &q.sortOrder, &topics)
	if err != nil {
		return q, err
	}
	q.Topics = json.RawMessage(topics)
	if content, ok := exambank.Lookup(q.ID); ok {
		q.Stem = content.Stem
		q.Explanation = content.Explanation
		q.WrittenParts = exambank.WrittenPartCount(q.ID)
		q.WrittenGradeable = canGradeWritten(q.ID, content)
		q.Options, err = json.Marshal(content.Options)
		return q, err
	}
	if len(options) > 0 && options[0] == '{' {
		var content struct {
			Options json.RawMessage `json:"options"`
			Figures []string        `json:"figures"`
		}
		if err = json.Unmarshal(options, &content); err == nil {
			q.Options = content.Options
			q.Figures = content.Figures
		}
	} else {
		q.Options = json.RawMessage(options)
	}
	return q, err
}

func questionRoutes(router *gin.Engine, db *sql.DB) {
	router.GET("/api/exam-assets/:id/:filename", func(c *gin.Context) {
		data, err := exambank.ReadAsset(c.Param("id") + "/" + c.Param("filename"))
		if err != nil {
			c.Status(http.StatusNotFound)
			return
		}
		c.Header("Content-Security-Policy", "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox")
		c.Header("X-Content-Type-Options", "nosniff")
		contentType := http.DetectContentType(data)
		if strings.HasSuffix(c.Param("filename"), ".svg") {
			contentType = "image/svg+xml"
		}
		c.Data(http.StatusOK, contentType, data)
	})
	router.GET("/api/questions", listCatalogQuestions(db))
	router.GET("/api/questions/:id", getCatalogQuestion(db))
}

func getCatalogQuestion(db *sql.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		question, err := scanCatalogQuestion(db.QueryRowContext(c.Request.Context(), catalogSelect+" WHERE q.id=?", c.Param("id")))
		if errors.Is(err, sql.ErrNoRows) {
			c.JSON(http.StatusNotFound, response{Code: 40401, Message: "题目不存在"})
			return
		}
		if err != nil {
			catalogFailure(c, err)
			return
		}
		c.JSON(http.StatusOK, response{Data: question})
	}
}

func listCatalogQuestions(db *sql.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		page, pageErr := strconv.Atoi(c.DefaultQuery("page", "1"))
		size, sizeErr := strconv.Atoi(c.DefaultQuery("pageSize", "30"))
		keyword := strings.TrimSpace(c.Query("keyword"))
		if pageErr != nil || sizeErr != nil || page < 1 || page > 100000 || size < 1 || size > 100 || utf8.RuneCountInString(keyword) > 100 {
			c.JSON(http.StatusBadRequest, response{Code: 40001, Message: "请检查分页或搜索参数"})
			return
		}
		conditions := []string{catalogScope}
		args := []any{}
		for _, filter := range []struct{ key, column string }{
			{"subject", "d.subject"}, {"difficulty", "d.difficulty"}, {"type", "d.question_type"},
		} {
			if value := strings.TrimSpace(c.Query(filter.key)); value != "" {
				conditions = append(conditions, filter.column+"=?")
				args = append(args, value)
			}
		}
		if topic := strings.TrimSpace(c.Query("topic")); topic != "" {
			conditions = append(conditions, "EXISTS (SELECT 1 FROM practice_question_topic t WHERE t.question_id=d.question_id AND t.topic=?)")
			args = append(args, topic)
		}
		if year := strings.TrimSpace(c.Query("year")); year != "" {
			examYear, err := strconv.Atoi(year)
			if err != nil || examYear < exambank.FirstYear || examYear > exambank.LastYear {
				c.JSON(http.StatusBadRequest, response{Code: 40001, Message: "请选择有效的真题年份"})
				return
			}
			conditions = append(conditions, "d.exam_year=?")
			args = append(args, examYear)
		}
		if keyword != "" {
			search := "(LOCATE(?,d.subject)>0 OR EXISTS (SELECT 1 FROM practice_question_topic t WHERE t.question_id=d.question_id AND LOCATE(?,t.topic)>0)" +
				" OR (d.exam_year IS NULL AND LOCATE(?,CONCAT_WS(' ',d.stem,d.explanation,CAST(d.options AS CHAR CHARACTER SET utf8mb4)))>0)"
			args = append(args, keyword, keyword, keyword)
			if ids := exambank.MatchingIDs(keyword); len(ids) > 0 {
				search += " OR d.question_id IN (?" + strings.Repeat(",?", len(ids)-1) + ")"
				for _, id := range ids {
					args = append(args, id)
				}
			}
			conditions = append(conditions, search+")")
		}
		// Sort a page of identifiers before loading the large question and figure payloads.
		pageQuery := "SELECT d.question_id FROM practice_question_detail d"
		pageQuery += " WHERE " + strings.Join(conditions, " AND ")
		pageQuery += " ORDER BY d.sort_order,d.question_id LIMIT ? OFFSET ?"
		query := catalogSelect + " JOIN (" + pageQuery + ") selected ON selected.question_id=q.id"
		args = append(args, size+1, (page-1)*size)
		rows, err := db.QueryContext(c.Request.Context(), query, args...)
		if err != nil {
			catalogFailure(c, err)
			return
		}
		defer rows.Close()
		questions := make([]catalogQuestion, 0, size+1)
		for rows.Next() {
			q, err := scanCatalogQuestion(rows)
			if err != nil {
				catalogFailure(c, err)
				return
			}
			questions = append(questions, q)
		}
		if err := rows.Err(); err != nil {
			catalogFailure(c, err)
			return
		}
		sort.Slice(questions, func(i, j int) bool {
			if questions[i].sortOrder == questions[j].sortOrder {
				return questions[i].ID < questions[j].ID
			}
			return questions[i].sortOrder < questions[j].sortOrder
		})
		hasMore := len(questions) > size
		if hasMore {
			questions = questions[:size]
		}
		c.JSON(http.StatusOK, response{Data: gin.H{"items": questions, "hasMore": hasMore}})
	}
}

func catalogFailure(c *gin.Context, err error) {
	log.Printf("read question catalog: %v", err)
	c.JSON(http.StatusInternalServerError, response{Code: 50001, Message: "题库暂时无法读取，请稍后重试"})
}
