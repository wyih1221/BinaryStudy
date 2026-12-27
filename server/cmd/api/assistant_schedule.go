package main

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/go-sql-driver/mysql"
)

var errScheduleConflict = errors.New("schedule conflict")

var scheduleWeekdays = [7]string{"周一", "周二", "周三", "周四", "周五", "周六", "周日"}

var defaultCourseColors = []string{
	"#6657de", "#227c76", "#a75026", "#2573aa",
	"#e0457b", "#e8661f", "#b88600", "#6b8f00",
	"#2f8f4e", "#0d8f9e", "#b5339c", "#e23c3c",
}

func defaultSchedulePeriods() []coursePeriod {
	starts := []string{"08:00", "08:55", "10:00", "10:55", "14:00", "14:55", "16:00", "16:55", "19:00", "19:55", "20:50", "21:45"}
	periods := make([]coursePeriod, 0, len(starts))
	for _, start := range starts {
		t, _ := time.Parse("15:04", start)
		periods = append(periods, coursePeriod{Start: start, End: t.Add(45 * time.Minute).Format("15:04")})
	}
	return periods
}

func newScheduleID() string {
	var raw [8]byte
	_, _ = rand.Read(raw[:])
	return hex.EncodeToString(raw[:])
}

func verifyAssistantOwner(ctx context.Context, db *sql.DB, owner, version int64) error {
	err := checkAccountSession(ctx, db, owner, version)
	if errors.Is(err, sql.ErrNoRows) {
		return diaryInputError("登录状态已失效")
	}
	return err
}

func scheduleWeekStart(startDate string, week int) (time.Time, error) {
	d, err := time.Parse(time.DateOnly, startDate)
	if err != nil {
		return time.Time{}, err
	}
	offset := (int(d.Weekday()) + 6) % 7
	monday := d.AddDate(0, 0, -offset)
	return monday.AddDate(0, 0, (week-1)*7), nil
}

type scheduleSlotView struct {
	CourseID    string `json:"courseId"`
	CourseName  string `json:"courseName"`
	Teacher     string `json:"teacher"`
	Color       string `json:"color"`
	Day         int    `json:"day"`
	Date        string `json:"date"`
	Weekday     string `json:"weekday"`
	StartPeriod int    `json:"startPeriod"`
	EndPeriod   int    `json:"endPeriod"`
	StartTime   string `json:"startTime"`
	EndTime     string `json:"endTime"`
	Room        string `json:"room"`
	Week        int    `json:"week"`
}

func scheduleSlotsForWeek(table courseTable, week int) ([]scheduleSlotView, error) {
	if week < 1 || week > table.Weeks {
		return nil, diaryInputError("周次超出课表范围")
	}
	first, err := scheduleWeekStart(table.StartDate, week)
	if err != nil {
		return nil, err
	}
	off := make(map[string]bool, len(table.DaysOff))
	for _, day := range table.DaysOff {
		off[day] = true
	}
	var out []scheduleSlotView
	for _, course := range table.Courses {
		for _, m := range course.Meetings {
			if !slices.Contains(m.Weeks, week) {
				continue
			}
			day := first.AddDate(0, 0, m.Day-1).Format(time.DateOnly)
			if day < table.StartDate || off[day] {
				continue
			}
			if m.Start < 1 || m.End < m.Start || m.End > len(table.Periods) {
				continue
			}
			out = append(out, scheduleSlotView{
				CourseID:    course.ID,
				CourseName:  course.Name,
				Teacher:     course.Teacher,
				Color:       course.Color,
				Day:         m.Day,
				Date:        day,
				Weekday:     scheduleWeekdays[m.Day-1],
				StartPeriod: m.Start,
				EndPeriod:   m.End,
				StartTime:   table.Periods[m.Start-1].Start,
				EndTime:     table.Periods[m.End-1].End,
				Room:        m.Room,
				Week:        week,
			})
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Day != out[j].Day {
			return out[i].Day < out[j].Day
		}
		if out[i].StartPeriod != out[j].StartPeriod {
			return out[i].StartPeriod < out[j].StartPeriod
		}
		return out[i].CourseName < out[j].CourseName
	})
	if out == nil {
		out = []scheduleSlotView{}
	}
	return out, nil
}

func scheduleSlotsInRange(table courseTable, fromDate, toDate string) ([]scheduleSlotView, error) {
	if !scheduleDate(fromDate) || !scheduleDate(toDate) || fromDate > toDate {
		return nil, diaryInputError("日期范围无效")
	}
	var out []scheduleSlotView
	for week := 1; week <= table.Weeks; week++ {
		weekMon, err := scheduleWeekStart(table.StartDate, week)
		if err != nil {
			return nil, err
		}
		monStr := weekMon.Format(time.DateOnly)
		sunStr := weekMon.AddDate(0, 0, 6).Format(time.DateOnly)
		if sunStr < fromDate || monStr > toDate {
			continue
		}
		slots, err := scheduleSlotsForWeek(table, week)
		if err != nil {
			return nil, err
		}
		for _, s := range slots {
			if s.Date >= fromDate && s.Date <= toDate {
				out = append(out, s)
			}
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Date != out[j].Date {
			return out[i].Date < out[j].Date
		}
		if out[i].StartPeriod != out[j].StartPeriod {
			return out[i].StartPeriod < out[j].StartPeriod
		}
		return out[i].CourseName < out[j].CourseName
	})
	if out == nil {
		out = []scheduleSlotView{}
	}
	return out, nil
}

func scheduleCourseConflicts(table courseTable, course scheduleCourse) []string {
	updated := table
	updated.Courses = make([]scheduleCourse, 0, len(table.Courses)+1)
	for _, c := range table.Courses {
		if c.ID != course.ID {
			updated.Courses = append(updated.Courses, c)
		}
	}
	updated.Courses = append(updated.Courses, course)
	seen := map[string]bool{}
	var names []string
	for week := 1; week <= updated.Weeks; week++ {
		items, err := scheduleSlotsForWeek(updated, week)
		if err != nil {
			continue
		}
		for i := range items {
			for j := i + 1; j < len(items); j++ {
				a, b := items[i], items[j]
				if a.Date != b.Date {
					break
				}
				if (a.CourseID == course.ID || b.CourseID == course.ID) && a.StartPeriod <= b.EndPeriod && b.StartPeriod <= a.EndPeriod {
					other := a.CourseName
					if a.CourseID == course.ID {
						other = b.CourseName
					}
					if !seen[other] {
						seen[other] = true
						names = append(names, other)
					}
				}
			}
		}
	}
	if names == nil {
		names = []string{}
	}
	return names
}

func scheduleAllConflicts(table courseTable) []string {
	seen := map[string]bool{}
	var pairs []string
	for week := 1; week <= table.Weeks; week++ {
		items, err := scheduleSlotsForWeek(table, week)
		if err != nil {
			continue
		}
		for i := range items {
			for j := i + 1; j < len(items); j++ {
				a, b := items[i], items[j]
				if a.Date != b.Date {
					break
				}
				if a.CourseID != b.CourseID && a.StartPeriod <= b.EndPeriod && b.StartPeriod <= a.EndPeriod {
					pair := fmt.Sprintf("%s（%s 第%d-%d节）与 %s（第%d-%d节）时间冲突",
						a.CourseName, a.Date, a.StartPeriod, a.EndPeriod, b.CourseName, b.StartPeriod, b.EndPeriod)
					if !seen[pair] {
						seen[pair] = true
						pairs = append(pairs, pair)
					}
				}
			}
		}
	}
	if pairs == nil {
		pairs = []string{}
	}
	return pairs
}

func loadOwnerSchedule(ctx context.Context, db *sql.DB, owner, version int64) (schedulePayload, error) {
	if err := verifyAssistantOwner(ctx, db, owner, version); err != nil {
		return schedulePayload{}, err
	}
	return readAssistantSchedule(ctx, db, owner, false)
}

type scheduleReader interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

func readAssistantSchedule(ctx context.Context, db scheduleReader, owner int64, lock bool) (schedulePayload, error) {
	result := schedulePayload{Document: scheduleDocument{Tables: []courseTable{}}}
	var content []byte
	query := "SELECT revision, content FROM course_schedule WHERE owner_id=?"
	if lock {
		query += " FOR UPDATE"
	}
	err := db.QueryRowContext(ctx, query, owner).Scan(&result.Revision, &content)
	if errors.Is(err, sql.ErrNoRows) {
		return result, nil
	}
	if err != nil {
		return schedulePayload{}, err
	}
	if err := json.Unmarshal(content, &result.Document); err != nil {
		return schedulePayload{}, err
	}
	if result.Document.Tables == nil {
		result.Document.Tables = []courseTable{}
	}
	if result.Document.Primary == nil && len(result.Document.Tables) > 0 {
		id := result.Document.Tables[0].ID
		result.Document.Primary = &id
	}
	return result, nil
}

func saveAssistantSchedule(ctx context.Context, db *sql.Tx, owner int64, payload schedulePayload) (schedulePayload, error) {
	if problem := validateSchedule(payload.Document); problem != "" {
		return schedulePayload{}, diaryInputError(problem)
	}
	if payload.Document.Primary == nil && len(payload.Document.Tables) > 0 {
		id := payload.Document.Tables[0].ID
		payload.Document.Primary = &id
	}
	content, err := json.Marshal(payload.Document)
	if err != nil {
		return schedulePayload{}, err
	}
	if payload.Revision == 0 {
		_, err = db.ExecContext(ctx, "INSERT INTO course_schedule (owner_id, content) VALUES (?,?)", owner, content)
		var duplicate *mysql.MySQLError
		if errors.As(err, &duplicate) && duplicate.Number == 1062 {
			return schedulePayload{}, errScheduleConflict
		}
	} else {
		var result sql.Result
		result, err = db.ExecContext(ctx, "UPDATE course_schedule SET content=?, revision=revision+1 WHERE owner_id=? AND revision=?", content, owner, payload.Revision)
		if err == nil {
			var count int64
			count, err = result.RowsAffected()
			if err == nil && count == 0 {
				return schedulePayload{}, errScheduleConflict
			}
		}
	}
	if err != nil {
		return schedulePayload{}, err
	}
	payload.Revision++
	return payload, nil
}

type assistantScheduleRequest struct {
	Operation   string          `json:"operation"`
	TableID     string          `json:"table_id"`
	TableName   string          `json:"table_name"`
	Date        string          `json:"date"`
	From        string          `json:"from"`
	To          string          `json:"to"`
	Week        int             `json:"week"`
	Query       string          `json:"query"`
	StartDate   string          `json:"start_date"`
	Weeks       *int            `json:"weeks"`
	DaysOff     []string        `json:"days_off"`
	CourseID    string          `json:"course_id"`
	CourseName  string          `json:"course_name"`
	Teacher     *string         `json:"teacher"`
	Color       *string         `json:"color"`
	Meetings    []courseMeeting `json:"meetings"`
	AddMeetings []courseMeeting `json:"add_meetings"`
	Periods     []coursePeriod  `json:"periods"`
	CourseIDs   []string        `json:"course_ids"`
}

func resolveScheduleTableIndex(doc scheduleDocument, tableID, tableName string) (int, error) {
	if len(doc.Tables) == 0 {
		return -1, diaryInputError("当前还没有课表，请先新建课表")
	}
	if tableID != "" {
		for i, t := range doc.Tables {
			if t.ID == tableID {
				return i, nil
			}
		}
		return -1, sql.ErrNoRows
	}
	if name := strings.TrimSpace(tableName); name != "" {
		var matched []int
		for i, t := range doc.Tables {
			if strings.EqualFold(strings.TrimSpace(t.Name), name) {
				matched = append(matched, i)
			}
		}
		if len(matched) == 1 {
			return matched[0], nil
		}
		if len(matched) > 1 {
			return -1, diaryInputError("存在多个同名课表，请指定 table_id")
		}
		return -1, sql.ErrNoRows
	}
	for i, t := range doc.Tables {
		if t.ID == doc.Active {
			return i, nil
		}
	}
	return 0, nil
}

func resolvePrimaryTable(doc scheduleDocument) (courseTable, bool) {
	if len(doc.Tables) == 0 {
		return courseTable{}, false
	}
	if doc.Primary != nil && *doc.Primary != "" {
		for _, t := range doc.Tables {
			if t.ID == *doc.Primary {
				return t, true
			}
		}
	}
	return doc.Tables[0], true
}

func mutateScheduleDocument(payload schedulePayload, req assistantScheduleRequest, today string) (schedulePayload, map[string]any, error) {
	doc := payload.Document
	switch req.Operation {
	case "create_table":
		name := strings.TrimSpace(req.TableName)
		if name == "" {
			name = "我的课表"
		}
		startDate := req.StartDate
		if startDate == "" {
			startDate = today
		}
		weeks := 18
		if req.Weeks != nil {
			weeks = *req.Weeks
		}
		table := courseTable{
			ID:        newScheduleID(),
			Name:      name,
			StartDate: startDate,
			Weeks:     weeks,
			Periods:   defaultSchedulePeriods(),
			Courses:   []scheduleCourse{},
			DaysOff:   []string{},
		}
		doc.Tables = append(doc.Tables, table)
		doc.Active = table.ID
		if doc.Primary == nil || *doc.Primary == "" {
			id := table.ID
			doc.Primary = &id
		}
		payload.Document = doc
		return payload, map[string]any{"table": table, "active": doc.Active, "primary": doc.Primary}, nil

	case "rename_table":
		idx, err := resolveScheduleTableIndex(doc, req.TableID, "")
		if err != nil {
			return payload, nil, err
		}
		name := strings.TrimSpace(req.TableName)
		if name == "" {
			return payload, nil, diaryInputError("请提供新的课表名称")
		}
		doc.Tables[idx].Name = name
		payload.Document = doc
		return payload, map[string]any{"tableId": doc.Tables[idx].ID, "name": name}, nil

	case "switch_active":
		idx, err := resolveScheduleTableIndex(doc, req.TableID, req.TableName)
		if err != nil {
			return payload, nil, err
		}
		doc.Active = doc.Tables[idx].ID
		payload.Document = doc
		return payload, map[string]any{"active": doc.Active, "name": doc.Tables[idx].Name}, nil

	case "set_primary":
		idx, err := resolveScheduleTableIndex(doc, req.TableID, req.TableName)
		if err != nil {
			return payload, nil, err
		}
		id := doc.Tables[idx].ID
		doc.Primary = &id
		payload.Document = doc
		return payload, map[string]any{"primary": id, "name": doc.Tables[idx].Name}, nil

	case "update_term":
		idx, err := resolveScheduleTableIndex(doc, req.TableID, req.TableName)
		if err != nil {
			return payload, nil, err
		}
		if req.StartDate == "" && req.Weeks == nil {
			return payload, nil, diaryInputError("请指定开学日期或总周数")
		}
		if req.StartDate != "" {
			doc.Tables[idx].StartDate = req.StartDate
		}
		if req.Weeks != nil {
			doc.Tables[idx].Weeks = *req.Weeks
		}
		payload.Document = doc
		return payload, map[string]any{"tableId": doc.Tables[idx].ID, "startDate": doc.Tables[idx].StartDate, "weeks": doc.Tables[idx].Weeks}, nil

	case "add_days_off":
		idx, err := resolveScheduleTableIndex(doc, req.TableID, req.TableName)
		if err != nil {
			return payload, nil, err
		}
		if len(req.DaysOff) == 0 {
			return payload, nil, diaryInputError("请提供要添加的停课日期")
		}
		seen := map[string]bool{}
		for _, d := range doc.Tables[idx].DaysOff {
			seen[d] = true
		}
		for _, d := range req.DaysOff {
			if !scheduleDate(d) {
				return payload, nil, diaryInputError("停课日期无效")
			}
			if !seen[d] {
				seen[d] = true
				doc.Tables[idx].DaysOff = append(doc.Tables[idx].DaysOff, d)
			}
		}
		sort.Strings(doc.Tables[idx].DaysOff)
		payload.Document = doc
		return payload, map[string]any{"tableId": doc.Tables[idx].ID, "daysOff": doc.Tables[idx].DaysOff}, nil

	case "remove_days_off":
		idx, err := resolveScheduleTableIndex(doc, req.TableID, req.TableName)
		if err != nil {
			return payload, nil, err
		}
		if len(req.DaysOff) == 0 {
			return payload, nil, diaryInputError("请提供要恢复的停课日期")
		}
		remove := map[string]bool{}
		for _, d := range req.DaysOff {
			remove[d] = true
		}
		kept := make([]string, 0, len(doc.Tables[idx].DaysOff))
		for _, d := range doc.Tables[idx].DaysOff {
			if !remove[d] {
				kept = append(kept, d)
			}
		}
		doc.Tables[idx].DaysOff = kept
		payload.Document = doc
		return payload, map[string]any{"tableId": doc.Tables[idx].ID, "daysOff": doc.Tables[idx].DaysOff}, nil

	case "add_course":
		if len(doc.Tables) == 0 {
			table := courseTable{
				ID:        newScheduleID(),
				Name:      "我的课表",
				StartDate: today,
				Weeks:     18,
				Periods:   defaultSchedulePeriods(),
				Courses:   []scheduleCourse{},
				DaysOff:   []string{},
			}
			doc.Tables = []courseTable{table}
			doc.Active = table.ID
			id := table.ID
			doc.Primary = &id
		}
		idx, err := resolveScheduleTableIndex(doc, req.TableID, req.TableName)
		if err != nil {
			return payload, nil, err
		}
		name := strings.TrimSpace(req.CourseName)
		if name == "" {
			return payload, nil, diaryInputError("请提供课程名称")
		}
		color := defaultCourseColors[len(doc.Tables[idx].Courses)%len(defaultCourseColors)]
		if req.Color != nil && *req.Color != "" {
			color = *req.Color
		}
		teacher := ""
		if req.Teacher != nil {
			teacher = strings.TrimSpace(*req.Teacher)
		}
		meetings := req.Meetings
		if len(meetings) == 0 {
			meetings = req.AddMeetings
		}
		course := scheduleCourse{
			ID:       newScheduleID(),
			Name:     name,
			Teacher:  teacher,
			Color:    color,
			Meetings: meetings,
		}
		for i := range course.Meetings {
			if course.Meetings[i].Room == "" {
				course.Meetings[i].Room = ""
			}
		}
		doc.Tables[idx].Courses = append(doc.Tables[idx].Courses, course)
		payload.Document = doc
		conflicts := scheduleCourseConflicts(doc.Tables[idx], course)
		return payload, map[string]any{"tableId": doc.Tables[idx].ID, "course": course, "conflicts": conflicts}, nil

	case "update_course":
		idx, err := resolveScheduleTableIndex(doc, req.TableID, req.TableName)
		if err != nil {
			return payload, nil, err
		}
		courses := doc.Tables[idx].Courses
		cIdx := -1
		if req.CourseID != "" {
			for i, c := range courses {
				if c.ID == req.CourseID {
					cIdx = i
					break
				}
			}
		} else if name := strings.TrimSpace(req.CourseName); name != "" {
			var matched []int
			for i, c := range courses {
				if strings.EqualFold(strings.TrimSpace(c.Name), name) {
					matched = append(matched, i)
				}
			}
			if len(matched) == 1 {
				cIdx = matched[0]
			} else if len(matched) > 1 {
				return payload, nil, diaryInputError("存在多门同名课程，请指定 course_id")
			}
		}
		if cIdx < 0 {
			return payload, nil, sql.ErrNoRows
		}
		course := courses[cIdx]
		if req.CourseName != "" && req.CourseID != "" {
			course.Name = strings.TrimSpace(req.CourseName)
		}
		if req.Teacher != nil {
			course.Teacher = strings.TrimSpace(*req.Teacher)
		}
		if req.Color != nil && *req.Color != "" {
			course.Color = *req.Color
		}
		if len(req.Meetings) > 0 {
			course.Meetings = req.Meetings
		} else if len(req.AddMeetings) > 0 {
			course.Meetings = append(append([]courseMeeting(nil), course.Meetings...), req.AddMeetings...)
		}
		doc.Tables[idx].Courses[cIdx] = course
		payload.Document = doc
		conflicts := scheduleCourseConflicts(doc.Tables[idx], course)
		return payload, map[string]any{"tableId": doc.Tables[idx].ID, "course": course, "conflicts": conflicts}, nil

	case "delete_table", "delete_course", "edit_periods":
		idx, err := resolveScheduleTableIndex(doc, req.TableID, req.TableName)
		if err != nil {
			return payload, nil, err
		}
		id := doc.Tables[idx].ID
		switch req.Operation {
		case "delete_table":
			doc.Tables = append(doc.Tables[:idx], doc.Tables[idx+1:]...)
			nextID := ""
			if len(doc.Tables) > 0 {
				nextID = doc.Tables[0].ID
			}
			if doc.Active == id {
				doc.Active = nextID
			}
			if doc.Primary != nil && *doc.Primary == id {
				doc.Primary = &nextID
			}
		case "edit_periods":
			doc.Tables[idx].Periods = req.Periods
		case "delete_course":
			courses := doc.Tables[idx].Courses
			for i, course := range courses {
				if course.ID == req.CourseID {
					doc.Tables[idx].Courses = append(courses[:i], courses[i+1:]...)
					payload.Document = doc
					return payload, map[string]any{"tableId": id, "course": course}, nil
				}
			}
			return payload, nil, sql.ErrNoRows
		}
		payload.Document = doc
		return payload, map[string]any{"tableId": id}, nil
	}
	return payload, nil, diaryInputError("未知课表操作")
}

func handleAssistantSchedule(ctx context.Context, db *sql.DB, grant *assistantNoteGrant, body io.ReadCloser) (any, error) {
	var req assistantScheduleRequest
	decoder := json.NewDecoder(http.MaxBytesReader(nil, body, 256<<10))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&req); err != nil {
		return nil, diaryInputError("课表请求格式无效")
	}
	auditAssistantOperation(ctx, req.Operation, "overview", "table_detail", "slots", "search_courses", "conflicts")
	if event := assistantAuditFromContext(ctx); event != nil {
		event.targetKey("schedule_table", req.TableID, "")
	}
	payload, err := loadOwnerSchedule(ctx, db, grant.owner, grant.version)
	if err != nil {
		return nil, err
	}
	doc := payload.Document
	today := statsToday().Format(time.DateOnly)

	switch req.Operation {
	case "overview":
		type tableSummary struct {
			ID           string `json:"id"`
			Name         string `json:"name"`
			StartDate    string `json:"startDate"`
			Weeks        int    `json:"weeks"`
			PeriodsCount int    `json:"periodsCount"`
			CoursesCount int    `json:"coursesCount"`
			DaysOffCount int    `json:"daysOffCount"`
		}
		summaries := make([]tableSummary, 0, len(doc.Tables))
		for _, t := range doc.Tables {
			summaries = append(summaries, tableSummary{
				ID: t.ID, Name: t.Name, StartDate: t.StartDate, Weeks: t.Weeks,
				PeriodsCount: len(t.Periods), CoursesCount: len(t.Courses), DaysOffCount: len(t.DaysOff),
			})
		}
		return map[string]any{"revision": payload.Revision, "active": doc.Active, "primary": doc.Primary, "tables": summaries}, nil

	case "table_detail":
		idx, err := resolveScheduleTableIndex(doc, req.TableID, req.TableName)
		if err != nil {
			return nil, err
		}
		return map[string]any{"revision": payload.Revision, "active": doc.Active, "primary": doc.Primary, "table": doc.Tables[idx]}, nil

	case "slots":
		idx, err := resolveScheduleTableIndex(doc, req.TableID, req.TableName)
		if err != nil {
			return nil, err
		}
		table := doc.Tables[idx]
		if req.Week > 0 {
			slots, err := scheduleSlotsForWeek(table, req.Week)
			if err != nil {
				return nil, err
			}
			return map[string]any{"tableId": table.ID, "tableName": table.Name, "week": req.Week, "daysOff": table.DaysOff, "slots": slots}, nil
		}
		from := req.From
		to := req.To
		if from == "" && to == "" {
			d := req.Date
			if d == "" {
				d = today
			}
			from, to = d, d
		} else if from == "" {
			from = to
		} else if to == "" {
			to = from
		}
		if d1, e1 := time.Parse(time.DateOnly, from); e1 != nil || !scheduleDate(from) {
			return nil, diaryInputError("开始日期无效")
		} else if d2, e2 := time.Parse(time.DateOnly, to); e2 != nil || !scheduleDate(to) || d2.Before(d1) || d2.Sub(d1) >= 62*24*time.Hour {
			return nil, diaryInputError("日期范围无效或超过 62 天")
		}
		slots, err := scheduleSlotsInRange(table, from, to)
		if err != nil {
			return nil, err
		}
		return map[string]any{"tableId": table.ID, "tableName": table.Name, "from": from, "to": to, "daysOff": table.DaysOff, "slots": slots}, nil

	case "search_courses":
		idx, err := resolveScheduleTableIndex(doc, req.TableID, req.TableName)
		if err != nil {
			return nil, err
		}
		table := doc.Tables[idx]
		q := strings.ToLower(strings.TrimSpace(req.Query))
		matched := []scheduleCourse{}
		for _, c := range table.Courses {
			if q == "" || strings.Contains(strings.ToLower(c.Name), q) || strings.Contains(strings.ToLower(c.Teacher), q) {
				matched = append(matched, c)
			}
		}
		return map[string]any{"tableId": table.ID, "tableName": table.Name, "courses": matched}, nil

	case "conflicts":
		idx, err := resolveScheduleTableIndex(doc, req.TableID, req.TableName)
		if err != nil {
			return nil, err
		}
		table := doc.Tables[idx]
		return map[string]any{"tableId": table.ID, "tableName": table.Name, "conflicts": scheduleAllConflicts(table)}, nil
	}

	return nil, diaryInputError("课表修改需要通过会话预览确认")
}

type assistantCalendarRequest struct {
	Date string `json:"date"`
	From string `json:"from"`
	To   string `json:"to"`
	Page int    `json:"page"`
}

func handleAssistantCalendar(ctx context.Context, db *sql.DB, grant *assistantNoteGrant, body io.ReadCloser) (any, error) {
	req := assistantCalendarRequest{Page: 1}
	decoder := json.NewDecoder(http.MaxBytesReader(nil, body, 4096))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&req); err != nil {
		return nil, diaryInputError("日历请求格式无效")
	}
	auditAssistantOperation(ctx, "query", "query")
	today := statsToday().Format(time.DateOnly)
	from, to := req.From, req.To
	if from == "" && to == "" {
		d := req.Date
		if d == "" {
			d = today
		}
		from, to = d, d
	} else if from == "" {
		from = to
	} else if to == "" {
		to = from
	}
	d1, err1 := time.Parse(time.DateOnly, from)
	d2, err2 := time.Parse(time.DateOnly, to)
	if err1 != nil || err2 != nil || !scheduleDate(from) || !scheduleDate(to) || d2.Before(d1) || d2.Sub(d1) >= 31*24*time.Hour {
		return nil, diaryInputError("日历查询范围无效（最多 31 天）")
	}
	if req.Page < 1 || req.Page > 10000 {
		return nil, diaryInputError("日历笔记页码无效")
	}

	payload, err := loadOwnerSchedule(ctx, db, grant.owner, grant.version)
	if err != nil {
		return nil, err
	}
	var tableID, tableName string
	courses := []scheduleSlotView{}
	if primary, ok := resolvePrimaryTable(payload.Document); ok {
		tableID = primary.ID
		tableName = primary.Name
		courses, err = scheduleSlotsInRange(primary, from, to)
		if err != nil {
			return nil, err
		}
	}

	const pageSize = 100
	// Freeze page membership for this grant. Recheck ownership and visibility on every read.
	key := [2]string{from, to}
	value, ok := grant.calendarNoteIDs.Load(key)
	if !ok {
		rows, err := db.QueryContext(ctx, `SELECT id FROM diary_entry WHERE owner_id=? AND deleted_at IS NULL
            AND entry_date BETWEEN ? AND ? ORDER BY entry_date ASC,id DESC`, grant.owner, from, to)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		var ids []int64
		for rows.Next() {
			var id int64
			if err := rows.Scan(&id); err != nil {
				return nil, err
			}
			ids = append(ids, id)
		}
		if err := rows.Err(); err != nil {
			return nil, err
		}
		value, _ = grant.calendarNoteIDs.LoadOrStore(key, ids)
	}
	ids := value.([]int64)
	start := min(len(ids), (req.Page-1)*pageSize)
	end := min(len(ids), start+pageSize)

	type calendarNoteItem struct {
		ID    int64    `json:"id"`
		Title string   `json:"title"`
		Date  string   `json:"date"`
		Time  string   `json:"time,omitempty"`
		Mood  string   `json:"mood,omitempty"`
		Tags  []string `json:"tags"`
	}
	notes := []calendarNoteItem{}
	if start < end {
		args := []any{grant.owner, from, to}
		for _, id := range ids[start:end] {
			args = append(args, id)
		}
		rows, err := db.QueryContext(ctx, `SELECT id,title,entry_date,COALESCE(entry_time,''),mood,tags
        FROM diary_entry WHERE owner_id=? AND deleted_at IS NULL AND entry_date BETWEEN ? AND ?
        AND id IN (`+strings.Repeat("?,", end-start-1)+`?) ORDER BY entry_date ASC,id DESC`, args...)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		for rows.Next() {
			var item calendarNoteItem
			var date time.Time
			var tagsRaw []byte
			if err := rows.Scan(&item.ID, &item.Title, &date, &item.Time, &item.Mood, &tagsRaw); err != nil {
				return nil, err
			}
			item.Date = date.Format(time.DateOnly)
			if err := json.Unmarshal(tagsRaw, &item.Tags); err != nil || item.Tags == nil {
				item.Tags = []string{}
			}
			notes = append(notes, item)
		}
		if err := rows.Err(); err != nil {
			return nil, err
		}
	}
	return map[string]any{
		"from":           from,
		"to":             to,
		"tableId":        tableID,
		"tableName":      tableName,
		"courses":        courses,
		"notes":          notes,
		"page":           req.Page,
		"notesHasMore":   end < len(ids),
		"notesPageCount": (len(ids) + pageSize - 1) / pageSize,
	}, nil
}
