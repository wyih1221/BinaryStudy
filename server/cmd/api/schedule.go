package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"github.com/go-sql-driver/mysql"
)

type coursePeriod struct {
	Start string `json:"start"`
	End   string `json:"end"`
}
type courseMeeting struct {
	Day   int    `json:"day"`
	Start int    `json:"start"`
	End   int    `json:"end"`
	Weeks []int  `json:"weeks"`
	Room  string `json:"room"`
}
type scheduleCourse struct {
	ID       string          `json:"id"`
	Name     string          `json:"name"`
	Teacher  string          `json:"teacher"`
	Color    string          `json:"color"`
	Meetings []courseMeeting `json:"meetings"`
}
type courseTable struct {
	ID        string           `json:"id"`
	Name      string           `json:"name"`
	StartDate string           `json:"startDate"`
	Weeks     int              `json:"weeks"`
	Periods   []coursePeriod   `json:"periods"`
	Courses   []scheduleCourse `json:"courses"`
	DaysOff   []string         `json:"daysOff"`
}
type scheduleDocument struct {
	Active  string        `json:"active"`
	Primary *string       `json:"primary,omitempty"`
	Tables  []courseTable `json:"tables"`
}
type schedulePayload struct {
	Revision int              `json:"revision"`
	Document scheduleDocument `json:"document"`
}

var scheduleID = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,64}$`)
var scheduleTime = regexp.MustCompile(`^([01][0-9]|2[0-3]):[0-5][0-9]$`)
var scheduleColor = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

func scheduleDate(s string) bool {
	d, err := time.Parse("2006-01-02", s)
	return err == nil && d.Year() >= 1900 && d.Year() <= 2199
}

func validateSchedule(doc scheduleDocument) string {
	label := func(s string, n int) bool { return strings.TrimSpace(s) != "" && utf8.RuneCountInString(s) <= n }
	if doc.Tables == nil || len(doc.Tables) > 20 {
		return "课表数量超出范围"
	}
	tables := map[string]bool{}
	for _, table := range doc.Tables {
		if !scheduleID.MatchString(table.ID) || tables[table.ID] || !label(table.Name, 60) || !scheduleDate(table.StartDate) || table.Weeks < 1 || table.Weeks > 40 || len(table.Periods) < 1 || len(table.Periods) > 20 || table.Courses == nil || len(table.Courses) > 200 || table.DaysOff == nil || len(table.DaysOff) > 370 {
			return "课表或学期设置无效"
		}
		tables[table.ID] = true
		last := ""
		for _, p := range table.Periods {
			if !scheduleTime.MatchString(p.Start) || !scheduleTime.MatchString(p.End) || p.Start >= p.End || p.Start < last {
				return "节次时间必须按顺序排列且不能重叠"
			}
			last = p.End
		}
		for _, day := range table.DaysOff {
			if !scheduleDate(day) {
				return "停课日期无效"
			}
		}
		ids := map[string]bool{}
		for _, course := range table.Courses {
			if !scheduleID.MatchString(course.ID) || ids[course.ID] || !label(course.Name, 100) || utf8.RuneCountInString(course.Teacher) > 100 || !scheduleColor.MatchString(course.Color) || len(course.Meetings) < 1 || len(course.Meetings) > 30 {
				return "课程资料无效"
			}
			ids[course.ID] = true
			for _, m := range course.Meetings {
				if m.Day < 1 || m.Day > 7 || m.Start < 1 || m.End < m.Start || m.End > len(table.Periods) || len(m.Weeks) < 1 || len(m.Weeks) > table.Weeks || utf8.RuneCountInString(m.Room) > 120 {
					return "课程的星期、节次、周次或地点无效"
				}
				seen := map[int]bool{}
				for _, w := range m.Weeks {
					if w < 1 || w > table.Weeks || seen[w] {
						return "周次无效或重复"
					}
					seen[w] = true
				}
			}
		}
	}
	if (len(doc.Tables) == 0 && doc.Active != "") || (len(doc.Tables) > 0 && !tables[doc.Active]) {
		return "当前课表不存在"
	}
	if doc.Primary != nil && *doc.Primary != "" && !tables[*doc.Primary] {
		return "主课表不存在"
	}
	return ""
}

func scheduleRoutes(router *gin.Engine, db *sql.DB, secret []byte) {
	router.GET("/api/schedule", diaryEndpoint(db, secret, http.StatusOK, readSchedule))
	router.PUT("/api/schedule", auditAssistantBusinessWrite("schedule", "save", diaryEndpoint(db, secret, http.StatusOK, saveSchedule)))
}

func readSchedule(_ *gin.Context, ctx context.Context, db *sql.DB, owner int64) (any, error) {
	result := schedulePayload{Document: scheduleDocument{Tables: []courseTable{}}}
	var content []byte
	err := db.QueryRowContext(ctx, "SELECT revision, content FROM course_schedule WHERE owner_id=?", owner).Scan(&result.Revision, &content)
	if errors.Is(err, sql.ErrNoRows) {
		return result, nil
	}
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal(content, &result.Document); err != nil {
		return nil, err
	}
	if result.Document.Primary == nil && len(result.Document.Tables) > 0 {
		id := result.Document.Tables[0].ID
		result.Document.Primary = &id
	}
	return result, nil
}

func saveSchedule(c *gin.Context, ctx context.Context, db *sql.DB, owner int64) (any, error) {
	var input schedulePayload
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 2<<20)
	decoder := json.NewDecoder(c.Request.Body)
	if decoder.Decode(&input) != nil || decoder.Decode(new(any)) != io.EOF || input.Revision < 0 {
		return nil, diaryInputError("课表文件或请求格式无效")
	}
	if problem := validateSchedule(input.Document); problem != "" {
		return nil, diaryInputError(problem)
	}
	if input.Document.Primary == nil && len(input.Document.Tables) > 0 {
		id := input.Document.Tables[0].ID
		input.Document.Primary = &id
	}
	content, err := json.Marshal(input.Document)
	if err != nil {
		return nil, err
	}
	if input.Revision == 0 {
		_, err = db.ExecContext(ctx, "INSERT INTO course_schedule (owner_id, content) VALUES (?,?)", owner, content)
		var duplicate *mysql.MySQLError
		if errors.As(err, &duplicate) && duplicate.Number == 1062 {
			return scheduleConflict(c), nil
		}
	} else {
		var result sql.Result
		result, err = db.ExecContext(ctx, "UPDATE course_schedule SET content=?, revision=revision+1 WHERE owner_id=? AND revision=?", content, owner, input.Revision)
		if err == nil {
			var count int64
			count, err = result.RowsAffected()
			if err == nil && count == 0 {
				return scheduleConflict(c), nil
			}
		}
	}
	if err != nil {
		return nil, err
	}
	input.Revision++
	return input, nil
}

func scheduleConflict(c *gin.Context) any {
	c.JSON(http.StatusConflict, response{Code: 40901, Message: "课表已在其他页面更新，请刷新后重试"})
	return nil
}
